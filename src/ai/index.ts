/**
 * Public barrel for the Color Link bounded solver, tactical heuristics,
 * 3-tier AI opponent, and non-blocking Web Worker client.
 *
 * Pure TypeScript — zero React dependencies.
 */

import type {
  AiDifficulty,
  AiProofDecision,
  AiTurnDecision,
  AiWorkerRequest,
  AiWorkerResponse,
  BoardState,
  MatchState,
  SolveOptions,
  SolveResult,
  TurnOrderChoice,
} from '../engine';
import {
  chooseAiOrder,
  computeAiProofSync,
  computeAiTurnSync,
} from './aiPlayer';
import type { AiComputeOptions } from './aiPlayer';
import { solveBoard as solveBoardSync } from './solver';

export {
  DEFAULT_SOLVE_MAX_NODES,
  DEFAULT_SOLVE_MAX_TIME_MS,
  solveBoard,
} from './solver';

export {
  DEFAULT_HEURISTIC_WEIGHTS,
  computeBoardMetrics,
  computeCellMetricsMap,
  createSeededRng,
  findFirstLegalPlacement,
  generateCandidateMoves,
  scoreCandidateMove,
  weightedPickIndex,
} from './heuristics';
export type {
  BoardMetrics,
  CandidateGenerationOptions,
  CandidateMove,
  CellMetrics,
  HeuristicWeights,
  RngFn,
} from './heuristics';

export {
  AI_DIFFICULTY_PROFILES,
  chooseAiOrder,
  computeAiProof,
  computeAiProofSync,
  computeAiTurn,
  computeAiTurnSync,
} from './aiPlayer';
export type { AiComputeOptions, AiDifficultyProfile } from './aiPlayer';

export { executeWorkerRequest } from './worker';

export class AiWorkerCancelledError extends Error {
  readonly code = 'CANCELLED' as const;
  readonly requestId: string;

  constructor(requestId: string) {
    super(`AI worker request cancelled: ${requestId}`);
    this.name = 'AiWorkerCancelledError';
    this.requestId = requestId;
  }
}

export class AiWorkerDisposedError extends Error {
  readonly code = 'DISPOSED' as const;

  constructor() {
    super('AI worker client has been disposed');
    this.name = 'AiWorkerDisposedError';
  }
}

export class AiWorkerTimeoutError extends Error {
  readonly code = 'TIMEOUT' as const;
  readonly requestId: string;
  readonly timeoutMs: number;

  constructor(requestId: string, timeoutMs: number) {
    super(`AI worker request timed out after ${timeoutMs}ms: ${requestId}`);
    this.name = 'AiWorkerTimeoutError';
    this.requestId = requestId;
    this.timeoutMs = timeoutMs;
  }
}

export interface WorkerLike {
  postMessage(message: AiWorkerRequest): void;
  terminate(): void;
  addEventListener(
    type: 'message',
    listener: (event: { data: AiWorkerResponse }) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: { message?: string; error?: unknown }) => void,
  ): void;
  removeEventListener?(
    type: 'message',
    listener: (event: { data: AiWorkerResponse }) => void,
  ): void;
  removeEventListener?(
    type: 'error',
    listener: (event: { message?: string; error?: unknown }) => void,
  ): void;
}

export interface AiRequestOptions {
  requestId?: string;
  timeoutMs?: number;
}

export interface AiWorkerClientOptions {
  workerFactory?: () => WorkerLike;
  defaultTimeoutMs?: number;
  forceSync?: boolean;
  fallbackToSyncOnTimeout?: boolean;
  syncAiOptions?: AiComputeOptions;
}

export interface AiWorkerClient {
  computeTurn(
    state: MatchState,
    difficulty: AiDifficulty,
    options?: AiRequestOptions,
  ): Promise<AiTurnDecision>;
  computeProof(
    state: MatchState,
    difficulty: AiDifficulty,
    options?: AiRequestOptions,
  ): Promise<AiProofDecision>;
  solveBoard(
    board: BoardState,
    options?: SolveOptions & AiRequestOptions,
  ): Promise<SolveResult>;
  chooseOrder(
    state: MatchState,
    difficulty: AiDifficulty,
    options?: AiComputeOptions,
  ): TurnOrderChoice;
  cancel(requestId?: string): void;
  dispose(): void;
}

type ExpectedResponseType = 'solve-result' | 'ai-turn-result' | 'ai-proof-result';

interface PendingRequest {
  readonly requestId: string;
  readonly expectedType: ExpectedResponseType;
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
  readonly timeoutHandle: ReturnType<typeof setTimeout> | null;
  readonly runFallback: () => unknown;
  settled: boolean;
}

const DEFAULT_CLIENT_TIMEOUT_MS = 10_000;

/**
 * Creates a resilient AI & Solver Web Worker client with request-ID correlation,
 * targeted/global cancellation, timeout recovery, and automatic synchronous
 * fallback when Web Workers are unavailable.
 */
export function createAiWorkerClient(options?: AiWorkerClientOptions): AiWorkerClient {
  const defaultTimeoutMs =
    typeof options?.defaultTimeoutMs === 'number' && Number.isFinite(options.defaultTimeoutMs)
      ? Math.max(0, options.defaultTimeoutMs)
      : DEFAULT_CLIENT_TIMEOUT_MS;
  const fallbackToSyncOnTimeout = options?.fallbackToSyncOnTimeout ?? true;
  const syncAiOptions = options?.syncAiOptions;
  const workerFactory = options?.workerFactory;

  let forceSync = options?.forceSync ?? false;
  let disposed = false;
  let requestCounter = 0;
  let activeWorker: WorkerLike | null = null;

  const pending = new Map<string, PendingRequest>();

  const handleWorkerMessage = (event: { data: AiWorkerResponse }): void => {
    const response = event.data;
    if (!response || typeof response !== 'object' || typeof response.requestId !== 'string') {
      return;
    }

    const entry = pending.get(response.requestId);
    if (!entry || entry.settled) {
      return;
    }

    pending.delete(response.requestId);
    entry.settled = true;
    if (entry.timeoutHandle !== null) {
      clearTimeout(entry.timeoutHandle);
    }

    if (response.type === 'error') {
      entry.reject(new Error(response.message || 'AI worker returned an error'));
      return;
    }

    if (response.type !== entry.expectedType) {
      entry.reject(
        new Error(
          `Mismatched AI worker response type: expected ${entry.expectedType}, got ${response.type}`,
        ),
      );
      return;
    }

    if (response.type === 'solve-result') {
      entry.resolve(response.result);
    } else if (response.type === 'ai-turn-result') {
      entry.resolve(response.decision);
    } else if (response.type === 'ai-proof-result') {
      entry.resolve(response.decision);
    }
  };

  const teardownWorker = (): void => {
    if (!activeWorker) {
      return;
    }
    const worker = activeWorker;
    activeWorker = null;
    try {
      worker.removeEventListener?.('message', handleWorkerMessage);
      worker.removeEventListener?.('error', handleWorkerError);
    } catch {
      // Ignore cleanup errors on already-terminated workers
    }
    try {
      worker.terminate();
    } catch {
      // Ignore termination errors
    }
  };

  const drainPendingEntries = (): PendingRequest[] => {
    const entries = Array.from(pending.values());
    pending.clear();
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (entry.timeoutHandle !== null) {
        clearTimeout(entry.timeoutHandle);
      }
    }
    return entries;
  };

  const handleWorkerError = (event: { message?: string; error?: unknown }): void => {
    const errorMessage =
      event?.message ||
      (event?.error instanceof Error ? event.error.message : 'AI Worker crashed');
    teardownWorker();

    const activeEntries = drainPendingEntries();
    for (let i = 0; i < activeEntries.length; i += 1) {
      const entry = activeEntries[i];
      if (entry.settled) {
        continue;
      }
      entry.settled = true;
      entry.reject(new Error(errorMessage));
    }
  };

  const ensureWorker = (): WorkerLike | null => {
    if (forceSync) {
      return null;
    }
    if (activeWorker) {
      return activeWorker;
    }

    if (workerFactory) {
      try {
        const created = workerFactory();
        created.addEventListener('message', handleWorkerMessage);
        created.addEventListener('error', handleWorkerError);
        activeWorker = created;
        return created;
      } catch {
        forceSync = true;
        return null;
      }
    }

    if (typeof Worker === 'undefined') {
      return null;
    }

    try {
      const created = new Worker(new URL('./worker.ts', import.meta.url), {
        type: 'module',
      }) as unknown as WorkerLike;
      created.addEventListener('message', handleWorkerMessage);
      created.addEventListener('error', handleWorkerError);
      activeWorker = created;
      return created;
    } catch {
      forceSync = true;
      return null;
    }
  };

  const nextRequestId = (explicitId?: string): string => {
    if (explicitId && explicitId.length > 0) {
      return explicitId;
    }
    let candidate: string;
    do {
      requestCounter += 1;
      candidate = `req-${requestCounter}`;
    } while (pending.has(candidate));
    return candidate;
  };

  const dispatchRequest = <T>(
    request: AiWorkerRequest,
    expectedType: ExpectedResponseType,
    timeoutMs: number,
    runSync: () => T,
    runFallback: () => T,
  ): Promise<T> => {
    if (disposed) {
      return Promise.reject(new AiWorkerDisposedError());
    }
    if (pending.has(request.requestId)) {
      return Promise.reject(
        new Error(`Duplicate in-flight AI worker requestId: ${request.requestId}`),
      );
    }

    const worker = ensureWorker();

    if (!worker) {
      // Synchronous/in-thread fallback scheduled on microtask so cancel/dispose work cleanly
      return new Promise<T>((resolve, reject) => {
        const entry: PendingRequest = {
          requestId: request.requestId,
          expectedType,
          resolve: resolve as (value: unknown) => void,
          reject,
          timeoutHandle: null,
          runFallback,
          settled: false,
        };
        pending.set(request.requestId, entry);

        Promise.resolve().then(() => {
          if (entry.settled || disposed) {
            return;
          }
          pending.delete(request.requestId);
          entry.settled = true;
          try {
            resolve(runSync());
          } catch (err) {
            reject(err);
          }
        });
      });
    }

    return new Promise<T>((resolve, reject) => {
      const timeoutHandle =
        timeoutMs > 0
          ? setTimeout(() => {
              const current = pending.get(request.requestId);
              if (!current || current.settled) {
                return;
              }
              pending.delete(request.requestId);
              current.settled = true;

              // Recycle potentially hung worker so CPU is freed for subsequent requests
              teardownWorker();

              // Drain and settle any sibling requests that were attached to the terminated worker
              const siblingEntries = drainPendingEntries();

              if (fallbackToSyncOnTimeout) {
                try {
                  resolve(current.runFallback() as T);
                } catch (err) {
                  reject(err);
                }
              } else {
                reject(new AiWorkerTimeoutError(request.requestId, timeoutMs));
              }

              for (let i = 0; i < siblingEntries.length; i += 1) {
                const sibling = siblingEntries[i];
                if (sibling.settled) {
                  continue;
                }
                sibling.settled = true;
                if (fallbackToSyncOnTimeout) {
                  try {
                    sibling.resolve(sibling.runFallback());
                  } catch (err) {
                    sibling.reject(err);
                  }
                } else {
                  sibling.reject(
                    new Error(
                      `AI worker terminated after sibling request timed out: ${request.requestId}`,
                    ),
                  );
                }
              }
            }, timeoutMs)
          : null;

      const entry: PendingRequest = {
        requestId: request.requestId,
        expectedType,
        resolve: resolve as (value: unknown) => void,
        reject,
        timeoutHandle,
        runFallback,
        settled: false,
      };
      pending.set(request.requestId, entry);

      try {
        worker.postMessage(request);
      } catch (err) {
        const postError = err instanceof Error ? err : new Error(String(err));
        pending.delete(request.requestId);
        entry.settled = true;
        if (timeoutHandle !== null) {
          clearTimeout(timeoutHandle);
        }
        teardownWorker();

        // Drain and reject any earlier in-flight sibling requests attached to the terminated worker
        const siblingEntries = drainPendingEntries();
        for (let i = 0; i < siblingEntries.length; i += 1) {
          const sibling = siblingEntries[i];
          if (sibling.settled) {
            continue;
          }
          sibling.settled = true;
          sibling.reject(
            new Error(`AI worker terminated after postMessage failure: ${postError.message}`),
          );
        }

        reject(postError);
      }
    });
  };

  return {
    computeTurn(
      state: MatchState,
      difficulty: AiDifficulty,
      reqOptions?: AiRequestOptions,
    ): Promise<AiTurnDecision> {
      const requestId = nextRequestId(reqOptions?.requestId);
      const timeoutMs =
        typeof reqOptions?.timeoutMs === 'number' && Number.isFinite(reqOptions.timeoutMs)
          ? Math.max(0, reqOptions.timeoutMs)
          : defaultTimeoutMs;
      const request: AiWorkerRequest = {
        requestId,
        type: 'ai-turn',
        state,
        difficulty,
      };
      return dispatchRequest<AiTurnDecision>(
        request,
        'ai-turn-result',
        timeoutMs,
        () => computeAiTurnSync(state, difficulty, syncAiOptions),
        () =>
          computeAiTurnSync(state, difficulty, {
            ...syncAiOptions,
            impossibleCheckBudgetMs: 100,
            candidateVerifyBudgetMs: 30,
          }),
      );
    },

    computeProof(
      state: MatchState,
      difficulty: AiDifficulty,
      reqOptions?: AiRequestOptions,
    ): Promise<AiProofDecision> {
      const requestId = nextRequestId(reqOptions?.requestId);
      const timeoutMs =
        typeof reqOptions?.timeoutMs === 'number' && Number.isFinite(reqOptions.timeoutMs)
          ? Math.max(0, reqOptions.timeoutMs)
          : defaultTimeoutMs;
      const request: AiWorkerRequest = {
        requestId,
        type: 'ai-proof',
        state,
        difficulty,
      };
      return dispatchRequest<AiProofDecision>(
        request,
        'ai-proof-result',
        timeoutMs,
        () => computeAiProofSync(state, difficulty, syncAiOptions),
        () =>
          computeAiProofSync(state, difficulty, {
            ...syncAiOptions,
            proofBudgetMs: 250,
          }),
      );
    },

    solveBoard(
      board: BoardState,
      reqOptions?: SolveOptions & AiRequestOptions,
    ): Promise<SolveResult> {
      const requestId = nextRequestId(reqOptions?.requestId);
      const timeoutMs =
        typeof reqOptions?.timeoutMs === 'number' && Number.isFinite(reqOptions.timeoutMs)
          ? Math.max(0, reqOptions.timeoutMs)
          : defaultTimeoutMs;
      const solveOptions: SolveOptions | undefined =
        reqOptions &&
        (reqOptions.maxTimeMs !== undefined || reqOptions.maxNodes !== undefined)
          ? {
              maxTimeMs: reqOptions.maxTimeMs,
              maxNodes: reqOptions.maxNodes,
            }
          : undefined;
      const request: AiWorkerRequest = {
        requestId,
        type: 'solve',
        board,
        options: solveOptions,
      };
      return dispatchRequest<SolveResult>(
        request,
        'solve-result',
        timeoutMs,
        () => solveBoardSync(board, solveOptions),
        () => ({
          status: 'timeout',
          nodesVisited: 0,
          elapsedMs: timeoutMs,
        }),
      );
    },

    chooseOrder(
      state: MatchState,
      difficulty: AiDifficulty,
      orderOptions?: AiComputeOptions,
    ): TurnOrderChoice {
      return chooseAiOrder(state, difficulty, orderOptions ?? syncAiOptions);
    },

    cancel(requestId?: string): void {
      if (requestId !== undefined) {
        const entry = pending.get(requestId);
        if (!entry || entry.settled) {
          return;
        }
        pending.delete(requestId);
        entry.settled = true;
        if (entry.timeoutHandle !== null) {
          clearTimeout(entry.timeoutHandle);
        }
        entry.reject(new AiWorkerCancelledError(requestId));
        return;
      }

      const entries = Array.from(pending.values());
      pending.clear();
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (entry.settled) {
          continue;
        }
        entry.settled = true;
        if (entry.timeoutHandle !== null) {
          clearTimeout(entry.timeoutHandle);
        }
        entry.reject(new AiWorkerCancelledError(entry.requestId));
      }
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      const entries = Array.from(pending.values());
      pending.clear();
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (entry.settled) {
          continue;
        }
        entry.settled = true;
        if (entry.timeoutHandle !== null) {
          clearTimeout(entry.timeoutHandle);
        }
        entry.reject(new AiWorkerDisposedError());
      }
      teardownWorker();
    },
  };
}

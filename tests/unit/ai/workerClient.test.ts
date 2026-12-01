import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBoardStateFromPreset,
  createMatch,
  declareImpossible,
  getBoardPreset,
  startRound,
  submitPlacement,
  validatePlacement,
  validateProof,
} from '../../../src/engine';
import type { AiWorkerRequest, AiWorkerResponse, MatchState } from '../../../src/engine';
import {
  AiWorkerCancelledError,
  AiWorkerDisposedError,
  AiWorkerTimeoutError,
  createAiWorkerClient,
  executeWorkerRequest,
} from '../../../src/ai';
import type { WorkerLike } from '../../../src/ai';

class MockWorker implements WorkerLike {
  readonly posted: AiWorkerRequest[] = [];
  terminated = false;
  private messageListeners = new Set<(event: { data: AiWorkerResponse }) => void>();
  private errorListeners = new Set<(event: { message?: string; error?: unknown }) => void>();
  private readonly onPost?: (msg: AiWorkerRequest, worker: MockWorker) => void;

  constructor(onPost?: (msg: AiWorkerRequest, worker: MockWorker) => void) {
    this.onPost = onPost;
  }

  postMessage(message: AiWorkerRequest): void {
    this.posted.push(message);
    this.onPost?.(message, this);
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { data: AiWorkerResponse }) => void)
      | ((event: { message?: string; error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.add(listener as (event: { data: AiWorkerResponse }) => void);
    } else {
      this.errorListeners.add(
        listener as (event: { message?: string; error?: unknown }) => void,
      );
    }
  }

  removeEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { data: AiWorkerResponse }) => void)
      | ((event: { message?: string; error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.delete(listener as (event: { data: AiWorkerResponse }) => void);
    } else {
      this.errorListeners.delete(
        listener as (event: { message?: string; error?: unknown }) => void,
      );
    }
  }

  emitMessage(response: AiWorkerResponse): void {
    for (const listener of this.messageListeners) {
      listener({ data: response });
    }
  }

  emitError(message: string): void {
    for (const listener of this.errorListeners) {
      listener({ message });
    }
  }
}

function makePlaceMatch(boardId = 'classic-7x7'): MatchState {
  const created = createMatch({
    mode: 'ai',
    difficulty: 'normal',
    format: 'single',
    timerPreset: 'unlimited',
    selectedBoardId: boardId,
  });
  return startRound(created, { firstPlayer: 1, nowMs: 1000 });
}

function makeProveMatch(): MatchState {
  let state = makePlaceMatch('classic-7x7');
  const t1 = submitPlacement(state, [{ color: 'A', r: 1, c: 1 }], { nowMs: 1010 });
  if (t1.ok) {
    state = t1.state;
  }
  const t2 = submitPlacement(
    state,
    [
      { color: 'A', r: 5, c: 5 },
      { color: 'B', r: 1, c: 5 },
    ],
    { nowMs: 1020 },
  );
  if (t2.ok) {
    state = t2.state;
  }
  const dec = declareImpossible(state, { nowMs: 1030 });
  if (dec.ok) {
    state = dec.state;
  }
  return state;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('executeWorkerRequest — direct dispatcher', () => {
  it('handles solve, ai-turn, and ai-proof requests preserving requestId', () => {
    const board = createBoardStateFromPreset(getBoardPreset('campaign-r1'));
    const solveResp = executeWorkerRequest({
      requestId: 'r-solve',
      type: 'solve',
      board,
      options: { maxTimeMs: 1500, maxNodes: 50_000 },
    });
    expect(solveResp.requestId).toBe('r-solve');
    expect(solveResp.type).toBe('solve-result');
    if (solveResp.type === 'solve-result') {
      expect(solveResp.result.status).toBe('solved');
    }

    const placeState = makePlaceMatch();
    const turnResp = executeWorkerRequest({
      requestId: 'r-turn',
      type: 'ai-turn',
      state: placeState,
      difficulty: 'normal',
    });
    expect(turnResp.requestId).toBe('r-turn');
    expect(turnResp.type).toBe('ai-turn-result');
    if (turnResp.type === 'ai-turn-result') {
      expect(turnResp.decision.type).toBe('place');
    }

    const proveState = makeProveMatch();
    const proofResp = executeWorkerRequest({
      requestId: 'r-proof',
      type: 'ai-proof',
      state: proveState,
      difficulty: 'normal',
    });
    expect(proofResp.requestId).toBe('r-proof');
    expect(proofResp.type).toBe('ai-proof-result');
    if (proofResp.type === 'ai-proof-result') {
      expect(proofResp.decision.type).toBe('submit');
    }
  });

  it('returns an error response for unsupported request types', () => {
    const malformed = {
      requestId: 'r-bad',
      type: 'non-existent',
    } as unknown as AiWorkerRequest;

    const resp = executeWorkerRequest(malformed);
    expect(resp.requestId).toBe('r-bad');
    expect(resp.type).toBe('error');
    if (resp.type === 'error') {
      expect(resp.message).toContain('Unsupported');
    }
  });
});

describe('createAiWorkerClient — synchronous fallback (jsdom environment)', () => {
  it('executes solveBoard, computeTurn, computeProof, chooseOrder, cancel, and dispose cleanly without Worker', async () => {
    const client = createAiWorkerClient({ syncAiOptions: { seed: 42 } });

    const board = createBoardStateFromPreset(getBoardPreset('frame'));
    const solveResult = await client.solveBoard(board, { maxTimeMs: 1500 });
    expect(solveResult.status).toBe('solved');
    if (solveResult.status === 'solved') {
      expect(validateProof(board, solveResult.proof)).toEqual({ ok: true });
    }

    const placeState = makePlaceMatch();
    const turnDecision = await client.computeTurn(placeState, 'normal');
    expect(turnDecision.type).toBe('place');
    if (turnDecision.type === 'place') {
      expect(validatePlacement(placeState.currentRound!.board, turnDecision.placements, 1)).toEqual(
        { ok: true },
      );
    }

    const proveState = makeProveMatch();
    const proofDecision = await client.computeProof(proveState, 'normal');
    expect(proofDecision.type).toBe('submit');
    if (proofDecision.type === 'submit') {
      expect(validateProof(proveState.currentRound!.board, proofDecision.proof)).toEqual({
        ok: true,
      });
    }

    expect(client.chooseOrder(placeState, 'hard')).toBe('second');

    // Targeted cancellation before microtask runs
    const cancelledPromise = client.solveBoard(board, { requestId: 'sync-cancel' });
    client.cancel('sync-cancel');
    await expect(cancelledPromise).rejects.toBeInstanceOf(AiWorkerCancelledError);

    client.dispose();
    await expect(client.solveBoard(board)).rejects.toBeInstanceOf(AiWorkerDisposedError);
  });
});

describe('createAiWorkerClient — mocked Web Worker protocol', () => {
  it('correlates out-of-order responses strictly by requestId', async () => {
    const mockWorker = new MockWorker();
    const client = createAiWorkerClient({
      workerFactory: () => mockWorker,
    });

    const board1 = createBoardStateFromPreset(getBoardPreset('campaign-r1'));
    const board2 = createBoardStateFromPreset(getBoardPreset('frame'));

    const p1 = client.solveBoard(board1, { requestId: 'req-a' });
    const p2 = client.solveBoard(board2, { requestId: 'req-b' });

    expect(mockWorker.posted).toHaveLength(2);
    expect(mockWorker.posted[0].requestId).toBe('req-a');
    expect(mockWorker.posted[1].requestId).toBe('req-b');

    // Reply out of order: req-b first, then req-a
    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[1]));
    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[0]));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe('solved');
    expect(r2.status).toBe('solved');
    if (r1.status === 'solved' && r2.status === 'solved') {
      expect(validateProof(board1, r1.proof)).toEqual({ ok: true });
      expect(validateProof(board2, r2.proof)).toEqual({ ok: true });
    }

    client.dispose();
  });

  it('propagates worker error responses only to the failing requestId', async () => {
    const mockWorker = new MockWorker();
    const client = createAiWorkerClient({
      workerFactory: () => mockWorker,
    });

    const board = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const pFail = client.solveBoard(board, { requestId: 'fail-1' });
    const pOk = client.solveBoard(board, { requestId: 'ok-2' });

    mockWorker.emitMessage({
      requestId: 'fail-1',
      type: 'error',
      message: 'Simulated failure',
    });
    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[1]));

    await expect(pFail).rejects.toThrow('Simulated failure');
    const okRes = await pOk;
    expect(okRes.status).toBe('solved');

    client.dispose();
  });

  it('recovers after a worker error event by spawning a fresh worker on the next call', async () => {
    const workers: MockWorker[] = [];
    const client = createAiWorkerClient({
      workerFactory: () => {
        const w = new MockWorker();
        workers.push(w);
        return w;
      },
    });

    const board = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const p1 = client.solveBoard(board, { requestId: 'crash-1' });
    expect(workers).toHaveLength(1);

    workers[0].emitError('Worker crashed');
    await expect(p1).rejects.toThrow('Worker crashed');
    expect(workers[0].terminated).toBe(true);

    // Next call spawns worker #2 cleanly
    const p2 = client.solveBoard(board, { requestId: 'after-crash' });
    expect(workers).toHaveLength(2);
    workers[1].emitMessage(executeWorkerRequest(workers[1].posted[0]));
    const res = await p2;
    expect(res.status).toBe('solved');

    client.dispose();
  });

  it('supports targeted cancel(requestId) and global cancel(), ignoring late worker replies', async () => {
    const mockWorker = new MockWorker();
    const client = createAiWorkerClient({
      workerFactory: () => mockWorker,
    });

    const board = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const p1 = client.solveBoard(board, { requestId: 'c-1' });
    const p2 = client.solveBoard(board, { requestId: 'c-2' });

    client.cancel('c-1');
    await expect(p1).rejects.toBeInstanceOf(AiWorkerCancelledError);

    // Late reply for cancelled c-1 must be ignored; c-2 still resolves cleanly
    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[0]));
    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[1]));
    expect((await p2).status).toBe('solved');

    // Global cancel()
    const p3 = client.solveBoard(board, { requestId: 'c-3' });
    const p4 = client.solveBoard(board, { requestId: 'c-4' });
    client.cancel();
    await expect(p3).rejects.toBeInstanceOf(AiWorkerCancelledError);
    await expect(p4).rejects.toBeInstanceOf(AiWorkerCancelledError);

    client.dispose();
  });

  it('handles worker timeouts with fallbackToSyncOnTimeout=true and false', async () => {
    vi.useFakeTimers();

    // Case 1: fallbackToSyncOnTimeout = true
    const workersA: MockWorker[] = [];
    const clientFallback = createAiWorkerClient({
      workerFactory: () => {
        const w = new MockWorker();
        workersA.push(w);
        return w;
      },
      defaultTimeoutMs: 500,
      fallbackToSyncOnTimeout: true,
      syncAiOptions: { seed: 11 },
    });

    const placeState = makePlaceMatch();
    const turnPromise = clientFallback.computeTurn(placeState, 'easy', { timeoutMs: 250 });
    vi.advanceTimersByTime(300);

    const turnResult = await turnPromise;
    expect(workersA[0].terminated).toBe(true);
    expect(turnResult.type).toBe('place');

    const board = createBoardStateFromPreset(getBoardPreset('campaign-r1'));
    const solvePromise = clientFallback.solveBoard(board, { timeoutMs: 200 });
    vi.advanceTimersByTime(250);
    const solveResult = await solvePromise;
    expect(workersA[1].terminated).toBe(true);
    expect(solveResult.status).toBe('timeout');
    clientFallback.dispose();

    // Case 2: fallbackToSyncOnTimeout = false
    const workersB: MockWorker[] = [];
    const clientStrict = createAiWorkerClient({
      workerFactory: () => {
        const w = new MockWorker();
        workersB.push(w);
        return w;
      },
      fallbackToSyncOnTimeout: false,
    });

    const strictPromise = clientStrict.solveBoard(board, {
      requestId: 'strict-to',
      timeoutMs: 200,
    });
    const assertion = expect(strictPromise).rejects.toBeInstanceOf(AiWorkerTimeoutError);
    vi.advanceTimersByTime(250);
    await assertion;
    expect(workersB[0].terminated).toBe(true);
    clientStrict.dispose();
  });

  it('dispose() terminates active worker, rejects in-flight and future calls, and is idempotent', async () => {
    const mockWorker = new MockWorker();
    const client = createAiWorkerClient({
      workerFactory: () => mockWorker,
    });

    const board = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const inFlight = client.solveBoard(board, { requestId: 'disp-1' });

    client.dispose();
    client.dispose(); // idempotent

    expect(mockWorker.terminated).toBe(true);
    await expect(inFlight).rejects.toBeInstanceOf(AiWorkerDisposedError);
    await expect(client.solveBoard(board)).rejects.toBeInstanceOf(AiWorkerDisposedError);
  });

  it('settles concurrent sibling requests cleanly on worker timeout with zero leaked timers', async () => {
    vi.useFakeTimers();

    const placeState = makePlaceMatch();

    // Case 1: fallbackToSyncOnTimeout = false
    const workersStrict: MockWorker[] = [];
    const clientStrict = createAiWorkerClient({
      workerFactory: () => {
        const w = new MockWorker();
        workersStrict.push(w);
        return w;
      },
      fallbackToSyncOnTimeout: false,
    });

    const pShortStrict = clientStrict.computeTurn(placeState, 'easy', {
      requestId: 'fast-timeout',
      timeoutMs: 30,
    });
    const pSiblingStrict = clientStrict.computeTurn(placeState, 'easy', {
      requestId: 'long-sibling',
      timeoutMs: 0,
    });

    const shortStrictAssertion = expect(pShortStrict).rejects.toBeInstanceOf(AiWorkerTimeoutError);
    const siblingStrictAssertion = expect(pSiblingStrict).rejects.toThrow(/sibling request timed out/i);

    vi.advanceTimersByTime(50);
    await Promise.all([shortStrictAssertion, siblingStrictAssertion]);
    expect(workersStrict[0].terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    clientStrict.dispose();

    // Case 2: fallbackToSyncOnTimeout = true
    const workersFallback: MockWorker[] = [];
    const clientFallback = createAiWorkerClient({
      workerFactory: () => {
        const w = new MockWorker();
        workersFallback.push(w);
        return w;
      },
      fallbackToSyncOnTimeout: true,
      syncAiOptions: { seed: 23 },
    });

    const pShortFallback = clientFallback.computeTurn(placeState, 'easy', {
      requestId: 'fast-fallback',
      timeoutMs: 30,
    });
    const pSiblingFallback = clientFallback.computeTurn(placeState, 'easy', {
      requestId: 'sibling-fallback',
      timeoutMs: 0,
    });

    vi.advanceTimersByTime(50);
    const [resShort, resSibling] = await Promise.all([pShortFallback, pSiblingFallback]);
    expect(workersFallback[0].terminated).toBe(true);
    expect(resShort.type).toBe('place');
    expect(resSibling.type).toBe('place');
    expect(vi.getTimerCount()).toBe(0);
    clientFallback.dispose();
  });

  it('settles earlier in-flight requests cleanly when a later postMessage throws synchronously', async () => {
    vi.useFakeTimers();

    let postCalls = 0;
    const workers: MockWorker[] = [];
    const client = createAiWorkerClient({
      workerFactory: () => {
        const w = new MockWorker(() => {
          postCalls += 1;
          if (postCalls === 2) {
            throw new Error('second-post-boom');
          }
        });
        workers.push(w);
        return w;
      },
      defaultTimeoutMs: 0,
    });

    const placeState = makePlaceMatch();
    const p1 = client.computeTurn(placeState, 'easy', { requestId: 'inflight-1' });
    const p2 = client.computeTurn(placeState, 'easy', { requestId: 'boom-2' });

    await expect(p2).rejects.toThrow('second-post-boom');
    await expect(p1).rejects.toThrow(/postMessage failure/i);
    expect(workers[0].terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    client.dispose();
  });

  it('advances auto-generated requestId past an active caller-supplied explicit requestId', async () => {
    const mockWorker = new MockWorker();
    const client = createAiWorkerClient({
      workerFactory: () => mockWorker,
    });

    const board = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const pExplicit = client.solveBoard(board, { requestId: 'req-1' });
    const pAuto = client.solveBoard(board);

    expect(mockWorker.posted).toHaveLength(2);
    expect(mockWorker.posted[0].requestId).toBe('req-1');
    expect(mockWorker.posted[1].requestId).toBe('req-2');

    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[0]));
    mockWorker.emitMessage(executeWorkerRequest(mockWorker.posted[1]));

    const [r1, r2] = await Promise.all([pExplicit, pAuto]);
    expect(r1.status).toBe('solved');
    expect(r2.status).toBe('solved');

    client.dispose();
  });
});

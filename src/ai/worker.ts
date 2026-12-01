/**
 * Dedicated Web Worker entry for non-blocking Color Link path solving and
 * 3-tier AI turn/proof decisions.
 *
 * Pure TypeScript — zero React imports and zero `webworker` triple-slash references.
 */

import type { AiWorkerRequest, AiWorkerResponse } from '../engine';
import { computeAiProofSync, computeAiTurnSync } from './aiPlayer';
import { solveBoard } from './solver';

interface WorkerGlobalScopeLike {
  postMessage(message: AiWorkerResponse): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<AiWorkerRequest>) => void,
  ): void;
}

/**
 * Pure request dispatcher matching `AiWorkerRequest` / `AiWorkerResponse`.
 * Exported for direct unit testing and worker-free environments.
 */
export function executeWorkerRequest(request: AiWorkerRequest): AiWorkerResponse {
  const requestId =
    request && typeof request === 'object' && typeof request.requestId === 'string'
      ? request.requestId
      : 'unknown';

  try {
    if (!request || typeof request !== 'object') {
      return {
        requestId,
        type: 'error',
        message: 'Invalid AI worker request payload',
      };
    }

    switch (request.type) {
      case 'solve': {
        const result = solveBoard(request.board, request.options);
        return {
          requestId,
          type: 'solve-result',
          result,
        };
      }
      case 'ai-turn': {
        const decision = computeAiTurnSync(request.state, request.difficulty);
        return {
          requestId,
          type: 'ai-turn-result',
          decision,
        };
      }
      case 'ai-proof': {
        const decision = computeAiProofSync(request.state, request.difficulty);
        return {
          requestId,
          type: 'ai-proof-result',
          decision,
        };
      }
      default: {
        const unknownType = String((request as { type?: unknown }).type);
        return {
          requestId,
          type: 'error',
          message: `Unsupported AI worker request type: ${unknownType}`,
        };
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      requestId,
      type: 'error',
      message: message || 'Unexpected AI worker error',
    };
  }
}

const isWorkerRuntime =
  typeof window === 'undefined' &&
  typeof self !== 'undefined' &&
  typeof (self as unknown as Partial<WorkerGlobalScopeLike>).postMessage === 'function' &&
  typeof (self as unknown as Partial<WorkerGlobalScopeLike>).addEventListener === 'function';

if (isWorkerRuntime) {
  const scope = self as unknown as WorkerGlobalScopeLike;
  scope.addEventListener('message', (event: MessageEvent<AiWorkerRequest>) => {
    const response = executeWorkerRequest(event.data);
    scope.postMessage(response);
  });
}

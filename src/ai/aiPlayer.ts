/**
 * 3-tier AI opponent (`easy`, `normal`, `hard`) for Color Link:
 * - Turn placement & Impossible declaration (`computeAiTurn` / `computeAiTurnSync`)
 * - Proof generation & graceful forfeit (`computeAiProof` / `computeAiProofSync`)
 * - Turn order selection (`chooseAiOrder`)
 *
 * Pure TypeScript — zero React, DOM, or WebWorker dependencies.
 */

import {
  applyPlacement,
  canPlace,
  getBoardPresetById,
  getBoardStats,
  getRequiredPlacementCount,
  validatePlacement,
  validateProof,
} from '../engine';
import type {
  AiDifficulty,
  AiProofDecision,
  AiTurnDecision,
  MatchState,
  PlacementMove,
  TurnOrderChoice,
} from '../engine';
import {
  computeBoardMetrics,
  createSeededRng,
  findFirstLegalPlacement,
  generateCandidateMoves,
  weightedPickIndex,
} from './heuristics';
import type { CandidateMove, HeuristicWeights, RngFn } from './heuristics';
import { solveBoard } from './solver';

export interface AiComputeOptions {
  seed?: number;
  rng?: RngFn;
  impossibleCheckBudgetMs?: number;
  candidateVerifyBudgetMs?: number;
  proofBudgetMs?: number;
  maxNodes?: number;
}

export interface AiDifficultyProfile {
  readonly impossibleCheckMs: number;
  readonly impossibleCheckNodes: number;
  readonly missSubtleTrapChance: number;
  readonly cellShortlistSize: number;
  readonly candidatePoolSize: number;
  readonly verifyTopCandidates: number;
  readonly candidateVerifyMs: number;
  readonly candidateVerifyNodes: number;
  readonly totalCandidateVerifyCapMs: number;
  readonly topSelectionPool: number;
  readonly proofBudgetMs: number;
  readonly proofMaxNodes: number;
  readonly orderSecondBias: number;
  readonly weights: HeuristicWeights;
}

export const AI_DIFFICULTY_PROFILES: Record<AiDifficulty, AiDifficultyProfile> = {
  easy: {
    impossibleCheckMs: 50,
    impossibleCheckNodes: 1_500,
    missSubtleTrapChance: 0.35,
    cellShortlistSize: 12,
    candidatePoolSize: 12,
    verifyTopCandidates: 0,
    candidateVerifyMs: 0,
    candidateVerifyNodes: 0,
    totalCandidateVerifyCapMs: 0,
    topSelectionPool: 6,
    proofBudgetMs: 250,
    proofMaxNodes: 15_000,
    orderSecondBias: 0.5,
    weights: {
      centrality: 10,
      corridor: 10,
      spacePressure: 10,
      distancePressure: 8,
      spread: 6,
      isolationPenalty: 250,
      overCapacityPenalty: 180,
      noiseAmplitude: 14,
    },
  },
  normal: {
    impossibleCheckMs: 300,
    impossibleCheckNodes: 20_000,
    missSubtleTrapChance: 0,
    cellShortlistSize: 15,
    candidatePoolSize: 16,
    verifyTopCandidates: 5,
    candidateVerifyMs: 60,
    candidateVerifyNodes: 4_000,
    totalCandidateVerifyCapMs: 300,
    topSelectionPool: 3,
    proofBudgetMs: 700,
    proofMaxNodes: 60_000,
    orderSecondBias: 0.65,
    weights: {
      centrality: 16,
      corridor: 24,
      spacePressure: 22,
      distancePressure: 18,
      spread: 12,
      isolationPenalty: 500,
      overCapacityPenalty: 600,
      noiseAmplitude: 3,
    },
  },
  hard: {
    impossibleCheckMs: 750,
    impossibleCheckNodes: 80_000,
    missSubtleTrapChance: 0,
    cellShortlistSize: 18,
    candidatePoolSize: 24,
    verifyTopCandidates: 10,
    candidateVerifyMs: 110,
    candidateVerifyNodes: 12_000,
    totalCandidateVerifyCapMs: 700,
    topSelectionPool: 1,
    proofBudgetMs: 1500,
    proofMaxNodes: 200_000,
    orderSecondBias: 1.0,
    weights: {
      centrality: 18,
      corridor: 32,
      spacePressure: 28,
      distancePressure: 24,
      spread: 14,
      isolationPenalty: 700,
      overCapacityPenalty: 900,
      noiseAmplitude: 0.5,
    },
  },
};

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function resolveRng(options?: AiComputeOptions): RngFn {
  if (options?.rng) {
    return options.rng;
  }
  return createSeededRng(options?.seed);
}

interface VerifiedCandidate {
  candidate: CandidateMove;
  adjustedScore: number;
  verifyStatus: 'solved' | 'timeout' | 'impossible' | 'unverified';
}

function pickWeightedTopCandidate(
  entries: readonly VerifiedCandidate[],
  poolSize: number,
  rng: RngFn,
): CandidateMove {
  const top = entries.slice(0, Math.max(1, Math.min(poolSize, entries.length)));
  if (top.length === 1) {
    return top[0].candidate;
  }

  // Strictly prefer verified-solvable entries, then non-impossible entries, before falling back to top
  const solvedOnly = top.filter((e) => e.verifyStatus === 'solved');
  const nonImpossible =
    solvedOnly.length > 0 ? solvedOnly : top.filter((e) => e.verifyStatus !== 'impossible');
  const pool = nonImpossible.length > 0 ? nonImpossible : top;
  if (pool.length === 1) {
    return pool[0].candidate;
  }

  const minScore = pool[pool.length - 1].adjustedScore;
  const weights = pool.map((e, idx) => {
    const rankDecay = 1 / (idx + 1);
    const delta = Math.max(0, e.adjustedScore - minScore);
    return (1 + delta * 0.08) * rankDecay;
  });

  const pickedIndex = weightedPickIndex(weights, rng);
  return pool[pickedIndex].candidate;
}

/**
 * Synchronous 3-tier AI turn computation for `place` phase.
 * Guarantees returned placements pass `validatePlacement(board, placements, requiredCount)`.
 */
export function computeAiTurnSync(
  state: MatchState,
  difficulty: AiDifficulty,
  options?: AiComputeOptions,
): AiTurnDecision {
  const round = state.currentRound;
  if (!round || state.phase !== 'place') {
    return { type: 'impossible' };
  }

  const board = round.board;
  const requiredCount = getRequiredPlacementCount(round.turnNumber);
  const profile = AI_DIFFICULTY_PROFILES[difficulty];
  const rng = resolveRng(options);

  // 1. Forced Impossible check FIRST (all difficulties)
  if (!canPlace(board, requiredCount)) {
    return { type: 'impossible' };
  }

  const canDeclare = round.canDeclareImpossible && round.turnNumber >= 2;

  // 2. Impossible detection (Turn 2+ only — never declare on Turn 1 when canPlace is true)
  if (canDeclare) {
    const metrics = computeBoardMetrics(board);

    // Obvious sound impossibilities caught on ALL tiers
    if (metrics.isOverCapacity || metrics.hasBoxedInPiece) {
      return { type: 'impossible' };
    }

    // Distance/parity tightened slack < 0 (subtle trap)
    if (metrics.effectiveSlack < 0) {
      if (profile.missSubtleTrapChance <= 0 || rng() >= profile.missSubtleTrapChance) {
        return { type: 'impossible' };
      }
    } else {
      const checkBudgetMs = options?.impossibleCheckBudgetMs ?? profile.impossibleCheckMs;
      const checkMaxNodes = options?.maxNodes ?? profile.impossibleCheckNodes;
      const solveCheck = solveBoard(board, {
        maxTimeMs: checkBudgetMs,
        maxNodes: checkMaxNodes,
      });

      if (solveCheck.status === 'impossible') {
        if (profile.missSubtleTrapChance <= 0 || rng() >= profile.missSubtleTrapChance) {
          return { type: 'impossible' };
        }
      }
    }
  }

  // 3. Candidate move generation
  const candidates = generateCandidateMoves(board, requiredCount, {
    maxCandidates: profile.candidatePoolSize,
    cellShortlistSize: profile.cellShortlistSize,
    weights: profile.weights,
    rng,
  });

  if (candidates.length === 0) {
    const fallback = findFirstLegalPlacement(board, requiredCount);
    if (fallback) {
      return { type: 'place', placements: fallback };
    }
    return { type: 'impossible' };
  }

  let chosenPlacements: PlacementMove[];

  // 4. Difficulty-specific selection & solvability verification
  if (profile.verifyTopCandidates <= 0) {
    // Easy tier: no solver lookahead on candidates, weighted pick among top pool
    const entries: VerifiedCandidate[] = candidates.map((candidate) => ({
      candidate,
      adjustedScore: candidate.score,
      verifyStatus: 'unverified',
    }));
    chosenPlacements = pickWeightedTopCandidate(entries, profile.topSelectionPool, rng).placements;
  } else {
    const verifyStartMs = nowMs();
    const verifyLimit = Math.min(profile.verifyTopCandidates, candidates.length);
    const perCandMs = options?.candidateVerifyBudgetMs ?? profile.candidateVerifyMs;
    const perCandNodes = options?.maxNodes ?? profile.candidateVerifyNodes;
    const isHard = difficulty === 'hard';
    const verified: VerifiedCandidate[] = [];
    let solvedFound = 0;

    for (let i = 0; i < candidates.length; i += 1) {
      if (i >= verifyLimit && solvedFound > 0) {
        break;
      }
      const cand = candidates[i];
      const elapsed = nowMs() - verifyStartMs;
      if (
        elapsed >= profile.totalCandidateVerifyCapMs &&
        (solvedFound >= (isHard ? 2 : 1) || (i >= verifyLimit && verified.length > 0))
      ) {
        break;
      }

      const nextBoard = applyPlacement(board, cand.placements, requiredCount);
      const nextMetrics = computeBoardMetrics(nextBoard);

      if (nextMetrics.isOverCapacity || nextMetrics.hasBoxedInPiece || nextMetrics.effectiveSlack < 0) {
        verified.push({
          candidate: cand,
          adjustedScore: cand.score - (isHard ? 20_000 : 10_000),
          verifyStatus: 'impossible',
        });
        continue;
      }

      let tacticalBonus = 0;
      if (isHard) {
        // Hard AI rewards squeezing remaining effective slack into tight [0, 10] zone while solvable
        if (nextMetrics.effectiveSlack >= 0 && nextMetrics.effectiveSlack <= 10) {
          tacticalBonus += 35 - nextMetrics.effectiveSlack * 2;
        } else if (nextMetrics.effectiveSlack > 10 && nextMetrics.effectiveSlack <= 18) {
          tacticalBonus += 10;
        }
      }

      const check = solveBoard(nextBoard, {
        maxTimeMs: perCandMs,
        maxNodes: perCandNodes,
      });

      if (check.status === 'solved') {
        solvedFound += 1;
        verified.push({
          candidate: cand,
          adjustedScore: cand.score + tacticalBonus + (isHard ? 2_000 : 1_000),
          verifyStatus: 'solved',
        });
      } else if (check.status === 'impossible') {
        verified.push({
          candidate: cand,
          adjustedScore: cand.score - (isHard ? 20_000 : 10_000),
          verifyStatus: 'impossible',
        });
      } else {
        verified.push({
          candidate: cand,
          adjustedScore: cand.score + tacticalBonus * 0.5,
          verifyStatus: 'timeout',
        });
      }
    }

    // Append any unverified tail candidates in case all checked moves were impossible
    for (let i = verified.length; i < candidates.length; i += 1) {
      verified.push({
        candidate: candidates[i],
        adjustedScore: candidates[i].score - 250,
        verifyStatus: 'unverified',
      });
    }

    verified.sort((a, b) => b.adjustedScore - a.adjustedScore);

    if (profile.topSelectionPool <= 1) {
      // Hard tier: deterministic best with tiny near-tie randomization
      const bestScore = verified[0].adjustedScore;
      const nearTies = verified.filter((v) => bestScore - v.adjustedScore <= 0.05);
      const picked =
        nearTies.length > 1
          ? nearTies[Math.floor(rng() * nearTies.length)]
          : verified[0];
      chosenPlacements = picked.candidate.placements;
    } else {
      chosenPlacements = pickWeightedTopCandidate(
        verified,
        profile.topSelectionPool,
        rng,
      ).placements;
    }
  }

  // 5. Final engine safety gate: guarantee 100% valid placement
  if (validatePlacement(board, chosenPlacements, requiredCount).ok) {
    return { type: 'place', placements: chosenPlacements };
  }

  const fallback = findFirstLegalPlacement(board, requiredCount);
  if (fallback) {
    return { type: 'place', placements: fallback };
  }

  return { type: 'impossible' };
}

/**
 * Async wrapper around `computeAiTurnSync` matching the AI engine contract.
 */
export async function computeAiTurn(
  state: MatchState,
  difficulty: AiDifficulty,
  options?: AiComputeOptions,
): Promise<AiTurnDecision> {
  return computeAiTurnSync(state, difficulty, options);
}

/**
 * Synchronous 3-tier AI proof computation for `prove` phase.
 * Always verifies returned proofs via `validateProof`; cleanly returns `'forfeit'` otherwise.
 */
export function computeAiProofSync(
  state: MatchState,
  difficulty: AiDifficulty,
  options?: AiComputeOptions,
): AiProofDecision {
  const round = state.currentRound;
  if (!round || state.phase !== 'prove') {
    return { type: 'forfeit' };
  }

  const board = round.board;
  const profile = AI_DIFFICULTY_PROFILES[difficulty];
  const metrics = computeBoardMetrics(board);

  // Instant fail-fast on sound impossibility
  if (metrics.isOverCapacity || metrics.hasBoxedInPiece || metrics.effectiveSlack < 0) {
    return { type: 'forfeit' };
  }

  const result = solveBoard(board, {
    maxTimeMs: options?.proofBudgetMs ?? profile.proofBudgetMs,
    maxNodes: options?.maxNodes ?? profile.proofMaxNodes,
  });

  if (result.status === 'solved' && validateProof(board, result.proof).ok) {
    return { type: 'submit', proof: result.proof };
  }

  return { type: 'forfeit' };
}

/**
 * Async wrapper around `computeAiProofSync` matching the AI engine contract.
 */
export async function computeAiProof(
  state: MatchState,
  difficulty: AiDifficulty,
  options?: AiComputeOptions,
): Promise<AiProofDecision> {
  return computeAiProofSync(state, difficulty, options);
}

/**
 * Selects `'first'` or `'second'` during `order-choice` phase.
 * Going second grants the first 2-piece turn and the first Impossible-call right.
 */
export function chooseAiOrder(
  state: MatchState,
  difficulty: AiDifficulty,
  options?: AiComputeOptions,
): TurnOrderChoice {
  const rng = resolveRng(options);

  if (difficulty === 'hard') {
    return 'second';
  }

  if (difficulty === 'easy') {
    return rng() < 0.5 ? 'first' : 'second';
  }

  // Normal tier: stronger preference for going second on tight boards or boards with fixed pieces
  let bias = AI_DIFFICULTY_PROFILES.normal.orderSecondBias;
  const upcomingBoardId = state.boardOrder[state.roundNumber - 1];
  if (upcomingBoardId) {
    const preset = getBoardPresetById(upcomingBoardId);
    if (preset) {
      const stats = getBoardStats(preset);
      if (stats.fixedColors.length > 0 || stats.playableCellCount <= 65) {
        bias = 0.8;
      }
    }
  }

  return rng() < bias ? 'second' : 'first';
}

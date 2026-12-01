/**
 * Pure immutable Match & Round State Machine for Color Link.
 *
 * Supports Best-of-5 Campaign (first to 3 points across 5 broadcast-inspired boards)
 * and Single Round matches, deterministic coin toss, loser-chooses-order between
 * rounds, Turn 1 Impossible protection, retryable Proof Mode, all 4 RoundEndReasons,
 * and immutable post-round replay frames.
 *
 * Pure TypeScript — zero React, DOM, or external dependencies.
 */

import { createBoardStateFromPreset, getBoardPreset } from './boards';
import {
  applyPlacement,
  canPlace,
  cloneBoardCells,
  getRequiredPlacementCount,
  validateAndNormalizeProof,
  validateAndSnapshotPlacement,
} from './rules';
import {
  BO5_MAX_ROUNDS,
  BO5_TARGET_SCORE,
  CAMPAIGN_BOARD_IDS,
  OPENING_TURN_PLACEMENT_COUNT,
  PLACEMENT_ERROR_MESSAGE_KEYS,
  SINGLE_MAX_ROUNDS,
  SINGLE_TARGET_SCORE,
  TIMER_PRESETS,
} from './types';
import type {
  BoardPreset,
  CompletedRoundSummary,
  GameSettings,
  MatchState,
  PlacementMove,
  PlacementValidationResult,
  PlayerId,
  ProofSubmission,
  ProofValidationError,
  ReplayFrame,
  RoundEndReason,
  RoundState,
  TimerConfig,
  TimerPreset,
  TurnOrderChoice,
  TurnRecord,
} from './types';

// ============================================================================
// 1. Options & Action Result Types
// ============================================================================

export type RngFn = () => number;

export interface MatchActionOptions {
  /** Wall-clock timestamp in ms (defaults to `Date.now()`). */
  nowMs?: number;
  /** Optional board preset resolver override for custom/test boards. */
  getPreset?: (boardId: string) => BoardPreset;
}

export interface CreateMatchOptions extends MatchActionOptions {
  /** Injectable RNG returning `[0, 1)` for Round 1 coin toss (`rng() < 0.5 ? 0 : 1`). */
  rng?: RngFn;
  /** Explicit Round 1 starter override (bypasses RNG). */
  initialStarter?: PlayerId;
  /** Custom board ID sequence override. */
  boardOrder?: string[];
  /** If true, immediately enters Round 1 `'place'` instead of pausing in `'coin-toss'`. */
  skipCoinTossPhase?: boolean;
}

export interface StartRoundOptions extends MatchActionOptions {
  /** Optional explicit firstPlayer override (falls back to `state.coinTossWinner` only in `'coin-toss'`). */
  firstPlayer?: PlayerId;
}

export type SubmitPlacementError =
  | Extract<PlacementValidationResult, { ok: false }>
  | {
      ok: false;
      code: 'invalid-phase' | 'cannot-place';
      messageKey: string;
    };

export type SubmitPlacementResult =
  | { ok: true; state: MatchState }
  | { ok: false; state: MatchState; error: SubmitPlacementError };

export type DeclareImpossibleResult =
  | { ok: true; state: MatchState }
  | {
      ok: false;
      state: MatchState;
      reason: 'invalid-phase' | 'cannot-declare-on-turn-1';
    };

export type SubmitProofResult =
  | { ok: true; state: MatchState }
  | { ok: false; state: MatchState; errors: ProofValidationError[] };

// ============================================================================
// 2. Pure Helpers
// ============================================================================

/** Returns the opponent of `player` (`0 -> 1`, `1 -> 0`). */
export function otherPlayer(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

/** Returns a fresh copy of the timer durations for a given preset. */
export function getTimerConfig(preset: TimerPreset): TimerConfig {
  return { ...TIMER_PRESETS[preset] };
}

/** Returns the configured timer duration in seconds for the current match phase, or `null` if untimed. */
export function getCurrentPhaseDurationSec(state: MatchState): number | null {
  const cfg = TIMER_PRESETS[state.settings.timerPreset];
  switch (state.phase) {
    case 'place':
      return cfg.placeSec;
    case 'prove':
      return cfg.proveSec;
    case 'order-choice':
      return cfg.choiceSec;
    case 'lobby':
    case 'coin-toss':
    case 'round-end':
    case 'match-end':
      return null;
  }
}

function cloneSettings(settings: GameSettings): GameSettings {
  const cloned: GameSettings = {
    mode: settings.mode,
    difficulty: settings.difficulty,
    format: settings.format,
    timerPreset: settings.timerPreset,
    selectedBoardId: settings.selectedBoardId,
  };
  if (settings.playerNames !== undefined) {
    cloned.playerNames = [settings.playerNames[0], settings.playerNames[1]];
  }
  return cloned;
}

function resolveBoardOrder(
  settings: GameSettings,
  customBoardOrder?: readonly string[],
): string[] {
  if (customBoardOrder && customBoardOrder.length > 0) {
    return [...customBoardOrder];
  }
  return settings.format === 'bo5'
    ? [...CAMPAIGN_BOARD_IDS]
    : [settings.selectedBoardId];
}

function createInitialRoundState(
  roundNumber: number,
  presetId: string,
  firstPlayer: PlayerId,
  nowMs: number,
  getPreset: (boardId: string) => BoardPreset,
): RoundState {
  const preset = getPreset(presetId);
  const board = createBoardStateFromPreset(preset);
  return {
    roundNumber,
    board,
    initialBoardSnapshot: cloneBoardCells(board.cells),
    firstPlayer,
    activePlayer: firstPlayer,
    turnNumber: 1,
    requiredPlacements: OPENING_TURN_PLACEMENT_COUNT,
    canPlaceMove: canPlace(board, OPENING_TURN_PLACEMENT_COUNT),
    canDeclareImpossible: false,
    declarer: null,
    prover: null,
    history: [],
    submittedProof: null,
    winner: null,
    endReason: null,
    startedAtMs: nowMs,
    turnStartedAtMs: nowMs,
    endedAtMs: null,
  };
}

function concludeRound(
  state: MatchState,
  winner: PlayerId,
  endReason: RoundEndReason,
  submittedProof: ProofSubmission | null,
  nowMs: number,
): MatchState {
  const round = state.currentRound;
  if (round === null) {
    return state;
  }

  const nextScores: [number, number] = [state.scores[0], state.scores[1]];
  nextScores[winner] += 1;

  const matchWinner: PlayerId | null =
    nextScores[winner] >= state.targetScore ? winner : null;

  const finishedRound: RoundState = {
    ...round,
    winner,
    endReason,
    submittedProof,
    canPlaceMove: false,
    canDeclareImpossible: false,
    endedAtMs: nowMs,
  };

  const summary: CompletedRoundSummary = {
    roundNumber: round.roundNumber,
    presetId: round.board.presetId,
    winner,
    endReason,
    turnsPlayed: round.history.length,
    declarer: round.declarer,
    prover: round.prover,
  };

  return {
    ...state,
    phase: 'round-end',
    scores: nextScores,
    currentRound: finishedRound,
    completedRounds: [...state.completedRounds, summary],
    orderChooser: null,
    matchWinner,
    phaseStartedAtMs: nowMs,
  };
}

// ============================================================================
// 3. Match Lifecycle & State Transitions
// ============================================================================

/** Creates a fresh Lobby state configured with the provided `GameSettings`. */
export function createLobbyState(
  settings: GameSettings,
  opts?: MatchActionOptions,
): MatchState {
  const nowMs = opts?.nowMs ?? Date.now();
  const isBo5 = settings.format === 'bo5';

  return {
    phase: 'lobby',
    settings: cloneSettings(settings),
    targetScore: isBo5 ? BO5_TARGET_SCORE : SINGLE_TARGET_SCORE,
    maxRounds: isBo5 ? BO5_MAX_ROUNDS : SINGLE_MAX_ROUNDS,
    scores: [0, 0],
    roundNumber: 0,
    boardOrder: resolveBoardOrder(settings),
    currentRound: null,
    completedRounds: [],
    orderChooser: null,
    coinTossWinner: null,
    matchWinner: null,
    phaseStartedAtMs: nowMs,
  };
}

/**
 * Starts a new match from `settings`, resolving the Round 1 coin toss deterministically
 * (via `opts.initialStarter` or `opts.rng`). Enters `'coin-toss'` by default, or
 * jumps directly into Round 1 `'place'` when `opts.skipCoinTossPhase` is `true`.
 */
export function createMatch(
  settings: GameSettings,
  opts?: CreateMatchOptions,
): MatchState {
  const nowMs = opts?.nowMs ?? Date.now();
  const isBo5 = settings.format === 'bo5';
  const rng = opts?.rng ?? Math.random;
  const coinTossWinner: PlayerId =
    opts?.initialStarter !== undefined
      ? opts.initialStarter
      : rng() < 0.5
        ? 0
        : 1;

  const coinTossState: MatchState = {
    phase: 'coin-toss',
    settings: cloneSettings(settings),
    targetScore: isBo5 ? BO5_TARGET_SCORE : SINGLE_TARGET_SCORE,
    maxRounds: isBo5 ? BO5_MAX_ROUNDS : SINGLE_MAX_ROUNDS,
    scores: [0, 0],
    roundNumber: 1,
    boardOrder: resolveBoardOrder(settings, opts?.boardOrder),
    currentRound: null,
    completedRounds: [],
    orderChooser: null,
    coinTossWinner,
    matchWinner: null,
    phaseStartedAtMs: nowMs,
  };

  if (opts?.skipCoinTossPhase === true) {
    const startOpts: StartRoundOptions = {
      nowMs,
      firstPlayer: coinTossWinner,
    };
    if (opts.getPreset !== undefined) {
      startOpts.getPreset = opts.getPreset;
    }
    return startRound(coinTossState, startOpts);
  }

  return coinTossState;
}

/**
 * Begins the active round from `'coin-toss'` (or `'order-choice'`), loading the
 * scheduled board preset and transitioning into `'place'` at Turn 1.
 */
export function startRound(
  state: MatchState,
  opts?: StartRoundOptions,
): MatchState {
  if (state.phase !== 'coin-toss' && state.phase !== 'order-choice') {
    return state;
  }

  const firstPlayer =
    state.phase === 'coin-toss'
      ? (opts?.firstPlayer ?? state.coinTossWinner)
      : (opts?.firstPlayer ?? null);
  if (firstPlayer === null) {
    return state;
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const resolvePreset = opts?.getPreset ?? getBoardPreset;
  const roundNumber = state.roundNumber >= 1 ? state.roundNumber : 1;
  const presetId =
    state.boardOrder[roundNumber - 1] ??
    state.boardOrder[state.boardOrder.length - 1];

  const round = createInitialRoundState(
    roundNumber,
    presetId,
    firstPlayer,
    nowMs,
    resolvePreset,
  );

  return {
    ...state,
    phase: 'place',
    roundNumber,
    currentRound: round,
    orderChooser: null,
    phaseStartedAtMs: nowMs,
  };
}

/**
 * Records the previous round loser's `'first'` or `'second'` choice during
 * `'order-choice'` and starts the next round in `'place'`.
 */
export function chooseOrder(
  state: MatchState,
  choice: TurnOrderChoice,
  opts?: MatchActionOptions,
): MatchState {
  if (state.phase !== 'order-choice' || state.orderChooser === null) {
    return state;
  }

  const firstPlayer: PlayerId =
    choice === 'first' ? state.orderChooser : otherPlayer(state.orderChooser);

  const startOpts: StartRoundOptions = {
    firstPlayer,
  };
  if (opts?.nowMs !== undefined) {
    startOpts.nowMs = opts.nowMs;
  }
  if (opts?.getPreset !== undefined) {
    startOpts.getPreset = opts.getPreset;
  }

  return startRound(state, startOpts);
}

/**
 * Handles expiration of the between-round order choice timer:
 * auto-assigns `'second'` to the previous round's loser (`orderChooser`),
 * so the previous round's winner goes first.
 */
export function handleOrderChoiceTimeout(
  state: MatchState,
  opts?: MatchActionOptions,
): MatchState {
  if (state.phase !== 'order-choice' || state.orderChooser === null) {
    return state;
  }
  return chooseOrder(state, 'second', opts);
}

/**
 * Validates and commits the active player's placement turn (`1` piece on Turn 1,
 * `2` distinct colors on Turn 2+), advancing to the opponent's turn.
 */
export function submitPlacement(
  state: MatchState,
  moves: readonly PlacementMove[],
  opts?: MatchActionOptions,
): SubmitPlacementResult {
  if (state.phase !== 'place' || state.currentRound === null) {
    return {
      ok: false,
      state,
      error: {
        ok: false,
        code: 'invalid-phase',
        messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['wrong-count'],
      },
    };
  }

  const round = state.currentRound;
  if (!round.canPlaceMove) {
    return {
      ok: false,
      state,
      error: {
        ok: false,
        code: 'cannot-place',
        messageKey: 'place.instructionForcedImpossible',
      },
    };
  }

  const validation = validateAndSnapshotPlacement(
    round.board,
    moves,
    round.requiredPlacements,
  );
  if (!validation.ok) {
    return {
      ok: false,
      state,
      error: validation,
    };
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const normalizedMoves = validation.moves;
  const nextBoard = applyPlacement(
    round.board,
    normalizedMoves,
    round.requiredPlacements,
  );
  const record: TurnRecord = {
    turnNumber: round.turnNumber,
    player: round.activePlayer,
    action: 'place',
    placements: normalizedMoves.map((m) => ({
      color: m.color,
      r: m.r,
      c: m.c,
    })),
    timestampMs: nowMs,
    boardSnapshot: cloneBoardCells(nextBoard.cells),
  };

  const nextTurnNumber = round.turnNumber + 1;
  const nextRequired = getRequiredPlacementCount(nextTurnNumber);
  const nextActivePlayer = otherPlayer(round.activePlayer);

  const nextRound: RoundState = {
    ...round,
    board: nextBoard,
    activePlayer: nextActivePlayer,
    turnNumber: nextTurnNumber,
    requiredPlacements: nextRequired,
    canPlaceMove: canPlace(nextBoard, nextRequired),
    canDeclareImpossible: true,
    history: [...round.history, record],
    turnStartedAtMs: nowMs,
  };

  return {
    ok: true,
    state: {
      ...state,
      currentRound: nextRound,
      phaseStartedAtMs: nowMs,
    },
  };
}

/**
 * Active player declares Impossible on Turn 2+, transitioning `'place' -> 'prove'`
 * with the immediately preceding placer designated as `prover`.
 * Rejected on Turn 1 (`'cannot-declare-on-turn-1'`).
 */
export function declareImpossible(
  state: MatchState,
  opts?: MatchActionOptions,
): DeclareImpossibleResult {
  if (state.phase !== 'place' || state.currentRound === null) {
    return {
      ok: false,
      state,
      reason: 'invalid-phase',
    };
  }

  const round = state.currentRound;
  if (!round.canDeclareImpossible || round.turnNumber <= 1 || round.history.length === 0) {
    return {
      ok: false,
      state,
      reason: 'cannot-declare-on-turn-1',
    };
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const declarer = round.activePlayer;
  const prover = otherPlayer(declarer);
  const record: TurnRecord = {
    turnNumber: round.turnNumber,
    player: declarer,
    action: 'impossible',
    timestampMs: nowMs,
    boardSnapshot: cloneBoardCells(round.board.cells),
  };

  const nextRound: RoundState = {
    ...round,
    activePlayer: prover,
    canPlaceMove: false,
    canDeclareImpossible: false,
    declarer,
    prover,
    history: [...round.history, record],
    turnStartedAtMs: nowMs,
  };

  return {
    ok: true,
    state: {
      ...state,
      phase: 'prove',
      currentRound: nextRound,
      phaseStartedAtMs: nowMs,
    },
  };
}

/**
 * Validates the Prover's proof submission during `'prove'`.
 * - If invalid: returns `{ ok: false, state, errors }` WITHOUT ending the round or mutating timers/scores.
 * - If valid: awards +1 point to `prover` (`endReason: 'proved'`) and transitions to `'round-end'`.
 */
export function submitProof(
  state: MatchState,
  proof: ProofSubmission,
  opts?: MatchActionOptions,
): SubmitProofResult {
  if (
    state.phase !== 'prove' ||
    state.currentRound === null ||
    state.currentRound.prover === null
  ) {
    return {
      ok: false,
      state,
      errors: [],
    };
  }

  const validation = validateAndNormalizeProof(state.currentRound.board, proof);
  if (!validation.ok) {
    return {
      ok: false,
      state,
      errors: validation.errors,
    };
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const nextState = concludeRound(
    state,
    state.currentRound.prover,
    'proved',
    validation.normalizedProof,
    nowMs,
  );

  return {
    ok: true,
    state: nextState,
  };
}

/** Prover manually forfeits Proof Mode -> Declarer wins (+1 pt, `endReason: 'forfeit'`). */
export function forfeitProof(
  state: MatchState,
  opts?: MatchActionOptions,
): MatchState {
  if (
    state.phase !== 'prove' ||
    state.currentRound === null ||
    state.currentRound.declarer === null
  ) {
    return state;
  }

  const nowMs = opts?.nowMs ?? Date.now();
  return concludeRound(state, state.currentRound.declarer, 'forfeit', null, nowMs);
}

/** Proof timer expires without a valid proof -> Declarer wins (+1 pt, `endReason: 'unproved'`). */
export function handleProofTimeout(
  state: MatchState,
  opts?: MatchActionOptions,
): MatchState {
  if (
    state.phase !== 'prove' ||
    state.currentRound === null ||
    state.currentRound.declarer === null
  ) {
    return state;
  }

  const nowMs = opts?.nowMs ?? Date.now();
  return concludeRound(state, state.currentRound.declarer, 'unproved', null, nowMs);
}

/** Placement timer expires -> Opponent wins (+1 pt, `endReason: 'late'`). */
export function handlePlacementTimeout(
  state: MatchState,
  opts?: MatchActionOptions,
): MatchState {
  if (state.phase !== 'place' || state.currentRound === null) {
    return state;
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const round = state.currentRound;
  const record: TurnRecord = {
    turnNumber: round.turnNumber,
    player: round.activePlayer,
    action: 'timeout',
    timestampMs: nowMs,
    boardSnapshot: cloneBoardCells(round.board.cells),
  };

  const stateWithTimeout: MatchState = {
    ...state,
    currentRound: {
      ...round,
      history: [...round.history, record],
    },
  };

  const winner = otherPlayer(round.activePlayer);
  return concludeRound(stateWithTimeout, winner, 'late', null, nowMs);
}

/**
 * Advances out of `'round-end'`:
 * - To `'match-end'` if `matchWinner !== null` or `roundNumber >= maxRounds`.
 * - To `'order-choice'` for the next round with the previous round's loser as `orderChooser`.
 */
export function advanceToNextRound(
  state: MatchState,
  opts?: MatchActionOptions,
): MatchState {
  if (
    state.phase !== 'round-end' ||
    state.currentRound === null ||
    state.currentRound.winner === null
  ) {
    return state;
  }

  const nowMs = opts?.nowMs ?? Date.now();
  if (state.matchWinner !== null || state.roundNumber >= state.maxRounds) {
    return {
      ...state,
      phase: 'match-end',
      orderChooser: null,
      phaseStartedAtMs: nowMs,
    };
  }

  const loser = otherPlayer(state.currentRound.winner);
  return {
    ...state,
    phase: 'order-choice',
    roundNumber: state.roundNumber + 1,
    currentRound: null,
    orderChooser: loser,
    phaseStartedAtMs: nowMs,
  };
}

/**
 * Builds immutable step-by-step replay frames for a round:
 * - Frame 0: initial board before Turn 1
 * - Frames 1..N: each recorded turn action & board snapshot
 */
export function buildReplayFrames(round: RoundState): ReplayFrame[] {
  const frames: ReplayFrame[] = [
    {
      stepIndex: 0,
      turnNumber: 0,
      player: null,
      action: 'initial',
      boardSnapshot: cloneBoardCells(round.initialBoardSnapshot),
    },
  ];

  for (let i = 0; i < round.history.length; i += 1) {
    const record = round.history[i];
    const frame: ReplayFrame = {
      stepIndex: i + 1,
      turnNumber: record.turnNumber,
      player: record.player,
      action: record.action,
      boardSnapshot: cloneBoardCells(record.boardSnapshot),
    };
    if (record.placements !== undefined) {
      frame.placements = record.placements.map((m) => ({
        color: m.color,
        r: m.r,
        c: m.c,
      }));
    }
    frames.push(frame);
  }

  return frames;
}

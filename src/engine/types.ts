/**
 * Shared immutable-friendly TypeScript contracts & game constants for Color Link.
 *
 * Pure TypeScript only — zero React, DOM, or external dependencies.
 * All state structures are plain JSON / structuredClone serializable so they can
 * pass directly across Web Worker `postMessage` boundaries.
 */

// ============================================================================
// 1. Players, Colors & Core Rule Constants
// ============================================================================

/** Player identifier: `0` = Player 1 (Human), `1` = Player 2 (Human in local mode or AI). */
export type PlayerId = 0 | 1;

/** Ordered tuple of the 14 shared pool colors (2 pieces per color = 28 total). */
export const POOL_COLORS = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
] as const;

/** One of the 14 shared pool colors ('A'..'N'). */
export type PoolColor = (typeof POOL_COLORS)[number];

/** Ordered tuple of optional pre-placed board-fixed colors ('X' black, 'Y' white, 'Z' optional). */
export const FIXED_COLORS = ['X', 'Y', 'Z'] as const;

/** Board-fixed pre-placed color ('X' | 'Y' | 'Z'). */
export type FixedColor = (typeof FIXED_COLORS)[number];

/** Any piece color that can appear on a Color Link board. */
export type PieceColor = PoolColor | FixedColor;

/** All 17 piece colors (14 pool + 3 fixed). */
export const ALL_PIECE_COLORS = [...POOL_COLORS, ...FIXED_COLORS] as const;

/** Minimum orthogonal path length (inclusive of both endpoints) required for every pair. */
export const MIN_PATH_LENGTH = 6;

/** Number of pieces per pool color ('A'..'N'). */
export const PIECES_PER_POOL_COLOR = 2;

/** Number of distinct pool colors ('A'..'N'). */
export const TOTAL_POOL_COLORS = 14;

/** Total shared pieces in the supply pool (14 × 2 = 28). */
export const TOTAL_POOL_PIECES = 28;

/** Pieces placed on Turn 1 of every round. */
export const OPENING_TURN_PLACEMENT_COUNT = 1;

/** Pieces of strictly different colors placed on Turn 2+ of every round. */
export const STANDARD_TURN_PLACEMENT_COUNT = 2;

/** Score required to win a Best-of-5 campaign match. */
export const BO5_TARGET_SCORE = 3;

/** Maximum rounds in a Best-of-5 campaign match. */
export const BO5_MAX_ROUNDS = 5;

/** Score required to win a Single Round match. */
export const SINGLE_TARGET_SCORE = 1;

/** Maximum rounds in a Single Round match. */
export const SINGLE_MAX_ROUNDS = 1;

/** Pure runtime type guard for PoolColor ('A'..'N'). */
export function isPoolColor(value: string): value is PoolColor {
  return (POOL_COLORS as readonly string[]).includes(value);
}

/** Pure runtime type guard for FixedColor ('X' | 'Y' | 'Z'). */
export function isFixedColor(value: string): value is FixedColor {
  return (FIXED_COLORS as readonly string[]).includes(value);
}

/** Pure runtime type guard for PieceColor ('A'..'N' | 'X' | 'Y' | 'Z'). */
export function isPieceColor(value: string): value is PieceColor {
  return isPoolColor(value) || isFixedColor(value);
}

/** Visual & accessibility metadata for a single piece color (consumed by palette & UI). */
export interface PieceColorMeta {
  color: PieceColor;
  /** Primary high-contrast fill hex color for piece tile and path stroke. */
  hex: string;
  /** Lighter accent/glow hex color for active path illumination. */
  glowHex: string;
  /** High-contrast foreground letter color ('#FFFFFF' or '#0B0F19'). */
  textHex: string;
  /** True for board-fixed pieces ('X' | 'Y' | 'Z'). */
  isFixed: boolean;
}

// ============================================================================
// 2. Grid Coordinates, Board Presets & Serializable Board State
// ============================================================================

/** 0-indexed grid coordinate (flat index `idx = r * width + c`). */
export interface CellCoord {
  r: number;
  c: number;
}

/** Semantic category of a board cell (matches `data-cell-type` contract). */
export type CellType = 'empty' | 'wall' | 'piece';

/** Allowed characters in a `BoardPreset.layout` row string. */
export type PresetLayoutChar = FixedColor | '.' | '#';

/** Cell value stored in `BoardState.cells` and `TurnRecord.boardSnapshot`. */
export type BoardCellChar = PieceColor | '.' | '#';

export type BoardCategory = 'campaign' | 'tactical';
export type BoardDifficulty = 'easy' | 'medium' | 'hard';
export type CampaignRoundNumber = 1 | 2 | 3 | 4 | 5;

/** Canonical IDs for the 5 broadcast-inspired campaign boards. */
export const CAMPAIGN_BOARD_IDS = [
  'campaign-r1',
  'campaign-r2',
  'campaign-r3',
  'campaign-r4',
  'campaign-r5',
] as const;

/** Canonical IDs for the 10 curated tactical boards. */
export const TACTICAL_BOARD_IDS = [
  'classic-7x7',
  'donut',
  'four-rooms',
  'frame',
  'pillar-forest',
  'stairs',
  'h-shape',
  'zigzag',
  'heart',
  'hourglass',
] as const;

/** All 15 curated board preset IDs. */
export const KNOWN_BOARD_IDS = [
  ...CAMPAIGN_BOARD_IDS,
  ...TACTICAL_BOARD_IDS,
] as const;

export type KnownBoardId = (typeof KNOWN_BOARD_IDS)[number];

/** Static definition of a playable Color Link board preset. */
export interface BoardPreset {
  id: string;
  category: BoardCategory;
  campaignRound?: CampaignRoundNumber;
  difficulty: BoardDifficulty;
  width: number;
  height: number;
  /** Row strings of length `width` using '.', '#', 'X', 'Y', 'Z'. */
  layout: string[];
  /** Optional explicit i18n key for board name (defaults to `board.${id}.name`). */
  nameKey?: string;
  /** Optional explicit i18n key for board description (defaults to `board.${id}.desc`). */
  descriptionKey?: string;
}

/** A single piece positioned on the board. */
export interface PlacedPiece {
  color: PieceColor;
  r: number;
  c: number;
  /** True for pre-placed fixed board pieces ('X', 'Y', 'Z'); false for player-placed pieces. */
  fixed: boolean;
}

/**
 * Pure, serializable board state shared across engine, solver, Web Worker, and UI.
 * Never mutate in place — engine transitions return new `BoardState` snapshots.
 */
export interface BoardState {
  presetId: string;
  width: number;
  height: number;
  /** 2D grid `[r][c]` with `'.'` (empty), `'#'` (wall), `'A'..'N'` (placed), or `'X'|'Y'|'Z'` (fixed). */
  cells: BoardCellChar[][];
  /** Pre-placed fixed pieces (`X`, `Y`, `Z`) belonging to the board preset. */
  fixedPieces: PlacedPiece[];
  /** Player-placed pieces (`A`..`N`) committed during the placement phase. */
  placedPieces: PlacedPiece[];
  /** Remaining pieces in the shared pool for each PoolColor (0, 1, or 2). */
  poolRemaining: Record<PoolColor, number>;
  /** Total non-wall playable cells on this board (constant for a given preset). */
  playableCellCount: number;
  /** Current number of empty `'.'` cells available for pieces or paths. */
  emptyCellCount: number;
}

// ============================================================================
// 3. Modes, Match Settings, Timers & Phases
// ============================================================================

export type GameMode = 'ai' | 'local';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
export type MatchFormat = 'bo5' | 'single';
export type TimerPreset = 'unlimited' | 'fast' | 'official';
export type TurnOrderChoice = 'first' | 'second';

/** Per-phase timer durations in seconds (`null` = unlimited / no countdown). */
export interface TimerConfig {
  placeSec: number | null;
  proveSec: number | null;
  choiceSec: number | null;
}

/** Default timer preset: Unlimited (no per-turn countdown). */
export const DEFAULT_TIMER_PRESET: TimerPreset = 'unlimited';

/** Built-in timer presets (unlimited, web-friendly fast, and official). */
export const TIMER_PRESETS = {
  unlimited: { placeSec: null, proveSec: null, choiceSec: null },
  fast: { placeSec: 90, proveSec: 150, choiceSec: 45 },
  official: { placeSec: 180, proveSec: 300, choiceSec: 180 },
} as const satisfies Record<TimerPreset, TimerConfig>;

export type MatchPhase =
  | 'lobby'
  | 'coin-toss'
  | 'order-choice'
  | 'place'
  | 'prove'
  | 'round-end'
  | 'match-end';

/**
 * Reason a round concluded:
 * - `'proved'`: Prover submitted a valid proof (Prover +1 pt)
 * - `'forfeit'`: Prover manually forfeited during Proof Mode (Declarer +1 pt)
 * - `'unproved'`: Proof timer expired without a valid proof (Declarer +1 pt)
 * - `'late'`: Active player timed out during Placement Mode (Opponent +1 pt)
 */
export type RoundEndReason = 'proved' | 'forfeit' | 'unproved' | 'late';

/** Match configuration chosen on the Lobby screen. */
export interface GameSettings {
  mode: GameMode;
  difficulty: AiDifficulty;
  format: MatchFormat;
  timerPreset: TimerPreset;
  /** Selected preset ID used in `'single'` format (in `'bo5'`, campaign R1–R5 boards are used). */
  selectedBoardId: string;
  /** Optional custom player labels `[Player 1, Player 2/AI]`. */
  playerNames?: [string, string];
}

// ============================================================================
// 4. Placement & Proof Contracts
// ============================================================================

/** A single piece placement in a turn. */
export interface PlacementMove {
  color: PoolColor;
  r: number;
  c: number;
}

export type PlacementValidationErrorCode =
  | 'wrong-count'
  | 'same-color'
  | 'color-exhausted'
  | 'out-of-bounds'
  | 'cell-wall'
  | 'cell-occupied'
  | 'duplicate-cell'
  | 'invalid-color';

/** Canonical i18n message keys for placement validation errors. */
export const PLACEMENT_ERROR_MESSAGE_KEYS = {
  'wrong-count': 'place.error.wrongCount',
  'same-color': 'place.error.sameColor',
  'color-exhausted': 'place.error.colorExhausted',
  'out-of-bounds': 'place.error.outOfBounds',
  'cell-wall': 'place.error.cellWall',
  'cell-occupied': 'place.error.cellOccupied',
  'duplicate-cell': 'place.error.duplicateCell',
  'invalid-color': 'place.error.invalidColor',
} as const satisfies Record<PlacementValidationErrorCode, string>;

export type PlacementValidationResult =
  | { ok: true }
  | {
      ok: false;
      code: PlacementValidationErrorCode;
      messageKey: string;
      cells?: CellCoord[];
      color?: PoolColor;
    };

/** Placement of the missing partner piece for an unpaired color during Proof Mode. */
export interface ProofPartnerPlacement {
  color: PoolColor;
  r: number;
  c: number;
}

/** Complete proof payload submitted by the Prover (or produced by the Solver/AI). */
export interface ProofSubmission {
  /** Exactly one partner placement per color that currently has 1 piece on the board. */
  partners: ProofPartnerPlacement[];
  /**
   * Orthogonal simple paths keyed by `PieceColor` (e.g., `'A'`, `'X'`).
   * Each path starts at one piece of that color, ends at its partner, and has length >= 6.
   */
  paths: Record<string, CellCoord[]>;
}

/** Interactive working draft held by UI/state during Proof Mode prior to submission. */
export interface ProofDraft {
  partners: Partial<Record<PoolColor, CellCoord>>;
  paths: Record<string, CellCoord[]>;
}

/** Deterministic O(W × H) proof validation error codes. */
export type ProofValidationErrorCode =
  | 'bad-partners'
  | 'pair-missing'
  | 'wrong-ends'
  | 'not-adjacent'
  | 'through-wall'
  | 'through-piece'
  | 'paths-overlap'
  | 'path-too-short'
  | 'out-of-bounds';

/** Canonical i18n message keys for proof validation errors (1:1 with ProofValidationErrorCode). */
export const PROOF_ERROR_MESSAGE_KEYS = {
  'bad-partners': 'proof.error.badPartners',
  'pair-missing': 'proof.error.pairMissing',
  'wrong-ends': 'proof.error.wrongEnds',
  'not-adjacent': 'proof.error.notAdjacent',
  'through-wall': 'proof.error.throughWall',
  'through-piece': 'proof.error.throughPiece',
  'paths-overlap': 'proof.error.pathsOverlap',
  'path-too-short': 'proof.error.pathTooShort',
  'out-of-bounds': 'proof.error.outOfBounds',
} as const satisfies Record<ProofValidationErrorCode, string>;

export interface ProofValidationError {
  code: ProofValidationErrorCode;
  color?: PieceColor;
  cells?: CellCoord[];
  messageKey: string;
}

export type ProofValidationResult =
  | { ok: true }
  | { ok: false; errors: ProofValidationError[] };

// ============================================================================
// 5. Turn History, Round State, Match State & Replay
// ============================================================================

export type TurnActionType = 'place' | 'impossible' | 'timeout';

/** Immutable record of a single turn in a round. */
export interface TurnRecord {
  turnNumber: number;
  player: PlayerId;
  action: TurnActionType;
  placements?: PlacementMove[];
  timestampMs: number;
  boardSnapshot: BoardCellChar[][];
}

/** Single frame used by the post-round Replay Viewer (step 0 = initial board). */
export interface ReplayFrame {
  stepIndex: number;
  turnNumber: number;
  player: PlayerId | null;
  action: 'initial' | TurnActionType;
  placements?: PlacementMove[];
  boardSnapshot: BoardCellChar[][];
}

/** Complete state of the currently active (or just finished) round. */
export interface RoundState {
  roundNumber: number;
  board: BoardState;
  /** Snapshot of `board.cells` before Turn 1 (used as frame 0 in replay). */
  initialBoardSnapshot: BoardCellChar[][];
  firstPlayer: PlayerId;
  /** Active player (placer in 'place', prover in 'prove'). */
  activePlayer: PlayerId;
  /** 1-indexed turn counter within this round. */
  turnNumber: number;
  /** Required placement count for the current turn: 1 on Turn 1, 2 on Turn 2+. */
  requiredPlacements: 1 | 2;
  /**
   * False when `< requiredPlacements` empty cells OR `< requiredPlacements` distinct pool colors
   * remain (including 27-piece exhaustion), forcing an Impossible declaration.
   */
  canPlaceMove: boolean;
  /** False on Turn 1 before any placement occurs; true from Turn 2 onward. */
  canDeclareImpossible: boolean;
  /** Player who declared Impossible, or null during placement. */
  declarer: PlayerId | null;
  /** Previous placer required to prove the board, or null during placement. */
  prover: PlayerId | null;
  /** Ordered list of all committed turns in this round. */
  history: TurnRecord[];
  /** Validated winning proof if `endReason === 'proved'`, otherwise null. */
  submittedProof: ProofSubmission | null;
  winner: PlayerId | null;
  endReason: RoundEndReason | null;
  startedAtMs: number;
  /** Timestamp when the current turn (or proof phase) started for drift-free countdowns. */
  turnStartedAtMs: number;
  endedAtMs: number | null;
}

/** Compact summary stored for each finished round in a match. */
export interface CompletedRoundSummary {
  roundNumber: number;
  presetId: string;
  winner: PlayerId;
  endReason: RoundEndReason;
  turnsPlayed: number;
  declarer: PlayerId | null;
  prover: PlayerId | null;
}

/** Top-level serializable match state owned by the pure engine and held in React state. */
export interface MatchState {
  phase: MatchPhase;
  settings: GameSettings;
  targetScore: number;
  maxRounds: number;
  /** `[player0Score, player1Score]`. */
  scores: [number, number];
  /** Current round number (0 in lobby, 1..maxRounds during match). */
  roundNumber: number;
  /** Ordered preset IDs for the match (5 campaign boards in bo5, 1 selected board in single). */
  boardOrder: string[];
  /** Active or just-completed round, or null while in lobby. */
  currentRound: RoundState | null;
  completedRounds: CompletedRoundSummary[];
  /** Previous round loser eligible to choose First/Second during `'order-choice'`. */
  orderChooser: PlayerId | null;
  /** Winner of the Round 1 coin toss (goes first in Round 1). */
  coinTossWinner: PlayerId | null;
  /** Match winner once a player reaches `targetScore`, otherwise null. */
  matchWinner: PlayerId | null;
  /** Timestamp when the current phase began (used for choice/place/prove timers). */
  phaseStartedAtMs: number;
}

// ============================================================================
// 6. AI, Bounded Solver & Web Worker Protocol Contracts
// ============================================================================

export interface SolveOptions {
  /** Soft wall-clock budget in milliseconds. */
  maxTimeMs?: number;
  /** Hard node expansion limit before returning `'timeout'`. */
  maxNodes?: number;
}

export type SolveResult =
  | {
      status: 'solved';
      proof: ProofSubmission;
      nodesVisited: number;
      elapsedMs: number;
    }
  | {
      status: 'impossible';
      reason: string;
      nodesVisited: number;
      elapsedMs: number;
    }
  | {
      status: 'timeout';
      nodesVisited: number;
      elapsedMs: number;
    };

export type AiTurnDecision =
  | { type: 'place'; placements: PlacementMove[] }
  | { type: 'impossible' };

export type AiProofDecision =
  | { type: 'submit'; proof: ProofSubmission }
  | { type: 'forfeit' };

/** Messages sent from the main thread to the AI/Solver Web Worker. */
export type AiWorkerRequest =
  | { requestId: string; type: 'solve'; board: BoardState; options?: SolveOptions }
  | { requestId: string; type: 'ai-turn'; state: MatchState; difficulty: AiDifficulty }
  | { requestId: string; type: 'ai-proof'; state: MatchState; difficulty: AiDifficulty };

/** Messages sent from the AI/Solver Web Worker back to the main thread. */
export type AiWorkerResponse =
  | { requestId: string; type: 'solve-result'; result: SolveResult }
  | { requestId: string; type: 'ai-turn-result'; decision: AiTurnDecision }
  | { requestId: string; type: 'ai-proof-result'; decision: AiProofDecision }
  | { requestId: string; type: 'error'; message: string };

// ============================================================================
// 7. Scratchpad Overlay Contract
// ============================================================================

/**
 * Personal trial-path memo overlay drawn during placement mode.
 * Keys are PieceColor strings (or scratchpad color/lane IDs); values are ordered cell paths.
 * Strictly client-local and auto-cleared on turn handoff in local 2P mode.
 */
export type ScratchpadPaths = Record<string, CellCoord[]>;

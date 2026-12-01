import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  advanceToNextRound,
  buildReplayFrames,
  chooseOrder as engineChooseOrder,
  createLobbyState,
  createMatch,
  declareImpossible as engineDeclareImpossible,
  DEFAULT_TIMER_PRESET,
  draftToProofSubmission,
  forfeitProof as engineForfeitProof,
  getBoardPresetById,
  getCurrentPhaseDurationSec,
  getPiecePositionsByColor,
  getProofChecklist,
  handleOrderChoiceTimeout,
  handlePlacementTimeout,
  handleProofTimeout,
  isInBounds,
  isOrthogonallyAdjacent,
  isPieceColor,
  isPoolColor,
  PLACEMENT_ERROR_MESSAGE_KEYS,
  sameCell,
  startRound,
  submitPlacement,
  submitProof,
  type AiDifficulty,
  type AiProofDecision,
  type AiTurnDecision,
  type BoardState,
  type CellCoord,
  type CreateMatchOptions,
  type GameSettings,
  type MatchState,
  type PieceColor,
  type PlacementMove,
  type PlayerId,
  type PoolColor,
  type ProofDraft,
  type ProofPairChecklistItem,
  type ProofValidationError,
  type ReplayFrame,
  type RngFn,
  type RoundState,
  type ScratchpadPaths,
  type SolveOptions,
  type SolveResult,
  type SubmitPlacementError,
  type TurnOrderChoice,
} from '../engine';
import { sfx, type SoundEngine } from '../audio/sfx';

/** Default match settings (Unlimited timer is the default). */
export const DEFAULT_GAME_SETTINGS: GameSettings = {
  mode: 'ai',
  difficulty: 'normal',
  format: 'bo5',
  timerPreset: DEFAULT_TIMER_PRESET,
  selectedBoardId: 'campaign-r1',
};

const DEFAULT_TIMER_TICK_MS = 100;

const defaultNow = (): number => Date.now();

/**
 * Dependency-injected async AI & solver bridge using only core engine types.
 * Allows Web Worker implementations or test doubles to plug into GameProvider.
 */
export interface AiBridge {
  computeTurn: (
    state: MatchState,
    difficulty: AiDifficulty,
  ) => Promise<AiTurnDecision>;
  computeProof: (
    state: MatchState,
    difficulty: AiDifficulty,
  ) => Promise<AiProofDecision>;
  solveBoard: (
    board: BoardState,
    options?: SolveOptions,
  ) => Promise<SolveResult>;
  chooseOrder?: (
    state: MatchState,
    difficulty: AiDifficulty,
  ) => TurnOrderChoice | Promise<TurnOrderChoice>;
  cancel?: () => void;
  dispose?: () => void;
}

/** Sound effect categories triggered by reducer state transitions. */
export type SfxEventKind =
  | 'place'
  | 'path-step'
  | 'impossible'
  | 'proof-success'
  | 'proof-fail'
  | 'ui-click'
  | 'turn-change';

export interface SfxEvent {
  seq: number;
  kind: SfxEventKind;
  stepIndex?: number;
}

/** Post-round solver analysis lifecycle state. */
export type SolutionAnalysisState =
  | { status: 'idle'; result?: undefined; error?: undefined }
  | { status: 'analyzing'; result?: undefined; error?: undefined }
  | {
      status: 'solved';
      result: Extract<SolveResult, { status: 'solved' }>;
      error?: undefined;
    }
  | {
      status: 'impossible';
      result: Extract<SolveResult, { status: 'impossible' }>;
      error?: undefined;
    }
  | {
      status: 'timeout';
      result: Extract<SolveResult, { status: 'timeout' }>;
      error?: undefined;
    }
  | { status: 'error'; result?: undefined; error: string };

/** Complete pure controller state managed by `gameReducer`. */
export interface GameControllerState {
  match: MatchState;
  phaseDeadlineMs: number | null;
  remainingMs: number | null;

  // Placement staging
  selectedColor: PoolColor | null;
  stagedPlacements: PlacementMove[];
  placementError: SubmitPlacementError | null;

  // Placement scratchpad (isolated from board.cells)
  scratchpadEnabled: boolean;
  scratchpadPaths: ScratchpadPaths;
  scratchpadActiveColor: PieceColor | null;

  // Proof mode interactive draft
  proofDraft: ProofDraft;
  autoPartnerColors: Partial<Record<PoolColor, true>>;
  activeProofColor: PieceColor | null;
  proofErrors: ProofValidationError[];

  // AI error tracking (isAiThinking is derived purely from match state)
  aiError: string | null;

  // Post-round replay & solution analysis
  replayIndex: number;
  solutionAnalysis: SolutionAnalysisState;
  analysisRequestSeq: number;
  analysisRequest: {
    id: number;
    roundNumber: number;
    options?: SolveOptions;
  } | null;

  // Monotonic SFX trigger deduplicated in useEffect for StrictMode safety
  lastSfxEvent: SfxEvent | null;
}

/** Reducer action union for deterministic transitions. */
export type GameAction =
  | { type: 'UPDATE_SETTINGS'; patch: Partial<GameSettings> }
  | {
      type: 'START_MATCH';
      overrides?: Partial<GameSettings>;
      options?: Omit<CreateMatchOptions, 'nowMs'>;
      nowMs: number;
      rng?: RngFn;
    }
  | { type: 'COMPLETE_COIN_TOSS'; firstPlayerOverride?: PlayerId; nowMs: number }
  | { type: 'CHOOSE_ORDER'; choice: TurnOrderChoice; nowMs: number }
  | { type: 'ADVANCE_ROUND'; nowMs: number }
  | {
      type: 'REMATCH';
      options?: Omit<CreateMatchOptions, 'nowMs'>;
      nowMs: number;
      rng?: RngFn;
    }
  | { type: 'RETURN_TO_LOBBY'; nowMs: number }
  | { type: 'SELECT_COLOR'; color: PoolColor | null }
  | { type: 'STAGE_CELL'; coord: CellCoord; colorOverride?: PoolColor }
  | { type: 'UNSTAGE_CELL'; coord: CellCoord }
  | { type: 'CLEAR_STAGED' }
  | { type: 'CONFIRM_PLACEMENT'; nowMs: number }
  | { type: 'DECLARE_IMPOSSIBLE'; nowMs: number }
  | { type: 'TOGGLE_SCRATCHPAD'; enabled?: boolean }
  | { type: 'START_SCRATCHPAD_PATH'; color: PieceColor; coord: CellCoord }
  | {
      type: 'EXTEND_SCRATCHPAD_PATH';
      coord: CellCoord;
      colorOverride?: PieceColor;
    }
  | { type: 'CLEAR_SCRATCHPAD_COLOR'; color: PieceColor }
  | { type: 'CLEAR_SCRATCHPAD' }
  | { type: 'PLACE_PROOF_PARTNER'; color: PoolColor; coord: CellCoord }
  | { type: 'START_PROOF_PATH'; color: PieceColor; coord: CellCoord }
  | {
      type: 'EXTEND_PROOF_PATH';
      coord: CellCoord;
      colorOverride?: PieceColor;
    }
  | { type: 'CLEAR_PROOF_COLOR'; color: PieceColor }
  | { type: 'CLEAR_ALL_PROOF' }
  | { type: 'SUBMIT_PROOF'; nowMs: number }
  | { type: 'FORFEIT_PROOF'; nowMs: number }
  | { type: 'TIMER_TICK'; nowMs: number; expectedDeadlineMs: number }
  | {
      type: 'APPLY_AI_TURN';
      decision: AiTurnDecision;
      expectedTurnKey: string;
      nowMs: number;
    }
  | {
      type: 'APPLY_AI_PROOF';
      decision: AiProofDecision;
      expectedTurnKey: string;
      nowMs: number;
    }
  | {
      type: 'APPLY_AI_ORDER_CHOICE';
      choice: TurnOrderChoice;
      expectedTurnKey: string;
      nowMs: number;
    }
  | { type: 'AI_ERROR'; error: string; expectedTurnKey: string }
  | { type: 'SET_REPLAY_INDEX'; index: number }
  | { type: 'STEP_REPLAY'; delta: number }
  | {
      type: 'REQUEST_SOLUTION_ANALYSIS';
      options?: SolveOptions;
      hasAiBridge: boolean;
    }
  | {
      type: 'SOLUTION_ANALYSIS_RESULT';
      result: SolveResult;
      expectedRequestId: number;
      expectedRoundNumber: number;
    }
  | {
      type: 'SOLUTION_ANALYSIS_ERROR';
      error: string;
      expectedRequestId: number;
      expectedRoundNumber: number;
    };

export interface StageCellFn {
  (r: number, c: number, colorOverride?: PoolColor): void;
  (coord: CellCoord, colorOverride?: PoolColor): void;
}

export interface UnstageCellFn {
  (r: number, c: number): void;
  (coord: CellCoord): void;
}

/** Public context value exposed by `useGame()`. */
export interface GameContextValue {
  // Core match & settings
  match: MatchState;
  settings: GameSettings;
  currentRound: RoundState | null;
  updateSettings: (patch: Partial<GameSettings>) => void;

  // Match lifecycle
  startMatch: (
    overrides?: Partial<GameSettings>,
    options?: Omit<CreateMatchOptions, 'nowMs'>,
  ) => void;
  completeCoinToss: (firstPlayerOverride?: PlayerId) => void;
  chooseOrder: (choice: TurnOrderChoice) => void;
  advanceRound: () => void;
  nextRound: () => void;
  rematch: (options?: Omit<CreateMatchOptions, 'nowMs'>) => void;
  returnToLobby: () => void;

  // Placement staging
  selectedColor: PoolColor | null;
  stagedPlacements: PlacementMove[];
  placementError: SubmitPlacementError | null;
  selectColor: (color: PoolColor | null) => void;
  stageCell: StageCellFn;
  unstageCell: UnstageCellFn;
  clearStaged: () => void;
  confirmPlacement: () => void;

  // Scratchpad (placement-only, isolated from board.cells)
  scratchpadEnabled: boolean;
  scratchpadPaths: ScratchpadPaths;
  scratchpadActiveColor: PieceColor | null;
  toggleScratchpad: (enabled?: boolean) => void;
  startScratchpadPath: (color: PieceColor, coord: CellCoord) => void;
  extendScratchpadPath: (coord: CellCoord, colorOverride?: PieceColor) => void;
  clearScratchpadColor: (color: PieceColor) => void;
  clearScratchpad: () => void;

  // Impossible & Proof Mode
  declareImpossible: () => void;
  proofDraft: ProofDraft;
  activeProofColor: PieceColor | null;
  proofErrors: ProofValidationError[];
  proofChecklist: ProofPairChecklistItem[];
  startProofPath: (color: PieceColor, coord: CellCoord) => void;
  extendProofPath: (coord: CellCoord, colorOverride?: PieceColor) => void;
  placeProofPartner: (color: PoolColor, coord: CellCoord) => void;
  clearProofColor: (color: PieceColor) => void;
  clearAllProof: () => void;
  submitCurrentProof: () => void;
  forfeitCurrentProof: () => void;

  // Timer & AI status
  remainingMs: number | null;
  isTimerUnlimited: boolean;
  isAiThinking: boolean;
  aiError: string | null;

  // Replay & post-round solution analysis
  replayFrames: ReplayFrame[];
  replayIndex: number;
  currentReplayFrame: ReplayFrame | null;
  setReplayIndex: (index: number) => void;
  stepReplay: (delta: number) => void;
  solutionAnalysis: SolutionAnalysisState;
  requestSolutionAnalysis: (options?: SolveOptions) => void;

  // Audio controls
  isMuted: boolean;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  soundEngine: SoundEngine;
}

export interface GameProviderProps {
  children: ReactNode;
  aiBridge?: AiBridge;
  soundEngine?: SoundEngine;
  initialSettings?: Partial<GameSettings>;
  now?: () => number;
  rng?: RngFn;
  timerTickMs?: number;
}

function emptyProofDraft(): ProofDraft {
  return { partners: {}, paths: {} };
}

function sanitizeSettings(
  base: GameSettings,
  patch?: Partial<GameSettings>,
  allowCustomBoard = false,
): GameSettings {
  const merged: GameSettings = {
    ...base,
    ...patch,
  };
  if (!allowCustomBoard && !getBoardPresetById(merged.selectedBoardId)) {
    merged.selectedBoardId = DEFAULT_GAME_SETTINGS.selectedBoardId;
  }
  return merged;
}

function nextSfxEvent(
  prev: SfxEvent | null,
  kind: SfxEventKind,
  stepIndex?: number,
): SfxEvent {
  return {
    seq: (prev?.seq ?? 0) + 1,
    kind,
    stepIndex,
  };
}

/**
 * Computes drift-free deadline and remaining time for the active phase.
 * Returns `{ phaseDeadlineMs: null, remainingMs: null }` for Unlimited or untimed phases.
 */
export function computePhaseTimerState(
  match: MatchState,
  nowMs: number,
): { phaseDeadlineMs: number | null; remainingMs: number | null } {
  const durationSec = getCurrentPhaseDurationSec(match);
  if (durationSec === null) {
    return { phaseDeadlineMs: null, remainingMs: null };
  }
  const durationMs = durationSec * 1000;
  return {
    phaseDeadlineMs: nowMs + durationMs,
    remainingMs: durationMs,
  };
}

/** Returns true when AI (player `1`) owns the current interactive decision. */
export function isAiControlledTurn(match: MatchState): boolean {
  if (match.settings.mode !== 'ai') {
    return false;
  }
  switch (match.phase) {
    case 'place':
      return match.currentRound !== null && match.currentRound.activePlayer === 1;
    case 'prove':
      return match.currentRound !== null && match.currentRound.prover === 1;
    case 'order-choice':
      return match.orderChooser === 1;
    default:
      return false;
  }
}

/** Stable token identifying a unique AI decision turn for stale-response guards. */
export function getAiTurnKey(match: MatchState): string | null {
  if (!isAiControlledTurn(match)) {
    return null;
  }
  const actor =
    match.phase === 'prove'
      ? (match.currentRound?.prover ?? 'none')
      : match.phase === 'place'
        ? (match.currentRound?.activePlayer ?? 'none')
        : (match.orderChooser ?? 'none');
  const turn = match.currentRound?.turnNumber ?? 0;
  const started = match.phaseStartedAtMs;
  return `${match.roundNumber}:${match.phase}:${turn}:${actor}:${started}`;
}

/** Creates the pure initial controller state in `'lobby'` (no `Date.now()` during render). */
export function createInitialGameControllerState(
  initialSettings?: Partial<GameSettings>,
): GameControllerState {
  const settings = sanitizeSettings(DEFAULT_GAME_SETTINGS, initialSettings);
  const match = createLobbyState(settings, { nowMs: 0 });
  return {
    match,
    phaseDeadlineMs: null,
    remainingMs: null,
    selectedColor: null,
    stagedPlacements: [],
    placementError: null,
    scratchpadEnabled: false,
    scratchpadPaths: {},
    scratchpadActiveColor: null,
    proofDraft: emptyProofDraft(),
    autoPartnerColors: {},
    activeProofColor: null,
    proofErrors: [],
    aiError: null,
    replayIndex: 0,
    solutionAnalysis: { status: 'idle' },
    analysisRequestSeq: 0,
    analysisRequest: null,
    lastSfxEvent: null,
  };
}

function isOccupiedByOtherPartner(
  partners: Partial<Record<PoolColor, CellCoord>>,
  color: PieceColor,
  coord: CellCoord,
): boolean {
  for (const [key, partnerCoord] of Object.entries(partners)) {
    if (key !== color && partnerCoord && sameCell(partnerCoord, coord)) {
      return true;
    }
  }
  return false;
}

function isOccupiedByOtherPath(
  paths: Record<string, CellCoord[]>,
  color: PieceColor,
  coord: CellCoord,
): boolean {
  for (const [key, cells] of Object.entries(paths)) {
    if (key !== color && cells.some((c) => sameCell(c, coord))) {
      return true;
    }
  }
  return false;
}

function resetPlacementFields(): Pick<
  GameControllerState,
  'selectedColor' | 'stagedPlacements' | 'placementError'
> {
  return {
    selectedColor: null,
    stagedPlacements: [],
    placementError: null,
  };
}

function resetScratchpadFields(): Pick<
  GameControllerState,
  'scratchpadEnabled' | 'scratchpadPaths' | 'scratchpadActiveColor'
> {
  return {
    scratchpadEnabled: false,
    scratchpadPaths: {},
    scratchpadActiveColor: null,
  };
}

function resetProofFields(): Pick<
  GameControllerState,
  'proofDraft' | 'autoPartnerColors' | 'activeProofColor' | 'proofErrors'
> {
  return {
    proofDraft: emptyProofDraft(),
    autoPartnerColors: {},
    activeProofColor: null,
    proofErrors: [],
  };
}

function transitionToRoundEnd(
  state: GameControllerState,
  nextMatch: MatchState,
  sfxKind: SfxEventKind,
): GameControllerState {
  const defaultReplayIdx = nextMatch.currentRound
    ? nextMatch.currentRound.history.length
    : 0;
  return {
    ...state,
    match: nextMatch,
    phaseDeadlineMs: null,
    remainingMs: null,
    ...resetPlacementFields(),
    ...resetScratchpadFields(),
    ...resetProofFields(),
    aiError: null,
    replayIndex: defaultReplayIdx,
    solutionAnalysis: { status: 'idle' },
    analysisRequest: null,
    lastSfxEvent: nextSfxEvent(state.lastSfxEvent, sfxKind),
  };
}

function clampReplayIndex(index: number, round: RoundState | null): number {
  const maxIndex = round ? round.history.length : 0;
  if (!Number.isFinite(index)) {
    return 0;
  }
  return Math.max(0, Math.min(maxIndex, Math.trunc(index)));
}

function applyTimerExpiry(
  state: GameControllerState,
  nowMs: number,
): GameControllerState {
  const { match } = state;
  if (match.phase === 'place') {
    const nextMatch = handlePlacementTimeout(match, { nowMs });
    if (nextMatch === match) {
      return state;
    }
    return transitionToRoundEnd(state, nextMatch, 'proof-fail');
  }
  if (match.phase === 'prove') {
    const nextMatch = handleProofTimeout(match, { nowMs });
    if (nextMatch === match) {
      return state;
    }
    return transitionToRoundEnd(state, nextMatch, 'proof-fail');
  }
  if (match.phase === 'order-choice') {
    const nextMatch = handleOrderChoiceTimeout(match, { nowMs });
    if (nextMatch === match) {
      return state;
    }
    const timer = computePhaseTimerState(nextMatch, nowMs);
    return {
      ...state,
      match: nextMatch,
      ...timer,
      ...resetPlacementFields(),
      ...resetScratchpadFields(),
      ...resetProofFields(),
      aiError: null,
      replayIndex: 0,
      solutionAnalysis: { status: 'idle' },
      analysisRequest: null,
      lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
    };
  }
  return state;
}

/** Pure state reducer for all Color Link game transitions. */
export function gameReducer(
  state: GameControllerState,
  action: GameAction,
): GameControllerState {
  switch (action.type) {
    case 'UPDATE_SETTINGS': {
      if (state.match.phase !== 'lobby') {
        return state;
      }
      const nextSettings = sanitizeSettings(state.match.settings, action.patch);
      const nextMatch = createLobbyState(nextSettings, {
        nowMs: state.match.phaseStartedAtMs,
      });
      return {
        ...state,
        match: nextMatch,
      };
    }

    case 'START_MATCH': {
      const allowCustomBoard = Boolean(action.options?.getPreset);
      const nextSettings = sanitizeSettings(
        state.match.settings,
        action.overrides,
        allowCustomBoard,
      );
      const nextMatch = createMatch(nextSettings, {
        ...action.options,
        rng: action.options?.rng ?? action.rng,
        nowMs: action.nowMs,
      });
      const timer = computePhaseTimerState(nextMatch, action.nowMs);
      return {
        ...state,
        match: nextMatch,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: 0,
        solutionAnalysis: { status: 'idle' },
        analysisRequest: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
      };
    }

    case 'COMPLETE_COIN_TOSS': {
      if (state.match.phase !== 'coin-toss') {
        return state;
      }
      const nextMatch = startRound(state.match, {
        nowMs: action.nowMs,
        firstPlayer: action.firstPlayerOverride,
      });
      if (nextMatch === state.match) {
        return state;
      }
      const timer = computePhaseTimerState(nextMatch, action.nowMs);
      return {
        ...state,
        match: nextMatch,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: 0,
        solutionAnalysis: { status: 'idle' },
        analysisRequest: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
      };
    }

    case 'CHOOSE_ORDER': {
      if (
        state.match.phase !== 'order-choice' ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const nextMatch = engineChooseOrder(state.match, action.choice, {
        nowMs: action.nowMs,
      });
      if (nextMatch === state.match) {
        return state;
      }
      const timer = computePhaseTimerState(nextMatch, action.nowMs);
      return {
        ...state,
        match: nextMatch,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: 0,
        solutionAnalysis: { status: 'idle' },
        analysisRequest: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
      };
    }

    case 'ADVANCE_ROUND': {
      if (state.match.phase !== 'round-end') {
        return state;
      }
      const nextMatch = advanceToNextRound(state.match, {
        nowMs: action.nowMs,
      });
      if (nextMatch === state.match) {
        return state;
      }
      const timer = computePhaseTimerState(nextMatch, action.nowMs);
      const keepReplayIdx =
        nextMatch.phase === 'match-end'
          ? clampReplayIndex(state.replayIndex, nextMatch.currentRound)
          : 0;
      const keepCompletedAnalysis =
        nextMatch.phase === 'match-end' &&
        state.solutionAnalysis.status !== 'analyzing';
      return {
        ...state,
        match: nextMatch,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: keepReplayIdx,
        solutionAnalysis: keepCompletedAnalysis
          ? state.solutionAnalysis
          : { status: 'idle' },
        analysisRequest: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
      };
    }

    case 'REMATCH': {
      const allowCustomBoard = Boolean(action.options?.getPreset);
      const nextSettings = sanitizeSettings(
        state.match.settings,
        undefined,
        allowCustomBoard,
      );
      const nextMatch = createMatch(nextSettings, {
        ...action.options,
        rng: action.options?.rng ?? action.rng,
        nowMs: action.nowMs,
      });
      const timer = computePhaseTimerState(nextMatch, action.nowMs);
      return {
        ...state,
        match: nextMatch,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: 0,
        solutionAnalysis: { status: 'idle' },
        analysisRequest: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
      };
    }

    case 'RETURN_TO_LOBBY': {
      const nextMatch = createLobbyState(state.match.settings, {
        nowMs: action.nowMs,
      });
      return {
        ...state,
        match: nextMatch,
        phaseDeadlineMs: null,
        remainingMs: null,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: 0,
        solutionAnalysis: { status: 'idle' },
        analysisRequest: null,
      };
    }

    case 'SELECT_COLOR': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'place' ||
        round === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      if (action.color === null) {
        return {
          ...state,
          selectedColor: null,
          placementError: null,
        };
      }
      if (
        !isPoolColor(action.color) ||
        round.board.poolRemaining[action.color] < 1
      ) {
        return state;
      }
      return {
        ...state,
        selectedColor: action.color,
        placementError: null,
      };
    }

    case 'STAGE_CELL': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'place' ||
        round === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      if (!round.canPlaceMove) {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'cannot-place',
            messageKey: 'place.instructionForcedImpossible',
          },
        };
      }
      const color = action.colorOverride ?? state.selectedColor;
      if (color === null) {
        return state;
      }
      const { coord } = action;
      const { board } = round;

      if (!isInBounds(board, coord)) {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'out-of-bounds',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['out-of-bounds'],
            cells: [{ r: coord.r, c: coord.c }],
          },
        };
      }
      const cell = board.cells[coord.r][coord.c];
      if (cell === '#') {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'cell-wall',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['cell-wall'],
            cells: [{ r: coord.r, c: coord.c }],
          },
        };
      }
      if (cell !== '.') {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'cell-occupied',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['cell-occupied'],
            cells: [{ r: coord.r, c: coord.c }],
          },
        };
      }
      if (state.stagedPlacements.some((p) => sameCell(p, coord))) {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'duplicate-cell',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['duplicate-cell'],
            cells: [{ r: coord.r, c: coord.c }],
          },
        };
      }
      if (!isPoolColor(color)) {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'invalid-color',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['invalid-color'],
          },
        };
      }
      if (state.stagedPlacements.some((p) => p.color === color)) {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'same-color',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['same-color'],
            color,
          },
        };
      }
      if (board.poolRemaining[color] < 1) {
        return {
          ...state,
          placementError: {
            ok: false,
            code: 'color-exhausted',
            messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['color-exhausted'],
            color,
          },
        };
      }
      if (state.stagedPlacements.length >= round.requiredPlacements) {
        return state;
      }

      const nextStaged: PlacementMove[] = [
        ...state.stagedPlacements,
        { color, r: coord.r, c: coord.c },
      ];
      return {
        ...state,
        stagedPlacements: nextStaged,
        selectedColor: null,
        placementError: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'ui-click'),
      };
    }

    case 'UNSTAGE_CELL': {
      if (
        state.match.phase !== 'place' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const nextStaged = state.stagedPlacements.filter(
        (p) => !sameCell(p, action.coord),
      );
      if (nextStaged.length === state.stagedPlacements.length) {
        return state;
      }
      return {
        ...state,
        stagedPlacements: nextStaged,
        placementError: null,
      };
    }

    case 'CLEAR_STAGED': {
      if (
        state.stagedPlacements.length === 0 &&
        state.placementError === null
      ) {
        return state;
      }
      return {
        ...state,
        stagedPlacements: [],
        placementError: null,
      };
    }

    case 'CONFIRM_PLACEMENT': {
      if (
        state.match.phase !== 'place' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const res = submitPlacement(state.match, state.stagedPlacements, {
        nowMs: action.nowMs,
      });
      if (!res.ok) {
        return {
          ...state,
          placementError: res.error,
        };
      }
      const timer = computePhaseTimerState(res.state, action.nowMs);
      const shouldClearScratchpad = state.match.settings.mode === 'local';
      return {
        ...state,
        match: res.state,
        ...timer,
        ...resetPlacementFields(),
        ...(shouldClearScratchpad ? resetScratchpadFields() : {}),
        aiError: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'place'),
      };
    }

    case 'DECLARE_IMPOSSIBLE': {
      if (
        state.match.phase !== 'place' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const res = engineDeclareImpossible(state.match, { nowMs: action.nowMs });
      if (!res.ok) {
        return state;
      }
      const timer = computePhaseTimerState(res.state, action.nowMs);
      return {
        ...state,
        match: res.state,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'impossible'),
      };
    }

    case 'TOGGLE_SCRATCHPAD': {
      if (state.match.phase !== 'place' || state.match.currentRound === null) {
        return state;
      }
      const nextEnabled =
        action.enabled !== undefined
          ? action.enabled
          : !state.scratchpadEnabled;
      if (nextEnabled === state.scratchpadEnabled) {
        return state;
      }
      return {
        ...state,
        scratchpadEnabled: nextEnabled,
      };
    }

    case 'START_SCRATCHPAD_PATH': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'place' ||
        round === null ||
        !state.scratchpadEnabled
      ) {
        return state;
      }
      const { board } = round;
      const { color, coord } = action;
      if (!isPieceColor(color) || !isInBounds(board, coord)) {
        return state;
      }
      const cell = board.cells[coord.r][coord.c];
      if (cell === '#' || (isPieceColor(cell) && cell !== color)) {
        return state;
      }
      return {
        ...state,
        scratchpadPaths: {
          ...state.scratchpadPaths,
          [color]: [{ r: coord.r, c: coord.c }],
        },
        scratchpadActiveColor: color,
      };
    }

    case 'EXTEND_SCRATCHPAD_PATH': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'place' ||
        round === null ||
        !state.scratchpadEnabled
      ) {
        return state;
      }
      const color = action.colorOverride ?? state.scratchpadActiveColor;
      if (!color) {
        return state;
      }
      const existingPath = state.scratchpadPaths[color];
      if (!existingPath || existingPath.length < 1) {
        return state;
      }
      const { board } = round;
      const { coord } = action;
      if (!isInBounds(board, coord)) {
        return state;
      }
      const last = existingPath[existingPath.length - 1];
      if (sameCell(coord, last)) {
        return state;
      }

      // Drag-back undo
      if (
        existingPath.length >= 2 &&
        sameCell(coord, existingPath[existingPath.length - 2])
      ) {
        const nextPath = existingPath.slice(0, -1);
        return {
          ...state,
          scratchpadPaths: {
            ...state.scratchpadPaths,
            [color]: nextPath,
          },
          scratchpadActiveColor: color,
          lastSfxEvent: nextSfxEvent(
            state.lastSfxEvent,
            'path-step',
            Math.max(0, nextPath.length - 1),
          ),
        };
      }

      // Stop if already terminated on a matching board piece
      if (
        existingPath.length >= 2 &&
        board.cells[last.r][last.c] === color
      ) {
        return state;
      }

      if (!isOrthogonallyAdjacent(last, coord)) {
        return state;
      }

      const cell = board.cells[coord.r][coord.c];
      if (cell === '#' || (isPieceColor(cell) && cell !== color)) {
        return state;
      }

      if (existingPath.some((c) => sameCell(c, coord))) {
        return state;
      }

      const nextPath = [...existingPath, { r: coord.r, c: coord.c }];
      return {
        ...state,
        scratchpadPaths: {
          ...state.scratchpadPaths,
          [color]: nextPath,
        },
        scratchpadActiveColor: color,
        lastSfxEvent: nextSfxEvent(
          state.lastSfxEvent,
          'path-step',
          Math.max(0, nextPath.length - 1),
        ),
      };
    }

    case 'CLEAR_SCRATCHPAD_COLOR': {
      if (!Object.prototype.hasOwnProperty.call(state.scratchpadPaths, action.color)) {
        return state;
      }
      const nextPaths: ScratchpadPaths = { ...state.scratchpadPaths };
      delete nextPaths[action.color];
      return {
        ...state,
        scratchpadPaths: nextPaths,
        scratchpadActiveColor:
          state.scratchpadActiveColor === action.color
            ? null
            : state.scratchpadActiveColor,
      };
    }

    case 'CLEAR_SCRATCHPAD': {
      return {
        ...state,
        scratchpadPaths: {},
        scratchpadActiveColor: null,
      };
    }

    case 'PLACE_PROOF_PARTNER': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'prove' ||
        round === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const { board } = round;
      const { color, coord } = action;
      if (!isPoolColor(color) || board.poolRemaining[color] !== 1) {
        return state;
      }
      if (!isInBounds(board, coord)) {
        return state;
      }
      if (board.cells[coord.r][coord.c] !== '.') {
        return state;
      }
      if (
        isOccupiedByOtherPartner(state.proofDraft.partners, color, coord) ||
        isOccupiedByOtherPath(state.proofDraft.paths, color, coord)
      ) {
        return state;
      }

      const nextPartners: Partial<Record<PoolColor, CellCoord>> = {
        ...state.proofDraft.partners,
        [color]: { r: coord.r, c: coord.c },
      };
      const nextAutoPartnerColors: Partial<Record<PoolColor, true>> = {
        ...state.autoPartnerColors,
      };
      delete nextAutoPartnerColors[color];

      const nextPaths: Record<string, CellCoord[]> = {
        ...state.proofDraft.paths,
      };
      const existingPath = nextPaths[color];
      if (existingPath) {
        const boardPiece = getPiecePositionsByColor(board)[color]?.[0];
        const startsAtCoord =
          existingPath.length > 0 && sameCell(existingPath[0], coord);
        const endsAtCoord =
          existingPath.length >= 2 &&
          sameCell(existingPath[existingPath.length - 1], coord);
        const shouldPreserve =
          (existingPath.length === 1 && startsAtCoord) ||
          (existingPath.length >= 2 &&
            boardPiece !== undefined &&
            ((startsAtCoord &&
              sameCell(existingPath[existingPath.length - 1], boardPiece)) ||
              (endsAtCoord && sameCell(existingPath[0], boardPiece))));
        if (!shouldPreserve) {
          delete nextPaths[color];
        }
      }

      return {
        ...state,
        proofDraft: {
          partners: nextPartners,
          paths: nextPaths,
        },
        autoPartnerColors: nextAutoPartnerColors,
        activeProofColor: color,
        proofErrors: [],
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'ui-click'),
      };
    }

    case 'START_PROOF_PATH': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'prove' ||
        round === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const { board } = round;
      const { color, coord } = action;
      if (!isPieceColor(color) || !isInBounds(board, coord)) {
        return state;
      }
      const existingCoords = getPiecePositionsByColor(board)[color] ?? [];
      if (existingCoords.length < 1) {
        return state;
      }

      const isExistingPiece = board.cells[coord.r][coord.c] === color;
      const existingPartner = isPoolColor(color)
        ? state.proofDraft.partners[color]
        : undefined;
      const isGhostPartner =
        existingPartner !== undefined && sameCell(existingPartner, coord);

      if (!isExistingPiece && !isGhostPartner) {
        return state;
      }

      const nextPartners: Partial<Record<PoolColor, CellCoord>> = {
        ...state.proofDraft.partners,
      };
      const nextAutoPartnerColors: Partial<Record<PoolColor, true>> = {
        ...state.autoPartnerColors,
      };

      if (isPoolColor(color)) {
        if (isGhostPartner) {
          // Anchor the ghost partner explicitly so the user can drag from it back to the board piece.
          delete nextAutoPartnerColors[color];
        } else if (isExistingPiece && nextAutoPartnerColors[color]) {
          // Clean up previous auto-placed ghost partner when restarting a seamless drag.
          delete nextPartners[color];
          delete nextAutoPartnerColors[color];
        }
      }

      const nextPaths: Record<string, CellCoord[]> = {
        ...state.proofDraft.paths,
        [color]: [{ r: coord.r, c: coord.c }],
      };

      return {
        ...state,
        proofDraft: {
          partners: nextPartners,
          paths: nextPaths,
        },
        autoPartnerColors: nextAutoPartnerColors,
        activeProofColor: color,
        proofErrors: [],
      };
    }

    case 'EXTEND_PROOF_PATH': {
      const round = state.match.currentRound;
      if (
        state.match.phase !== 'prove' ||
        round === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const color = action.colorOverride ?? state.activeProofColor;
      if (!color) {
        return state;
      }
      const existingPath = state.proofDraft.paths[color];
      if (!existingPath || existingPath.length < 1) {
        return state;
      }
      const { board } = round;
      const { coord } = action;
      if (!isInBounds(board, coord)) {
        return state;
      }
      const last = existingPath[existingPath.length - 1];
      if (sameCell(coord, last)) {
        return state;
      }

      // 1. Drag-back undo (always checked before endpoint lock)
      if (
        existingPath.length >= 2 &&
        sameCell(coord, existingPath[existingPath.length - 2])
      ) {
        const nextPath = existingPath.slice(0, -1);
        const nextPartners: Partial<Record<PoolColor, CellCoord>> = {
          ...state.proofDraft.partners,
        };
        const nextAutoPartnerColors: Partial<Record<PoolColor, true>> = {
          ...state.autoPartnerColors,
        };

        if (isPoolColor(color) && nextAutoPartnerColors[color]) {
          if (nextPath.length >= 2) {
            const newTip = nextPath[nextPath.length - 1];
            nextPartners[color] = { r: newTip.r, c: newTip.c };
          } else {
            delete nextPartners[color];
            delete nextAutoPartnerColors[color];
          }
        }

        return {
          ...state,
          proofDraft: {
            partners: nextPartners,
            paths: {
              ...state.proofDraft.paths,
              [color]: nextPath,
            },
          },
          autoPartnerColors: nextAutoPartnerColors,
          activeProofColor: color,
          proofErrors: [],
          lastSfxEvent: nextSfxEvent(
            state.lastSfxEvent,
            'path-step',
            Math.max(0, nextPath.length - 1),
          ),
        };
      }

      // 2. Resolve target endpoint (null => seamless unpaired auto-partner drag mode)
      const existingCoords = getPiecePositionsByColor(board)[color] ?? [];
      if (existingCoords.length < 1) {
        return state;
      }
      const start = existingPath[0];
      let targetEndpoint: CellCoord | null = null;

      if (existingCoords.length >= 2) {
        targetEndpoint = sameCell(existingCoords[0], start)
          ? existingCoords[1]
          : existingCoords[0];
      } else if (
        isPoolColor(color) &&
        state.proofDraft.partners[color] !== undefined &&
        !state.autoPartnerColors[color]
      ) {
        const explicitPartner = state.proofDraft.partners[color];
        targetEndpoint = sameCell(start, existingCoords[0])
          ? explicitPartner
          : existingCoords[0];
      }

      // Prevent extending beyond an already-reached fixed/explicit target endpoint
      if (
        targetEndpoint !== null &&
        existingPath.length >= 2 &&
        sameCell(last, targetEndpoint)
      ) {
        return state;
      }

      if (!isOrthogonallyAdjacent(last, coord)) {
        return state;
      }

      if (existingPath.some((c) => sameCell(c, coord))) {
        return state;
      }

      const cell = board.cells[coord.r][coord.c];
      if (cell === '#') {
        return state;
      }

      const isReachingTarget =
        targetEndpoint !== null && sameCell(coord, targetEndpoint);

      if (!isReachingTarget) {
        if (cell !== '.') {
          return state;
        }
        if (
          isOccupiedByOtherPartner(state.proofDraft.partners, color, coord) ||
          isOccupiedByOtherPath(state.proofDraft.paths, color, coord)
        ) {
          return state;
        }
      } else if (isOccupiedByOtherPath(state.proofDraft.paths, color, coord)) {
        return state;
      }

      const nextPath = [...existingPath, { r: coord.r, c: coord.c }];
      const nextPartners: Partial<Record<PoolColor, CellCoord>> = {
        ...state.proofDraft.partners,
      };
      const nextAutoPartnerColors: Partial<Record<PoolColor, true>> = {
        ...state.autoPartnerColors,
      };

      if (
        !isReachingTarget &&
        isPoolColor(color) &&
        board.poolRemaining[color] === 1 &&
        targetEndpoint === null
      ) {
        nextPartners[color] = { r: coord.r, c: coord.c };
        nextAutoPartnerColors[color] = true;
      }

      return {
        ...state,
        proofDraft: {
          partners: nextPartners,
          paths: {
            ...state.proofDraft.paths,
            [color]: nextPath,
          },
        },
        autoPartnerColors: nextAutoPartnerColors,
        activeProofColor: color,
        proofErrors: [],
        lastSfxEvent: nextSfxEvent(
          state.lastSfxEvent,
          'path-step',
          Math.max(0, nextPath.length - 1),
        ),
      };
    }

    case 'CLEAR_PROOF_COLOR': {
      if (
        state.match.phase !== 'prove' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const nextPaths: Record<string, CellCoord[]> = {
        ...state.proofDraft.paths,
      };
      delete nextPaths[action.color];

      const nextPartners: Partial<Record<PoolColor, CellCoord>> = {
        ...state.proofDraft.partners,
      };
      const nextAutoPartnerColors: Partial<Record<PoolColor, true>> = {
        ...state.autoPartnerColors,
      };
      if (isPoolColor(action.color)) {
        delete nextPartners[action.color];
        delete nextAutoPartnerColors[action.color];
      }

      return {
        ...state,
        proofDraft: {
          partners: nextPartners,
          paths: nextPaths,
        },
        autoPartnerColors: nextAutoPartnerColors,
        activeProofColor:
          state.activeProofColor === action.color
            ? null
            : state.activeProofColor,
        proofErrors: [],
      };
    }

    case 'CLEAR_ALL_PROOF': {
      if (
        state.match.phase !== 'prove' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      return {
        ...state,
        ...resetProofFields(),
      };
    }

    case 'SUBMIT_PROOF': {
      if (
        state.match.phase !== 'prove' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const submission = draftToProofSubmission(state.proofDraft);
      const res = submitProof(state.match, submission, { nowMs: action.nowMs });
      if (!res.ok) {
        // Keep Proof Mode active, preserve draft and countdown timer intact.
        return {
          ...state,
          proofErrors: res.errors,
          lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'proof-fail'),
        };
      }
      return transitionToRoundEnd(state, res.state, 'proof-success');
    }

    case 'FORFEIT_PROOF': {
      if (
        state.match.phase !== 'prove' ||
        state.match.currentRound === null ||
        isAiControlledTurn(state.match)
      ) {
        return state;
      }
      const nextMatch = engineForfeitProof(state.match, {
        nowMs: action.nowMs,
      });
      if (nextMatch === state.match) {
        return state;
      }
      return transitionToRoundEnd(state, nextMatch, 'proof-fail');
    }

    case 'TIMER_TICK': {
      if (
        state.phaseDeadlineMs === null ||
        state.phaseDeadlineMs !== action.expectedDeadlineMs
      ) {
        return state;
      }
      const nextRemaining = Math.max(0, state.phaseDeadlineMs - action.nowMs);
      if (nextRemaining > 0) {
        if (nextRemaining === state.remainingMs) {
          return state;
        }
        return {
          ...state,
          remainingMs: nextRemaining,
        };
      }
      return applyTimerExpiry(state, action.nowMs);
    }

    case 'APPLY_AI_TURN': {
      if (
        state.match.phase !== 'place' ||
        getAiTurnKey(state.match) !== action.expectedTurnKey
      ) {
        return state;
      }
      if (action.decision.type === 'place') {
        const res = submitPlacement(state.match, action.decision.placements, {
          nowMs: action.nowMs,
        });
        if (res.ok) {
          const timer = computePhaseTimerState(res.state, action.nowMs);
          return {
            ...state,
            match: res.state,
            ...timer,
            ...resetPlacementFields(),
            aiError: null,
            lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'place'),
          };
        }
        // Defensive fallback if AI proposed an illegal placement: declare Impossible if allowed.
        const fallback = engineDeclareImpossible(state.match, {
          nowMs: action.nowMs,
        });
        if (fallback.ok) {
          const timer = computePhaseTimerState(fallback.state, action.nowMs);
          return {
            ...state,
            match: fallback.state,
            ...timer,
            ...resetPlacementFields(),
            ...resetScratchpadFields(),
            ...resetProofFields(),
            aiError: null,
            lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'impossible'),
          };
        }
        return {
          ...state,
          aiError: res.error.messageKey,
        };
      }

      // AI chose Impossible
      const impRes = engineDeclareImpossible(state.match, {
        nowMs: action.nowMs,
      });
      if (!impRes.ok) {
        return {
          ...state,
          aiError: impRes.reason,
        };
      }
      const timer = computePhaseTimerState(impRes.state, action.nowMs);
      return {
        ...state,
        match: impRes.state,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'impossible'),
      };
    }

    case 'APPLY_AI_PROOF': {
      if (
        state.match.phase !== 'prove' ||
        getAiTurnKey(state.match) !== action.expectedTurnKey
      ) {
        return state;
      }
      if (action.decision.type === 'submit') {
        const res = submitProof(state.match, action.decision.proof, {
          nowMs: action.nowMs,
        });
        if (res.ok) {
          return transitionToRoundEnd(state, res.state, 'proof-success');
        }
        // Defensive fallback: deterministic rules.ts rejected AI proof -> forfeit cleanly.
        const forfeited = engineForfeitProof(state.match, {
          nowMs: action.nowMs,
        });
        if (forfeited !== state.match) {
          return transitionToRoundEnd(state, forfeited, 'proof-fail');
        }
        return {
          ...state,
          aiError: 'ai-proof-invalid',
        };
      }

      const forfeited = engineForfeitProof(state.match, {
        nowMs: action.nowMs,
      });
      if (forfeited === state.match) {
        return state;
      }
      return transitionToRoundEnd(state, forfeited, 'proof-fail');
    }

    case 'APPLY_AI_ORDER_CHOICE': {
      if (
        state.match.phase !== 'order-choice' ||
        getAiTurnKey(state.match) !== action.expectedTurnKey
      ) {
        return state;
      }
      const nextMatch = engineChooseOrder(state.match, action.choice, {
        nowMs: action.nowMs,
      });
      if (nextMatch === state.match) {
        return state;
      }
      const timer = computePhaseTimerState(nextMatch, action.nowMs);
      return {
        ...state,
        match: nextMatch,
        ...timer,
        ...resetPlacementFields(),
        ...resetScratchpadFields(),
        ...resetProofFields(),
        aiError: null,
        replayIndex: 0,
        solutionAnalysis: { status: 'idle' },
        analysisRequest: null,
        lastSfxEvent: nextSfxEvent(state.lastSfxEvent, 'turn-change'),
      };
    }

    case 'AI_ERROR': {
      if (getAiTurnKey(state.match) !== action.expectedTurnKey) {
        return state;
      }
      return {
        ...state,
        aiError: action.error,
      };
    }

    case 'SET_REPLAY_INDEX': {
      const clamped = clampReplayIndex(action.index, state.match.currentRound);
      if (clamped === state.replayIndex) {
        return state;
      }
      return {
        ...state,
        replayIndex: clamped,
      };
    }

    case 'STEP_REPLAY': {
      const clamped = clampReplayIndex(
        state.replayIndex + action.delta,
        state.match.currentRound,
      );
      if (clamped === state.replayIndex) {
        return state;
      }
      return {
        ...state,
        replayIndex: clamped,
      };
    }

    case 'REQUEST_SOLUTION_ANALYSIS': {
      if (
        (state.match.phase !== 'round-end' &&
          state.match.phase !== 'match-end') ||
        state.match.currentRound === null
      ) {
        return state;
      }
      if (state.solutionAnalysis.status === 'analyzing') {
        return state;
      }
      if (!action.hasAiBridge) {
        return {
          ...state,
          solutionAnalysis: {
            status: 'error',
            error: 'Solver bridge unavailable',
          },
          analysisRequest: null,
        };
      }
      const nextId = state.analysisRequestSeq + 1;
      return {
        ...state,
        solutionAnalysis: { status: 'analyzing' },
        analysisRequestSeq: nextId,
        analysisRequest: {
          id: nextId,
          roundNumber: state.match.currentRound.roundNumber,
          options: action.options,
        },
      };
    }

    case 'SOLUTION_ANALYSIS_RESULT': {
      if (
        (state.match.phase !== 'round-end' &&
          state.match.phase !== 'match-end') ||
        state.match.currentRound === null ||
        state.match.currentRound.roundNumber !== action.expectedRoundNumber ||
        state.analysisRequest === null ||
        state.analysisRequest.id !== action.expectedRequestId ||
        state.solutionAnalysis.status !== 'analyzing'
      ) {
        return state;
      }
      const { result } = action;
      if (result.status === 'solved') {
        return {
          ...state,
          solutionAnalysis: { status: 'solved', result },
          analysisRequest: null,
        };
      }
      if (result.status === 'impossible') {
        return {
          ...state,
          solutionAnalysis: { status: 'impossible', result },
          analysisRequest: null,
        };
      }
      return {
        ...state,
        solutionAnalysis: { status: 'timeout', result },
        analysisRequest: null,
      };
    }

    case 'SOLUTION_ANALYSIS_ERROR': {
      if (
        (state.match.phase !== 'round-end' &&
          state.match.phase !== 'match-end') ||
        state.match.currentRound === null ||
        state.match.currentRound.roundNumber !== action.expectedRoundNumber ||
        state.analysisRequest === null ||
        state.analysisRequest.id !== action.expectedRequestId ||
        state.solutionAnalysis.status !== 'analyzing'
      ) {
        return state;
      }
      return {
        ...state,
        solutionAnalysis: { status: 'error', error: action.error },
        analysisRequest: null,
      };
    }
  }
}

function playSfxEvent(engine: SoundEngine, event: SfxEvent): void {
  switch (event.kind) {
    case 'place':
      engine.playPlace();
      break;
    case 'path-step':
      engine.playPathStep(event.stepIndex);
      break;
    case 'impossible':
      engine.playImpossible();
      break;
    case 'proof-success':
      engine.playProofSuccess();
      break;
    case 'proof-fail':
      engine.playProofFail();
      break;
    case 'ui-click':
      engine.playUiClick();
      break;
    case 'turn-change':
      engine.playTurnChange();
      break;
  }
}

const GameContext = createContext<GameContextValue | null>(null);

/** React provider encapsulating the full Color Link match controller, timers, scratchpad, proof draft, replay, AI orchestration, and audio mute state. */
export function GameProvider({
  children,
  aiBridge,
  soundEngine,
  initialSettings,
  now,
  rng,
  timerTickMs = DEFAULT_TIMER_TICK_MS,
}: GameProviderProps) {
  const getNow = now ?? defaultNow;
  const resolvedSoundEngine = soundEngine ?? sfx;

  const [state, dispatch] = useReducer(
    gameReducer,
    initialSettings,
    createInitialGameControllerState,
  );

  // Reactive mute subscription via useSyncExternalStore (React 19 compliant)
  const subscribeMute = useCallback(
    (onStoreChange: () => void) =>
      resolvedSoundEngine.subscribe(() => {
        onStoreChange();
      }),
    [resolvedSoundEngine],
  );
  const getMutedSnapshot = useCallback(
    () => resolvedSoundEngine.isMuted(),
    [resolvedSoundEngine],
  );
  const isMuted = useSyncExternalStore(
    subscribeMute,
    getMutedSnapshot,
    getMutedSnapshot,
  );

  const setMuted = useCallback(
    (muted: boolean) => {
      resolvedSoundEngine.setMuted(muted);
    },
    [resolvedSoundEngine],
  );

  const toggleMuted = useCallback(() => {
    resolvedSoundEngine.toggleMuted();
  }, [resolvedSoundEngine]);

  // Deduplicated SFX playback effect (StrictMode-safe)
  const lastPlayedSfxSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!state.lastSfxEvent) {
      return;
    }
    if (lastPlayedSfxSeqRef.current === state.lastSfxEvent.seq) {
      return;
    }
    lastPlayedSfxSeqRef.current = state.lastSfxEvent.seq;
    playSfxEvent(resolvedSoundEngine, state.lastSfxEvent);
  }, [state.lastSfxEvent, resolvedSoundEngine]);

  // Drift-free Date.now() delta countdown timer
  useEffect(() => {
    if (state.phaseDeadlineMs === null) {
      return;
    }
    const expectedDeadlineMs = state.phaseDeadlineMs;
    const intervalId = globalThis.setInterval(() => {
      dispatch({
        type: 'TIMER_TICK',
        nowMs: getNow(),
        expectedDeadlineMs,
      });
    }, timerTickMs);

    return () => {
      globalThis.clearInterval(intervalId);
    };
  }, [state.phaseDeadlineMs, getNow, timerTickMs]);

  // Async AI orchestration (place, prove, order-choice)
  const aiTurnKey = getAiTurnKey(state.match);
  const isAiThinking =
    aiTurnKey !== null && Boolean(aiBridge) && state.aiError === null;

  useEffect(() => {
    if (aiTurnKey === null || !aiBridge) {
      return;
    }

    let cancelled = false;
    let invoked = false;
    let settled = false;
    const matchSnapshot = state.match;
    const difficulty = matchSnapshot.settings.difficulty;

    if (matchSnapshot.phase === 'place') {
      void Promise.resolve()
        .then(() => {
          if (cancelled) return undefined;
          invoked = true;
          return aiBridge.computeTurn(matchSnapshot, difficulty);
        })
        .then((decision) => {
          settled = true;
          if (cancelled || decision === undefined) return;
          dispatch({
            type: 'APPLY_AI_TURN',
            decision,
            expectedTurnKey: aiTurnKey,
            nowMs: getNow(),
          });
        })
        .catch((err: unknown) => {
          settled = true;
          if (cancelled) return;
          dispatch({
            type: 'AI_ERROR',
            error: err instanceof Error ? err.message : String(err),
            expectedTurnKey: aiTurnKey,
          });
        });
    } else if (matchSnapshot.phase === 'prove') {
      void Promise.resolve()
        .then(() => {
          if (cancelled) return undefined;
          invoked = true;
          return aiBridge.computeProof(matchSnapshot, difficulty);
        })
        .then((decision) => {
          settled = true;
          if (cancelled || decision === undefined) return;
          dispatch({
            type: 'APPLY_AI_PROOF',
            decision,
            expectedTurnKey: aiTurnKey,
            nowMs: getNow(),
          });
        })
        .catch((err: unknown) => {
          settled = true;
          if (cancelled) return;
          dispatch({
            type: 'AI_ERROR',
            error: err instanceof Error ? err.message : String(err),
            expectedTurnKey: aiTurnKey,
          });
        });
    } else if (matchSnapshot.phase === 'order-choice') {
      void Promise.resolve()
        .then(() => {
          if (cancelled) return undefined;
          if (!aiBridge.chooseOrder) {
            return 'first' as TurnOrderChoice;
          }
          invoked = true;
          return aiBridge.chooseOrder(matchSnapshot, difficulty);
        })
        .then((choice) => {
          settled = true;
          if (cancelled || choice === undefined) return;
          dispatch({
            type: 'APPLY_AI_ORDER_CHOICE',
            choice,
            expectedTurnKey: aiTurnKey,
            nowMs: getNow(),
          });
        })
        .catch((err: unknown) => {
          settled = true;
          if (cancelled) return;
          dispatch({
            type: 'AI_ERROR',
            error: err instanceof Error ? err.message : String(err),
            expectedTurnKey: aiTurnKey,
          });
        });
    }

    return () => {
      cancelled = true;
      if (invoked && !settled) {
        aiBridge.cancel?.();
      }
    };
  }, [aiTurnKey, state.match, aiBridge, getNow]);

  // Declarative post-round solution analysis effect (cancels cleanly on round change, lobby return, or unmount)
  const analysisRequest = state.analysisRequest;
  const analysisBoard = state.match.currentRound?.board ?? null;
  useEffect(() => {
    if (analysisRequest === null || analysisBoard === null || !aiBridge) {
      return;
    }

    let cancelled = false;
    let invoked = false;
    let settled = false;
    const { id, roundNumber, options } = analysisRequest;

    void Promise.resolve()
      .then(() => {
        if (cancelled) return undefined;
        invoked = true;
        return options !== undefined
          ? aiBridge.solveBoard(analysisBoard, options)
          : aiBridge.solveBoard(analysisBoard);
      })
      .then((result) => {
        settled = true;
        if (cancelled || result === undefined) return;
        dispatch({
          type: 'SOLUTION_ANALYSIS_RESULT',
          result,
          expectedRequestId: id,
          expectedRoundNumber: roundNumber,
        });
      })
      .catch((err: unknown) => {
        settled = true;
        if (cancelled) return;
        dispatch({
          type: 'SOLUTION_ANALYSIS_ERROR',
          error: err instanceof Error ? err.message : String(err),
          expectedRequestId: id,
          expectedRoundNumber: roundNumber,
        });
      });

    return () => {
      cancelled = true;
      if (invoked && !settled) {
        aiBridge.cancel?.();
      }
    };
  }, [analysisRequest, analysisBoard, aiBridge]);

  // Action callbacks
  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch });
  }, []);

  const startMatch = useCallback(
    (
      overrides?: Partial<GameSettings>,
      options?: Omit<CreateMatchOptions, 'nowMs'>,
    ) => {
      dispatch({
        type: 'START_MATCH',
        overrides,
        options,
        nowMs: getNow(),
        rng,
      });
    },
    [getNow, rng],
  );

  const completeCoinToss = useCallback(
    (firstPlayerOverride?: PlayerId) => {
      dispatch({
        type: 'COMPLETE_COIN_TOSS',
        firstPlayerOverride,
        nowMs: getNow(),
      });
    },
    [getNow],
  );

  const chooseOrder = useCallback(
    (choice: TurnOrderChoice) => {
      dispatch({ type: 'CHOOSE_ORDER', choice, nowMs: getNow() });
    },
    [getNow],
  );

  const advanceRound = useCallback(() => {
    dispatch({ type: 'ADVANCE_ROUND', nowMs: getNow() });
  }, [getNow]);

  const rematch = useCallback(
    (options?: Omit<CreateMatchOptions, 'nowMs'>) => {
      dispatch({ type: 'REMATCH', options, nowMs: getNow(), rng });
    },
    [getNow, rng],
  );

  const returnToLobby = useCallback(() => {
    dispatch({ type: 'RETURN_TO_LOBBY', nowMs: getNow() });
  }, [getNow]);

  const selectColor = useCallback((color: PoolColor | null) => {
    dispatch({ type: 'SELECT_COLOR', color });
  }, []);

  const stageCell = useCallback<StageCellFn>(
    (
      coordOrR: CellCoord | number,
      cOrColor?: number | PoolColor,
      maybeColor?: PoolColor,
    ) => {
      if (typeof coordOrR === 'number') {
        dispatch({
          type: 'STAGE_CELL',
          coord: { r: coordOrR, c: cOrColor as number },
          colorOverride: maybeColor,
        });
      } else {
        dispatch({
          type: 'STAGE_CELL',
          coord: coordOrR,
          colorOverride: cOrColor as PoolColor | undefined,
        });
      }
    },
    [],
  );

  const unstageCell = useCallback<UnstageCellFn>(
    (coordOrR: CellCoord | number, maybeC?: number) => {
      if (typeof coordOrR === 'number') {
        dispatch({
          type: 'UNSTAGE_CELL',
          coord: { r: coordOrR, c: maybeC as number },
        });
      } else {
        dispatch({ type: 'UNSTAGE_CELL', coord: coordOrR });
      }
    },
    [],
  );

  const clearStaged = useCallback(() => {
    dispatch({ type: 'CLEAR_STAGED' });
  }, []);

  const confirmPlacement = useCallback(() => {
    dispatch({ type: 'CONFIRM_PLACEMENT', nowMs: getNow() });
  }, [getNow]);

  const declareImpossible = useCallback(() => {
    dispatch({ type: 'DECLARE_IMPOSSIBLE', nowMs: getNow() });
  }, [getNow]);

  const toggleScratchpad = useCallback((enabled?: boolean) => {
    dispatch({ type: 'TOGGLE_SCRATCHPAD', enabled });
  }, []);

  const startScratchpadPath = useCallback(
    (color: PieceColor, coord: CellCoord) => {
      dispatch({ type: 'START_SCRATCHPAD_PATH', color, coord });
    },
    [],
  );

  const extendScratchpadPath = useCallback(
    (coord: CellCoord, colorOverride?: PieceColor) => {
      dispatch({ type: 'EXTEND_SCRATCHPAD_PATH', coord, colorOverride });
    },
    [],
  );

  const clearScratchpadColor = useCallback((color: PieceColor) => {
    dispatch({ type: 'CLEAR_SCRATCHPAD_COLOR', color });
  }, []);

  const clearScratchpad = useCallback(() => {
    dispatch({ type: 'CLEAR_SCRATCHPAD' });
  }, []);

  const startProofPath = useCallback((color: PieceColor, coord: CellCoord) => {
    dispatch({ type: 'START_PROOF_PATH', color, coord });
  }, []);

  const extendProofPath = useCallback(
    (coord: CellCoord, colorOverride?: PieceColor) => {
      dispatch({ type: 'EXTEND_PROOF_PATH', coord, colorOverride });
    },
    [],
  );

  const placeProofPartner = useCallback(
    (color: PoolColor, coord: CellCoord) => {
      dispatch({ type: 'PLACE_PROOF_PARTNER', color, coord });
    },
    [],
  );

  const clearProofColor = useCallback((color: PieceColor) => {
    dispatch({ type: 'CLEAR_PROOF_COLOR', color });
  }, []);

  const clearAllProof = useCallback(() => {
    dispatch({ type: 'CLEAR_ALL_PROOF' });
  }, []);

  const submitCurrentProof = useCallback(() => {
    dispatch({ type: 'SUBMIT_PROOF', nowMs: getNow() });
  }, [getNow]);

  const forfeitCurrentProof = useCallback(() => {
    dispatch({ type: 'FORFEIT_PROOF', nowMs: getNow() });
  }, [getNow]);

  const setReplayIndex = useCallback((index: number) => {
    dispatch({ type: 'SET_REPLAY_INDEX', index });
  }, []);

  const stepReplay = useCallback((delta: number) => {
    dispatch({ type: 'STEP_REPLAY', delta });
  }, []);

  const requestSolutionAnalysis = useCallback(
    (options?: SolveOptions) => {
      dispatch({
        type: 'REQUEST_SOLUTION_ANALYSIS',
        options,
        hasAiBridge: Boolean(aiBridge),
      });
    },
    [aiBridge],
  );

  // Derived selectors (pure memoized computations)
  const proofChecklist = useMemo<ProofPairChecklistItem[]>(() => {
    if (state.match.phase !== 'prove' || state.match.currentRound === null) {
      return [];
    }
    return getProofChecklist(
      state.match.currentRound.board,
      draftToProofSubmission(state.proofDraft),
    );
  }, [state.match.phase, state.match.currentRound, state.proofDraft]);

  const replayFrames = useMemo<ReplayFrame[]>(() => {
    if (
      state.match.currentRound === null ||
      (state.match.phase !== 'round-end' && state.match.phase !== 'match-end')
    ) {
      return [];
    }
    return buildReplayFrames(state.match.currentRound);
  }, [state.match.phase, state.match.currentRound]);

  const currentReplayFrame =
    replayFrames.length > 0 ? (replayFrames[state.replayIndex] ?? null) : null;

  const isTimerUnlimited =
    state.match.settings.timerPreset === 'unlimited' ||
    getCurrentPhaseDurationSec(state.match) === null;

  const value = useMemo<GameContextValue>(
    () => ({
      match: state.match,
      settings: state.match.settings,
      currentRound: state.match.currentRound,
      updateSettings,

      startMatch,
      completeCoinToss,
      chooseOrder,
      advanceRound,
      nextRound: advanceRound,
      rematch,
      returnToLobby,

      selectedColor: state.selectedColor,
      stagedPlacements: state.stagedPlacements,
      placementError: state.placementError,
      selectColor,
      stageCell,
      unstageCell,
      clearStaged,
      confirmPlacement,

      scratchpadEnabled: state.scratchpadEnabled,
      scratchpadPaths: state.scratchpadPaths,
      scratchpadActiveColor: state.scratchpadActiveColor,
      toggleScratchpad,
      startScratchpadPath,
      extendScratchpadPath,
      clearScratchpadColor,
      clearScratchpad,

      declareImpossible,
      proofDraft: state.proofDraft,
      activeProofColor: state.activeProofColor,
      proofErrors: state.proofErrors,
      proofChecklist,
      startProofPath,
      extendProofPath,
      placeProofPartner,
      clearProofColor,
      clearAllProof,
      submitCurrentProof,
      forfeitCurrentProof,

      remainingMs: state.remainingMs,
      isTimerUnlimited,
      isAiThinking,
      aiError: state.aiError,

      replayFrames,
      replayIndex: state.replayIndex,
      currentReplayFrame,
      setReplayIndex,
      stepReplay,
      solutionAnalysis: state.solutionAnalysis,
      requestSolutionAnalysis,

      isMuted,
      setMuted,
      toggleMuted,
      soundEngine: resolvedSoundEngine,
    }),
    [
      state,
      updateSettings,
      startMatch,
      completeCoinToss,
      chooseOrder,
      advanceRound,
      rematch,
      returnToLobby,
      selectColor,
      stageCell,
      unstageCell,
      clearStaged,
      confirmPlacement,
      toggleScratchpad,
      startScratchpadPath,
      extendScratchpadPath,
      clearScratchpadColor,
      clearScratchpad,
      declareImpossible,
      proofChecklist,
      startProofPath,
      extendProofPath,
      placeProofPartner,
      clearProofColor,
      clearAllProof,
      submitCurrentProof,
      forfeitCurrentProof,
      isTimerUnlimited,
      isAiThinking,
      replayFrames,
      currentReplayFrame,
      setReplayIndex,
      stepReplay,
      requestSolutionAnalysis,
      isMuted,
      setMuted,
      toggleMuted,
      resolvedSoundEngine,
    ],
  );

  return createElement(GameContext.Provider, { value }, children);
}

/** Consumes the Color Link game store context. Must be used inside `<GameProvider>`. */
export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (ctx === null) {
    throw new Error('useGame must be used within a GameProvider');
  }
  return ctx;
}

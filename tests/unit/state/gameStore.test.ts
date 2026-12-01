import { createElement, StrictMode, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SoundEngine } from '../../../src/audio/sfx';
import {
  cloneBoardCells,
  type AiDifficulty,
  type AiProofDecision,
  type AiTurnDecision,
  type BoardPreset,
  type BoardState,
  type MatchState,
  type SolveOptions,
  type SolveResult,
  type TurnOrderChoice,
} from '../../../src/engine';
import {
  createInitialGameControllerState,
  DEFAULT_GAME_SETTINGS,
  GameProvider,
  gameReducer,
  getAiTurnKey,
  useGame,
  type AiBridge,
  type GameProviderProps,
} from '../../../src/state';

function createMockSoundEngine() {
  let muted = false;
  const listeners = new Set<(m: boolean) => void>();

  const engine = {
    isMuted: () => muted,
    setMuted: (next: boolean) => {
      if (next === muted) return;
      muted = next;
      for (const l of listeners) l(muted);
    },
    toggleMuted: () => {
      muted = !muted;
      for (const l of listeners) l(muted);
      return muted;
    },
    subscribe: (listener: (nextMuted: boolean) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    playPlace: vi.fn<() => void>(),
    playPathStep: vi.fn<(stepIndex?: number) => void>(),
    playImpossible: vi.fn<() => void>(),
    playProofSuccess: vi.fn<() => void>(),
    playProofFail: vi.fn<() => void>(),
    playUiClick: vi.fn<() => void>(),
    playTurnChange: vi.fn<() => void>(),
    dispose: vi.fn<() => void>(),
  };

  return engine satisfies SoundEngine;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeWrapper(
  props: Omit<GameProviderProps, 'children'> = {},
  strictMode = false,
) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const provider = createElement(GameProvider, { ...props, children });
    return strictMode ? createElement(StrictMode, null, provider) : provider;
  };
}

describe('gameStore — defaults, settings & timers', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('defaults to Unlimited timer with remainingMs === null and throws outside GameProvider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useGame())).toThrow(
      'useGame must be used within a GameProvider',
    );
    consoleSpy.mockRestore();

    expect(DEFAULT_GAME_SETTINGS.timerPreset).toBe('unlimited');

    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({ soundEngine: createMockSoundEngine() }),
    });

    expect(result.current.match.phase).toBe('lobby');
    expect(result.current.settings.timerPreset).toBe('unlimited');
    expect(result.current.remainingMs).toBeNull();
    expect(result.current.isTimerUnlimited).toBe(true);

    act(() => {
      result.current.startMatch(
        { mode: 'local', format: 'single', selectedBoardId: 'campaign-r4' },
        { skipCoinTossPhase: true, initialStarter: 0 },
      );
    });

    expect(result.current.match.phase).toBe('place');
    expect(result.current.remainingMs).toBeNull();
    expect(result.current.isTimerUnlimited).toBe(true);
  });

  it('runs drift-free countdown in fast/official presets and auto-triggers late, unproved, and order-choice timeouts once', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const sound = createMockSoundEngine();
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: sound,
        initialSettings: {
          mode: 'local',
          format: 'bo5',
          timerPreset: 'fast',
          selectedBoardId: 'campaign-r4',
        },
        timerTickMs: 100,
      }),
    });

    // 1. Placement timeout ('late') in fast preset (90s)
    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
    });

    expect(result.current.remainingMs).toBe(90_000);
    expect(result.current.isTimerUnlimited).toBe(false);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.remainingMs).toBe(80_000);

    act(() => {
      vi.advanceTimersByTime(80_200);
    });
    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('late');
    expect(result.current.currentRound?.winner).toBe(1);
    expect(result.current.match.scores).toEqual([0, 1]);
    expect(result.current.remainingMs).toBeNull();

    // Extra ticks must NOT double-fire timeout
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current.match.scores).toEqual([0, 1]);

    // 2. Advance to Round 2 -> 'order-choice' (45s in fast preset), loser (player 0) chooses
    act(() => {
      result.current.advanceRound();
    });
    expect(result.current.match.phase).toBe('order-choice');
    expect(result.current.match.orderChooser).toBe(0);
    expect(result.current.remainingMs).toBe(45_000);

    // Expire order-choice timer -> loser auto-assigned 'second' (winner player 1 goes first) + fresh 90s Turn 1 timer
    act(() => {
      vi.advanceTimersByTime(45_200);
    });
    expect(result.current.match.phase).toBe('place');
    expect(result.current.currentRound?.firstPlayer).toBe(1);
    expect(result.current.currentRound?.activePlayer).toBe(1);
    expect(result.current.remainingMs).toBe(90_000);

    // 3. Proof timeout ('unproved') in official preset (300s)
    act(() => {
      result.current.startMatch(
        { mode: 'local', format: 'single', timerPreset: 'official', selectedBoardId: 'campaign-r4' },
        { skipCoinTossPhase: true, initialStarter: 0 },
      );
    });
    expect(result.current.remainingMs).toBe(180_000);

    // Turn 1 placement by Player 0
    act(() => {
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
    });
    expect(result.current.currentRound?.turnNumber).toBe(2);
    expect(result.current.remainingMs).toBe(180_000);

    // Turn 2 Player 1 declares Impossible -> Proof Mode (300s official)
    act(() => {
      result.current.declareImpossible();
    });
    expect(result.current.match.phase).toBe('prove');
    expect(result.current.remainingMs).toBe(300_000);

    act(() => {
      vi.advanceTimersByTime(300_200);
    });
    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('unproved');
    expect(result.current.currentRound?.winner).toBe(1);
    expect(result.current.remainingMs).toBeNull();
  });
});

describe('gameStore — placement staging, scratchpad & Local 2P vs AI handoff', () => {
  it('validates staging rules, supports both coordinate overloads, confirms placements, and fires playPlace()', () => {
    const sound = createMockSoundEngine();
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: sound,
        initialSettings: {
          mode: 'local',
          format: 'single',
          selectedBoardId: 'donut', // has 3x3 center walls at r=3..5, c=3..5
        },
      }),
    });

    act(() => {
      result.current.startMatch(undefined, { initialStarter: 0 });
    });
    expect(result.current.match.phase).toBe('coin-toss');

    act(() => {
      result.current.completeCoinToss();
    });
    expect(result.current.match.phase).toBe('place');

    // Reject staging on a wall cell
    act(() => {
      result.current.selectColor('A');
      result.current.stageCell(4, 4);
    });
    expect(result.current.placementError?.code).toBe('cell-wall');
    expect(result.current.stagedPlacements).toHaveLength(0);

    // Stage using (r, c) overload, unstage, then re-stage using ({ r, c }) overload
    act(() => {
      result.current.stageCell(0, 0, 'A');
    });
    expect(result.current.stagedPlacements).toEqual([{ color: 'A', r: 0, c: 0 }]);

    act(() => {
      result.current.unstageCell(0, 0);
    });
    expect(result.current.stagedPlacements).toHaveLength(0);

    act(() => {
      result.current.stageCell({ r: 0, c: 0 }, 'A');
      result.current.confirmPlacement();
    });

    expect(result.current.currentRound?.turnNumber).toBe(2);
    expect(result.current.currentRound?.activePlayer).toBe(1);
    expect(result.current.currentRound?.board.cells[0][0]).toBe('A');
    expect(sound.playPlace).toHaveBeenCalledTimes(1);

    // Turn 2 requires 2 distinct colors on empty cells
    act(() => {
      result.current.stageCell(0, 0, 'B'); // occupied
    });
    expect(result.current.placementError?.code).toBe('cell-occupied');

    act(() => {
      result.current.stageCell(0, 1, 'B');
      result.current.stageCell(0, 2, 'B'); // same color rejected
    });
    expect(result.current.placementError?.code).toBe('same-color');
    expect(result.current.stagedPlacements).toHaveLength(1);

    // Confirming with only 1 staged piece on Turn 2 fails with wrong-count
    act(() => {
      result.current.confirmPlacement();
    });
    expect(result.current.placementError?.code).toBe('wrong-count');

    act(() => {
      result.current.clearStaged();
    });
    expect(result.current.stagedPlacements).toHaveLength(0);
    expect(result.current.placementError).toBeNull();
  });

  it('keeps scratchpad isolated from board.cells, supports drag-back undo, auto-clears on Local 2P handoff, and persists in AI mode', async () => {
    const sound = createMockSoundEngine();

    // Part A: Local 2P mode auto-clear
    const localHook = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: sound,
        initialSettings: {
          mode: 'local',
          format: 'single',
          selectedBoardId: 'donut',
        },
      }),
    });

    act(() => {
      localHook.result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
    });

    const boardBefore = cloneBoardCells(
      localHook.result.current.currentRound!.board.cells,
    );

    act(() => {
      localHook.result.current.toggleScratchpad(true);
      localHook.result.current.startScratchpadPath('A', { r: 0, c: 0 });
      localHook.result.current.extendScratchpadPath({ r: 0, c: 1 });
      localHook.result.current.extendScratchpadPath({ r: 0, c: 2 });
      // Non-adjacent jump ignored
      localHook.result.current.extendScratchpadPath({ r: 2, c: 2 });
      // Drag-back undo
      localHook.result.current.extendScratchpadPath({ r: 0, c: 1 });
    });

    expect(localHook.result.current.scratchpadPaths.A).toEqual([
      { r: 0, c: 0 },
      { r: 0, c: 1 },
    ]);
    // Board cells untouched!
    expect(localHook.result.current.currentRound!.board.cells).toEqual(boardBefore);

    // Confirm placement in Local 2P -> auto-clears scratchpad for Player 2 handoff
    act(() => {
      localHook.result.current.stageCell(0, 0, 'A');
      localHook.result.current.confirmPlacement();
    });
    expect(localHook.result.current.scratchpadPaths).toEqual({});
    expect(localHook.result.current.scratchpadEnabled).toBe(false);

    // Part B: AI mode preserves scratchpad across human & AI turns in same round
    const aiBridge: AiBridge = {
      computeTurn: vi.fn(async (): Promise<AiTurnDecision> => ({
        type: 'place',
        placements: [
          { color: 'B', r: 8, c: 8 },
          { color: 'C', r: 8, c: 7 },
        ],
      })),
      computeProof: vi.fn(async (): Promise<AiProofDecision> => ({ type: 'forfeit' })),
      solveBoard: vi.fn(async (): Promise<SolveResult> => ({
        status: 'timeout',
        nodesVisited: 0,
        elapsedMs: 1,
      })),
    };

    const aiHook = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge,
        soundEngine: sound,
        initialSettings: {
          mode: 'ai',
          format: 'single',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    act(() => {
      aiHook.result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
    });

    act(() => {
      aiHook.result.current.toggleScratchpad(true);
      aiHook.result.current.startScratchpadPath('A', { r: 0, c: 0 });
      aiHook.result.current.extendScratchpadPath({ r: 0, c: 1 });
      aiHook.result.current.stageCell(0, 0, 'A');
      aiHook.result.current.confirmPlacement();
    });

    // Wait for AI Turn 2 to settle
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(aiHook.result.current.currentRound?.turnNumber).toBe(3);
    expect(aiHook.result.current.currentRound?.activePlayer).toBe(0);
    expect(aiHook.result.current.scratchpadPaths.A).toEqual([
      { r: 0, c: 0 },
      { r: 0, c: 1 },
    ]);

    act(() => {
      aiHook.result.current.clearScratchpadColor('A');
    });
    expect(aiHook.result.current.scratchpadPaths).toEqual({});
  });
});

describe('gameStore — interactive proof draft, seamless ghost partner & validation retry', () => {
  it('supports seamless unpaired ghost partner drag/backtrack, explicit partner placement, invalid retry preserving timer, and valid submission', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const sound = createMockSoundEngine();
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: sound,
        initialSettings: {
          mode: 'local',
          format: 'single',
          timerPreset: 'fast',
          selectedBoardId: 'campaign-r4', // 9x9 blank arena, zero fixed pieces
        },
      }),
    });

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
    });

    // Turn 1: cannot declare Impossible
    act(() => {
      result.current.declareImpossible();
    });
    expect(result.current.match.phase).toBe('place');

    // Turn 1: Player 0 places single unpaired piece 'A' at (0, 0)
    act(() => {
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
    });

    // Turn 2: Player 1 declares Impossible -> Player 0 enters Proof Mode
    act(() => {
      result.current.declareImpossible();
    });
    expect(result.current.match.phase).toBe('prove');
    expect(result.current.currentRound?.prover).toBe(0);
    expect(sound.playImpossible).toHaveBeenCalledTimes(1);

    // Checklist starts with A unpaired
    expect(result.current.proofChecklist).toHaveLength(1);
    expect(result.current.proofChecklist[0].status).toBe('unpaired');

    // Advance timer 5 seconds
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current.remainingMs).toBe(145_000);

    // Seamless drag from (0,0) -> (0,1) -> (0,2) (length 3, too short)
    act(() => {
      result.current.startProofPath('A', { r: 0, c: 0 });
      result.current.extendProofPath({ r: 0, c: 1 });
      result.current.extendProofPath({ r: 0, c: 2 });
    });

    expect(result.current.proofDraft.partners.A).toEqual({ r: 0, c: 2 });
    expect(result.current.proofChecklist[0].status).toBe('too-short');
    expect(result.current.proofChecklist[0].length).toBe(3);

    // Submitting invalid (<6 cells) proof keeps Proof Mode active, preserves draft & timer, exposes errors, plays fail SFX
    act(() => {
      result.current.submitCurrentProof();
    });
    expect(result.current.match.phase).toBe('prove');
    expect(result.current.remainingMs).toBe(145_000);
    expect(result.current.proofErrors.length).toBeGreaterThan(0);
    expect(result.current.proofErrors.some((e) => e.code === 'path-too-short')).toBe(
      true,
    );
    expect(sound.playProofFail).toHaveBeenCalledTimes(1);

    // Dragging back to (0,1) clears proofErrors and moves auto ghost partner to (0,1)
    act(() => {
      result.current.extendProofPath({ r: 0, c: 1 });
    });
    expect(result.current.proofErrors).toEqual([]);
    expect(result.current.proofDraft.partners.A).toEqual({ r: 0, c: 1 });

    // Dragging back to origin (0,0) removes auto ghost partner cleanly
    act(() => {
      result.current.extendProofPath({ r: 0, c: 0 });
    });
    expect(result.current.proofDraft.partners.A).toBeUndefined();
    expect(result.current.proofChecklist[0].status).toBe('unpaired');

    // Now test explicit partner placement + drawing from ghost partner back to board piece
    act(() => {
      result.current.placeProofPartner('A', { r: 0, c: 5 });
      result.current.startProofPath('A', { r: 0, c: 5 });
      result.current.extendProofPath({ r: 0, c: 4 });
      result.current.extendProofPath({ r: 0, c: 3 });
      result.current.extendProofPath({ r: 0, c: 2 });
      result.current.extendProofPath({ r: 0, c: 1 });
      result.current.extendProofPath({ r: 0, c: 0 });
    });

    expect(result.current.proofChecklist[0].status).toBe('valid');
    expect(result.current.proofChecklist[0].length).toBe(6);

    // Submit valid proof -> transitions to 'round-end', awards Prover, plays proof-success
    act(() => {
      result.current.submitCurrentProof();
    });

    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('proved');
    expect(result.current.currentRound?.winner).toBe(0);
    expect(result.current.match.scores).toEqual([1, 0]);
    expect(sound.playProofSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.replayFrames.length).toBe(3); // initial + turn 1 place + turn 2 impossible
    expect(result.current.replayIndex).toBe(2);

    vi.useRealTimers();
  });

  it('handles clearProofColor, clearAllProof, and forfeitCurrentProof cleanly', () => {
    const sound = createMockSoundEngine();
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: sound,
        initialSettings: {
          mode: 'local',
          format: 'single',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
      result.current.declareImpossible();
      result.current.startProofPath('A', { r: 0, c: 0 });
      result.current.extendProofPath({ r: 0, c: 1 });
    });

    expect(result.current.proofDraft.paths.A).toHaveLength(2);

    act(() => {
      result.current.clearProofColor('A');
    });
    expect(result.current.proofDraft.paths.A).toBeUndefined();
    expect(result.current.proofDraft.partners.A).toBeUndefined();

    act(() => {
      result.current.placeProofPartner('A', { r: 0, c: 5 });
      result.current.clearAllProof();
    });
    expect(result.current.proofDraft).toEqual({ partners: {}, paths: {} });

    act(() => {
      result.current.forfeitCurrentProof();
    });
    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('forfeit');
    expect(result.current.currentRound?.winner).toBe(1);
  });
});

describe('gameStore — AI bridge orchestration, StrictMode safety, replay & solution analysis', () => {
  it('orchestrates AI turns, defensive invalid-proof fallback, AI order-choice, and StrictMode double-invoke without calling dispose()', async () => {
    const sound = createMockSoundEngine();
    const cancelSpy = vi.fn();
    const disposeSpy = vi.fn();
    const chooseOrderSpy = vi.fn(async (): Promise<TurnOrderChoice> => 'second');

    const aiBridge: AiBridge = {
      computeTurn: vi.fn(async (): Promise<AiTurnDecision> => ({
        type: 'place',
        placements: [
          { color: 'B', r: 1, c: 0 },
          { color: 'C', r: 2, c: 0 },
        ],
      })),
      // Return an intentionally invalid proof to verify deterministic engine fallback to forfeit
      computeProof: vi.fn(async (): Promise<AiProofDecision> => ({
        type: 'submit',
        proof: { partners: [], paths: {} },
      })),
      solveBoard: vi.fn(async (): Promise<SolveResult> => ({
        status: 'impossible',
        reason: 'over-capacity',
        nodesVisited: 12,
        elapsedMs: 4,
      })),
      chooseOrder: chooseOrderSpy,
      cancel: cancelSpy,
      dispose: disposeSpy,
    };

    const { result, unmount } = renderHook(() => useGame(), {
      wrapper: makeWrapper(
        {
          aiBridge,
          soundEngine: sound,
          initialSettings: {
            mode: 'ai',
            format: 'bo5',
            selectedBoardId: 'campaign-r1',
          },
        },
        true, // React.StrictMode enabled!
      ),
    });

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
    });

    // Turn 1: Human places A at (0,0) -> triggers AI Turn 2
    act(() => {
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
    });

    expect(result.current.isAiThinking).toBe(true);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.isAiThinking).toBe(false);
    expect(result.current.currentRound?.turnNumber).toBe(3);
    expect(result.current.currentRound?.activePlayer).toBe(0);
    // StrictMode SFX deduplication: human placement + AI placement = 2 total (not 4)
    expect(sound.playPlace).toHaveBeenCalledTimes(2);

    // Turn 3: Human declares Impossible -> AI is Prover -> invalid AI proof falls back cleanly to forfeit!
    act(() => {
      result.current.declareImpossible();
    });
    expect(result.current.match.phase).toBe('prove');
    expect(result.current.isAiThinking).toBe(true);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('forfeit');
    expect(result.current.currentRound?.winner).toBe(0);
    expect(result.current.match.scores).toEqual([1, 0]);

    // Advance to Round 2 -> AI lost Round 1 so AI is orderChooser === 1 -> calls chooseOrder('second') -> Human goes first!
    act(() => {
      result.current.nextRound();
    });
    expect(result.current.match.phase).toBe('order-choice');
    expect(result.current.match.orderChooser).toBe(1);
    expect(result.current.isAiThinking).toBe(true);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(chooseOrderSpy).toHaveBeenCalled();
    expect(result.current.match.phase).toBe('place');
    expect(result.current.match.roundNumber).toBe(2);
    expect(result.current.currentRound?.firstPlayer).toBe(0);

    unmount();
    // External aiBridge.dispose() MUST NEVER be called by GameProvider cleanup!
    expect(disposeSpy).not.toHaveBeenCalled();
  });

  it('cancels in-flight AI turns and post-round solution analysis when navigating away, and clamps replay stepping', async () => {
    const turnDeferred = createDeferred<AiTurnDecision>();
    const solveDeferred = createDeferred<SolveResult>();
    const cancelSpy = vi.fn();

    const aiBridge: AiBridge = {
      computeTurn: vi.fn(() => turnDeferred.promise),
      computeProof: vi.fn(async (): Promise<AiProofDecision> => ({ type: 'forfeit' })),
      solveBoard: vi.fn((_board: BoardState) => solveDeferred.promise),
      cancel: cancelSpy,
    };

    const sound = createMockSoundEngine();
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge,
        soundEngine: sound,
        initialSettings: {
          mode: 'ai',
          format: 'bo5',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    // Launch AI Turn 1 and let the deferred microtask invoke computeTurn before cancelling
    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 1,
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.isAiThinking).toBe(true);
    expect(aiBridge.computeTurn).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.returnToLobby();
    });
    expect(result.current.match.phase).toBe('lobby');
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    // Resolving the stale AI turn after returnToLobby must have zero effect
    await act(async () => {
      turnDeferred.resolve({
        type: 'place',
        placements: [{ color: 'A', r: 0, c: 0 }],
      });
      await Promise.resolve();
    });
    expect(result.current.match.phase).toBe('lobby');

    // Now play a short local round to reach 'round-end' and test replay + solution analysis cancellation
    act(() => {
      result.current.startMatch(
        { mode: 'local', format: 'bo5', selectedBoardId: 'campaign-r4' },
        { skipCoinTossPhase: true, initialStarter: 0 },
      );
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
      result.current.declareImpossible();
      result.current.forfeitCurrentProof();
    });

    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.replayFrames).toHaveLength(3);
    expect(result.current.replayIndex).toBe(2);

    // Test replay stepping and clamping
    act(() => {
      result.current.stepReplay(-10);
    });
    expect(result.current.replayIndex).toBe(0);
    expect(result.current.currentReplayFrame?.action).toBe('initial');

    act(() => {
      result.current.stepReplay(1);
    });
    expect(result.current.replayIndex).toBe(1);
    expect(result.current.currentReplayFrame?.action).toBe('place');

    act(() => {
      result.current.setReplayIndex(99);
    });
    expect(result.current.replayIndex).toBe(2);

    // Start post-round solution analysis and let the deferred microtask invoke solveBoard
    act(() => {
      result.current.requestSolutionAnalysis({ maxTimeMs: 250 });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.solutionAnalysis.status).toBe('analyzing');
    expect(aiBridge.solveBoard).toHaveBeenCalledTimes(1);

    // Advance to next round while analysis is still pending -> must cancel & ignore late resolution
    const cancelCountBefore = cancelSpy.mock.calls.length;
    act(() => {
      result.current.advanceRound();
    });
    expect(result.current.match.phase).toBe('order-choice');
    expect(result.current.solutionAnalysis.status).toBe('idle');
    expect(cancelSpy.mock.calls.length).toBeGreaterThan(cancelCountBefore);

    await act(async () => {
      solveDeferred.resolve({
        status: 'solved',
        proof: { partners: [], paths: {} },
        nodesVisited: 5,
        elapsedMs: 2,
      });
      await Promise.resolve();
    });
    expect(result.current.solutionAnalysis.status).toBe('idle');

    // Reactive mute controls via useSyncExternalStore
    expect(result.current.isMuted).toBe(false);
    act(() => {
      result.current.toggleMuted();
    });
    expect(result.current.isMuted).toBe(true);
    act(() => {
      result.current.setMuted(false);
    });
    expect(result.current.isMuted).toBe(false);
  });

  it('resolves completed post-round solution analysis into solved status and supports rematch', async () => {
    const expectedProof = {
      partners: [{ color: 'A' as const, r: 0, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
      },
    };
    const aiBridge: AiBridge = {
      computeTurn: vi.fn(async (): Promise<AiTurnDecision> => ({ type: 'impossible' })),
      computeProof: vi.fn(async (): Promise<AiProofDecision> => ({ type: 'forfeit' })),
      solveBoard: vi.fn(async (): Promise<SolveResult> => ({
        status: 'solved',
        proof: expectedProof,
        nodesVisited: 10,
        elapsedMs: 3,
      })),
    };

    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge,
        soundEngine: createMockSoundEngine(),
        initialSettings: {
          mode: 'local',
          format: 'single',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
      result.current.declareImpossible();
      result.current.forfeitCurrentProof();
    });

    act(() => {
      result.current.requestSolutionAnalysis();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.solutionAnalysis.status).toBe('solved');
    if (result.current.solutionAnalysis.status === 'solved') {
      expect(result.current.solutionAnalysis.result.proof).toEqual(expectedProof);
    }

    // Single round -> advanceRound enters match-end, then rematch resets everything
    act(() => {
      result.current.advanceRound();
    });
    expect(result.current.match.phase).toBe('match-end');

    act(() => {
      result.current.rematch({ skipCoinTossPhase: true, initialStarter: 0 });
    });
    expect(result.current.match.phase).toBe('place');
    expect(result.current.match.scores).toEqual([0, 0]);
    expect(result.current.solutionAnalysis.status).toBe('idle');
  });

  it('updates lobby settings safely and falls back to declareImpossible if AI proposes an illegal placement on Turn 2+', async () => {
    const aiBridge: AiBridge = {
      // Intentionally return an illegal same-color placement on Turn 2
      computeTurn: vi.fn(async (): Promise<AiTurnDecision> => ({
        type: 'place',
        placements: [
          { color: 'A', r: 0, c: 1 },
          { color: 'A', r: 0, c: 2 },
        ],
      })),
      computeProof: vi.fn(async (): Promise<AiProofDecision> => ({ type: 'forfeit' })),
      solveBoard: vi.fn(async (): Promise<SolveResult> => ({
        status: 'timeout',
        nodesVisited: 0,
        elapsedMs: 1,
      })),
    };

    const sound = createMockSoundEngine();
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge,
        soundEngine: sound,
      }),
    });

    act(() => {
      result.current.updateSettings({
        difficulty: 'hard',
        timerPreset: 'official',
        format: 'single',
        selectedBoardId: 'classic-7x7',
      });
    });

    expect(result.current.settings.difficulty).toBe('hard');
    expect(result.current.settings.timerPreset).toBe('official');
    expect(result.current.settings.selectedBoardId).toBe('classic-7x7');

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Defensive fallback converted illegal AI placement into Impossible -> Human is Prover
    expect(result.current.match.phase).toBe('prove');
    expect(result.current.currentRound?.declarer).toBe(1);
    expect(result.current.currentRound?.prover).toBe(0);
    expect(sound.playImpossible).toHaveBeenCalledTimes(1);
  });
});

describe('gameStore — regression guards for AI contracts, cancellation, phases, settings, proof draft & rematch', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('accepts a worker-client-shaped bridge with synchronous chooseOrder and optional 3rd options object without casts and passes undefined as 3rd arg', async () => {
    interface WorkerRequestOptions {
      requestId?: string;
      timeoutMs?: number;
    }
    interface WorkerComputeOptions {
      seed?: number;
    }

    const computeTurnSpy = vi.fn(
      async (
        _state: MatchState,
        _difficulty: AiDifficulty,
        _options?: WorkerRequestOptions,
      ): Promise<AiTurnDecision> => ({
        type: 'place',
        placements: [
          { color: 'B', r: 1, c: 0 },
          { color: 'C', r: 2, c: 0 },
        ],
      }),
    );
    const computeProofSpy = vi.fn(
      async (
        _state: MatchState,
        _difficulty: AiDifficulty,
        _options?: WorkerRequestOptions,
      ): Promise<AiProofDecision> => ({ type: 'forfeit' }),
    );
    const solveBoardSpy = vi.fn(
      async (
        _board: BoardState,
        _options?: SolveOptions & WorkerRequestOptions,
      ): Promise<SolveResult> => ({
        status: 'impossible',
        reason: 'over-capacity',
        nodesVisited: 3,
        elapsedMs: 1,
      }),
    );
    const chooseOrderSpy = vi.fn(
      (
        _state: MatchState,
        _difficulty: AiDifficulty,
        _options?: WorkerComputeOptions,
      ): TurnOrderChoice => 'second',
    );
    const cancelSpy = vi.fn((_requestId?: string) => {});
    const disposeSpy = vi.fn(() => {});

    // Direct assignment with zero casts verifies structural compatibility
    const workerClientShaped: AiBridge = {
      computeTurn: computeTurnSpy,
      computeProof: computeProofSpy,
      solveBoard: solveBoardSpy,
      chooseOrder: chooseOrderSpy,
      cancel: cancelSpy,
      dispose: disposeSpy,
    };

    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge: workerClientShaped,
        soundEngine: createMockSoundEngine(),
        initialSettings: {
          mode: 'ai',
          format: 'bo5',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
      result.current.stageCell(0, 0, 'A');
      result.current.confirmPlacement();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(computeTurnSpy).toHaveBeenCalledTimes(1);
    expect(computeTurnSpy.mock.calls[0]).toHaveLength(2);
    expect(computeTurnSpy.mock.calls[0][2]).toBeUndefined();

    // Trigger AI proof
    act(() => {
      result.current.declareImpossible();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(computeProofSpy).toHaveBeenCalledTimes(1);
    expect(computeProofSpy.mock.calls[0]).toHaveLength(2);
    expect(computeProofSpy.mock.calls[0][2]).toBeUndefined();
    expect(result.current.match.phase).toBe('round-end');

    // Trigger post-round solveBoard without options and verify no 3rd argument
    act(() => {
      result.current.requestSolutionAnalysis();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(solveBoardSpy).toHaveBeenCalledTimes(1);
    expect(solveBoardSpy.mock.calls[0]).toHaveLength(1);
    expect(solveBoardSpy.mock.calls[0][1]).toBeUndefined();

    // Advance to Round 2 -> AI lost Round 1 -> synchronous chooseOrder('second')
    act(() => {
      result.current.advanceRound();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(chooseOrderSpy).toHaveBeenCalledTimes(1);
    expect(chooseOrderSpy.mock.calls[0]).toHaveLength(2);
    expect(chooseOrderSpy.mock.calls[0][2]).toBeUndefined();
    expect(result.current.match.phase).toBe('place');
    expect(result.current.currentRound?.firstPlayer).toBe(0);
  });

  it('does not invoke aiBridge.computeTurn or aiBridge.solveBoard after synchronous cancellation before microtasks flush', async () => {
    const computeTurnSpy = vi.fn(
      async (): Promise<AiTurnDecision> => ({
        type: 'place',
        placements: [{ color: 'A', r: 0, c: 0 }],
      }),
    );
    const solveBoardSpy = vi.fn(
      async (): Promise<SolveResult> => ({
        status: 'timeout',
        nodesVisited: 0,
        elapsedMs: 1,
      }),
    );
    const cancelSpy = vi.fn();

    const aiBridge: AiBridge = {
      computeTurn: computeTurnSpy,
      computeProof: vi.fn(async (): Promise<AiProofDecision> => ({ type: 'forfeit' })),
      solveBoard: solveBoardSpy,
      cancel: cancelSpy,
    };

    // Part A: synchronous startMatch(AI starter) followed immediately by unmount()
    const turnHook = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge,
        soundEngine: createMockSoundEngine(),
        initialSettings: {
          mode: 'ai',
          format: 'bo5',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    flushSync(() => {
      turnHook.result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 1,
      });
    });
    turnHook.unmount();

    await Promise.resolve();
    await Promise.resolve();

    expect(computeTurnSpy).not.toHaveBeenCalled();
    expect(cancelSpy).not.toHaveBeenCalled();

    // Part B: synchronous requestSolutionAnalysis() followed immediately by advanceRound()
    const solveHook = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        aiBridge,
        soundEngine: createMockSoundEngine(),
        initialSettings: {
          mode: 'local',
          format: 'bo5',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    act(() => {
      solveHook.result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
      solveHook.result.current.stageCell(0, 0, 'A');
      solveHook.result.current.confirmPlacement();
      solveHook.result.current.declareImpossible();
      solveHook.result.current.forfeitCurrentProof();
    });
    expect(solveHook.result.current.match.phase).toBe('round-end');

    flushSync(() => {
      solveHook.result.current.requestSolutionAnalysis({ maxTimeMs: 100 });
    });
    flushSync(() => {
      solveHook.result.current.advanceRound();
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(solveBoardSpy).not.toHaveBeenCalled();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(solveHook.result.current.match.phase).toBe('order-choice');
    expect(solveHook.result.current.solutionAnalysis.status).toBe('idle');
  });

  it('enforces explicit phase guards on APPLY_AI_TURN, APPLY_AI_PROOF, and APPLY_AI_ORDER_CHOICE as exact identity no-ops', () => {
    // 1. Reach AI-controlled 'place' phase (Turn 1, AI starts)
    const lobby = createInitialGameControllerState({
      mode: 'ai',
      format: 'bo5',
      selectedBoardId: 'campaign-r4',
    });
    const placeState = gameReducer(lobby, {
      type: 'START_MATCH',
      options: { skipCoinTossPhase: true, initialStarter: 1 },
      nowMs: 1000,
    });
    const placeKey = getAiTurnKey(placeState.match);
    expect(placeState.match.phase).toBe('place');
    expect(placeKey).not.toBeNull();

    const proofInPlace = gameReducer(placeState, {
      type: 'APPLY_AI_PROOF',
      decision: { type: 'submit', proof: { partners: [], paths: {} } },
      expectedTurnKey: placeKey!,
      nowMs: 1100,
    });
    expect(proofInPlace).toBe(placeState);
    expect(proofInPlace.aiError).toBeNull();

    const orderInPlace = gameReducer(placeState, {
      type: 'APPLY_AI_ORDER_CHOICE',
      choice: 'first',
      expectedTurnKey: placeKey!,
      nowMs: 1100,
    });
    expect(orderInPlace).toBe(placeState);
    expect(orderInPlace.aiError).toBeNull();

    // 2. Reach AI-controlled 'prove' phase (AI placed Turn 1, Human declares Impossible on Turn 2)
    const afterAiTurn1 = gameReducer(placeState, {
      type: 'APPLY_AI_TURN',
      decision: { type: 'place', placements: [{ color: 'A', r: 0, c: 0 }] },
      expectedTurnKey: placeKey!,
      nowMs: 1200,
    });
    const proveState = gameReducer(afterAiTurn1, {
      type: 'DECLARE_IMPOSSIBLE',
      nowMs: 1300,
    });
    const proveKey = getAiTurnKey(proveState.match);
    expect(proveState.match.phase).toBe('prove');
    expect(proveKey).not.toBeNull();

    const turnPlaceInProve = gameReducer(proveState, {
      type: 'APPLY_AI_TURN',
      decision: { type: 'place', placements: [{ color: 'B', r: 1, c: 1 }] },
      expectedTurnKey: proveKey!,
      nowMs: 1400,
    });
    expect(turnPlaceInProve).toBe(proveState);
    expect(turnPlaceInProve.aiError).toBeNull();

    const turnImpInProve = gameReducer(proveState, {
      type: 'APPLY_AI_TURN',
      decision: { type: 'impossible' },
      expectedTurnKey: proveKey!,
      nowMs: 1400,
    });
    expect(turnImpInProve).toBe(proveState);
    expect(turnImpInProve.aiError).toBeNull();

    const orderInProve = gameReducer(proveState, {
      type: 'APPLY_AI_ORDER_CHOICE',
      choice: 'second',
      expectedTurnKey: proveKey!,
      nowMs: 1400,
    });
    expect(orderInProve).toBe(proveState);
    expect(orderInProve.aiError).toBeNull();

    // 3. Reach AI-controlled 'order-choice' phase (AI forfeits proof -> AI loses Round 1 -> AI chooses order)
    const roundEndState = gameReducer(proveState, {
      type: 'APPLY_AI_PROOF',
      decision: { type: 'forfeit' },
      expectedTurnKey: proveKey!,
      nowMs: 1500,
    });
    const orderState = gameReducer(roundEndState, {
      type: 'ADVANCE_ROUND',
      nowMs: 1600,
    });
    const orderKey = getAiTurnKey(orderState.match);
    expect(orderState.match.phase).toBe('order-choice');
    expect(orderKey).not.toBeNull();

    const turnInOrder = gameReducer(orderState, {
      type: 'APPLY_AI_TURN',
      decision: { type: 'place', placements: [{ color: 'B', r: 1, c: 1 }] },
      expectedTurnKey: orderKey!,
      nowMs: 1700,
    });
    expect(turnInOrder).toBe(orderState);
    expect(turnInOrder.aiError).toBeNull();

    const proofInOrder = gameReducer(orderState, {
      type: 'APPLY_AI_PROOF',
      decision: { type: 'submit', proof: { partners: [], paths: {} } },
      expectedTurnKey: orderKey!,
      nowMs: 1700,
    });
    expect(proofInOrder).toBe(orderState);
    expect(proofInOrder.aiError).toBeNull();
  });

  it('ignores mid-match updateSettings calls so active timer presets and deadlines stay synchronized', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: createMockSoundEngine(),
        initialSettings: {
          mode: 'local',
          format: 'single',
          timerPreset: 'fast',
          difficulty: 'normal',
          selectedBoardId: 'campaign-r4',
        },
        timerTickMs: 100,
      }),
    });

    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
    });

    expect(result.current.match.phase).toBe('place');
    expect(result.current.settings.timerPreset).toBe('fast');
    expect(result.current.isTimerUnlimited).toBe(false);
    expect(result.current.remainingMs).toBe(90_000);

    // Attempt mid-match settings mutation -> clean no-op
    act(() => {
      result.current.updateSettings({
        timerPreset: 'unlimited',
        difficulty: 'hard',
      });
    });

    expect(result.current.match.settings.timerPreset).toBe('fast');
    expect(result.current.match.settings.difficulty).toBe('normal');
    expect(result.current.isTimerUnlimited).toBe(false);
    expect(result.current.remainingMs).toBe(90_000);

    // Countdown continues uninterrupted and expires normally
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.remainingMs).toBe(80_000);

    act(() => {
      vi.advanceTimersByTime(80_200);
    });
    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('late');

    // Pure reducer identity check outside lobby
    const activeState = gameReducer(
      createInitialGameControllerState({ timerPreset: 'fast' }),
      {
        type: 'START_MATCH',
        options: { skipCoinTossPhase: true, initialStarter: 0 },
        nowMs: 1000,
      },
    );
    const ignored = gameReducer(activeState, {
      type: 'UPDATE_SETTINGS',
      patch: { timerPreset: 'unlimited' },
    });
    expect(ignored).toBe(activeState);
  });

  it('clears a dangling reverse-dragged proof path when moving an explicit partner onto the path tip', () => {
    const { result } = renderHook(() => useGame(), {
      wrapper: makeWrapper({
        soundEngine: createMockSoundEngine(),
        initialSettings: {
          mode: 'local',
          format: 'single',
          selectedBoardId: 'campaign-r4',
        },
      }),
    });

    // Place unpaired 'A' at (0, 1) and enter Proof Mode
    act(() => {
      result.current.startMatch(undefined, {
        skipCoinTossPhase: true,
        initialStarter: 0,
      });
      result.current.stageCell(0, 1, 'A');
      result.current.confirmPlacement();
      result.current.declareImpossible();
    });

    expect(result.current.match.phase).toBe('prove');

    // Place explicit partner at (0, 7) and reverse-drag partially to (0, 5)
    act(() => {
      result.current.placeProofPartner('A', { r: 0, c: 7 });
      result.current.startProofPath('A', { r: 0, c: 7 });
      result.current.extendProofPath({ r: 0, c: 6 });
      result.current.extendProofPath({ r: 0, c: 5 });
    });

    expect(result.current.proofDraft.paths.A).toEqual([
      { r: 0, c: 7 },
      { r: 0, c: 6 },
      { r: 0, c: 5 },
    ]);

    // Move explicit partner onto the reverse-dragged tip (0, 5):
    // old start (0, 7) is NOT the board piece (0, 1), so the dangling path MUST be cleared
    act(() => {
      result.current.placeProofPartner('A', { r: 0, c: 5 });
    });

    expect(result.current.proofDraft.partners.A).toEqual({ r: 0, c: 5 });
    expect(result.current.proofDraft.paths.A).toBeUndefined();

    // A fresh valid path from new partner (0, 5) to board piece (0, 1) validates and submits cleanly
    act(() => {
      result.current.startProofPath('A', { r: 0, c: 5 });
      result.current.extendProofPath({ r: 1, c: 5 });
      result.current.extendProofPath({ r: 1, c: 4 });
      result.current.extendProofPath({ r: 1, c: 3 });
      result.current.extendProofPath({ r: 1, c: 2 });
      result.current.extendProofPath({ r: 1, c: 1 });
      result.current.extendProofPath({ r: 0, c: 1 });
    });

    expect(result.current.proofChecklist[0].status).toBe('valid');
    expect(result.current.proofChecklist[0].length).toBe(7);

    act(() => {
      result.current.submitCurrentProof();
    });

    expect(result.current.match.phase).toBe('round-end');
    expect(result.current.currentRound?.endReason).toBe('proved');
  });

  it('sanitizes custom selectedBoardId on rematch when getPreset is omitted instead of throwing', () => {
    const customPreset: BoardPreset = {
      id: 'custom-mini-3x4',
      category: 'tactical',
      difficulty: 'easy',
      width: 4,
      height: 3,
      layout: ['....', '....', '....'],
    };

    const lobby = createInitialGameControllerState({
      mode: 'local',
      format: 'single',
    });

    const started = gameReducer(lobby, {
      type: 'START_MATCH',
      overrides: { selectedBoardId: customPreset.id },
      options: {
        skipCoinTossPhase: true,
        initialStarter: 0,
        getPreset: () => customPreset,
      },
      nowMs: 1000,
    });

    expect(started.match.phase).toBe('place');
    expect(started.match.settings.selectedBoardId).toBe('custom-mini-3x4');
    expect(started.match.currentRound?.board.height).toBe(3);

    // Rematch WITHOUT getPreset must sanitize selectedBoardId to default instead of throwing
    let rematchedWithoutCustom!: ReturnType<typeof gameReducer>;
    expect(() => {
      rematchedWithoutCustom = gameReducer(started, {
        type: 'REMATCH',
        options: { skipCoinTossPhase: true, initialStarter: 0 },
        nowMs: 2000,
      });
    }).not.toThrow();

    expect(rematchedWithoutCustom.match.phase).toBe('place');
    expect(rematchedWithoutCustom.match.settings.selectedBoardId).toBe(
      DEFAULT_GAME_SETTINGS.selectedBoardId,
    );

    // Rematch WITH getPreset preserves the custom board cleanly
    const rematchedWithCustom = gameReducer(started, {
      type: 'REMATCH',
      options: {
        skipCoinTossPhase: true,
        initialStarter: 0,
        getPreset: () => customPreset,
      },
      nowMs: 3000,
    });
    expect(rematchedWithCustom.match.phase).toBe('place');
    expect(rematchedWithCustom.match.settings.selectedBoardId).toBe(
      'custom-mini-3x4',
    );
    expect(rematchedWithCustom.match.currentRound?.board.height).toBe(3);
  });
});

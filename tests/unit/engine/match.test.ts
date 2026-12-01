import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_BOARD_IDS,
  TIMER_PRESETS,
  advanceToNextRound,
  buildReplayFrames,
  chooseOrder,
  createLobbyState,
  createMatch,
  declareImpossible,
  forfeitProof,
  getCurrentPhaseDurationSec,
  getTimerConfig,
  handleOrderChoiceTimeout,
  handlePlacementTimeout,
  handleProofTimeout,
  otherPlayer,
  startRound,
  submitPlacement,
  submitProof,
  validateProof,
} from '../../../src/engine';
import type {
  CellCoord,
  GameSettings,
  MatchState,
  PlacementMove,
  PoolColor,
  ProofSubmission,
} from '../../../src/engine';

function makeSettings(overrides: Partial<GameSettings> = {}): GameSettings {
  return {
    mode: 'local',
    difficulty: 'normal',
    format: 'bo5',
    timerPreset: 'unlimited',
    selectedBoardId: 'classic-7x7',
    ...overrides,
  };
}

function assertSerializable(state: MatchState): void {
  expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  expect(structuredClone(state)).toEqual(state);
}

describe('Engine match & round state machine', () => {
  it('provides player, timer, and lobby helpers', () => {
    expect(otherPlayer(0)).toBe(1);
    expect(otherPlayer(1)).toBe(0);

    expect(getTimerConfig('unlimited')).toEqual(TIMER_PRESETS.unlimited);
    expect(getTimerConfig('fast')).toEqual(TIMER_PRESETS.fast);
    expect(getTimerConfig('official')).toEqual(TIMER_PRESETS.official);

    const lobby = createLobbyState(makeSettings({ timerPreset: 'fast' }), { nowMs: 1000 });
    expect(lobby.phase).toBe('lobby');
    expect(lobby.roundNumber).toBe(0);
    expect(lobby.scores).toEqual([0, 0]);
    expect(lobby.targetScore).toBe(3);
    expect(lobby.maxRounds).toBe(5);
    expect(lobby.boardOrder).toEqual([...CAMPAIGN_BOARD_IDS]);
    expect(getCurrentPhaseDurationSec(lobby)).toBeNull();
    expect('playerNames' in lobby.settings).toBe(false);
    assertSerializable(lobby);
  });

  it('handles deterministic coin toss via rng, initialStarter, and skipCoinTossPhase', () => {
    const p0Coin = createMatch(makeSettings(), { rng: () => 0.1, nowMs: 100 });
    expect(p0Coin.phase).toBe('coin-toss');
    expect(p0Coin.coinTossWinner).toBe(0);
    expect(p0Coin.currentRound).toBeNull();
    assertSerializable(p0Coin);

    const p1Coin = createMatch(makeSettings(), { rng: () => 0.9, nowMs: 200 });
    expect(p1Coin.coinTossWinner).toBe(1);

    const overrideCoin = createMatch(
      makeSettings({ playerNames: ['Alice', 'Bob'] }),
      { initialStarter: 1, rng: () => 0.0, nowMs: 300 },
    );
    expect(overrideCoin.coinTossWinner).toBe(1);
    expect(overrideCoin.settings.playerNames).toEqual(['Alice', 'Bob']);

    const skipped = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'classic-7x7', timerPreset: 'fast' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 400 },
    );
    expect(skipped.phase).toBe('place');
    expect(skipped.currentRound?.firstPlayer).toBe(0);
    expect(skipped.currentRound?.activePlayer).toBe(0);
    expect(skipped.currentRound?.board.presetId).toBe('classic-7x7');
    expect(getCurrentPhaseDurationSec(skipped)).toBe(90);
    assertSerializable(skipped);
  });

  it('rejects Turn 1 Impossible declaration, allows Turn 2 Impossible, and supports invalid proof retries without ending round', () => {
    let state = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'classic-7x7', timerPreset: 'official' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 1000 },
    );

    // Turn 1: cannot declare Impossible before any piece is placed
    expect(state.currentRound?.canDeclareImpossible).toBe(false);
    const turn1Imp = declareImpossible(state, { nowMs: 1100 });
    expect(turn1Imp.ok).toBe(false);
    if (!turn1Imp.ok) {
      expect(turn1Imp.reason).toBe('cannot-declare-on-turn-1');
    }
    expect(turn1Imp.state).toBe(state);

    // Turn 1: P0 places 1 piece A at (0,0)
    const p1Res = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 2000 });
    expect(p1Res.ok).toBe(true);
    state = p1Res.state;
    expect(state.currentRound?.activePlayer).toBe(1);
    expect(state.currentRound?.turnNumber).toBe(2);
    expect(state.currentRound?.requiredPlacements).toBe(2);
    expect(state.currentRound?.canDeclareImpossible).toBe(true);

    // Turn 2: P1 declares Impossible -> P0 becomes prover!
    const impRes = declareImpossible(state, { nowMs: 3000 });
    expect(impRes.ok).toBe(true);
    state = impRes.state;
    expect(state.phase).toBe('prove');
    expect(state.currentRound?.declarer).toBe(1);
    expect(state.currentRound?.prover).toBe(0);
    expect(state.currentRound?.activePlayer).toBe(0);
    expect(getCurrentPhaseDurationSec(state)).toBe(300);
    assertSerializable(state);

    // Prover submits INVALID proof (too short) -> must NOT end round or alter phase/scores/timers!
    const badProof: ProofSubmission = {
      partners: [{ color: 'A', r: 0, c: 1 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
        ],
      },
    };
    const badRes = submitProof(state, badProof, { nowMs: 4000 });
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.errors.some((e) => e.code === 'path-too-short')).toBe(true);
    }
    expect(badRes.state).toBe(state);
    expect(badRes.state.phase).toBe('prove');
    expect(badRes.state.scores).toEqual([0, 0]);
    expect(badRes.state.phaseStartedAtMs).toBe(3000);

    // Prover retries with VALID 6-cell proof -> wins round (proved), enters round-end first!
    const goodProof: ProofSubmission = {
      partners: [{ color: 'A', r: 0, c: 5 }],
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
    const goodRes = submitProof(state, goodProof, { nowMs: 5000 });
    expect(goodRes.ok).toBe(true);
    state = goodRes.state;
    expect(state.phase).toBe('round-end');
    expect(state.scores).toEqual([1, 0]);
    expect(state.matchWinner).toBe(0);
    expect(state.currentRound?.winner).toBe(0);
    expect(state.currentRound?.endReason).toBe('proved');
    expect(state.currentRound?.submittedProof).toEqual(goodProof);
    expect(state.completedRounds).toHaveLength(1);
    assertSerializable(state);

    // Mutating input proof object does not mutate stored submittedProof
    goodProof.paths.A[0].r = 6;
    expect(state.currentRound?.submittedProof?.paths.A[0].r).toBe(0);

    // Advancing from round-end on clinched single-round match enters match-end
    const matchEnd = advanceToNextRound(state, { nowMs: 6000 });
    expect(matchEnd.phase).toBe('match-end');
    expect(matchEnd.matchWinner).toBe(0);
    assertSerializable(matchEnd);
  });

  it('awards points accurately for all 4 RoundEndReasons (proved, forfeit, unproved, late)', () => {
    const setupToProve = (): MatchState => {
      let s = createMatch(
        makeSettings({ format: 'single', selectedBoardId: 'classic-7x7' }),
        { initialStarter: 0, skipCoinTossPhase: true, nowMs: 100 },
      );
      s = submitPlacement(s, [{ color: 'A', r: 0, c: 0 }], { nowMs: 200 }).state;
      return declareImpossible(s, { nowMs: 300 }).state;
    };

    // 1. forfeit -> declarer (P1) wins
    const forfeited = forfeitProof(setupToProve(), { nowMs: 400 });
    expect(forfeited.phase).toBe('round-end');
    expect(forfeited.scores).toEqual([0, 1]);
    expect(forfeited.currentRound?.winner).toBe(1);
    expect(forfeited.currentRound?.endReason).toBe('forfeit');
    expect(forfeited.currentRound?.submittedProof).toBeNull();

    // 2. unproved (proof timeout) -> declarer (P1) wins
    const unproved = handleProofTimeout(setupToProve(), { nowMs: 500 });
    expect(unproved.phase).toBe('round-end');
    expect(unproved.scores).toEqual([0, 1]);
    expect(unproved.currentRound?.winner).toBe(1);
    expect(unproved.currentRound?.endReason).toBe('unproved');

    // 3. late (placement timeout on Turn 1 by P0) -> opponent (P1) wins + timeout TurnRecord added
    const placeState = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'classic-7x7' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 100 },
    );
    const late = handlePlacementTimeout(placeState, { nowMs: 600 });
    expect(late.phase).toBe('round-end');
    expect(late.scores).toEqual([0, 1]);
    expect(late.currentRound?.winner).toBe(1);
    expect(late.currentRound?.endReason).toBe('late');
    expect(late.currentRound?.history).toHaveLength(1);
    expect(late.currentRound?.history[0].action).toBe('timeout');
    expect(late.currentRound?.history[0].player).toBe(0);
    expect('placements' in late.currentRound!.history[0]).toBe(false);
    assertSerializable(late);
  });

  it('transitions into forced Impossible state after 27 pieces are placed', () => {
    let state = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'campaign-r4' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 100 },
    );

    // Turn 1: 1 piece (A)
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 200 }).state;

    // Turns 2..14: 26 more pieces (13 turns × 2 = 26 -> total 27 pieces, 1 'N' remaining)
    const moves26: PlacementMove[] = [
      { color: 'A', r: 0, c: 1 },
      { color: 'B', r: 0, c: 2 },
      { color: 'B', r: 0, c: 3 },
      { color: 'C', r: 0, c: 4 },
      { color: 'C', r: 0, c: 5 },
      { color: 'D', r: 0, c: 6 },
      { color: 'D', r: 0, c: 7 },
      { color: 'E', r: 0, c: 8 },
      { color: 'E', r: 1, c: 0 },
      { color: 'F', r: 1, c: 1 },
      { color: 'F', r: 1, c: 2 },
      { color: 'G', r: 1, c: 3 },
      { color: 'G', r: 1, c: 4 },
      { color: 'H', r: 1, c: 5 },
      { color: 'H', r: 1, c: 6 },
      { color: 'I', r: 1, c: 7 },
      { color: 'I', r: 1, c: 8 },
      { color: 'J', r: 2, c: 0 },
      { color: 'J', r: 2, c: 1 },
      { color: 'K', r: 2, c: 2 },
      { color: 'K', r: 2, c: 3 },
      { color: 'L', r: 2, c: 4 },
      { color: 'L', r: 2, c: 5 },
      { color: 'M', r: 2, c: 6 },
      { color: 'M', r: 2, c: 7 },
      { color: 'N', r: 2, c: 8 },
    ];
    for (let i = 0; i < moves26.length; i += 2) {
      const res = submitPlacement(state, [moves26[i], moves26[i + 1]], {
        nowMs: 300 + i * 10,
      });
      expect(res.ok).toBe(true);
      state = res.state;
    }

    expect(state.currentRound?.board.placedPieces).toHaveLength(27);
    expect(state.currentRound?.canPlaceMove).toBe(false);
    expect(state.currentRound?.canDeclareImpossible).toBe(true);

    // Trying to place must fail with 'cannot-place'
    const blocked = submitPlacement(
      state,
      [
        { color: 'N', r: 3, c: 0 },
        { color: 'M', r: 3, c: 1 },
      ],
      { nowMs: 1000 },
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('cannot-place');
    }

    // Declaring Impossible succeeds
    const forcedImp = declareImpossible(state, { nowMs: 1100 });
    expect(forcedImp.ok).toBe(true);
    expect(forcedImp.state.phase).toBe('prove');
  });

  it('runs a full 5-round Best-of-5 campaign with loser order-choice, order-choice timeout auto-second, and 3-2 finish', () => {
    let state = createMatch(makeSettings({ format: 'bo5', timerPreset: 'fast' }), {
      initialStarter: 0,
      nowMs: 1000,
    });
    expect(state.phase).toBe('coin-toss');
    expect(state.boardOrder).toEqual([...CAMPAIGN_BOARD_IDS]);

    // Round 1 (campaign-r1): P0 starts, P0 places A, P1 declares Impossible, P0 forfeits -> P1 wins (0-1)
    state = startRound(state, { nowMs: 1100 });
    expect(state.currentRound?.board.presetId).toBe('campaign-r1');
    expect(state.currentRound?.firstPlayer).toBe(0);
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 1200 }).state;
    state = declareImpossible(state, { nowMs: 1300 }).state;
    state = forfeitProof(state, { nowMs: 1400 });
    expect(state.scores).toEqual([0, 1]);
    expect(state.matchWinner).toBeNull();

    // Advance -> order-choice for R2, loser P0 chooses 'first'
    state = advanceToNextRound(state, { nowMs: 1500 });
    expect(state.phase).toBe('order-choice');
    expect(state.roundNumber).toBe(2);
    expect(state.orderChooser).toBe(0);
    expect(getCurrentPhaseDurationSec(state)).toBe(45);
    assertSerializable(state);

    // Round 2 (campaign-r2): P0 chooses 'first' -> P0 goes first; P1 times out on Turn 2 -> P0 wins (1-1)
    state = chooseOrder(state, 'first', { nowMs: 1600 });
    expect(state.phase).toBe('place');
    expect(state.currentRound?.board.presetId).toBe('campaign-r2');
    expect(state.currentRound?.firstPlayer).toBe(0);
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 1700 }).state;
    state = handlePlacementTimeout(state, { nowMs: 1800 });
    expect(state.scores).toEqual([1, 1]);

    // Advance -> order-choice for R3, loser P1 chooses 'second' -> P0 goes first!
    state = advanceToNextRound(state, { nowMs: 1900 });
    expect(state.orderChooser).toBe(1);
    state = chooseOrder(state, 'second', { nowMs: 2000 });
    expect(state.currentRound?.board.presetId).toBe('campaign-r3');
    expect(state.currentRound?.firstPlayer).toBe(0);
    // P0 times out -> P1 wins (1-2)
    state = handlePlacementTimeout(state, { nowMs: 2100 });
    expect(state.scores).toEqual([1, 2]);

    // Advance -> order-choice for R4, loser P0 TIMES OUT -> MUST auto-assign 'second' to P0 (so P1 goes first!)
    state = advanceToNextRound(state, { nowMs: 2200 });
    expect(state.phase).toBe('order-choice');
    expect(state.orderChooser).toBe(0);
    state = handleOrderChoiceTimeout(state, { nowMs: 2300 });
    expect(state.phase).toBe('place');
    expect(state.currentRound?.board.presetId).toBe('campaign-r4');
    expect(state.currentRound?.firstPlayer).toBe(1); // auto-second for P0 => P1 starts!
    // P1 times out -> P0 wins (2-2)
    state = handlePlacementTimeout(state, { nowMs: 2400 });
    expect(state.scores).toEqual([2, 2]);

    // Advance -> order-choice for R5, loser P1 chooses 'first' -> P1 starts on campaign-r5
    state = advanceToNextRound(state, { nowMs: 2500 });
    expect(state.orderChooser).toBe(1);
    state = chooseOrder(state, 'first', { nowMs: 2600 });
    expect(state.currentRound?.board.presetId).toBe('campaign-r5');
    expect(state.currentRound?.firstPlayer).toBe(1);
    // P1 places A, P0 declares Impossible, P1 forfeits -> P0 wins 3-2!
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 2700 }).state;
    state = declareImpossible(state, { nowMs: 2800 }).state;
    state = forfeitProof(state, { nowMs: 2900 });

    expect(state.phase).toBe('round-end');
    expect(state.scores).toEqual([3, 2]);
    expect(state.matchWinner).toBe(0);
    expect(state.completedRounds).toHaveLength(5);
    expect(state.completedRounds.map((r) => r.presetId)).toEqual([...CAMPAIGN_BOARD_IDS]);

    // Advance -> match-end
    state = advanceToNextRound(state, { nowMs: 3000 });
    expect(state.phase).toBe('match-end');
    expect(state.matchWinner).toBe(0);
    assertSerializable(state);
  });

  it('ends Best-of-5 early on a 3-0 sweep (always entering round-end before match-end)', () => {
    let state = createMatch(makeSettings({ format: 'bo5' }), {
      initialStarter: 0,
      skipCoinTossPhase: true,
      nowMs: 100,
    });

    for (let round = 1; round <= 3; round += 1) {
      expect(state.phase).toBe('place');
      expect(state.roundNumber).toBe(round);
      expect(state.currentRound?.board.presetId).toBe(CAMPAIGN_BOARD_IDS[round - 1]);

      // Active player places if P0, or times out if P1 so P0 always wins
      if (state.currentRound?.activePlayer === 0) {
        state = submitPlacement(state, [{ color: 'A', r: 0, c: 1 }], { nowMs: round * 1000 }).state;
      }
      state = handlePlacementTimeout(state, { nowMs: round * 1000 + 500 });
      expect(state.phase).toBe('round-end');
      expect(state.scores).toEqual([round, 0]);

      if (round < 3) {
        expect(state.matchWinner).toBeNull();
        state = advanceToNextRound(state, { nowMs: round * 1000 + 600 });
        expect(state.phase).toBe('order-choice');
        state = chooseOrder(state, 'first', { nowMs: round * 1000 + 700 });
      } else {
        expect(state.matchWinner).toBe(0);
        state = advanceToNextRound(state, { nowMs: round * 1000 + 600 });
        expect(state.phase).toBe('match-end');
      }
    }
    expect(state.completedRounds).toHaveLength(3);
    assertSerializable(state);
  });

  it('builds accurate immutable ReplayFrames and guards stale-phase transitions', () => {
    let state = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'campaign-r1' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 100 },
    );

    // Stale-phase guards during 'place'
    expect(startRound(state)).toBe(state);
    expect(chooseOrder(state, 'first')).toBe(state);
    expect(handleOrderChoiceTimeout(state)).toBe(state);
    expect(forfeitProof(state)).toBe(state);
    expect(handleProofTimeout(state)).toBe(state);
    expect(advanceToNextRound(state)).toBe(state);
    expect(submitProof(state, { partners: [], paths: {} })).toEqual({
      ok: false,
      state,
      errors: [],
    });

    // Play 2 turns + Impossible
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 200 }).state;
    state = submitPlacement(
      state,
      [
        { color: 'B', r: 0, c: 1 },
        { color: 'C', r: 0, c: 2 },
      ],
      { nowMs: 300 },
    ).state;
    state = declareImpossible(state, { nowMs: 400 }).state;

    // Stale-phase guards during 'prove'
    expect(submitPlacement(state, [{ color: 'D', r: 0, c: 3 }]).ok).toBe(false);
    expect(declareImpossible(state).ok).toBe(false);
    expect(handlePlacementTimeout(state)).toBe(state);

    const frames = buildReplayFrames(state.currentRound!);
    expect(frames).toHaveLength(4); // initial + 2 placements + 1 impossible

    expect(frames[0].stepIndex).toBe(0);
    expect(frames[0].action).toBe('initial');
    expect(frames[0].player).toBeNull();
    expect('placements' in frames[0]).toBe(false);
    expect(frames[0].boardSnapshot[0][0]).toBe('.');
    expect(frames[0].boardSnapshot[1][1]).toBe('X');

    expect(frames[1].stepIndex).toBe(1);
    expect(frames[1].action).toBe('place');
    expect(frames[1].player).toBe(0);
    expect(frames[1].placements).toEqual([{ color: 'A', r: 0, c: 0 }]);
    expect(frames[1].boardSnapshot[0][0]).toBe('A');

    expect(frames[2].stepIndex).toBe(2);
    expect(frames[2].action).toBe('place');
    expect(frames[2].player).toBe(1);
    expect(frames[2].placements).toHaveLength(2);
    expect(frames[2].boardSnapshot[0][2]).toBe('C');

    expect(frames[3].stepIndex).toBe(3);
    expect(frames[3].action).toBe('impossible');
    expect(frames[3].player).toBe(0);
    expect('placements' in frames[3]).toBe(false);

    // Mutating returned frames does not affect RoundState
    frames[1].boardSnapshot[0][0] = 'N';
    expect(state.currentRound!.history[0].boardSnapshot[0][0]).toBe('A');

    expect(JSON.parse(JSON.stringify(frames))).toEqual(frames);
  });

  it('clones valid proofs cleanly in submitProof even when proof.paths has extra undefined, null, or empty keys', () => {
    let state = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'campaign-r4' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 1000 },
    );
    state = submitPlacement(state, [{ color: 'A', r: -0, c: -0 }], { nowMs: 2000 }).state;
    expect(Object.is(state.currentRound?.history[0].placements?.[0].r, 0)).toBe(true);
    expect(Object.is(state.currentRound?.history[0].placements?.[0].c, 0)).toBe(true);

    state = declareImpossible(state, { nowMs: 3000 }).state;

    const sparseProof: ProofSubmission = {
      partners: [{ color: 'A', r: -0, c: 5 }],
      paths: {
        A: [
          { r: -0, c: -0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
        B: undefined as unknown as ProofSubmission['paths'][string],
        C: null as unknown as ProofSubmission['paths'][string],
        D: [],
      },
    };

    const res = submitProof(state, sparseProof, { nowMs: 4000 });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('round-end');
    expect(res.state.currentRound?.endReason).toBe('proved');
    expect(res.state.currentRound?.submittedProof).toEqual({
      partners: [{ color: 'A', r: 0, c: 5 }],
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
    });
    expect(Object.keys(res.state.currentRound!.submittedProof!.paths)).toEqual(['A']);
    expect(Object.is(res.state.currentRound!.submittedProof!.partners[0].r, 0)).toBe(true);
    expect(Object.is(res.state.currentRound!.submittedProof!.paths.A[0].r, 0)).toBe(true);
    assertSerializable(res.state);
  });

  it('ignores stale startRound calls without opts.firstPlayer during order-choice', () => {
    let state = createMatch(
      makeSettings({ format: 'bo5', timerPreset: 'fast', selectedBoardId: 'campaign-r1' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 1000 },
    );

    // P0 places Turn 1, P1 times out -> P0 wins Round 1 -> P1 is orderChooser for Round 2
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 1500 }).state;
    state = handlePlacementTimeout(state, { nowMs: 2000 });
    state = advanceToNextRound(state, { nowMs: 3000 });

    expect(state.phase).toBe('order-choice');
    expect(state.roundNumber).toBe(2);
    expect(state.orderChooser).toBe(1);
    expect(state.coinTossWinner).toBe(0);

    // Stale startRound without explicit firstPlayer must be a strict no-op
    expect(startRound(state)).toBe(state);
    expect(startRound(state, { nowMs: 4000 })).toBe(state);
    expect(state.phase).toBe('order-choice');
    expect(state.orderChooser).toBe(1);

    // Normal chooseOrder still works and delegates to startRound with explicit firstPlayer
    const nextRound = chooseOrder(state, 'first', { nowMs: 5000 });
    expect(nextRound.phase).toBe('place');
    expect(nextRound.roundNumber).toBe(2);
    expect(nextRound.currentRound?.firstPlayer).toBe(1);
    expect(nextRound.orderChooser).toBeNull();
  });

  it('ignores huge prototype chains in submitProof without prototype-chain walking', () => {
    let state = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'campaign-r4' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 1000 },
    );
    state = submitPlacement(state, [{ color: 'A', r: 0, c: 0 }], { nowMs: 2000 }).state;
    state = declareImpossible(state, { nowMs: 3000 }).state;

    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const bigProto: Record<string, unknown> = {};
    for (let i = 0; i < 50_000; i += 1) {
      bigProto[`p${i}`] = 1;
    }
    const paths = Object.create(bigProto) as Record<string, CellCoord[]>;
    paths.A = validPathA;

    const start = performance.now();
    const res = submitProof(
      state,
      { partners: [{ color: 'A', r: 0, c: 5 }], paths },
      { nowMs: 4000 },
    );
    const elapsed = performance.now() - start;

    expect(res.ok).toBe(true);
    expect(elapsed).toBeLessThan(100);
    expect(res.state.phase).toBe('round-end');
    expect(res.state.currentRound?.endReason).toBe('proved');
    expect(Object.getPrototypeOf(res.state.currentRound!.submittedProof!.paths)).toBe(
      Object.prototype,
    );
    expect(Object.keys(res.state.currentRound!.submittedProof!.paths)).toEqual(['A']);
    assertSerializable(res.state);
  });

  it('prevents TOCTOU double-reads on flipping getters across submitProof', () => {
    const makeProveState = (): MatchState => {
      let s = createMatch(
        makeSettings({ format: 'single', selectedBoardId: 'campaign-r4' }),
        { initialStarter: 0, skipCoinTossPhase: true, nowMs: 1000 },
      );
      s = submitPlacement(s, [{ color: 'A', r: 0, c: 0 }], { nowMs: 2000 }).state;
      return declareImpossible(s, { nowMs: 3000 }).state;
    };

    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];

    // 1. Flipping proof.paths
    {
      const proveState = makeProveState();
      let reads = 0;
      const evilProof = {
        partners: [{ color: 'A' as PoolColor, r: 0, c: 5 }],
        get paths() {
          reads += 1;
          return reads === 1
            ? { A: validPathA }
            : ({ A: [null as unknown as CellCoord] } as Record<string, CellCoord[]>);
        },
      } as ProofSubmission;
      const res = submitProof(proveState, evilProof, { nowMs: 4000 });
      expect(res.ok).toBe(true);
      expect(reads).toBe(1);
      expect(validateProof(proveState.currentRound!.board, res.state.currentRound!.submittedProof!)).toEqual({ ok: true });
      assertSerializable(res.state);
    }

    // 2. Flipping proof.partners
    {
      const proveState = makeProveState();
      let reads = 0;
      const evilProof = {
        get partners() {
          reads += 1;
          return reads === 1
            ? [{ color: 'A' as PoolColor, r: 0, c: 5 }]
            : ([null] as unknown as ProofSubmission['partners']);
        },
        paths: { A: validPathA },
      } as ProofSubmission;
      const res = submitProof(proveState, evilProof, { nowMs: 4000 });
      expect(res.ok).toBe(true);
      expect(reads).toBe(1);
      expect(validateProof(proveState.currentRound!.board, res.state.currentRound!.submittedProof!)).toEqual({ ok: true });
      assertSerializable(res.state);
    }

    // 3. Flipping partner.r to Symbol('evil') on read 2
    {
      const proveState = makeProveState();
      let reads = 0;
      const evilPartner = {
        color: 'A' as PoolColor,
        get r() {
          reads += 1;
          return reads === 1 ? 0 : (Symbol('evil') as unknown as number);
        },
        c: 5,
      };
      const res = submitProof(
        proveState,
        { partners: [evilPartner], paths: { A: validPathA } },
        { nowMs: 4000 },
      );
      expect(res.ok).toBe(true);
      expect(reads).toBe(1);
      expect(res.state.currentRound?.submittedProof?.partners[0].r).toBe(0);
      assertSerializable(res.state);
    }

    // 4. Flipping proof.paths['A'] to bogus 1-cell path on read 2
    {
      const proveState = makeProveState();
      let reads = 0;
      const evilPaths = {
        get A() {
          reads += 1;
          return reads === 1 ? validPathA : [{ r: 8, c: 8 }];
        },
      } as Record<string, CellCoord[]>;
      const res = submitProof(
        proveState,
        { partners: [{ color: 'A', r: 0, c: 5 }], paths: evilPaths },
        { nowMs: 4000 },
      );
      expect(res.ok).toBe(true);
      expect(reads).toBe(1);
      expect(res.state.currentRound?.submittedProof?.paths.A).toEqual(validPathA);
      expect(validateProof(proveState.currentRound!.board, res.state.currentRound!.submittedProof!)).toEqual({ ok: true });
      assertSerializable(res.state);
    }

    // 5. Flipping path[i].r to 999 or Symbol('evil') after read 1
    {
      const proveState = makeProveState();
      let readsOob = 0;
      let readsSym = 0;
      const flipPath: CellCoord[] = [
        { r: 0, c: 0 },
        {
          get r() {
            readsOob += 1;
            return readsOob === 1 ? 0 : 999;
          },
          c: 1,
        },
        {
          get r() {
            readsSym += 1;
            return readsSym === 1 ? 0 : (Symbol('evil') as unknown as number);
          },
          c: 2,
        },
        { r: 0, c: 3 },
        { r: 0, c: 4 },
        { r: 0, c: 5 },
      ];
      const res = submitProof(
        proveState,
        { partners: [{ color: 'A', r: 0, c: 5 }], paths: { A: flipPath } },
        { nowMs: 4000 },
      );
      expect(res.ok).toBe(true);
      expect(readsOob).toBe(1);
      expect(readsSym).toBe(1);
      expect(res.state.currentRound?.submittedProof?.paths.A).toEqual(validPathA);
      assertSerializable(res.state);
    }
  });

  it('prevents flipping-getter crashes and sanitizes Symbol and -0 in submitPlacement', () => {
    const state = createMatch(
      makeSettings({ format: 'single', selectedBoardId: 'campaign-r4' }),
      { initialStarter: 0, skipCoinTossPhase: true, nowMs: 1000 },
    );

    // Flipping move.r after read 1 must never throw or diverge between validation and application
    let moveReads = 0;
    const flippingMove: PlacementMove = {
      color: 'A',
      get r() {
        moveReads += 1;
        return moveReads === 1 ? 0 : 999;
      },
      c: 0,
    };
    const okRes = submitPlacement(state, [flippingMove], { nowMs: 2000 });
    expect(okRes.ok).toBe(true);
    expect(moveReads).toBe(1);
    expect(okRes.state.currentRound?.board.cells[0][0]).toBe('A');
    expect(okRes.state.currentRound?.history[0].placements).toEqual([
      { color: 'A', r: 0, c: 0 },
    ]);
    assertSerializable(okRes.state);

    // Symbol coordinate in submitPlacement error omits non-cloneable cell and survives structuredClone
    const symRes = submitPlacement(
      state,
      [{ color: 'A', r: Symbol('r') as unknown as number, c: 0 }],
      { nowMs: 2000 },
    );
    expect(symRes.ok).toBe(false);
    if (!symRes.ok) {
      expect(symRes.error.code).toBe('out-of-bounds');
      expect('cells' in symRes.error ? symRes.error.cells : undefined).toBeUndefined();
      expect(structuredClone(symRes.error)).toEqual(symRes.error);
    }

    // -0 coordinate in submitPlacement error payload is normalized to +0
    const negZeroRes = submitPlacement(
      state,
      [{ color: 'A', r: -0, c: 99 }],
      { nowMs: 2000 },
    );
    expect(negZeroRes.ok).toBe(false);
    if (!negZeroRes.ok && 'cells' in negZeroRes.error) {
      expect(Object.is(negZeroRes.error.cells?.[0].r, 0)).toBe(true);
      expect(structuredClone(negZeroRes.error)).toEqual(negZeroRes.error);
    }
  });
});

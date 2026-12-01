import { describe, expect, it } from 'vitest';
import {
  POOL_COLORS,
  applyPlacement,
  canPlace,
  createBoardStateFromPreset,
  createMatch,
  declareImpossible,
  forfeitProof,
  getBoardPreset,
  getEmptyPlayableCells,
  startRound,
  submitPlacement,
  submitProof,
  validatePlacement,
  validateProof,
} from '../../../src/engine';
import type { AiDifficulty, BoardCellChar, BoardState, MatchState, PlacementMove } from '../../../src/engine';
import {
  chooseAiOrder,
  computeAiProof,
  computeAiProofSync,
  computeAiTurn,
  computeAiTurnSync,
  computeBoardMetrics,
  computeCellMetricsMap,
  createSeededRng,
  generateCandidateMoves,
  solveBoard,
  weightedPickIndex,
} from '../../../src/ai';

function createActiveMatch(
  boardId: string,
  difficulty: AiDifficulty = 'normal',
  firstPlayer: 0 | 1 = 1,
): MatchState {
  const created = createMatch({
    mode: 'ai',
    difficulty,
    format: 'single',
    timerPreset: 'unlimited',
    selectedBoardId: boardId,
  });
  return startRound(created, { firstPlayer, nowMs: 1000 });
}

function createOrderChoiceMatch(boardId: string, difficulty: AiDifficulty): MatchState {
  const base = createActiveMatch(boardId, difficulty, 0);
  return {
    ...base,
    phase: 'order-choice',
    orderChooser: 1,
    currentRound: null,
  };
}

function createCustomBoard(id: string, layout: string[]): BoardState {
  const height = layout.length;
  const width = layout[0].length;
  const cells: BoardCellChar[][] = layout.map((row) => Array.from(row) as BoardCellChar[]);
  let playableCellCount = 0;
  let emptyCellCount = 0;

  const poolRemaining = Object.fromEntries(
    POOL_COLORS.map((color) => [color, 2]),
  ) as BoardState['poolRemaining'];
  const fixedPieces: BoardState['fixedPieces'] = [];
  const placedPieces: BoardState['placedPieces'] = [];

  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      const ch = cells[r][c];
      if (ch === '#') {
        continue;
      }
      playableCellCount += 1;
      if (ch === '.') {
        emptyCellCount += 1;
      } else if (ch === 'X' || ch === 'Y' || ch === 'Z') {
        fixedPieces.push({ color: ch, r, c, fixed: true });
      } else {
        placedPieces.push({ color: ch, r, c, fixed: false });
        poolRemaining[ch] = Math.max(0, poolRemaining[ch] - 1);
      }
    }
  }

  return {
    presetId: id,
    width,
    height,
    cells,
    fixedPieces,
    placedPieces,
    poolRemaining,
    playableCellCount,
    emptyCellCount,
  };
}

describe('heuristics — RNG, board/cell metrics & candidate generation', () => {
  it('produces repeatable sequences from createSeededRng and diverges across seeds', () => {
    const rngA1 = createSeededRng(42);
    const rngA2 = createSeededRng(42);
    const rngB = createSeededRng(99);

    const seqA1 = Array.from({ length: 10 }, () => rngA1());
    const seqA2 = Array.from({ length: 10 }, () => rngA2());
    const seqB = Array.from({ length: 10 }, () => rngB());

    expect(seqA1).toEqual(seqA2);
    expect(seqA1).not.toEqual(seqB);
    for (const v of seqA1) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }

    // weightedPickIndex must never select a trailing zero-weight entry even if rng() >= 1
    expect(weightedPickIndex([3, 5, 0, 0], () => 1)).toBe(1);
    expect(weightedPickIndex([0, 2, 0], () => 1.5)).toBe(1);
    expect(weightedPickIndex([0, 0, 0], () => 0.5)).toBe(0);
  });

  it('computes exact slack invariants when adding new colors vs completing pairs', () => {
    const baseBoard = createBoardStateFromPreset(getBoardPreset('classic-7x7'));
    const m0 = computeBoardMetrics(baseBoard);
    expect(m0.slack).toBe(49);
    expect(m0.isOverCapacity).toBe(false);

    // Adding 1 new color A consumes 6 slack (49 -> 43)
    const afterT1 = applyPlacement(baseBoard, [{ color: 'A', r: 1, c: 1 }], 1);
    const m1 = computeBoardMetrics(afterT1);
    expect(m1.slack).toBe(43);
    expect(m1.unpairedColorCount).toBe(1);

    // Completing A + introducing B consumes 0 + 6 = 6 slack (43 -> 37)
    const afterT2 = applyPlacement(
      afterT1,
      [
        { color: 'A', r: 5, c: 5 },
        { color: 'B', r: 1, c: 5 },
      ],
      2,
    );
    const m2 = computeBoardMetrics(afterT2);
    expect(m2.slack).toBe(37);
    expect(m2.pairedColorCount).toBe(1);
    expect(m2.unpairedColorCount).toBe(1);
    // Effective slack accounts for Manhattan distance of paired A ((1,1) to (5,5) -> dist 8 -> >= 7 interior)
    expect(m2.effectiveSlack).toBeLessThan(m2.slack);
  });

  it('scores narrow 1-cell doorways higher in corridorScore than open arena centers', () => {
    const roomsBoard = createBoardStateFromPreset(getBoardPreset('four-rooms'));
    const roomsCells = computeCellMetricsMap(roomsBoard);
    const doorway = roomsCells.find((cell) => cell.coord.r === 2 && cell.coord.c === 4);
    expect(doorway).toBeDefined();

    const openBoard = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const openCells = computeCellMetricsMap(openBoard);
    const openCenter = openCells.find((cell) => cell.coord.r === 4 && cell.coord.c === 4);
    expect(openCenter).toBeDefined();

    expect(doorway!.corridorScore).toBeGreaterThan(openCenter!.corridorScore);
  });

  it('generates bounded engine-valid candidates on Turn 1 and Turn 2+ including 11x11 boards', () => {
    const rng = createSeededRng(7);
    for (const presetId of ['classic-7x7', 'campaign-r2'] as const) {
      const board = createBoardStateFromPreset(getBoardPreset(presetId));
      const t1Cands = generateCandidateMoves(board, 1, { maxCandidates: 10, rng });
      expect(t1Cands.length).toBeGreaterThan(0);
      expect(t1Cands.length).toBeLessThanOrEqual(10);
      for (const cand of t1Cands) {
        expect(validatePlacement(board, cand.placements, 1)).toEqual({ ok: true });
      }

      const afterT1 = applyPlacement(board, t1Cands[0].placements, 1);
      const t2Cands = generateCandidateMoves(afterT1, 2, { maxCandidates: 15, rng });
      expect(t2Cands.length).toBeGreaterThan(0);
      expect(t2Cands.length).toBeLessThanOrEqual(15);
      for (const cand of t2Cands) {
        expect(validatePlacement(afterT1, cand.placements, 2)).toEqual({ ok: true });
      }
    }
  });
});

describe('computeAiTurn — invariants & 3-tier behavioral differentiation', () => {
  it('never calls Impossible on Turn 1 and always returns a valid 1-piece move across all tiers', async () => {
    const tiers: AiDifficulty[] = ['easy', 'normal', 'hard'];
    const boards = ['classic-7x7', 'campaign-r1', 'campaign-r2', 'hourglass'];

    for (const boardId of boards) {
      for (const difficulty of tiers) {
        const state = createActiveMatch(boardId, difficulty, 1);
        const decision = await computeAiTurn(state, difficulty, { seed: 123 });

        expect(decision.type, `Turn 1 on ${boardId} (${difficulty}) must place`).toBe('place');
        if (decision.type === 'place') {
          expect(decision.placements).toHaveLength(1);
          expect(validatePlacement(state.currentRound!.board, decision.placements, 1)).toEqual({
            ok: true,
          });
          const next = submitPlacement(state, decision.placements, { nowMs: 1100 });
          expect(next.ok).toBe(true);
        }
      }
    }
  });

  it('returns forced Impossible on 27-piece pool exhaustion across all 3 tiers', async () => {
    // Place 27 pieces on campaign-r5 (100 playable cells) so only 1 pool color ('N') remains
    let state = createActiveMatch('campaign-r5', 'hard', 0);
    const empties = getEmptyPlayableCells(state.currentRound!.board);
    let cellIdx = 0;

    // Turn 1: place 1 piece ('A')
    const r1 = submitPlacement(
      state,
      [{ color: 'A', r: empties[cellIdx].r, c: empties[cellIdx].c }],
      { nowMs: 1001 },
    );
    expect(r1.ok).toBe(true);
    state = r1.ok ? r1.state : state;
    cellIdx += 1;

    // Turns 2..14: place 13 * 2 = 26 more pieces (total 27 pieces; leaving only 1 piece of 'N')
    // Build 26 single-piece moves from remaining supply (1 of 'A', 2 each of 'B'..'M', 1 of 'N')
    const sequence: typeof POOL_COLORS[number][] = [
      'A', 'B',
      'B', 'C',
      'C', 'D',
      'D', 'E',
      'E', 'F',
      'F', 'G',
      'G', 'H',
      'H', 'I',
      'I', 'J',
      'J', 'K',
      'K', 'L',
      'L', 'M',
      'M', 'N',
    ];
    for (let i = 0; i < sequence.length; i += 2) {
      const moves: PlacementMove[] = [
        { color: sequence[i], r: empties[cellIdx].r, c: empties[cellIdx].c },
        { color: sequence[i + 1], r: empties[cellIdx + 1].r, c: empties[cellIdx + 1].c },
      ];
      cellIdx += 2;
      const res = submitPlacement(state, moves, { nowMs: 1010 + i });
      expect(res.ok).toBe(true);
      state = res.ok ? res.state : state;
    }

    expect(canPlace(state.currentRound!.board, 2)).toBe(false);

    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const decision = await computeAiTurn(state, difficulty, { seed: 5 });
      expect(decision).toEqual({ type: 'impossible' });
    }
  });

  it('returns forced Impossible when fewer than 2 empty cells remain on Turn 2+', async () => {
    const tightBoard = createCustomBoard('one-empty-left', [
      'A.#',
      '###',
    ]);
    const base = createActiveMatch('classic-7x7', 'easy', 0);
    const state: MatchState = {
      ...base,
      currentRound: {
        ...base.currentRound!,
        board: tightBoard,
        turnNumber: 2,
        requiredPlacements: 2,
        canPlaceMove: false,
        canDeclareImpossible: true,
      },
    };

    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const decision = await computeAiTurn(state, difficulty, { seed: 9 });
      expect(decision).toEqual({ type: 'impossible' });
    }
  });

  it('differentiates Easy vs Normal/Hard on subtle non-over-capacity impossible boards', async () => {
    // Outer-perimeter A-B-A-B planar crossing on classic-7x7:
    // Only 2 active colors (12 <= 49, NOT over capacity, NOT boxed in), yet provably impossible!
    let state = createActiveMatch('classic-7x7', 'normal', 0);
    const t1 = submitPlacement(state, [{ color: 'A', r: 0, c: 1 }], { nowMs: 1010 });
    expect(t1.ok).toBe(true);
    state = t1.ok ? t1.state : state;

    const t2 = submitPlacement(
      state,
      [
        { color: 'B', r: 0, c: 5 },
        { color: 'A', r: 6, c: 5 },
      ],
      { nowMs: 1020 },
    );
    expect(t2.ok).toBe(true);
    state = t2.ok ? t2.state : state;

    const t3 = submitPlacement(
      state,
      [
        { color: 'B', r: 6, c: 1 },
        { color: 'C', r: 3, c: 3 },
      ],
      { nowMs: 1030 },
    );
    expect(t3.ok).toBe(true);
    state = t3.ok ? t3.state : state;

    // Normal and Hard always detect and call Impossible
    expect(await computeAiTurn(state, 'normal', { seed: 1 })).toEqual({ type: 'impossible' });
    expect(await computeAiTurn(state, 'hard', { seed: 1 })).toEqual({ type: 'impossible' });

    // Easy with rng() < missSubtleTrapChance (0.35) misses the trap and keeps placing legally
    const easyMiss = await computeAiTurn(state, 'easy', { rng: () => 0.1 });
    expect(easyMiss.type).toBe('place');
    if (easyMiss.type === 'place') {
      expect(validatePlacement(state.currentRound!.board, easyMiss.placements, 2)).toEqual({
        ok: true,
      });
    }

    // Easy with rng() >= missSubtleTrapChance catches the trap
    const easyCatch = await computeAiTurn(state, 'easy', { rng: () => 0.9 });
    expect(easyCatch).toEqual({ type: 'impossible' });
  });

  it('is deterministic for the same seed and Hard avoids self-trapping into impossible states', () => {
    // Set up classic-7x7 with 7 active colors already (42/49 cells used, slack = 7):
    // Adding 2 new colors would push to 9 colors (54 > 49, immediately impossible),
    // whereas completing pairs or adding at most 1 color keeps the board solvable!
    let state = createActiveMatch('classic-7x7', 'hard', 0);
    const moves: PlacementMove[][] = [
      [{ color: 'A', r: 0, c: 0 }],
      [
        { color: 'B', r: 0, c: 6 },
        { color: 'C', r: 6, c: 0 },
      ],
      [
        { color: 'D', r: 6, c: 6 },
        { color: 'E', r: 3, c: 0 },
      ],
      [
        { color: 'F', r: 3, c: 6 },
        { color: 'G', r: 0, c: 3 },
      ],
    ];
    for (let i = 0; i < moves.length; i += 1) {
      const res = submitPlacement(state, moves[i], { nowMs: 1010 + i * 10 });
      expect(res.ok).toBe(true);
      state = res.ok ? res.state : state;
    }

    const d1 = computeAiTurnSync(state, 'hard', { seed: 77 });
    const d2 = computeAiTurnSync(state, 'hard', { seed: 77 });
    expect(d1).toEqual(d2);

    expect(d1.type).toBe('place');
    if (d1.type === 'place') {
      const nextBoard = applyPlacement(state.currentRound!.board, d1.placements, 2);
      const nextMetrics = computeBoardMetrics(nextBoard);
      expect(nextMetrics.isOverCapacity).toBe(false);
      const solveNext = solveBoard(nextBoard, { maxTimeMs: 1500, maxNodes: 80_000 });
      expect(solveNext.status).not.toBe('impossible');
    }
  });
});

describe('computeAiProof & chooseAiOrder & end-to-end AI round simulation', () => {
  it('submits an engine-verified proof on a solvable prove state', async () => {
    let state = createActiveMatch('classic-7x7', 'normal', 0);
    const t1 = submitPlacement(state, [{ color: 'A', r: 1, c: 1 }], { nowMs: 1010 });
    expect(t1.ok).toBe(true);
    state = t1.ok ? t1.state : state;

    const t2 = submitPlacement(
      state,
      [
        { color: 'A', r: 5, c: 5 },
        { color: 'B', r: 1, c: 5 },
      ],
      { nowMs: 1020 },
    );
    expect(t2.ok).toBe(true);
    state = t2.ok ? t2.state : state;

    const declared = declareImpossible(state, { nowMs: 1030 });
    expect(declared.ok).toBe(true);
    state = declared.ok ? declared.state : state;
    expect(state.phase).toBe('prove');

    const proofDecision = await computeAiProof(state, 'normal');
    expect(proofDecision.type).toBe('submit');
    if (proofDecision.type === 'submit') {
      expect(validateProof(state.currentRound!.board, proofDecision.proof)).toEqual({ ok: true });
      const submitted = submitProof(state, proofDecision.proof, { nowMs: 1040 });
      expect(submitted.ok).toBe(true);
      if (submitted.ok) {
        expect(submitted.state.phase).toBe('round-end');
        expect(submitted.state.currentRound?.endReason).toBe('proved');
      }
    }
  });

  it('cleanly forfeits provably impossible prove states and tight-budget timeouts', async () => {
    // 1. Provably impossible (planar A-B-A-B crossing)
    let impState = createActiveMatch('classic-7x7', 'hard', 0);
    let r = submitPlacement(impState, [{ color: 'A', r: 0, c: 1 }], { nowMs: 1010 });
    impState = r.ok ? r.state : impState;
    r = submitPlacement(
      impState,
      [
        { color: 'B', r: 0, c: 5 },
        { color: 'A', r: 6, c: 5 },
      ],
      { nowMs: 1020 },
    );
    impState = r.ok ? r.state : impState;
    r = submitPlacement(
      impState,
      [
        { color: 'B', r: 6, c: 1 },
        { color: 'C', r: 3, c: 3 },
      ],
      { nowMs: 1030 },
    );
    impState = r.ok ? r.state : impState;
    const dec = declareImpossible(impState, { nowMs: 1040 });
    expect(dec.ok).toBe(true);
    impState = dec.ok ? dec.state : impState;

    const forfeitDecision = await computeAiProof(impState, 'hard');
    expect(forfeitDecision).toEqual({ type: 'forfeit' });

    // 2. Tight zero-time / tiny-node budget timeout -> clean forfeit
    let solvState = createActiveMatch('campaign-r5', 'easy', 0);
    const t1 = submitPlacement(solvState, [{ color: 'A', r: 0, c: 0 }], { nowMs: 1010 });
    solvState = t1.ok ? t1.state : solvState;
    const dec2 = declareImpossible(solvState, { nowMs: 1020 });
    solvState = dec2.ok ? dec2.state : solvState;

    const timeoutDecision = await computeAiProof(solvState, 'easy', {
      proofBudgetMs: 0,
      maxNodes: 1,
    });
    expect(timeoutDecision).toEqual({ type: 'forfeit' });
  });

  it('differentiates chooseAiOrder across easy, normal, and hard', () => {
    const hardState = createOrderChoiceMatch('classic-7x7', 'hard');
    for (let seed = 1; seed <= 20; seed += 1) {
      expect(chooseAiOrder(hardState, 'hard', { seed })).toBe('second');
    }

    const normalState = createOrderChoiceMatch('campaign-r1', 'normal');
    let normalSecondCount = 0;
    for (let seed = 1; seed <= 20; seed += 1) {
      if (chooseAiOrder(normalState, 'normal', { seed }) === 'second') {
        normalSecondCount += 1;
      }
    }
    expect(normalSecondCount).toBeGreaterThan(10);

    const easyState = createOrderChoiceMatch('campaign-r4', 'easy');
    const easyChoices = new Set(
      Array.from({ length: 20 }, (_, i) => chooseAiOrder(easyState, 'easy', { seed: i + 1 })),
    );
    expect(easyChoices.has('first')).toBe(true);
    expect(easyChoices.has('second')).toBe(true);
  });

  it('plays a complete AI-vs-AI round through placement, Impossible declaration, and proof resolution cleanly', async () => {
    let state = createActiveMatch('classic-7x7', 'normal', 0);
    let safetyTurns = 0;

    while (state.phase === 'place' && safetyTurns < 25) {
      safetyTurns += 1;
      const difficulty: AiDifficulty = state.currentRound!.activePlayer === 0 ? 'easy' : 'hard';
      const decision = await computeAiTurn(state, difficulty, {
        seed: 500 + safetyTurns,
      });

      if (decision.type === 'place') {
        const res = submitPlacement(state, decision.placements, {
          nowMs: 2000 + safetyTurns * 10,
        });
        expect(res.ok).toBe(true);
        if (res.ok) {
          state = res.state;
        }
      } else {
        const res = declareImpossible(state, { nowMs: 2000 + safetyTurns * 10 });
        expect(res.ok).toBe(true);
        if (res.ok) {
          state = res.state;
        }
      }
    }

    expect(state.phase).toBe('prove');
    const proofDecision = await computeAiProof(state, 'normal');
    if (proofDecision.type === 'submit') {
      const res = submitProof(state, proofDecision.proof, { nowMs: 3000 });
      expect(res.ok).toBe(true);
      if (res.ok) {
        state = res.state;
      }
    } else {
      state = forfeitProof(state, { nowMs: 3000 });
    }

    expect(state.phase).toBe('round-end');
    expect(state.currentRound?.winner).not.toBeNull();
  });

  it('guards computeAiTurnSync and computeAiProofSync against out-of-phase states', () => {
    const placeState = createActiveMatch('classic-7x7', 'normal', 0);
    expect(computeAiProofSync(placeState, 'normal')).toEqual({ type: 'forfeit' });

    const proveState: MatchState = {
      ...placeState,
      phase: 'prove',
    };
    expect(computeAiTurnSync(proveState, 'normal')).toEqual({ type: 'impossible' });

    const roundEndState: MatchState = {
      ...placeState,
      phase: 'round-end',
    };
    expect(computeAiTurnSync(roundEndState, 'hard')).toEqual({ type: 'impossible' });
    expect(computeAiProofSync(roundEndState, 'hard')).toEqual({ type: 'forfeit' });
  });
});

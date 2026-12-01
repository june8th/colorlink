import { describe, expect, it } from 'vitest';
import {
  ALL_BOARDS,
  MIN_PATH_LENGTH,
  POOL_COLORS,
  applyPlacement,
  cloneBoardState,
  createBoardStateFromPreset,
  createMatch,
  getBoardPreset,
  startRound,
  submitPlacement,
  validateProof,
} from '../../../src/engine';
import type { BoardCellChar, BoardPreset, BoardState } from '../../../src/engine';
import { computeAiTurnSync, solveBoard } from '../../../src/ai';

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

describe('solveBoard — 15 curated boards (initial & Turn 1-3 openings)', () => {
  it('solves all 15 curated boards in their initial state with engine-verified proofs', () => {
    expect(ALL_BOARDS).toHaveLength(15);

    for (const preset of ALL_BOARDS) {
      const board = createBoardStateFromPreset(preset);
      const result = solveBoard(board, { maxTimeMs: 2500, maxNodes: 150_000 });

      expect(result.status, `Initial board ${preset.id} should be solved`).toBe('solved');
      if (result.status === 'solved') {
        const validation = validateProof(board, result.proof);
        expect(validation, `Proof for initial ${preset.id} must pass validateProof`).toEqual({
          ok: true,
        });
      }
    }
  });

  it('returns an immediate empty proof on zero-active-color boards', () => {
    const blankBoard = createBoardStateFromPreset(getBoardPreset('campaign-r4'));
    const result = solveBoard(blankBoard);

    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(result.nodesVisited).toBe(0);
      expect(result.proof).toEqual({ partners: [], paths: {} });
      expect(validateProof(blankBoard, result.proof)).toEqual({ ok: true });
    }
  });

  it('solves frame initial Z detour with path length >= 7 (same-parity detour)', () => {
    const board = createBoardStateFromPreset(getBoardPreset('frame'));
    const result = solveBoard(board, { maxTimeMs: 2000, maxNodes: 100_000 });

    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(result.proof.paths.Z.length).toBeGreaterThanOrEqual(7);
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });

  it('solves all 15 curated boards after realistic Turn 1-3 openings', () => {
    for (let idx = 0; idx < ALL_BOARDS.length; idx += 1) {
      const preset = ALL_BOARDS[idx];
      let state = startRound(
        createMatch({
          mode: 'ai',
          difficulty: 'normal',
          format: 'single',
          timerPreset: 'unlimited',
          selectedBoardId: preset.id,
        }),
        { firstPlayer: 0, nowMs: 1000 },
      );

      // Play realistic Turn 1 (1 piece), Turn 2 (2 pieces), Turn 3 (2 pieces)
      for (let turn = 1; turn <= 3; turn += 1) {
        const decision = computeAiTurnSync(state, 'normal', { seed: 100 + idx * 10 + turn });
        expect(
          decision.type,
          `Turn ${turn} on ${preset.id} should place pieces`,
        ).toBe('place');
        if (decision.type === 'place') {
          const next = submitPlacement(state, decision.placements, { nowMs: 1000 + turn * 10 });
          expect(next.ok).toBe(true);
          if (next.ok) {
            state = next.state;
          }
        }
      }

      const board = state.currentRound!.board;
      expect(board.placedPieces).toHaveLength(5);

      const result = solveBoard(board, { maxTimeMs: 3000, maxNodes: 200_000 });
      expect(result.status, `Turn 1-3 opening on ${preset.id} should be solved`).toBe('solved');
      if (result.status === 'solved') {
        const validation = validateProof(board, result.proof);
        expect(validation, `Proof after Turn 3 on ${preset.id} must be valid`).toEqual({
          ok: true,
        });
      }
    }
  });

  it('solves campaign-r2 middle-ring close pair requiring a long ring detour', () => {
    let board = createBoardStateFromPreset(getBoardPreset('campaign-r2'));
    // Middle ring top edge cells (2,3) and (2,7) are 4 steps apart (< 6 cells),
    // forcing a detour all the way around the 24-cell middle ring.
    board = applyPlacement(board, [{ color: 'A', r: 2, c: 3 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 2, c: 7 },
        { color: 'B', r: 0, c: 0 },
      ],
      2,
    );

    const result = solveBoard(board, { maxTimeMs: 2500, maxNodes: 150_000 });
    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(result.proof.paths.A.length).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });
});

describe('solveBoard — valid geometry & soundness checks (zero false positives)', () => {
  it('solves orthogonally adjacent endpoints via a >= 6-cell detour (never a 2-cell jump)', () => {
    let board = createBoardStateFromPreset(getBoardPreset('classic-7x7'));
    board = applyPlacement(board, [{ color: 'A', r: 2, c: 2 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 2, c: 3 },
        { color: 'B', r: 5, c: 5 },
      ],
      2,
    );

    const result = solveBoard(board, { maxTimeMs: 2000, maxNodes: 100_000 });
    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(result.proof.paths.A.length).toBeGreaterThanOrEqual(6);
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });

  it('solves inset diagonal crossing on classic-7x7 (must not false-positive planar crossing)', () => {
    let board = createBoardStateFromPreset(getBoardPreset('classic-7x7'));
    board = applyPlacement(board, [{ color: 'A', r: 1, c: 1 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 5, c: 5 },
        { color: 'B', r: 1, c: 5 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'B', r: 5, c: 1 },
        { color: 'C', r: 3, c: 3 },
      ],
      2,
    );

    const result = solveBoard(board, { maxTimeMs: 2000, maxNodes: 150_000 });
    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });

  it('handles multi-component bridging soundly when one piece touches two 5-cell pockets', () => {
    // Left pocket has 5 empty cells (cols 0..1), right pocket has 5 empty cells (cols 3..4).
    // Unpaired A at (0,2) touches both pockets; unpaired B at (2,1) only touches left pocket.
    // B must claim left pocket and A bridges into right pocket -> solvable!
    const board = createCustomBoard('bridging-test', [
      '..A..',
      '..#..',
      '.B#..',
      '.##.#',
      '#####',
    ]);

    const result = solveBoard(board, { maxTimeMs: 2000, maxNodes: 50_000 });
    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });

  it('solves curated four-rooms board after 6 legal turns without cross-component planar false-positive', () => {
    let board = createBoardStateFromPreset(getBoardPreset('four-rooms'));
    board = applyPlacement(board, [{ color: 'E', r: 4, c: 2 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'F', r: 4, c: 6 },
        { color: 'A', r: 0, c: 0 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 0, c: 3 },
        { color: 'B', r: 0, c: 5 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'B', r: 0, c: 8 },
        { color: 'C', r: 5, c: 2 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'C', r: 5, c: 5 },
        { color: 'D', r: 8, c: 0 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'D', r: 8, c: 3 },
        { color: 'G', r: 3, c: 8 },
      ],
      2,
    );

    const result = solveBoard(board, { maxTimeMs: 2500, maxNodes: 150_000 });
    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });

  it('solves multi-component two-room board whose independent outer-face intervals interleave numerically', () => {
    const board = createCustomBoard('two-rooms-interleaving-indices', [
      '.A.A.#..B..',
      '.....#.....',
      '.....#....B',
      '.....#.....',
      '.C.C.#D.D..',
    ]);

    const result = solveBoard(board, { maxTimeMs: 2500, maxNodes: 100_000 });
    expect(result.status).toBe('solved');
    if (result.status === 'solved') {
      expect(validateProof(board, result.proof)).toEqual({ ok: true });
    }
  });

  it('solves single 4-connected bridge-split and zigzag boards without stale outer-face contamination', () => {
    const bridgeSplitBoard = createCustomBoard('single-connected-bridge-split', [
      'A..A#X#..B.',
      '....#.#....',
      '..........B',
      'C...#.#....',
      '...C#.#D..D',
      '....#X#....',
    ]);

    const bridgeResult = solveBoard(bridgeSplitBoard, { maxTimeMs: 2500, maxNodes: 100_000 });
    expect(bridgeResult.status).toBe('solved');
    if (bridgeResult.status === 'solved') {
      expect(validateProof(bridgeSplitBoard, bridgeResult.proof)).toEqual({ ok: true });
    }

    const zigzagBoard = createCustomBoard('single-connected-zigzag', [
      '.C.C.....',
      '.......F.',
      '#######..',
      '.G.....D.',
      '.G.......',
      '..E...D..',
      'B.#######',
      'B.A..A..H',
      '.....H...',
    ]);

    const zigzagResult = solveBoard(zigzagBoard, { maxTimeMs: 2500, maxNodes: 150_000 });
    expect(zigzagResult.status).toBe('solved');
    if (zigzagResult.status === 'solved') {
      expect(validateProof(zigzagBoard, zigzagResult.proof)).toEqual({ ok: true });
    }
  });
});

describe('solveBoard — provably impossible boards', () => {
  it('detects area overflow (6k > C) immediately', () => {
    // classic-7x7 has 49 playable cells => max 8 colors. Placing 9 distinct colors (54 > 49) is impossible.
    let board = createBoardStateFromPreset(getBoardPreset('classic-7x7'));
    board = applyPlacement(board, [{ color: 'A', r: 0, c: 0 }], 1);
    const pairs: Array<[typeof POOL_COLORS[number], number, number, typeof POOL_COLORS[number], number, number]> = [
      ['B', 0, 2, 'C', 0, 4],
      ['D', 2, 0, 'E', 2, 2],
      ['F', 2, 4, 'G', 4, 0],
      ['H', 4, 2, 'I', 4, 4],
    ];
    for (const [c1, r1, col1, c2, r2, col2] of pairs) {
      board = applyPlacement(
        board,
        [
          { color: c1, r: r1, c: col1 },
          { color: c2, r: r2, c: col2 },
        ],
        2,
      );
    }

    const result = solveBoard(board);
    expect(result.status).toBe('impossible');
    if (result.status === 'impossible') {
      expect(result.nodesVisited).toBe(0);
    }
  });

  it('detects isolated pocket with fewer than 6 playable cells', () => {
    const board = createCustomBoard('small-pocket', [
      'A..#...',
      '..##...',
      '####...',
      '.......',
    ]);

    const result = solveBoard(board);
    expect(result.status).toBe('impossible');
    if (result.status === 'impossible') {
      expect(result.nodesVisited).toBe(0);
    }
  });

  it('detects adjacent pair with no valid >= 6-cell detour', () => {
    // A at (0,0) and A at (0,1) have only 3 empty cells available -> impossible to form 6-cell path
    const board = createCustomBoard('no-detour', [
      'AA.',
      '..#',
      '###',
    ]);

    const result = solveBoard(board);
    expect(result.status).toBe('impossible');
  });

  it('detects boxed-in piece with zero empty orthogonal neighbors', () => {
    const board = createCustomBoard('boxed-in', [
      'A#.....',
      '##.....',
      '.......',
      '.......',
    ]);

    const result = solveBoard(board);
    expect(result.status).toBe('impossible');
    if (result.status === 'impossible') {
      expect(result.nodesVisited).toBe(0);
    }
  });

  it('detects outer-face planar A-B-A-B crossing in 0 nodes on classic-7x7 and donut', () => {
    for (const presetId of ['classic-7x7', 'donut'] as const) {
      let board = createBoardStateFromPreset(getBoardPreset(presetId));
      const last = board.width - 1;
      // Clockwise around outer perimeter: A(0,1) -> B(0,last-1) -> A(last,last-1) -> B(last,1)
      board = applyPlacement(board, [{ color: 'A', r: 0, c: 1 }], 1);
      board = applyPlacement(
        board,
        [
          { color: 'B', r: 0, c: last - 1 },
          { color: 'A', r: last, c: last - 1 },
        ],
        2,
      );
      board = applyPlacement(
        board,
        [
          { color: 'B', r: last, c: 1 },
          { color: 'C', r: 2, c: 2 },
        ],
        2,
      );

      const result = solveBoard(board);
      expect(result.status, `Outer A-B-A-B crossing on ${presetId} must be impossible`).toBe(
        'impossible',
      );
      if (result.status === 'impossible') {
        expect(result.nodesVisited).toBe(0);
        expect(result.reason).toBe('planar-crossing');
      }
    }
  });

  it('detects same-parity tight squeeze where opposite-parity would have fit', () => {
    // 2x3 empty block (6 cells total): A at (0,0) parity 0, A at (0,2) parity 0 -> same parity needs 7 cells (5 interior),
    // only 4 empty cells exist -> impossible!
    const board = createCustomBoard('same-parity-squeeze', [
      'A.A',
      '...',
    ]);

    const result = solveBoard(board);
    expect(result.status).toBe('impossible');
    if (result.status === 'impossible') {
      expect(result.nodesVisited).toBe(0);
    }
  });

  it('detects row cut-capacity overflow across hourglass 3-cell waist', () => {
    let board = createBoardStateFromPreset(getBoardPreset('hourglass'));
    // Fixed X already crosses row 4 (waist has 3 empty cells: (4,3),(4,4),(4,5)).
    // Add 3 more paired colors crossing row 4 => 4 crossings > 3 waist cells!
    board = applyPlacement(board, [{ color: 'A', r: 0, c: 0 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 8, c: 0 },
        { color: 'B', r: 0, c: 8 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'B', r: 8, c: 8 },
        { color: 'C', r: 1, c: 2 },
      ],
      2,
    );
    board = applyPlacement(
      board,
      [
        { color: 'C', r: 7, c: 2 },
        { color: 'D', r: 0, c: 3 },
      ],
      2,
    );

    const result = solveBoard(board);
    expect(result.status).toBe('impossible');
    if (result.status === 'impossible') {
      expect(result.nodesVisited).toBe(0);
      expect(result.reason).toBe('row-cut-capacity');
    }
  });
});

describe('solveBoard — budget caps & board immutability', () => {
  it('enforces maxNodes: 0 and maxTimeMs: 0 cleanly without hanging on non-trivial boards', () => {
    const board = createBoardStateFromPreset(getBoardPreset('campaign-r5'));

    const resZeroNodes = solveBoard(board, { maxNodes: 0, maxTimeMs: 2000 });
    expect(resZeroNodes.status).toBe('timeout');
    expect(resZeroNodes.nodesVisited).toBe(0);
    expect(resZeroNodes.elapsedMs).toBeGreaterThanOrEqual(0);

    const resZeroTime = solveBoard(board, { maxNodes: 100_000, maxTimeMs: 0 });
    expect(resZeroTime.status).toBe('timeout');
    expect(resZeroTime.nodesVisited).toBe(0);
    expect(resZeroTime.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('respects small maxNodes cap cleanly', () => {
    const board = createBoardStateFromPreset(getBoardPreset('campaign-r5'));
    const result = solveBoard(board, { maxNodes: 5, maxTimeMs: 2000 });

    expect(result.status).toBe('timeout');
    expect(result.nodesVisited).toBeLessThanOrEqual(5);
  });

  it('never mutates the input BoardState', () => {
    const preset: BoardPreset = getBoardPreset('campaign-r1');
    const board = createBoardStateFromPreset(preset);
    const snapshot = cloneBoardState(board);

    const result = solveBoard(board, { maxTimeMs: 2000, maxNodes: 100_000 });
    expect(result.status).toBe('solved');
    expect(board).toEqual(snapshot);
  });
});

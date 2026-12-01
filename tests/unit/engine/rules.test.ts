import { describe, expect, it } from 'vitest';
import {
  PLACEMENT_ERROR_MESSAGE_KEYS,
  POOL_COLORS,
  PROOF_ERROR_MESSAGE_KEYS,
  applyPlacement,
  canPlace,
  cloneBoardCells,
  createBoardStateFromPreset,
  draftToProofSubmission,
  fromCellIndex,
  getActiveColors,
  getActivePoolColors,
  getAvailablePoolColors,
  getBoardPreset,
  getCell,
  getEmptyPlayableCells,
  getFixedColorsOnBoard,
  getMaxTheoreticalColors,
  getOrthogonalNeighbors,
  getPairedColors,
  getPairedPoolColors,
  getPiecePositionsByColor,
  getProofChecklist,
  getRemainingSupply,
  getRequiredPlacementCount,
  getTotalRemainingPieces,
  getUnpairedColors,
  isInBounds,
  isOrthogonallyAdjacent,
  isOverCapacity,
  sameCell,
  toCellIndex,
  validateAndNormalizeProof,
  validateAndSnapshotPlacement,
  validatePlacement,
  validateProof,
} from '../../../src/engine';
import type {
  BoardPreset,
  BoardState,
  CellCoord,
  PlacementMove,
  PoolColor,
  ProofSubmission,
} from '../../../src/engine';

function makeClassic7x7(): BoardState {
  return createBoardStateFromPreset(getBoardPreset('classic-7x7'));
}

function makeCustomBoard(layout: string[]): BoardState {
  const preset: BoardPreset = {
    id: 'test-custom',
    category: 'tactical',
    difficulty: 'easy',
    width: layout[0].length,
    height: layout.length,
    layout,
  };
  return createBoardStateFromPreset(preset);
}

describe('Engine rules — coordinate, grid, and pool helpers', () => {
  it('handles bounds, indexing, adjacency, neighbors, and cell lookup', () => {
    const board = makeClassic7x7();
    expect(isInBounds(board, { r: 0, c: 0 })).toBe(true);
    expect(isInBounds(board, { r: 6, c: 6 })).toBe(true);
    expect(isInBounds(board, { r: -1, c: 0 })).toBe(false);
    expect(isInBounds(board, { r: 7, c: 0 })).toBe(false);
    expect(isInBounds(board, { r: 1.5, c: 2 })).toBe(false);

    expect(toCellIndex(7, { r: 3, c: 4 })).toBe(25);
    expect(fromCellIndex(7, 25)).toEqual({ r: 3, c: 4 });
    expect(sameCell({ r: 2, c: 3 }, { r: 2, c: 3 })).toBe(true);
    expect(sameCell({ r: 2, c: 3 }, { r: 3, c: 2 })).toBe(false);

    expect(isOrthogonallyAdjacent({ r: 2, c: 2 }, { r: 2, c: 3 })).toBe(true);
    expect(isOrthogonallyAdjacent({ r: 2, c: 2 }, { r: 3, c: 2 })).toBe(true);
    expect(isOrthogonallyAdjacent({ r: 2, c: 2 }, { r: 3, c: 3 })).toBe(false);
    expect(isOrthogonallyAdjacent({ r: 2, c: 2 }, { r: 2, c: 2 })).toBe(false);

    expect(getOrthogonalNeighbors(board, { r: 0, c: 0 })).toEqual([
      { r: 1, c: 0 },
      { r: 0, c: 1 },
    ]);
    expect(getOrthogonalNeighbors(board, { r: 3, c: 3 })).toEqual([
      { r: 2, c: 3 },
      { r: 4, c: 3 },
      { r: 3, c: 2 },
      { r: 3, c: 4 },
    ]);

    expect(getCell(board, { r: 0, c: 0 })).toBe('.');
    expect(getCell(board, { r: -1, c: 0 })).toBeNull();

    const clonedCells = cloneBoardCells(board.cells);
    clonedCells[0][0] = 'A';
    expect(board.cells[0][0]).toBe('.');
  });

  it('tracks shared 28-piece supply, active/unpaired/paired colors, and capacity bounds', () => {
    let board = createBoardStateFromPreset(getBoardPreset('campaign-r1'));
    expect(getTotalRemainingPieces(board)).toBe(28);
    expect(getAvailablePoolColors(board)).toEqual([...POOL_COLORS]);
    expect(getFixedColorsOnBoard(board)).toEqual(['X', 'Y']);
    expect(getActivePoolColors(board)).toEqual([]);
    expect(getActiveColors(board)).toEqual(['X', 'Y']);
    expect(getUnpairedColors(board)).toEqual([]);
    expect(getPairedPoolColors(board)).toEqual([]);
    expect(getPairedColors(board)).toEqual(['X', 'Y']);
    expect(getEmptyPlayableCells(board)).toHaveLength(77);
    expect(getRequiredPlacementCount(1)).toBe(1);
    expect(getRequiredPlacementCount(2)).toBe(2);
    expect(getRequiredPlacementCount(5)).toBe(2);
    expect(getMaxTheoreticalColors(board)).toBe(13);
    expect(isOverCapacity(board)).toBe(false);

    board = applyPlacement(board, [{ color: 'A', r: 0, c: 0 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 2, c: 2 },
      ],
      2,
    );

    const supply = getRemainingSupply(board);
    expect(supply.A).toBe(0);
    expect(supply.B).toBe(1);
    expect(supply.C).toBe(2);
    expect(getTotalRemainingPieces(board)).toBe(25);
    expect(getAvailablePoolColors(board)).not.toContain('A');
    expect(getAvailablePoolColors(board)).toContain('B');
    expect(getActivePoolColors(board)).toEqual(['A', 'B']);
    expect(getActiveColors(board)).toEqual(['A', 'B', 'X', 'Y']);
    expect(getUnpairedColors(board)).toEqual(['B']);
    expect(getPairedPoolColors(board)).toEqual(['A']);
    expect(getPairedColors(board)).toEqual(['A', 'X', 'Y']);

    const positions = getPiecePositionsByColor(board);
    expect(positions.A).toEqual([
      { r: 0, c: 0 },
      { r: 0, c: 5 },
    ]);
    expect(positions.B).toEqual([{ r: 2, c: 2 }]);
    expect(positions.X).toEqual([
      { r: 1, c: 1 },
      { r: 6, c: 2 },
    ]);
  });
});

describe('Engine rules — placement validation & application', () => {
  it('detects all 8 PlacementValidationErrorCodes with exact i18n messageKeys', () => {
    const wallBoard = createBoardStateFromPreset(getBoardPreset('campaign-r3'));

    // 1. wrong-count
    const rWrongCount = validatePlacement(wallBoard, [{ color: 'A', r: 0, c: 1 }], 2);
    expect(rWrongCount).toEqual({
      ok: false,
      code: 'wrong-count',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['wrong-count'],
    });

    // 2. invalid-color (fixed piece or unknown)
    const rInvalidColor = validatePlacement(
      wallBoard,
      [{ color: 'X' as unknown as PoolColor, r: 0, c: 1 }],
      1,
    );
    expect(rInvalidColor.ok).toBe(false);
    if (!rInvalidColor.ok) {
      expect(rInvalidColor.code).toBe('invalid-color');
      expect(rInvalidColor.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['invalid-color']);
      expect('color' in rInvalidColor).toBe(false);
    }

    // 3. same-color (takes priority over color-exhausted even when 1 piece of A remains)
    const afterOneA = applyPlacement(wallBoard, [{ color: 'A', r: 0, c: 1 }], 1);
    const rSameColor = validatePlacement(
      afterOneA,
      [
        { color: 'A', r: 0, c: 2 },
        { color: 'A', r: 0, c: 3 },
      ],
      2,
    );
    expect(rSameColor.ok).toBe(false);
    if (!rSameColor.ok) {
      expect(rSameColor.code).toBe('same-color');
      expect(rSameColor.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['same-color']);
      expect(rSameColor.color).toBe('A');
    }

    // 4. color-exhausted
    const afterTwoA = applyPlacement(
      afterOneA,
      [
        { color: 'A', r: 0, c: 2 },
        { color: 'B', r: 0, c: 3 },
      ],
      2,
    );
    const rExhausted = validatePlacement(
      afterTwoA,
      [
        { color: 'A', r: 0, c: 4 },
        { color: 'C', r: 0, c: 5 },
      ],
      2,
    );
    expect(rExhausted.ok).toBe(false);
    if (!rExhausted.ok) {
      expect(rExhausted.code).toBe('color-exhausted');
      expect(rExhausted.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['color-exhausted']);
      expect(rExhausted.color).toBe('A');
    }

    // 5. out-of-bounds
    const rOob = validatePlacement(wallBoard, [{ color: 'A', r: -1, c: 0 }], 1);
    expect(rOob.ok).toBe(false);
    if (!rOob.ok) {
      expect(rOob.code).toBe('out-of-bounds');
      expect(rOob.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['out-of-bounds']);
    }

    // 6. cell-wall
    const rWall = validatePlacement(wallBoard, [{ color: 'A', r: 1, c: 4 }], 1);
    expect(rWall.ok).toBe(false);
    if (!rWall.ok) {
      expect(rWall.code).toBe('cell-wall');
      expect(rWall.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['cell-wall']);
    }

    // 7. cell-occupied (fixed piece at (0,0) and placed piece at (0,1))
    const rOccupiedFixed = validatePlacement(wallBoard, [{ color: 'A', r: 0, c: 0 }], 1);
    expect(rOccupiedFixed.ok).toBe(false);
    if (!rOccupiedFixed.ok) {
      expect(rOccupiedFixed.code).toBe('cell-occupied');
      expect(rOccupiedFixed.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['cell-occupied']);
    }

    const rOccupiedPool = validatePlacement(afterOneA, [{ color: 'B', r: 0, c: 1 }], 1);
    expect(rOccupiedPool.ok).toBe(false);
    if (!rOccupiedPool.ok) {
      expect(rOccupiedPool.code).toBe('cell-occupied');
    }

    // 8. duplicate-cell
    const rDuplicateCell = validatePlacement(
      wallBoard,
      [
        { color: 'A', r: 0, c: 2 },
        { color: 'B', r: 0, c: 2 },
      ],
      2,
    );
    expect(rDuplicateCell.ok).toBe(false);
    if (!rDuplicateCell.ok) {
      expect(rDuplicateCell.code).toBe('duplicate-cell');
      expect(rDuplicateCell.messageKey).toBe(PLACEMENT_ERROR_MESSAGE_KEYS['duplicate-cell']);
    }
  });

  it('allows bluffing and over-capacity placements without solvability rejection', () => {
    // classic-7x7 has 49 cells => theoretical max 8 colors (8 * 6 = 48). Placing 9 colors must still be legal!
    let board = makeClassic7x7();
    board = applyPlacement(board, [{ color: 'A', r: 0, c: 0 }], 1);
    // Adjacent same-color placement (A right next to A) is legal
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 0, c: 1 },
        { color: 'B', r: 0, c: 2 },
      ],
      2,
    );
    // Add colors C..I so 9 distinct colors are active on 49 cells (9 * 6 = 54 > 49)
    const pairs: [PoolColor, PoolColor, number][] = [
      ['C', 'D', 1],
      ['E', 'F', 2],
      ['G', 'H', 3],
    ];
    for (const [c1, c2, row] of pairs) {
      board = applyPlacement(
        board,
        [
          { color: c1, r: row, c: 0 },
          { color: c2, r: row, c: 1 },
        ],
        2,
      );
    }
    const ninthMove: PlacementMove[] = [
      { color: 'I', r: 4, c: 0 },
      { color: 'J', r: 4, c: 1 },
    ];
    expect(validatePlacement(board, ninthMove, 2)).toEqual({ ok: true });
    board = applyPlacement(board, ninthMove, 2);
    expect(isOverCapacity(board)).toBe(true);
  });

  it('detects forced Impossible (canPlace === false) at 27-piece exhaustion and < 2 empty cells', () => {
    // 1. 27 pieces placed across 14 colors => only 1 piece of 1 color remains in pool
    let board = createBoardStateFromPreset(getBoardPreset('campaign-r4')); // 81 cells
    board = applyPlacement(board, [{ color: 'A', r: 0, c: 0 }], 1);
    const remaining26: PlacementMove[] = [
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
    for (let i = 0; i < remaining26.length; i += 2) {
      board = applyPlacement(board, [remaining26[i], remaining26[i + 1]], 2);
    }
    expect(board.placedPieces).toHaveLength(27);
    expect(getTotalRemainingPieces(board)).toBe(1);
    expect(getAvailablePoolColors(board)).toEqual(['N']);
    expect(board.emptyCellCount).toBe(54);
    expect(canPlace(board, 2)).toBe(false);
    expect(canPlace(board, 1)).toBe(true);

    // 2. Small 12-cell board filled down to 1 empty cell, then 0 empty cells
    let small = makeCustomBoard(['....', '....', '....']); // 12 empty cells
    small = applyPlacement(small, [{ color: 'A', r: 0, c: 0 }], 1);
    const fill10: PlacementMove[] = [
      { color: 'A', r: 0, c: 1 },
      { color: 'B', r: 0, c: 2 },
      { color: 'B', r: 0, c: 3 },
      { color: 'C', r: 1, c: 0 },
      { color: 'C', r: 1, c: 1 },
      { color: 'D', r: 1, c: 2 },
      { color: 'D', r: 1, c: 3 },
      { color: 'E', r: 2, c: 0 },
      { color: 'E', r: 2, c: 1 },
      { color: 'F', r: 2, c: 2 },
    ];
    for (let i = 0; i < fill10.length; i += 2) {
      small = applyPlacement(small, [fill10[i], fill10[i + 1]], 2);
    }
    expect(small.emptyCellCount).toBe(1);
    expect(canPlace(small, 2)).toBe(false);
    expect(canPlace(small, 1)).toBe(true);

    const full = applyPlacement(small, [{ color: 'F', r: 2, c: 3 }], 1);
    expect(full.emptyCellCount).toBe(0);
    expect(canPlace(full, 1)).toBe(false);
    expect(canPlace(full, 2)).toBe(false);
  });

  it('keeps input BoardState immutable on applyPlacement and throws on invalid moves', () => {
    const before = makeClassic7x7();
    const snapshot = JSON.stringify(before);
    const after = applyPlacement(before, [{ color: 'A', r: 0, c: 0 }], 1);

    expect(JSON.stringify(before)).toBe(snapshot);
    expect(after.cells[0][0]).toBe('A');
    expect(after.poolRemaining.A).toBe(1);
    expect(after.emptyCellCount).toBe(48);

    expect(() => applyPlacement(before, [{ color: 'A', r: 99, c: 0 }], 1)).toThrow(
      /Invalid placement/,
    );
  });
});

describe('Engine rules — deterministic O(W × H) proof validation', () => {
  it('validates unpaired partner placement, reversed endpoints, adjacent >= 6 detour, self-adjacent U-turn, and unused empty cells', () => {
    // 1. Unpaired single-placed color A with valid partner & reversed path + unused empty cells
    const b1 = applyPlacement(makeClassic7x7(), [{ color: 'A', r: 0, c: 0 }], 1);
    const proof1: ProofSubmission = {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: {
        // Reversed: starts at partner (0,5), ends at original (0,0)
        A: [
          { r: 0, c: 5 },
          { r: 0, c: 4 },
          { r: 0, c: 3 },
          { r: 0, c: 2 },
          { r: 0, c: 1 },
          { r: 0, c: 0 },
        ],
      },
    };
    const b1Before = JSON.stringify(b1);
    expect(validateProof(b1, proof1)).toEqual({ ok: true });
    expect(JSON.stringify(b1)).toBe(b1Before); // strict immutability

    // 2. Adjacent same-color pair with >= 6-cell U-turn detour (both adjacent detour & self-adjacent U-turn!)
    let b2 = makeClassic7x7();
    b2 = applyPlacement(b2, [{ color: 'A', r: 1, c: 1 }], 1);
    b2 = applyPlacement(
      b2,
      [
        { color: 'A', r: 1, c: 2 },
        { color: 'B', r: 5, c: 0 },
      ],
      2,
    );
    const proof2: ProofSubmission = {
      partners: [{ color: 'B', r: 5, c: 5 }],
      paths: {
        // Adjacent endpoints (1,1) and (1,2) connected via 6-cell U-turn loop (self-adjacent non-consecutive cells)
        A: [
          { r: 1, c: 1 },
          { r: 2, c: 1 },
          { r: 3, c: 1 },
          { r: 3, c: 2 },
          { r: 2, c: 2 },
          { r: 1, c: 2 },
        ],
        B: [
          { r: 5, c: 0 },
          { r: 5, c: 1 },
          { r: 5, c: 2 },
          { r: 5, c: 3 },
          { r: 5, c: 4 },
          { r: 5, c: 5 },
        ],
      },
    };
    expect(validateProof(b2, proof2)).toEqual({ ok: true });

    // 3. Direct 2-cell line between adjacent endpoints FAILS with path-too-short
    const proofShort: ProofSubmission = {
      partners: [{ color: 'B', r: 5, c: 5 }],
      paths: {
        A: [
          { r: 1, c: 1 },
          { r: 1, c: 2 },
        ],
        B: proof2.paths.B,
      },
    };
    const resShort = validateProof(b2, proofShort);
    expect(resShort.ok).toBe(false);
    if (!resShort.ok) {
      expect(resShort.errors).toContainEqual(
        expect.objectContaining({
          code: 'path-too-short',
          color: 'A',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['path-too-short'],
        }),
      );
    }
  });

  it('enforces all partner constraints (missing, unused, paired, fixed, duplicate, wall, occupied, duplicate cell, OOB)', () => {
    let board = createBoardStateFromPreset(getBoardPreset('campaign-r3')); // fixed X at (0,0) and (8,8), wall at (1,4)
    board = applyPlacement(board, [{ color: 'A', r: 0, c: 1 }], 1);
    board = applyPlacement(
      board,
      [
        { color: 'A', r: 0, c: 6 },
        { color: 'B', r: 3, c: 0 },
      ],
      2,
    );
    // Now: A is paired, B is unpaired, C is unused, X is fixed.

    // Missing partner for B
    const missing = validateProof(board, { partners: [], paths: {} });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors).toContainEqual(
        expect.objectContaining({
          code: 'bad-partners',
          color: 'B',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['bad-partners'],
        }),
      );
    }

    // Unused color C, already-paired color A, fixed color X, duplicate B partner
    const extraPartners = validateProof(board, {
      partners: [
        { color: 'B', r: 3, c: 5 },
        { color: 'B', r: 3, c: 6 }, // duplicate B
        { color: 'A', r: 5, c: 0 }, // already paired
        { color: 'C', r: 5, c: 1 }, // unused
        { color: 'X' as unknown as PoolColor, r: 5, c: 2 }, // fixed
      ],
      paths: {},
    });
    expect(extraPartners.ok).toBe(false);
    if (!extraPartners.ok) {
      const badColors = extraPartners.errors
        .filter((e) => e.code === 'bad-partners')
        .map((e) => e.color);
      expect(badColors).toEqual(expect.arrayContaining(['B', 'A', 'C', 'X']));
    }

    // Partner on wall (1,4) and on occupied cell (0,1)
    const wallPartner = validateProof(board, {
      partners: [{ color: 'B', r: 1, c: 4 }],
      paths: {},
    });
    expect(wallPartner.ok).toBe(false);
    if (!wallPartner.ok) {
      expect(wallPartner.errors).toContainEqual(
        expect.objectContaining({
          code: 'bad-partners',
          color: 'B',
          cells: [{ r: 1, c: 4 }],
        }),
      );
    }

    const occupiedPartner = validateProof(board, {
      partners: [{ color: 'B', r: 0, c: 1 }],
      paths: {},
    });
    expect(occupiedPartner.ok).toBe(false);
    if (!occupiedPartner.ok) {
      expect(occupiedPartner.errors).toContainEqual(
        expect.objectContaining({
          code: 'bad-partners',
          color: 'B',
          cells: [{ r: 0, c: 1 }],
        }),
      );
    }

    // Partner out of bounds (negative & non-integer)
    const oobPartner = validateProof(board, {
      partners: [{ color: 'B', r: -1, c: 0 }],
      paths: {},
    });
    expect(oobPartner.ok).toBe(false);
    if (!oobPartner.ok) {
      expect(oobPartner.errors).toContainEqual(
        expect.objectContaining({
          code: 'out-of-bounds',
          color: 'B',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['out-of-bounds'],
        }),
      );
    }

    // Two unpaired colors placed on same partner cell
    const twoUnpaired = applyPlacement(
      makeClassic7x7(),
      [{ color: 'A', r: 0, c: 0 }],
      1,
    );
    const bTwoUnpaired = applyPlacement(
      twoUnpaired,
      [
        { color: 'B', r: 2, c: 0 },
        { color: 'C', r: 4, c: 0 },
      ],
      2,
    );
    const dupCellPartner = validateProof(bTwoUnpaired, {
      partners: [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 2, c: 5 },
        { color: 'C', r: 2, c: 5 }, // collides with B's partner
      ],
      paths: {},
    });
    expect(dupCellPartner.ok).toBe(false);
    if (!dupCellPartner.ok) {
      expect(dupCellPartner.errors).toContainEqual(
        expect.objectContaining({
          code: 'bad-partners',
          color: 'C',
          cells: [{ r: 2, c: 5 }],
        }),
      );
    }
  });

  it('detects all remaining ProofValidationErrorCodes (pair-missing, wrong-ends, not-adjacent, through-wall, through-piece, paths-overlap, out-of-bounds)', () => {
    // Fixed X omitted => pair-missing
    const fixedBoard = createBoardStateFromPreset(getBoardPreset('hourglass'));
    const missingFixed = validateProof(fixedBoard, { partners: [], paths: {} });
    expect(missingFixed.ok).toBe(false);
    if (!missingFixed.ok) {
      expect(missingFixed.errors).toContainEqual(
        expect.objectContaining({
          code: 'pair-missing',
          color: 'X',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['pair-missing'],
        }),
      );
    }

    // Setup board with wall + paired A + paired B
    let b = makeCustomBoard([
      '.......',
      '...#...',
      '.......',
      '.......',
      '.......',
    ]);
    b = applyPlacement(b, [{ color: 'A', r: 0, c: 0 }], 1);
    b = applyPlacement(
      b,
      [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 2, c: 0 },
      ],
      2,
    );
    b = applyPlacement(
      b,
      [
        { color: 'B', r: 2, c: 5 },
        { color: 'C', r: 4, c: 0 },
      ],
      2,
    );
    const pathB: CellCoord[] = [
      { r: 2, c: 0 },
      { r: 2, c: 1 },
      { r: 2, c: 2 },
      { r: 2, c: 3 },
      { r: 2, c: 4 },
      { r: 2, c: 5 },
    ];
    const pathC: CellCoord[] = [
      { r: 4, c: 0 },
      { r: 4, c: 1 },
      { r: 4, c: 2 },
      { r: 4, c: 3 },
      { r: 4, c: 4 },
      { r: 4, c: 5 },
    ];

    // wrong-ends
    const resWrongEnds = validateProof(b, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 6 }, // wrong endpoint (A is at 0,5)
        ],
        B: pathB,
        C: pathC,
      },
    });
    expect(resWrongEnds.ok).toBe(false);
    if (!resWrongEnds.ok) {
      expect(resWrongEnds.errors).toContainEqual(
        expect.objectContaining({
          code: 'wrong-ends',
          color: 'A',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['wrong-ends'],
        }),
      );
    }

    // not-adjacent (diagonal + jump + repeated stationary cell)
    const resNotAdj = validateProof(b, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 1, c: 1 }, // diagonal
          { r: 1, c: 1 }, // stationary repeat
          { r: 0, c: 3 }, // jump
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
        B: pathB,
        C: pathC,
      },
    });
    expect(resNotAdj.ok).toBe(false);
    if (!resNotAdj.ok) {
      expect(resNotAdj.errors).toContainEqual(
        expect.objectContaining({
          code: 'not-adjacent',
          color: 'A',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['not-adjacent'],
        }),
      );
      expect(resNotAdj.errors).toContainEqual(
        expect.objectContaining({
          code: 'paths-overlap',
          color: 'A',
          cells: [{ r: 1, c: 1 }],
        }),
      );
    }

    // through-wall (wall at (1,3))
    const resWall = validateProof(b, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 1, c: 2 },
          { r: 1, c: 3 }, // wall!
          { r: 1, c: 4 },
          { r: 1, c: 5 },
          { r: 0, c: 5 },
        ],
        B: pathB,
        C: pathC,
      },
    });
    expect(resWall.ok).toBe(false);
    if (!resWall.ok) {
      expect(resWall.errors).toContainEqual(
        expect.objectContaining({
          code: 'through-wall',
          color: 'A',
          cells: [{ r: 1, c: 3 }],
          messageKey: PROOF_ERROR_MESSAGE_KEYS['through-wall'],
        }),
      );
    }

    // out-of-bounds in path
    const resPathOob = validateProof(b, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: -1, c: 0 },
          { r: -1, c: 1 },
          { r: -1, c: 2 },
          { r: -1, c: 3 },
          { r: 0, c: 5 },
        ],
        B: pathB,
        C: pathC,
      },
    });
    expect(resPathOob.ok).toBe(false);
    if (!resPathOob.ok) {
      expect(resPathOob.errors).toContainEqual(
        expect.objectContaining({
          code: 'out-of-bounds',
          color: 'A',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['out-of-bounds'],
        }),
      );
    }

    // self-intersection & cross-path overlap
    const resOverlap = validateProof(b, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        // A loops back onto (0,2)
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 1, c: 2 },
          { r: 1, c: 1 },
          { r: 0, c: 1 }, // self revisit!
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
        // B detours to (3,2)
        B: [
          { r: 2, c: 0 },
          { r: 2, c: 1 },
          { r: 2, c: 2 },
          { r: 3, c: 2 },
          { r: 3, c: 3 },
          { r: 2, c: 3 },
          { r: 2, c: 4 },
          { r: 2, c: 5 },
        ],
        // C crosses B at (3,2)
        C: [
          { r: 4, c: 0 },
          { r: 4, c: 1 },
          { r: 4, c: 2 },
          { r: 3, c: 2 }, // cross-path overlap with B!
          { r: 3, c: 1 },
          { r: 3, c: 0 },
          { r: 4, c: 0 }, // also through-piece / wrong-ends avoided; keep clean end:
        ],
      },
    });
    expect(resOverlap.ok).toBe(false);
    if (!resOverlap.ok) {
      expect(resOverlap.errors).toContainEqual(
        expect.objectContaining({
          code: 'paths-overlap',
          color: 'A',
          messageKey: PROOF_ERROR_MESSAGE_KEYS['paths-overlap'],
        }),
      );
      expect(resOverlap.errors).toContainEqual(
        expect.objectContaining({
          code: 'paths-overlap',
          color: 'C',
          cells: expect.arrayContaining([{ r: 3, c: 2 }]),
        }),
      );
    }
  });

  it('enforces through-piece with strict order-independence (never blaming another valid color for overlap)', () => {
    let b = makeClassic7x7();
    b = applyPlacement(b, [{ color: 'A', r: 0, c: 0 }], 1);
    b = applyPlacement(
      b,
      [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 1, c: 2 },
      ],
      2,
    );
    b = applyPlacement(
      b,
      [
        { color: 'B', r: 1, c: 6 },
        { color: 'C', r: 4, c: 0 },
      ],
      2,
    );

    // Path A steps through B's piece at (1,2) as an intermediate cell!
    // Path B is completely valid. Path C is completely valid.
    const proof: ProofSubmission = {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 1, c: 1 },
          { r: 1, c: 2 }, // B's piece!
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
        B: [
          { r: 1, c: 2 },
          { r: 2, c: 2 },
          { r: 2, c: 3 },
          { r: 2, c: 4 },
          { r: 2, c: 5 },
          { r: 2, c: 6 },
          { r: 1, c: 6 },
        ],
        C: [
          { r: 4, c: 0 },
          { r: 4, c: 1 },
          { r: 4, c: 2 },
          { r: 4, c: 3 },
          { r: 4, c: 4 },
          { r: 4, c: 5 },
        ],
      },
    };

    const result = validateProof(b, proof);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual([
        {
          code: 'through-piece',
          color: 'A',
          cells: [{ r: 1, c: 2 }],
          messageKey: PROOF_ERROR_MESSAGE_KEYS['through-piece'],
        },
      ]);
      // Crucially, B must NOT be blamed for paths-overlap!
      expect(result.errors.some((e) => e.color === 'B')).toBe(false);
    }

    // Also verify through-piece when stepping through a newly placed partner or revisiting own endpoint mid-path
    const resPartnerThrough = validateProof(b, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
        B: [
          { r: 1, c: 2 },
          { r: 2, c: 2 },
          { r: 3, c: 2 },
          { r: 4, c: 2 },
          { r: 4, c: 3 },
          { r: 4, c: 4 },
          { r: 4, c: 5 }, // C's newly placed partner!
          { r: 3, c: 5 },
          { r: 2, c: 5 },
          { r: 1, c: 5 },
          { r: 1, c: 6 },
        ],
        C: [
          { r: 4, c: 0 },
          { r: 5, c: 0 },
          { r: 5, c: 1 },
          { r: 5, c: 2 },
          { r: 5, c: 3 },
          { r: 5, c: 4 },
          { r: 5, c: 5 },
          { r: 4, c: 5 },
        ],
      },
    });
    expect(resPartnerThrough.ok).toBe(false);
    if (!resPartnerThrough.ok) {
      expect(resPartnerThrough.errors).toContainEqual(
        expect.objectContaining({
          code: 'through-piece',
          color: 'B',
          cells: [{ r: 4, c: 5 }],
        }),
      );
    }

    // Revisiting own endpoint mid-path triggers both through-piece and paths-overlap
    const singleA = applyPlacement(makeClassic7x7(), [{ color: 'A', r: 0, c: 0 }], 1);
    const resOwnEndpoint = validateProof(singleA, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 1, c: 0 },
          { r: 1, c: 1 },
          { r: 0, c: 1 },
          { r: 0, c: 0 }, // revisiting own starting endpoint mid-path!
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
      },
    });
    expect(resOwnEndpoint.ok).toBe(false);
    if (!resOwnEndpoint.ok) {
      expect(resOwnEndpoint.errors).toContainEqual(
        expect.objectContaining({
          code: 'through-piece',
          color: 'A',
          cells: [{ r: 0, c: 0 }],
        }),
      );
      expect(resOwnEndpoint.errors).toContainEqual(
        expect.objectContaining({
          code: 'paths-overlap',
          color: 'A',
          cells: expect.arrayContaining([{ r: 0, c: 0 }]),
        }),
      );
    }
  });

  it('handles empty boards, extra inactive paths, and oversized adversarial paths in O(W × H)', () => {
    const emptyBoard = makeClassic7x7();
    // Empty board with no active colors passes
    expect(validateProof(emptyBoard, { partners: [], paths: {} })).toEqual({ ok: true });
    // Empty array for inactive color is ignored gracefully
    expect(validateProof(emptyBoard, { partners: [], paths: { M: [] } })).toEqual({
      ok: true,
    });
    // Non-empty path for inactive color is rejected with wrong-ends
    const extraPath = validateProof(emptyBoard, {
      partners: [],
      paths: {
        M: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
      },
    });
    expect(extraPath.ok).toBe(false);
    if (!extraPath.ok) {
      expect(extraPath.errors).toContainEqual(
        expect.objectContaining({ code: 'wrong-ends', color: 'M' }),
      );
    }

    // Oversized adversarial path (100,000 steps on 7x7 = 49 cells) must terminate quickly and fail
    const onePiece = applyPlacement(emptyBoard, [{ color: 'A', r: 0, c: 0 }], 1);
    const hugePath: CellCoord[] = [];
    for (let i = 0; i < 100_000; i += 1) {
      hugePath.push(i % 2 === 0 ? { r: 0, c: 0 } : { r: 0, c: 1 });
    }
    hugePath.push({ r: 0, c: 5 });

    const start = performance.now();
    const resHuge = validateProof(onePiece, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: { A: hugePath },
    });
    const elapsed = performance.now() - start;

    expect(resHuge.ok).toBe(false);
    if (!resHuge.ok) {
      expect(resHuge.errors.length).toBeGreaterThan(0);
      expect(resHuge.errors.length).toBeLessThanOrEqual(5);
    }
    expect(elapsed).toBeLessThan(250);
  });

  it('converts ProofDraft via draftToProofSubmission and computes accurate getProofChecklist statuses', () => {
    let b = createBoardStateFromPreset(getBoardPreset('hourglass')); // fixed X at (1,4) & (7,4)
    b = applyPlacement(b, [{ color: 'A', r: 0, c: 0 }], 1);
    b = applyPlacement(
      b,
      [
        { color: 'A', r: 0, c: 2 },
        { color: 'B', r: 8, c: 0 },
      ],
      2,
    );
    b = applyPlacement(
      b,
      [
        { color: 'C', r: 0, c: 8 },
        { color: 'D', r: 8, c: 8 },
      ],
      2,
    );

    // Draft:
    // - A (paired): short 3-cell path -> 'too-short'
    // - B (unpaired): partner placed at (8,5), no path -> 'not-connected'
    // - C (unpaired): no partner -> 'unpaired'
    // - D (unpaired): partner placed at (8,7), invalid diagonal path -> 'invalid'
    // - X (fixed): valid 7-cell path -> 'valid'
    const submission = draftToProofSubmission({
      partners: {
        D: { r: 8, c: 7 },
        B: { r: 8, c: 5 },
      },
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
        ],
        D: [
          { r: 8, c: 8 },
          { r: 7, c: 7 },
          { r: 6, c: 7 },
          { r: 7, c: 6 },
          { r: 8, c: 6 },
          { r: 8, c: 7 },
        ],
        X: [
          { r: 1, c: 4 },
          { r: 2, c: 4 },
          { r: 3, c: 4 },
          { r: 4, c: 4 },
          { r: 5, c: 4 },
          { r: 6, c: 4 },
          { r: 7, c: 4 },
        ],
      },
    });

    // Canonical partner order: B before D
    expect(submission.partners.map((p) => p.color)).toEqual(['B', 'D']);

    const checklist = getProofChecklist(b, submission);
    const byColor = Object.fromEntries(checklist.map((item) => [item.color, item]));

    expect(byColor.A.status).toBe('too-short');
    expect(byColor.A.length).toBe(3);
    expect(byColor.B.status).toBe('not-connected');
    expect(byColor.B.needsPartner).toBe(true);
    expect(byColor.B.hasPartner).toBe(true);
    expect(byColor.C.status).toBe('unpaired');
    expect(byColor.C.needsPartner).toBe(true);
    expect(byColor.C.hasPartner).toBe(false);
    expect(byColor.D.status).toBe('invalid');
    expect(byColor.X.status).toBe('valid');
    expect(byColor.X.isFixed).toBe(true);
    expect(byColor.X.length).toBe(7);
  });

  it('rejects null/undefined path coordinates without throwing across start, interior, end, short, and truncated tail positions', () => {
    let b = makeClassic7x7();
    b = applyPlacement(b, [{ color: 'A', r: 0, c: 0 }], 1);
    b = applyPlacement(
      b,
      [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 6, c: 0 },
      ],
      2,
    );
    const validPathB: CellCoord[] = [
      { r: 6, c: 0 },
      { r: 6, c: 1 },
      { r: 6, c: 2 },
      { r: 6, c: 3 },
      { r: 6, c: 4 },
      { r: 6, c: 5 },
    ];
    const basePartners = [{ color: 'B' as PoolColor, r: 6, c: 5 }];

    const malformedPaths: CellCoord[][] = [
      // null at index 0
      [
        null as unknown as CellCoord,
        { r: 0, c: 1 },
        { r: 0, c: 2 },
        { r: 0, c: 3 },
        { r: 0, c: 4 },
        { r: 0, c: 5 },
      ],
      // null at interior index
      [
        { r: 0, c: 0 },
        { r: 0, c: 1 },
        null as unknown as CellCoord,
        { r: 0, c: 3 },
        { r: 0, c: 4 },
        { r: 0, c: 5 },
      ],
      // undefined at end index
      [
        { r: 0, c: 0 },
        { r: 0, c: 1 },
        { r: 0, c: 2 },
        { r: 0, c: 3 },
        { r: 0, c: 4 },
        undefined as unknown as CellCoord,
      ],
      // null inside short (< 6) path
      [{ r: 0, c: 0 }, null as unknown as CellCoord, { r: 0, c: 5 }],
      // undefined at tailCell beyond totalCells + 1 truncation boundary
      [
        ...Array.from({ length: 60 }, (_, i) =>
          i % 2 === 0 ? { r: 0, c: 0 } : { r: 0, c: 1 },
        ),
        undefined as unknown as CellCoord,
      ],
    ];

    for (const badPathA of malformedPaths) {
      const res = validateProof(b, {
        partners: basePartners,
        paths: { A: badPathA, B: validPathB },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.errors).toContainEqual(
          expect.objectContaining({ code: 'out-of-bounds', color: 'A' }),
        );
      }
    }
  });

  it('rejects malformed runtime inputs in validateProof, getProofChecklist, and validatePlacement without throwing', () => {
    const emptyBoard = makeClassic7x7();
    let pairedBoard = applyPlacement(emptyBoard, [{ color: 'A', r: 0, c: 0 }], 1);
    pairedBoard = applyPlacement(
      pairedBoard,
      [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 2, c: 0 },
      ],
      2,
    );
    pairedBoard = applyPlacement(
      pairedBoard,
      [
        { color: 'B', r: 2, c: 5 },
        { color: 'C', r: 4, c: 0 },
      ],
      2,
    );
    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const validPathB: CellCoord[] = [
      { r: 2, c: 0 },
      { r: 2, c: 1 },
      { r: 2, c: 2 },
      { r: 2, c: 3 },
      { r: 2, c: 4 },
      { r: 2, c: 5 },
    ];
    const validPathC: CellCoord[] = [
      { r: 4, c: 0 },
      { r: 4, c: 1 },
      { r: 4, c: 2 },
      { r: 4, c: 3 },
      { r: 4, c: 4 },
      { r: 4, c: 5 },
    ];

    // null / undefined / array proof object
    for (const badProof of [null, undefined, []] as unknown as ProofSubmission[]) {
      const resPaired = validateProof(pairedBoard, badProof);
      expect(resPaired.ok).toBe(false);
      if (!resPaired.ok) {
        expect(resPaired.errors.some((e) => e.code === 'bad-partners')).toBe(true);
        expect(resPaired.errors.some((e) => e.code === 'pair-missing' && e.color === 'A')).toBe(
          true,
        );
      }

      const resEmpty = validateProof(emptyBoard, badProof);
      expect(resEmpty.ok).toBe(false);
      if (!resEmpty.ok) {
        expect(resEmpty.errors.some((e) => e.code === 'bad-partners')).toBe(true);
      }
    }

    // Non-array proof.partners must NEVER silently pass even when all colors are paired or empty
    for (const badPartners of ['garbage', 123, null, {}]) {
      const res = validateProof(emptyBoard, {
        partners: badPartners as unknown as ProofSubmission['partners'],
        paths: {},
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.errors.some((e) => e.code === 'bad-partners')).toBe(true);
      }
    }

    // null / undefined entry inside proof.partners
    const nullPartnerRes = validateProof(pairedBoard, {
      partners: [null as unknown as ProofSubmission['partners'][number]],
      paths: { A: validPathA, B: validPathB, C: validPathC },
    });
    expect(nullPartnerRes.ok).toBe(false);
    if (!nullPartnerRes.ok) {
      expect(nullPartnerRes.errors.some((e) => e.code === 'bad-partners')).toBe(true);
    }

    // Non-object proof.paths (null, string, array) must never silently pass
    for (const badPaths of [null, 'garbage', []]) {
      const resEmpty = validateProof(emptyBoard, {
        partners: [],
        paths: badPaths as unknown as ProofSubmission['paths'],
      });
      expect(resEmpty.ok).toBe(false);

      const resPaired = validateProof(pairedBoard, {
        partners: [{ color: 'C', r: 4, c: 5 }],
        paths: badPaths as unknown as ProofSubmission['paths'],
      });
      expect(resPaired.ok).toBe(false);
      if (!resPaired.ok) {
        expect(resPaired.errors.some((e) => e.code === 'pair-missing' && e.color === 'A')).toBe(
          true,
        );
      }
    }

    // Benign extra undefined/null/empty-array path entries still pass, while garbage value fails
    const benignExtras = validateProof(pairedBoard, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: validPathA,
        B: validPathB,
        C: validPathC,
        D: undefined as unknown as CellCoord[],
        E: null as unknown as CellCoord[],
        F: [],
      },
    });
    expect(benignExtras).toEqual({ ok: true });

    const garbageExtra = validateProof(pairedBoard, {
      partners: [{ color: 'C', r: 4, c: 5 }],
      paths: {
        A: validPathA,
        B: validPathB,
        C: validPathC,
        D: 'garbage' as unknown as CellCoord[],
      },
    });
    expect(garbageExtra.ok).toBe(false);
    if (!garbageExtra.ok) {
      expect(garbageExtra.errors).toContainEqual(
        expect.objectContaining({ code: 'wrong-ends', color: 'D' }),
      );
    }

    // Malformed getProofChecklist inputs must not throw
    const badChecklist = getProofChecklist(pairedBoard, {
      partners: [null as unknown as ProofSubmission['partners'][number]],
      paths: null as unknown as ProofSubmission['paths'],
    });
    expect(badChecklist).toHaveLength(3);
    expect(badChecklist.find((i) => i.color === 'C')?.status).toBe('unpaired');
    expect(getProofChecklist(pairedBoard, null as unknown as ProofSubmission)).toHaveLength(3);

    // Malformed validatePlacement inputs
    expect(validatePlacement(emptyBoard, null as unknown as PlacementMove[], 1)).toEqual({
      ok: false,
      code: 'wrong-count',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['wrong-count'],
    });
    expect(
      validatePlacement(emptyBoard, [null as unknown as PlacementMove], 1),
    ).toEqual({
      ok: false,
      code: 'invalid-color',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['invalid-color'],
    });
  });

  it('blocks prototype-chain inheritance in validateProof, getProofChecklist, and draftToProofSubmission', () => {
    let b = makeClassic7x7();
    b = applyPlacement(b, [{ color: 'A', r: 0, c: 0 }], 1);
    b = applyPlacement(
      b,
      [
        { color: 'A', r: 0, c: 5 },
        { color: 'B', r: 2, c: 0 },
      ],
      2,
    );
    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const validPathB: CellCoord[] = [
      { r: 2, c: 0 },
      { r: 2, c: 1 },
      { r: 2, c: 2 },
      { r: 2, c: 3 },
      { r: 2, c: 4 },
      { r: 2, c: 5 },
    ];

    const inheritedPaths = Object.create({ A: validPathA }) as Record<string, CellCoord[]>;
    inheritedPaths.B = validPathB;

    const res = validateProof(b, {
      partners: [{ color: 'B', r: 2, c: 5 }],
      paths: inheritedPaths,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toContainEqual(
        expect.objectContaining({ code: 'pair-missing', color: 'A' }),
      );
    }

    const checklist = getProofChecklist(b, {
      partners: [{ color: 'B', r: 2, c: 5 }],
      paths: inheritedPaths,
    });
    const itemA = checklist.find((i) => i.color === 'A');
    expect(itemA?.length).toBe(0);
    expect(itemA?.status).toBe('not-connected');

    const inheritedPartners = Object.create({ B: { r: 2, c: 5 } }) as Partial<
      Record<PoolColor, CellCoord>
    >;
    const converted = draftToProofSubmission({
      partners: inheritedPartners,
      paths: inheritedPaths,
    });
    expect(converted.partners).toEqual([]);
    expect(Object.hasOwn(converted.paths, 'A')).toBe(false);
    expect(Object.hasOwn(converted.paths, 'B')).toBe(true);

    // Null-prototype objects with own properties remain valid
    const nullProtoPaths = Object.create(null) as Record<string, CellCoord[]>;
    nullProtoPaths.A = validPathA;
    nullProtoPaths.B = validPathB;
    expect(
      validateProof(b, {
        partners: [{ color: 'B', r: 2, c: 5 }],
        paths: nullProtoPaths,
      }),
    ).toEqual({ ok: true });
  });

  it('caps scanning and rejects 50,000-entry proof.partners and 50,000-extra-key proof.paths in bounded time', () => {
    const b = applyPlacement(makeClassic7x7(), [{ color: 'A', r: 0, c: 0 }], 1);
    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];

    const hugePartners = Array.from({ length: 50_000 }, (_, i) => ({
      color: (i === 0 ? 'A' : 'B') as PoolColor,
      r: i % 7,
      c: (i * 3) % 7,
    }));
    const t0 = performance.now();
    const resPartners = validateProof(b, {
      partners: hugePartners,
      paths: { A: validPathA },
    });
    const elapsedPartners = performance.now() - t0;
    expect(resPartners.ok).toBe(false);
    if (!resPartners.ok) {
      expect(resPartners.errors.some((e) => e.code === 'bad-partners')).toBe(true);
      expect(resPartners.errors.length).toBeLessThanOrEqual(20);
    }
    expect(elapsedPartners).toBeLessThan(250);

    const hugePaths: Record<string, CellCoord[]> = { A: validPathA };
    for (let i = 0; i < 50_000; i += 1) {
      hugePaths[`k_${i}`] = [];
    }
    const t1 = performance.now();
    const resPaths = validateProof(b, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: hugePaths,
    });
    const elapsedPaths = performance.now() - t1;
    expect(resPaths.ok).toBe(false);
    if (!resPaths.ok) {
      expect(resPaths.errors.some((e) => e.code === 'wrong-ends')).toBe(true);
      expect(resPaths.errors.length).toBeLessThanOrEqual(5);
    }
    expect(elapsedPaths).toBeLessThan(500);
  });

  it('handles exotic non-stringifiable coord fields, single-read getters, and large prototypes safely', () => {
    const b = applyPlacement(makeClassic7x7(), [{ color: 'A', r: 0, c: 0 }], 1);
    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];

    // Non-stringifiable coordinate fields (Symbol & null-prototype object) must not throw
    const exoticCoords = [
      { r: Symbol('r') as unknown as number, c: 0 },
      { r: Object.create(null) as unknown as number, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const exoticRes = validateProof(b, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: { A: exoticCoords },
    });
    expect(exoticRes.ok).toBe(false);
    if (!exoticRes.ok) {
      expect(exoticRes.errors.some((e) => e.code === 'out-of-bounds')).toBe(true);
      for (const err of exoticRes.errors) {
        if (err.cells) {
          for (const cell of err.cells) {
            expect(typeof cell.r).toBe('number');
            expect(typeof cell.c).toBe('number');
          }
        }
      }
    }

    // proof.partners and proof.paths getters are read at most once inside validateProof
    let partnersReads = 0;
    let pathsReads = 0;
    const flippingProof = {
      get partners() {
        partnersReads += 1;
        return partnersReads === 1 ? [{ color: 'A' as PoolColor, r: 0, c: 5 }] : (null as unknown as ProofSubmission['partners']);
      },
      get paths() {
        pathsReads += 1;
        return pathsReads === 1 ? { A: validPathA } : (null as unknown as ProofSubmission['paths']);
      },
    } as ProofSubmission;
    expect(validateProof(b, flippingProof)).toEqual({ ok: true });
    expect(partnersReads).toBe(1);
    expect(pathsReads).toBe(1);

    // Object with large prototype chain ignores inherited keys without extra-key error
    const bigProto: Record<string, CellCoord[]> = {};
    for (let i = 0; i < 1_000; i += 1) {
      bigProto[`inherited_${i}`] = validPathA;
    }
    const childPaths = Object.create(bigProto) as Record<string, CellCoord[]>;
    childPaths.A = validPathA;
    expect(
      validateProof(b, {
        partners: [{ color: 'A', r: 0, c: 5 }],
        paths: childPaths,
      }),
    ).toEqual({ ok: true });
  });

  it('normalizes -0 coordinates to +0 in applyPlacement', () => {
    const b = applyPlacement(makeClassic7x7(), [{ color: 'A', r: -0, c: -0 }], 1);
    expect(b.placedPieces).toHaveLength(1);
    expect(Object.is(b.placedPieces[0].r, 0)).toBe(true);
    expect(Object.is(b.placedPieces[0].c, 0)).toBe(true);
  });

  it('snapshots flipping-getter path cells and partner coords once in validateProof and validateAndNormalizeProof', () => {
    const b = applyPlacement(makeClassic7x7(), [{ color: 'A', r: 0, c: 0 }], 1);

    // 1. Flipping path[i].r from 0 to 999 after first read
    let readsOob = 0;
    const cellFlipOob = {
      get r() {
        readsOob += 1;
        return readsOob === 1 ? 0 : 999;
      },
      c: 2,
    };
    const pathFlipOob: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      cellFlipOob,
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const resOob = validateAndNormalizeProof(b, {
      partners: [{ color: 'A', r: -0, c: 5 }],
      paths: { A: pathFlipOob },
    });
    expect(resOob.ok).toBe(true);
    expect(readsOob).toBe(1);
    if (resOob.ok) {
      expect(resOob.normalizedProof.paths.A[2]).toEqual({ r: 0, c: 2 });
      expect(Object.is(resOob.normalizedProof.partners[0].r, 0)).toBe(true);
      expect(Object.getPrototypeOf(resOob.normalizedProof.paths)).toBe(Object.prototype);
    }

    // 2. Flipping path[i].r from 0 to Symbol('evil') after first read
    let readsSym = 0;
    const cellFlipSym = {
      get r() {
        readsSym += 1;
        return readsSym === 1 ? 0 : (Symbol('evil') as unknown as number);
      },
      c: 2,
    };
    const pathFlipSym: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      cellFlipSym,
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    expect(
      validateProof(b, {
        partners: [{ color: 'A', r: 0, c: 5 }],
        paths: { A: pathFlipSym },
      }),
    ).toEqual({ ok: true });
    expect(readsSym).toBe(1);

    // 3. Flipping paths['A'] and partner.r after first read in validateAndNormalizeProof
    let pathKeyReads = 0;
    let partnerRReads = 0;
    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const flippingPartner = {
      color: 'A' as PoolColor,
      get r() {
        partnerRReads += 1;
        return partnerRReads === 1 ? 0 : (Symbol('bad-r') as unknown as number);
      },
      c: 5,
    };
    const flippingPaths = {
      get A() {
        pathKeyReads += 1;
        return pathKeyReads === 1 ? validPathA : [{ r: 6, c: 6 }];
      },
    } as Record<string, CellCoord[]>;

    const normRes = validateAndNormalizeProof(b, {
      partners: [flippingPartner],
      paths: flippingPaths,
    });
    expect(normRes.ok).toBe(true);
    expect(pathKeyReads).toBe(1);
    expect(partnerRReads).toBe(1);
    if (normRes.ok) {
      expect(normRes.normalizedProof.partners).toEqual([{ color: 'A', r: 0, c: 5 }]);
      expect(normRes.normalizedProof.paths.A).toEqual(validPathA);
      expect(structuredClone(normRes.normalizedProof)).toEqual(normRes.normalizedProof);
    }
  });

  it('snapshots flipping move getters once and sanitizes Symbol and -0 in placement error payloads', () => {
    const wallBoard = createBoardStateFromPreset(getBoardPreset('campaign-r3')); // fixed X at (0,0), wall at (1,4)
    const emptyBoard = makeClassic7x7();

    // Flipping move.r in validatePlacement, validateAndSnapshotPlacement, and applyPlacement
    let valReads = 0;
    const flipValMove: PlacementMove = {
      color: 'A',
      get r() {
        valReads += 1;
        return valReads === 1 ? 0 : 999;
      },
      c: 0,
    };
    expect(validatePlacement(emptyBoard, [flipValMove], 1)).toEqual({ ok: true });
    expect(valReads).toBe(1);

    let snapReads = 0;
    const flipSnapMove: PlacementMove = {
      color: 'A',
      get r() {
        snapReads += 1;
        return snapReads === 1 ? -0 : (Symbol('evil') as unknown as number);
      },
      c: -0,
    };
    const snapRes = validateAndSnapshotPlacement(emptyBoard, [flipSnapMove], 1);
    expect(snapRes.ok).toBe(true);
    expect(snapReads).toBe(1);
    if (snapRes.ok) {
      expect(Object.is(snapRes.moves[0].r, 0)).toBe(true);
      expect(Object.is(snapRes.moves[0].c, 0)).toBe(true);
    }

    let applyReads = 0;
    const flipApplyMove: PlacementMove = {
      color: 'A',
      get r() {
        applyReads += 1;
        return applyReads === 1 ? 0 : 999;
      },
      c: 0,
    };
    const applied = applyPlacement(emptyBoard, [flipApplyMove], 1);
    expect(applyReads).toBe(1);
    expect(applied.cells[0][0]).toBe('A');

    // Symbol, NaN, Infinity, null-proto object in placement errors are omitted & structuredClone-safe
    const exoticOob = validatePlacement(
      emptyBoard,
      [{ color: 'A', r: Symbol('r') as unknown as number, c: 0 }],
      1,
    );
    expect(exoticOob.ok).toBe(false);
    if (!exoticOob.ok) {
      expect(exoticOob.code).toBe('out-of-bounds');
      expect(exoticOob.cells).toBeUndefined();
      expect(structuredClone(exoticOob)).toEqual(exoticOob);
    }

    const exoticSameColor = validatePlacement(
      emptyBoard,
      [
        { color: 'A', r: Symbol('r') as unknown as number, c: 0 },
        { color: 'A', r: -0, c: 1 },
      ],
      2,
    );
    expect(exoticSameColor.ok).toBe(false);
    if (!exoticSameColor.ok) {
      expect(exoticSameColor.code).toBe('same-color');
      expect(exoticSameColor.cells).toEqual([{ r: 0, c: 1 }]);
      expect(Object.is(exoticSameColor.cells?.[0].r, 0)).toBe(true);
      expect(structuredClone(exoticSameColor)).toEqual(exoticSameColor);
    }

    const nanOob = validatePlacement(emptyBoard, [{ color: 'A', r: Number.NaN, c: 0 }], 1);
    expect(nanOob.ok).toBe(false);
    if (!nanOob.ok) {
      expect(nanOob.cells).toBeUndefined();
      expect(structuredClone(nanOob)).toEqual(nanOob);
    }

    // -0 normalization across placement error branches (out-of-bounds, cell-occupied, duplicate-cell, color-exhausted)
    const negZeroOob = validatePlacement(emptyBoard, [{ color: 'A', r: -0, c: 99 }], 1);
    expect(negZeroOob.ok).toBe(false);
    if (!negZeroOob.ok) {
      expect(Object.is(negZeroOob.cells?.[0].r, 0)).toBe(true);
    }

    const negZeroOccupied = validatePlacement(wallBoard, [{ color: 'A', r: -0, c: -0 }], 1);
    expect(negZeroOccupied.ok).toBe(false);
    if (!negZeroOccupied.ok) {
      expect(negZeroOccupied.code).toBe('cell-occupied');
      expect(Object.is(negZeroOccupied.cells?.[0].r, 0)).toBe(true);
      expect(Object.is(negZeroOccupied.cells?.[0].c, 0)).toBe(true);
    }

    const negZeroDup = validatePlacement(
      emptyBoard,
      [
        { color: 'A', r: -0, c: -0 },
        { color: 'B', r: -0, c: -0 },
      ],
      2,
    );
    expect(negZeroDup.ok).toBe(false);
    if (!negZeroDup.ok) {
      expect(negZeroDup.code).toBe('duplicate-cell');
      expect(Object.is(negZeroDup.cells?.[0].r, 0)).toBe(true);
      expect(Object.is(negZeroDup.cells?.[0].c, 0)).toBe(true);
    }

    let exhaustedBoard = applyPlacement(emptyBoard, [{ color: 'A', r: 0, c: 0 }], 1);
    exhaustedBoard = applyPlacement(
      exhaustedBoard,
      [
        { color: 'A', r: 0, c: 1 },
        { color: 'B', r: 0, c: 2 },
      ],
      2,
    );
    const negZeroExhausted = validatePlacement(
      exhaustedBoard,
      [
        { color: 'A', r: -0, c: 3 },
        { color: 'C', r: 1, c: 0 },
      ],
      2,
    );
    expect(negZeroExhausted.ok).toBe(false);
    if (!negZeroExhausted.ok) {
      expect(negZeroExhausted.code).toBe('color-exhausted');
      expect(Object.is(negZeroExhausted.cells?.[0].r, 0)).toBe(true);
    }
  });

  it('reads draft and submission getters at most once in draftToProofSubmission and getProofChecklist', () => {
    const b = applyPlacement(makeClassic7x7(), [{ color: 'A', r: 0, c: 0 }], 1);
    const validPathA: CellCoord[] = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];

    let draftPartnersReads = 0;
    let draftPathsReads = 0;
    const draft = {
      get partners(): Partial<Record<PoolColor, CellCoord>> {
        draftPartnersReads += 1;
        return draftPartnersReads === 1 ? { A: { r: -0, c: 5 } } : {};
      },
      get paths(): Record<string, CellCoord[]> {
        draftPathsReads += 1;
        return draftPathsReads === 1 ? { A: validPathA } : {};
      },
    };
    const sub = draftToProofSubmission(draft);
    expect(draftPartnersReads).toBe(1);
    expect(draftPathsReads).toBe(1);
    expect(sub.partners).toEqual([{ color: 'A', r: 0, c: 5 }]);
    expect(sub.paths.A).toEqual(validPathA);

    let subPartnersReads = 0;
    let subPathsReads = 0;
    const flippingSub = {
      get partners() {
        subPartnersReads += 1;
        return subPartnersReads === 1
          ? [{ color: 'A' as PoolColor, r: 0, c: 5 }]
          : (null as unknown as ProofSubmission['partners']);
      },
      get paths() {
        subPathsReads += 1;
        return subPathsReads === 1
          ? { A: validPathA }
          : (null as unknown as ProofSubmission['paths']);
      },
    } as ProofSubmission;

    const checklist = getProofChecklist(b, flippingSub);
    expect(subPartnersReads).toBe(1);
    expect(subPathsReads).toBe(1);
    expect(checklist).toHaveLength(1);
    expect(checklist[0].status).toBe('valid');
    expect(checklist[0].length).toBe(6);
  });

  it('preserves own __proto__ keys without prototype hijack in draftToProofSubmission and rejects them in validateProof', () => {
    const board = applyPlacement(
      createBoardStateFromPreset(getBoardPreset('campaign-r4')),
      [{ color: 'A', r: 0, c: 0 }],
      1,
    );
    const maliciousPaths = JSON.parse(
      '{"A":[{"r":0,"c":0},{"r":0,"c":1},{"r":0,"c":2},{"r":0,"c":3},{"r":0,"c":4},{"r":0,"c":5}],"__proto__":[{"r":1,"c":1}]}',
    ) as Record<string, CellCoord[]>;

    const sub = draftToProofSubmission({
      partners: { A: { r: 0, c: 5 } },
      paths: maliciousPaths,
    });

    expect(Object.getPrototypeOf(sub.paths)).toBe(Object.prototype);
    expect(Object.hasOwn(sub.paths, '__proto__')).toBe(true);
    expect(Object.keys(sub.paths)).toContain('__proto__');

    const res = validateProof(board, sub);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.code === 'wrong-ends')).toBe(true);
    }
  });

  it('reads array .length strictly once on flipping Proxy arrays across proof, draft, and placement helpers', () => {
    const board = applyPlacement(
      createBoardStateFromPreset(getBoardPreset('campaign-r4')),
      [{ color: 'A', r: 0, c: 0 }],
      1,
    );
    const basePath: CellCoord[] = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));

    const makeFlippingProxy = <T,>(
      target: T[],
      firstLen: unknown,
      subsequentLen: unknown,
    ): { proxy: T[]; getReads: () => number } => {
      let reads = 0;
      const proxy = new Proxy(target, {
        get(t, prop, receiver) {
          if (prop === 'length') {
            reads += 1;
            return reads === 1 ? firstLen : subsequentLen;
          }
          return Reflect.get(t, prop, receiver);
        },
      });
      return { proxy, getReads: () => reads };
    };

    // 1. Flipping main path length (6 -> 0) in validateProof, validateAndNormalizeProof, getProofChecklist
    const p1 = makeFlippingProxy(basePath, 6, 0);
    expect(
      validateProof(board, {
        partners: [{ color: 'A', r: 0, c: 5 }],
        paths: { A: p1.proxy },
      }),
    ).toEqual({ ok: true });
    expect(p1.getReads()).toBe(1);

    const p2 = makeFlippingProxy(basePath, 6, 0);
    const normRes = validateAndNormalizeProof(board, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: { A: p2.proxy },
    });
    expect(normRes.ok).toBe(true);
    expect(p2.getReads()).toBe(1);
    if (normRes.ok) {
      expect(normRes.normalizedProof.paths.A).toEqual(basePath);
    }

    const p3 = makeFlippingProxy(basePath, 6, 0);
    const checklist = getProofChecklist(board, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: { A: p3.proxy },
    });
    expect(p3.getReads()).toBe(1);
    expect(checklist).toHaveLength(1);
    expect(checklist[0].status).toBe('valid');
    expect(checklist[0].length).toBe(6);

    // 2. Flipping extra-key path length (1 -> 0) in validateProof
    const extraProxy = makeFlippingProxy([{ r: 1, c: 1 }], 1, 0);
    const extraRes = validateProof(board, {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: { A: basePath, B: extraProxy.proxy },
    });
    expect(extraProxy.getReads()).toBe(1);
    expect(extraRes.ok).toBe(false);
    if (!extraRes.ok) {
      expect(extraRes.errors.some((e) => e.code === 'wrong-ends' && e.color === 'B')).toBe(
        true,
      );
    }

    // 3. Flipping partners array length (1 -> 0) & non-integer length in validateProof
    const partnersProxy = makeFlippingProxy(
      [{ color: 'A' as PoolColor, r: 0, c: 5 }],
      1,
      0,
    );
    expect(
      validateProof(board, {
        partners: partnersProxy.proxy,
        paths: { A: basePath },
      }),
    ).toEqual({ ok: true });
    expect(partnersProxy.getReads()).toBe(1);

    const badPartnersProxy = makeFlippingProxy(
      [{ color: 'A' as PoolColor, r: 0, c: 5 }],
      Number.NaN,
      0,
    );
    const badPartnersRes = validateProof(board, {
      partners: badPartnersProxy.proxy,
      paths: { A: basePath },
    });
    expect(badPartnersProxy.getReads()).toBe(1);
    expect(badPartnersRes.ok).toBe(false);
    if (!badPartnersRes.ok) {
      expect(badPartnersRes.errors.some((e) => e.code === 'bad-partners')).toBe(true);
    }

    // 4. Flipping draft path length (6 -> 0) in draftToProofSubmission
    const draftPathProxy = makeFlippingProxy(basePath, 6, 0);
    const draftSub = draftToProofSubmission({
      partners: { A: { r: 0, c: 5 } },
      paths: { A: draftPathProxy.proxy },
    });
    expect(draftPathProxy.getReads()).toBe(1);
    expect(draftSub.paths.A).toEqual(basePath);

    // 5. Flipping moves array length (1 -> 0) in validatePlacement & applyPlacement (without requiredCount)
    const emptyBoard = makeClassic7x7();
    const movesValProxy = makeFlippingProxy<PlacementMove>(
      [{ color: 'A', r: 0, c: 0 }],
      1,
      0,
    );
    expect(validatePlacement(emptyBoard, movesValProxy.proxy, 1)).toEqual({ ok: true });
    expect(movesValProxy.getReads()).toBe(1);

    const movesApplyProxy = makeFlippingProxy<PlacementMove>(
      [{ color: 'A', r: 0, c: 0 }],
      1,
      0,
    );
    const applied = applyPlacement(emptyBoard, movesApplyProxy.proxy);
    expect(movesApplyProxy.getReads()).toBe(1);
    expect(applied.cells[0][0]).toBe('A');
  });
});

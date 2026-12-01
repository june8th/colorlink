import { describe, expect, it } from 'vitest';
import {
  ALL_BOARDS,
  CAMPAIGN_BOARDS,
  CAMPAIGN_BOARD_IDS,
  KNOWN_BOARD_IDS,
  PIECES_PER_POOL_COLOR,
  POOL_COLORS,
  TACTICAL_BOARDS,
  TACTICAL_BOARD_IDS,
  cloneBoardState,
  createBoardStateFromPreset,
  getBoardPreset,
  getBoardPresetById,
  getBoardStats,
  validateBoardPreset,
  validateProof,
} from '../../../src/engine';
import type { BoardPreset, CellCoord } from '../../../src/engine';

describe('Engine curated boards', () => {
  it('matches canonical board IDs and ordering (5 campaign + 10 tactical = 15)', () => {
    expect(CAMPAIGN_BOARDS.map((b) => b.id)).toEqual([...CAMPAIGN_BOARD_IDS]);
    expect(TACTICAL_BOARDS.map((b) => b.id)).toEqual([...TACTICAL_BOARD_IDS]);
    expect(ALL_BOARDS.map((b) => b.id)).toEqual([...KNOWN_BOARD_IDS]);
    expect(ALL_BOARDS).toHaveLength(15);

    for (let i = 0; i < CAMPAIGN_BOARDS.length; i += 1) {
      const board = CAMPAIGN_BOARDS[i];
      expect(board.category).toBe('campaign');
      expect(board.campaignRound).toBe(i + 1);
      expect(board.nameKey).toBe(`board.${board.id}.name`);
      expect(board.descriptionKey).toBe(`board.${board.id}.desc`);
    }

    for (const board of TACTICAL_BOARDS) {
      expect(board.category).toBe('tactical');
      expect('campaignRound' in board).toBe(false);
      expect(board.nameKey).toBe(`board.${board.id}.name`);
      expect(board.descriptionKey).toBe(`board.${board.id}.desc`);
    }
  });

  it('resolves presets via getBoardPresetById and getBoardPreset', () => {
    for (const id of KNOWN_BOARD_IDS) {
      const found = getBoardPresetById(id);
      expect(found).toBeDefined();
      expect(found?.id).toBe(id);
      expect(getBoardPreset(id)).toBe(found);
    }

    expect(getBoardPresetById('non-existent-board')).toBeUndefined();
    expect(() => getBoardPreset('non-existent-board')).toThrow(/Unknown board preset ID/);
  });

  it('passes validateBoardPreset for all 15 curated boards and matches expected stats', () => {
    for (const preset of ALL_BOARDS) {
      const validation = validateBoardPreset(preset);
      expect(validation, `Preset ${preset.id}`).toEqual({ ok: true });

      const stats = getBoardStats(preset);
      expect(stats.totalCells).toBe(preset.width * preset.height);
      expect(stats.playableCellCount + stats.wallCellCount).toBe(stats.totalCells);
      expect(stats.playableCellCount).toBeGreaterThanOrEqual(49);
      expect(stats.fixedPieceCount).toBe(stats.fixedColors.length * 2);

      const state = createBoardStateFromPreset(preset);
      expect(state.playableCellCount).toBe(stats.playableCellCount);
      expect(state.emptyCellCount).toBe(stats.playableCellCount - stats.fixedPieceCount);
      expect(state.fixedPieces).toHaveLength(stats.fixedPieceCount);
      expect(state.placedPieces).toEqual([]);
      for (const color of POOL_COLORS) {
        expect(state.poolRemaining[color]).toBe(PIECES_PER_POOL_COLOR);
      }
    }
  });

  it('matches broadcast R1 fixed X/Y coordinates and R2 exact 74 playable cells', () => {
    const r1 = createBoardStateFromPreset(getBoardPreset('campaign-r1'));
    expect(r1.width).toBe(9);
    expect(r1.height).toBe(9);
    expect(r1.playableCellCount).toBe(81);
    expect(r1.emptyCellCount).toBe(77);
    expect(r1.cells[1][1]).toBe('X');
    expect(r1.cells[6][2]).toBe('X');
    expect(r1.cells[1][6]).toBe('Y');
    expect(r1.cells[3][1]).toBe('Y');
    expect(r1.fixedPieces).toEqual([
      { color: 'X', r: 1, c: 1, fixed: true },
      { color: 'Y', r: 1, c: 6, fixed: true },
      { color: 'Y', r: 3, c: 1, fixed: true },
      { color: 'X', r: 6, c: 2, fixed: true },
    ]);

    const r2Preset = getBoardPreset('campaign-r2');
    const r2Stats = getBoardStats(r2Preset);
    expect(r2Stats.width).toBe(11);
    expect(r2Stats.height).toBe(11);
    expect(r2Stats.playableCellCount).toBe(74);
    expect(r2Stats.wallCellCount).toBe(47);
    expect(r2Stats.fixedColors).toEqual([]);
  });

  it('validates explicit >= 6-cell disjoint witness proofs for every board with fixed X/Y/Z pieces', () => {
    const witnesses: Record<string, Record<string, CellCoord[]>> = {
      'campaign-r1': {
        X: [
          { r: 1, c: 1 },
          { r: 1, c: 0 },
          { r: 2, c: 0 },
          { r: 3, c: 0 },
          { r: 4, c: 0 },
          { r: 5, c: 0 },
          { r: 6, c: 0 },
          { r: 6, c: 1 },
          { r: 6, c: 2 },
        ],
        Y: [
          { r: 3, c: 1 },
          { r: 3, c: 2 },
          { r: 3, c: 3 },
          { r: 3, c: 4 },
          { r: 3, c: 5 },
          { r: 3, c: 6 },
          { r: 2, c: 6 },
          { r: 1, c: 6 },
        ],
      },
      'campaign-r3': {
        X: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
          { r: 0, c: 6 },
          { r: 0, c: 7 },
          { r: 0, c: 8 },
          { r: 1, c: 8 },
          { r: 2, c: 8 },
          { r: 3, c: 8 },
          { r: 4, c: 8 },
          { r: 5, c: 8 },
          { r: 6, c: 8 },
          { r: 7, c: 8 },
          { r: 8, c: 8 },
        ],
      },
      'campaign-r5': {
        X: [
          { r: 2, c: 2 },
          { r: 2, c: 3 },
          { r: 2, c: 4 },
          { r: 2, c: 5 },
          { r: 2, c: 6 },
          { r: 3, c: 6 },
          { r: 4, c: 6 },
          { r: 5, c: 6 },
          { r: 6, c: 6 },
          { r: 7, c: 6 },
          { r: 7, c: 7 },
        ],
        Y: [
          { r: 2, c: 7 },
          { r: 1, c: 7 },
          { r: 1, c: 6 },
          { r: 1, c: 5 },
          { r: 1, c: 4 },
          { r: 1, c: 3 },
          { r: 1, c: 2 },
          { r: 1, c: 1 },
          { r: 2, c: 1 },
          { r: 3, c: 1 },
          { r: 4, c: 1 },
          { r: 5, c: 1 },
          { r: 6, c: 1 },
          { r: 7, c: 1 },
          { r: 7, c: 2 },
        ],
      },
      frame: {
        Z: [
          { r: 3, c: 3 },
          { r: 3, c: 4 },
          { r: 3, c: 5 },
          { r: 3, c: 6 },
          { r: 4, c: 6 },
          { r: 5, c: 6 },
          { r: 5, c: 5 },
        ],
      },
      hourglass: {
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
    };

    const fixedBoardIds = ALL_BOARDS.filter(
      (b) => getBoardStats(b).fixedColors.length > 0,
    ).map((b) => b.id);
    expect(fixedBoardIds).toEqual(Object.keys(witnesses));

    for (const [boardId, paths] of Object.entries(witnesses)) {
      const board = createBoardStateFromPreset(getBoardPreset(boardId));
      const result = validateProof(board, { partners: [], paths });
      expect(result, `Witness proof for ${boardId}`).toEqual({ ok: true });
    }
  });

  it('rejects invalid presets in validateBoardPreset and throws in createBoardStateFromPreset', () => {
    const ragged: BoardPreset = {
      id: 'bad-ragged',
      category: 'tactical',
      difficulty: 'easy',
      width: 4,
      height: 4,
      layout: ['....', '...', '....', '....'],
    };
    expect(validateBoardPreset(ragged).ok).toBe(false);
    expect(() => createBoardStateFromPreset(ragged)).toThrow(/Invalid board preset/);

    const invalidChar: BoardPreset = {
      id: 'bad-char',
      category: 'tactical',
      difficulty: 'easy',
      width: 4,
      height: 4,
      layout: ['A...', '....', '....', '....'],
    };
    expect(validateBoardPreset(invalidChar).ok).toBe(false);

    const oddFixed: BoardPreset = {
      id: 'bad-odd-fixed',
      category: 'tactical',
      difficulty: 'easy',
      width: 4,
      height: 4,
      layout: ['X...', '....', '....', '....'],
    };
    expect(validateBoardPreset(oddFixed).ok).toBe(false);

    const tripleFixed: BoardPreset = {
      id: 'bad-triple-fixed',
      category: 'tactical',
      difficulty: 'easy',
      width: 4,
      height: 4,
      layout: ['Y.Y.', '....', '....', '...Y'],
    };
    expect(validateBoardPreset(tripleFixed).ok).toBe(false);

    const tooFewPlayable: BoardPreset = {
      id: 'bad-small',
      category: 'tactical',
      difficulty: 'easy',
      width: 4,
      height: 3,
      layout: ['....', '....', '...#'], // 11 playable (< 12)
    };
    expect(validateBoardPreset(tooFewPlayable).ok).toBe(false);

    const disconnected: BoardPreset = {
      id: 'bad-island',
      category: 'tactical',
      difficulty: 'easy',
      width: 5,
      height: 4,
      layout: ['..#..', '..#..', '..#..', '..#..'],
    };
    expect(validateBoardPreset(disconnected).ok).toBe(false);

    const missingCampaignRound: BoardPreset = {
      id: 'bad-campaign',
      category: 'campaign',
      difficulty: 'easy',
      width: 4,
      height: 4,
      layout: ['....', '....', '....', '....'],
    };
    expect(validateBoardPreset(missingCampaignRound).ok).toBe(false);

    const tacticalWithRound: BoardPreset = {
      id: 'bad-tactical',
      category: 'tactical',
      campaignRound: 1,
      difficulty: 'easy',
      width: 4,
      height: 4,
      layout: ['....', '....', '....', '....'],
    };
    expect(validateBoardPreset(tacticalWithRound).ok).toBe(false);
  });

  it('deep-clones BoardState without shared references and round-trips via JSON & structuredClone', () => {
    const original = createBoardStateFromPreset(getBoardPreset('campaign-r1'));
    const cloned = cloneBoardState(original);

    expect(cloned).toEqual(original);
    cloned.cells[0][0] = 'A';
    cloned.poolRemaining.A = 0;
    cloned.fixedPieces[0].r = 8;
    cloned.placedPieces.push({ color: 'A', r: 0, c: 0, fixed: false });

    expect(original.cells[0][0]).toBe('.');
    expect(original.poolRemaining.A).toBe(2);
    expect(original.fixedPieces[0].r).toBe(1);
    expect(original.placedPieces).toEqual([]);

    for (const preset of ALL_BOARDS) {
      expect(JSON.parse(JSON.stringify(preset))).toEqual(preset);
      const state = createBoardStateFromPreset(preset);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      expect(structuredClone(state)).toEqual(state);
    }
  });
});

/**
 * 15 curated Color Link board presets (5 Campaign + 10 Tactical) and pure
 * board validation, instantiation, cloning, and statistics utilities.
 *
 * Pure TypeScript — zero React, DOM, or external dependencies.
 */

import {
  FIXED_COLORS,
  MIN_PATH_LENGTH,
  PIECES_PER_POOL_COLOR,
  POOL_COLORS,
  TOTAL_POOL_COLORS,
  isFixedColor,
} from './types';
import type {
  BoardCellChar,
  BoardPreset,
  BoardState,
  FixedColor,
  PlacedPiece,
  PoolColor,
} from './types';

/** Minimum playable cells required for a valid board preset (room for >= 2 full paths). */
const MIN_PRESET_PLAYABLE_CELLS = MIN_PATH_LENGTH * 2;

export type BoardPresetValidationResult =
  | { ok: true }
  | { ok: false; errors: string[] };

export interface BoardStats {
  presetId: string;
  width: number;
  height: number;
  totalCells: number;
  playableCellCount: number;
  wallCellCount: number;
  fixedColors: FixedColor[];
  fixedPieceCount: number;
  /** Area-bound color capacity: min(floor(playable / 6), TOTAL_POOL_COLORS + fixedColors.length). */
  maxTotalColors: number;
  /** Maximum additional pool colors ('A'..'N') that can fit alongside fixed pairs. */
  maxPoolColors: number;
}

/** 5 broadcast-inspired Campaign boards in canonical Round 1..5 order. */
export const CAMPAIGN_BOARDS: readonly BoardPreset[] = [
  {
    id: 'campaign-r1',
    category: 'campaign',
    campaignRound: 1,
    difficulty: 'easy',
    width: 9,
    height: 9,
    nameKey: 'board.campaign-r1.name',
    descriptionKey: 'board.campaign-r1.desc',
    layout: [
      '.........',
      '.X....Y..',
      '.........',
      '.Y.......',
      '.........',
      '.........',
      '..X......',
      '.........',
      '.........',
    ],
  },
  {
    id: 'campaign-r2',
    category: 'campaign',
    campaignRound: 2,
    difficulty: 'medium',
    width: 11,
    height: 11,
    nameKey: 'board.campaign-r2.name',
    descriptionKey: 'board.campaign-r2.desc',
    layout: [
      '...........',
      '.####.####.',
      '.#.......#.',
      '.#.#####.#.',
      '.#.#...#.#.',
      '.#.#.#.#.#.',
      '.#.#...#.#.',
      '.#.##.##.#.',
      '.#.......#.',
      '.#########.',
      '...........',
    ],
  },
  {
    id: 'campaign-r3',
    category: 'campaign',
    campaignRound: 3,
    difficulty: 'medium',
    width: 9,
    height: 9,
    nameKey: 'board.campaign-r3.name',
    descriptionKey: 'board.campaign-r3.desc',
    layout: [
      'X........',
      '....#....',
      '..#...#..',
      '.........',
      '.#.....#.',
      '.........',
      '..#...#..',
      '....#....',
      '........X',
    ],
  },
  {
    id: 'campaign-r4',
    category: 'campaign',
    campaignRound: 4,
    difficulty: 'medium',
    width: 9,
    height: 9,
    nameKey: 'board.campaign-r4.name',
    descriptionKey: 'board.campaign-r4.desc',
    layout: [
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
    ],
  },
  {
    id: 'campaign-r5',
    category: 'campaign',
    campaignRound: 5,
    difficulty: 'hard',
    width: 10,
    height: 10,
    nameKey: 'board.campaign-r5.name',
    descriptionKey: 'board.campaign-r5.desc',
    layout: [
      '..........',
      '..........',
      '..X....Y..',
      '..........',
      '..........',
      '..........',
      '..........',
      '..Y....X..',
      '..........',
      '..........',
    ],
  },
];

/** 10 curated Tactical boards in canonical order. */
export const TACTICAL_BOARDS: readonly BoardPreset[] = [
  {
    id: 'classic-7x7',
    category: 'tactical',
    difficulty: 'hard',
    width: 7,
    height: 7,
    nameKey: 'board.classic-7x7.name',
    descriptionKey: 'board.classic-7x7.desc',
    layout: [
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
    ],
  },
  {
    id: 'donut',
    category: 'tactical',
    difficulty: 'easy',
    width: 9,
    height: 9,
    nameKey: 'board.donut.name',
    descriptionKey: 'board.donut.desc',
    layout: [
      '.........',
      '.........',
      '.........',
      '...###...',
      '...###...',
      '...###...',
      '.........',
      '.........',
      '.........',
    ],
  },
  {
    id: 'four-rooms',
    category: 'tactical',
    difficulty: 'easy',
    width: 9,
    height: 9,
    nameKey: 'board.four-rooms.name',
    descriptionKey: 'board.four-rooms.desc',
    layout: [
      '....#....',
      '....#....',
      '.........',
      '....#....',
      '##.###.##',
      '....#....',
      '.........',
      '....#....',
      '....#....',
    ],
  },
  {
    id: 'frame',
    category: 'tactical',
    difficulty: 'easy',
    width: 9,
    height: 9,
    nameKey: 'board.frame.name',
    descriptionKey: 'board.frame.desc',
    layout: [
      '.........',
      '.##...##.',
      '.#.....#.',
      '...Z.....',
      '.........',
      '.....Z...',
      '.#.....#.',
      '.##...##.',
      '.........',
    ],
  },
  {
    id: 'pillar-forest',
    category: 'tactical',
    difficulty: 'easy',
    width: 9,
    height: 9,
    nameKey: 'board.pillar-forest.name',
    descriptionKey: 'board.pillar-forest.desc',
    layout: [
      '.........',
      '.#..#..#.',
      '.........',
      '.........',
      '.#..#..#.',
      '.........',
      '.........',
      '.#..#..#.',
      '.........',
    ],
  },
  {
    id: 'stairs',
    category: 'tactical',
    difficulty: 'medium',
    width: 9,
    height: 9,
    nameKey: 'board.stairs.name',
    descriptionKey: 'board.stairs.desc',
    layout: [
      '.....####',
      '......###',
      '.......##',
      '........#',
      '.........',
      '#........',
      '##.......',
      '###......',
      '####.....',
    ],
  },
  {
    id: 'h-shape',
    category: 'tactical',
    difficulty: 'medium',
    width: 9,
    height: 9,
    nameKey: 'board.h-shape.name',
    descriptionKey: 'board.h-shape.desc',
    layout: [
      '...###...',
      '...###...',
      '...###...',
      '.........',
      '.........',
      '.........',
      '...###...',
      '...###...',
      '...###...',
    ],
  },
  {
    id: 'zigzag',
    category: 'tactical',
    difficulty: 'medium',
    width: 9,
    height: 9,
    nameKey: 'board.zigzag.name',
    descriptionKey: 'board.zigzag.desc',
    layout: [
      '.........',
      '.........',
      '#######..',
      '.........',
      '.........',
      '.........',
      '..#######',
      '.........',
      '.........',
    ],
  },
  {
    id: 'heart',
    category: 'tactical',
    difficulty: 'hard',
    width: 9,
    height: 9,
    nameKey: 'board.heart.name',
    descriptionKey: 'board.heart.desc',
    layout: [
      '#...#...#',
      '.........',
      '.........',
      '.........',
      '#.......#',
      '#.......#',
      '##.....##',
      '###...###',
      '####.####',
    ],
  },
  {
    id: 'hourglass',
    category: 'tactical',
    difficulty: 'hard',
    width: 9,
    height: 9,
    nameKey: 'board.hourglass.name',
    descriptionKey: 'board.hourglass.desc',
    layout: [
      '.........',
      '....X....',
      '#.......#',
      '##.....##',
      '###...###',
      '##.....##',
      '#.......#',
      '....X....',
      '.........',
    ],
  },
];

/** All 15 curated board presets (5 Campaign + 10 Tactical) in canonical order. */
export const ALL_BOARDS: readonly BoardPreset[] = [
  ...CAMPAIGN_BOARDS,
  ...TACTICAL_BOARDS,
];

const BOARD_BY_ID: ReadonlyMap<string, BoardPreset> = new Map(
  ALL_BOARDS.map((preset) => [preset.id, preset]),
);

/** Lookup a curated board preset by ID, returning `undefined` if unknown. */
export function getBoardPresetById(id: string): BoardPreset | undefined {
  return BOARD_BY_ID.get(id);
}

/** Lookup a curated board preset by ID, throwing if unknown. */
export function getBoardPreset(id: string): BoardPreset {
  const preset = BOARD_BY_ID.get(id);
  if (!preset) {
    throw new Error(`Unknown board preset ID: "${id}"`);
  }
  return preset;
}

/**
 * Validates structural and topological invariants of a BoardPreset:
 * - Non-empty id, positive integer width & height
 * - Rectangular layout matching height × width
 * - Allowed characters only ('.', '#', 'X', 'Y', 'Z')
 * - Fixed colors ('X', 'Y', 'Z') appear 0 or 2 times each
 * - Playable cell count >= 12 and >= fixedPairCount * MIN_PATH_LENGTH
 * - Category / campaignRound consistency
 * - All playable cells form a single 4-connected component
 */
export function validateBoardPreset(preset: BoardPreset): BoardPresetValidationResult {
  const errors: string[] = [];

  if (typeof preset.id !== 'string' || preset.id.trim().length === 0) {
    errors.push('Board preset id must be a non-empty string.');
  }

  const validWidth = Number.isInteger(preset.width) && preset.width >= 1;
  const validHeight = Number.isInteger(preset.height) && preset.height >= 1;
  if (!validWidth) {
    errors.push(`Board width must be a positive integer (got ${String(preset.width)}).`);
  }
  if (!validHeight) {
    errors.push(`Board height must be a positive integer (got ${String(preset.height)}).`);
  }

  if (preset.category === 'campaign') {
    if (
      preset.campaignRound === undefined ||
      !Number.isInteger(preset.campaignRound) ||
      preset.campaignRound < 1 ||
      preset.campaignRound > 5
    ) {
      errors.push('Campaign board preset must specify campaignRound in 1..5.');
    }
  } else if (preset.category === 'tactical') {
    if (preset.campaignRound !== undefined) {
      errors.push('Tactical board preset must not specify campaignRound.');
    }
  } else {
    errors.push(`Unknown board category "${String(preset.category)}".`);
  }

  if (!Array.isArray(preset.layout)) {
    errors.push('Board layout must be an array of row strings.');
    return { ok: false, errors };
  }

  if (validHeight && preset.layout.length !== preset.height) {
    errors.push(
      `Board layout has ${preset.layout.length} rows, expected height ${preset.height}.`,
    );
  }

  let rectangular = validWidth && validHeight && preset.layout.length === preset.height;
  for (let r = 0; r < preset.layout.length; r += 1) {
    const row = preset.layout[r];
    if (typeof row !== 'string') {
      errors.push(`Row ${r} is not a string.`);
      rectangular = false;
    } else if (validWidth && row.length !== preset.width) {
      errors.push(
        `Row ${r} has length ${row.length}, expected width ${preset.width}.`,
      );
      rectangular = false;
    }
  }

  if (!rectangular) {
    return { ok: false, errors };
  }

  const fixedCounts: Record<FixedColor, number> = { X: 0, Y: 0, Z: 0 };
  let playableCellCount = 0;
  let firstPlayableR = -1;
  let firstPlayableC = -1;

  for (let r = 0; r < preset.height; r += 1) {
    const row = preset.layout[r];
    for (let c = 0; c < preset.width; c += 1) {
      const ch = row[c];
      if (ch === '#') {
        continue;
      }
      if (ch === '.') {
        playableCellCount += 1;
        if (firstPlayableR === -1) {
          firstPlayableR = r;
          firstPlayableC = c;
        }
      } else if (isFixedColor(ch)) {
        fixedCounts[ch] += 1;
        playableCellCount += 1;
        if (firstPlayableR === -1) {
          firstPlayableR = r;
          firstPlayableC = c;
        }
      } else {
        errors.push(`Invalid layout character "${ch}" at (${r}, ${c}).`);
      }
    }
  }

  let fixedPairCount = 0;
  for (const fc of FIXED_COLORS) {
    const count = fixedCounts[fc];
    if (count !== 0 && count !== 2) {
      errors.push(`Fixed color "${fc}" appears ${count} times; expected 0 or 2.`);
    } else if (count === 2) {
      fixedPairCount += 1;
    }
  }

  if (playableCellCount < MIN_PRESET_PLAYABLE_CELLS) {
    errors.push(
      `Board must have at least ${MIN_PRESET_PLAYABLE_CELLS} playable cells (got ${playableCellCount}).`,
    );
  }

  const requiredFixedArea = fixedPairCount * MIN_PATH_LENGTH;
  if (playableCellCount < requiredFixedArea) {
    errors.push(
      `Board has ${playableCellCount} playable cells, fewer than required ${requiredFixedArea} for ${fixedPairCount} fixed pair(s).`,
    );
  }

  // Verify single 4-connected playable component via BFS
  if (playableCellCount > 0 && firstPlayableR !== -1) {
    const total = preset.width * preset.height;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const startIdx = firstPlayableR * preset.width + firstPlayableC;
    visited[startIdx] = 1;
    queue[tail] = startIdx;
    tail += 1;

    const dr = [-1, 1, 0, 0];
    const dc = [0, 0, -1, 1];

    while (head < tail) {
      const curr = queue[head];
      head += 1;
      const cr = Math.floor(curr / preset.width);
      const cc = curr % preset.width;

      for (let d = 0; d < 4; d += 1) {
        const nr = cr + dr[d];
        const nc = cc + dc[d];
        if (nr < 0 || nr >= preset.height || nc < 0 || nc >= preset.width) {
          continue;
        }
        const nIdx = nr * preset.width + nc;
        if (visited[nIdx] === 1) {
          continue;
        }
        const nCh = preset.layout[nr][nc];
        if (nCh === '.' || isFixedColor(nCh)) {
          visited[nIdx] = 1;
          queue[tail] = nIdx;
          tail += 1;
        }
      }
    }

    if (tail !== playableCellCount) {
      errors.push(
        `Playable cells are disconnected: reached ${tail} of ${playableCellCount} playable cells.`,
      );
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** Creates a fresh, immutable-friendly `BoardState` from a validated `BoardPreset`. */
export function createBoardStateFromPreset(preset: BoardPreset): BoardState {
  const validation = validateBoardPreset(preset);
  if (!validation.ok) {
    throw new Error(
      `Invalid board preset "${preset.id}": ${validation.errors.join('; ')}`,
    );
  }

  const cells: BoardCellChar[][] = [];
  const fixedPieces: PlacedPiece[] = [];
  let playableCellCount = 0;

  for (let r = 0; r < preset.height; r += 1) {
    const rowStr = preset.layout[r];
    const rowCells: BoardCellChar[] = [];
    for (let c = 0; c < preset.width; c += 1) {
      const ch = rowStr[c];
      if (ch === '#') {
        rowCells.push('#');
      } else if (ch === '.') {
        rowCells.push('.');
        playableCellCount += 1;
      } else if (isFixedColor(ch)) {
        rowCells.push(ch);
        playableCellCount += 1;
        fixedPieces.push({ color: ch, r, c, fixed: true });
      }
    }
    cells.push(rowCells);
  }

  const poolRemaining = {} as Record<PoolColor, number>;
  for (const color of POOL_COLORS) {
    poolRemaining[color] = PIECES_PER_POOL_COLOR;
  }

  return {
    presetId: preset.id,
    width: preset.width,
    height: preset.height,
    cells,
    fixedPieces,
    placedPieces: [],
    poolRemaining,
    playableCellCount,
    emptyCellCount: playableCellCount - fixedPieces.length,
  };
}

/** Returns a deep copy of a `BoardState` with zero shared array or object references. */
export function cloneBoardState(board: BoardState): BoardState {
  const poolRemaining = {} as Record<PoolColor, number>;
  for (const color of POOL_COLORS) {
    poolRemaining[color] = board.poolRemaining[color];
  }

  return {
    presetId: board.presetId,
    width: board.width,
    height: board.height,
    cells: board.cells.map((row) => [...row]),
    fixedPieces: board.fixedPieces.map((piece) => ({ ...piece })),
    placedPieces: board.placedPieces.map((piece) => ({ ...piece })),
    poolRemaining,
    playableCellCount: board.playableCellCount,
    emptyCellCount: board.emptyCellCount,
  };
}

/** Computes summary geometry and theoretical color capacity statistics for a board preset. */
export function getBoardStats(preset: BoardPreset): BoardStats {
  const totalCells = preset.width * preset.height;
  let playableCellCount = 0;
  let wallCellCount = 0;
  let fixedPieceCount = 0;
  const fixedPresent: Record<FixedColor, boolean> = { X: false, Y: false, Z: false };

  for (let r = 0; r < preset.layout.length; r += 1) {
    const row = preset.layout[r];
    for (let c = 0; c < row.length; c += 1) {
      const ch = row[c];
      if (ch === '#') {
        wallCellCount += 1;
      } else if (ch === '.') {
        playableCellCount += 1;
      } else if (isFixedColor(ch)) {
        playableCellCount += 1;
        fixedPieceCount += 1;
        fixedPresent[ch] = true;
      }
    }
  }

  const fixedColors: FixedColor[] = FIXED_COLORS.filter((fc) => fixedPresent[fc]);
  const areaCapacity = Math.floor(playableCellCount / MIN_PATH_LENGTH);
  const maxTotalColors = Math.min(areaCapacity, TOTAL_POOL_COLORS + fixedColors.length);
  const maxPoolColors = Math.max(
    0,
    Math.min(TOTAL_POOL_COLORS, areaCapacity - fixedColors.length),
  );

  return {
    presetId: preset.id,
    width: preset.width,
    height: preset.height,
    totalCells,
    playableCellCount,
    wallCellCount,
    fixedColors,
    fixedPieceCount,
    maxTotalColors,
    maxPoolColors,
  };
}

/**
 * Tactical heuristics, board/cell metrics, seeded PRNG, and bounded candidate
 * move generation for Color Link AI opponents.
 *
 * Pure TypeScript — zero React, DOM, or WebWorker dependencies.
 */

import {
  MIN_PATH_LENGTH,
  POOL_COLORS,
  canPlace,
  getAvailablePoolColors,
  getEmptyPlayableCells,
  getOrthogonalNeighbors,
  getPiecePositionsByColor,
  isFixedColor,
  isPieceColor,
  toCellIndex,
  validatePlacement,
} from '../engine';
import type {
  BoardState,
  CellCoord,
  PlacementMove,
  PoolColor,
} from '../engine';

export type RngFn = () => number;

export interface BoardMetrics {
  remainingFreeCells: number;
  playableCellCount: number;
  activeColorCount: number;
  pairedColorCount: number;
  unpairedColorCount: number;
  availablePoolColorCount: number;
  /** Exact area slack: E - (4 * P + 5 * U) === C - 6 * k. */
  slack: number;
  /** Distance- and parity-tightened sound lower-bound slack. */
  effectiveSlack: number;
  isOverCapacity: boolean;
  /** True iff any piece on the board has zero empty orthogonal neighbors. */
  hasBoxedInPiece: boolean;
  fillRatio: number;
}

export interface CellMetrics {
  coord: CellCoord;
  index: number;
  emptyDegree: number;
  playableDegree: number;
  centrality: number;
  corridorScore: number;
  nearestPieceDist: number;
  nearestFixedDist: number;
  adjacentPieceCount: number;
}

export interface HeuristicWeights {
  centrality: number;
  corridor: number;
  spacePressure: number;
  distancePressure: number;
  spread: number;
  isolationPenalty: number;
  overCapacityPenalty: number;
  noiseAmplitude: number;
}

export interface CandidateMove {
  placements: PlacementMove[];
  score: number;
  postSlack: number;
  newColorCount: 0 | 1 | 2;
}

export interface CandidateGenerationOptions {
  maxCandidates?: number;
  cellShortlistSize?: number;
  weights?: Partial<HeuristicWeights>;
  rng?: RngFn;
}

export const DEFAULT_HEURISTIC_WEIGHTS: HeuristicWeights = {
  centrality: 18,
  corridor: 26,
  spacePressure: 22,
  distancePressure: 20,
  spread: 12,
  isolationPenalty: 500,
  overCapacityPenalty: 600,
  noiseAmplitude: 2,
};

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1).
 * Falls back to `Math.random` when `seed` is omitted or non-finite.
 */
export function createSeededRng(seed?: number): RngFn {
  if (seed === undefined || !Number.isFinite(seed)) {
    return Math.random;
  }
  let state = (Math.trunc(seed) | 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Samples an index from `weights` proportionally to positive entries.
 * Returns `0` if all weights are non-positive or empty.
 */
export function weightedPickIndex(weights: readonly number[], rng: RngFn): number {
  if (weights.length === 0) {
    return 0;
  }
  let total = 0;
  let lastPositiveIndex = 0;
  for (let i = 0; i < weights.length; i += 1) {
    const w = weights[i];
    if (w > 0 && Number.isFinite(w)) {
      total += w;
      lastPositiveIndex = i;
    }
  }
  if (total <= 0) {
    return 0;
  }
  let threshold = rng() * total;
  for (let i = 0; i < weights.length; i += 1) {
    const w = weights[i];
    if (w > 0 && Number.isFinite(w)) {
      threshold -= w;
      if (threshold <= 0) {
        return i;
      }
    }
  }
  return lastPositiveIndex;
}

function manhattan(a: CellCoord, b: CellCoord): number {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
}

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Computes sound space-race, distance-tightened slack, and boxed-in metrics for `board`.
 */
export function computeBoardMetrics(board: BoardState): BoardMetrics {
  const positionsByColor = getPiecePositionsByColor(board);
  let pairedColorCount = 0;
  let unpairedColorCount = 0;
  let pairedMinInteriorSum = 0;
  let hasBoxedInPiece = false;

  for (const positions of Object.values(positionsByColor)) {
    if (!positions || positions.length === 0) {
      continue;
    }

    // Check every piece has at least 1 empty orthogonal neighbor (required for >= 6-cell paths)
    for (let i = 0; i < positions.length; i += 1) {
      const pos = positions[i];
      const nbrs = getOrthogonalNeighbors(board, pos);
      let hasEmpty = false;
      for (let k = 0; k < nbrs.length; k += 1) {
        const n = nbrs[k];
        if (board.cells[n.r][n.c] === '.') {
          hasEmpty = true;
          break;
        }
      }
      if (!hasEmpty) {
        hasBoxedInPiece = true;
      }
    }

    if (positions.length === 2) {
      pairedColorCount += 1;
      const a = positions[0];
      const b = positions[1];
      const dist = manhattan(a, b);
      const sameParity = ((a.r + a.c) & 1) === ((b.r + b.c) & 1);
      const baseMin = sameParity ? MIN_PATH_LENGTH - 1 : MIN_PATH_LENGTH - 2;
      pairedMinInteriorSum += Math.max(baseMin, dist - 1);
    } else if (positions.length === 1) {
      unpairedColorCount += 1;
    }
  }

  const remainingFreeCells = board.emptyCellCount;
  const playableCellCount = board.playableCellCount;
  const activeColorCount = pairedColorCount + unpairedColorCount;
  const availablePoolColorCount = getAvailablePoolColors(board).length;
  const slack = remainingFreeCells - (4 * pairedColorCount + 5 * unpairedColorCount);
  const effectiveSlack = remainingFreeCells - (pairedMinInteriorSum + 5 * unpairedColorCount);
  const isOverCapacity = slack < 0;
  const fillRatio =
    playableCellCount > 0 ? clamp01(1 - remainingFreeCells / playableCellCount) : 1;

  return {
    remainingFreeCells,
    playableCellCount,
    activeColorCount,
    pairedColorCount,
    unpairedColorCount,
    availablePoolColorCount,
    slack,
    effectiveSlack,
    isOverCapacity,
    hasBoxedInPiece,
    fillRatio,
  };
}

function isBlockedCell(board: BoardState, r: number, c: number): boolean {
  if (r < 0 || r >= board.height || c < 0 || c >= board.width) {
    return true;
  }
  return board.cells[r][c] !== '.';
}

/**
 * Computes tactical metrics (centrality, corridor/chokepoint score, piece proximity)
 * for every currently empty cell on `board` in O(W * H * pieces).
 */
export function computeCellMetricsMap(board: BoardState): CellMetrics[] {
  const height = board.height;
  const width = board.width;
  const centerR = (height - 1) / 2;
  const centerC = (width - 1) / 2;
  const maxCenterDist = Math.max(1, centerR + centerC);

  const allPieceCoords: CellCoord[] = [];
  const fixedPieceCoords: CellCoord[] = [];

  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      const ch = board.cells[r][c];
      if (isPieceColor(ch)) {
        const coord = { r, c };
        allPieceCoords.push(coord);
        if (isFixedColor(ch)) {
          fixedPieceCoords.push(coord);
        }
      }
    }
  }

  const results: CellMetrics[] = [];

  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (board.cells[r][c] !== '.') {
        continue;
      }

      const upEmpty = r > 0 && board.cells[r - 1][c] === '.';
      const downEmpty = r + 1 < height && board.cells[r + 1][c] === '.';
      const leftEmpty = c > 0 && board.cells[r][c - 1] === '.';
      const rightEmpty = c + 1 < width && board.cells[r][c + 1] === '.';

      const emptyDegree =
        (upEmpty ? 1 : 0) +
        (downEmpty ? 1 : 0) +
        (leftEmpty ? 1 : 0) +
        (rightEmpty ? 1 : 0);

      let playableDegree = 0;
      let adjacentPieceCount = 0;
      const nbrs = getOrthogonalNeighbors(board, { r, c });
      for (let i = 0; i < nbrs.length; i += 1) {
        const ch = board.cells[nbrs[i].r][nbrs[i].c];
        if (ch !== '#') {
          playableDegree += 1;
          if (isPieceColor(ch)) {
            adjacentPieceCount += 1;
          }
        }
      }

      const distCenter = Math.abs(r - centerR) + Math.abs(c - centerC);
      const centrality = clamp01(1 - distCenter / maxCenterDist);

      // Corridor / chokepoint score
      let corridor = 0;
      if (
        (!upEmpty && !downEmpty && leftEmpty && rightEmpty) ||
        (!leftEmpty && !rightEmpty && upEmpty && downEmpty)
      ) {
        corridor += 0.5;
      }

      // Local corner articulation proxy
      const cornerPinch =
        (upEmpty && leftEmpty && isBlockedCell(board, r - 1, c - 1)) ||
        (upEmpty && rightEmpty && isBlockedCell(board, r - 1, c + 1)) ||
        (downEmpty && leftEmpty && isBlockedCell(board, r + 1, c - 1)) ||
        (downEmpty && rightEmpty && isBlockedCell(board, r + 1, c + 1));
      if (cornerPinch) {
        corridor += 0.25;
      }

      if (emptyDegree === 2) {
        corridor += 0.15;
      } else if (emptyDegree === 3) {
        corridor += 0.08;
      } else if (emptyDegree === 1) {
        corridor -= 0.1;
      }

      let blocked8 = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) {
            continue;
          }
          if (isBlockedCell(board, r + dr, c + dc)) {
            blocked8 += 1;
          }
        }
      }
      corridor += (blocked8 / 8) * 0.15;

      let nearestPieceDist = Infinity;
      for (let i = 0; i < allPieceCoords.length; i += 1) {
        const d = Math.abs(r - allPieceCoords[i].r) + Math.abs(c - allPieceCoords[i].c);
        if (d < nearestPieceDist) {
          nearestPieceDist = d;
        }
      }

      let nearestFixedDist = Infinity;
      for (let i = 0; i < fixedPieceCoords.length; i += 1) {
        const d = Math.abs(r - fixedPieceCoords[i].r) + Math.abs(c - fixedPieceCoords[i].c);
        if (d < nearestFixedDist) {
          nearestFixedDist = d;
        }
      }

      results.push({
        coord: { r, c },
        index: toCellIndex(width, { r, c }),
        emptyDegree,
        playableDegree,
        centrality,
        corridorScore: clamp01(corridor),
        nearestPieceDist,
        nearestFixedDist,
        adjacentPieceCount,
      });
    }
  }

  return results;
}

/**
 * Checks whether placing `placements` causes either a newly placed piece OR an
 * adjacent pre-existing piece to have zero remaining empty orthogonal neighbors.
 */
function causesLocalBoxIn(board: BoardState, placements: readonly PlacementMove[]): boolean {
  const placedIndices = new Set<number>();
  for (let i = 0; i < placements.length; i += 1) {
    placedIndices.add(toCellIndex(board.width, placements[i]));
  }

  const countPostEmptyNbrs = (coord: CellCoord): number => {
    const nbrs = getOrthogonalNeighbors(board, coord);
    let count = 0;
    for (let i = 0; i < nbrs.length; i += 1) {
      const n = nbrs[i];
      if (
        board.cells[n.r][n.c] === '.' &&
        !placedIndices.has(toCellIndex(board.width, n))
      ) {
        count += 1;
      }
    }
    return count;
  };

  for (let i = 0; i < placements.length; i += 1) {
    const p = placements[i];
    if (countPostEmptyNbrs(p) === 0) {
      return true;
    }
    const nbrs = getOrthogonalNeighbors(board, p);
    for (let k = 0; k < nbrs.length; k += 1) {
      const n = nbrs[k];
      if (isPieceColor(board.cells[n.r][n.c]) && countPostEmptyNbrs(n) === 0) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Evaluates a candidate placement move with tactical space-race, corridor,
 * distance-pressure, and isolation scoring.
 */
export function scoreCandidateMove(
  board: BoardState,
  placements: readonly PlacementMove[],
  boardMetrics: BoardMetrics,
  cellMetricsByIndex: ReadonlyMap<number, CellMetrics>,
  weights: HeuristicWeights,
  rng?: RngFn,
  existingPositions?: Partial<Record<string, CellCoord[]>>,
): CandidateMove {
  const positions = existingPositions ?? getPiecePositionsByColor(board);
  let newColorCountRaw = 0;
  let score = 0;

  for (let i = 0; i < placements.length; i += 1) {
    const move = placements[i];
    const idx = toCellIndex(board.width, move);
    const cell = cellMetricsByIndex.get(idx);

    const existing = positions[move.color];
    const isCompleting = existing !== undefined && existing.length === 1;
    if (!isCompleting) {
      newColorCountRaw += 1;
    }

    if (cell) {
      score += cell.centrality * weights.centrality;
      score += cell.corridorScore * weights.corridor;

      // Prefer healthy mobility (emptyDegree >= 2) while avoiding dead-ends unless tactical
      if (cell.emptyDegree === 1) {
        score -= 8;
      } else if (cell.emptyDegree >= 3) {
        score += 4;
      }

      // Contest fixed piece lanes slightly (distances 2..3)
      if (cell.nearestFixedDist >= 2 && cell.nearestFixedDist <= 3) {
        score += weights.corridor * 0.25;
      }

      // Avoid crowding existing pieces unnecessarily when introducing a brand-new color
      if (!isCompleting && cell.nearestPieceDist >= 2 && cell.nearestPieceDist <= 4) {
        score += weights.spread * 0.4;
      }
    }

    // Distance pressure when completing an unpaired color
    if (isCompleting && existing && existing.length === 1) {
      const dist = manhattan(existing[0], move);
      if (dist >= 5 && dist <= 9) {
        score += weights.distancePressure;
      } else if (dist >= 3 && dist <= 4) {
        score += weights.distancePressure * 0.55;
      } else if (dist === 1 && cell && cell.emptyDegree >= 2) {
        // Adjacent pair forces a >= 6-cell detour loop
        score += weights.distancePressure * 0.6;
      } else if (dist > 9) {
        score += weights.distancePressure * 0.45;
      }
    }
  }

  // Spread between the two placed pieces on a 2-piece turn
  if (placements.length === 2) {
    const pairDist = manhattan(placements[0], placements[1]);
    if (pairDist >= 3 && pairDist <= 7) {
      score += weights.spread;
    } else if (pairDist === 1) {
      score -= weights.spread * 0.35;
    }
  }

  const newColorCount = Math.min(2, newColorCountRaw) as 0 | 1 | 2;
  const postSlack = boardMetrics.slack - newColorCount * 6;

  if (postSlack < 0) {
    score -= weights.overCapacityPenalty + Math.abs(postSlack) * 20;
  } else if (placements.length === 2) {
    if (boardMetrics.slack >= 18) {
      if (newColorCount === 2) {
        score += weights.spacePressure * 0.9;
      } else if (newColorCount === 1) {
        score += weights.spacePressure * 0.45;
      }
    } else if (boardMetrics.slack >= 6) {
      if (newColorCount === 1) {
        score += weights.spacePressure;
      } else if (newColorCount === 2 && postSlack >= 0) {
        score += weights.spacePressure * 0.7;
      } else if (newColorCount === 0) {
        score += weights.spacePressure * 0.4;
      }
    } else {
      // Tight slack [0..5]: completing 2 pairs is the only way to preserve slack >= 0
      if (newColorCount === 0) {
        score += weights.spacePressure * 1.4;
      }
    }
  }

  if (causesLocalBoxIn(board, placements)) {
    score -= weights.isolationPenalty;
  }

  if (rng && weights.noiseAmplitude > 0) {
    score += (rng() * 2 - 1) * weights.noiseAmplitude;
  }

  return {
    placements: placements.map((m) => ({ color: m.color, r: m.r, c: m.c })),
    score,
    postSlack,
    newColorCount,
  };
}

/**
 * Deterministic legal fallback: finds the first engine-valid placement move on `board`,
 * or `null` if `canPlace(board, requiredCount)` is false.
 */
export function findFirstLegalPlacement(
  board: BoardState,
  requiredCount: 1 | 2,
): PlacementMove[] | null {
  if (!canPlace(board, requiredCount)) {
    return null;
  }
  const availableColors = getAvailablePoolColors(board);
  const emptyCells = getEmptyPlayableCells(board);
  if (availableColors.length < requiredCount || emptyCells.length < requiredCount) {
    return null;
  }

  if (requiredCount === 1) {
    const move: PlacementMove[] = [
      { color: availableColors[0], r: emptyCells[0].r, c: emptyCells[0].c },
    ];
    return validatePlacement(board, move, 1).ok ? move : null;
  }

  const move: PlacementMove[] = [
    { color: availableColors[0], r: emptyCells[0].r, c: emptyCells[0].c },
    { color: availableColors[1], r: emptyCells[1].r, c: emptyCells[1].c },
  ];
  return validatePlacement(board, move, 2).ok ? move : null;
}

function buildCellShortlist(
  allCells: readonly CellMetrics[],
  shortlistSize: number,
  rng: RngFn,
): CellMetrics[] {
  const nonZero = allCells.filter((cell) => cell.emptyDegree >= 1);
  const pool = nonZero.length >= 2 ? nonZero : allCells.slice();
  if (pool.length <= shortlistSize) {
    return pool.slice();
  }

  const picked = new Map<number, CellMetrics>();

  // 1. Top strategic corridor + centrality cells with spatial spacing (manhattan >= 2)
  //    so a single small central pocket (like an 8-cell inner ring) cannot take every slot.
  const strategic = pool.slice().sort((a, b) => {
    const sa =
      0.55 * a.corridorScore + 0.45 * a.centrality + (a.emptyDegree >= 2 ? 0.15 : 0);
    const sb =
      0.55 * b.corridorScore + 0.45 * b.centrality + (b.emptyDegree >= 2 ? 0.15 : 0);
    return sb - sa;
  });
  const strategicQuota = Math.ceil(shortlistSize * 0.4);
  for (let i = 0; i < strategic.length && picked.size < strategicQuota; i += 1) {
    const cand = strategic[i];
    let tooClose = false;
    for (const existing of picked.values()) {
      if (manhattan(existing.coord, cand.coord) < 2) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      picked.set(cand.index, cand);
    }
  }

  // 2. Tactical contest cells near existing pieces (distance 2..4, emptyDegree >= 2)
  const contest = pool
    .filter((c) => !picked.has(c.index) && c.emptyDegree >= 2 && c.nearestPieceDist <= 4)
    .sort((a, b) => {
      const sa =
        (a.nearestPieceDist >= 2 && a.nearestPieceDist <= 4 ? 1 : 0.3) +
        a.corridorScore * 0.5;
      const sb =
        (b.nearestPieceDist >= 2 && b.nearestPieceDist <= 4 ? 1 : 0.3) +
        b.corridorScore * 0.5;
      return sb - sa;
    });
  const contestTarget = Math.min(shortlistSize, picked.size + Math.ceil(shortlistSize * 0.25));
  for (let i = 0; i < contest.length && picked.size < contestTarget; i += 1) {
    picked.set(contest[i].index, contest[i]);
  }

  // 3. Farthest-point spread + seeded random sample from remaining cells so outer regions
  //    always appear in the shortlist alongside central chokepoints.
  const remaining = pool.filter((c) => !picked.has(c.index));
  const spreadTarget = Math.min(shortlistSize, picked.size + Math.ceil(shortlistSize * 0.2));
  while (picked.size < spreadTarget && remaining.length > 0) {
    let bestIdx = 0;
    let bestMinDist = -1;
    for (let i = 0; i < remaining.length; i += 1) {
      let minDist = Infinity;
      for (const existing of picked.values()) {
        const d = manhattan(existing.coord, remaining[i].coord);
        if (d < minDist) {
          minDist = d;
        }
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    picked.set(chosen.index, chosen);
  }

  while (picked.size < shortlistSize && remaining.length > 0) {
    const idx = Math.floor(rng() * remaining.length);
    const chosen = remaining.splice(idx, 1)[0];
    picked.set(chosen.index, chosen);
  }

  return Array.from(picked.values());
}

/**
 * Generates up to `maxCandidates` engine-valid candidate placement moves sorted by
 * heuristic score descending, exploiting unused-color isomorphism for speed.
 */
export function generateCandidateMoves(
  board: BoardState,
  requiredCount: 1 | 2,
  options?: CandidateGenerationOptions,
): CandidateMove[] {
  if (!canPlace(board, requiredCount)) {
    return [];
  }

  const maxCandidates = Math.max(1, options?.maxCandidates ?? 20);
  const cellShortlistSize = Math.max(4, options?.cellShortlistSize ?? 16);
  const rng = options?.rng ?? Math.random;
  const weights: HeuristicWeights = {
    ...DEFAULT_HEURISTIC_WEIGHTS,
    ...options?.weights,
  };

  const boardMetrics = computeBoardMetrics(board);
  const allCellMetrics = computeCellMetricsMap(board);
  const cellMetricsByIndex = new Map<number, CellMetrics>();
  for (let i = 0; i < allCellMetrics.length; i += 1) {
    cellMetricsByIndex.set(allCellMetrics[i].index, allCellMetrics[i]);
  }

  const positionsByColor = getPiecePositionsByColor(board);
  const unusedColors: PoolColor[] = [];
  const unpairedColors: PoolColor[] = [];

  for (const color of POOL_COLORS) {
    const rem = board.poolRemaining[color];
    if (rem === 2) {
      unusedColors.push(color);
    } else if (rem === 1) {
      unpairedColors.push(color);
    }
  }

  const shortlist = buildCellShortlist(allCellMetrics, cellShortlistSize, rng);
  const candidates: CandidateMove[] = [];

  if (requiredCount === 1) {
    const chosenColor: PoolColor =
      unusedColors.length > 0
        ? weights.noiseAmplitude >= 8
          ? unusedColors[Math.floor(rng() * unusedColors.length)]
          : unusedColors[0]
        : unpairedColors[0];

    for (let i = 0; i < shortlist.length; i += 1) {
      const cell = shortlist[i];
      const placements: PlacementMove[] = [
        { color: chosenColor, r: cell.coord.r, c: cell.coord.c },
      ];
      if (validatePlacement(board, placements, 1).ok) {
        candidates.push(
          scoreCandidateMove(
            board,
            placements,
            boardMetrics,
            cellMetricsByIndex,
            weights,
            rng,
            positionsByColor,
          ),
        );
      }
    }
  } else {
    // Prioritize unpaired colors that are tighter / more central
    const rankedUnpaired = unpairedColors.slice().sort((a, b) => {
      const posA = positionsByColor[a]?.[0];
      const posB = positionsByColor[b]?.[0];
      const degA = posA
        ? getOrthogonalNeighbors(board, posA).filter((n) => board.cells[n.r][n.c] === '.').length
        : 4;
      const degB = posB
        ? getOrthogonalNeighbors(board, posB).filter((n) => board.cells[n.r][n.c] === '.').length
        : 4;
      return degA - degB;
    });

    const topUnpaired = rankedUnpaired.slice(0, 6);

    // Bucket 1: new + new (1 canonical color pair, unordered cell pairs i < j)
    if (unusedColors.length >= 2) {
      const c1 = unusedColors[0];
      const c2 = unusedColors[1];
      for (let i = 0; i < shortlist.length; i += 1) {
        const a = shortlist[i].coord;
        for (let j = i + 1; j < shortlist.length; j += 1) {
          const b = shortlist[j].coord;
          const placements: PlacementMove[] = [
            { color: c1, r: a.r, c: a.c },
            { color: c2, r: b.r, c: b.c },
          ];
          if (validatePlacement(board, placements, 2).ok) {
            candidates.push(
              scoreCandidateMove(
                board,
                placements,
                boardMetrics,
                cellMetricsByIndex,
                weights,
                rng,
                positionsByColor,
              ),
            );
          }
        }
      }
    }

    // Bucket 2: complete + new (up to 6 unpaired colors x canonical unused[0])
    if (topUnpaired.length >= 1 && unusedColors.length >= 1) {
      const newColor = unusedColors[0];
      const pairCells = shortlist.slice(0, Math.min(shortlist.length, 10));
      for (let uIdx = 0; uIdx < topUnpaired.length; uIdx += 1) {
        const compColor = topUnpaired[uIdx];
        for (let i = 0; i < pairCells.length; i += 1) {
          const a = pairCells[i].coord;
          for (let j = 0; j < pairCells.length; j += 1) {
            if (i === j) {
              continue;
            }
            const b = pairCells[j].coord;
            const placements: PlacementMove[] = [
              { color: compColor, r: a.r, c: a.c },
              { color: newColor, r: b.r, c: b.c },
            ];
            if (validatePlacement(board, placements, 2).ok) {
              candidates.push(
                scoreCandidateMove(
                  board,
                  placements,
                  boardMetrics,
                  cellMetricsByIndex,
                  weights,
                  rng,
                  positionsByColor,
                ),
              );
            }
          }
        }
      }
    }

    // Bucket 3: complete + complete (up to 8 distinct pairs of unpaired colors)
    if (topUnpaired.length >= 2) {
      const pairCells = shortlist.slice(0, Math.min(shortlist.length, 9));
      let colorPairsTried = 0;
      for (let u1 = 0; u1 < topUnpaired.length && colorPairsTried < 8; u1 += 1) {
        for (let u2 = u1 + 1; u2 < topUnpaired.length && colorPairsTried < 8; u2 += 1) {
          colorPairsTried += 1;
          const c1 = topUnpaired[u1];
          const c2 = topUnpaired[u2];
          for (let i = 0; i < pairCells.length; i += 1) {
            const a = pairCells[i].coord;
            for (let j = 0; j < pairCells.length; j += 1) {
              if (i === j) {
                continue;
              }
              const b = pairCells[j].coord;
              const placements: PlacementMove[] = [
                { color: c1, r: a.r, c: a.c },
                { color: c2, r: b.r, c: b.c },
              ];
              if (validatePlacement(board, placements, 2).ok) {
                candidates.push(
                  scoreCandidateMove(
                    board,
                    placements,
                    boardMetrics,
                    cellMetricsByIndex,
                    weights,
                    rng,
                    positionsByColor,
                  ),
                );
              }
            }
          }
        }
      }
    }
  }

  if (candidates.length === 0) {
    const fallback = findFirstLegalPlacement(board, requiredCount);
    if (fallback) {
      candidates.push(
        scoreCandidateMove(
          board,
          fallback,
          boardMetrics,
          cellMetricsByIndex,
          weights,
          rng,
          positionsByColor,
        ),
      );
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length <= maxCandidates) {
    return candidates;
  }

  // Enforce light per-cell diversity so a single tight pocket cannot monopolize all candidates
  const maxPerCell = Math.max(3, Math.ceil(maxCandidates / 3));
  const cellUseCount = new Map<number, number>();
  const diverse: CandidateMove[] = [];
  const overflow: CandidateMove[] = [];

  for (let i = 0; i < candidates.length && diverse.length < maxCandidates; i += 1) {
    const cand = candidates[i];
    let saturated = false;
    for (let k = 0; k < cand.placements.length; k += 1) {
      const idx = toCellIndex(board.width, cand.placements[k]);
      if ((cellUseCount.get(idx) ?? 0) >= maxPerCell) {
        saturated = true;
        break;
      }
    }
    if (saturated) {
      overflow.push(cand);
    } else {
      diverse.push(cand);
      for (let k = 0; k < cand.placements.length; k += 1) {
        const idx = toCellIndex(board.width, cand.placements[k]);
        cellUseCount.set(idx, (cellUseCount.get(idx) ?? 0) + 1);
      }
    }
  }

  for (let i = 0; i < overflow.length && diverse.length < maxCandidates; i += 1) {
    diverse.push(overflow[i]);
  }

  return diverse;
}

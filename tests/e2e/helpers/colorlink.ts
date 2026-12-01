import { expect, type Locator, type Page } from '@playwright/test';

export type E2EPlayerId = 0 | 1;
export type E2EGameMode = 'ai' | 'local';
export type E2EAiDifficulty = 'easy' | 'normal' | 'hard';
export type E2EMatchFormat = 'bo5' | 'single';
export type E2ETimerPreset = 'unlimited' | 'fast' | 'official';
export type E2ELocale = 'ko' | 'en';
export type E2EPhase =
  | 'lobby'
  | 'coin-toss'
  | 'order-choice'
  | 'place'
  | 'prove'
  | 'round-end'
  | 'match-end';

export interface E2EGridCoord {
  r: number;
  c: number;
}

export type E2ECellType = 'empty' | 'wall' | 'piece';

export interface E2ECellSnapshot {
  r: number;
  c: number;
  type: E2ECellType;
  color: string | null;
  fixed: boolean;
  staged: boolean;
  pathColor: string | null;
}

export interface E2EBoardSnapshot {
  width: number;
  height: number;
  cells: E2ECellSnapshot[][];
  flat: E2ECellSnapshot[];
  emptyCells: E2ECellSnapshot[];
  wallCells: E2ECellSnapshot[];
  piecesByColor: Record<string, E2ECellSnapshot[]>;
  fixedColors: string[];
  pairedColors: string[];
  unpairedColors: string[];
}

export interface E2ELobbyConfig {
  mode?: E2EGameMode;
  difficulty?: E2EAiDifficulty;
  format?: E2EMatchFormat;
  timerPreset?: E2ETimerPreset;
  boardId?: string;
}

export interface E2EProofChecklistEntry {
  color: string;
  valid: boolean;
  length: number;
}

export interface E2EProofSolution {
  paths: Record<string, E2EGridCoord[]>;
  partners: Record<string, E2EGridCoord>;
}

export interface E2EAdjacentDetourCandidate {
  p1: E2EGridCoord;
  p2: E2EGridCoord;
  detourPath: E2EGridCoord[];
}

export interface E2ETimerState {
  mode: string;
  text: string;
  seconds: number | null;
}

export interface E2EWallAdjacentCandidate {
  emptyCell: E2EGridCoord;
  wallCell: E2EGridCoord;
  beyondCell: E2EGridCoord | null;
}

export const POOL_COLORS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N',
] as const;

export const FIXED_COLORS = ['X', 'Y', 'Z'] as const;

export const CAMPAIGN_BOARD_IDS = [
  'campaign-r1',
  'campaign-r2',
  'campaign-r3',
  'campaign-r4',
  'campaign-r5',
] as const;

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

export const ALL_BOARD_IDS = [...CAMPAIGN_BOARD_IDS, ...TACTICAL_BOARD_IDS] as const;

export const MIN_PATH_LENGTH = 6;

const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export function coordKey(c: E2EGridCoord): string {
  return `${c.r},${c.c}`;
}

export function manhattan(a: E2EGridCoord, b: E2EGridCoord): number {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
}

export function getNeighbors(grid: E2EBoardSnapshot, c: E2EGridCoord): E2EGridCoord[] {
  const result: E2EGridCoord[] = [];
  for (const [dr, dc] of ORTHO_DIRS) {
    const nr = c.r + dr;
    const nc = c.c + dc;
    if (nr >= 0 && nr < grid.height && nc >= 0 && nc < grid.width) {
      result.push({ r: nr, c: nc });
    }
  }
  return result;
}

function emptyDegree(grid: E2EBoardSnapshot, c: E2EGridCoord, exclude?: Set<string>): number {
  let deg = 0;
  for (const nb of getNeighbors(grid, c)) {
    const cell = grid.cells[nb.r]?.[nb.c];
    if (cell && cell.type === 'empty' && !exclude?.has(coordKey(nb))) {
      deg += 1;
    }
  }
  return deg;
}

export function findEmptyCells(
  grid: E2EBoardSnapshot,
  count: number,
  exclude?: Set<string>,
): E2EGridCoord[] {
  const candidates = grid.emptyCells
    .filter((cell) => !exclude?.has(coordKey(cell)))
    .map((cell) => ({
      r: cell.r,
      c: cell.c,
      deg: emptyDegree(grid, cell, exclude),
    }));

  candidates.sort((a, b) => {
    if (b.deg !== a.deg) return b.deg - a.deg;
    if (a.r !== b.r) return a.r - b.r;
    return a.c - b.c;
  });

  return candidates.slice(0, count).map(({ r, c }) => ({ r, c }));
}

export function findWallAdjacentEmpty(grid: E2EBoardSnapshot): E2EWallAdjacentCandidate | null {
  for (const wall of grid.wallCells) {
    for (const [dr, dc] of ORTHO_DIRS) {
      const er = wall.r + dr;
      const ec = wall.c + dc;
      if (er < 0 || er >= grid.height || ec < 0 || ec >= grid.width) continue;
      const emptyCell = grid.cells[er]?.[ec];
      if (!emptyCell || emptyCell.type !== 'empty') continue;
      const br = wall.r - dr;
      const bc = wall.c - dc;
      const beyondCell =
        br >= 0 && br < grid.height && bc >= 0 && bc < grid.width
          ? { r: br, c: bc }
          : null;
      return {
        emptyCell: { r: er, c: ec },
        wallCell: { r: wall.r, c: wall.c },
        beyondCell,
      };
    }
  }
  return null;
}

export function findStraightEmptyRun(
  grid: E2EBoardSnapshot,
  length: number,
  orientation: 'horizontal' | 'vertical' = 'horizontal',
  exclude?: Set<string>,
): E2EGridCoord[] | null {
  if (orientation === 'horizontal') {
    for (let r = 0; r < grid.height; r += 1) {
      for (let c = 0; c <= grid.width - length; c += 1) {
        const run: E2EGridCoord[] = [];
        let ok = true;
        for (let i = 0; i < length; i += 1) {
          const cell = grid.cells[r]?.[c + i];
          if (!cell || cell.type !== 'empty' || exclude?.has(coordKey(cell))) {
            ok = false;
            break;
          }
          run.push({ r, c: c + i });
        }
        if (ok) return run;
      }
    }
    return null;
  }

  for (let c = 0; c < grid.width; c += 1) {
    for (let r = 0; r <= grid.height - length; r += 1) {
      const run: E2EGridCoord[] = [];
      let ok = true;
      for (let i = 0; i < length; i += 1) {
        const cell = grid.cells[r + i]?.[c];
        if (!cell || cell.type !== 'empty' || exclude?.has(coordKey(cell))) {
          ok = false;
          break;
        }
        run.push({ r: r + i, c });
      }
      if (ok) return run;
    }
  }
  return null;
}

export function findAdjacentEmptyWithDetourSpace(
  grid: E2EBoardSnapshot,
  exclude?: Set<string>,
): E2EAdjacentDetourCandidate | null {
  const isFree = (r: number, c: number): boolean => {
    const cell = grid.cells[r]?.[c];
    return Boolean(cell && cell.type === 'empty' && !exclude?.has(`${r},${c}`));
  };

  // Prefer 3 rows x 2 cols U-turn block: (r,c)->(r+1,c)->(r+2,c)->(r+2,c+1)->(r+1,c+1)->(r,c+1)
  for (let r = 0; r <= grid.height - 3; r += 1) {
    for (let c = 0; c <= grid.width - 2; c += 1) {
      if (
        isFree(r, c) &&
        isFree(r + 1, c) &&
        isFree(r + 2, c) &&
        isFree(r + 2, c + 1) &&
        isFree(r + 1, c + 1) &&
        isFree(r, c + 1)
      ) {
        return {
          p1: { r, c },
          p2: { r, c: c + 1 },
          detourPath: [
            { r, c },
            { r: r + 1, c },
            { r: r + 2, c },
            { r: r + 2, c: c + 1 },
            { r: r + 1, c: c + 1 },
            { r, c: c + 1 },
          ],
        };
      }
    }
  }

  // Fallback: 2 rows x 3 cols U-turn block
  for (let r = 0; r <= grid.height - 2; r += 1) {
    for (let c = 0; c <= grid.width - 3; c += 1) {
      if (
        isFree(r, c) &&
        isFree(r, c + 1) &&
        isFree(r, c + 2) &&
        isFree(r + 1, c + 2) &&
        isFree(r + 1, c + 1) &&
        isFree(r + 1, c)
      ) {
        return {
          p1: { r, c },
          p2: { r: r + 1, c },
          detourPath: [
            { r, c },
            { r, c: c + 1 },
            { r, c: c + 2 },
            { r: r + 1, c: c + 2 },
            { r: r + 1, c: c + 1 },
            { r: r + 1, c },
          ],
        };
      }
    }
  }

  // General bounded DFS fallback on irregular boards
  const blocked = new Set<string>(exclude ?? []);
  for (const cell of grid.emptyCells) {
    if (blocked.has(coordKey(cell))) continue;
    for (const nb of getNeighbors(grid, cell)) {
      const nbCell = grid.cells[nb.r]?.[nb.c];
      if (!nbCell || nbCell.type !== 'empty' || blocked.has(coordKey(nb))) continue;
      const detour = findSimplePathBetween(grid, cell, nb, blocked, MIN_PATH_LENGTH, 10, 5_000);
      if (detour && detour.length >= MIN_PATH_LENGTH) {
        return { p1: { r: cell.r, c: cell.c }, p2: nb, detourPath: detour };
      }
    }
  }

  return null;
}

function bfsShortestPath(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  end: E2EGridCoord,
  blocked: Set<string>,
): E2EGridCoord[] | null {
  const w = grid.width;
  const h = grid.height;
  const startIdx = start.r * w + start.c;
  const endIdx = end.r * w + end.c;
  if (startIdx === endIdx) return null;

  const total = w * h;
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);

  visited[startIdx] = 1;
  queue[0] = startIdx;
  let head = 0;
  let tail = 1;

  while (head < tail) {
    const currIdx = queue[head];
    head += 1;
    const cr = Math.floor(currIdx / w);
    const cc = currIdx % w;

    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = cr + dr;
      const nc = cc + dc;
      if (nr < 0 || nr >= h || nc < 0 || nc >= w) continue;
      const nIdx = nr * w + nc;
      if (visited[nIdx]) continue;
      if (nIdx === endIdx) {
        parent[endIdx] = currIdx;
        const path: E2EGridCoord[] = [];
        let trace = endIdx;
        while (trace !== -1) {
          path.push({ r: Math.floor(trace / w), c: trace % w });
          trace = parent[trace];
        }
        path.reverse();
        return path;
      }
      const cell = grid.cells[nr]?.[nc];
      if (!cell || cell.type !== 'empty' || blocked.has(`${nr},${nc}`)) continue;
      visited[nIdx] = 1;
      parent[nIdx] = currIdx;
      queue[tail] = nIdx;
      tail += 1;
    }
  }

  return null;
}

function findWeightedSimplePath(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  end: E2EGridCoord,
  blocked: Set<string>,
  penalties: Map<string, number>,
): E2EGridCoord[] | null {
  const w = grid.width;
  const h = grid.height;
  const total = w * h;
  const startIdx = start.r * w + start.c;
  const endIdx = end.r * w + end.c;
  if (startIdx === endIdx) return null;

  const dist = new Float64Array(total).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(total).fill(-1);
  const settled = new Uint8Array(total);
  dist[startIdx] = 0;

  for (let iter = 0; iter < total; iter += 1) {
    let bestIdx = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < total; i += 1) {
      if (!settled[i] && dist[i] < bestDist) {
        bestDist = dist[i];
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    if (bestIdx === endIdx) {
      const path: E2EGridCoord[] = [];
      let trace = endIdx;
      while (trace !== -1) {
        path.push({ r: Math.floor(trace / w), c: trace % w });
        trace = parent[trace];
      }
      path.reverse();
      return path;
    }
    settled[bestIdx] = 1;

    const cr = Math.floor(bestIdx / w);
    const cc = bestIdx % w;
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = cr + dr;
      const nc = cc + dc;
      if (nr < 0 || nr >= h || nc < 0 || nc >= w) continue;
      const nIdx = nr * w + nc;
      if (settled[nIdx]) continue;
      if (nIdx !== endIdx) {
        const cell = grid.cells[nr]?.[nc];
        if (!cell || cell.type !== 'empty' || blocked.has(`${nr},${nc}`)) continue;
      }
      const pen = nIdx === endIdx ? 0 : (penalties.get(`${nr},${nc}`) ?? 0);
      const nextDist = bestDist + 1 + pen * 6;
      if (nextDist < dist[nIdx]) {
        dist[nIdx] = nextDist;
        parent[nIdx] = bestIdx;
      }
    }
  }

  return null;
}

export function findSimplePathBetween(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  end: E2EGridCoord,
  blocked: Set<string>,
  minLen = MIN_PATH_LENGTH,
  maxLen?: number,
  maxNodes = 12_000,
  penalties?: Map<string, number>,
  deadlineMs?: number,
): E2EGridCoord[] | null {
  if (deadlineMs !== undefined && Date.now() > deadlineMs) return null;

  const bfsPath = bfsShortestPath(grid, start, end, blocked);
  if (!bfsPath) return null;

  const bfsDist = bfsPath.length;
  const resolvedMaxLen =
    maxLen ?? Math.min(grid.width * grid.height, Math.max(48, bfsDist + 8));
  if (bfsDist > resolvedMaxLen) return null;

  if (bfsDist >= minLen) {
    if (!penalties || penalties.size === 0) {
      return bfsPath;
    }
    const weighted = findWeightedSimplePath(grid, start, end, blocked, penalties);
    if (weighted && weighted.length >= minLen && weighted.length <= resolvedMaxLen) {
      return weighted;
    }
  }

  // Keep DFS detour upper bound tight so close-endpoint detours never blow up exponentially
  const dfsMaxLen = Math.min(resolvedMaxLen, Math.max(minLen + 8, bfsDist + 8));
  const startKey = coordKey(start);
  const endKey = coordKey(end);
  const visited = new Set<string>([startKey]);
  const path: E2EGridCoord[] = [start];
  let nodes = 0;

  const dfs = (curr: E2EGridCoord): boolean => {
    nodes += 1;
    if (nodes > maxNodes) return false;
    if ((nodes & 255) === 0 && deadlineMs !== undefined && Date.now() > deadlineMs) return false;
    if (path.length >= dfsMaxLen) return false;

    const candidates: Array<{ nb: E2EGridCoord; key: string; score: number }> = [];
    for (const nb of getNeighbors(grid, curr)) {
      const k = coordKey(nb);
      if (visited.has(k)) continue;
      if (k === endKey) {
        if (path.length + 1 >= minLen) {
          path.push(nb);
          return true;
        }
        continue;
      }
      if (blocked.has(k)) continue;
      const cell = grid.cells[nb.r]?.[nb.c];
      if (!cell || cell.type !== 'empty') continue;

      const dist = manhattan(nb, end);
      if (path.length + 1 + dist > dfsMaxLen) continue;

      const remainingMin = minLen - (path.length + 1);
      const pen = penalties?.get(k) ?? 0;
      const score =
        remainingMin > dist
          ? (remainingMin - dist) * 2 - dist + pen * 5
          : dist + pen * 5;
      candidates.push({ nb, key: k, score });
    }

    candidates.sort((a, b) => a.score - b.score);

    for (const item of candidates) {
      visited.add(item.key);
      path.push(item.nb);
      if (dfs(item.nb)) return true;
      path.pop();
      visited.delete(item.key);
    }

    return false;
  };

  return dfs(start) ? path : null;
}

export function findShortPathBetween(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  end: E2EGridCoord,
  blocked?: Set<string>,
  maxLen = MIN_PATH_LENGTH - 1,
): E2EGridCoord[] | null {
  const startKey = coordKey(start);
  const endKey = coordKey(end);
  const queue: E2EGridCoord[][] = [[start]];
  const visited = new Set<string>([startKey]);

  while (queue.length > 0) {
    const currentPath = queue.shift();
    if (!currentPath) break;
    const tip = currentPath[currentPath.length - 1];
    if (!tip) continue;
    if (currentPath.length >= maxLen) continue;

    for (const nb of getNeighbors(grid, tip)) {
      const k = coordKey(nb);
      if (visited.has(k)) continue;
      if (k === endKey) {
        const found = [...currentPath, nb];
        if (found.length <= maxLen) return found;
        continue;
      }
      if (blocked?.has(k)) continue;
      const cell = grid.cells[nb.r]?.[nb.c];
      if (!cell || cell.type !== 'empty') continue;
      visited.add(k);
      queue.push([...currentPath, nb]);
    }
  }

  return null;
}

export function findUnpairedPath(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  blocked: Set<string>,
  length = MIN_PATH_LENGTH,
  penalties?: Map<string, number>,
  deadlineMs?: number,
): { partnerCell: E2EGridCoord; path: E2EGridCoord[] } | null {
  if (deadlineMs !== undefined && Date.now() > deadlineMs) return null;

  const startKey = coordKey(start);
  const visited = new Set<string>([startKey]);
  const path: E2EGridCoord[] = [start];
  let nodes = 0;

  const dfs = (curr: E2EGridCoord): boolean => {
    nodes += 1;
    if (nodes > 8_000) return false;
    if ((nodes & 255) === 0 && deadlineMs !== undefined && Date.now() > deadlineMs) return false;
    if (path.length === length) return true;

    const candidates: Array<{ nb: E2EGridCoord; key: string; score: number }> = [];
    for (const nb of getNeighbors(grid, curr)) {
      const k = coordKey(nb);
      if (visited.has(k) || blocked.has(k)) continue;
      const cell = grid.cells[nb.r]?.[nb.c];
      if (!cell || cell.type !== 'empty') continue;
      const deg = emptyDegree(grid, nb, blocked);
      const pen = penalties?.get(k) ?? 0;
      candidates.push({ nb, key: k, score: deg + pen * 6 });
    }

    candidates.sort((a, b) => a.score - b.score);

    for (const item of candidates) {
      visited.add(item.key);
      path.push(item.nb);
      if (dfs(item.nb)) return true;
      path.pop();
      visited.delete(item.key);
    }

    return false;
  };

  if (!dfs(start)) return null;
  const partnerCell = path[path.length - 1];
  if (!partnerCell) return null;
  return { partnerCell, path };
}

export function findShortUnpairedPath(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  blocked: Set<string> = new Set<string>(),
  length = 4,
): { partnerCell: E2EGridCoord; path: E2EGridCoord[] } | null {
  return findUnpairedPath(grid, start, blocked, Math.min(length, MIN_PATH_LENGTH - 1));
}

function generateDiversePairedPaths(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  end: E2EGridCoord,
  blocked: Set<string>,
  minLen: number,
  maxCandidates: number,
  deadlineMs?: number,
): E2EGridCoord[][] {
  const bfsPath = bfsShortestPath(grid, start, end, blocked);
  if (!bfsPath) return [];

  const dynamicMaxLen = Math.min(grid.width * grid.height, Math.max(48, bfsPath.length + 8));
  const paths: E2EGridCoord[][] = [];
  const seenSignatures = new Set<string>();
  const penalties = new Map<string, number>();

  for (let attempt = 0; attempt < maxCandidates * 2 && paths.length < maxCandidates; attempt += 1) {
    if (deadlineMs !== undefined && Date.now() > deadlineMs) break;
    const found = findSimplePathBetween(
      grid,
      start,
      end,
      blocked,
      minLen,
      dynamicMaxLen,
      6_000,
      penalties,
      deadlineMs,
    );
    if (!found) break;

    const sig = found.map(coordKey).join('|');
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      paths.push(found);
    }

    for (let i = 1; i < found.length - 1; i += 1) {
      const k = coordKey(found[i]);
      penalties.set(k, (penalties.get(k) ?? 0) + 1);
    }
  }

  return paths;
}

function generateDiverseUnpairedPaths(
  grid: E2EBoardSnapshot,
  start: E2EGridCoord,
  blocked: Set<string>,
  length: number,
  maxCandidates: number,
  deadlineMs?: number,
): E2EGridCoord[][] {
  const paths: E2EGridCoord[][] = [];
  const seenSignatures = new Set<string>();
  const penalties = new Map<string, number>();

  for (let attempt = 0; attempt < maxCandidates * 2 && paths.length < maxCandidates; attempt += 1) {
    if (deadlineMs !== undefined && Date.now() > deadlineMs) break;
    const res = findUnpairedPath(grid, start, blocked, length, penalties, deadlineMs);
    if (!res) break;

    const sig = res.path.map(coordKey).join('|');
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      paths.push(res.path);
    }

    for (let i = 1; i < res.path.length; i += 1) {
      const k = coordKey(res.path[i]);
      penalties.set(k, (penalties.get(k) ?? 0) + 1);
    }
  }

  return paths;
}

export function findMultiPairProof(
  grid: E2EBoardSnapshot,
  minLen = MIN_PATH_LENGTH,
  maxTimeMs = 1_500,
): E2EProofSolution | null {
  const activeColors = Object.keys(grid.piecesByColor);
  if (activeColors.length === 0) {
    return { paths: {}, partners: {} };
  }

  const playableCells = grid.flat.length - grid.wallCells.length;
  if (activeColors.length * minLen > playableCells) {
    return null;
  }

  const deadlineMs = Date.now() + maxTimeMs;

  const paired = grid.pairedColors.slice().sort((a, b) => {
    const pa = grid.piecesByColor[a];
    const pb = grid.piecesByColor[b];
    const da = pa && pa.length === 2 ? manhattan(pa[0], pa[1]) : 99;
    const db = pb && pb.length === 2 ? manhattan(pb[0], pb[1]) : 99;
    return da - db;
  });

  const unpaired = grid.unpairedColors.slice().sort();
  const orderedColors = [...paired, ...unpaired];

  const baseBlocked = new Set<string>();
  for (const cell of grid.flat) {
    if (cell.type !== 'empty') {
      baseBlocked.add(coordKey(cell));
    }
  }

  for (const color of paired) {
    const pieces = grid.piecesByColor[color];
    if (!pieces || pieces.length !== 2 || !bfsShortestPath(grid, pieces[0], pieces[1], baseBlocked)) {
      return null;
    }
  }

  const solutionPaths: Record<string, E2EGridCoord[]> = {};
  const solutionPartners: Record<string, E2EGridCoord> = {};
  let backtrackSteps = 0;

  const solveIdx = (idx: number, used: Set<string>): boolean => {
    backtrackSteps += 1;
    if (backtrackSteps > 600) return false;
    if (Date.now() > deadlineMs) return false;
    if (idx >= orderedColors.length) return true;

    // Forward-check reachability of all remaining paired colors
    for (let rIdx = idx; rIdx < paired.length; rIdx += 1) {
      const remPieces = grid.piecesByColor[paired[rIdx]];
      if (
        !remPieces ||
        remPieces.length !== 2 ||
        !bfsShortestPath(grid, remPieces[0], remPieces[1], used)
      ) {
        return false;
      }
    }

    const color = orderedColors[idx];
    const pieces = grid.piecesByColor[color];
    if (!pieces || pieces.length === 0) return false;

    if (pieces.length === 2) {
      const candidates = generateDiversePairedPaths(
        grid,
        pieces[0],
        pieces[1],
        used,
        minLen,
        12,
        deadlineMs,
      );
      for (const candidate of candidates) {
        if (Date.now() > deadlineMs) return false;
        const addedKeys: string[] = [];
        for (let i = 1; i < candidate.length - 1; i += 1) {
          const k = coordKey(candidate[i]);
          used.add(k);
          addedKeys.push(k);
        }
        solutionPaths[color] = candidate;
        if (solveIdx(idx + 1, used)) return true;
        delete solutionPaths[color];
        for (const k of addedKeys) used.delete(k);
      }
      return false;
    }

    const candidates = generateDiverseUnpairedPaths(
      grid,
      pieces[0],
      used,
      minLen,
      12,
      deadlineMs,
    );
    for (const candidate of candidates) {
      if (Date.now() > deadlineMs) return false;
      const addedKeys: string[] = [];
      for (let i = 1; i < candidate.length; i += 1) {
        const k = coordKey(candidate[i]);
        used.add(k);
        addedKeys.push(k);
      }
      solutionPaths[color] = candidate;
      solutionPartners[color] = candidate[candidate.length - 1];
      if (solveIdx(idx + 1, used)) return true;
      delete solutionPaths[color];
      delete solutionPartners[color];
      for (const k of addedKeys) used.delete(k);
    }
    return false;
  };

  if (!solveIdx(0, baseBlocked)) return null;
  return { paths: solutionPaths, partners: solutionPartners };
}

export function cloneGridWithPlacements(
  grid: E2EBoardSnapshot,
  placements: Array<{ color: string; cell: E2EGridCoord }>,
): E2EBoardSnapshot {
  const cells: E2ECellSnapshot[][] = grid.cells.map((row) => row.map((c) => ({ ...c })));
  for (const { color, cell } of placements) {
    const target = cells[cell.r]?.[cell.c];
    if (target) {
      target.type = 'piece';
      target.color = color;
      target.fixed = false;
      target.staged = false;
    }
  }

  const flat: E2ECellSnapshot[] = [];
  const emptyCells: E2ECellSnapshot[] = [];
  const wallCells: E2ECellSnapshot[] = [];
  const piecesByColor: Record<string, E2ECellSnapshot[]> = {};
  const fixedColorsSet = new Set<string>();

  for (let r = 0; r < grid.height; r += 1) {
    for (let c = 0; c < grid.width; c += 1) {
      const item = cells[r][c];
      flat.push(item);
      if (item.type === 'empty') {
        emptyCells.push(item);
      } else if (item.type === 'wall') {
        wallCells.push(item);
      } else if (item.type === 'piece' && item.color) {
        if (!piecesByColor[item.color]) {
          piecesByColor[item.color] = [];
        }
        piecesByColor[item.color].push(item);
        if (item.fixed) {
          fixedColorsSet.add(item.color);
        }
      }
    }
  }

  const pairedColors: string[] = [];
  const unpairedColors: string[] = [];
  for (const [color, list] of Object.entries(piecesByColor)) {
    if (list.length === 2) pairedColors.push(color);
    else if (list.length === 1) unpairedColors.push(color);
  }

  return {
    width: grid.width,
    height: grid.height,
    cells,
    flat,
    emptyCells,
    wallCells,
    piecesByColor,
    fixedColors: Array.from(fixedColorsSet),
    pairedColors,
    unpairedColors,
  };
}

function sampleDistributedEmptyCells(grid: E2EBoardSnapshot, limit: number): E2EGridCoord[] {
  const all = grid.emptyCells.map((cell) => ({
    r: cell.r,
    c: cell.c,
    deg: emptyDegree(grid, cell),
  }));
  if (all.length <= limit) {
    all.sort((a, b) => (b.deg !== a.deg ? b.deg - a.deg : a.r !== b.r ? a.r - b.r : a.c - b.c));
    return all.map(({ r, c }) => ({ r, c }));
  }

  const buckets = new Map<string, Array<{ r: number; c: number; deg: number }>>();
  const rowBands = Math.min(4, grid.height);
  const colBands = Math.min(4, grid.width);
  for (const item of all) {
    const rb = Math.min(rowBands - 1, Math.floor((item.r * rowBands) / grid.height));
    const cb = Math.min(colBands - 1, Math.floor((item.c * colBands) / grid.width));
    const bk = `${rb},${cb}`;
    let list = buckets.get(bk);
    if (!list) {
      list = [];
      buckets.set(bk, list);
    }
    list.push(item);
  }

  const bucketKeys = Array.from(buckets.keys()).sort();
  for (const bk of bucketKeys) {
    const list = buckets.get(bk);
    if (list) {
      list.sort((a, b) => (b.deg !== a.deg ? b.deg - a.deg : a.r !== b.r ? a.r - b.r : a.c - b.c));
    }
  }

  const selected: E2EGridCoord[] = [];
  let round = 0;
  while (selected.length < limit) {
    let added = false;
    for (const bk of bucketKeys) {
      const list = buckets.get(bk);
      if (list && round < list.length) {
        const item = list[round];
        selected.push({ r: item.r, c: item.c });
        added = true;
        if (selected.length >= limit) break;
      }
    }
    if (!added) break;
    round += 1;
  }

  return selected;
}

export function pickProvableOpeningCell(
  grid: E2EBoardSnapshot,
  color = 'A',
): E2EGridCoord {
  const candidates = sampleDistributedEmptyCells(grid, Math.min(grid.emptyCells.length, 24));
  const outerDeadline = Date.now() + 2_000;
  for (const cell of candidates) {
    const remainingMs = outerDeadline - Date.now();
    if (remainingMs <= 0) break;
    const simulated = cloneGridWithPlacements(grid, [{ color, cell }]);
    if (findMultiPairProof(simulated, MIN_PATH_LENGTH, Math.min(200, remainingMs))) {
      return cell;
    }
  }
  const fallback = candidates[0];
  if (!fallback) {
    throw new Error('No empty cells available on board');
  }
  return fallback;
}

export function pickProvableStandardTurn(
  grid: E2EBoardSnapshot,
  availableColors: string[],
): Array<{ color: string; cell: E2EGridCoord }> {
  if (availableColors.length < 2) {
    throw new Error('Fewer than 2 available colors for standard turn');
  }

  const unpairedAvailable = availableColors.filter((c) => grid.unpairedColors.includes(c));
  const freshAvailable = availableColors.filter((c) => !grid.piecesByColor[c]);
  const orderedColors = [...unpairedAvailable, ...freshAvailable, ...availableColors];
  const uniqueColors = Array.from(new Set(orderedColors)).slice(0, 6);

  const colorPairs: Array<[string, string]> = [];
  for (let a = 0; a < uniqueColors.length; a += 1) {
    for (let b = a + 1; b < uniqueColors.length; b += 1) {
      colorPairs.push([uniqueColors[a], uniqueColors[b]]);
    }
  }

  const candidateCells = sampleDistributedEmptyCells(grid, Math.min(grid.emptyCells.length, 24));
  const outerDeadline = Date.now() + 2_000;

  for (const [c1, c2] of colorPairs) {
    for (let i = 0; i < candidateCells.length; i += 1) {
      for (let j = i + 1; j < candidateCells.length; j += 1) {
        const remainingMs = outerDeadline - Date.now();
        if (remainingMs <= 0) {
          return [
            { color: uniqueColors[0], cell: candidateCells[0] },
            { color: uniqueColors[1], cell: candidateCells[1] },
          ];
        }
        const moves = [
          { color: c1, cell: candidateCells[i] },
          { color: c2, cell: candidateCells[j] },
        ];
        const simulated = cloneGridWithPlacements(grid, moves);
        if (findMultiPairProof(simulated, MIN_PATH_LENGTH, Math.min(150, remainingMs))) {
          return moves;
        }
      }
    }
  }

  if (candidateCells.length < 2) {
    throw new Error('Fewer than 2 empty cells available for standard turn');
  }
  return [
    { color: uniqueColors[0], cell: candidateCells[0] },
    { color: uniqueColors[1], cell: candidateCells[1] },
  ];
}

export function parseCountdownSeconds(text: string): number | null {
  const mmss = text.match(/(\d+)\s*:\s*(\d{2})/);
  if (mmss) {
    return Number(mmss[1]) * 60 + Number(mmss[2]);
  }
  const koMinSec = text.match(/(\d+)\s*분\s*(\d+)\s*초/);
  if (koMinSec) {
    return Number(koMinSec[1]) * 60 + Number(koMinSec[2]);
  }
  const koSec = text.match(/(\d+)\s*초/);
  if (koSec) {
    return Number(koSec[1]);
  }
  const secOnly = text.match(/(\d+)\s*s\b/i);
  if (secOnly) {
    return Number(secOnly[1]);
  }
  return null;
}

export class ColorLinkPage {
  readonly page: Page;
  private pageErrors: string[] = [];
  private consoleErrors: string[] = [];
  private listenersAttached = false;

  constructor(page: Page) {
    this.page = page;
  }

  // Global locators
  get langToggle(): Locator {
    return this.page.getByTestId('lang-toggle');
  }
  get muteToggle(): Locator {
    return this.page.getByTestId('mute-toggle');
  }
  get rulesBtn(): Locator {
    return this.page.getByTestId('rules-btn');
  }
  get homeBtn(): Locator {
    return this.page.getByTestId('home-btn');
  }

  // Lobby locators
  get lobbyScreen(): Locator {
    return this.page.getByTestId('lobby-screen');
  }
  get modeAi(): Locator {
    return this.page.getByTestId('mode-ai');
  }
  get modeLocal(): Locator {
    return this.page.getByTestId('mode-local');
  }
  get formatBo5(): Locator {
    return this.page.getByTestId('format-bo5');
  }
  get formatSingle(): Locator {
    return this.page.getByTestId('format-single');
  }
  get timerUnlimited(): Locator {
    return this.page.getByTestId('timer-unlimited');
  }
  get timerFast(): Locator {
    return this.page.getByTestId('timer-fast');
  }
  get timerOfficial(): Locator {
    return this.page.getByTestId('timer-official');
  }
  get startGameBtn(): Locator {
    return this.page.getByTestId('start-game-btn');
  }

  // Game HUD & Board locators
  get gameScreen(): Locator {
    return this.page.getByTestId('game-screen');
  }
  get scoreboardP1(): Locator {
    return this.page.getByTestId('scoreboard-p1');
  }
  get scoreboardP2(): Locator {
    return this.page.getByTestId('scoreboard-p2');
  }
  get roundIndicator(): Locator {
    return this.page.getByTestId('round-indicator');
  }
  get phaseIndicator(): Locator {
    return this.page.getByTestId('phase-indicator');
  }
  get activePlayerIndicator(): Locator {
    return this.page.getByTestId('active-player-indicator');
  }
  get timerDisplay(): Locator {
    return this.page.getByTestId('timer-display');
  }
  get boardGrid(): Locator {
    return this.page.getByTestId('board-grid');
  }
  get moveLogList(): Locator {
    return this.page.getByTestId('move-log-list');
  }

  // Placement locators
  get confirmPlacementBtn(): Locator {
    return this.page.getByTestId('confirm-placement-btn');
  }
  get clearStagedBtn(): Locator {
    return this.page.getByTestId('clear-staged-btn');
  }
  get declareImpossibleBtn(): Locator {
    return this.page.getByTestId('declare-impossible-btn');
  }
  get scratchpadToggleBtn(): Locator {
    return this.page.getByTestId('scratchpad-toggle-btn');
  }
  get scratchpadClearBtn(): Locator {
    return this.page.getByTestId('scratchpad-clear-btn');
  }

  // Proof locators
  get proofChecklist(): Locator {
    return this.page.getByTestId('proof-checklist');
  }
  get proofClearAllBtn(): Locator {
    return this.page.getByTestId('proof-clear-all-btn');
  }
  get proofSubmitBtn(): Locator {
    return this.page.getByTestId('proof-submit-btn');
  }
  get proofForfeitBtn(): Locator {
    return this.page.getByTestId('proof-forfeit-btn');
  }
  get proofErrorBanner(): Locator {
    return this.page.getByTestId('proof-error-banner');
  }

  // Modals
  get confirmDialog(): Locator {
    return this.page.getByTestId('confirm-dialog');
  }
  get confirmDialogAccept(): Locator {
    return this.page.getByTestId('confirm-dialog-accept');
  }
  get confirmDialogCancel(): Locator {
    return this.page.getByTestId('confirm-dialog-cancel');
  }
  get orderChoiceModal(): Locator {
    return this.page.getByTestId('order-choice-modal');
  }
  get chooseFirstBtn(): Locator {
    return this.page.getByTestId('choose-first-btn');
  }
  get chooseSecondBtn(): Locator {
    return this.page.getByTestId('choose-second-btn');
  }
  get rulesModal(): Locator {
    return this.page.getByTestId('rules-modal');
  }
  get rulesNextBtn(): Locator {
    return this.page.getByTestId('rules-next-btn');
  }
  get rulesPrevBtn(): Locator {
    return this.page.getByTestId('rules-prev-btn');
  }
  get rulesCloseBtn(): Locator {
    return this.page.getByTestId('rules-close-btn');
  }
  get roundResultModal(): Locator {
    return this.page.getByTestId('round-result-modal');
  }
  get replaySlider(): Locator {
    return this.page.getByTestId('replay-slider');
  }
  get replayPrevBtn(): Locator {
    return this.page.getByTestId('replay-prev-btn');
  }
  get replayNextBtn(): Locator {
    return this.page.getByTestId('replay-next-btn');
  }
  get analyzeSolutionBtn(): Locator {
    return this.page.getByTestId('analyze-solution-btn');
  }
  get solutionStatus(): Locator {
    return this.page.getByTestId('solution-status');
  }
  get nextRoundBtn(): Locator {
    return this.page.getByTestId('next-round-btn');
  }
  get matchEndModal(): Locator {
    return this.page.getByTestId('match-end-modal');
  }
  get rematchBtn(): Locator {
    return this.page.getByTestId('rematch-btn');
  }
  get backToLobbyBtn(): Locator {
    return this.page.getByTestId('back-to-lobby-btn');
  }

  cellLocator(coord: E2EGridCoord): Locator {
    return this.page.getByTestId(`cell-${coord.r}-${coord.c}`);
  }

  pieceColorLocator(color: string): Locator {
    return this.page.getByTestId(`piece-color-${color}`);
  }

  proofPairLocator(color: string): Locator {
    return this.page.getByTestId(`proof-pair-${color}`);
  }

  scoreboardLocator(player: E2EPlayerId): Locator {
    return player === 0 ? this.scoreboardP1 : this.scoreboardP2;
  }

  attachErrorListeners(): void {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    this.page.on('pageerror', (err) => {
      this.pageErrors.push(err.message || String(err));
    });
    this.page.on('console', (msg) => {
      if (msg.type() === 'error') {
        this.consoleErrors.push(msg.text());
      }
    });
  }

  assertNoRuntimeErrors(): void {
    expect(this.pageErrors, `Unexpected page errors: ${this.pageErrors.join(' | ')}`).toEqual([]);
    expect(
      this.consoleErrors,
      `Unexpected console errors: ${this.consoleErrors.join(' | ')}`,
    ).toEqual([]);
  }

  async goto(): Promise<void> {
    this.attachErrorListeners();
    await this.page.goto('/');
    await expect(this.lobbyScreen).toBeVisible();
  }

  async isControlSelected(locator: Locator): Promise<boolean> {
    return locator.evaluate((el) => {
      const ariaPressed = el.getAttribute('aria-pressed');
      const ariaChecked = el.getAttribute('aria-checked');
      const ariaSelected = el.getAttribute('aria-selected');
      const dataSelected = el.getAttribute('data-selected');
      const dataActive = el.getAttribute('data-active');
      if (
        ariaPressed === 'true' ||
        ariaChecked === 'true' ||
        ariaSelected === 'true' ||
        dataSelected === 'true' ||
        dataActive === 'true'
      ) {
        return true;
      }
      if (el instanceof HTMLInputElement && el.checked) {
        return true;
      }
      return false;
    });
  }

  async getLocale(): Promise<E2ELocale> {
    const val = await this.langToggle.getAttribute('data-locale');
    return val === 'en' ? 'en' : 'ko';
  }

  async toggleLocale(): Promise<E2ELocale> {
    const before = await this.getLocale();
    const expected: E2ELocale = before === 'ko' ? 'en' : 'ko';
    await this.langToggle.click();
    await expect(this.langToggle).toHaveAttribute('data-locale', expected);
    return expected;
  }

  async getMuteSignature(): Promise<string> {
    return this.muteToggle.evaluate((el) => {
      const parts = [
        el.getAttribute('aria-pressed') ?? '',
        el.getAttribute('data-muted') ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('title') ?? '',
        (el.textContent ?? '').trim(),
      ];
      return parts.join('|');
    });
  }

  async toggleMute(): Promise<void> {
    await this.muteToggle.click();
  }

  async openRules(): Promise<void> {
    await this.rulesBtn.click();
    await expect(this.rulesModal).toBeVisible();
  }

  async nextRulesSlide(): Promise<void> {
    await this.rulesNextBtn.click();
  }

  async prevRulesSlide(): Promise<void> {
    await this.rulesPrevBtn.click();
  }

  async closeRules(): Promise<void> {
    await this.rulesCloseBtn.click();
    await expect(this.rulesModal).toBeHidden();
  }

  async clickHome(confirm = true): Promise<void> {
    await this.homeBtn.click();
    const dialogVisible = await this.confirmDialog
      .waitFor({ state: 'visible', timeout: 1_500 })
      .then(() => true)
      .catch(() => false);

    if (dialogVisible) {
      if (confirm) {
        await this.confirmDialogAccept.click();
        await expect(this.lobbyScreen).toBeVisible();
      } else {
        await this.confirmDialogCancel.click();
        await expect(this.confirmDialog).toBeHidden();
      }
    } else if (confirm) {
      await expect(this.lobbyScreen).toBeVisible();
    }
  }

  async selectBoard(boardId: string): Promise<void> {
    const target = this.page.getByTestId(`board-select-${boardId}`);
    if (await target.isVisible()) {
      await target.click();
      return;
    }

    // Handle tabbed Campaign / Tactical board selector UIs
    const tabs = this.lobbyScreen.locator('[role="tab"]');
    const tabCount = await tabs.count();
    for (let i = 0; i < tabCount; i += 1) {
      await tabs.nth(i).click();
      if (await target.isVisible()) {
        await target.click();
        return;
      }
    }

    // Fallback: try candidate category toggle buttons inside lobby-screen without known setting testids
    const fallbackButtons = this.lobbyScreen.locator('button');
    const btnCount = await fallbackButtons.count();
    for (let i = 0; i < btnCount; i += 1) {
      const btn = fallbackButtons.nth(i);
      const testId = (await btn.getAttribute('data-testid')) ?? '';
      if (
        testId.startsWith('mode-') ||
        testId.startsWith('difficulty-') ||
        testId.startsWith('format-') ||
        testId.startsWith('timer-') ||
        testId.startsWith('board-select-') ||
        testId === 'start-game-btn' ||
        testId === 'rules-btn' ||
        testId === 'lang-toggle' ||
        testId === 'mute-toggle'
      ) {
        continue;
      }
      if (await btn.isVisible()) {
        await btn.click();
        if (await target.isVisible()) {
          await target.click();
          return;
        }
      }
    }

    await expect(target).toBeVisible();
    await target.click();
  }

  async configureLobby(cfg: E2ELobbyConfig): Promise<void> {
    if (cfg.mode) {
      await this.page.getByTestId(`mode-${cfg.mode}`).click();
    }
    if (cfg.difficulty && (cfg.mode === 'ai' || cfg.mode === undefined)) {
      const diffBtn = this.page.getByTestId(`difficulty-${cfg.difficulty}`);
      if (await diffBtn.isVisible()) {
        await diffBtn.click();
      }
    }
    if (cfg.format) {
      await this.page.getByTestId(`format-${cfg.format}`).click();
    }
    if (cfg.timerPreset) {
      await this.page.getByTestId(`timer-${cfg.timerPreset}`).click();
    }
    if (cfg.boardId) {
      await this.selectBoard(cfg.boardId);
    }
  }

  async startGame(cfg?: E2ELobbyConfig): Promise<{ phase: E2EPhase; activePlayer: E2EPlayerId }> {
    if (cfg) {
      await this.configureLobby(cfg);
    }
    await this.startGameBtn.click();
    await expect(this.gameScreen).toBeVisible();
    return this.waitForGameReady();
  }

  async getPhase(): Promise<E2EPhase> {
    const raw = await this.phaseIndicator.getAttribute('data-phase');
    return (raw ?? 'lobby') as E2EPhase;
  }

  async getActivePlayer(): Promise<E2EPlayerId> {
    const raw = await this.activePlayerIndicator.getAttribute('data-player');
    return raw === '1' ? 1 : 0;
  }

  private async readScoreElement(locator: Locator): Promise<number> {
    const scoreAttr = await locator.getAttribute('data-score');
    if (scoreAttr !== null && /^\s*\d+\s*$/.test(scoreAttr)) {
      return Number(scoreAttr.trim());
    }
    const raw = (await locator.innerText()).trim();
    const cleaned = raw.replace(/(?:player|플레이어)\s*[12]|\bp[12]\b/gi, '');
    const m = cleaned.match(/\d+/);
    return m ? Number(m[0]) : 0;
  }

  async getScores(): Promise<[number, number]> {
    const s1 = await this.readScoreElement(this.scoreboardP1);
    const s2 = await this.readScoreElement(this.scoreboardP2);
    return [s1, s2];
  }

  async getRoundNumber(): Promise<number> {
    const text = (await this.roundIndicator.innerText()).trim();
    const labeled = text.match(/(?:\b(?:round|R)|라운드)\s*(\d+)|(\d+)\s*라운드/i);
    if (labeled) {
      return Number(labeled[1] ?? labeled[2]);
    }
    const fallback = text.match(/\d+/);
    return fallback ? Number(fallback[0]) : 1;
  }

  async getTimerState(): Promise<E2ETimerState> {
    const mode = (await this.timerDisplay.getAttribute('data-mode')) ?? '';
    const text = (await this.timerDisplay.innerText()).trim();
    return {
      mode,
      text,
      seconds: mode === 'countdown' ? parseCountdownSeconds(text) : null,
    };
  }

  async getMoveLogCount(): Promise<number> {
    return this.moveLogList.evaluate((root) => {
      if (root.tagName === 'UL' || root.tagName === 'OL') {
        return root.querySelectorAll('li').length;
      }
      const nestedList = root.querySelector('ul, ol');
      if (nestedList) {
        return nestedList.querySelectorAll('li').length;
      }
      const listItems = root.querySelectorAll('li, [role="listitem"]');
      if (listItems.length > 0) return listItems.length;

      const emptyCopyPattern = /no moves|empty|기록.*없|없습니다/i;
      const children = Array.from(root.children).filter((child) => {
        const text = (child.textContent ?? '').trim();
        if (text.length === 0) return false;
        if (child.getAttribute('data-empty') === 'true') return false;
        if (child.hasAttribute('aria-live')) return false;
        if (root.children.length === 1 && emptyCopyPattern.test(text)) return false;
        return true;
      });
      return children.length;
    });
  }

  async waitForPhase(
    targets: E2EPhase | E2EPhase[],
    timeoutMs = 15_000,
  ): Promise<E2EPhase> {
    const targetList = Array.isArray(targets) ? targets : [targets];
    let matched: E2EPhase = 'lobby';
    await expect
      .poll(
        async () => {
          const p = await this.getPhase();
          matched = p;
          return targetList.includes(p);
        },
        { timeout: timeoutMs },
      )
      .toBe(true);
    return matched;
  }

  async waitForGameReady(
    timeoutMs = 15_000,
    initialOrderChoice: 'first' | 'second' = 'first',
  ): Promise<{ phase: E2EPhase; activePlayer: E2EPlayerId }> {
    await expect(this.gameScreen).toBeVisible({ timeout: timeoutMs });

    let coinOverlayClicked = false;
    let orderChoiceClicked = false;

    await expect
      .poll(
        async () => {
          const phase = await this.getPhase();
          if (phase === 'place') {
            return true;
          }

          if (phase === 'order-choice' || (await this.orderChoiceModal.isVisible())) {
            if (!orderChoiceClicked) {
              const btn =
                initialOrderChoice === 'first' ? this.chooseFirstBtn : this.chooseSecondBtn;
              if (await btn.isVisible()) {
                orderChoiceClicked = true;
                await btn.click();
              }
            }
            return false;
          }

          if (phase === 'coin-toss' && !coinOverlayClicked) {
            const overlayBtn = this.page.locator(
              '[data-testid*="coin"] button, [role="dialog"]:not([data-testid="rules-modal"]) button',
            );
            if ((await overlayBtn.count()) > 0 && (await overlayBtn.first().isVisible())) {
              coinOverlayClicked = true;
              await overlayBtn.first().click();
            }
          }

          return false;
        },
        { timeout: timeoutMs, intervals: [100, 200] },
      )
      .toBe(true);

    await expect(this.boardGrid).toBeVisible();
    return { phase: 'place', activePlayer: await this.getActivePlayer() };
  }

  async waitForHumanOrResolution(
    timeoutMs = 20_000,
  ): Promise<{ phase: E2EPhase; activePlayer: E2EPlayerId }> {
    let result: { phase: E2EPhase; activePlayer: E2EPlayerId } = {
      phase: 'place',
      activePlayer: 0,
    };

    await expect
      .poll(
        async () => {
          const phase = await this.getPhase();
          if (phase === 'round-end' || phase === 'match-end') {
            result = { phase, activePlayer: await this.getActivePlayer() };
            return true;
          }
          if (phase === 'place' || phase === 'prove' || phase === 'order-choice') {
            const active = await this.getActivePlayer();
            if (active === 0) {
              result = { phase, activePlayer: 0 };
              return true;
            }
          }
          return false;
        },
        { timeout: timeoutMs },
      )
      .toBe(true);

    return result;
  }

  async readGrid(): Promise<E2EBoardSnapshot> {
    await expect(this.boardGrid).toBeVisible();
    const raw = await this.boardGrid.evaluate((gridEl) => {
      const width = Number(gridEl.getAttribute('data-width') ?? '0');
      const height = Number(gridEl.getAttribute('data-height') ?? '0');
      const nodeList = gridEl.querySelectorAll('[data-testid^="cell-"]');
      const parsed: Array<{
        r: number;
        c: number;
        type: 'empty' | 'wall' | 'piece';
        color: string | null;
        fixed: boolean;
        staged: boolean;
        pathColor: string | null;
      }> = [];

      nodeList.forEach((el) => {
        const testId = el.getAttribute('data-testid') ?? '';
        const match = testId.match(/^cell-(\d+)-(\d+)$/);
        if (!match) return;
        const r = Number(match[1]);
        const c = Number(match[2]);
        const rawType = el.getAttribute('data-cell-type');
        const type: 'empty' | 'wall' | 'piece' =
          rawType === 'wall' ? 'wall' : rawType === 'piece' ? 'piece' : 'empty';
        const rawColor = el.getAttribute('data-color');
        const color = rawColor && rawColor.trim().length > 0 ? rawColor.trim() : null;
        const fixed = el.getAttribute('data-fixed') === 'true';
        const staged = el.getAttribute('data-staged') === 'true';
        const rawPath = el.getAttribute('data-path-color');
        const pathColor = rawPath && rawPath.trim().length > 0 ? rawPath.trim() : null;
        parsed.push({ r, c, type, color, fixed, staged, pathColor });
      });

      return { width, height, parsed };
    });

    const cells: E2ECellSnapshot[][] = Array.from({ length: raw.height }, (_, r) =>
      Array.from({ length: raw.width }, (_, c) => ({
        r,
        c,
        type: 'empty' as E2ECellType,
        color: null,
        fixed: false,
        staged: false,
        pathColor: null,
      })),
    );

    for (const item of raw.parsed) {
      if (item.r >= 0 && item.r < raw.height && item.c >= 0 && item.c < raw.width) {
        cells[item.r][item.c] = item;
      }
    }

    const flat: E2ECellSnapshot[] = [];
    const emptyCells: E2ECellSnapshot[] = [];
    const wallCells: E2ECellSnapshot[] = [];
    const piecesByColor: Record<string, E2ECellSnapshot[]> = {};
    const fixedColorSet = new Set<string>();

    for (let r = 0; r < raw.height; r += 1) {
      for (let c = 0; c < raw.width; c += 1) {
        const cell = cells[r][c];
        flat.push(cell);
        if (cell.type === 'empty') {
          emptyCells.push(cell);
        } else if (cell.type === 'wall') {
          wallCells.push(cell);
        } else if (cell.type === 'piece' && cell.color) {
          if (!piecesByColor[cell.color]) {
            piecesByColor[cell.color] = [];
          }
          piecesByColor[cell.color].push(cell);
          if (cell.fixed) {
            fixedColorSet.add(cell.color);
          }
        }
      }
    }

    const pairedColors: string[] = [];
    const unpairedColors: string[] = [];
    for (const [color, list] of Object.entries(piecesByColor)) {
      if (list.length === 2) pairedColors.push(color);
      else if (list.length === 1) unpairedColors.push(color);
    }

    return {
      width: raw.width,
      height: raw.height,
      cells,
      flat,
      emptyCells,
      wallCells,
      piecesByColor,
      fixedColors: Array.from(fixedColorSet),
      pairedColors,
      unpairedColors,
    };
  }

  async countNonFixedPieces(): Promise<number> {
    const grid = await this.readGrid();
    return grid.flat.filter((cell) => cell.type === 'piece' && !cell.fixed).length;
  }

  async getPoolRemaining(color: string): Promise<number> {
    const raw = await this.pieceColorLocator(color).getAttribute('data-remaining');
    return Number(raw ?? '0');
  }

  async getAvailablePoolColors(): Promise<string[]> {
    const available: string[] = [];
    for (const color of POOL_COLORS) {
      const rem = await this.getPoolRemaining(color);
      if (rem > 0) available.push(color);
    }
    return available;
  }

  async selectColor(color: string): Promise<void> {
    const btn = this.pieceColorLocator(color);
    await btn.click();
    await expect(btn).toHaveAttribute('data-selected', 'true');
  }

  async stagePiece(color: string, cell: E2EGridCoord): Promise<void> {
    await this.selectColor(color);
    const target = this.cellLocator(cell);
    await target.click();
    await expect(target).toHaveAttribute('data-staged', 'true');
    await expect(target).toHaveAttribute('data-color', color);
  }

  async clearStaged(): Promise<void> {
    await this.clearStagedBtn.click();
  }

  async confirmPlacement(): Promise<void> {
    await expect(this.confirmPlacementBtn).toBeEnabled();
    await this.confirmPlacementBtn.click();
  }

  async playOpeningTurn(opts?: {
    color?: string;
    cell?: E2EGridCoord;
    ensureProvable?: boolean;
  }): Promise<{ color: string; cell: E2EGridCoord; placer: E2EPlayerId }> {
    const placer = await this.getActivePlayer();
    const grid = await this.readGrid();
    const available = await this.getAvailablePoolColors();
    const color = opts?.color ?? available[0];
    if (!color) throw new Error('No available pool color for opening turn');
    const cell =
      opts?.cell ??
      (opts?.ensureProvable
        ? pickProvableOpeningCell(grid, color)
        : findEmptyCells(grid, 1)[0]);
    if (!cell) throw new Error('No empty cell for opening turn');

    await this.stagePiece(color, cell);
    await this.confirmPlacement();
    await expect(this.cellLocator(cell)).toHaveAttribute('data-cell-type', 'piece');
    await expect(this.cellLocator(cell)).toHaveAttribute('data-color', color);
    await expect(this.cellLocator(cell)).not.toHaveAttribute('data-staged', 'true');
    return { color, cell, placer };
  }

  async playStandardTurn(opts?: {
    moves?: Array<{ color: string; cell: E2EGridCoord }>;
    ensureProvable?: boolean;
  }): Promise<{ moves: Array<{ color: string; cell: E2EGridCoord }>; placer: E2EPlayerId }> {
    const placer = await this.getActivePlayer();
    let moves = opts?.moves;
    if (!moves) {
      const grid = await this.readGrid();
      const available = await this.getAvailablePoolColors();
      if (opts?.ensureProvable) {
        moves = pickProvableStandardTurn(grid, available);
      } else {
        const empty = findEmptyCells(grid, 2);
        moves = [
          { color: available[0], cell: empty[0] },
          { color: available[1], cell: empty[1] },
        ];
      }
    }

    for (const m of moves) {
      await this.stagePiece(m.color, m.cell);
    }
    await this.confirmPlacement();
    for (const m of moves) {
      await expect(this.cellLocator(m.cell)).toHaveAttribute('data-cell-type', 'piece');
      await expect(this.cellLocator(m.cell)).toHaveAttribute('data-color', m.color);
      await expect(this.cellLocator(m.cell)).not.toHaveAttribute('data-staged', 'true');
    }
    return { moves, placer };
  }

  async declareImpossible(
    confirm = true,
    opts?: { allowImmediateResolution?: boolean },
  ): Promise<void> {
    await expect(this.declareImpossibleBtn).toBeEnabled();
    await this.declareImpossibleBtn.click();
    await expect(this.confirmDialog).toBeVisible();
    if (confirm) {
      await this.confirmDialogAccept.click();
      if (opts?.allowImmediateResolution) {
        await this.waitForPhase(['prove', 'round-end', 'match-end']);
      } else {
        await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'prove');
      }
    } else {
      await this.confirmDialogCancel.click();
      await expect(this.confirmDialog).toBeHidden();
      await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'place');
    }
  }

  async toggleScratchpad(): Promise<void> {
    await this.scratchpadToggleBtn.click();
  }

  async clearScratchpad(): Promise<void> {
    await this.scratchpadClearBtn.click();
  }

  async getCellCenter(coord: E2EGridCoord): Promise<{ x: number; y: number }> {
    const loc = this.cellLocator(coord);
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (!box) {
      throw new Error(`Bounding box unavailable for cell-${coord.r}-${coord.c}`);
    }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async dragPath(
    cells: E2EGridCoord[],
    opts?: { stepsPerHop?: number; release?: boolean },
  ): Promise<void> {
    if (cells.length === 0) return;
    const stepsPerHop = opts?.stepsPerHop ?? 4;
    const release = opts?.release ?? true;

    await this.boardGrid.scrollIntoViewIfNeeded();
    const points: Array<{ x: number; y: number }> = [];
    for (const c of cells) {
      const box = await this.cellLocator(c).boundingBox();
      if (!box) {
        throw new Error(`Bounding box unavailable for cell-${c.r}-${c.c}`);
      }
      points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    }

    await this.page.mouse.move(points[0].x, points[0].y);
    await this.page.mouse.down();

    for (let i = 1; i < points.length; i += 1) {
      await this.page.mouse.move(points[i].x, points[i].y, { steps: stepsPerHop });
    }

    if (release) {
      await this.page.mouse.up();
    }
  }

  async clickPath(cells: E2EGridCoord[]): Promise<void> {
    for (const c of cells) {
      await this.cellLocator(c).click();
    }
  }

  async touchDragPath(
    cells: E2EGridCoord[],
    opts?: { stepsPerHop?: number; useCdpTouch?: boolean },
  ): Promise<{ scrollDelta: number }> {
    if (cells.length === 0) return { scrollDelta: 0 };
    const stepsPerHop = opts?.stepsPerHop ?? 4;
    await this.boardGrid.scrollIntoViewIfNeeded();

    const points: Array<{ x: number; y: number }> = [];
    for (const c of cells) {
      const box = await this.cellLocator(c).boundingBox();
      if (!box) {
        throw new Error(`Bounding box unavailable for cell-${c.r}-${c.c}`);
      }
      points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    }

    const beforeScrollY = await this.page.evaluate(() => window.scrollY);

    if (opts?.useCdpTouch) {
      const cdp = await this.page.context().newCDPSession(this.page);
      try {
        const p0 = points[0];
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: p0.x, y: p0.y, id: 1 }],
        });

        for (let i = 1; i < points.length; i += 1) {
          const prev = points[i - 1];
          const next = points[i];
          for (let s = 1; s <= stepsPerHop; s += 1) {
            const x = prev.x + ((next.x - prev.x) * s) / stepsPerHop;
            const y = prev.y + ((next.y - prev.y) * s) / stepsPerHop;
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ x, y, id: 1 }],
            });
          }
        }

        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
      } finally {
        await cdp.detach();
      }
    } else {
      await this.page.mouse.move(points[0].x, points[0].y);
      await this.page.mouse.down();
      for (let i = 1; i < points.length; i += 1) {
        await this.page.mouse.move(points[i].x, points[i].y, { steps: stepsPerHop });
      }
      await this.page.mouse.up();
    }

    const afterScrollY = await this.page.evaluate(() => window.scrollY);
    return { scrollDelta: Math.abs(afterScrollY - beforeScrollY) };
  }

  async getProofChecklist(): Promise<Record<string, E2EProofChecklistEntry>> {
    await expect(this.proofChecklist).toBeVisible();
    return this.proofChecklist.evaluate((root) => {
      const result: Record<string, { color: string; valid: boolean; length: number }> = {};
      const items = root.querySelectorAll('[data-testid^="proof-pair-"]');
      items.forEach((el) => {
        const testId = el.getAttribute('data-testid') ?? '';
        const match = testId.match(/^proof-pair-([A-Z])$/);
        if (!match) return;
        const color = match[1];
        const valid = el.getAttribute('data-valid') === 'true';
        const length = Number(el.getAttribute('data-length') ?? '0');
        result[color] = { color, valid, length };
      });
      return result;
    });
  }

  async getProofEntry(color: string): Promise<E2EProofChecklistEntry> {
    const loc = this.proofPairLocator(color);
    const valid = (await loc.getAttribute('data-valid')) === 'true';
    const length = Number((await loc.getAttribute('data-length')) ?? '0');
    return { color, valid, length };
  }

  async drawProofColor(
    color: string,
    path: E2EGridCoord[],
    isUnpaired: boolean,
    opts?: { useTouch?: boolean; useCdpTouch?: boolean; allowClickFallback?: boolean },
  ): Promise<{ entry: E2EProofChecklistEntry; scrollDelta: number }> {
    const allowClickFallback = opts?.allowClickFallback ?? true;
    const pairBtn = this.proofPairLocator(color);
    if (await pairBtn.isVisible()) {
      await pairBtn.click().catch(() => undefined);
    }

    let scrollDelta = 0;
    if (opts?.useTouch) {
      const res = await this.touchDragPath(path, { useCdpTouch: opts.useCdpTouch });
      scrollDelta = res.scrollDelta;
    } else {
      await this.dragPath(path);
    }

    let entry = await this.getProofEntry(color);

    // Fallback if UI requires explicit partner click before dragging
    if (entry.length < path.length) {
      if (isUnpaired) {
        const partnerCoord = path[path.length - 1];
        const partnerColor = await this.cellLocator(partnerCoord).getAttribute('data-color');
        if (partnerColor !== color) {
          if (await pairBtn.isVisible()) {
            await pairBtn.click().catch(() => undefined);
          }
          await this.cellLocator(partnerCoord).click();
        }
      }
      if (opts?.useTouch) {
        const res = await this.touchDragPath(path, { useCdpTouch: opts.useCdpTouch });
        scrollDelta = Math.max(scrollDelta, res.scrollDelta);
      } else {
        await this.dragPath(path);
      }
      entry = await this.getProofEntry(color);
    }

    if (allowClickFallback && entry.length < path.length) {
      if (await pairBtn.isVisible()) {
        await pairBtn.click().catch(() => undefined);
      }
      await this.clickPath(path);
      entry = await this.getProofEntry(color);
    }

    return { entry, scrollDelta };
  }

  async clearAllProofPaths(): Promise<void> {
    await this.proofClearAllBtn.click();
  }

  async submitProof(): Promise<void> {
    await this.proofSubmitBtn.click();
  }

  async assertInvalidProofRejected(): Promise<void> {
    if (await this.proofSubmitBtn.isEnabled()) {
      await this.proofSubmitBtn.click();
      await expect(this.proofErrorBanner).toBeVisible();
    } else {
      await expect(this.proofSubmitBtn).toBeDisabled();
    }
    await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'prove');
  }

  async forfeitProof(confirm = true): Promise<void> {
    await this.proofForfeitBtn.click();
    await expect(this.confirmDialog).toBeVisible();
    if (confirm) {
      await this.confirmDialogAccept.click();
      await this.waitForPhase(['round-end', 'match-end']);
    } else {
      await this.confirmDialogCancel.click();
      await expect(this.confirmDialog).toBeHidden();
      await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'prove');
    }
  }

  async solveAndSubmitProof(opts?: {
    useTouch?: boolean;
    useCdpTouch?: boolean;
    allowClickFallback?: boolean;
  }): Promise<{ solution: E2EProofSolution; maxScrollDelta: number }> {
    const grid = await this.readGrid();
    const solution = findMultiPairProof(grid, MIN_PATH_LENGTH);
    if (!solution) {
      throw new Error('Could not compute a valid multi-pair proof from DOM grid');
    }

    let maxScrollDelta = 0;
    for (const [color, path] of Object.entries(solution.paths)) {
      const isUnpaired = Boolean(solution.partners[color]);
      const { entry, scrollDelta } = await this.drawProofColor(color, path, isUnpaired, opts);
      maxScrollDelta = Math.max(maxScrollDelta, scrollDelta);
      expect(entry.valid, `Expected proof-pair-${color} to be valid`).toBe(true);
      expect(entry.length, `Expected proof-pair-${color} length >= ${MIN_PATH_LENGTH}`).toBeGreaterThanOrEqual(
        MIN_PATH_LENGTH,
      );
    }

    await this.submitProof();
    await this.waitForPhase(['round-end', 'match-end']);
    return { solution, maxScrollDelta };
  }

  async chooseOrder(choice: 'first' | 'second'): Promise<void> {
    await expect(this.orderChoiceModal).toBeVisible();
    const btn = choice === 'first' ? this.chooseFirstBtn : this.chooseSecondBtn;
    await btn.click();
    await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'place');
  }

  async scrubReplay(step: number): Promise<void> {
    await expect(this.replaySlider).toBeVisible();
    await this.replaySlider.fill(String(step));
  }

  async stepReplayNext(): Promise<void> {
    await this.replayNextBtn.click();
  }

  async stepReplayPrev(): Promise<void> {
    await this.replayPrevBtn.click();
  }

  async analyzeSolution(timeoutMs = 15_000): Promise<string> {
    await expect(this.analyzeSolutionBtn).toBeVisible();
    await this.analyzeSolutionBtn.click();
    await expect(this.solutionStatus).toBeVisible({ timeout: timeoutMs });

    let resolvedText = '';
    await expect
      .poll(
        async () => {
          const text = (await this.solutionStatus.innerText()).trim();
          const statusAttr = (await this.solutionStatus.getAttribute('data-status')) ?? '';
          const loadingPattern = /analyz|분석\s*중|loading|\.\.\./i;
          resolvedText = statusAttr ? `${statusAttr}: ${text}` : text;
          if (statusAttr && !/loading|analyz|pending/i.test(statusAttr)) {
            return true;
          }
          return text.length > 0 && !loadingPattern.test(text);
        },
        { timeout: timeoutMs },
      )
      .toBe(true);

    return resolvedText;
  }

  async nextRound(): Promise<void> {
    await this.nextRoundBtn.click();
    await expect(this.roundResultModal).toBeHidden();
    await expect(this.phaseIndicator).not.toHaveAttribute('data-phase', 'round-end');
  }

  async advanceToMatchEnd(): Promise<void> {
    if (await this.matchEndModal.isVisible()) {
      await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'match-end');
      return;
    }
    if (await this.roundResultModal.isVisible()) {
      await this.nextRoundBtn.click();
    }
    await expect(this.matchEndModal).toBeVisible();
    await expect(this.phaseIndicator).toHaveAttribute('data-phase', 'match-end');
  }

  async rematch(): Promise<{ phase: E2EPhase; activePlayer: E2EPlayerId }> {
    await expect(this.rematchBtn).toBeVisible();
    await this.rematchBtn.click();
    await expect(this.matchEndModal).toBeHidden();
    return this.waitForGameReady();
  }

  async backToLobby(): Promise<void> {
    if (await this.backToLobbyBtn.isVisible()) {
      await this.backToLobbyBtn.click();
      await expect(this.lobbyScreen).toBeVisible();
      return;
    }
    await this.clickHome(true);
  }

  async assertNoHorizontalOverflow(): Promise<void> {
    const metrics = await this.page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(
      metrics.scrollWidth,
      `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
    ).toBeLessThanOrEqual(metrics.innerWidth + 2);
  }
}

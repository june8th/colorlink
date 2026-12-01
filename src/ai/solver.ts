/**
 * Time- and node-bounded orthogonal vertex-disjoint >= 6-cell path solver
 * with free partner placement for unpaired Color Link pieces.
 *
 * Pure TypeScript — zero React, DOM, or WebWorker-lib dependencies.
 */

import {
  ALL_PIECE_COLORS,
  MIN_PATH_LENGTH,
  POOL_COLORS,
  isFixedColor,
  isPieceColor,
  isPoolColor,
  validateProof,
} from '../engine';
import type {
  BoardState,
  CellCoord,
  PieceColor,
  PoolColor,
  ProofPartnerPlacement,
  ProofSubmission,
  SolveOptions,
  SolveResult,
} from '../engine';

export const DEFAULT_SOLVE_MAX_TIME_MS = 1500;
export const DEFAULT_SOLVE_MAX_NODES = 100_000;

const CELL_EMPTY = 0;
const CELL_WALL = 1;
const CELL_PIECE = 2;
const CELL_OCCUPIED = 3;

const INF_DIST = 0x3fffffff;

/** Clockwise direction vectors: 0=Right, 1=Down, 2=Left, 3=Up. */
const CW_DR = [0, 1, 0, -1] as const;
const CW_DC = [1, 0, -1, 0] as const;

interface PairedTask {
  readonly id: number;
  readonly color: PieceColor;
  readonly s: number;
  readonly t: number;
  readonly sR: number;
  readonly sC: number;
  readonly tR: number;
  readonly tC: number;
  readonly sameParity: boolean;
  readonly sParity: 0 | 1;
  readonly minInterior: number;
  routed: boolean;
  /** Interior empty cells along the chosen path (excluding s and t). */
  pathInterior: number[];
  /** Dynamically updated by checkFeasibility. */
  reqEmpty: number;
  reqEven: number;
  reqOdd: number;
  validComps: number[];
}

interface UnpairedTask {
  readonly id: number;
  readonly color: PoolColor;
  readonly s: number;
  readonly sParity: 0 | 1;
  readonly reqEmpty: number;
  readonly reqEven: number;
  readonly reqOdd: number;
  routed: boolean;
  /** 5 empty cells [e1, e2, e3, e4, partner]. */
  pathCells: number[];
  /** Dynamically updated by checkFeasibility. */
  validComps: number[];
}

interface StageConfig {
  readonly maxPairedCandidates: number;
  readonly pairedSlackAfterFirst: number;
  readonly pairedLocalNodeCap: number;
  readonly diversityExcludePoints: number;
  readonly diversityNodeCap: number;
  readonly maxUnpairedCandidates: number;
}

const STAGE1_CONFIG: StageConfig = {
  maxPairedCandidates: 6,
  pairedSlackAfterFirst: 4,
  pairedLocalNodeCap: 250,
  diversityExcludePoints: 1,
  diversityNodeCap: 120,
  maxUnpairedCandidates: 8,
};

const STAGE2_CONFIG: StageConfig = {
  maxPairedCandidates: 18,
  pairedSlackAfterFirst: 10,
  pairedLocalNodeCap: 1200,
  diversityExcludePoints: 2,
  diversityNodeCap: 300,
  maxUnpairedCandidates: 24,
};

interface FeasibilityOutcome {
  ok: boolean;
  reason: string;
  nextKind: 'none' | 'paired' | 'unpaired';
  nextTaskIndex: number;
  totalMinEmpty: number;
}

interface SolverContext {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly grid: Uint8Array;
  readonly nbrs: Int32Array;
  readonly nbrCount: Uint8Array;
  readonly cellParity: Uint8Array;
  readonly rowEmptyCount: Int32Array;
  readonly colEmptyCount: Int32Array;
  emptyCount: number;

  readonly paired: PairedTask[];
  readonly unpaired: UnpairedTask[];

  // Reusable BFS & component scratch buffers
  readonly compId: Int32Array;
  readonly compSize: Int32Array;
  readonly compEven: Int32Array;
  readonly compOdd: Int32Array;
  readonly remCap: Int32Array;
  readonly remEven: Int32Array;
  readonly remOdd: Int32Array;
  readonly compUsedFlag: Uint8Array;
  readonly bfsQueue: Int32Array;
  readonly bfsDist: Int32Array;
  readonly bfsStamp: Int32Array;
  stampCounter: number;

  // Reusable outer-face planar crossing scratch buffers
  readonly ofInGraph: Uint8Array;
  readonly ofCompTag: Int32Array;
  readonly ofVisitCount: Uint16Array;
  readonly ofOrder: Int32Array;
  readonly ofColorMask: Int8Array;

  // Budget & completeness tracking
  readonly startMs: number;
  readonly deadlineMs: number;
  readonly maxNodes: number;
  nodesVisited: number;
  budgetExhausted: boolean;
  wasTruncated: boolean;
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function nextStamp(ctx: SolverContext): number {
  ctx.stampCounter += 1;
  if (ctx.stampCounter >= 0x7ffffff0) {
    ctx.bfsStamp.fill(0);
    ctx.stampCounter = 1;
  }
  return ctx.stampCounter;
}

function consumeNode(ctx: SolverContext): boolean {
  if (ctx.budgetExhausted) {
    return false;
  }
  if (ctx.nodesVisited >= ctx.maxNodes) {
    ctx.budgetExhausted = true;
    return false;
  }
  ctx.nodesVisited += 1;
  if ((ctx.nodesVisited & 63) === 0 && nowMs() >= ctx.deadlineMs) {
    ctx.budgetExhausted = true;
    return false;
  }
  return true;
}

function checkTimeBudget(ctx: SolverContext): boolean {
  if (ctx.budgetExhausted) {
    return false;
  }
  if (ctx.nodesVisited >= ctx.maxNodes || nowMs() >= ctx.deadlineMs) {
    ctx.budgetExhausted = true;
    return false;
  }
  return true;
}

function markOccupied(ctx: SolverContext, idx: number): void {
  ctx.grid[idx] = CELL_OCCUPIED;
  ctx.emptyCount -= 1;
  const r = Math.floor(idx / ctx.width);
  const c = idx - r * ctx.width;
  ctx.rowEmptyCount[r] -= 1;
  ctx.colEmptyCount[c] -= 1;
}

function unmarkOccupied(ctx: SolverContext, idx: number): void {
  ctx.grid[idx] = CELL_EMPTY;
  ctx.emptyCount += 1;
  const r = Math.floor(idx / ctx.width);
  const c = idx - r * ctx.width;
  ctx.rowEmptyCount[r] += 1;
  ctx.colEmptyCount[c] += 1;
}

function freeEmptyDegree(ctx: SolverContext, idx: number): number {
  const base = idx * 4;
  const count = ctx.nbrCount[idx];
  let deg = 0;
  for (let i = 0; i < count; i += 1) {
    if (ctx.grid[ctx.nbrs[base + i]] === CELL_EMPTY) {
      deg += 1;
    }
  }
  return deg;
}

function isOrthogonallyAdjacentIdx(width: number, a: number, b: number): boolean {
  const diff = a - b;
  if (diff === width || diff === -width) {
    return true;
  }
  if (diff === 1 || diff === -1) {
    return Math.floor(a / width) === Math.floor(b / width);
  }
  return false;
}

function computeParityRequirements(
  sameParity: boolean,
  sParity: 0 | 1,
  reqEmpty: number,
): { reqEven: number; reqOdd: number } {
  if (sameParity) {
    // Path interior starts and ends at (1 - sParity), odd length reqEmpty = 2m + 1
    const major = (reqEmpty + 1) >> 1;
    const minor = (reqEmpty - 1) >> 1;
    return sParity === 0
      ? { reqEven: minor, reqOdd: major }
      : { reqEven: major, reqOdd: minor };
  }
  // Opposite parity: even length reqEmpty = 2m, equal even & odd interior cells
  const half = reqEmpty >> 1;
  return { reqEven: half, reqOdd: half };
}

/**
 * Shortest number of interior CELL_EMPTY cells between s and t, or INF_DIST if unreachable.
 */
function bfsMinInteriorEmpty(ctx: SolverContext, s: number, t: number): number {
  const stamp = nextStamp(ctx);
  const queue = ctx.bfsQueue;
  const dist = ctx.bfsDist;
  const bfsStamp = ctx.bfsStamp;
  const width = ctx.width;
  let head = 0;
  let tail = 0;

  const sBase = s * 4;
  const sCount = ctx.nbrCount[s];
  for (let i = 0; i < sCount; i += 1) {
    const n = ctx.nbrs[sBase + i];
    if (ctx.grid[n] === CELL_EMPTY && bfsStamp[n] !== stamp) {
      bfsStamp[n] = stamp;
      dist[n] = 1;
      if (isOrthogonallyAdjacentIdx(width, n, t)) {
        return 1;
      }
      queue[tail] = n;
      tail += 1;
    }
  }

  while (head < tail) {
    const curr = queue[head];
    head += 1;
    const nextD = dist[curr] + 1;
    const base = curr * 4;
    const count = ctx.nbrCount[curr];
    for (let i = 0; i < count; i += 1) {
      const n = ctx.nbrs[base + i];
      if (ctx.grid[n] === CELL_EMPTY && bfsStamp[n] !== stamp) {
        bfsStamp[n] = stamp;
        dist[n] = nextD;
        if (isOrthogonallyAdjacentIdx(width, n, t)) {
          return nextD;
        }
        queue[tail] = n;
        tail += 1;
      }
    }
  }

  return INF_DIST;
}

/**
 * Reverse BFS from t's empty neighbors (cost 0 at empty neighbors of t).
 * Populates a freshly allocated Int32Array of length ctx.size with distances or INF_DIST.
 */
function computeDistToTarget(ctx: SolverContext, t: number): Int32Array {
  const distToT = new Int32Array(ctx.size);
  distToT.fill(INF_DIST);
  const queue = ctx.bfsQueue;
  let head = 0;
  let tail = 0;

  const tBase = t * 4;
  const tCount = ctx.nbrCount[t];
  for (let i = 0; i < tCount; i += 1) {
    const n = ctx.nbrs[tBase + i];
    if (ctx.grid[n] === CELL_EMPTY && distToT[n] === INF_DIST) {
      distToT[n] = 0;
      queue[tail] = n;
      tail += 1;
    }
  }

  while (head < tail) {
    const curr = queue[head];
    head += 1;
    const nextD = distToT[curr] + 1;
    const base = curr * 4;
    const count = ctx.nbrCount[curr];
    for (let i = 0; i < count; i += 1) {
      const n = ctx.nbrs[base + i];
      if (ctx.grid[n] === CELL_EMPTY && distToT[n] === INF_DIST) {
        distToT[n] = nextD;
        queue[tail] = n;
        tail += 1;
      }
    }
  }

  return distToT;
}

/**
 * Quick reachability test from an already-occupied cell u to target piece t
 * using only remaining CELL_EMPTY cells.
 */
function canReachTargetFromCell(ctx: SolverContext, u: number, t: number): boolean {
  const width = ctx.width;
  if (isOrthogonallyAdjacentIdx(width, u, t)) {
    return true;
  }
  const stamp = nextStamp(ctx);
  const queue = ctx.bfsQueue;
  const bfsStamp = ctx.bfsStamp;
  let head = 0;
  let tail = 0;

  const uBase = u * 4;
  const uCount = ctx.nbrCount[u];
  for (let i = 0; i < uCount; i += 1) {
    const n = ctx.nbrs[uBase + i];
    if (ctx.grid[n] === CELL_EMPTY && bfsStamp[n] !== stamp) {
      if (isOrthogonallyAdjacentIdx(width, n, t)) {
        return true;
      }
      bfsStamp[n] = stamp;
      queue[tail] = n;
      tail += 1;
    }
  }

  while (head < tail) {
    const curr = queue[head];
    head += 1;
    const base = curr * 4;
    const count = ctx.nbrCount[curr];
    for (let i = 0; i < count; i += 1) {
      const n = ctx.nbrs[base + i];
      if (ctx.grid[n] === CELL_EMPTY && bfsStamp[n] !== stamp) {
        if (isOrthogonallyAdjacentIdx(width, n, t)) {
          return true;
        }
        bfsStamp[n] = stamp;
        queue[tail] = n;
        tail += 1;
      }
    }
  }

  return false;
}

/**
 * Sound outer-face planar A-B-A-B crossing detector.
 * Returns true iff a proven planar crossing obstruction exists among unrouted paired colors.
 */
function hasOuterFacePlanarCrossing(ctx: SolverContext): boolean {
  let unroutedPairedCount = 0;
  for (let i = 0; i < ctx.paired.length; i += 1) {
    if (!ctx.paired[i].routed) {
      unroutedPairedCount += 1;
    }
  }
  if (unroutedPairedCount < 2) {
    return false;
  }

  const size = ctx.size;
  const width = ctx.width;
  const height = ctx.height;
  const ofInGraph = ctx.ofInGraph;
  const ofCompTag = ctx.ofCompTag;
  const ofVisitCount = ctx.ofVisitCount;
  const ofOrder = ctx.ofOrder;
  const ofColorMask = ctx.ofColorMask;

  ofInGraph.fill(0);
  ofCompTag.fill(0);
  ofVisitCount.fill(0);
  ofColorMask.fill(-1);

  for (let idx = 0; idx < size; idx += 1) {
    if (ctx.grid[idx] === CELL_EMPTY) {
      ofInGraph[idx] = 1;
    }
  }

  for (let i = 0; i < ctx.paired.length; i += 1) {
    const p = ctx.paired[i];
    if (!p.routed) {
      ofInGraph[p.s] = 1;
      ofInGraph[p.t] = 1;
      ofColorMask[p.s] = i;
      ofColorMask[p.t] = i;
    }
  }

  const queue = ctx.bfsQueue;
  const maxSteps = 4 * size + 4;
  let compTagId = 0;

  // Scan row-major: first unvisited vertex v0 in each component has minimum (r, c)
  // so Up and Left are guaranteed to lie in the unbounded exterior face.
  for (let v0 = 0; v0 < size; v0 += 1) {
    if (ofInGraph[v0] === 0 || ofCompTag[v0] !== 0) {
      continue;
    }

    compTagId += 1;

    // BFS component C to tag membership, clear visit counts, and count endpoints
    let head = 0;
    let tail = 0;
    ofCompTag[v0] = compTagId;
    ofVisitCount[v0] = 0;
    queue[tail] = v0;
    tail += 1;
    let endpointCount = ofColorMask[v0] >= 0 ? 1 : 0;

    while (head < tail) {
      const curr = queue[head];
      head += 1;
      const base = curr * 4;
      const count = ctx.nbrCount[curr];
      for (let i = 0; i < count; i += 1) {
        const n = ctx.nbrs[base + i];
        if (ofInGraph[n] !== 0 && ofCompTag[n] === 0) {
          ofCompTag[n] = compTagId;
          ofVisitCount[n] = 0;
          if (ofColorMask[n] >= 0) {
            endpointCount += 1;
          }
          queue[tail] = n;
          tail += 1;
        }
      }
    }

    if (endpointCount < 4) {
      continue;
    }

    // Determine initial clockwise direction leaving v0 (Right=0 first, then Down=1)
    const v0R = Math.floor(v0 / width);
    const v0C = v0 - v0R * width;
    let startDir = -1;
    if (v0C + 1 < width && ofInGraph[v0 + 1] !== 0) {
      startDir = 0;
    } else if (v0R + 1 < height && ofInGraph[v0 + width] !== 0) {
      startDir = 1;
    }
    if (startDir === -1) {
      continue;
    }

    // Walk clockwise around the outer face keeping the unbounded exterior on the left
    let curr = v0;
    let dir = startDir;
    let step = 0;
    let closedProperly = false;

    while (step < maxSteps) {
      ofVisitCount[curr] += 1;
      ofOrder[curr] = step;
      step += 1;

      const currR = Math.floor(curr / width);
      const currC = curr - currR * width;
      const nextR = currR + CW_DR[dir];
      const nextC = currC + CW_DC[dir];
      curr = nextR * width + nextC;

      // Pick sharpest left turn first: (dir+3)&3, dir, (dir+1)&3, (dir+2)&3
      let nextDir = -1;
      const cR = Math.floor(curr / width);
      const cC = curr - cR * width;
      for (let turn = 0; turn < 4; turn += 1) {
        const candDir = (dir + 3 + turn) & 3;
        const nr = cR + CW_DR[candDir];
        const nc = cC + CW_DC[candDir];
        if (nr >= 0 && nr < height && nc >= 0 && nc < width && ofInGraph[nr * width + nc] !== 0) {
          nextDir = candDir;
          break;
        }
      }

      if (nextDir === -1) {
        break;
      }
      if (curr === v0 && nextDir === startDir) {
        closedProperly = true;
        break;
      }
      dir = nextDir;
    }

    if (!closedProperly) {
      continue;
    }

    // Collect intervals [minPos, maxPos] for unrouted paired tasks strictly on the outer face
    const intervalsA: number[] = [];
    const intervalsB: number[] = [];
    for (let i = 0; i < ctx.paired.length; i += 1) {
      const p = ctx.paired[i];
      if (p.routed) {
        continue;
      }
      if (
        ofCompTag[p.s] === compTagId &&
        ofCompTag[p.t] === compTagId &&
        ofVisitCount[p.s] === 1 &&
        ofVisitCount[p.t] === 1
      ) {
        const posS = ofOrder[p.s];
        const posT = ofOrder[p.t];
        if (posS < posT) {
          intervalsA.push(posS);
          intervalsB.push(posT);
        } else {
          intervalsA.push(posT);
          intervalsB.push(posS);
        }
      }
    }

    for (let i = 0; i < intervalsA.length; i += 1) {
      const a1 = intervalsA[i];
      const a2 = intervalsB[i];
      for (let j = i + 1; j < intervalsA.length; j += 1) {
        const b1 = intervalsA[j];
        const b2 = intervalsB[j];
        if ((a1 < b1 && b1 < a2 && a2 < b2) || (b1 < a1 && a1 < b2 && b2 < a2)) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * 100% sound feasibility check + MRV next-task selection.
 */
function checkFeasibility(ctx: SolverContext, runPlanarCheck: boolean): FeasibilityOutcome {
  let unroutedPairedCount = 0;
  let unroutedUnpairedCount = 0;

  for (let i = 0; i < ctx.paired.length; i += 1) {
    if (!ctx.paired[i].routed) {
      unroutedPairedCount += 1;
    }
  }
  for (let i = 0; i < ctx.unpaired.length; i += 1) {
    if (!ctx.unpaired[i].routed) {
      unroutedUnpairedCount += 1;
    }
  }

  if (unroutedPairedCount === 0 && unroutedUnpairedCount === 0) {
    return {
      ok: true,
      reason: '',
      nextKind: 'none',
      nextTaskIndex: -1,
      totalMinEmpty: 0,
    };
  }

  // 1. Static quick area bound
  let minStaticEmpty = unroutedUnpairedCount * 5;
  for (let i = 0; i < ctx.paired.length; i += 1) {
    const p = ctx.paired[i];
    if (!p.routed) {
      minStaticEmpty += p.minInterior;
    }
  }
  if (minStaticEmpty > ctx.emptyCount) {
    return {
      ok: false,
      reason: 'area-overflow',
      nextKind: 'none',
      nextTaskIndex: -1,
      totalMinEmpty: minStaticEmpty,
    };
  }

  // 2. Row & column cut capacity check for unrouted paired tasks
  if (unroutedPairedCount > 0) {
    for (let r = 1; r < ctx.height - 1; r += 1) {
      let crossings = 0;
      for (let i = 0; i < ctx.paired.length; i += 1) {
        const p = ctx.paired[i];
        if (p.routed) {
          continue;
        }
        const minR = p.sR < p.tR ? p.sR : p.tR;
        const maxR = p.sR > p.tR ? p.sR : p.tR;
        if (minR < r && maxR > r) {
          crossings += 1;
        }
      }
      if (crossings > ctx.rowEmptyCount[r]) {
        return {
          ok: false,
          reason: 'row-cut-capacity',
          nextKind: 'none',
          nextTaskIndex: -1,
          totalMinEmpty: minStaticEmpty,
        };
      }
    }

    for (let c = 1; c < ctx.width - 1; c += 1) {
      let crossings = 0;
      for (let i = 0; i < ctx.paired.length; i += 1) {
        const p = ctx.paired[i];
        if (p.routed) {
          continue;
        }
        const minC = p.sC < p.tC ? p.sC : p.tC;
        const maxC = p.sC > p.tC ? p.sC : p.tC;
        if (minC < c && maxC > c) {
          crossings += 1;
        }
      }
      if (crossings > ctx.colEmptyCount[c]) {
        return {
          ok: false,
          reason: 'col-cut-capacity',
          nextKind: 'none',
          nextTaskIndex: -1,
          totalMinEmpty: minStaticEmpty,
        };
      }
    }
  }

  // 3. Label 4-connected components of CELL_EMPTY
  const compId = ctx.compId;
  const compSize = ctx.compSize;
  const compEven = ctx.compEven;
  const compOdd = ctx.compOdd;
  compId.fill(-1);

  let numComps = 0;
  const queue = ctx.bfsQueue;
  for (let idx = 0; idx < ctx.size; idx += 1) {
    if (ctx.grid[idx] !== CELL_EMPTY || compId[idx] !== -1) {
      continue;
    }
    const cid = numComps;
    numComps += 1;
    let sizeCount = 0;
    let evenCount = 0;
    let oddCount = 0;
    let head = 0;
    let tail = 0;
    compId[idx] = cid;
    queue[tail] = idx;
    tail += 1;

    while (head < tail) {
      const curr = queue[head];
      head += 1;
      sizeCount += 1;
      if (ctx.cellParity[curr] === 0) {
        evenCount += 1;
      } else {
        oddCount += 1;
      }
      const base = curr * 4;
      const count = ctx.nbrCount[curr];
      for (let i = 0; i < count; i += 1) {
        const n = ctx.nbrs[base + i];
        if (ctx.grid[n] === CELL_EMPTY && compId[n] === -1) {
          compId[n] = cid;
          queue[tail] = n;
          tail += 1;
        }
      }
    }

    compSize[cid] = sizeCount;
    compEven[cid] = evenCount;
    compOdd[cid] = oddCount;
  }

  // 4. Dynamic BFS distance bound + valid component sets for paired tasks
  let totalMinEmpty = unroutedUnpairedCount * 5;
  const sComps: number[] = [];

  for (let i = 0; i < ctx.paired.length; i += 1) {
    const p = ctx.paired[i];
    if (p.routed) {
      continue;
    }

    // Collect distinct empty components adjacent to s
    sComps.length = 0;
    const sBase = p.s * 4;
    const sCount = ctx.nbrCount[p.s];
    for (let k = 0; k < sCount; k += 1) {
      const cid = compId[ctx.nbrs[sBase + k]];
      if (cid !== -1 && !sComps.includes(cid)) {
        sComps.push(cid);
      }
    }
    if (sComps.length === 0) {
      return {
        ok: false,
        reason: 'boxed-in-piece',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }

    // Intersect with empty components adjacent to t
    const validComps = p.validComps;
    validComps.length = 0;
    const tBase = p.t * 4;
    const tCount = ctx.nbrCount[p.t];
    for (let k = 0; k < tCount; k += 1) {
      const cid = compId[ctx.nbrs[tBase + k]];
      if (cid !== -1 && sComps.includes(cid) && !validComps.includes(cid)) {
        validComps.push(cid);
      }
    }
    if (validComps.length === 0) {
      return {
        ok: false,
        reason: 'disconnected-pair',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }

    const bfsLen = bfsMinInteriorEmpty(ctx, p.s, p.t);
    if (bfsLen === INF_DIST) {
      return {
        ok: false,
        reason: 'disconnected-pair',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }

    const reqEmpty = bfsLen > p.minInterior ? bfsLen : p.minInterior;
    const { reqEven, reqOdd } = computeParityRequirements(p.sameParity, p.sParity, reqEmpty);
    p.reqEmpty = reqEmpty;
    p.reqEven = reqEven;
    p.reqOdd = reqOdd;
    totalMinEmpty += reqEmpty;

    // Filter validComps by size & parity
    let writeIdx = 0;
    for (let k = 0; k < validComps.length; k += 1) {
      const cid = validComps[k];
      if (
        compSize[cid] >= reqEmpty &&
        compEven[cid] >= reqEven &&
        compOdd[cid] >= reqOdd
      ) {
        validComps[writeIdx] = cid;
        writeIdx += 1;
      }
    }
    validComps.length = writeIdx;
    if (validComps.length === 0) {
      return {
        ok: false,
        reason: 'component-capacity',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }
  }

  if (totalMinEmpty > ctx.emptyCount) {
    return {
      ok: false,
      reason: 'area-overflow',
      nextKind: 'none',
      nextTaskIndex: -1,
      totalMinEmpty,
    };
  }

  // 5. Valid component sets for unpaired tasks
  for (let i = 0; i < ctx.unpaired.length; i += 1) {
    const u = ctx.unpaired[i];
    if (u.routed) {
      continue;
    }
    const validComps = u.validComps;
    validComps.length = 0;
    const sBase = u.s * 4;
    const sCount = ctx.nbrCount[u.s];
    let hasAdjEmpty = false;
    for (let k = 0; k < sCount; k += 1) {
      const cid = compId[ctx.nbrs[sBase + k]];
      if (cid !== -1) {
        hasAdjEmpty = true;
        if (
          !validComps.includes(cid) &&
          compSize[cid] >= u.reqEmpty &&
          compEven[cid] >= u.reqEven &&
          compOdd[cid] >= u.reqOdd
        ) {
          validComps.push(cid);
        }
      }
    }
    if (!hasAdjEmpty) {
      return {
        ok: false,
        reason: 'boxed-in-piece',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }
    if (validComps.length === 0) {
      return {
        ok: false,
        reason: 'unpaired-no-space',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }
  }

  // 6. Bridging-safe fixed-point component capacity propagation
  const remCap = ctx.remCap;
  const remEven = ctx.remEven;
  const remOdd = ctx.remOdd;
  for (let cid = 0; cid < numComps; cid += 1) {
    remCap[cid] = compSize[cid];
    remEven[cid] = compEven[cid];
    remOdd[cid] = compOdd[cid];
  }

  // Track which tasks are already committed during propagation
  const pairedAssigned = new Uint8Array(ctx.paired.length);
  const unpairedAssigned = new Uint8Array(ctx.unpaired.length);

  let changed = true;
  while (changed) {
    changed = false;

    for (let i = 0; i < ctx.paired.length; i += 1) {
      const p = ctx.paired[i];
      if (p.routed || pairedAssigned[i] !== 0) {
        continue;
      }
      if (p.validComps.length === 1) {
        const cid = p.validComps[0];
        remCap[cid] -= p.reqEmpty;
        remEven[cid] -= p.reqEven;
        remOdd[cid] -= p.reqOdd;
        if (remCap[cid] < 0 || remEven[cid] < 0 || remOdd[cid] < 0) {
          return {
            ok: false,
            reason: 'component-capacity',
            nextKind: 'none',
            nextTaskIndex: -1,
            totalMinEmpty,
          };
        }
        pairedAssigned[i] = 1;
        changed = true;
      }
    }

    for (let i = 0; i < ctx.unpaired.length; i += 1) {
      const u = ctx.unpaired[i];
      if (u.routed || unpairedAssigned[i] !== 0) {
        continue;
      }
      if (u.validComps.length === 1) {
        const cid = u.validComps[0];
        remCap[cid] -= u.reqEmpty;
        remEven[cid] -= u.reqEven;
        remOdd[cid] -= u.reqOdd;
        if (remCap[cid] < 0 || remEven[cid] < 0 || remOdd[cid] < 0) {
          return {
            ok: false,
            reason: 'component-capacity',
            nextKind: 'none',
            nextTaskIndex: -1,
            totalMinEmpty,
          };
        }
        unpairedAssigned[i] = 1;
        changed = true;
      }
    }

    if (changed) {
      for (let i = 0; i < ctx.paired.length; i += 1) {
        const p = ctx.paired[i];
        if (p.routed || pairedAssigned[i] !== 0) {
          continue;
        }
        const vc = p.validComps;
        let writeIdx = 0;
        for (let k = 0; k < vc.length; k += 1) {
          const cid = vc[k];
          if (
            remCap[cid] >= p.reqEmpty &&
            remEven[cid] >= p.reqEven &&
            remOdd[cid] >= p.reqOdd
          ) {
            vc[writeIdx] = cid;
            writeIdx += 1;
          }
        }
        if (writeIdx !== vc.length) {
          vc.length = writeIdx;
          if (writeIdx === 0) {
            return {
              ok: false,
              reason: 'component-capacity',
              nextKind: 'none',
              nextTaskIndex: -1,
              totalMinEmpty,
            };
          }
          changed = true;
        }
      }

      for (let i = 0; i < ctx.unpaired.length; i += 1) {
        const u = ctx.unpaired[i];
        if (u.routed || unpairedAssigned[i] !== 0) {
          continue;
        }
        const vc = u.validComps;
        let writeIdx = 0;
        for (let k = 0; k < vc.length; k += 1) {
          const cid = vc[k];
          if (
            remCap[cid] >= u.reqEmpty &&
            remEven[cid] >= u.reqEven &&
            remOdd[cid] >= u.reqOdd
          ) {
            vc[writeIdx] = cid;
            writeIdx += 1;
          }
        }
        if (writeIdx !== vc.length) {
          vc.length = writeIdx;
          if (writeIdx === 0) {
            return {
              ok: false,
              reason: 'component-capacity',
              nextKind: 'none',
              nextTaskIndex: -1,
              totalMinEmpty,
            };
          }
          changed = true;
        }
      }
    }
  }

  // Usable-slack check over remaining multi-option tasks
  let multiReqEmpty = 0;
  let multiReqEven = 0;
  let multiReqOdd = 0;
  const compUsedFlag = ctx.compUsedFlag;
  for (let cid = 0; cid < numComps; cid += 1) {
    compUsedFlag[cid] = 0;
  }

  for (let i = 0; i < ctx.paired.length; i += 1) {
    const p = ctx.paired[i];
    if (p.routed || pairedAssigned[i] !== 0) {
      continue;
    }
    multiReqEmpty += p.reqEmpty;
    multiReqEven += p.reqEven;
    multiReqOdd += p.reqOdd;
    for (let k = 0; k < p.validComps.length; k += 1) {
      compUsedFlag[p.validComps[k]] = 1;
    }
  }

  for (let i = 0; i < ctx.unpaired.length; i += 1) {
    const u = ctx.unpaired[i];
    if (u.routed || unpairedAssigned[i] !== 0) {
      continue;
    }
    multiReqEmpty += u.reqEmpty;
    multiReqEven += u.reqEven;
    multiReqOdd += u.reqOdd;
    for (let k = 0; k < u.validComps.length; k += 1) {
      compUsedFlag[u.validComps[k]] = 1;
    }
  }

  if (multiReqEmpty > 0) {
    let usableCap = 0;
    let usableEven = 0;
    let usableOdd = 0;
    for (let cid = 0; cid < numComps; cid += 1) {
      if (compUsedFlag[cid] !== 0) {
        usableCap += remCap[cid];
        usableEven += remEven[cid];
        usableOdd += remOdd[cid];
      }
    }
    if (multiReqEmpty > usableCap || multiReqEven > usableEven || multiReqOdd > usableOdd) {
      return {
        ok: false,
        reason: 'component-capacity',
        nextKind: 'none',
        nextTaskIndex: -1,
        totalMinEmpty,
      };
    }
  }

  // 7. Outer-face planar crossing detection
  if (runPlanarCheck && unroutedPairedCount >= 2 && hasOuterFacePlanarCrossing(ctx)) {
    return {
      ok: false,
      reason: 'planar-crossing',
      nextKind: 'none',
      nextTaskIndex: -1,
      totalMinEmpty,
    };
  }

  // 8. MRV (fail-first) next task selection: paired before unpaired
  if (unroutedPairedCount > 0) {
    let bestIdx = -1;
    let bestComps = INF_DIST;
    let bestMinDeg = INF_DIST;
    let bestReq = INF_DIST;

    for (let i = 0; i < ctx.paired.length; i += 1) {
      const p = ctx.paired[i];
      if (p.routed) {
        continue;
      }
      const vcLen = p.validComps.length;
      const degS = freeEmptyDegree(ctx, p.s);
      const degT = freeEmptyDegree(ctx, p.t);
      const minDeg = degS < degT ? degS : degT;
      if (
        vcLen < bestComps ||
        (vcLen === bestComps &&
          (minDeg < bestMinDeg || (minDeg === bestMinDeg && p.reqEmpty < bestReq)))
      ) {
        bestComps = vcLen;
        bestMinDeg = minDeg;
        bestReq = p.reqEmpty;
        bestIdx = i;
      }
    }

    return {
      ok: true,
      reason: '',
      nextKind: 'paired',
      nextTaskIndex: bestIdx,
      totalMinEmpty,
    };
  }

  // Otherwise pick most constrained unpaired task
  let bestIdx = -1;
  let bestComps = INF_DIST;
  let bestSmallestComp = INF_DIST;
  let bestDeg = INF_DIST;

  for (let i = 0; i < ctx.unpaired.length; i += 1) {
    const u = ctx.unpaired[i];
    if (u.routed) {
      continue;
    }
    const vcLen = u.validComps.length;
    let smallestComp = INF_DIST;
    for (let k = 0; k < vcLen; k += 1) {
      const sz = compSize[u.validComps[k]];
      if (sz < smallestComp) {
        smallestComp = sz;
      }
    }
    const deg = freeEmptyDegree(ctx, u.s);
    if (
      vcLen < bestComps ||
      (vcLen === bestComps &&
        (smallestComp < bestSmallestComp ||
          (smallestComp === bestSmallestComp && deg < bestDeg)))
    ) {
      bestComps = vcLen;
      bestSmallestComp = smallestComp;
      bestDeg = deg;
      bestIdx = i;
    }
  }

  return {
    ok: true,
    reason: '',
    nextKind: 'unpaired',
    nextTaskIndex: bestIdx,
    totalMinEmpty,
  };
}

/**
 * Finds bounded paired-path candidates via iterative-deepening DFS (+2 parity step).
 * Returns candidate interior cell arrays.
 */
function findPairedCandidates(
  ctx: SolverContext,
  task: PairedTask,
  maxAllowedInterior: number,
  maxCandidates: number,
  slackAfterFirst: number,
  localNodeCap: number,
  markTruncation: boolean,
  preferClearance = false,
  startInteriorOverride?: number,
): number[][] {
  const candidates: number[][] = [];
  const distToT = computeDistToTarget(ctx, task.t);

  // Determine upper bound on path interior length based on largest valid component
  let maxCompSize = 0;
  for (let i = 0; i < task.validComps.length; i += 1) {
    const sz = ctx.compSize[task.validComps[i]];
    if (sz > maxCompSize) {
      maxCompSize = sz;
    }
  }
  const upperInterior = Math.min(maxAllowedInterior, maxCompSize);
  const startInterior = startInteriorOverride ?? task.reqEmpty;
  if (startInterior > upperInterior) {
    return candidates;
  }

  let localNodes = 0;
  let firstFoundInterior = -1;
  let hitCap = false;
  const pathBuf: number[] = [];

  function dfsFixedLength(curr: number, depth: number, targetInterior: number): void {
    if (hitCap || ctx.budgetExhausted) {
      return;
    }
    if (candidates.length >= maxCandidates) {
      hitCap = true;
      return;
    }

    const base = curr * 4;
    const count = ctx.nbrCount[curr];

    // Collect and sort valid empty neighbors (up to 4)
    let n0 = -1;
    let n1 = -1;
    let n2 = -1;
    let n3 = -1;
    let k0 = INF_DIST;
    let k1 = INF_DIST;
    let k2 = INF_DIST;
    let k3 = INF_DIST;
    let candCount = 0;

    const remainingAfterNext = targetInterior - (depth + 1);

    for (let i = 0; i < count; i += 1) {
      const n = ctx.nbrs[base + i];
      if (ctx.grid[n] !== CELL_EMPTY) {
        continue;
      }
      const dToT = distToT[n];
      if (dToT === INF_DIST || dToT > remainingAfterNext) {
        continue;
      }
      if (remainingAfterNext === 0 && dToT !== 0) {
        continue;
      }
      const deg = freeEmptyDegree(ctx, n);
      const key = preferClearance
        ? (dToT << 4) | (4 - deg)
        : (deg << 16) | dToT;
      if (candCount === 0) {
        n0 = n;
        k0 = key;
      } else if (candCount === 1) {
        n1 = n;
        k1 = key;
      } else if (candCount === 2) {
        n2 = n;
        k2 = key;
      } else {
        n3 = n;
        k3 = key;
      }
      candCount += 1;
    }

    if (candCount === 0) {
      return;
    }

    // Small insertion sort on at most 4 items
    const order = [n0, n1, n2, n3];
    const keys = [k0, k1, k2, k3];
    for (let i = 1; i < candCount; i += 1) {
      const kv = keys[i];
      const nv = order[i];
      let j = i - 1;
      while (j >= 0 && keys[j] > kv) {
        keys[j + 1] = keys[j];
        order[j + 1] = order[j];
        j -= 1;
      }
      keys[j + 1] = kv;
      order[j + 1] = nv;
    }

    for (let i = 0; i < candCount; i += 1) {
      if (hitCap || ctx.budgetExhausted) {
        return;
      }
      if (!consumeNode(ctx)) {
        return;
      }
      localNodes += 1;
      if (localNodes >= localNodeCap) {
        hitCap = true;
        return;
      }

      const next = order[i];
      markOccupied(ctx, next);
      pathBuf.push(next);

      if (depth + 1 === targetInterior) {
        candidates.push(pathBuf.slice());
        if (firstFoundInterior === -1) {
          firstFoundInterior = targetInterior;
        }
        if (candidates.length >= maxCandidates) {
          hitCap = true;
        }
      } else {
        dfsFixedLength(next, depth + 1, targetInterior);
      }

      pathBuf.pop();
      unmarkOccupied(ctx, next);
    }
  }

  for (
    let targetInterior = startInterior;
    targetInterior <= upperInterior;
    targetInterior += 2
  ) {
    if (ctx.budgetExhausted) {
      break;
    }
    if (firstFoundInterior !== -1 && targetInterior > firstFoundInterior + slackAfterFirst) {
      if (markTruncation) {
        ctx.wasTruncated = true;
      }
      break;
    }

    dfsFixedLength(task.s, 0, targetInterior);

    if (hitCap) {
      if (markTruncation) {
        ctx.wasTruncated = true;
      }
      break;
    }
  }

  return candidates;
}

function sameIntArray(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Generates paired candidates combining wall-hugging, open-clearance routing,
 * internally vertex-disjoint homotopy alternates (around obstacles/crossings),
 * and midpoint-exclusion diversity candidates.
 */
function generatePairedCandidatesWithDiversity(
  ctx: SolverContext,
  task: PairedTask,
  maxAllowedInterior: number,
  config: StageConfig,
): number[][] {
  const candidates = findPairedCandidates(
    ctx,
    task,
    maxAllowedInterior,
    config.maxPairedCandidates,
    config.pairedSlackAfterFirst,
    config.pairedLocalNodeCap,
    true,
    false,
  );

  if (candidates.length === 0 || ctx.budgetExhausted) {
    return candidates;
  }

  let insertPos = 1;
  const insertIfUnique = (altPath: number[]): void => {
    for (let i = 0; i < candidates.length; i += 1) {
      if (sameIntArray(candidates[i], altPath)) {
        return;
      }
    }
    candidates.splice(insertPos, 0, altPath);
    insertPos += 1;
  };

  // 1. Discover up to 2 internally vertex-disjoint alternate paths (distinct homotopy classes:
  //    e.g., routing over top vs through middle vs under bottom, or clockwise vs CCW around holes).
  const blockedHomotopyCells: number[] = [];
  let prevPath: number[] | null = candidates[0];
  for (let round = 0; round < 2 && prevPath !== null && !ctx.budgetExhausted; round += 1) {
    for (let k = 0; k < prevPath.length; k += 1) {
      const cell = prevPath[k];
      if (ctx.grid[cell] === CELL_EMPTY) {
        markOccupied(ctx, cell);
        blockedHomotopyCells.push(cell);
      }
    }

    const altBfs = bfsMinInteriorEmpty(ctx, task.s, task.t);
    if (altBfs === INF_DIST) {
      break;
    }

    const altStart = altBfs > task.minInterior ? altBfs : task.minInterior;
    if (altStart > maxAllowedInterior) {
      break;
    }

    const altPaths = findPairedCandidates(
      ctx,
      task,
      maxAllowedInterior,
      1,
      2,
      config.diversityNodeCap,
      false,
      false,
      altStart,
    );
    if (altPaths.length > 0) {
      insertIfUnique(altPaths[0]);
      prevPath = altPaths[0];
    } else {
      prevPath = null;
    }
  }
  for (let k = blockedHomotopyCells.length - 1; k >= 0; k -= 1) {
    unmarkOccupied(ctx, blockedHomotopyCells[k]);
  }

  // 2. Add open-lane / clearance-preferring candidates to avoid trapping border pieces
  if (!ctx.budgetExhausted) {
    const clearance = findPairedCandidates(
      ctx,
      task,
      maxAllowedInterior,
      2,
      config.pairedSlackAfterFirst,
      config.diversityNodeCap,
      false,
      true,
    );
    for (let i = 0; i < clearance.length; i += 1) {
      insertIfUnique(clearance[i]);
    }
  }

  // 3. Midpoint-exclusion diversity for tight waist/corridor alternatives
  const basePath = candidates[0];
  if (basePath.length < 3 || config.diversityExcludePoints <= 0) {
    return candidates;
  }

  const blockIndices: number[] =
    config.diversityExcludePoints === 1
      ? [basePath[basePath.length >> 1]]
      : [
          basePath[Math.floor(basePath.length / 3)],
          basePath[Math.floor((basePath.length * 2) / 3)],
        ];

  for (let b = 0; b < blockIndices.length; b += 1) {
    if (ctx.budgetExhausted) {
      break;
    }
    const blocked = blockIndices[b];
    if (ctx.grid[blocked] !== CELL_EMPTY) {
      continue;
    }
    markOccupied(ctx, blocked);
    const altBfs = bfsMinInteriorEmpty(ctx, task.s, task.t);
    if (altBfs !== INF_DIST) {
      const altStart = altBfs > task.minInterior ? altBfs : task.minInterior;
      if (altStart <= maxAllowedInterior) {
        const alt = findPairedCandidates(
          ctx,
          task,
          maxAllowedInterior,
          1,
          config.pairedSlackAfterFirst,
          config.diversityNodeCap,
          false,
          false,
          altStart,
        );
        if (alt.length > 0) {
          insertIfUnique(alt[0]);
        }
      }
    }
    unmarkOccupied(ctx, blocked);
  }

  return candidates;
}

interface ScoredPath {
  cells: number[];
  score: number;
}

/**
 * Enumerates ALL 5-empty-cell simple paths starting at unpaired task.s (<= 324 total),
 * sorted by wall-hugging / dead-end tucking compactness descending.
 */
function enumerateUnpairedLength6Paths(ctx: SolverContext, task: UnpairedTask): number[][] {
  const results: ScoredPath[] = [];
  const pathBuf = [0, 0, 0, 0, 0];

  function dfs(curr: number, depth: number, compactness: number): void {
    if (ctx.budgetExhausted) {
      return;
    }
    const base = curr * 4;
    const count = ctx.nbrCount[curr];
    for (let i = 0; i < count; i += 1) {
      const n = ctx.nbrs[base + i];
      if (ctx.grid[n] !== CELL_EMPTY) {
        continue;
      }
      if (!consumeNode(ctx)) {
        return;
      }
      markOccupied(ctx, n);
      pathBuf[depth] = n;
      const deg = freeEmptyDegree(ctx, n);
      const nextComp = compactness + (4 - deg);

      if (depth === 4) {
        const endBonus = deg <= 1 ? 3 : 0;
        results.push({
          cells: pathBuf.slice(),
          score: nextComp + endBonus,
        });
      } else {
        dfs(n, depth + 1, nextComp);
      }

      unmarkOccupied(ctx, n);
    }
  }

  dfs(task.s, 0, 0);

  results.sort((a, b) => b.score - a.score);
  return results.map((entry) => entry.cells);
}

/**
 * Stages 1 & 2: bounded heuristic search with truncation tracking.
 */
function searchHeuristic(ctx: SolverContext, config: StageConfig): boolean {
  if (!checkTimeBudget(ctx)) {
    return false;
  }

  const feasibility = checkFeasibility(ctx, true);
  if (!feasibility.ok) {
    return false;
  }
  if (feasibility.nextKind === 'none') {
    return true;
  }

  if (feasibility.nextKind === 'paired') {
    const task = ctx.paired[feasibility.nextTaskIndex];
    const minOthers = feasibility.totalMinEmpty - task.reqEmpty;
    const maxAllowedInterior = ctx.emptyCount - minOthers;
    const candidates = generatePairedCandidatesWithDiversity(
      ctx,
      task,
      maxAllowedInterior,
      config,
    );

    for (let i = 0; i < candidates.length; i += 1) {
      if (ctx.budgetExhausted) {
        return false;
      }
      const pathInterior = candidates[i];
      for (let k = 0; k < pathInterior.length; k += 1) {
        markOccupied(ctx, pathInterior[k]);
      }
      task.routed = true;
      task.pathInterior = pathInterior;

      if (searchHeuristic(ctx, config)) {
        return true;
      }

      task.routed = false;
      task.pathInterior = [];
      for (let k = pathInterior.length - 1; k >= 0; k -= 1) {
        unmarkOccupied(ctx, pathInterior[k]);
      }
    }

    return false;
  }

  // Unpaired task
  const task = ctx.unpaired[feasibility.nextTaskIndex];
  const allPaths = enumerateUnpairedLength6Paths(ctx, task);
  const limit = Math.min(allPaths.length, config.maxUnpairedCandidates);
  if (allPaths.length > limit) {
    ctx.wasTruncated = true;
  }

  for (let i = 0; i < limit; i += 1) {
    if (ctx.budgetExhausted) {
      return false;
    }
    const pathCells = allPaths[i];
    for (let k = 0; k < pathCells.length; k += 1) {
      markOccupied(ctx, pathCells[k]);
    }
    task.routed = true;
    task.pathCells = pathCells;

    if (searchHeuristic(ctx, config)) {
      return true;
    }

    task.routed = false;
    task.pathCells = [];
    for (let k = pathCells.length - 1; k >= 0; k -= 1) {
      unmarkOccupied(ctx, pathCells[k]);
    }
  }

  return false;
}

/**
 * Stage 3: Complete uncapped streaming DFS backstop.
 * Uses Minimal-Prefix Dominance for paired paths and exact length-6 sufficiency
 * for unpaired paths. Zero heuristic truncation — returning false without
 * budgetExhausted is a 100% sound proof of impossibility.
 */
function searchExact(ctx: SolverContext): boolean {
  if (!checkTimeBudget(ctx)) {
    return false;
  }

  const feasibility = checkFeasibility(ctx, true);
  if (!feasibility.ok) {
    return false;
  }
  if (feasibility.nextKind === 'none') {
    return true;
  }

  if (feasibility.nextKind === 'paired') {
    const task = ctx.paired[feasibility.nextTaskIndex];
    const minOthers = feasibility.totalMinEmpty - task.reqEmpty;
    const maxAllowedInterior = ctx.emptyCount - minOthers;
    const distToT = computeDistToTarget(ctx, task.t);
    const width = ctx.width;
    const pathBuf: number[] = [];

    const streamPaired = (curr: number, depth: number): boolean => {
      if (ctx.budgetExhausted) {
        return false;
      }

      // If we can legally close to target t right now, try closing first.
      // By Minimal-Prefix Dominance, if closing fails without budget exhaustion,
      // no longer extension of this exact prefix can succeed.
      if (depth >= task.minInterior && isOrthogonallyAdjacentIdx(width, curr, task.t)) {
        task.routed = true;
        task.pathInterior = pathBuf.slice();
        if (searchExact(ctx)) {
          return true;
        }
        task.routed = false;
        task.pathInterior = [];
        return false;
      }

      if (depth >= maxAllowedInterior) {
        return false;
      }

      // Periodic reachability check to prune self-trapped prefixes early
      if (depth > 0 && (depth & 3) === 0 && !canReachTargetFromCell(ctx, curr, task.t)) {
        return false;
      }

      const base = curr * 4;
      const count = ctx.nbrCount[curr];
      const order: number[] = [];
      const keys: number[] = [];

      for (let i = 0; i < count; i += 1) {
        const n = ctx.nbrs[base + i];
        if (ctx.grid[n] !== CELL_EMPTY) {
          continue;
        }
        const dToT = distToT[n];
        if (dToT === INF_DIST || depth + 1 + dToT > maxAllowedInterior) {
          continue;
        }
        // Order by (distToT asc, freeEmptyDegree asc)
        const key = (dToT << 4) | freeEmptyDegree(ctx, n);
        order.push(n);
        keys.push(key);
      }

      for (let i = 1; i < order.length; i += 1) {
        const kv = keys[i];
        const nv = order[i];
        let j = i - 1;
        while (j >= 0 && keys[j] > kv) {
          keys[j + 1] = keys[j];
          order[j + 1] = order[j];
          j -= 1;
        }
        keys[j + 1] = kv;
        order[j + 1] = nv;
      }

      for (let i = 0; i < order.length; i += 1) {
        if (!consumeNode(ctx)) {
          return false;
        }
        const next = order[i];
        markOccupied(ctx, next);
        pathBuf.push(next);

        if (streamPaired(next, depth + 1)) {
          return true;
        }

        pathBuf.pop();
        unmarkOccupied(ctx, next);
        if (ctx.budgetExhausted) {
          return false;
        }
      }

      return false;
    };

    return streamPaired(task.s, 0);
  }

  // Unpaired task: try ALL 5-empty-cell simple paths (complete by length-6 sufficiency)
  const task = ctx.unpaired[feasibility.nextTaskIndex];
  const allPaths = enumerateUnpairedLength6Paths(ctx, task);

  for (let i = 0; i < allPaths.length; i += 1) {
    if (ctx.budgetExhausted) {
      return false;
    }
    const pathCells = allPaths[i];
    for (let k = 0; k < pathCells.length; k += 1) {
      markOccupied(ctx, pathCells[k]);
    }
    task.routed = true;
    task.pathCells = pathCells;

    if (searchExact(ctx)) {
      return true;
    }

    task.routed = false;
    task.pathCells = [];
    for (let k = pathCells.length - 1; k >= 0; k -= 1) {
      unmarkOccupied(ctx, pathCells[k]);
    }
  }

  return false;
}

function idxToCoord(width: number, idx: number): CellCoord {
  const r = Math.floor(idx / width);
  return { r, c: idx - r * width };
}

function buildCanonicalProof(ctx: SolverContext): ProofSubmission {
  const partnersByColor = new Map<PoolColor, ProofPartnerPlacement>();
  const pathsByColor = new Map<PieceColor, CellCoord[]>();

  for (let i = 0; i < ctx.paired.length; i += 1) {
    const p = ctx.paired[i];
    const coords: CellCoord[] = [idxToCoord(ctx.width, p.s)];
    for (let k = 0; k < p.pathInterior.length; k += 1) {
      coords.push(idxToCoord(ctx.width, p.pathInterior[k]));
    }
    coords.push(idxToCoord(ctx.width, p.t));
    pathsByColor.set(p.color, coords);
  }

  for (let i = 0; i < ctx.unpaired.length; i += 1) {
    const u = ctx.unpaired[i];
    const coords: CellCoord[] = [idxToCoord(ctx.width, u.s)];
    for (let k = 0; k < u.pathCells.length; k += 1) {
      coords.push(idxToCoord(ctx.width, u.pathCells[k]));
    }
    const partnerIdx = u.pathCells[u.pathCells.length - 1];
    const partnerCoord = idxToCoord(ctx.width, partnerIdx);
    partnersByColor.set(u.color, {
      color: u.color,
      r: partnerCoord.r,
      c: partnerCoord.c,
    });
    pathsByColor.set(u.color, coords);
  }

  const partners: ProofPartnerPlacement[] = [];
  for (const color of POOL_COLORS) {
    const partner = partnersByColor.get(color);
    if (partner) {
      partners.push(partner);
    }
  }

  const paths: Record<string, CellCoord[]> = {};
  for (const color of ALL_PIECE_COLORS) {
    const path = pathsByColor.get(color);
    if (path) {
      paths[color] = path;
    }
  }

  return { partners, paths };
}

/**
 * Attempts to find a valid Color Link proof for `board` within `options` time/node budgets.
 * Never mutates `board` and always self-verifies returned proofs via `validateProof`.
 */
export function solveBoard(board: BoardState, options?: SolveOptions): SolveResult {
  const startMs = nowMs();
  const maxTimeMs =
    typeof options?.maxTimeMs === 'number' && Number.isFinite(options.maxTimeMs)
      ? Math.max(0, options.maxTimeMs)
      : DEFAULT_SOLVE_MAX_TIME_MS;
  const maxNodes =
    typeof options?.maxNodes === 'number' && Number.isFinite(options.maxNodes)
      ? Math.max(0, Math.floor(options.maxNodes))
      : DEFAULT_SOLVE_MAX_NODES;

  const width = board.width;
  const height = board.height;
  const size = width * height;

  const grid = new Uint8Array(size);
  const cellParity = new Uint8Array(size);
  const rowEmptyCount = new Int32Array(height);
  const colEmptyCount = new Int32Array(width);
  let emptyCount = 0;

  const positionsByColor = new Map<PieceColor, number[]>();

  for (let r = 0; r < height; r += 1) {
    const row = board.cells[r];
    for (let c = 0; c < width; c += 1) {
      const idx = r * width + c;
      cellParity[idx] = (r + c) & 1;
      const ch = row[c];
      if (ch === '.') {
        grid[idx] = CELL_EMPTY;
        emptyCount += 1;
        rowEmptyCount[r] += 1;
        colEmptyCount[c] += 1;
      } else if (ch === '#') {
        grid[idx] = CELL_WALL;
      } else if (isPieceColor(ch)) {
        grid[idx] = CELL_PIECE;
        let list = positionsByColor.get(ch);
        if (!list) {
          list = [];
          positionsByColor.set(ch, list);
        }
        list.push(idx);
      } else {
        return {
          status: 'impossible',
          reason: 'malformed-pieces',
          nodesVisited: 0,
          elapsedMs: Math.max(0, nowMs() - startMs),
        };
      }
    }
  }

  const paired: PairedTask[] = [];
  const unpaired: UnpairedTask[] = [];

  for (const color of ALL_PIECE_COLORS) {
    const list = positionsByColor.get(color);
    if (!list || list.length === 0) {
      continue;
    }
    if (list.length > 2 || (isFixedColor(color) && list.length !== 2)) {
      return {
        status: 'impossible',
        reason: 'malformed-pieces',
        nodesVisited: 0,
        elapsedMs: Math.max(0, nowMs() - startMs),
      };
    }
    if (list.length === 2) {
      const s = list[0];
      const t = list[1];
      const sR = Math.floor(s / width);
      const sC = s - sR * width;
      const tR = Math.floor(t / width);
      const tC = t - tR * width;
      const sParity = (cellParity[s] as 0 | 1);
      const sameParity = cellParity[s] === cellParity[t];
      // MIN_PATH_LENGTH = 6 => opposite parity needs >= 4 interior cells, same parity >= 5
      const minInterior = sameParity ? MIN_PATH_LENGTH - 1 : MIN_PATH_LENGTH - 2;
      const { reqEven, reqOdd } = computeParityRequirements(sameParity, sParity, minInterior);
      paired.push({
        id: paired.length,
        color,
        s,
        t,
        sR,
        sC,
        tR,
        tC,
        sameParity,
        sParity,
        minInterior,
        routed: false,
        pathInterior: [],
        reqEmpty: minInterior,
        reqEven,
        reqOdd,
        validComps: [],
      });
    } else if (isPoolColor(color)) {
      const s = list[0];
      const sParity = (cellParity[s] as 0 | 1);
      // 5 empty cells: 3 of parity (1 - sParity) and 2 of parity sParity
      const reqEven = sParity === 0 ? 2 : 3;
      const reqOdd = sParity === 0 ? 3 : 2;
      unpaired.push({
        id: unpaired.length,
        color,
        s,
        sParity,
        reqEmpty: MIN_PATH_LENGTH - 1,
        reqEven,
        reqOdd,
        routed: false,
        pathCells: [],
        validComps: [],
      });
    }
  }

  // Trivial case: zero active colors
  if (paired.length === 0 && unpaired.length === 0) {
    const emptyProof: ProofSubmission = { partners: [], paths: {} };
    if (validateProof(board, emptyProof).ok) {
      return {
        status: 'solved',
        proof: emptyProof,
        nodesVisited: 0,
        elapsedMs: Math.max(0, nowMs() - startMs),
      };
    }
    return {
      status: 'impossible',
      reason: 'validation-failed',
      nodesVisited: 0,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }

  // Precompute orthogonal non-wall neighbor table in deterministic order: up, down, left, right
  const nbrs = new Int32Array(size * 4);
  const nbrCount = new Uint8Array(size);
  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      const idx = r * width + c;
      if (grid[idx] === CELL_WALL) {
        continue;
      }
      const base = idx * 4;
      let cnt = 0;
      if (r > 0 && grid[idx - width] !== CELL_WALL) {
        nbrs[base + cnt] = idx - width;
        cnt += 1;
      }
      if (r + 1 < height && grid[idx + width] !== CELL_WALL) {
        nbrs[base + cnt] = idx + width;
        cnt += 1;
      }
      if (c > 0 && grid[idx - 1] !== CELL_WALL) {
        nbrs[base + cnt] = idx - 1;
        cnt += 1;
      }
      if (c + 1 < width && grid[idx + 1] !== CELL_WALL) {
        nbrs[base + cnt] = idx + 1;
        cnt += 1;
      }
      nbrCount[idx] = cnt;
    }
  }

  const ctx: SolverContext = {
    width,
    height,
    size,
    grid,
    nbrs,
    nbrCount,
    cellParity,
    rowEmptyCount,
    colEmptyCount,
    emptyCount,
    paired,
    unpaired,
    compId: new Int32Array(size),
    compSize: new Int32Array(size),
    compEven: new Int32Array(size),
    compOdd: new Int32Array(size),
    remCap: new Int32Array(size),
    remEven: new Int32Array(size),
    remOdd: new Int32Array(size),
    compUsedFlag: new Uint8Array(size),
    bfsQueue: new Int32Array(size),
    bfsDist: new Int32Array(size),
    bfsStamp: new Int32Array(size),
    stampCounter: 0,
    ofInGraph: new Uint8Array(size),
    ofCompTag: new Int32Array(size),
    ofVisitCount: new Uint16Array(size),
    ofOrder: new Int32Array(size),
    ofColorMask: new Int8Array(size),
    startMs,
    deadlineMs: startMs + maxTimeMs,
    maxNodes,
    nodesVisited: 0,
    budgetExhausted: false,
    wasTruncated: false,
  };

  // Stage 0: Sound root feasibility check (0 nodes)
  const rootCheck = checkFeasibility(ctx, true);
  if (!rootCheck.ok) {
    return {
      status: 'impossible',
      reason: rootCheck.reason,
      nodesVisited: 0,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }

  // Respect zero budget before entering search
  if (maxNodes <= 0 || maxTimeMs <= 0 || nowMs() >= ctx.deadlineMs) {
    return {
      status: 'timeout',
      nodesVisited: 0,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }

  const finalizeSolved = (): SolveResult => {
    const proof = buildCanonicalProof(ctx);
    const verified = validateProof(board, proof);
    if (verified.ok) {
      return {
        status: 'solved',
        proof,
        nodesVisited: ctx.nodesVisited,
        elapsedMs: Math.max(0, nowMs() - startMs),
      };
    }
    // Defensive safety net: never return an invalid proof
    return {
      status: 'timeout',
      nodesVisited: ctx.nodesVisited,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  };

  // Stage 1: Fast bounded heuristic search
  ctx.wasTruncated = false;
  if (searchHeuristic(ctx, STAGE1_CONFIG)) {
    return finalizeSolved();
  }
  if (ctx.budgetExhausted) {
    return {
      status: 'timeout',
      nodesVisited: ctx.nodesVisited,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }
  if (!ctx.wasTruncated) {
    return {
      status: 'impossible',
      reason: 'no-disjoint-paths',
      nodesVisited: ctx.nodesVisited,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }

  // Stage 2: Relaxed heuristic search
  ctx.wasTruncated = false;
  if (searchHeuristic(ctx, STAGE2_CONFIG)) {
    return finalizeSolved();
  }
  if (ctx.budgetExhausted) {
    return {
      status: 'timeout',
      nodesVisited: ctx.nodesVisited,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }
  if (!ctx.wasTruncated) {
    return {
      status: 'impossible',
      reason: 'no-disjoint-paths',
      nodesVisited: ctx.nodesVisited,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }

  // Stage 3: Complete uncapped streaming DFS backstop
  if (searchExact(ctx)) {
    return finalizeSolved();
  }
  if (ctx.budgetExhausted) {
    return {
      status: 'timeout',
      nodesVisited: ctx.nodesVisited,
      elapsedMs: Math.max(0, nowMs() - startMs),
    };
  }

  return {
    status: 'impossible',
    reason: 'no-disjoint-paths',
    nodesVisited: ctx.nodesVisited,
    elapsedMs: Math.max(0, nowMs() - startMs),
  };
}

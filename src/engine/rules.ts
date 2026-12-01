/**
 * Pure Color Link rule helpers, placement validation/application, and
 * deterministic O(W × H) proof validation.
 *
 * Pure TypeScript — zero React, DOM, or external dependencies.
 * Never mutates input BoardState, PlacementMove[], or ProofSubmission objects.
 */

import {
  ALL_PIECE_COLORS,
  FIXED_COLORS,
  MIN_PATH_LENGTH,
  OPENING_TURN_PLACEMENT_COUNT,
  PIECES_PER_POOL_COLOR,
  PLACEMENT_ERROR_MESSAGE_KEYS,
  POOL_COLORS,
  PROOF_ERROR_MESSAGE_KEYS,
  STANDARD_TURN_PLACEMENT_COUNT,
  TOTAL_POOL_COLORS,
  isFixedColor,
  isPieceColor,
  isPoolColor,
} from './types';
import type {
  BoardCellChar,
  BoardState,
  CellCoord,
  FixedColor,
  PieceColor,
  PlacementMove,
  PlacementValidationResult,
  PoolColor,
  ProofDraft,
  ProofPartnerPlacement,
  ProofSubmission,
  ProofValidationError,
  ProofValidationErrorCode,
  ProofValidationResult,
} from './types';

// ============================================================================
// 1. Coordinate & Grid Helpers
// ============================================================================

/** Normalizes `-0` to `+0` while preserving all other numeric values. */
function normalizeCoordNum(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Returns a plain normalized `CellCoord` iff `r` and `c` are finite numbers;
 * otherwise returns `null` so `Symbol`, `NaN`, `Infinity`, or exotic objects never leak.
 */
function toSafeCoord(r: unknown, c: unknown): CellCoord | null {
  if (
    typeof r === 'number' &&
    typeof c === 'number' &&
    Number.isFinite(r) &&
    Number.isFinite(c)
  ) {
    return {
      r: normalizeCoordNum(r),
      c: normalizeCoordNum(c),
    };
  }
  return null;
}

/** Builds a sanitized `CellCoord[]` for error payloads, omitting non-finite/exotic coords. */
function safeErrorCells(
  ...pairs: readonly (readonly [unknown, unknown])[]
): CellCoord[] | undefined {
  const cells: CellCoord[] = [];
  for (const [r, c] of pairs) {
    const safe = toSafeCoord(r, c);
    if (safe !== null) {
      cells.push(safe);
    }
  }
  return cells.length > 0 ? cells : undefined;
}

/** Snapshots a caller-supplied cell-like value by reading `.r` and `.c` at most once. */
function snapshotCell(raw: unknown): { r: unknown; c: unknown } | null {
  if (raw == null || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as { r?: unknown; c?: unknown };
  return { r: obj.r, c: obj.c };
}

/** True iff already-read `r` and `c` values are integers within `[0, height)` and `[0, width)`. */
function isInBoundsCoords(
  board: Pick<BoardState, 'width' | 'height'>,
  r: unknown,
  c: unknown,
): boolean {
  return (
    typeof r === 'number' &&
    typeof c === 'number' &&
    Number.isInteger(r) &&
    Number.isInteger(c) &&
    r >= 0 &&
    r < board.height &&
    c >= 0 &&
    c < board.width
  );
}

/** True iff `r` and `c` are integers within `[0, height)` and `[0, width)`. */
export function isInBounds(
  board: Pick<BoardState, 'width' | 'height'>,
  coord: CellCoord,
): boolean {
  if (coord == null || typeof coord !== 'object') {
    return false;
  }
  return isInBoundsCoords(board, coord.r, coord.c);
}

/** Converts 2D cell coordinates into a flat row-major index `r * width + c`. */
export function toCellIndex(width: number, coord: CellCoord): number {
  return coord.r * width + coord.c;
}

/** Converts a flat row-major index back into `{ r, c }`. */
export function fromCellIndex(width: number, index: number): CellCoord {
  return {
    r: Math.floor(index / width),
    c: index % width,
  };
}

/** True iff two coordinates refer to the exact same cell. */
export function sameCell(a: CellCoord, b: CellCoord): boolean {
  return a.r === b.r && a.c === b.c;
}

/** True iff two cells are orthogonally adjacent (Manhattan distance === 1). */
export function isOrthogonallyAdjacent(a: CellCoord, b: CellCoord): boolean {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
}

const ORTHOGONAL_DELTAS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/** Returns in-bounds 4-directional neighbors in deterministic order: up, down, left, right. */
export function getOrthogonalNeighbors(
  board: Pick<BoardState, 'width' | 'height'>,
  coord: CellCoord,
): CellCoord[] {
  const neighbors: CellCoord[] = [];
  for (const [dr, dc] of ORTHOGONAL_DELTAS) {
    const next: CellCoord = { r: coord.r + dr, c: coord.c + dc };
    if (isInBounds(board, next)) {
      neighbors.push(next);
    }
  }
  return neighbors;
}

/** Returns a deep 2D copy of board cells for immutable snapshots. */
export function cloneBoardCells(
  cells: readonly (readonly BoardCellChar[])[],
): BoardCellChar[][] {
  return cells.map((row) => [...row]);
}

/** Reads the cell character at `coord`, or `null` if out of bounds. */
export function getCell(
  board: BoardState,
  coord: CellCoord,
): BoardCellChar | null {
  if (coord == null || typeof coord !== 'object') {
    return null;
  }
  const r = coord.r;
  const c = coord.c;
  if (!isInBoundsCoords(board, r, c)) {
    return null;
  }
  return board.cells[r][c];
}

// ============================================================================
// 2. Shared 28-Piece Pool & Board Introspection Helpers
// ============================================================================

/** Returns a plain copy of remaining supply counts for all 14 PoolColors ('A'..'N'). */
export function getRemainingSupply(board: BoardState): Record<PoolColor, number> {
  const supply = {} as Record<PoolColor, number>;
  for (const color of POOL_COLORS) {
    supply[color] = board.poolRemaining[color];
  }
  return supply;
}

/** Returns PoolColors with remaining supply >= 1 in canonical 'A'..'N' order. */
export function getAvailablePoolColors(board: BoardState): PoolColor[] {
  return POOL_COLORS.filter((color) => board.poolRemaining[color] >= 1);
}

/** Sum of remaining pieces across all 14 pool colors (0..28). */
export function getTotalRemainingPieces(board: BoardState): number {
  let total = 0;
  for (const color of POOL_COLORS) {
    total += board.poolRemaining[color];
  }
  return total;
}

/** Scans `board.cells` in row-major order (O(W × H)) to collect coordinates for every present PieceColor. */
export function getPiecePositionsByColor(
  board: BoardState,
): Partial<Record<PieceColor, CellCoord[]>> {
  const positions: Partial<Record<PieceColor, CellCoord[]>> = {};
  for (let r = 0; r < board.height; r += 1) {
    const row = board.cells[r];
    for (let c = 0; c < board.width; c += 1) {
      const ch = row[c];
      if (isPieceColor(ch)) {
        const list = positions[ch];
        if (list) {
          list.push({ r, c });
        } else {
          positions[ch] = [{ r, c }];
        }
      }
    }
  }
  return positions;
}

/** Distinct FixedColors ('X'|'Y'|'Z') present on the board in canonical order. */
export function getFixedColorsOnBoard(board: BoardState): FixedColor[] {
  const present: Record<FixedColor, boolean> = { X: false, Y: false, Z: false };
  for (let r = 0; r < board.height; r += 1) {
    const row = board.cells[r];
    for (let c = 0; c < board.width; c += 1) {
      const ch = row[c];
      if (isFixedColor(ch)) {
        present[ch] = true;
      }
    }
  }
  return FIXED_COLORS.filter((fc) => present[fc]);
}

/** PoolColors with 1 or 2 pieces on the board (`poolRemaining < 2`) in canonical order. */
export function getActivePoolColors(board: BoardState): PoolColor[] {
  return POOL_COLORS.filter(
    (color) => board.poolRemaining[color] < PIECES_PER_POOL_COLOR,
  );
}

/** All colors that must be connected in a proof: active pool colors + fixed board colors. */
export function getActiveColors(board: BoardState): PieceColor[] {
  return [...getActivePoolColors(board), ...getFixedColorsOnBoard(board)];
}

/** PoolColors with exactly 1 piece on the board (`poolRemaining === 1`) in canonical order. */
export function getUnpairedColors(board: BoardState): PoolColor[] {
  return POOL_COLORS.filter((color) => board.poolRemaining[color] === 1);
}

/** PoolColors with exactly 2 pieces on the board (`poolRemaining === 0`) in canonical order. */
export function getPairedPoolColors(board: BoardState): PoolColor[] {
  return POOL_COLORS.filter((color) => board.poolRemaining[color] === 0);
}

/** All colors with 2 pieces already on the board (paired pool colors + fixed colors). */
export function getPairedColors(board: BoardState): PieceColor[] {
  return [...getPairedPoolColors(board), ...getFixedColorsOnBoard(board)];
}

/** All empty playable cells ('.') in row-major order. */
export function getEmptyPlayableCells(board: BoardState): CellCoord[] {
  const empty: CellCoord[] = [];
  for (let r = 0; r < board.height; r += 1) {
    const row = board.cells[r];
    for (let c = 0; c < board.width; c += 1) {
      if (row[c] === '.') {
        empty.push({ r, c });
      }
    }
  }
  return empty;
}

/** Required placement count for a 1-indexed turn: 1 on Turn 1, 2 on Turn 2+. */
export function getRequiredPlacementCount(turnNumber: number): 1 | 2 {
  return turnNumber <= 1
    ? OPENING_TURN_PLACEMENT_COUNT
    : STANDARD_TURN_PLACEMENT_COUNT;
}

/**
 * True iff the active player can legally place `requiredCount` pieces of distinct colors:
 * both enough empty cells AND enough distinct remaining pool colors.
 */
export function canPlace(board: BoardState, requiredCount: 1 | 2): boolean {
  return (
    board.emptyCellCount >= requiredCount &&
    getAvailablePoolColors(board).length >= requiredCount
  );
}

/** Advisory area capacity bound `floor(playableCellCount / 6)`. Never blocks placement. */
export function getMaxTheoreticalColors(
  board: Pick<BoardState, 'playableCellCount'>,
): number {
  return Math.floor(board.playableCellCount / MIN_PATH_LENGTH);
}

/** True iff `activeColors.length * 6 > playableCellCount`. Advisory only — never blocks placement. */
export function isOverCapacity(board: BoardState): boolean {
  return getActiveColors(board).length * MIN_PATH_LENGTH > board.playableCellCount;
}

// ============================================================================
// 3. Placement Validation & Application
// ============================================================================

export type PlacementValidationNormalizedResult =
  | { ok: true; moves: PlacementMove[] }
  | Extract<PlacementValidationResult, { ok: false }>;

interface RawMoveSnapshot {
  validObject: boolean;
  color: unknown;
  r: unknown;
  c: unknown;
}

/**
 * Validates placement moves using a single-read boundary snapshot of `moves`
 * (each element and its `color`, `r`, `c` properties are read at most once).
 * On success, returns plain normalized `PlacementMove[]` with `-0` normalized to `+0`.
 */
function validateAndSnapshotPlacementInternal(
  board: BoardState,
  moves: readonly PlacementMove[],
  requiredCount?: 1 | 2,
): PlacementValidationNormalizedResult {
  // 1. Exact count check (read moves.length strictly once)
  if (!Array.isArray(moves as unknown)) {
    return {
      ok: false,
      code: 'wrong-count',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['wrong-count'],
    };
  }
  const movesLen: unknown = moves.length;
  const expected: 1 | 2 = requiredCount ?? (movesLen === 1 ? 1 : 2);
  if (movesLen !== expected) {
    return {
      ok: false,
      code: 'wrong-count',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['wrong-count'],
    };
  }

  // Snapshot each move's properties strictly once before running any checks
  const rawSnapshots: RawMoveSnapshot[] = [];
  for (let i = 0; i < expected; i += 1) {
    const rawMove: unknown = moves[i];
    if (rawMove == null || typeof rawMove !== 'object') {
      rawSnapshots.push({
        validObject: false,
        color: undefined,
        r: undefined,
        c: undefined,
      });
    } else {
      const m = rawMove as { color?: unknown; r?: unknown; c?: unknown };
      rawSnapshots.push({
        validObject: true,
        color: m.color,
        r: m.r,
        c: m.c,
      });
    }
  }

  // 2. Pool color check
  const colorChecked: { color: PoolColor; r: unknown; c: unknown }[] = [];
  for (const snap of rawSnapshots) {
    if (
      !snap.validObject ||
      typeof snap.color !== 'string' ||
      !isPoolColor(snap.color)
    ) {
      const result: Extract<PlacementValidationResult, { ok: false }> = {
        ok: false,
        code: 'invalid-color',
        messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['invalid-color'],
      };
      const cells = snap.validObject ? safeErrorCells([snap.r, snap.c]) : undefined;
      if (cells !== undefined) {
        result.cells = cells;
      }
      return result;
    }
    colorChecked.push({ color: snap.color, r: snap.r, c: snap.c });
  }

  // 3. Distinct colors on 2-piece turns (checked before color-exhausted so [A, A] always reports same-color)
  if (colorChecked.length === 2 && colorChecked[0].color === colorChecked[1].color) {
    const result: Extract<PlacementValidationResult, { ok: false }> = {
      ok: false,
      code: 'same-color',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['same-color'],
      color: colorChecked[0].color,
    };
    const cells = safeErrorCells(
      [colorChecked[0].r, colorChecked[0].c],
      [colorChecked[1].r, colorChecked[1].c],
    );
    if (cells !== undefined) {
      result.cells = cells;
    }
    return result;
  }

  // 4. Shared pool supply check
  for (const move of colorChecked) {
    if ((board.poolRemaining[move.color] ?? 0) < 1) {
      const result: Extract<PlacementValidationResult, { ok: false }> = {
        ok: false,
        code: 'color-exhausted',
        messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['color-exhausted'],
        color: move.color,
      };
      const cells = safeErrorCells([move.r, move.c]);
      if (cells !== undefined) {
        result.cells = cells;
      }
      return result;
    }
  }

  // 5. Bounds check (produces plain normalized integer PlacementMove objects)
  const normalizedMoves: PlacementMove[] = [];
  for (const move of colorChecked) {
    if (!isInBoundsCoords(board, move.r, move.c)) {
      const result: Extract<PlacementValidationResult, { ok: false }> = {
        ok: false,
        code: 'out-of-bounds',
        messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['out-of-bounds'],
        color: move.color,
      };
      const cells = safeErrorCells([move.r, move.c]);
      if (cells !== undefined) {
        result.cells = cells;
      }
      return result;
    }
    normalizedMoves.push({
      color: move.color,
      r: normalizeCoordNum(move.r as number),
      c: normalizeCoordNum(move.c as number),
    });
  }

  // 6. Wall check
  for (const move of normalizedMoves) {
    if (board.cells[move.r][move.c] === '#') {
      return {
        ok: false,
        code: 'cell-wall',
        messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['cell-wall'],
        color: move.color,
        cells: [{ r: move.r, c: move.c }],
      };
    }
  }

  // 7. Occupied cell check
  for (const move of normalizedMoves) {
    if (board.cells[move.r][move.c] !== '.') {
      return {
        ok: false,
        code: 'cell-occupied',
        messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['cell-occupied'],
        color: move.color,
        cells: [{ r: move.r, c: move.c }],
      };
    }
  }

  // 8. Duplicate target cell on 2-piece turns
  if (
    normalizedMoves.length === 2 &&
    normalizedMoves[0].r === normalizedMoves[1].r &&
    normalizedMoves[0].c === normalizedMoves[1].c
  ) {
    return {
      ok: false,
      code: 'duplicate-cell',
      messageKey: PLACEMENT_ERROR_MESSAGE_KEYS['duplicate-cell'],
      cells: [{ r: normalizedMoves[0].r, c: normalizedMoves[0].c }],
    };
  }

  return { ok: true, moves: normalizedMoves };
}

/**
 * Validates placement moves using a single-read boundary snapshot of `moves`
 * (each element and its `color`, `r`, `c` properties are read at most once).
 * On success, returns plain normalized `PlacementMove[]` with `-0` normalized to `+0`.
 */
export function validateAndSnapshotPlacement(
  board: BoardState,
  moves: readonly PlacementMove[],
  requiredCount: 1 | 2,
): PlacementValidationNormalizedResult {
  return validateAndSnapshotPlacementInternal(board, moves, requiredCount);
}

/**
 * Strictly validates a turn's placement moves against Color Link placement rules.
 * Never performs solvability or capacity rejection — bluffing is always legal.
 */
export function validatePlacement(
  board: BoardState,
  moves: readonly PlacementMove[],
  requiredCount: 1 | 2,
): PlacementValidationResult {
  const result = validateAndSnapshotPlacement(board, moves, requiredCount);
  return result.ok ? { ok: true } : result;
}

/**
 * Applies validated placement moves immutably, returning a fresh `BoardState`.
 * Throws if moves fail `validatePlacement`.
 */
export function applyPlacement(
  board: BoardState,
  moves: readonly PlacementMove[],
  requiredCount?: 1 | 2,
): BoardState {
  const validation = validateAndSnapshotPlacementInternal(board, moves, requiredCount);
  if (!validation.ok) {
    throw new Error(`Invalid placement (${validation.code}): ${validation.messageKey}`);
  }

  const normalizedMoves = validation.moves;
  const nextCells = cloneBoardCells(board.cells);
  const nextPoolRemaining = getRemainingSupply(board);
  const nextPlacedPieces = board.placedPieces.map((piece) => ({ ...piece }));

  for (const move of normalizedMoves) {
    nextCells[move.r][move.c] = move.color;
    nextPoolRemaining[move.color] -= 1;
    nextPlacedPieces.push({
      color: move.color,
      r: move.r,
      c: move.c,
      fixed: false,
    });
  }

  return {
    presetId: board.presetId,
    width: board.width,
    height: board.height,
    cells: nextCells,
    fixedPieces: board.fixedPieces.map((piece) => ({ ...piece })),
    placedPieces: nextPlacedPieces,
    poolRemaining: nextPoolRemaining,
    playableCellCount: board.playableCellCount,
    emptyCellCount: board.emptyCellCount - normalizedMoves.length,
  };
}

// ============================================================================
// 4. Deterministic O(W × H) Proof Validation
// ============================================================================

interface ErrorEntryBuilder {
  code: ProofValidationErrorCode;
  color?: PieceColor;
  cells: CellCoord[];
  cellKeys: Set<string>;
}

function createErrorCollector() {
  const byKey = new Map<string, ErrorEntryBuilder>();

  function addError(
    code: ProofValidationErrorCode,
    color?: PieceColor,
    cells?: readonly CellCoord[],
  ): void {
    const key = `${code}:${color ?? ''}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        code,
        cells: [],
        cellKeys: new Set<string>(),
      };
      if (color !== undefined) {
        entry.color = color;
      }
      byKey.set(key, entry);
    }

    if (cells) {
      for (const cell of cells) {
        const snap = snapshotCell(cell);
        if (snap === null) {
          continue;
        }
        const safe = toSafeCoord(snap.r, snap.c);
        if (safe === null) {
          continue;
        }
        const cellKey = `${safe.r}:${safe.c}`;
        if (!entry.cellKeys.has(cellKey)) {
          entry.cellKeys.add(cellKey);
          entry.cells.push(safe);
        }
      }
    }
  }

  function toErrors(): ProofValidationError[] {
    const result: ProofValidationError[] = [];
    for (const entry of byKey.values()) {
      const err: ProofValidationError = {
        code: entry.code,
        messageKey: PROOF_ERROR_MESSAGE_KEYS[entry.code],
      };
      if (entry.color !== undefined) {
        err.color = entry.color;
      }
      if (entry.cells.length > 0) {
        err.cells = entry.cells;
      }
      result.push(err);
    }
    return result;
  }

  return { addError, toErrors };
}

export type ProofValidationNormalizedResult =
  | { ok: true; normalizedProof: ProofSubmission }
  | { ok: false; errors: ProofValidationError[] };

interface PathCellSnapshot {
  inBounds: boolean;
  safeCoord: CellCoord | null;
}

interface ProofAnalysisResult {
  validation: ProofValidationNormalizedResult;
  submittedPartnerColors: Set<PoolColor>;
  oobPartnerColors: Set<PoolColor>;
  pathLengths: Map<PieceColor, number>;
}

function snapshotPathCell(
  board: Pick<BoardState, 'width' | 'height'>,
  rawCell: unknown,
): PathCellSnapshot {
  const snap = snapshotCell(rawCell);
  if (snap === null) {
    return { inBounds: false, safeCoord: null };
  }
  const inBounds = isInBoundsCoords(board, snap.r, snap.c);
  const safeCoord = toSafeCoord(snap.r, snap.c);
  return { inBounds, safeCoord };
}

function validateAndAnalyzeProof(
  board: BoardState,
  proof: ProofSubmission,
): ProofAnalysisResult {
  const collector = createErrorCollector();
  const submittedPartnerColors = new Set<PoolColor>();
  const oobPartnerColors = new Set<PoolColor>();
  const pathLengths = new Map<PieceColor, number>();

  // Step 0: Authoritative O(W × H) scan of board.cells
  const existingByColor = new Map<PieceColor, CellCoord[]>();
  for (let r = 0; r < board.height; r += 1) {
    const row = board.cells[r];
    for (let c = 0; c < board.width; c += 1) {
      const ch = row[c];
      if (isPieceColor(ch)) {
        const list = existingByColor.get(ch);
        if (list) {
          list.push({ r, c });
        } else {
          existingByColor.set(ch, [{ r, c }]);
        }
      }
    }
  }

  const unpairedSet = new Set<PoolColor>();
  const requiredColors: PieceColor[] = [];
  for (const color of ALL_PIECE_COLORS) {
    const coords = existingByColor.get(color);
    if (coords && coords.length >= 1) {
      requiredColors.push(color);
      if (isPoolColor(color) && coords.length === 1) {
        unpairedSet.add(color);
      }
    }
  }
  const requiredColorSet = new Set<PieceColor>(requiredColors);

  if (proof == null || typeof proof !== 'object' || Array.isArray(proof)) {
    collector.addError('bad-partners');
    for (const color of requiredColors) {
      collector.addError('pair-missing', color);
    }
    return {
      validation: { ok: false, errors: collector.toErrors() },
      submittedPartnerColors,
      oobPartnerColors,
      pathLengths,
    };
  }

  // Step 1: Validate & snapshot proof.partners (single-read, bounded to O(1))
  const seenPartnerColors = new Set<PoolColor>();
  const validPartners = new Map<PoolColor, CellCoord>();
  const usedPartnerCellIdx = new Set<number>();
  const normalizedPartners: ProofPartnerPlacement[] = [];

  const rawPartners: unknown = proof.partners;
  const hasValidPartnersArray = Array.isArray(rawPartners);
  if (!hasValidPartnersArray) {
    collector.addError('bad-partners');
  }
  const partnersList: readonly unknown[] = hasValidPartnersArray ? rawPartners : [];
  const rawPartnersLen: unknown = hasValidPartnersArray ? partnersList.length : 0;
  let partnersLen = 0;
  if (hasValidPartnersArray) {
    if (
      typeof rawPartnersLen !== 'number' ||
      !Number.isInteger(rawPartnersLen) ||
      rawPartnersLen < 0
    ) {
      collector.addError('bad-partners');
    } else {
      partnersLen = rawPartnersLen;
      if (partnersLen > TOTAL_POOL_COLORS) {
        collector.addError('bad-partners');
      }
    }
  }

  const maxPartnerWalk = Math.min(partnersLen, TOTAL_POOL_COLORS * 2);
  for (let i = 0; i < maxPartnerWalk; i += 1) {
    const rawPartner: unknown = partnersList[i];
    if (rawPartner == null || typeof rawPartner !== 'object') {
      collector.addError('bad-partners');
      continue;
    }

    const partnerObj = rawPartner as { color?: unknown; r?: unknown; c?: unknown };
    const rawColorField = partnerObj.color;
    const rawR = partnerObj.r;
    const rawC = partnerObj.c;
    const rawColor = typeof rawColorField === 'string' ? rawColorField : '';
    const coordInBounds = isInBoundsCoords(board, rawR, rawC);
    const safeCoord = toSafeCoord(rawR, rawC);

    if (!isPoolColor(rawColor)) {
      collector.addError(
        'bad-partners',
        isPieceColor(rawColor) ? rawColor : undefined,
        coordInBounds && safeCoord !== null ? [safeCoord] : undefined,
      );
      continue;
    }

    submittedPartnerColors.add(rawColor);
    if (!coordInBounds) {
      oobPartnerColors.add(rawColor);
    }

    if (seenPartnerColors.has(rawColor)) {
      collector.addError(
        'bad-partners',
        rawColor,
        coordInBounds && safeCoord !== null ? [safeCoord] : undefined,
      );
      continue;
    }
    seenPartnerColors.add(rawColor);

    if (!unpairedSet.has(rawColor)) {
      collector.addError(
        'bad-partners',
        rawColor,
        coordInBounds && safeCoord !== null ? [safeCoord] : undefined,
      );
      continue;
    }

    if (!coordInBounds || safeCoord === null) {
      collector.addError(
        'out-of-bounds',
        rawColor,
        safeCoord !== null ? [safeCoord] : undefined,
      );
      continue;
    }

    if (board.cells[safeCoord.r][safeCoord.c] !== '.') {
      collector.addError('bad-partners', rawColor, [safeCoord]);
      continue;
    }

    const idx = toCellIndex(board.width, safeCoord);
    if (usedPartnerCellIdx.has(idx)) {
      collector.addError('bad-partners', rawColor, [safeCoord]);
      continue;
    }

    usedPartnerCellIdx.add(idx);
    validPartners.set(rawColor, safeCoord);
    normalizedPartners.push({
      color: rawColor,
      r: safeCoord.r,
      c: safeCoord.c,
    });
  }

  for (const color of POOL_COLORS) {
    if (unpairedSet.has(color) && !seenPartnerColors.has(color)) {
      collector.addError('bad-partners', color);
    }
  }

  // Step 2: Construct effective grid & endpoint pairs (O(W × H))
  const effectiveGrid = cloneBoardCells(board.cells);
  const endpointsByColor = new Map<PieceColor, [CellCoord, CellCoord]>();

  for (const color of requiredColors) {
    const existing = existingByColor.get(color)!;
    if (existing.length === 2) {
      endpointsByColor.set(color, [existing[0], existing[1]]);
    } else if (existing.length === 1 && isPoolColor(color) && validPartners.has(color)) {
      const partnerCoord = validPartners.get(color)!;
      effectiveGrid[partnerCoord.r][partnerCoord.c] = color;
      endpointsByColor.set(color, [existing[0], partnerCoord]);
    } else if (!isPoolColor(color) || existing.length > 2) {
      // Defensive guard for malformed synthetic boards (e.g., lone fixed piece or >2 pieces)
      collector.addError('bad-partners', color);
    }
  }

  // Step 3: Validate proof.paths shape, cache required own path values ONCE, & inspect extra own keys
  const rawPaths: unknown = proof.paths;
  const hasValidPathsObject =
    rawPaths != null &&
    typeof rawPaths === 'object' &&
    !Array.isArray(rawPaths);
  const pathsMap: Record<string, unknown> | null = hasValidPathsObject
    ? (rawPaths as Record<string, unknown>)
    : null;

  const cachedRequiredPaths = new Map<PieceColor, unknown>();

  if (pathsMap === null) {
    if (requiredColors.length === 0) {
      collector.addError('wrong-ends');
    }
  } else {
    // Cache each own required color's value strictly once via Object.hasOwn
    for (const color of requiredColors) {
      if (Object.hasOwn(pathsMap, color)) {
        cachedRequiredPaths.set(color, pathsMap[color]);
      }
    }

    // Inspect unexpected extra own keys strictly via Object.keys (zero prototype-chain walk)
    const maxExtraKeys = ALL_PIECE_COLORS.length * 2;
    let extraOwnKeys = 0;
    for (const rawKey of Object.keys(pathsMap)) {
      if (requiredColorSet.has(rawKey as PieceColor)) {
        continue;
      }
      extraOwnKeys += 1;
      if (extraOwnKeys > maxExtraKeys) {
        collector.addError('wrong-ends');
        break;
      }
      const rawExtraPath = pathsMap[rawKey];
      if (Array.isArray(rawExtraPath)) {
        const extraLen: unknown = rawExtraPath.length;
        if (
          typeof extraLen === 'number' &&
          Number.isInteger(extraLen) &&
          extraLen > 0
        ) {
          const sampleCells: CellCoord[] = [];
          const sampleLimit = Math.min(2, extraLen);
          for (let j = 0; j < sampleLimit; j += 1) {
            const cellSnap = snapshotPathCell(board, rawExtraPath[j]);
            if (cellSnap.inBounds && cellSnap.safeCoord !== null) {
              sampleCells.push(cellSnap.safeCoord);
            }
          }
          collector.addError(
            'wrong-ends',
            isPieceColor(rawKey) ? rawKey : undefined,
            sampleCells.length > 0 ? sampleCells : undefined,
          );
        } else if (extraLen !== 0) {
          collector.addError(
            'wrong-ends',
            isPieceColor(rawKey) ? rawKey : undefined,
          );
        }
      } else if (rawExtraPath !== undefined && rawExtraPath !== null) {
        collector.addError(
          'wrong-ends',
          isPieceColor(rawKey) ? rawKey : undefined,
        );
      }
    }
  }

  // Step 4: Per-color path validation & normalization in canonical order (single-read, O(W × H))
  const totalCells = board.width * board.height;
  const globalEmptyOwner: (PieceColor | null)[] = new Array<PieceColor | null>(
    totalCells,
  ).fill(null);
  const normalizedPaths: Record<string, CellCoord[]> = {};

  for (const color of requiredColors) {
    const rawPath = cachedRequiredPaths.get(color);
    if (!Array.isArray(rawPath)) {
      pathLengths.set(color, 0);
      collector.addError('pair-missing', color);
      continue;
    }
    const rawLen: unknown = rawPath.length;
    if (typeof rawLen !== 'number' || !Number.isInteger(rawLen) || rawLen <= 0) {
      pathLengths.set(color, 0);
      collector.addError('pair-missing', color);
      continue;
    }

    const pathLen = rawLen;
    pathLengths.set(color, pathLen);

    // Cap walk strictly to totalCells + 1 so adversarial huge paths remain O(W × H),
    // and snapshot each walked element (plus tail if truncated) strictly once.
    const maxWalk = Math.min(pathLen, totalCells + 1);
    const walkedCells: PathCellSnapshot[] = new Array<PathCellSnapshot>(maxWalk);
    for (let i = 0; i < maxWalk; i += 1) {
      walkedCells[i] = snapshotPathCell(board, rawPath[i]);
    }
    const tailSnap: PathCellSnapshot =
      pathLen > maxWalk
        ? snapshotPathCell(board, rawPath[pathLen - 1])
        : walkedCells[pathLen - 1];

    if (pathLen < MIN_PATH_LENGTH) {
      const inBoundsCells: CellCoord[] = [];
      for (const cell of walkedCells) {
        if (cell.inBounds && cell.safeCoord !== null) {
          inBoundsCells.push(cell.safeCoord);
        }
      }
      collector.addError(
        'path-too-short',
        color,
        inBoundsCells.length > 0 ? inBoundsCells : undefined,
      );
    }

    const endpoints = endpointsByColor.get(color);
    if (endpoints) {
      const [p0, p1] = endpoints;
      const first = walkedCells[0];
      const last = tailSnap;
      if (
        first.inBounds &&
        first.safeCoord !== null &&
        last.inBounds &&
        last.safeCoord !== null
      ) {
        const matchesForward =
          sameCell(first.safeCoord, p0) && sameCell(last.safeCoord, p1);
        const matchesReverse =
          sameCell(first.safeCoord, p1) && sameCell(last.safeCoord, p0);
        if (!matchesForward && !matchesReverse) {
          collector.addError('wrong-ends', color, [first.safeCoord, last.safeCoord]);
        }
      }
    }

    const pathVisited = new Set<number>();
    const normalizedPath: CellCoord[] = [];

    for (let i = 0; i < maxWalk; i += 1) {
      const currSnap = walkedCells[i];
      if (!currSnap.inBounds || currSnap.safeCoord === null) {
        collector.addError(
          'out-of-bounds',
          color,
          currSnap.safeCoord !== null ? [currSnap.safeCoord] : undefined,
        );
        continue;
      }

      const curr = currSnap.safeCoord;
      normalizedPath.push({ r: curr.r, c: curr.c });

      if (i > 0) {
        const prevSnap = walkedCells[i - 1];
        if (
          prevSnap.inBounds &&
          prevSnap.safeCoord !== null &&
          !isOrthogonallyAdjacent(prevSnap.safeCoord, curr)
        ) {
          collector.addError('not-adjacent', color, [prevSnap.safeCoord, curr]);
        }
      }

      const idx = toCellIndex(board.width, curr);
      const cellChar = effectiveGrid[curr.r][curr.c];

      if (cellChar === '#') {
        collector.addError('through-wall', color, [curr]);
        if (pathVisited.has(idx)) {
          collector.addError('paths-overlap', color, [curr]);
        }
        pathVisited.add(idx);
      } else if (isPieceColor(cellChar)) {
        const isIntermediate = i > 0 && i < pathLen - 1;
        if (isIntermediate) {
          collector.addError('through-piece', color, [curr]);
        }
        if (pathVisited.has(idx)) {
          collector.addError('paths-overlap', color, [curr]);
        }
        pathVisited.add(idx);
        // Never write piece cells to globalEmptyOwner so order-independence holds:
        // stepping through another color's piece never blames that color for overlap.
      } else {
        if (pathVisited.has(idx)) {
          collector.addError('paths-overlap', color, [curr]);
        } else {
          pathVisited.add(idx);
          const owner = globalEmptyOwner[idx];
          if (owner !== null && owner !== color) {
            collector.addError('paths-overlap', color, [curr]);
          } else {
            globalEmptyOwner[idx] = color;
          }
        }
      }
    }

    // If path was truncated for O(W × H) protection, also check the tail endpoint for OOB
    if (pathLen > maxWalk) {
      if (!tailSnap.inBounds || tailSnap.safeCoord === null) {
        collector.addError(
          'out-of-bounds',
          color,
          tailSnap.safeCoord !== null ? [tailSnap.safeCoord] : undefined,
        );
      }
    }

    Object.defineProperty(normalizedPaths, color, {
      value: normalizedPath,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  const errors = collector.toErrors();
  const validation: ProofValidationNormalizedResult =
    errors.length === 0
      ? {
          ok: true,
          normalizedProof: {
            partners: normalizedPartners,
            paths: normalizedPaths,
          },
        }
      : { ok: false, errors };

  return {
    validation,
    submittedPartnerColors,
    oobPartnerColors,
    pathLengths,
  };
}

/**
 * Deterministic O(W × H) validator and single-read normalizer for a complete
 * Color Link proof submission.
 *
 * Reads every property of `proof`, `proof.partners`, `proof.paths`, and walked
 * cells at most once. When valid, returns a canonical plain `ProofSubmission`
 * containing only the validated active colors with `-0` normalized to `+0`.
 */
export function validateAndNormalizeProof(
  board: BoardState,
  proof: ProofSubmission,
): ProofValidationNormalizedResult {
  return validateAndAnalyzeProof(board, proof).validation;
}

/**
 * Deterministic O(W × H) validator for a complete Color Link proof submission.
 *
 * Enforces:
 * - Pre-existing pieces are immutable; every single-placed pool color gets exactly one
 *   partner on a distinct empty '.' cell (no partners for unused, paired, or fixed colors).
 * - Every active color (placed pool colors + fixed X/Y/Z pairs) has a simple orthogonal
 *   path of length >= 6 (endpoints inclusive) connecting its two endpoints in either order.
 * - No path steps out of bounds, onto walls, through any piece as an interior cell,
 *   revisits a cell, or shares a cell with another color's path.
 * - Adjacent endpoints connected via >= 6-cell detours, self-adjacent U-turns, and
 *   unused empty cells are all valid.
 */
export function validateProof(
  board: BoardState,
  proof: ProofSubmission,
): ProofValidationResult {
  const result = validateAndNormalizeProof(board, proof);
  return result.ok ? { ok: true } : result;
}

// ============================================================================
// 5. Proof Draft & Checklist Helpers
// ============================================================================

/** Converts an interactive UI `ProofDraft` into a canonical `ProofSubmission`. */
export function draftToProofSubmission(draft: ProofDraft): ProofSubmission {
  const isDraftObj = draft != null && typeof draft === 'object';
  const rawDraftPartners: unknown = isDraftObj ? draft.partners : undefined;
  const draftPartners =
    rawDraftPartners != null &&
    typeof rawDraftPartners === 'object' &&
    !Array.isArray(rawDraftPartners)
      ? (rawDraftPartners as Record<string, unknown>)
      : null;

  const partners: ProofPartnerPlacement[] = [];
  if (draftPartners !== null) {
    for (const color of POOL_COLORS) {
      const rawCoord = Object.hasOwn(draftPartners, color)
        ? draftPartners[color]
        : undefined;
      const snap = snapshotCell(rawCoord);
      if (snap !== null) {
        partners.push({
          color,
          r:
            typeof snap.r === 'number'
              ? normalizeCoordNum(snap.r)
              : (snap.r as number),
          c:
            typeof snap.c === 'number'
              ? normalizeCoordNum(snap.c)
              : (snap.c as number),
        });
      }
    }
  }

  const rawDraftPaths: unknown = isDraftObj ? draft.paths : undefined;
  const draftPaths =
    rawDraftPaths != null &&
    typeof rawDraftPaths === 'object' &&
    !Array.isArray(rawDraftPaths)
      ? (rawDraftPaths as Record<string, unknown>)
      : null;

  const paths: Record<string, CellCoord[]> = {};
  if (draftPaths !== null) {
    for (const color of Object.keys(draftPaths)) {
      const rawPath = draftPaths[color];
      if (!Array.isArray(rawPath)) {
        continue;
      }
      const rawLen: unknown = rawPath.length;
      if (typeof rawLen !== 'number' || !Number.isInteger(rawLen) || rawLen <= 0) {
        continue;
      }
      const clonedPath: CellCoord[] = [];
      for (let i = 0; i < rawLen; i += 1) {
        const rawCell: unknown = rawPath[i];
        const snap = snapshotCell(rawCell);
        if (snap !== null) {
          clonedPath.push({
            r:
              typeof snap.r === 'number'
                ? normalizeCoordNum(snap.r)
                : (snap.r as number),
            c:
              typeof snap.c === 'number'
                ? normalizeCoordNum(snap.c)
                : (snap.c as number),
          });
        } else {
          clonedPath.push(rawCell as CellCoord);
        }
      }
      Object.defineProperty(paths, color, {
        value: clonedPath,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  }

  return { partners, paths };
}

export type ProofPairChecklistStatus =
  | 'unpaired'
  | 'not-connected'
  | 'too-short'
  | 'invalid'
  | 'valid';

export interface ProofPairChecklistItem {
  color: PieceColor;
  isFixed: boolean;
  needsPartner: boolean;
  hasPartner: boolean;
  length: number;
  status: ProofPairChecklistStatus;
  errorCodes: ProofValidationErrorCode[];
}

/**
 * Computes per-color live status for the Proof Mode checklist by running
 * a single-read proof validation pass and mapping diagnostics to each active
 * color in canonical order.
 */
export function getProofChecklist(
  board: BoardState,
  submission: ProofSubmission,
): ProofPairChecklistItem[] {
  const activeColors = getActiveColors(board);
  const unpairedSet = new Set<PoolColor>(getUnpairedColors(board));
  const { validation, submittedPartnerColors, oobPartnerColors, pathLengths } =
    validateAndAnalyzeProof(board, submission);

  const errorsByColor = new Map<PieceColor, ProofValidationErrorCode[]>();
  if (!validation.ok) {
    for (const err of validation.errors) {
      if (err.color !== undefined) {
        const list = errorsByColor.get(err.color);
        if (list) {
          if (!list.includes(err.code)) {
            list.push(err.code);
          }
        } else {
          errorsByColor.set(err.color, [err.code]);
        }
      }
    }
  }

  return activeColors.map((color): ProofPairChecklistItem => {
    const fixed = isFixedColor(color);
    const needsPartner = !fixed && unpairedSet.has(color);
    const errorCodes = errorsByColor.get(color) ?? [];
    const partnerInvalid =
      needsPartner &&
      (!submittedPartnerColors.has(color) ||
        errorCodes.includes('bad-partners') ||
        (errorCodes.includes('out-of-bounds') && oobPartnerColors.has(color)));
    const hasPartner = !needsPartner || !partnerInvalid;
    const length = pathLengths.get(color) ?? 0;

    let status: ProofPairChecklistStatus;
    if (needsPartner && !hasPartner) {
      status = 'unpaired';
    } else if (errorCodes.length === 0) {
      status = 'valid';
    } else if (errorCodes.includes('pair-missing')) {
      status = 'not-connected';
    } else if (errorCodes.length === 1 && errorCodes[0] === 'path-too-short') {
      status = 'too-short';
    } else {
      status = 'invalid';
    }

    return {
      color,
      isFixed: fixed,
      needsPartner,
      hasPartner,
      length,
      status,
      errorCodes,
    };
  });
}

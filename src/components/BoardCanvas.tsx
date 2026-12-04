import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Lock } from 'lucide-react';
import {
  MIN_PATH_LENGTH,
  getPieceColorMeta,
  isFixedColor,
  isPieceColor,
  isPoolColor,
  type CellCoord,
  type PieceColor,
  type PoolColor,
} from '../engine';
import { useI18n } from '../i18n';
import { useGame } from '../state';

export interface BoardCanvasProps {
  partnerPlacementColor: PoolColor | null;
  onClearPartnerPlacement: () => void;
}

interface ActiveDragState {
  active: boolean;
  source: 'pointer' | 'touch' | null;
  pointerId: number | null;
  mode: 'prove' | 'scratchpad' | null;
  color: PieceColor | null;
  lastCell: CellCoord | null;
  trail: CellCoord[];
  targetEndpoint: CellCoord | null;
  moved: boolean;
}

interface InteractionStartResult {
  startedDrag: boolean;
  dragColor: PieceColor | null;
  trail: CellCoord[];
  targetEndpoint: CellCoord | null;
}

const NO_DRAG_RESULT: InteractionStartResult = {
  startedDrag: false,
  dragColor: null,
  trail: [],
  targetEndpoint: null,
};

function createIdleDrag(): ActiveDragState {
  return {
    active: false,
    source: null,
    pointerId: null,
    mode: null,
    color: null,
    lastCell: null,
    trail: [],
    targetEndpoint: null,
    moved: false,
  };
}

function sameCell(a: CellCoord | null | undefined, b: CellCoord | null | undefined): boolean {
  return Boolean(a && b && a.r === b.r && a.c === b.c);
}

function isOrthogonallyAdjacent(a: CellCoord, b: CellCoord): boolean {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
}

function getBoardPieceCoords(
  cells: readonly (readonly string[])[],
  color: PieceColor,
): CellCoord[] {
  const coords: CellCoord[] = [];
  for (let r = 0; r < cells.length; r += 1) {
    const row = cells[r];
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] === color) {
        coords.push({ r, c });
      }
    }
  }
  return coords;
}

function getCellCoordFromElement(el: EventTarget | null): CellCoord | null {
  if (!(el instanceof Element)) {
    return null;
  }
  const cellEl = el.closest<HTMLElement>('[data-row][data-col]');
  if (!cellEl) {
    return null;
  }
  const r = Number(cellEl.dataset.row);
  const c = Number(cellEl.dataset.col);
  return Number.isInteger(r) && Number.isInteger(c) ? { r, c } : null;
}

function getCellCoordAtPoint(clientX: number, clientY: number): CellCoord | null {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') {
    return null;
  }
  const el = document.elementFromPoint(clientX, clientY);
  return getCellCoordFromElement(el);
}

function buildPolylinePoints(path: readonly CellCoord[]): string {
  return path.map((p) => `${p.c * 100 + 50},${p.r * 100 + 50}`).join(' ');
}

export function BoardCanvas({
  partnerPlacementColor,
  onClearPartnerPlacement,
}: BoardCanvasProps) {
  const { t } = useI18n();
  const {
    match,
    currentRound,
    selectedColor,
    stagedPlacements,
    placementError,
    stageCell,
    unstageCell,
    scratchpadEnabled,
    scratchpadPaths,
    scratchpadActiveColor,
    startScratchpadPath,
    extendScratchpadPath,
    proofDraft,
    activeProofColor,
    proofErrors,
    startProofPath,
    extendProofPath,
    placeProofPartner,
    isAiThinking,
  } = useGame();

  const dragRef = useRef<ActiveDragState>(createIdleDrag());
  const handledByPointerRef = useRef<CellCoord | null>(null);
  const suppressNextTouchStartRef = useRef(false);
  const suppressNextTouchPointerDownRef = useRef(false);
  const explicitPartnerCoordsRef = useRef<Partial<Record<PoolColor, CellCoord>>>({});

  const board = currentRound?.board ?? null;
  const isPlacePhase = match.phase === 'place';
  const isProvePhase = match.phase === 'prove';
  const isInteractive = (isPlacePhase || isProvePhase) && !isAiThinking && board !== null;

  useEffect(() => {
    if (!isProvePhase) {
      explicitPartnerCoordsRef.current = {};
      return;
    }
    const tracked = explicitPartnerCoordsRef.current;
    for (const colorKey of Object.keys(tracked) as PoolColor[]) {
      const partner = proofDraft.partners[colorKey];
      if (!partner || !sameCell(tracked[colorKey], partner)) {
        delete tracked[colorKey];
      }
    }
  }, [isProvePhase, proofDraft.partners]);

  // Lookup maps for O(1) cell rendering
  const stagedByCoord = useMemo(() => {
    const map = new Map<string, PoolColor>();
    if (isPlacePhase) {
      for (const move of stagedPlacements) {
        map.set(`${move.r},${move.c}`, move.color);
      }
    }
    return map;
  }, [isPlacePhase, stagedPlacements]);

  const partnerByCoord = useMemo(() => {
    const map = new Map<string, PoolColor>();
    if (isProvePhase) {
      for (const [colorKey, coord] of Object.entries(proofDraft.partners)) {
        if (isPoolColor(colorKey) && coord) {
          map.set(`${coord.r},${coord.c}`, colorKey);
        }
      }
    }
    return map;
  }, [isProvePhase, proofDraft.partners]);

  const proofPathColorByCoord = useMemo(() => {
    const map = new Map<string, PieceColor>();
    if (isProvePhase) {
      for (const [colorKey, coords] of Object.entries(proofDraft.paths)) {
        if (isPieceColor(colorKey)) {
          for (const coord of coords) {
            map.set(`${coord.r},${coord.c}`, colorKey);
          }
        }
      }
    }
    return map;
  }, [isProvePhase, proofDraft.paths]);

  const scratchpadColorByCoord = useMemo(() => {
    const map = new Map<string, PieceColor>();
    if (isPlacePhase) {
      for (const [colorKey, coords] of Object.entries(scratchpadPaths)) {
        if (isPieceColor(colorKey)) {
          for (const coord of coords) {
            map.set(`${coord.r},${coord.c}`, colorKey);
          }
        }
      }
    }
    return map;
  }, [isPlacePhase, scratchpadPaths]);

  const errorCellsSet = useMemo(() => {
    const set = new Set<string>();
    if (isProvePhase) {
      for (const err of proofErrors) {
        if (err.cells) {
          for (const cell of err.cells) {
            set.add(`${cell.r},${cell.c}`);
          }
        }
      }
    } else if (
      isPlacePhase &&
      placementError &&
      'cells' in placementError &&
      placementError.cells
    ) {
      for (const cell of placementError.cells) {
        set.add(`${cell.r},${cell.c}`);
      }
    }
    return set;
  }, [isPlacePhase, isProvePhase, placementError, proofErrors]);

  const resolveProofTargetEndpoint = useCallback(
    (
      color: PieceColor,
      start: CellCoord,
      existingPath: readonly CellCoord[] | undefined,
    ): CellCoord | null => {
      if (!board) {
        return null;
      }
      const boardPieces = getBoardPieceCoords(board.cells, color);
      if (boardPieces.length === 0) {
        return null;
      }
      if (boardPieces.length >= 2) {
        return sameCell(boardPieces[0], start) ? boardPieces[1] : boardPieces[0];
      }
      if (!isPoolColor(color)) {
        return null;
      }
      const partner = proofDraft.partners[color];
      if (!partner) {
        return null;
      }
      if (!sameCell(start, boardPieces[0])) {
        return boardPieces[0];
      }
      const isAutoPartner =
        existingPath !== undefined &&
        existingPath.length >= 2 &&
        sameCell(existingPath[0], boardPieces[0]) &&
        sameCell(existingPath[existingPath.length - 1], partner) &&
        !sameCell(explicitPartnerCoordsRef.current[color], partner);
      return isAutoPartner ? null : partner;
    },
    [board, proofDraft.partners],
  );

  const handleProofInteractionStart = useCallback(
    (coord: CellCoord): InteractionStartResult => {
      if (!board || !isProvePhase || isAiThinking) {
        return NO_DRAG_RESULT;
      }

      const cellChar = board.cells[coord.r]?.[coord.c];
      if (!cellChar || cellChar === '#') {
        return NO_DRAG_RESULT;
      }

      const coordKey = `${coord.r},${coord.c}`;
      const boardPieceColor: PieceColor | null = isPieceColor(cellChar) ? cellChar : null;
      const ghostPartnerColor: PoolColor | null = partnerByCoord.get(coordKey) ?? null;
      const cellPieceColor: PieceColor | null = boardPieceColor ?? ghostPartnerColor;
      const existingPathOwner = proofPathColorByCoord.get(coordKey) ?? null;

      // Explicit checklist-selected partner placement on an empty unoccupied cell
      if (
        partnerPlacementColor !== null &&
        cellChar === '.' &&
        ghostPartnerColor === null &&
        (existingPathOwner === null || existingPathOwner === partnerPlacementColor)
      ) {
        explicitPartnerCoordsRef.current[partnerPlacementColor] = coord;
        placeProofPartner(partnerPlacementColor, coord);
        onClearPartnerPlacement();
        return NO_DRAG_RESULT;
      }

      const activePath =
        activeProofColor !== null ? proofDraft.paths[activeProofColor] : undefined;
      const activeTip =
        activePath && activePath.length > 0
          ? activePath[activePath.length - 1]
          : null;

      // Priority 1: Click-to-step / undo / complete on activeProofColor
      if (activeProofColor !== null && activePath && activeTip && isOrthogonallyAdjacent(activeTip, coord)) {
        const activeTarget = resolveProofTargetEndpoint(
          activeProofColor,
          activePath[0],
          activePath,
        );

        // 1a. Undo 1 step by clicking previous cell
        if (activePath.length >= 2 && sameCell(coord, activePath[activePath.length - 2])) {
          extendProofPath(coord, activeProofColor);
          return {
            startedDrag: true,
            dragColor: activeProofColor,
            trail: activePath.slice(0, -1),
            targetEndpoint: activeTarget,
          };
        }

        const alreadyCompleted =
          activeTarget !== null &&
          activePath.length >= 2 &&
          sameCell(activeTip, activeTarget);

        // 1b. Complete on destination endpoint of activeProofColor
        if (
          !alreadyCompleted &&
          cellPieceColor === activeProofColor &&
          !sameCell(coord, activePath[0]) &&
          (existingPathOwner === null || existingPathOwner === activeProofColor)
        ) {
          extendProofPath(coord, activeProofColor);
          return NO_DRAG_RESULT;
        }

        // 1c. Step onto adjacent empty cell not already in activePath and not owned by another color
        if (
          !alreadyCompleted &&
          cellChar === '.' &&
          !activePath.some((c) => sameCell(c, coord)) &&
          (ghostPartnerColor === null || ghostPartnerColor === activeProofColor) &&
          (existingPathOwner === null || existingPathOwner === activeProofColor)
        ) {
          extendProofPath(coord, activeProofColor);
          return {
            startedDrag: true,
            dragColor: activeProofColor,
            trail: [...activePath, coord],
            targetEndpoint: activeTarget,
          };
        }
      }

      // Priority 2: Resume drag from current path tip (for mid-path lift & continue)
      if (
        activeProofColor !== null &&
        activePath &&
        activePath.length >= 2 &&
        activeTip &&
        sameCell(coord, activeTip) &&
        cellChar === '.'
      ) {
        const activeTarget = resolveProofTargetEndpoint(
          activeProofColor,
          activePath[0],
          activePath,
        );
        return {
          startedDrag: true,
          dragColor: activeProofColor,
          trail: [...activePath],
          targetEndpoint: activeTarget,
        };
      }

      // Priority 3: Start / restart path from any piece (fixed, committed, or ghost partner)
      if (cellPieceColor !== null) {
        if (partnerPlacementColor !== null) {
          onClearPartnerPlacement();
        }
        if (
          isPoolColor(cellPieceColor) &&
          boardPieceColor === null &&
          ghostPartnerColor === cellPieceColor
        ) {
          explicitPartnerCoordsRef.current[cellPieceColor] = coord;
        }
        const targetEndpoint = resolveProofTargetEndpoint(
          cellPieceColor,
          coord,
          proofDraft.paths[cellPieceColor],
        );
        startProofPath(cellPieceColor, coord);
        return {
          startedDrag: true,
          dragColor: cellPieceColor,
          trail: [coord],
          targetEndpoint,
        };
      }

      // Priority 4: Fallback explicit partner placement when activeProofColor is an unpaired PoolColor
      if (
        cellChar === '.' &&
        activeProofColor !== null &&
        isPoolColor(activeProofColor) &&
        board.poolRemaining[activeProofColor] === 1 &&
        !proofDraft.partners[activeProofColor] &&
        (existingPathOwner === null || existingPathOwner === activeProofColor)
      ) {
        explicitPartnerCoordsRef.current[activeProofColor] = coord;
        placeProofPartner(activeProofColor, coord);
        return NO_DRAG_RESULT;
      }

      return NO_DRAG_RESULT;
    },
    [
      activeProofColor,
      board,
      extendProofPath,
      isAiThinking,
      isProvePhase,
      onClearPartnerPlacement,
      partnerByCoord,
      partnerPlacementColor,
      placeProofPartner,
      proofDraft.partners,
      proofDraft.paths,
      proofPathColorByCoord,
      resolveProofTargetEndpoint,
      startProofPath,
    ],
  );

  const handleScratchpadStart = useCallback(
    (coord: CellCoord): InteractionStartResult => {
      if (!board || !isPlacePhase || !scratchpadEnabled || isAiThinking) {
        return NO_DRAG_RESULT;
      }
      const cellChar = board.cells[coord.r]?.[coord.c];
      if (!cellChar || cellChar === '#') {
        return NO_DRAG_RESULT;
      }

      const activePath =
        scratchpadActiveColor !== null
          ? scratchpadPaths[scratchpadActiveColor]
          : undefined;
      const activeTip =
        activePath && activePath.length > 0
          ? activePath[activePath.length - 1]
          : null;
      const isAlreadyTerminated =
        scratchpadActiveColor !== null &&
        activePath !== undefined &&
        activePath.length >= 2 &&
        activeTip !== null &&
        board.cells[activeTip.r]?.[activeTip.c] === scratchpadActiveColor;

      // Priority 1: Click-to-step / undo / complete on active scratchpad path
      if (
        scratchpadActiveColor !== null &&
        activePath &&
        activeTip &&
        isOrthogonallyAdjacent(activeTip, coord)
      ) {
        if (activePath.length >= 2 && sameCell(coord, activePath[activePath.length - 2])) {
          extendScratchpadPath(coord, scratchpadActiveColor);
          return {
            startedDrag: true,
            dragColor: scratchpadActiveColor,
            trail: activePath.slice(0, -1),
            targetEndpoint: null,
          };
        }

        if (
          !isAlreadyTerminated &&
          cellChar === scratchpadActiveColor &&
          !activePath.some((c) => sameCell(c, coord))
        ) {
          extendScratchpadPath(coord, scratchpadActiveColor);
          return NO_DRAG_RESULT;
        }

        if (
          !isAlreadyTerminated &&
          cellChar === '.' &&
          !activePath.some((c) => sameCell(c, coord))
        ) {
          extendScratchpadPath(coord, scratchpadActiveColor);
          return {
            startedDrag: true,
            dragColor: scratchpadActiveColor,
            trail: [...activePath, coord],
            targetEndpoint: null,
          };
        }
      }

      // Priority 2: Resume drag from current tip on empty cell
      if (
        scratchpadActiveColor !== null &&
        activePath &&
        activeTip &&
        sameCell(activeTip, coord) &&
        cellChar === '.'
      ) {
        return {
          startedDrag: true,
          dragColor: scratchpadActiveColor,
          trail: [...activePath],
          targetEndpoint: null,
        };
      }

      // Priority 3: Start a new memo path from a board piece
      if (isPieceColor(cellChar)) {
        startScratchpadPath(cellChar, coord);
        return {
          startedDrag: true,
          dragColor: cellChar,
          trail: [coord],
          targetEndpoint: null,
        };
      }

      // Priority 4: Start a new memo path from an empty cell
      if (cellChar === '.') {
        const memoColor: PieceColor = selectedColor ?? scratchpadActiveColor ?? 'A';
        startScratchpadPath(memoColor, coord);
        return {
          startedDrag: true,
          dragColor: memoColor,
          trail: [coord],
          targetEndpoint: null,
        };
      }

      return NO_DRAG_RESULT;
    },
    [
      board,
      extendScratchpadPath,
      isAiThinking,
      isPlacePhase,
      scratchpadActiveColor,
      scratchpadEnabled,
      scratchpadPaths,
      selectedColor,
      startScratchpadPath,
    ],
  );

  const handleDragMove = useCallback(
    (coord: CellCoord) => {
      const drag = dragRef.current;
      if (!drag.active || !drag.color || !drag.lastCell || !board) {
        return;
      }
      if (sameCell(coord, drag.lastCell)) {
        return;
      }

      const dr = coord.r - drag.lastCell.r;
      const dc = coord.c - drag.lastCell.c;
      const dist = Math.abs(dr) + Math.abs(dc);

      // Strictly reject diagonals (never interpolate diagonal jumps)
      if (dr !== 0 && dc !== 0) {
        return;
      }

      const stepAndExtend = (next: CellCoord): boolean => {
        const dragColor = drag.color;
        if (!dragColor) {
          return false;
        }
        const ch = board.cells[next.r]?.[next.c];
        if (!ch || ch === '#') {
          return false;
        }

        const trail = drag.trail;
        const last = trail.length > 0 ? trail[trail.length - 1] : drag.lastCell;
        if (!last || !isOrthogonallyAdjacent(last, next)) {
          return false;
        }

        // 1. Drag-back undo (always permitted, even from a reached target endpoint)
        if (trail.length >= 2 && sameCell(next, trail[trail.length - 2])) {
          if (drag.mode === 'prove') {
            extendProofPath(next, dragColor);
          } else if (drag.mode === 'scratchpad') {
            extendScratchpadPath(next, dragColor);
          }
          trail.pop();
          drag.lastCell = next;
          drag.moved = true;
          return true;
        }

        // 2. Reject self-revisit of any cell already in the active path
        if (trail.some((c) => sameCell(c, next))) {
          return false;
        }

        const nextKey = `${next.r},${next.c}`;

        if (drag.mode === 'prove') {
          const targetEndpoint = drag.targetEndpoint;
          // Reject overshooting an already-reached fixed/explicit target endpoint
          if (
            targetEndpoint !== null &&
            trail.length >= 2 &&
            sameCell(last, targetEndpoint)
          ) {
            return false;
          }

          const isReachingTarget =
            targetEndpoint !== null && sameCell(next, targetEndpoint);
          const otherPathOwner = proofPathColorByCoord.get(nextKey) ?? null;
          const isOccupiedByOtherPath =
            otherPathOwner !== null && otherPathOwner !== dragColor;

          if (!isReachingTarget) {
            if (ch !== '.') {
              return false;
            }
            const otherPartnerOwner = partnerByCoord.get(nextKey) ?? null;
            const isOccupiedByOtherPartner =
              otherPartnerOwner !== null && otherPartnerOwner !== dragColor;
            if (isOccupiedByOtherPartner || isOccupiedByOtherPath) {
              return false;
            }
          } else if (isOccupiedByOtherPath) {
            return false;
          }

          extendProofPath(next, dragColor);
          trail.push(next);
          drag.lastCell = next;
          drag.moved = true;
          return true;
        }

        if (drag.mode === 'scratchpad') {
          if (trail.length >= 2 && board.cells[last.r]?.[last.c] === dragColor) {
            return false;
          }
          if (isPieceColor(ch) && ch !== dragColor) {
            return false;
          }
          extendScratchpadPath(next, dragColor);
          trail.push(next);
          drag.lastCell = next;
          drag.moved = true;
          return true;
        }

        return false;
      };

      if (dist === 1) {
        stepAndExtend(coord);
        return;
      }

      // Fast straight-line interpolation (2..4 cells) so rapid swipes never drop orthogonal steps
      if (dist >= 2 && dist <= 4) {
        const stepR = Math.sign(dr);
        const stepC = Math.sign(dc);
        let curR = drag.lastCell.r;
        let curC = drag.lastCell.c;
        for (let i = 0; i < dist; i += 1) {
          curR += stepR;
          curC += stepC;
          if (!stepAndExtend({ r: curR, c: curC })) {
            break;
          }
        }
      }
    },
    [
      board,
      extendProofPath,
      extendScratchpadPath,
      partnerByCoord,
      proofPathColorByCoord,
    ],
  );

  const endDrag = useCallback((source: 'pointer' | 'touch') => {
    if (dragRef.current.active && dragRef.current.source === source) {
      if (dragRef.current.moved) {
        handledByPointerRef.current = null;
      }
      dragRef.current = createIdleDrag();
    }
  }, []);

  // Keep latest handlers accessible to window pointer listeners without reading refs during render
  const moveHandlerRef = useRef(handleDragMove);
  const endDragRef = useRef(endDrag);
  useEffect(() => {
    moveHandlerRef.current = handleDragMove;
    endDragRef.current = endDrag;
  }, [handleDragMove, endDrag]);

  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || drag.source !== 'pointer') {
        return;
      }
      if (drag.pointerId !== null && e.pointerId !== drag.pointerId) {
        return;
      }
      const coord = getCellCoordAtPoint(e.clientX, e.clientY);
      if (coord) {
        moveHandlerRef.current(coord);
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        suppressNextTouchStartRef.current = false;
      }
      const drag = dragRef.current;
      if (!drag.active || drag.source !== 'pointer') {
        return;
      }
      if (drag.pointerId !== null && e.pointerId !== drag.pointerId) {
        return;
      }
      endDragRef.current('pointer');
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, []);

  const handleCellPointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    r: number,
    c: number,
  ) => {
    if (!isInteractive) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }

    // Standard placement mode uses click handler cleanly (no drag needed)
    if (isPlacePhase && !scratchpadEnabled) {
      return;
    }

    if (e.pointerType === 'touch') {
      if (suppressNextTouchPointerDownRef.current) {
        suppressNextTouchPointerDownRef.current = false;
        return;
      }
      if (dragRef.current.active && dragRef.current.source === 'touch') {
        return;
      }
      suppressNextTouchStartRef.current = true;
    } else if (dragRef.current.active && dragRef.current.source === 'touch') {
      return;
    }

    const coord: CellCoord = { r, c };
    handledByPointerRef.current = coord;

    if (isProvePhase) {
      const result = handleProofInteractionStart(coord);
      if (result.startedDrag && result.dragColor) {
        dragRef.current = {
          active: true,
          source: 'pointer',
          pointerId: e.pointerId,
          mode: 'prove',
          color: result.dragColor,
          lastCell: coord,
          trail: result.trail,
          targetEndpoint: result.targetEndpoint,
          moved: false,
        };
      }
      return;
    }

    if (isPlacePhase && scratchpadEnabled) {
      const result = handleScratchpadStart(coord);
      if (result.startedDrag && result.dragColor) {
        dragRef.current = {
          active: true,
          source: 'pointer',
          pointerId: e.pointerId,
          mode: 'scratchpad',
          color: result.dragColor,
          lastCell: coord,
          trail: result.trail,
          targetEndpoint: null,
          moved: false,
        };
      }
    }
  };

  const handleBoardTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!isInteractive) {
      return;
    }
    if (isPlacePhase && !scratchpadEnabled) {
      return;
    }
    if (suppressNextTouchStartRef.current) {
      suppressNextTouchStartRef.current = false;
      return;
    }
    if (dragRef.current.active) {
      return;
    }
    const touch = e.touches[0];
    if (!touch) {
      return;
    }
    const coord =
      getCellCoordAtPoint(touch.clientX, touch.clientY) ??
      getCellCoordFromElement(e.target);
    if (!coord) {
      return;
    }

    suppressNextTouchPointerDownRef.current = true;
    handledByPointerRef.current = coord;

    if (isProvePhase) {
      const result = handleProofInteractionStart(coord);
      if (result.startedDrag && result.dragColor) {
        dragRef.current = {
          active: true,
          source: 'touch',
          pointerId: null,
          mode: 'prove',
          color: result.dragColor,
          lastCell: coord,
          trail: result.trail,
          targetEndpoint: result.targetEndpoint,
          moved: false,
        };
      }
      return;
    }

    if (isPlacePhase && scratchpadEnabled) {
      const result = handleScratchpadStart(coord);
      if (result.startedDrag && result.dragColor) {
        dragRef.current = {
          active: true,
          source: 'touch',
          pointerId: null,
          mode: 'scratchpad',
          color: result.dragColor,
          lastCell: coord,
          trail: result.trail,
          targetEndpoint: null,
          moved: false,
        };
      }
    }
  };

  const handleBoardTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    // Do NOT call e.preventDefault() — CSS touch-action: none prevents scroll with zero passive warnings
    if (!dragRef.current.active || dragRef.current.source !== 'touch') {
      return;
    }
    const touch = e.touches[0];
    if (!touch) {
      return;
    }
    const coord = getCellCoordAtPoint(touch.clientX, touch.clientY);
    if (coord) {
      handleDragMove(coord);
    }
  };

  const handleBoardTouchEnd = () => {
    suppressNextTouchPointerDownRef.current = false;
    endDrag('touch');
  };

  const handleCellClick = (
    e: ReactMouseEvent<HTMLButtonElement>,
    r: number,
    c: number,
  ) => {
    if (!isInteractive) {
      return;
    }

    const coord: CellCoord = { r, c };

    // Standard placement mode
    if (isPlacePhase && !scratchpadEnabled) {
      if (stagedByCoord.has(`${r},${c}`)) {
        unstageCell(r, c);
      } else {
        stageCell(r, c);
      }
      return;
    }

    // Deduplicate trailing synthetic click after pointerdown/touchstart on same cell
    const handledCoord = handledByPointerRef.current;
    handledByPointerRef.current = null;
    if (e.detail !== 0 && handledCoord && sameCell(handledCoord, coord)) {
      return;
    }

    // Keyboard activation (detail === 0) or direct programmatic click fallback
    if (isProvePhase) {
      handleProofInteractionStart(coord);
    } else if (isPlacePhase && scratchpadEnabled) {
      handleScratchpadStart(coord);
    }
  };

  // Active proof path tip badge for live N/6 feedback
  const activeTipBadge = useMemo(() => {
    if (!isProvePhase || !activeProofColor || !board) {
      return null;
    }
    const path = proofDraft.paths[activeProofColor];
    if (!path || path.length === 0) {
      return null;
    }
    const tip = path[path.length - 1];
    return {
      color: activeProofColor,
      length: path.length,
      isEnough: path.length >= MIN_PATH_LENGTH,
      leftPct: ((tip.c + 0.5) / board.width) * 100,
      topPct: ((tip.r + 0.5) / board.height) * 100,
    };
  }, [activeProofColor, board, isProvePhase, proofDraft.paths]);

  const proofPathEntries = useMemo(() => {
    if (!isProvePhase) {
      return [];
    }
    const entries: Array<{ color: PieceColor; path: CellCoord[] }> = [];
    for (const [colorKey, path] of Object.entries(proofDraft.paths)) {
      if (isPieceColor(colorKey) && path.length >= 2) {
        entries.push({ color: colorKey, path });
      }
    }
    return entries;
  }, [isProvePhase, proofDraft.paths]);

  const scratchpadEntries = useMemo(() => {
    if (!isPlacePhase) {
      return [];
    }
    const entries: Array<{ color: PieceColor; path: CellCoord[] }> = [];
    for (const [colorKey, path] of Object.entries(scratchpadPaths)) {
      if (isPieceColor(colorKey) && path.length >= 2) {
        entries.push({ color: colorKey, path });
      }
    }
    return entries;
  }, [isPlacePhase, scratchpadPaths]);

  if (!board) {
    return null;
  }

  const pieceFontClass =
    board.width >= 11
      ? 'text-[11px] sm:text-xs'
      : board.width >= 9
        ? 'text-xs sm:text-sm'
        : 'text-sm sm:text-base';

  return (
    <div className="flex w-full flex-col items-center gap-2">
      {/* Outer Board Surface */}
      <div
        className={`dp-board-surface dp-board-frame relative mx-auto rounded-2xl p-2 sm:p-2.5 transition-all ${
          isProvePhase
            ? 'border-2 border-crimson-500/65 bg-obsidian-900/95 shadow-crimson-glow'
            : scratchpadEnabled
              ? 'border-2 border-dashed border-neon-cyan/70 bg-obsidian-900/95 shadow-neon-glow'
              : 'border border-gold-400/35 bg-obsidian-900/95 shadow-panel'
        }`}
      >
        <div
          role="grid"
          data-testid="board-grid"
          data-width={String(board.width)}
          data-height={String(board.height)}
          data-phase={match.phase}
          onTouchStart={handleBoardTouchStart}
          onTouchMove={handleBoardTouchMove}
          onTouchEnd={handleBoardTouchEnd}
          onTouchCancel={handleBoardTouchEnd}
          className="dp-board-surface relative grid w-full scroll-mt-20 overflow-hidden rounded-xl border border-obsidian-700/90 bg-obsidian-950"
          style={{
            aspectRatio: `${board.width} / ${board.height}`,
            gridTemplateColumns: `repeat(${board.width}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${board.height}, minmax(0, 1fr))`,
          }}
        >
          {/* Layer 0: Base Interactive Grid Cells */}
          {board.cells.map((row, r) =>
            row.map((ch, c) => {
              const coordKey = `${r},${c}`;
              const isWall = ch === '#';
              const boardPiece: PieceColor | null = isPieceColor(ch) ? ch : null;
              const stagedColor: PoolColor | null =
                isPlacePhase && ch === '.' ? (stagedByCoord.get(coordKey) ?? null) : null;
              const ghostPartnerColor: PoolColor | null =
                isProvePhase && ch === '.' ? (partnerByCoord.get(coordKey) ?? null) : null;

              const proofPathColor: PieceColor | null = isProvePhase
                ? (proofPathColorByCoord.get(coordKey) ?? null)
                : null;
              const scratchpadColor: PieceColor | null = isPlacePhase
                ? (scratchpadColorByCoord.get(coordKey) ?? null)
                : null;

              const isFixed = boardPiece !== null && isFixedColor(boardPiece);
              const isStaged = stagedColor !== null || ghostPartnerColor !== null;
              const isPartner = ghostPartnerColor !== null;
              const displayPieceColor: PieceColor | null =
                boardPiece ?? stagedColor ?? ghostPartnerColor;

              const cellType: 'wall' | 'piece' | 'empty' = isWall
                ? 'wall'
                : displayPieceColor !== null
                  ? 'piece'
                  : 'empty';

              const pieceMeta = displayPieceColor
                ? getPieceColorMeta(displayPieceColor)
                : null;
              const pathMeta = proofPathColor
                ? getPieceColorMeta(proofPathColor)
                : null;
              const isErrorCell = errorCellsSet.has(coordKey);
              const isActiveColorPiece =
                isProvePhase &&
                displayPieceColor !== null &&
                displayPieceColor === activeProofColor;

              const ariaLabel = isWall
                ? `Row ${r + 1} Column ${c + 1} wall`
                : displayPieceColor
                  ? `Row ${r + 1} Column ${c + 1} piece ${displayPieceColor}${isFixed ? ' fixed' : ''}${isStaged ? ' staged' : ''}`
                  : `Row ${r + 1} Column ${c + 1} empty`;

              return (
                <button
                  key={coordKey}
                  type="button"
                  role="gridcell"
                  data-testid={`cell-${r}-${c}`}
                  data-row={String(r)}
                  data-col={String(c)}
                  data-cell-type={cellType}
                  data-color={displayPieceColor ?? undefined}
                  data-fixed={isFixed ? 'true' : 'false'}
                  data-staged={isStaged ? 'true' : 'false'}
                  data-partner={isPartner ? 'true' : undefined}
                  data-path-color={proofPathColor ?? undefined}
                  data-scratchpad-color={scratchpadColor ?? undefined}
                  aria-label={ariaLabel}
                  aria-disabled={!isInteractive ? 'true' : undefined}
                  tabIndex={isWall ? -1 : 0}
                  onPointerDown={(e) => handleCellPointerDown(e, r, c)}
                  onClick={(e) => handleCellClick(e, r, c)}
                  className={`dp-board-cell relative flex items-center justify-center border p-[2px] transition-colors ${
                    isWall
                      ? 'dp-wall-cell cursor-default border-obsidian-800/80'
                      : isInteractive
                        ? 'cursor-pointer border-obsidian-600/80 bg-obsidian-900/95 hover:bg-obsidian-800/90'
                        : 'cursor-default border-obsidian-600/80 bg-obsidian-900/95'
                  }`}
                  style={
                    !isWall && pathMeta && !displayPieceColor
                      ? { backgroundColor: `${pathMeta.hex}38` }
                      : undefined
                  }
                >
                  {/* Layer 3: Piece Token (pointer-events-none so elementFromPoint hits the cell button) */}
                  {pieceMeta && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none relative z-20 flex h-[84%] w-[84%] items-center justify-center font-mono font-extrabold leading-none ${pieceFontClass} ${
                        isFixed
                          ? 'rounded-md border-2 border-gold-300 shadow-md'
                          : isStaged
                            ? 'rounded-full border-2 border-dashed border-gold-200 opacity-95'
                            : 'rounded-full border-2 border-white/45 shadow-sm'
                      } ${isActiveColorPiece ? 'ring-2 ring-gold-300 ring-offset-1 ring-offset-obsidian-950' : ''}`}
                      style={{
                        backgroundColor: pieceMeta.hex,
                        color: pieceMeta.textHex,
                        boxShadow: isStaged
                          ? `0 0 18px ${pieceMeta.glowHex}cc, inset 0 1px 1px rgba(255,255,255,0.45)`
                          : `0 0 14px ${pieceMeta.glowHex}88, inset 0 1px 1px rgba(255,255,255,0.4)`,
                      }}
                    >
                      <span>{pieceMeta.color}</span>
                      {isFixed && (
                        <Lock
                          className="pointer-events-none absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-obsidian-950 p-[1px] text-gold-300"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  )}

                  {/* Crimson error ring highlight */}
                  {isErrorCell && (
                    <span
                      aria-hidden="true"
                      className="dp-animate-pulse-crimson pointer-events-none absolute inset-0.5 z-30 rounded-md border-2 border-crimson-400"
                    />
                  )}
                </button>
              );
            }),
          )}

          {/* Layer 1: Scratchpad Dashed SVG Overlay (Place phase only, pointer-events-none) */}
          {scratchpadEntries.length > 0 && (
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${board.width * 100} ${board.height * 100}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-10 h-full w-full"
            >
              {scratchpadEntries.map(({ color, path }) => {
                const meta = getPieceColorMeta(color);
                const points = buildPolylinePoints(path);
                return (
                  <g key={`scratch-${color}`} className="dp-neon-path-glow">
                    <polyline
                      points={points}
                      fill="none"
                      stroke={meta.glowHex}
                      strokeWidth={20}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray="18 14"
                      opacity={0.92}
                    />
                    <circle
                      cx={path[path.length - 1].c * 100 + 50}
                      cy={path[path.length - 1].r * 100 + 50}
                      r={15}
                      fill={meta.glowHex}
                      opacity={0.92}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Layer 2: Proof Mode Glowing Neon SVG Tubes (pointer-events-none) */}
          {proofPathEntries.length > 0 && (
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${board.width * 100} ${board.height * 100}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-10 h-full w-full"
            >
              {proofPathEntries.map(({ color, path }) => {
                const meta = getPieceColorMeta(color);
                const points = buildPolylinePoints(path);
                const isActive = color === activeProofColor;
                return (
                  <g key={`proof-${color}`} className="dp-neon-path-glow">
                    <polyline
                      points={points}
                      fill="none"
                      stroke={meta.glowHex}
                      strokeWidth={isActive ? 38 : 30}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={isActive ? 0.68 : 0.48}
                    />
                    <polyline
                      points={points}
                      fill="none"
                      stroke={meta.hex}
                      strokeWidth={isActive ? 18 : 15}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.98}
                    />
                    <polyline
                      points={points}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={isActive ? 5 : 4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={isActive ? 0.5 : 0.32}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Floating N/6 Live Counter Pill near Active Proof Tip */}
          {activeTipBadge && (
            <div
              aria-hidden="true"
              className={`dp-tabular pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold shadow-md ${
                activeTipBadge.isEnough
                  ? 'border-emerald-400 bg-obsidian-950/95 text-emerald-400'
                  : 'border-amber-400 bg-obsidian-950/95 text-amber-400'
              }`}
              style={{
                left: `${Math.min(92, Math.max(8, activeTipBadge.leftPct))}%`,
                top: `${Math.max(10, activeTipBadge.topPct - 3)}%`,
              }}
            >
              {activeTipBadge.color} {activeTipBadge.length}/{MIN_PATH_LENGTH}
              {activeTipBadge.isEnough ? ' ✓' : ''}
            </div>
          )}
        </div>
      </div>

      {/* Mode Ribbon below board so toggling Scratchpad or Partner Placement never shifts board-grid vertically */}
      {isPlacePhase && scratchpadEnabled && (
        <div className="inline-flex items-center gap-2 rounded-full border border-neon-cyan/50 bg-neon-cyan/10 px-3 py-1 font-mono text-xs font-semibold text-neon-cyan">
          <span className="h-2 w-2 rounded-full bg-neon-cyan shadow-neon-glow" />
          <span>{t('place.scratchpadActive')}</span>
        </div>
      )}

      {isProvePhase && partnerPlacementColor && (
        <div className="inline-flex items-center gap-2 rounded-full border border-gold-400/60 bg-gold-400/15 px-3 py-1 font-mono text-xs font-semibold text-gold-200">
          <span>
            {partnerPlacementColor}: {t('proof.partnerHint')}
          </span>
        </div>
      )}
    </div>
  );
}

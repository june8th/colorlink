import { useMemo } from 'react';
import {
  getPieceColorMeta,
  isFixedColor,
  isPieceColor,
  type BoardCellChar,
  type CellCoord,
  type PieceColor,
  type PlacementMove,
  type PoolColor,
  type ProofSubmission,
} from '../engine';

export interface BoardMiniPreviewProps {
  /** 2D grid of cell characters (or array of row strings for presets). */
  cells: readonly (readonly BoardCellChar[])[] | readonly string[];
  width: number;
  height: number;
  /** Optional proof paths + ghost partners to render over the mini-board (e.g. replay). */
  proof?: ProofSubmission | null;
  /** Optional newly placed cells to highlight during replay stepping. */
  highlightPlacements?: readonly PlacementMove[];
  /** Compact mode for 15 Lobby board cards vs richer mode for Replay modal. */
  variant?: 'thumbnail' | 'replay';
  /** Optional testid (NEVER use 'board-grid' or 'cell-*'!). */
  testId?: string;
  /** Optional cell testid prefix (e.g. 'replay-cell' -> 'replay-cell-r-c'). */
  cellTestIdPrefix?: string;
  className?: string;
}

function normalizeGrid(
  cells: readonly (readonly BoardCellChar[])[] | readonly string[],
): BoardCellChar[][] {
  return cells.map((row) =>
    typeof row === 'string'
      ? (row.split('') as BoardCellChar[])
      : [...row],
  );
}

function buildPolylinePoints(path: readonly CellCoord[]): string {
  return path.map((p) => `${p.c * 100 + 50},${p.r * 100 + 50}`).join(' ');
}

export function BoardMiniPreview({
  cells,
  width,
  height,
  proof = null,
  highlightPlacements,
  variant = 'thumbnail',
  testId,
  cellTestIdPrefix,
  className = '',
}: BoardMiniPreviewProps) {
  const grid = useMemo(() => normalizeGrid(cells), [cells]);

  const partnerMap = useMemo(() => {
    const map = new Map<string, PoolColor>();
    if (proof) {
      for (const partner of proof.partners) {
        map.set(`${partner.r},${partner.c}`, partner.color);
      }
    }
    return map;
  }, [proof]);

  const highlightSet = useMemo(() => {
    const set = new Set<string>();
    if (highlightPlacements) {
      for (const move of highlightPlacements) {
        set.add(`${move.r},${move.c}`);
      }
    }
    return set;
  }, [highlightPlacements]);

  const pathEntries = useMemo(() => {
    if (!proof) return [];
    const entries: Array<{ color: PieceColor; path: CellCoord[] }> = [];
    for (const [colorKey, coords] of Object.entries(proof.paths)) {
      if (isPieceColor(colorKey) && coords.length >= 2) {
        entries.push({ color: colorKey, path: coords });
      }
    }
    return entries;
  }, [proof]);

  const isThumbnail = variant === 'thumbnail';
  const fontSizeClass = isThumbnail
    ? 'text-[7px]'
    : width >= 11
      ? 'text-[9px] sm:text-[10px]'
      : width >= 9
        ? 'text-[10px] sm:text-xs'
        : 'text-xs sm:text-sm';

  return (
    <div
      data-testid={testId}
      aria-hidden={isThumbnail ? 'true' : undefined}
      className={`relative overflow-hidden rounded-lg border border-gold-400/25 bg-obsidian-950/90 ${className}`}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <div
        className={`grid h-full w-full ${isThumbnail ? 'gap-[1px] p-[2px]' : 'gap-[2px] p-1'}`}
        style={{
          gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${height}, minmax(0, 1fr))`,
        }}
      >
        {grid.map((row, r) =>
          row.map((ch, c) => {
            const key = `${r},${c}`;
            const isWall = ch === '#';
            const boardPiece = isPieceColor(ch) ? ch : null;
            const ghostPartner = partnerMap.get(key) ?? null;
            const pieceColor = boardPiece ?? ghostPartner;
            const isGhost = boardPiece === null && ghostPartner !== null;
            const isHighlighted = highlightSet.has(key);
            const meta = pieceColor ? getPieceColorMeta(pieceColor) : null;
            const isFixed = boardPiece !== null && isFixedColor(boardPiece);

            return (
              <div
                key={key}
                data-testid={cellTestIdPrefix ? `${cellTestIdPrefix}-${r}-${c}` : undefined}
                className={`relative flex items-center justify-center rounded-[2px] ${
                  isWall
                    ? 'dp-wall-cell border border-transparent'
                    : 'border border-obsidian-600/75 bg-obsidian-900/95'
                } ${isHighlighted ? 'ring-2 ring-gold-300' : ''}`}
              >
                {meta && (
                  <span
                    className={`pointer-events-none flex h-[84%] w-[84%] items-center justify-center font-mono font-bold leading-none ${fontSizeClass} ${
                      isFixed ? 'rounded-sm border border-gold-300/90' : 'rounded-full border border-white/35'
                    } ${isGhost ? 'border border-dashed border-gold-200 opacity-95' : ''}`}
                    style={{
                      backgroundColor: meta.hex,
                      color: meta.textHex,
                      boxShadow: isThumbnail ? `0 0 4px ${meta.glowHex}66` : `0 0 12px ${meta.glowHex}88`,
                    }}
                  >
                    {!isThumbnail || isFixed ? meta.color : ''}
                  </span>
                )}
              </div>
            );
          }),
        )}
      </div>

      {pathEntries.length > 0 && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${width * 100} ${height * 100}`}
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full p-1"
        >
          {pathEntries.map(({ color, path }) => {
            const meta = getPieceColorMeta(color);
            const points = buildPolylinePoints(path);
            return (
              <g key={color} className="dp-neon-path-glow">
                <polyline
                  points={points}
                  fill="none"
                  stroke={meta.glowHex}
                  strokeWidth={32}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.58}
                />
                <polyline
                  points={points}
                  fill="none"
                  stroke={meta.hex}
                  strokeWidth={16}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.98}
                />
                <polyline
                  points={points}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.4}
                />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

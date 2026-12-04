import {
  AlertTriangle,
  Check,
  Eraser,
  PencilLine,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { POOL_COLORS, getPieceColorMeta, type PoolColor } from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';

export interface PieceTrayProps {
  onRequestImpossible: () => void;
}

export function PieceTray({ onRequestImpossible }: PieceTrayProps) {
  const { t } = useI18n();
  const {
    currentRound,
    selectedColor,
    stagedPlacements,
    placementError,
    selectColor,
    clearStaged,
    confirmPlacement,
    scratchpadEnabled,
    toggleScratchpad,
    clearScratchpad,
    isAiThinking,
    soundEngine,
  } = useGame();

  if (!currentRound) {
    return null;
  }

  const { board, requiredPlacements, canPlaceMove, canDeclareImpossible } =
    currentRound;
  const stagedColors = new Set<PoolColor>(stagedPlacements.map((p) => p.color));
  const isForcedImpossible = !canPlaceMove;
  const canConfirm =
    canPlaceMove &&
    !isAiThinking &&
    stagedPlacements.length === requiredPlacements;

  const instructionKey: TranslationKey = isForcedImpossible
    ? 'place.instructionForcedImpossible'
    : requiredPlacements === 1
      ? 'place.instructionOpening'
      : 'place.instructionStandard';

  const handleSelectColor = (color: PoolColor) => {
    soundEngine.playUiClick();
    selectColor(color);
  };

  return (
    <section className="dp-glass-panel flex flex-col gap-3.5 rounded-2xl p-4">
      {/* Header + Staged Counter */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
          {t('place.pieceTrayTitle')}
        </h2>
        <span className="dp-tabular rounded-lg border border-gold-400/30 bg-obsidian-900/85 px-2.5 py-0.5 font-mono text-xs font-bold text-gold-200">
          {t('place.stagedCount', {
            staged: stagedPlacements.length,
            required: requiredPlacements,
          })}
        </span>
      </div>

      {/* Turn Instruction */}
      <p
        className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
          isForcedImpossible
            ? 'border-crimson-500/60 bg-crimson-950/75 font-semibold text-crimson-300'
            : 'border-obsidian-700/75 bg-obsidian-950/70 text-ink-secondary'
        }`}
      >
        {t(instructionKey)}
      </p>

      {/* 7-column Piece Pool Grid (A..N = 2 clean rows of 7) */}
      <div className="grid grid-cols-7 gap-1.5">
        {POOL_COLORS.map((color) => {
          const meta = getPieceColorMeta(color);
          const remaining = board.poolRemaining[color];
          const isSelected = selectedColor === color;
          const isAlreadyStaged = stagedColors.has(color);
          const isDisabled = remaining === 0 || !canPlaceMove || isAiThinking;

          return (
            <button
              key={color}
              type="button"
              data-testid={`piece-color-${color}`}
              data-remaining={String(remaining)}
              data-selected={isSelected ? 'true' : 'false'}
              data-already-staged={isAlreadyStaged ? 'true' : 'false'}
              aria-pressed={isSelected ? 'true' : 'false'}
              aria-label={`${color} (${t('place.remainingCount', { count: remaining })})`}
              disabled={isDisabled}
              onClick={() => handleSelectColor(color)}
              className={`relative flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border py-2 transition-all disabled:cursor-not-allowed disabled:opacity-30 ${
                isSelected
                  ? 'border-gold-300 bg-obsidian-800 ring-2 ring-gold-400/80 shadow-gold-glow'
                  : isAlreadyStaged
                    ? 'border-gold-400/55 bg-obsidian-850/90'
                    : 'border-obsidian-700/80 bg-obsidian-900/80 hover:border-gold-400/45 hover:bg-obsidian-800/90'
              }`}
            >
              <span
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/40 font-mono text-xs font-extrabold shadow-sm"
                style={{
                  backgroundColor: meta.hex,
                  color: meta.textHex,
                  boxShadow: isSelected
                    ? `0 0 16px ${meta.glowHex}dd, inset 0 1px 1px rgba(255,255,255,0.45)`
                    : `0 0 10px ${meta.glowHex}55, inset 0 1px 1px rgba(255,255,255,0.35)`,
                }}
              >
                {color}
              </span>

              {/* Remaining count pips: ●● / ●○ / ○○ */}
              <span
                aria-hidden="true"
                className="flex items-center gap-0.5 text-[8px] leading-none"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    remaining >= 1 ? 'bg-gold-300' : 'bg-obsidian-700'
                  }`}
                />
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    remaining >= 2 ? 'bg-gold-300' : 'bg-obsidian-700'
                  }`}
                />
              </span>

              {isAlreadyStaged && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-obsidian-950 bg-gold-400 text-[9px] font-bold text-obsidian-950"
                >
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Placement Validation Error Alert */}
      {placementError && (
        <div
          role="alert"
          data-testid="placement-error-alert"
          className="flex items-start gap-2 rounded-xl border border-crimson-500/60 bg-crimson-950/80 px-3 py-2 text-xs font-medium text-crimson-300"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-crimson-400" aria-hidden="true" />
          <span>{t(placementError.messageKey as TranslationKey)}</span>
        </div>
      )}

      {/* Confirm & Clear Staged Actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="confirm-placement-btn"
          disabled={!canConfirm}
          onClick={() => confirmPlacement()}
          className="dp-btn-gold inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold sm:text-sm"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          <span>{t('place.confirm')}</span>
        </button>

        <button
          type="button"
          data-testid="clear-staged-btn"
          disabled={stagedPlacements.length === 0 || isAiThinking}
          onClick={() => {
            soundEngine.playUiClick();
            clearStaged();
          }}
          className="dp-btn-ghost inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold sm:text-sm"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('place.clearStaged')}</span>
        </button>
      </div>

      {/* Declare Impossible Crimson CTA */}
      <button
        type="button"
        data-testid="declare-impossible-btn"
        disabled={!canDeclareImpossible || isAiThinking}
        onClick={() => {
          soundEngine.playUiClick();
          onRequestImpossible();
        }}
        className={`dp-btn-crimson inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm tracking-wide ${
          isForcedImpossible && canDeclareImpossible && !isAiThinking
            ? 'dp-animate-pulse-crimson'
            : ''
        }`}
      >
        <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        <span>{t('place.declareImpossible')}</span>
      </button>

      <div className="dp-gold-divider" />

      {/* Scratchpad Controls */}
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="scratchpad-toggle-btn"
            aria-pressed={scratchpadEnabled ? 'true' : 'false'}
            data-selected={scratchpadEnabled ? 'true' : 'false'}
            data-active={scratchpadEnabled ? 'true' : 'false'}
            disabled={isAiThinking}
            onClick={() => {
              soundEngine.playUiClick();
              toggleScratchpad();
            }}
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
              scratchpadEnabled
                ? 'border-neon-cyan bg-neon-cyan/15 text-neon-cyan shadow-neon-glow'
                : 'border-gold-400/20 bg-obsidian-900/75 text-ink-secondary hover:border-neon-cyan/50 hover:text-ink-primary'
            }`}
          >
            <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('place.scratchpadToggle')}</span>
          </button>

          <button
            type="button"
            data-testid="scratchpad-clear-btn"
            disabled={isAiThinking}
            onClick={() => {
              soundEngine.playUiClick();
              clearScratchpad();
            }}
            className="dp-btn-ghost inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink-secondary hover:text-ink-primary"
          >
            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('place.scratchpadClear')}</span>
          </button>
        </div>

        {scratchpadEnabled && (
          <p className="text-[11px] leading-snug text-neon-cyan/90">
            {t('place.scratchpadHint')}
          </p>
        )}
      </div>
    </section>
  );
}

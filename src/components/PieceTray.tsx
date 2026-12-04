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
    <section className="dp-paper-panel flex flex-col gap-4 rounded-2xl p-4 sm:p-5">
      {/* Header + Staged Counter */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          {t('place.pieceTrayTitle')}
        </h2>
        <span className="dp-tabular rounded-lg border border-line-subtle bg-paper-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-ink-primary">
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
            ? 'border-crimson-200 bg-crimson-50 font-semibold text-crimson-700'
            : 'border-line-subtle bg-paper-200/75 text-ink-secondary'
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
              className={`relative flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border py-2 transition-all disabled:cursor-not-allowed disabled:opacity-30 ${
                isSelected
                  ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
                  : isAlreadyStaged
                    ? 'border-ink-primary/45 bg-paper-200'
                    : 'border-line-subtle bg-paper-50/80 hover:border-line-strong hover:bg-paper-50'
              }`}
            >
              <span
                className="flex h-7 w-7 items-center justify-center rounded-full border border-black/15 font-mono text-xs font-extrabold shadow-xs"
                style={{
                  backgroundColor: meta.hex,
                  color: meta.textHex,
                  boxShadow: isSelected
                    ? `0 0 10px ${meta.glowHex}99`
                    : `0 1px 2px rgba(0,0,0,0.14)`,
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
                    remaining >= 1 ? 'bg-ink-primary' : 'bg-paper-400'
                  }`}
                />
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    remaining >= 2 ? 'bg-ink-primary' : 'bg-paper-400'
                  }`}
                />
              </span>

              {isAlreadyStaged && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-paper-50 bg-ink-primary text-[9px] font-bold text-paper-50"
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
          className="flex items-start gap-2 rounded-xl border border-crimson-200 bg-crimson-50 px-3 py-2 text-xs font-medium text-crimson-700"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-crimson-500" aria-hidden="true" />
          <span>{t(placementError.messageKey as TranslationKey)}</span>
        </div>
      )}

      {/* Confirm & Clear Staged Actions */}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          data-testid="confirm-placement-btn"
          disabled={!canConfirm}
          onClick={() => confirmPlacement()}
          className="dp-btn-primary inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs sm:text-sm"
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
          className="dp-btn-secondary inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('place.clearStaged')}</span>
        </button>
      </div>

      {/* Declare Impossible Editorial Crimson CTA */}
      <button
        type="button"
        data-testid="declare-impossible-btn"
        disabled={!canDeclareImpossible || isAiThinking}
        onClick={() => {
          soundEngine.playUiClick();
          onRequestImpossible();
        }}
        className={`dp-btn-danger-soft inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs sm:text-sm ${
          isForcedImpossible && canDeclareImpossible && !isAiThinking
            ? 'dp-animate-pulse-crimson'
            : ''
        }`}
      >
        <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        <span>{t('place.declareImpossible')}</span>
      </button>

      <div className="dp-hairline" />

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
            className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-all ${
              scratchpadEnabled
                ? 'border-cobalt-600 bg-cobalt-50 text-cobalt-700'
                : 'border-line-subtle bg-paper-50 text-ink-secondary hover:border-line-strong hover:text-ink-primary'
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
            className="dp-btn-secondary inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium text-ink-secondary hover:text-ink-primary"
          >
            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('place.scratchpadClear')}</span>
          </button>
        </div>

        {scratchpadEnabled && (
          <p className="text-[11px] leading-snug text-cobalt-700">
            {t('place.scratchpadHint')}
          </p>
        )}
      </div>
    </section>
  );
}

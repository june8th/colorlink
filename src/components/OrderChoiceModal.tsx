import { ArrowRight, Clock, Loader2, Shield } from 'lucide-react';
import { getBoardPresetById } from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';
import { formatCountdownMs, getPlayerName } from './uiHelpers';

export function OrderChoiceModal() {
  const { t } = useI18n();
  const { match, remainingMs, chooseOrder, isAiThinking, soundEngine } = useGame();

  if (match.phase !== 'order-choice' || match.orderChooser === null) {
    return null;
  }

  const chooserName = getPlayerName(match.orderChooser, match.settings.mode, t);
  const isAiChooser = match.settings.mode === 'ai' && match.orderChooser === 1;
  const nextBoardId =
    match.boardOrder[Math.max(0, match.roundNumber - 1)] ??
    match.settings.selectedBoardId;
  const nextPreset = getBoardPresetById(nextBoardId);
  const boardNameKey = (nextPreset?.nameKey ?? `board.${nextBoardId}.name`) as TranslationKey;

  const handleChoose = (choice: 'first' | 'second') => {
    if (isAiChooser || isAiThinking) {
      return;
    }
    soundEngine.playUiClick();
    chooseOrder(choice);
  };

  return (
    <div className="fixed inset-x-0 bottom-0 top-14 z-40 flex items-center justify-center bg-[#161513]/45 p-3 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-choice-title"
        data-testid="order-choice-modal"
        className="dp-paper-modal dp-animate-fade-in w-[calc(100vw-24px)] max-w-lg max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-lg border border-line-subtle bg-paper-200 px-2.5 py-1 font-mono text-xs font-semibold text-ink-primary">
            {t('hud.roundOf', {
              round: match.roundNumber,
              max: match.maxRounds,
            })}
          </span>

          {match.settings.timerPreset !== 'unlimited' && (
            <span className="dp-tabular inline-flex items-center gap-1.5 rounded-lg border border-line-subtle bg-paper-50 px-2.5 py-1 font-mono text-xs font-semibold text-ink-primary">
              <Clock className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              <span>{formatCountdownMs(remainingMs)}</span>
            </span>
          )}
        </div>

        <h2
          id="order-choice-title"
          className="mt-4 text-2xl font-bold tracking-tight text-ink-primary"
        >
          {t('order.choiceTitle')}
        </h2>

        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          {t('order.choiceDesc', { player: chooserName })}
        </p>

        {nextPreset && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-line-subtle bg-paper-50 px-3 py-1.5 font-mono text-xs text-ink-primary">
            <span className="font-semibold">{t(boardNameKey)}</span>
            <span className="text-ink-muted">
              ({nextPreset.width}×{nextPreset.height})
            </span>
          </div>
        )}

        <div className="dp-hairline my-5" />

        {isAiChooser ? (
          <div className="flex items-center justify-center gap-3 rounded-xl border border-cobalt-200 bg-cobalt-50 px-4 py-5 text-sm font-semibold text-cobalt-700">
            <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" />
            <span>{t('hud.aiThinking')}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              data-testid="choose-first-btn"
              onClick={() => handleChoose('first')}
              className="group flex cursor-pointer flex-col gap-2 rounded-xl border border-ink-primary bg-ink-primary p-4 text-left text-paper-50 transition-colors hover:bg-[#2d2b27]"
            >
              <span className="flex items-center justify-between text-base font-bold">
                <span>{t('order.chooseFirst')}</span>
                <ArrowRight
                  className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
              <span className="text-xs leading-relaxed text-paper-300">
                {t('order.chooseFirstDesc')}
              </span>
            </button>

            <button
              type="button"
              data-testid="choose-second-btn"
              onClick={() => handleChoose('second')}
              className="group flex cursor-pointer flex-col gap-2 rounded-xl border border-line-strong bg-paper-50 p-4 text-left text-ink-primary transition-colors hover:border-ink-primary hover:bg-paper-200/70"
            >
              <span className="flex items-center justify-between text-base font-bold">
                <span>{t('order.chooseSecond')}</span>
                <Shield
                  className="h-4 w-4 text-ink-secondary transition-transform group-hover:scale-105"
                  aria-hidden="true"
                />
              </span>
              <span className="text-xs leading-relaxed text-ink-secondary">
                {t('order.chooseSecondDesc')}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

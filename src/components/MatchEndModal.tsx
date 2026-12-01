import { Crown, Home, RotateCcw, Trophy } from 'lucide-react';
import { getBoardPresetById } from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';
import { ROUND_END_REASON_KEYS, getPlayerName } from './uiHelpers';

export function MatchEndModal() {
  const { t } = useI18n();
  const { match, rematch, returnToLobby, soundEngine } = useGame();

  if (match.phase !== 'match-end') {
    return null;
  }

  const winnerId = match.matchWinner ?? (match.scores[0] >= match.scores[1] ? 0 : 1);
  const winnerName = getPlayerName(winnerId, match.settings.mode, t);
  const p1Name = getPlayerName(0, match.settings.mode, t);
  const p2Name = getPlayerName(1, match.settings.mode, t);

  return (
    <div className="fixed inset-x-0 bottom-0 top-14 z-40 flex items-center justify-center bg-obsidian-950/85 p-3 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="match-end-title"
        data-testid="match-end-modal"
        data-winner={String(winnerId)}
        className="dp-glass-panel-elevated dp-animate-fade-in dp-scroll relative w-[calc(100vw-24px)] max-w-lg max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl p-6 text-center"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-gold-500 via-gold-200 to-gold-500"
        />

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-300/60 bg-gold-400/20 text-gold-200 shadow-gold-glow">
          <Crown className="h-8 w-8" aria-hidden="true" />
        </div>

        <p className="mt-3 font-mono text-xs tracking-[0.22em] text-gold-400 uppercase">
          {t('matchEnd.title')}
        </p>

        <h2
          id="match-end-title"
          className="mt-1 font-display text-2xl font-bold text-gold-100 sm:text-3xl"
        >
          {t('matchEnd.winnerBanner', { player: winnerName })}
        </h2>

        {/* Final Score */}
        <div className="mt-5 rounded-xl border border-gold-400/30 bg-obsidian-900/85 px-5 py-4">
          <p className="font-mono text-[11px] tracking-wider text-ink-muted uppercase">
            {t('matchEnd.finalScore')}
          </p>
          <div className="mt-2 flex items-center justify-center gap-6">
            <div className="flex flex-col items-center">
              <span className="text-xs font-semibold text-gold-200">{p1Name}</span>
              <span className="dp-tabular font-display text-3xl font-bold text-gold-300">
                {match.scores[0]}
              </span>
            </div>
            <span className="font-mono text-lg font-bold text-ink-muted">:</span>
            <div className="flex flex-col items-center">
              <span className="text-xs font-semibold text-neon-cyan">{p2Name}</span>
              <span className="dp-tabular font-display text-3xl font-bold text-neon-cyan">
                {match.scores[1]}
              </span>
            </div>
          </div>
        </div>

        {/* Round Breakdown */}
        {match.completedRounds.length > 0 && (
          <div className="mt-5 text-left">
            <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
              <Trophy className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
              <span>{t('matchEnd.roundHistory')}</span>
            </h3>
            <ul className="mt-2 space-y-1.5">
              {match.completedRounds.map((summary) => {
                const preset = getBoardPresetById(summary.presetId);
                const boardKey = (preset?.nameKey ??
                  `board.${summary.presetId}.name`) as TranslationKey;
                const roundWinnerName = getPlayerName(
                  summary.winner,
                  match.settings.mode,
                  t,
                );
                return (
                  <li
                    key={summary.roundNumber}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-obsidian-700/75 bg-obsidian-900/75 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-gold-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold-300">
                        R{summary.roundNumber}
                      </span>
                      <span className="font-semibold text-ink-primary">
                        {t(boardKey)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="font-bold text-gold-200">
                        {roundWinnerName}
                      </span>
                      <span className="text-ink-muted">
                        ({t(ROUND_END_REASON_KEYS[summary.endReason]).split('—')[0].trim()})
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            data-testid="rematch-btn"
            onClick={() => {
              soundEngine.playUiClick();
              rematch({ skipCoinTossPhase: true });
            }}
            className="dp-btn-gold inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{t('matchEnd.rematch')}</span>
          </button>

          <button
            type="button"
            data-testid="back-to-lobby-btn"
            onClick={() => {
              soundEngine.playUiClick();
              returnToLobby();
            }}
            className="dp-btn-ghost inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold"
          >
            <Home className="h-4 w-4 text-gold-300" aria-hidden="true" />
            <span>{t('matchEnd.backToLobby')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

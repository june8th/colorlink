import { History } from 'lucide-react';
import { useI18n } from '../i18n';
import { useGame } from '../state';
import { formatPlacementMoves, getPlayerName } from './uiHelpers';

export function MoveLogPanel() {
  const { t } = useI18n();
  const { match, currentRound } = useGame();

  const history = currentRound?.history ?? [];

  return (
    <section className="dp-glass-panel flex flex-col gap-2.5 rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
          <History className="h-4 w-4 text-gold-400" aria-hidden="true" />
          <span>{t('log.title')}</span>
        </h2>
        <span className="dp-tabular rounded bg-obsidian-900/80 px-2 py-0.5 font-mono text-[11px] text-ink-secondary">
          {history.length}
        </span>
      </div>

      {/* Empty state strictly OUTSIDE <ol> so move-log-list has 0 <li> items before Turn 1 */}
      {history.length === 0 && (
        <p className="rounded-lg border border-obsidian-700/60 bg-obsidian-950/60 px-3 py-2.5 text-xs text-ink-muted">
          {t('log.empty')}
        </p>
      )}

      <ol
        data-testid="move-log-list"
        data-empty={history.length === 0 ? 'true' : 'false'}
        className="dp-scroll flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-1"
      >
        {history.map((entry) => {
          const playerName = getPlayerName(entry.player, match.settings.mode, t);
          let text: string;
          if (entry.action === 'place' && entry.placements) {
            text = t('log.turnPlaced', {
              player: playerName,
              moves: formatPlacementMoves(entry.placements),
            });
          } else if (entry.action === 'impossible') {
            text = t('log.turnImpossible', { player: playerName });
          } else {
            text = t('log.turnTimeout', { player: playerName });
          }

          return (
            <li
              key={`${entry.turnNumber}-${entry.action}`}
              className={`flex items-baseline gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                entry.action === 'impossible'
                  ? 'border-crimson-500/40 bg-crimson-950/60 text-crimson-300'
                  : entry.action === 'timeout'
                    ? 'border-amber-400/35 bg-obsidian-900/80 text-amber-400'
                    : 'border-obsidian-700/60 bg-obsidian-900/70 text-ink-primary'
              }`}
            >
              <span className="dp-tabular shrink-0 font-mono text-[10px] text-gold-400/85">
                #{entry.turnNumber}
              </span>
              <span className="min-w-0 break-words leading-snug">{text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

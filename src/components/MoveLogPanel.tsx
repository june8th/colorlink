import { useI18n } from '../i18n';
import { useGame } from '../state';
import { formatPlacementMoves, getPlayerName } from './uiHelpers';

export function MoveLogPanel() {
  const { t } = useI18n();
  const { match, currentRound } = useGame();

  const history = currentRound?.history ?? [];

  return (
    <section className="dp-paper-panel flex flex-col gap-3 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          {t('log.title')}
        </h2>
        <span className="dp-tabular font-mono text-xs text-ink-muted">
          {history.length}
        </span>
      </div>

      {/* Empty state strictly OUTSIDE <ol> so move-log-list has 0 <li> items before Turn 1 */}
      {history.length === 0 && (
        <p className="rounded-xl border border-line-subtle bg-paper-200/70 px-3 py-2.5 text-xs text-ink-muted">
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
              className={`flex items-baseline gap-2.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                entry.action === 'impossible'
                  ? 'border-crimson-200 bg-crimson-50 text-crimson-700'
                  : entry.action === 'timeout'
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-line-subtle bg-paper-50 text-ink-primary'
              }`}
            >
              <span className="dp-tabular shrink-0 font-mono text-[10px] text-ink-muted">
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

import { Clock, Infinity as InfinityIcon, ShieldAlert, Trophy } from 'lucide-react';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';
import {
  PHASE_LABEL_KEYS,
  formatCountdownMs,
  getActivePlayerId,
  getPlayerName,
} from './uiHelpers';

export function TopHud() {
  const { t } = useI18n();
  const { match, currentRound, remainingMs } = useGame();

  const activePlayer = getActivePlayerId(match);
  const p1Name = getPlayerName(0, match.settings.mode, t);
  const p2Name = getPlayerName(1, match.settings.mode, t);
  const activeName = getPlayerName(activePlayer, match.settings.mode, t);
  const timerMode =
    match.settings.timerPreset === 'unlimited' ? 'unlimited' : 'countdown';
  const isLowTimer =
    timerMode === 'countdown' &&
    remainingMs !== null &&
    remainingMs > 0 &&
    remainingMs <= 15_000;

  const phaseLabel = t(PHASE_LABEL_KEYS[match.phase]);
  const difficultyKey = `difficulty.${match.settings.difficulty}` as TranslationKey;

  const roundLabel =
    match.maxRounds > 1
      ? t('hud.roundOf', {
          round: Math.max(1, match.roundNumber),
          max: match.maxRounds,
        })
      : t('hud.round', { round: Math.max(1, match.roundNumber) });

  const phaseBadgeClass =
    match.phase === 'prove'
      ? 'border-crimson-500/60 bg-crimson-950/80 text-crimson-300'
      : match.phase === 'place'
        ? 'border-gold-400/50 bg-gold-400/15 text-gold-200'
        : 'border-neon-cyan/45 bg-obsidian-800/80 text-neon-cyan';

  return (
    <section
      aria-label={t('hud.score')}
      className="dp-glass-panel rounded-2xl px-3 py-3 sm:px-5"
    >
      <div className="grid grid-cols-2 items-center gap-2.5 lg:grid-cols-[1fr_auto_1fr]">
        {/* Scoreboard P1 vs P2 */}
        <div className="col-span-2 flex items-center justify-between gap-2 lg:col-span-1 lg:justify-start">
          <div
            data-testid="scoreboard-p1"
            data-score={String(match.scores[0])}
            className={`flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 lg:flex-initial lg:min-w-[132px] ${
              activePlayer === 0 && (match.phase === 'place' || match.phase === 'prove')
                ? 'border-gold-400 bg-gold-400/15 shadow-gold-glow'
                : 'border-obsidian-700/80 bg-obsidian-900/75'
            }`}
          >
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-xs font-bold text-gold-100">
                {p1Name}
              </span>
              <span className="font-mono text-[10px] text-ink-muted">P1</span>
            </div>
            <span className="dp-tabular font-display text-xl font-bold text-gold-300">
              {match.scores[0]}
            </span>
          </div>

          <span className="font-mono text-xs font-bold text-ink-muted">VS</span>

          <div
            data-testid="scoreboard-p2"
            data-score={String(match.scores[1])}
            className={`flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 lg:flex-initial lg:min-w-[132px] ${
              activePlayer === 1 && (match.phase === 'place' || match.phase === 'prove')
                ? 'border-neon-cyan bg-neon-cyan/10 shadow-neon-glow'
                : 'border-obsidian-700/80 bg-obsidian-900/75'
            }`}
          >
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-xs font-bold text-ink-primary">
                {p2Name}
                {match.settings.mode === 'ai' ? ` · ${t(difficultyKey)}` : ''}
              </span>
              <span className="font-mono text-[10px] text-ink-muted">
                {match.settings.mode === 'ai' ? 'AI' : 'P2'}
              </span>
            </div>
            <span className="dp-tabular font-display text-xl font-bold text-neon-cyan">
              {match.scores[1]}
            </span>
          </div>
        </div>

        {/* Center: Round + Phase + Active Player */}
        <div className="col-span-2 flex flex-wrap items-center justify-center gap-2 lg:col-span-1">
          <div
            data-testid="round-indicator"
            data-round={String(match.roundNumber)}
            data-max-rounds={String(match.maxRounds)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gold-400/25 bg-obsidian-900/80 px-2.5 py-1 font-mono text-xs font-semibold text-gold-200"
          >
            <Trophy className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
            <span>{roundLabel}</span>
            {match.maxRounds > 1 && (
              <span className="hidden text-ink-muted sm:inline">
                · {t('hud.firstTo', { target: match.targetScore })}
              </span>
            )}
          </div>

          <div
            data-testid="phase-indicator"
            data-phase={match.phase}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold ${phaseBadgeClass}`}
          >
            {match.phase === 'prove' && (
              <ShieldAlert className="h-3.5 w-3.5 text-crimson-400" aria-hidden="true" />
            )}
            <span>{phaseLabel}</span>
            {currentRound && (match.phase === 'place' || match.phase === 'prove') && (
              <span className="dp-tabular opacity-80">
                · {t('hud.turn', { turn: currentRound.turnNumber })}
              </span>
            )}
          </div>

          <div
            data-testid="active-player-indicator"
            data-player={String(activePlayer)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${
              activePlayer === 0
                ? 'border-gold-400/45 bg-gold-400/10 text-gold-100'
                : 'border-neon-cyan/45 bg-neon-cyan/10 text-neon-cyan'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                activePlayer === 0 ? 'bg-gold-400' : 'bg-neon-cyan'
              }`}
            />
            <span>{t('player.turnOf', { player: activeName })}</span>
          </div>
        </div>

        {/* Right: Timer Display */}
        <div className="col-span-2 flex items-center justify-center lg:col-span-1 lg:justify-end">
          <div
            data-testid="timer-display"
            data-mode={timerMode}
            data-remaining-ms={
              remainingMs !== null ? String(remainingMs) : undefined
            }
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 font-mono text-sm font-bold ${
              isLowTimer
                ? 'dp-animate-pulse-crimson border-crimson-500 bg-crimson-950/90 text-crimson-300'
                : timerMode === 'unlimited'
                  ? 'border-gold-400/30 bg-obsidian-900/80 text-gold-200'
                  : 'border-neon-cyan/35 bg-obsidian-900/85 text-ink-primary'
            }`}
          >
            {timerMode === 'unlimited' ? (
              <>
                <InfinityIcon className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>{t('hud.timerUnlimited')}</span>
              </>
            ) : (
              <>
                <Clock
                  className={`h-4 w-4 ${isLowTimer ? 'text-crimson-400' : 'text-neon-cyan'}`}
                  aria-hidden="true"
                />
                <span className="dp-tabular">{formatCountdownMs(remainingMs)}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

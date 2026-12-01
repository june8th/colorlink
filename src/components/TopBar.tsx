import { BookOpen, Globe, Home, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../i18n';
import { useGame } from '../state';
import { isActiveMatchPhase } from './uiHelpers';

export interface TopBarProps {
  rulesOpen: boolean;
  onOpenRules: () => void;
  onRequestLeaveGame: () => void;
}

export function TopBar({
  rulesOpen,
  onOpenRules,
  onRequestLeaveGame,
}: TopBarProps) {
  const { locale, toggleLocale, t } = useI18n();
  const { match, isMuted, toggleMuted, returnToLobby, soundEngine } = useGame();

  const handleLocaleToggle = () => {
    soundEngine.playUiClick();
    toggleLocale();
  };

  const handleMuteToggle = () => {
    toggleMuted();
  };

  const handleRulesClick = () => {
    soundEngine.playUiClick();
    onOpenRules();
  };

  const handleHomeClick = () => {
    if (match.phase === 'lobby') {
      return;
    }
    soundEngine.playUiClick();
    if (isActiveMatchPhase(match.phase)) {
      onRequestLeaveGame();
      return;
    }
    returnToLobby();
  };

  return (
    <header className="sticky top-0 z-[45] w-full border-b border-gold-400/20 bg-obsidian-900/88 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-5">
        {/* Brand Identity (strictly <span>, never <h1>) */}
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/favicon.svg"
            alt=""
            aria-hidden="true"
            className="h-8 w-8 shrink-0 rounded-lg border border-gold-400/40 shadow-gold-glow"
          />
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate font-display text-sm font-bold tracking-wide text-gold-100 sm:text-base">
              {t('app.title')}
            </span>
            <span className="hidden truncate font-mono text-[10px] tracking-[0.2em] text-gold-400/85 uppercase sm:block">
              {t('app.subtitle')}
            </span>
          </div>
        </div>

        {/* Global Controls */}
        <nav
          aria-label="Global controls"
          className="flex shrink-0 items-center gap-1.5 sm:gap-2"
        >
          <button
            type="button"
            data-testid="home-btn"
            aria-label={t('nav.home')}
            onClick={handleHomeClick}
            className={`dp-btn-ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
              match.phase === 'lobby' ? 'opacity-55' : 'text-ink-primary'
            }`}
          >
            <Home className="h-4 w-4 text-gold-300" aria-hidden="true" />
            <span className="hidden sm:inline">{t('nav.home')}</span>
          </button>

          <button
            type="button"
            data-testid="rules-btn"
            aria-haspopup="dialog"
            aria-expanded={rulesOpen ? 'true' : 'false'}
            aria-label={t('nav.rules')}
            onClick={handleRulesClick}
            className="dp-btn-ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-gold-100"
          >
            <BookOpen className="h-4 w-4 text-gold-300" aria-hidden="true" />
            <span className="hidden sm:inline">{t('nav.rules')}</span>
          </button>

          <button
            type="button"
            data-testid="mute-toggle"
            aria-pressed={isMuted ? 'true' : 'false'}
            data-muted={isMuted ? 'true' : 'false'}
            aria-label={isMuted ? t('nav.unmute') : t('nav.mute')}
            onClick={handleMuteToggle}
            className={`dp-btn-ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
              isMuted ? 'border-crimson-500/45 text-crimson-300' : 'text-ink-primary'
            }`}
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-crimson-400" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4 text-gold-300" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              {isMuted ? t('nav.unmute') : t('nav.mute')}
            </span>
          </button>

          <button
            type="button"
            data-testid="lang-toggle"
            data-locale={locale}
            aria-label={t('nav.langToggle')}
            onClick={handleLocaleToggle}
            className="dp-btn-ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-mono text-xs font-semibold tracking-wide text-gold-200"
          >
            <Globe className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
            <span className="sm:hidden">{locale === 'ko' ? 'KO' : 'EN'}</span>
            <span className="hidden sm:inline">{t('nav.langToggle')}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}

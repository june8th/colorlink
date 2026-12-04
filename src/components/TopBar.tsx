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
    <header className="sticky top-0 z-[45] w-full border-b border-line-subtle bg-paper-100/95">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
        {/* Minimalist Gallery Brand Mark (strictly <span>, never <h1>) */}
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 items-center gap-1"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#FF2442]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#00C8E6]" />
          </span>
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-sm font-bold tracking-tight text-ink-primary sm:text-base">
              {t('app.title')}
            </span>
            <span className="hidden truncate font-mono text-[11px] tracking-wider text-ink-muted uppercase sm:inline">
              {t('app.subtitle')}
            </span>
          </div>
        </div>

        {/* Quiet Editorial Navigation Controls */}
        <nav
          aria-label="Global controls"
          className="flex shrink-0 items-center gap-1 sm:gap-1.5"
        >
          <button
            type="button"
            data-testid="home-btn"
            aria-label={t('nav.home')}
            onClick={handleHomeClick}
            className={`dp-btn-quiet inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
              match.phase === 'lobby'
                ? 'opacity-40'
                : 'text-ink-primary'
            }`}
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('nav.home')}</span>
          </button>

          <button
            type="button"
            data-testid="rules-btn"
            aria-haspopup="dialog"
            aria-expanded={rulesOpen ? 'true' : 'false'}
            aria-label={t('nav.rules')}
            onClick={handleRulesClick}
            className="dp-btn-quiet inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-ink-secondary hover:text-ink-primary"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('nav.rules')}</span>
          </button>

          <button
            type="button"
            data-testid="mute-toggle"
            data-muted={isMuted ? 'true' : 'false'}
            aria-pressed={isMuted ? 'true' : 'false'}
            aria-label={isMuted ? t('nav.unmute') : t('nav.mute')}
            onClick={handleMuteToggle}
            className={`dp-btn-quiet inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
              isMuted
                ? 'text-crimson-600'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            {isMuted ? (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              {isMuted ? t('nav.unmute') : t('nav.mute')}
            </span>
          </button>

          <span aria-hidden="true" className="mx-1 hidden h-4 w-px bg-line-subtle sm:block" />

          <button
            type="button"
            data-testid="lang-toggle"
            data-locale={locale}
            aria-label={t('nav.language')}
            onClick={handleLocaleToggle}
            className="dp-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-mono text-[11px] font-semibold text-ink-primary"
          >
            <Globe className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
            <span>{locale === 'ko' ? '한국어 / EN' : 'EN / 한국어'}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}

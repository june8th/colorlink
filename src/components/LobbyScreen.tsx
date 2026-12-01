import {
  BookOpen,
  Bot,
  Clock,
  Crown,
  Infinity as InfinityIcon,
  Play,
  Sparkles,
  Swords,
  Timer,
  Users,
} from 'lucide-react';
import {
  CAMPAIGN_BOARDS,
  TACTICAL_BOARDS,
  getBoardStats,
  type AiDifficulty,
  type BoardPreset,
  type GameMode,
  type MatchFormat,
  type TimerPreset,
} from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';
import { BoardMiniPreview } from './BoardMiniPreview';

export interface LobbyScreenProps {
  onOpenRules: () => void;
}

const DIFFICULTY_BADGE_STYLES: Record<BoardPreset['difficulty'], string> = {
  easy: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
  medium: 'border-amber-400/40 bg-amber-400/15 text-amber-400',
  hard: 'border-crimson-500/45 bg-crimson-500/15 text-crimson-300',
};

interface BoardCardProps {
  preset: BoardPreset;
  selected: boolean;
  onSelect: (id: string) => void;
}

function BoardCard({ preset, selected, onSelect }: BoardCardProps) {
  const { t } = useI18n();
  const stats = getBoardStats(preset);
  const nameKey = (preset.nameKey ?? `board.${preset.id}.name`) as TranslationKey;
  const descKey = (preset.descriptionKey ?? `board.${preset.id}.desc`) as TranslationKey;
  const diffKey = `difficulty.${preset.difficulty}` as TranslationKey;

  return (
    <button
      type="button"
      data-testid={`board-select-${preset.id}`}
      data-selected={selected ? 'true' : 'false'}
      data-category={preset.category}
      aria-pressed={selected ? 'true' : 'false'}
      onClick={() => onSelect(preset.id)}
      className={`group flex cursor-pointer flex-col gap-2.5 rounded-xl border p-3 text-left transition-all ${
        selected
          ? 'border-gold-400 bg-obsidian-800/95 shadow-gold-glow ring-1 ring-gold-300/60'
          : 'border-gold-400/15 bg-obsidian-900/75 hover:border-gold-400/45 hover:bg-obsidian-850/90'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="w-16 shrink-0">
          <BoardMiniPreview
            cells={preset.layout}
            width={preset.width}
            height={preset.height}
            variant="thumbnail"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {preset.campaignRound !== undefined && (
              <span className="rounded bg-gold-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold-300">
                R{preset.campaignRound}
              </span>
            )}
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${DIFFICULTY_BADGE_STYLES[preset.difficulty]}`}
            >
              {t(diffKey)}
            </span>
          </div>
          <p className="mt-1 truncate text-sm font-bold text-ink-primary group-hover:text-gold-100">
            {t(nameKey)}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-ink-secondary">
            {t(descKey)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-obsidian-700/70 pt-2 font-mono text-[10px] text-ink-secondary">
        <span className="text-gold-200">
          {preset.width}×{preset.height}
        </span>
        <span>{t('lobby.boardCellsCount', { count: stats.playableCellCount })}</span>
        <span>{t('lobby.boardMaxColors', { max: stats.maxTotalColors })}</span>
        {stats.fixedColors.length > 0 && (
          <span className="text-neon-cyan">
            {t('lobby.boardFixedPieces', { pieces: stats.fixedColors.join('/') })}
          </span>
        )}
      </div>
    </button>
  );
}

export function LobbyScreen({ onOpenRules }: LobbyScreenProps) {
  const { locale, t } = useI18n();
  const { settings, updateSettings, startMatch, soundEngine } = useGame();

  const handleModeChange = (mode: GameMode) => {
    soundEngine.playUiClick();
    updateSettings({ mode });
  };

  const handleDifficultyChange = (difficulty: AiDifficulty) => {
    soundEngine.playUiClick();
    updateSettings({ difficulty });
  };

  const handleFormatChange = (format: MatchFormat) => {
    soundEngine.playUiClick();
    updateSettings({ format });
  };

  const handleTimerChange = (timerPreset: TimerPreset) => {
    soundEngine.playUiClick();
    updateSettings({ timerPreset });
  };

  const handleBoardSelect = (boardId: string) => {
    soundEngine.playUiClick();
    updateSettings({ selectedBoardId: boardId });
  };

  const handleStart = () => {
    soundEngine.playUiClick();
    startMatch(undefined, { skipCoinTossPhase: true });
  };

  const isLocalMode = settings.mode === 'local';

  return (
    <main
      data-testid="lobby-screen"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-3 py-6 sm:px-6 sm:py-8"
    >
      {/* Hero Banner */}
      <section className="dp-glass-panel-elevated relative overflow-hidden rounded-2xl px-5 py-7 text-center sm:px-10 sm:py-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-neon-cyan via-gold-400 to-crimson-500"
        />
        <p className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.26em] text-gold-400 uppercase">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('app.subtitle')}</span>
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-gold-100 sm:text-5xl">
          {t('app.title')}
        </h1>
        <div className="dp-gold-divider mx-auto my-4 max-w-xs" />
        <p className="mx-auto max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
          {t('app.tagline')}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            data-testid="start-game-btn"
            onClick={handleStart}
            className="dp-btn-gold inline-flex cursor-pointer items-center gap-2.5 rounded-xl px-7 py-3.5 text-base tracking-wide"
          >
            <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            <span>{t('lobby.startGame')}</span>
          </button>

          <button
            type="button"
            data-testid="lobby-rules-btn"
            onClick={() => {
              soundEngine.playUiClick();
              onOpenRules();
            }}
            className="dp-btn-ghost inline-flex cursor-pointer items-center gap-2 rounded-xl px-5 py-3.5 text-sm font-semibold text-gold-200"
          >
            <BookOpen className="h-4 w-4 text-gold-400" aria-hidden="true" />
            <span>{t('lobby.openRules')}</span>
          </button>
        </div>
      </section>

      {/* Match Configuration Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Play Mode + AI Difficulty */}
        <div className="dp-glass-panel flex flex-col gap-4 rounded-2xl p-4 sm:p-5">
          <div>
            <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
              <Swords className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{t('lobby.modeLabel')}</span>
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="mode-ai"
                aria-pressed={settings.mode === 'ai' ? 'true' : 'false'}
                data-selected={settings.mode === 'ai' ? 'true' : 'false'}
                onClick={() => handleModeChange('ai')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-all ${
                  settings.mode === 'ai'
                    ? 'border-gold-400 bg-obsidian-800/95 shadow-gold-glow'
                    : 'border-gold-400/15 bg-obsidian-900/70 hover:border-gold-400/40'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-bold text-gold-100">
                  <Bot className="h-4 w-4 text-neon-cyan" aria-hidden="true" />
                  <span>{t('lobby.modeAi')}</span>
                </span>
                <span className="text-xs leading-snug text-ink-secondary">
                  {t('lobby.modeAiDesc')}
                </span>
              </button>

              <button
                type="button"
                data-testid="mode-local"
                aria-pressed={settings.mode === 'local' ? 'true' : 'false'}
                data-selected={settings.mode === 'local' ? 'true' : 'false'}
                onClick={() => handleModeChange('local')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-all ${
                  settings.mode === 'local'
                    ? 'border-gold-400 bg-obsidian-800/95 shadow-gold-glow'
                    : 'border-gold-400/15 bg-obsidian-900/70 hover:border-gold-400/40'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-bold text-gold-100">
                  <Users className="h-4 w-4 text-gold-300" aria-hidden="true" />
                  <span>{t('lobby.modeLocal')}</span>
                </span>
                <span className="text-xs leading-snug text-ink-secondary">
                  {t('lobby.modeLocalDesc')}
                </span>
              </button>
            </div>
          </div>

          {/* AI Difficulty */}
          <div className={isLocalMode ? 'opacity-45' : ''}>
            <h3 className="font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
              {t('lobby.difficultyLabel')}
            </h3>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'easy', key: 'lobby.difficultyEasy' },
                  { id: 'normal', key: 'lobby.difficultyNormal' },
                  { id: 'hard', key: 'lobby.difficultyHard' },
                ] as const
              ).map(({ id, key }) => {
                const selected = settings.difficulty === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`difficulty-${id}`}
                    aria-pressed={selected ? 'true' : 'false'}
                    data-selected={selected ? 'true' : 'false'}
                    disabled={isLocalMode}
                    onClick={() => handleDifficultyChange(id)}
                    className={`cursor-pointer rounded-xl border px-3 py-2.5 text-center text-xs font-bold transition-all disabled:cursor-not-allowed sm:text-sm ${
                      selected
                        ? 'border-gold-400 bg-gold-400/15 text-gold-100 shadow-gold-glow'
                        : 'border-gold-400/15 bg-obsidian-900/70 text-ink-secondary hover:border-gold-400/40 hover:text-ink-primary'
                    }`}
                  >
                    {t(key)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Match Format + Timer Preset */}
        <div className="dp-glass-panel flex flex-col gap-4 rounded-2xl p-4 sm:p-5">
          <div>
            <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
              <Crown className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{t('lobby.formatLabel')}</span>
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="format-bo5"
                aria-pressed={settings.format === 'bo5' ? 'true' : 'false'}
                data-selected={settings.format === 'bo5' ? 'true' : 'false'}
                onClick={() => handleFormatChange('bo5')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-all ${
                  settings.format === 'bo5'
                    ? 'border-gold-400 bg-obsidian-800/95 shadow-gold-glow'
                    : 'border-gold-400/15 bg-obsidian-900/70 hover:border-gold-400/40'
                }`}
              >
                <span className="text-sm font-bold text-gold-100">
                  {t('lobby.formatBo5')}
                </span>
                <span className="text-xs leading-snug text-ink-secondary">
                  {t('lobby.formatBo5Desc')}
                </span>
              </button>

              <button
                type="button"
                data-testid="format-single"
                aria-pressed={settings.format === 'single' ? 'true' : 'false'}
                data-selected={settings.format === 'single' ? 'true' : 'false'}
                onClick={() => handleFormatChange('single')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-all ${
                  settings.format === 'single'
                    ? 'border-gold-400 bg-obsidian-800/95 shadow-gold-glow'
                    : 'border-gold-400/15 bg-obsidian-900/70 hover:border-gold-400/40'
                }`}
              >
                <span className="text-sm font-bold text-gold-100">
                  {t('lobby.formatSingle')}
                </span>
                <span className="text-xs leading-snug text-ink-secondary">
                  {t('lobby.formatSingleDesc')}
                </span>
              </button>
            </div>
          </div>

          {/* Timer Preset */}
          <div>
            <h3 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
              <Clock className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{t('lobby.timerLabel')}</span>
            </h3>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: 'unlimited',
                    titleKey: 'lobby.timerUnlimited',
                    descKey: 'lobby.timerUnlimitedDesc',
                    Icon: InfinityIcon,
                  },
                  {
                    id: 'fast',
                    titleKey: 'lobby.timerFast',
                    descKey: 'lobby.timerFastDesc',
                    Icon: Timer,
                  },
                  {
                    id: 'official',
                    titleKey: 'lobby.timerOfficial',
                    descKey: 'lobby.timerOfficialDesc',
                    Icon: Clock,
                  },
                ] as const
              ).map(({ id, titleKey, descKey, Icon }) => {
                const selected = settings.timerPreset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`timer-${id}`}
                    aria-pressed={selected ? 'true' : 'false'}
                    data-selected={selected ? 'true' : 'false'}
                    onClick={() => handleTimerChange(id)}
                    className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 text-left transition-all ${
                      selected
                        ? 'border-gold-400 bg-gold-400/15 shadow-gold-glow'
                        : 'border-gold-400/15 bg-obsidian-900/70 hover:border-gold-400/40'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-bold text-gold-100 sm:text-sm">
                      <Icon className="h-3.5 w-3.5 text-gold-300" aria-hidden="true" />
                      <span>{t(titleKey)}</span>
                    </span>
                    <span className="text-[11px] leading-snug text-ink-secondary">
                      {t(descKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* All 15 Boards Rendered Simultaneously (Campaign 5 + Tactical 10) */}
      <section className="dp-glass-panel flex flex-col gap-5 rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-semibold tracking-wider text-gold-300 uppercase">
            {t('lobby.boardLabel')}
          </h2>
          <span className="font-mono text-xs text-ink-secondary">
            {locale === 'ko'
              ? `총 ${CAMPAIGN_BOARDS.length + TACTICAL_BOARDS.length}종`
              : `${CAMPAIGN_BOARDS.length + TACTICAL_BOARDS.length} Boards`}
          </span>
        </div>

        {/* Campaign Boards (5) */}
        <div className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-gold-200">
            <Crown className="h-4 w-4 text-gold-400" aria-hidden="true" />
            <span>{t('lobby.boardCampaignTab')}</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CAMPAIGN_BOARDS.map((preset) => (
              <BoardCard
                key={preset.id}
                preset={preset}
                selected={settings.selectedBoardId === preset.id}
                onSelect={handleBoardSelect}
              />
            ))}
          </div>
        </div>

        <div className="dp-gold-divider" />

        {/* Tactical Boards (10) */}
        <div className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-neon-cyan">
            <Sparkles className="h-4 w-4 text-neon-cyan" aria-hidden="true" />
            <span>{t('lobby.boardTacticalTab')}</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TACTICAL_BOARDS.map((preset) => (
              <BoardCard
                key={preset.id}
                preset={preset}
                selected={settings.selectedBoardId === preset.id}
                onSelect={handleBoardSelect}
              />
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

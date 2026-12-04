import { BookOpen, Play } from 'lucide-react';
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
  easy: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-700',
  hard: 'border-crimson-200 bg-crimson-50 text-crimson-700',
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
      className={`group flex cursor-pointer flex-col gap-3 rounded-xl border p-3.5 text-left transition-all ${
        selected
          ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
          : 'border-line-subtle bg-paper-100/90 hover:border-line-strong hover:bg-paper-50'
      }`}
    >
      <div className="flex items-start gap-3.5">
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
              <span className="rounded bg-ink-primary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-paper-50">
                R{preset.campaignRound}
              </span>
            )}
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${DIFFICULTY_BADGE_STYLES[preset.difficulty]}`}
            >
              {t(diffKey)}
            </span>
          </div>
          <p className="mt-1.5 truncate text-sm font-semibold text-ink-primary">
            {t(nameKey)}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-ink-secondary">
            {t(descKey)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-line-subtle pt-2 font-mono text-[10px] text-ink-muted">
        <span className="font-semibold text-ink-primary">
          {preset.width}×{preset.height}
        </span>
        <span>{t('lobby.boardCellsCount', { count: stats.playableCellCount })}</span>
        <span>{t('lobby.boardMaxColors', { max: stats.maxTotalColors })}</span>
        {stats.fixedColors.length > 0 && (
          <span className="font-semibold text-cobalt-600">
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
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-9 px-4 py-8 sm:px-6 sm:py-11"
    >
      {/* Editorial Open Hero — zero card box, zero rainbow stripe, zero decorative fluff */}
      <section className="flex flex-col gap-6 border-b border-line-subtle pb-8 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2.5">
          <p className="font-mono text-xs font-medium tracking-[0.18em] text-ink-muted uppercase">
            {t('app.subtitle')}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink-primary sm:text-5xl">
            {t('app.title')}
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-ink-secondary sm:text-base">
            {t('app.tagline')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="start-game-btn"
            onClick={handleStart}
            className="dp-btn-primary inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl px-7 text-sm tracking-wide sm:text-base"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            <span>{t('lobby.startGame')}</span>
          </button>

          <button
            type="button"
            data-testid="lobby-rules-btn"
            onClick={() => {
              soundEngine.playUiClick();
              onOpenRules();
            }}
            className="dp-btn-secondary inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl px-5 text-sm font-medium"
          >
            <BookOpen className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
            <span>{t('lobby.openRules')}</span>
          </button>
        </div>
      </section>

      {/* Open Editorial Match Configuration Grid */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Play Mode + AI Difficulty */}
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
              {t('lobby.modeLabel')}
            </h2>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="mode-ai"
                aria-pressed={settings.mode === 'ai' ? 'true' : 'false'}
                data-selected={settings.mode === 'ai' ? 'true' : 'false'}
                onClick={() => handleModeChange('ai')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-4 text-left transition-all ${
                  settings.mode === 'ai'
                    ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
                    : 'border-line-subtle bg-paper-100 hover:border-line-strong hover:bg-paper-50'
                }`}
              >
                <span className="text-sm font-semibold text-ink-primary">
                  {t('lobby.modeAi')}
                </span>
                <span className="text-xs leading-relaxed text-ink-secondary">
                  {t('lobby.modeAiDesc')}
                </span>
              </button>

              <button
                type="button"
                data-testid="mode-local"
                aria-pressed={settings.mode === 'local' ? 'true' : 'false'}
                data-selected={settings.mode === 'local' ? 'true' : 'false'}
                onClick={() => handleModeChange('local')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-4 text-left transition-all ${
                  settings.mode === 'local'
                    ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
                    : 'border-line-subtle bg-paper-100 hover:border-line-strong hover:bg-paper-50'
                }`}
              >
                <span className="text-sm font-semibold text-ink-primary">
                  {t('lobby.modeLocal')}
                </span>
                <span className="text-xs leading-relaxed text-ink-secondary">
                  {t('lobby.modeLocalDesc')}
                </span>
              </button>
            </div>
          </div>

          {/* AI Difficulty */}
          <div className={isLocalMode ? 'opacity-40' : ''}>
            <h3 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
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
                    className={`cursor-pointer rounded-xl border px-3 py-2.5 text-center text-xs font-semibold transition-all disabled:cursor-not-allowed sm:text-sm ${
                      selected
                        ? 'border-ink-primary bg-ink-primary text-paper-50'
                        : 'border-line-subtle bg-paper-100 text-ink-secondary hover:border-line-strong hover:bg-paper-50 hover:text-ink-primary'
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
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
              {t('lobby.formatLabel')}
            </h2>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="format-bo5"
                aria-pressed={settings.format === 'bo5' ? 'true' : 'false'}
                data-selected={settings.format === 'bo5' ? 'true' : 'false'}
                onClick={() => handleFormatChange('bo5')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-4 text-left transition-all ${
                  settings.format === 'bo5'
                    ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
                    : 'border-line-subtle bg-paper-100 hover:border-line-strong hover:bg-paper-50'
                }`}
              >
                <span className="text-sm font-semibold text-ink-primary">
                  {t('lobby.formatBo5')}
                </span>
                <span className="text-xs leading-relaxed text-ink-secondary">
                  {t('lobby.formatBo5Desc')}
                </span>
              </button>

              <button
                type="button"
                data-testid="format-single"
                aria-pressed={settings.format === 'single' ? 'true' : 'false'}
                data-selected={settings.format === 'single' ? 'true' : 'false'}
                onClick={() => handleFormatChange('single')}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-4 text-left transition-all ${
                  settings.format === 'single'
                    ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
                    : 'border-line-subtle bg-paper-100 hover:border-line-strong hover:bg-paper-50'
                }`}
              >
                <span className="text-sm font-semibold text-ink-primary">
                  {t('lobby.formatSingle')}
                </span>
                <span className="text-xs leading-relaxed text-ink-secondary">
                  {t('lobby.formatSingleDesc')}
                </span>
              </button>
            </div>
          </div>

          {/* Timer Preset */}
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
              {t('lobby.timerLabel')}
            </h3>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: 'unlimited',
                    titleKey: 'lobby.timerUnlimited',
                    descKey: 'lobby.timerUnlimitedDesc',
                  },
                  {
                    id: 'fast',
                    titleKey: 'lobby.timerFast',
                    descKey: 'lobby.timerFastDesc',
                  },
                  {
                    id: 'official',
                    titleKey: 'lobby.timerOfficial',
                    descKey: 'lobby.timerOfficialDesc',
                  },
                ] as const
              ).map(({ id, titleKey, descKey }) => {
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
                        ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary shadow-sm'
                        : 'border-line-subtle bg-paper-100 hover:border-line-strong hover:bg-paper-50'
                    }`}
                  >
                    <span className="text-xs font-semibold text-ink-primary sm:text-sm">
                      {t(titleKey)}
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
      <section className="flex flex-col gap-6 border-t border-line-subtle pt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
            {t('lobby.boardLabel')}
          </h2>
          <span className="font-mono text-xs text-ink-muted">
            {locale === 'ko'
              ? `총 ${CAMPAIGN_BOARDS.length + TACTICAL_BOARDS.length}종`
              : `${CAMPAIGN_BOARDS.length + TACTICAL_BOARDS.length} Boards`}
          </span>
        </div>

        {/* Campaign Boards (5) */}
        <div className="flex flex-col gap-3">
          <h3 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
            {t('lobby.boardCampaignTab')}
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

        <div className="dp-hairline" />

        {/* Tactical Boards (10) */}
        <div className="flex flex-col gap-3">
          <h3 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
            {t('lobby.boardTacticalTab')}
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

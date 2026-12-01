import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Coins,
  Loader2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  getActiveColors,
  getBoardPresetById,
  isOverCapacity,
  type PoolColor,
} from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';
import { BoardCanvas } from './BoardCanvas';
import { MatchEndModal } from './MatchEndModal';
import { MoveLogPanel } from './MoveLogPanel';
import { OrderChoiceModal } from './OrderChoiceModal';
import { PieceTray } from './PieceTray';
import { ProofChecklist } from './ProofChecklist';
import { RoundResultModal } from './RoundResultModal';
import { TopHud } from './TopHud';
import { getPlayerName } from './uiHelpers';

export interface GameScreenProps {
  onRequestImpossible: () => void;
  onRequestForfeit: () => void;
}

export function GameScreen({
  onRequestImpossible,
  onRequestForfeit,
}: GameScreenProps) {
  const { t } = useI18n();
  const {
    match,
    currentRound,
    proofDraft,
    completeCoinToss,
    isAiThinking,
    aiError,
    soundEngine,
  } = useGame();

  const [partnerPlacementColor, setPartnerPlacementColor] =
    useState<PoolColor | null>(null);

  // Derive valid partner placement target without any useEffect setState
  const effectivePartnerColor: PoolColor | null =
    match.phase === 'prove' &&
    currentRound !== null &&
    partnerPlacementColor !== null &&
    currentRound.board.poolRemaining[partnerPlacementColor] === 1 &&
    !proofDraft.partners[partnerPlacementColor]
      ? partnerPlacementColor
      : null;

  // Defensive auto-advance fallback if 'coin-toss' phase is entered directly
  useEffect(() => {
    if (match.phase !== 'coin-toss') {
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = reducedMotion ? 0 : 600;
    const timer = window.setTimeout(() => {
      completeCoinToss();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [match.phase, completeCoinToss]);

  const currentBoardPreset = currentRound
    ? getBoardPresetById(currentRound.board.presetId)
    : undefined;
  const boardTitleKey = currentRound
    ? ((currentBoardPreset?.nameKey ??
        `board.${currentRound.board.presetId}.name`) as TranslationKey)
    : null;

  const activeColorsCount = currentRound
    ? getActiveColors(currentRound.board).length
    : 0;
  const overCapacity = currentRound ? isOverCapacity(currentRound.board) : false;

  const showCoinTossBanner =
    match.phase === 'place' &&
    match.roundNumber === 1 &&
    currentRound?.turnNumber === 1 &&
    match.coinTossWinner !== null;

  const showLocalHandoffBanner =
    match.settings.mode === 'local' &&
    match.phase === 'place' &&
    currentRound !== null &&
    currentRound.turnNumber >= 2;

  const coinTossWinnerName =
    match.coinTossWinner !== null
      ? getPlayerName(match.coinTossWinner, match.settings.mode, t)
      : '';

  const activeTurnPlayerName = currentRound
    ? getPlayerName(currentRound.activePlayer, match.settings.mode, t)
    : '';

  return (
    <main
      data-testid="game-screen"
      data-mode={match.settings.mode}
      className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-3 px-2.5 py-3 sm:gap-4 sm:px-5 sm:py-5"
    >
      <TopHud />

      {/* Defensive Coin Toss Fallback Card */}
      {match.phase === 'coin-toss' && (
        <section className="dp-glass-panel-elevated mx-auto my-8 flex w-full max-w-md flex-col items-center gap-4 rounded-2xl p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold-400/50 bg-gold-400/15 text-gold-300 shadow-gold-glow">
            <Coins className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-bold text-gold-100">
            {t('order.coinTossTitle')}
          </h2>
          <p className="text-sm font-semibold text-gold-200">
            {t('order.coinTossResult', { player: coinTossWinnerName })}
          </p>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              completeCoinToss();
            }}
            className="dp-btn-gold cursor-pointer rounded-xl px-6 py-2.5 text-sm font-bold"
          >
            {t('order.coinTossContinue')}
          </button>
        </section>
      )}

      {/* Non-blocking Contextual Banners */}
      {currentRound && (
        <div className="flex flex-col gap-2">
          {showCoinTossBanner && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-gold-400/40 bg-gold-400/10 px-3 py-2 text-xs font-semibold text-gold-200">
              <Sparkles className="h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />
              <span>
                {t('order.coinTossResult', { player: coinTossWinnerName })}
              </span>
            </div>
          )}

          {showLocalHandoffBanner && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-neon-cyan/45 bg-neon-cyan/10 px-3 py-2 text-xs font-semibold text-neon-cyan">
              <ArrowRightLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {t('hud.localHandoff', { player: activeTurnPlayerName })}
              </span>
            </div>
          )}

          {match.phase === 'prove' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-crimson-500/60 bg-crimson-950/80 px-3.5 py-2.5 text-xs">
              <div className="flex items-start gap-2">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-crimson-400"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-bold text-crimson-300">
                    {t('proof.bannerTitle')}
                  </p>
                  <p className="mt-0.5 text-ink-secondary">
                    {isAiThinking ? t('proof.aiProving') : t('proof.bannerDesc')}
                  </p>
                </div>
              </div>
            </div>
          )}

          {isAiThinking && match.phase !== 'prove' && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-neon-cyan/45 bg-obsidian-900/90 px-3 py-2 text-xs font-semibold text-neon-cyan">
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
              <span>{t('hud.aiThinking')}</span>
            </div>
          )}

          {aiError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-crimson-500/60 bg-crimson-950/85 px-3 py-2 text-xs text-crimson-300"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-crimson-400" aria-hidden="true" />
              <span>{aiError}</span>
            </div>
          )}

          {overCapacity && match.phase === 'place' && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/45 bg-amber-400/10 px-3 py-2 text-xs text-amber-400">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('hud.capacityWarning')}</span>
            </div>
          )}
        </div>
      )}

      {/* Main Arena: Board Left + Tactical Controls Right */}
      {currentRound && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Board Column */}
          <div className="flex flex-col items-center gap-2.5">
            {/* Compact Board Telemetry Bar */}
            <div className="flex w-full max-w-[540px] flex-wrap items-center justify-between gap-2 px-1 font-mono text-xs text-ink-secondary">
              <span className="font-semibold text-gold-200">
                {boardTitleKey ? t(boardTitleKey) : currentRound.board.presetId}{' '}
                <span className="text-ink-muted">
                  ({currentRound.board.width}×{currentRound.board.height})
                </span>
              </span>
              <div className="flex items-center gap-3">
                <span className="dp-tabular">
                  {t('hud.emptyCells', { count: currentRound.board.emptyCellCount })}
                </span>
                <span className="dp-tabular text-gold-300">
                  {t('hud.activeColors', { count: activeColorsCount })}
                </span>
              </div>
            </div>

            <BoardCanvas
              partnerPlacementColor={effectivePartnerColor}
              onClearPartnerPlacement={() => setPartnerPlacementColor(null)}
            />
          </div>

          {/* Right Tactical Rail */}
          <aside className="flex flex-col gap-3.5">
            {match.phase === 'place' && (
              <PieceTray onRequestImpossible={onRequestImpossible} />
            )}

            {match.phase === 'prove' && (
              <ProofChecklist
                partnerPlacementColor={effectivePartnerColor}
                onSelectPartnerPlacement={setPartnerPlacementColor}
                onRequestForfeit={onRequestForfeit}
              />
            )}

            <MoveLogPanel />
          </aside>
        </div>
      )}

      {/* Phase Modals */}
      {match.phase === 'order-choice' && <OrderChoiceModal />}

      {match.phase === 'round-end' && currentRound && (
        <RoundResultModal
          key={`${match.roundNumber}-${currentRound.endReason ?? 'done'}`}
        />
      )}

      {match.phase === 'match-end' && <MatchEndModal />}
    </main>
  );
}

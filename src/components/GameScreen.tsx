import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Coins,
  Loader2,
  ShieldAlert,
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
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-3.5 px-3 py-4 sm:gap-5 sm:px-6 sm:py-6"
    >
      <TopHud />

      {/* Defensive Coin Toss Fallback Card */}
      {match.phase === 'coin-toss' && (
        <section className="dp-paper-modal mx-auto my-8 flex w-full max-w-md flex-col items-center gap-4 rounded-2xl p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-line-subtle bg-paper-200 text-ink-primary">
            <Coins className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-bold text-ink-primary">
            {t('order.coinTossTitle')}
          </h2>
          <p className="text-sm font-medium text-ink-secondary">
            {t('order.coinTossResult', { player: coinTossWinnerName })}
          </p>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              completeCoinToss();
            }}
            className="dp-btn-primary cursor-pointer rounded-xl px-6 py-2.5 text-sm"
          >
            {t('order.coinTossContinue')}
          </button>
        </section>
      )}

      {/* Non-blocking Contextual Banners */}
      {currentRound && (
        <div className="flex flex-col gap-2">
          {showCoinTossBanner && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-line-subtle bg-paper-100 px-3.5 py-2 text-xs font-medium text-ink-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-ink-primary" aria-hidden="true" />
              <span>
                {t('order.coinTossResult', { player: coinTossWinnerName })}
              </span>
            </div>
          )}

          {showLocalHandoffBanner && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-cobalt-200 bg-cobalt-50 px-3.5 py-2 text-xs font-semibold text-cobalt-700">
              <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t('hud.localHandoff', { player: activeTurnPlayerName })}
              </span>
            </div>
          )}

          {match.phase === 'prove' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-crimson-200 bg-crimson-50 px-4 py-3 text-xs">
              <div className="flex items-start gap-2.5">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-crimson-500"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-crimson-700">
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
            <div className="flex items-center justify-center gap-2 rounded-xl border border-cobalt-200 bg-cobalt-50 px-3.5 py-2 text-xs font-semibold text-cobalt-700">
              <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
              <span>{t('hud.aiThinking')}</span>
            </div>
          )}

          {aiError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-crimson-200 bg-crimson-50 px-3.5 py-2 text-xs text-crimson-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-crimson-500" aria-hidden="true" />
              <span>{aiError}</span>
            </div>
          )}

          {overCapacity && match.phase === 'place' && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-700">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('hud.capacityWarning')}</span>
            </div>
          )}
        </div>
      )}

      {/* Main Arena: Matte Dark Board Centerpiece Left + Warm Paper Controls Right */}
      {currentRound && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Board Column */}
          <div className="flex flex-col items-center gap-2.5">
            {/* Clean Editorial Board Caption */}
            <div className="flex w-full max-w-[540px] flex-wrap items-center justify-between gap-2 px-1 text-xs text-ink-secondary">
              <span className="font-semibold text-ink-primary">
                {boardTitleKey ? t(boardTitleKey) : currentRound.board.presetId}{' '}
                <span className="font-mono font-normal text-ink-muted">
                  ({currentRound.board.width}×{currentRound.board.height})
                </span>
              </span>
              <div className="flex items-center gap-3 font-mono text-xs">
                <span className="dp-tabular text-ink-secondary">
                  {t('hud.emptyCells', { count: currentRound.board.emptyCellCount })}
                </span>
                <span className="dp-tabular font-semibold text-ink-primary">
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
          <aside className="flex flex-col gap-4">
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

      {/* Phase Overlays */}
      <RoundResultModal />
      <OrderChoiceModal />
      <MatchEndModal />
    </main>
  );
}

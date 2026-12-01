import { useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { ProofSubmission } from '../engine';
import { useI18n } from '../i18n';
import { useGame } from '../state';
import { BoardMiniPreview } from './BoardMiniPreview';
import {
  ROUND_END_REASON_KEYS,
  formatPlacementMoves,
  getPlayerName,
} from './uiHelpers';

export function RoundResultModal() {
  const { t } = useI18n();
  const {
    match,
    currentRound,
    replayFrames,
    replayIndex,
    currentReplayFrame,
    setReplayIndex,
    stepReplay,
    solutionAnalysis,
    requestSolutionAnalysis,
    advanceRound,
    soundEngine,
  } = useGame();

  const [showSolutionOverlay, setShowSolutionOverlay] = useState(true);

  if (match.phase !== 'round-end' || !currentRound) {
    return null;
  }

  const winnerName =
    currentRound.winner !== null
      ? getPlayerName(currentRound.winner, match.settings.mode, t)
      : getPlayerName(0, match.settings.mode, t);

  const reasonText =
    currentRound.endReason !== null
      ? t(ROUND_END_REASON_KEYS[currentRound.endReason])
      : '';

  const maxStep = Math.max(0, replayFrames.length - 1);
  const isFinalFrame = replayIndex >= maxStep;
  const isMatchOver =
    match.matchWinner !== null || match.roundNumber >= match.maxRounds;

  // Determine proof overlay on final frame
  let displayedProof: ProofSubmission | null = null;
  if (isFinalFrame) {
    if (solutionAnalysis.status === 'solved' && showSolutionOverlay) {
      displayedProof = solutionAnalysis.result.proof;
    } else if (currentRound.submittedProof && showSolutionOverlay) {
      displayedProof = currentRound.submittedProof;
    }
  }

  const hasToggleableProof =
    isFinalFrame &&
    (currentRound.submittedProof !== null || solutionAnalysis.status === 'solved');

  let frameSummary = t('replay.initialBoard');
  if (currentReplayFrame && currentReplayFrame.action !== 'initial') {
    const pName =
      currentReplayFrame.player !== null
        ? getPlayerName(currentReplayFrame.player, match.settings.mode, t)
        : '';
    if (currentReplayFrame.action === 'place' && currentReplayFrame.placements) {
      frameSummary = t('log.turnPlaced', {
        player: pName,
        moves: formatPlacementMoves(currentReplayFrame.placements),
      });
    } else if (currentReplayFrame.action === 'impossible') {
      frameSummary = t('log.turnImpossible', { player: pName });
    } else if (currentReplayFrame.action === 'timeout') {
      frameSummary = t('log.turnTimeout', { player: pName });
    }
  }

  let solutionStatusText = '';
  if (solutionAnalysis.status === 'analyzing') {
    solutionStatusText = t('replay.analyzing');
  } else if (solutionAnalysis.status === 'solved') {
    solutionStatusText = t('replay.solutionSolved');
  } else if (solutionAnalysis.status === 'impossible') {
    solutionStatusText = t('replay.solutionImpossible');
  } else if (solutionAnalysis.status === 'timeout') {
    solutionStatusText = t('replay.solutionTimeout');
  } else if (solutionAnalysis.status === 'error') {
    solutionStatusText = solutionAnalysis.error;
  }

  return (
    <div className="fixed inset-x-0 bottom-0 top-14 z-40 flex items-center justify-center bg-obsidian-950/82 p-3 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="round-result-title"
        data-testid="round-result-modal"
        data-end-reason={currentRound.endReason ?? ''}
        className="dp-glass-panel-elevated dp-animate-fade-in dp-scroll w-[calc(100vw-24px)] max-w-2xl max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl p-5 sm:p-6"
      >
        {/* Winner Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-400/50 bg-gold-400/15 text-gold-300 shadow-gold-glow">
              <Trophy className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="round-result-title"
                className="font-display text-xl font-bold text-gold-100 sm:text-2xl"
              >
                {t('result.roundWinner', { player: winnerName })}
              </h2>
              <p className="text-xs text-ink-secondary">{reasonText}</p>
            </div>
          </div>

          <div className="dp-tabular rounded-xl border border-gold-400/35 bg-obsidian-900/90 px-3.5 py-1.5 font-display text-base font-bold text-gold-200">
            {match.scores[0]} : {match.scores[1]}
          </div>
        </div>

        <div className="dp-gold-divider my-4" />

        {/* Replay & Solution Review */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-start">
          {/* Embedded Read-Only Replay Board (NEVER reuses board-grid or cell-*) */}
          <div className="flex flex-col items-center gap-2">
            {currentReplayFrame && (
              <BoardMiniPreview
                cells={currentReplayFrame.boardSnapshot}
                width={currentRound.board.width}
                height={currentRound.board.height}
                proof={displayedProof}
                highlightPlacements={
                  isFinalFrame ? undefined : currentReplayFrame.placements
                }
                variant="replay"
                testId="replay-board-grid"
                cellTestIdPrefix="replay-cell"
                className="w-full max-w-[300px]"
              />
            )}
            <p className="text-center font-mono text-[11px] text-ink-secondary">
              {frameSummary}
            </p>
          </div>

          {/* Replay Controls & Solver Reveal */}
          <div className="flex flex-col gap-3">
            <div className="rounded-xl border border-obsidian-700/80 bg-obsidian-900/75 p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-gold-200">
                <span>{t('replay.title')}</span>
                <span className="dp-tabular font-mono text-[11px] text-ink-secondary">
                  {t('replay.stepLabel', { step: replayIndex, total: maxStep })}
                </span>
              </div>

              <input
                type="range"
                data-testid="replay-slider"
                aria-label={t('replay.title')}
                min={0}
                max={maxStep}
                value={replayIndex}
                onChange={(e) => setReplayIndex(Number(e.target.value))}
                className="dp-range mt-2.5 w-full cursor-pointer"
              />

              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="replay-prev-btn"
                  disabled={replayIndex <= 0}
                  onClick={() => {
                    soundEngine.playUiClick();
                    stepReplay(-1);
                  }}
                  className="dp-btn-ghost inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('replay.prev')}</span>
                </button>

                <button
                  type="button"
                  data-testid="replay-next-btn"
                  disabled={replayIndex >= maxStep}
                  onClick={() => {
                    soundEngine.playUiClick();
                    stepReplay(1);
                  }}
                  className="dp-btn-ghost inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                >
                  <span>{t('replay.next')}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Post-Round Solution Analysis */}
            <div className="flex flex-col gap-2 rounded-xl border border-obsidian-700/80 bg-obsidian-900/75 p-3">
              <button
                type="button"
                data-testid="analyze-solution-btn"
                disabled={solutionAnalysis.status === 'analyzing'}
                onClick={() => {
                  soundEngine.playUiClick();
                  setShowSolutionOverlay(true);
                  if (replayIndex < maxStep) {
                    setReplayIndex(maxStep);
                  }
                  requestSolutionAnalysis();
                }}
                className="dp-btn-ghost inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-neon-cyan"
              >
                {solutionAnalysis.status === 'analyzing' ? (
                  <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{t('replay.analyzeSolution')}</span>
              </button>

              <div
                data-testid="solution-status"
                data-status={solutionAnalysis.status}
                className={`min-h-[1.25rem] rounded-lg px-2 py-1 text-center text-[11px] font-semibold ${
                  solutionAnalysis.status === 'solved'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : solutionAnalysis.status === 'impossible'
                      ? 'bg-crimson-950/75 text-crimson-300'
                      : solutionAnalysis.status === 'analyzing'
                        ? 'bg-neon-cyan/10 text-neon-cyan'
                        : solutionAnalysis.status === 'timeout' ||
                            solutionAnalysis.status === 'error'
                          ? 'bg-amber-400/15 text-amber-400'
                          : 'text-ink-muted'
                }`}
              >
                {solutionStatusText ||
                  (currentRound.submittedProof ? t('replay.winningProof') : '')}
              </div>

              {hasToggleableProof && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setShowSolutionOverlay((prev) => !prev);
                  }}
                  className="dp-btn-ghost inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-gold-200"
                >
                  {showSolutionOverlay ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('replay.hideSolution')}</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('replay.showSolution')}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="mt-5 flex justify-end border-t border-gold-400/20 pt-4">
          <button
            type="button"
            data-testid="next-round-btn"
            onClick={() => {
              soundEngine.playUiClick();
              advanceRound();
            }}
            className="dp-btn-gold inline-flex cursor-pointer items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold"
          >
            <span>
              {isMatchOver ? t('result.viewMatchResult') : t('result.nextRound')}
            </span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../../src/App';
import type { AiBridge } from '../../../src/state';

function createSolvedAnalysisBridge(): AiBridge {
  return {
    computeTurn: vi.fn().mockResolvedValue({
      type: 'place',
      placements: [{ color: 'A', r: 0, c: 0 }],
    }),
    computeProof: vi.fn().mockResolvedValue({ type: 'forfeit' }),
    solveBoard: vi.fn().mockResolvedValue({
      status: 'solved',
      proof: {
        partners: [{ color: 'A', r: 0, c: 5 }],
        paths: {
          A: [
            { r: 0, c: 0 },
            { r: 0, c: 1 },
            { r: 0, c: 2 },
            { r: 0, c: 3 },
            { r: 0, c: 4 },
            { r: 0, c: 5 },
          ],
        },
      },
      nodesVisited: 14,
      elapsedMs: 4,
    }),
    chooseOrder: vi.fn().mockResolvedValue('first'),
    cancel: vi.fn(),
    dispose: vi.fn(),
  };
}

describe('RoundResultModal replay/solver, OrderChoiceModal, MatchEndModal, and countdown timer', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('scrubs replay frames, runs post-round solution analysis, and transitions Single Round -> MatchEndModal -> Rematch / Lobby', async () => {
    const user = userEvent.setup();
    const bridge = createSolvedAnalysisBridge();

    render(
      <App
        aiBridge={bridge}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          timerPreset: 'fast',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    // Countdown mode verified on timer-display
    const timerDisplay = screen.getByTestId('timer-display');
    expect(timerDisplay).toHaveAttribute('data-mode', 'countdown');
    expect(timerDisplay).toHaveTextContent(/\d{2}:\d{2}/);

    // Turn 1: P1 places A at (0,0), Turn 2: P2 declares Impossible, P1 forfeits
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    await user.click(screen.getByTestId('proof-forfeit-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));

    // RoundResultModal is shown even in Single Round before MatchEndModal
    const resultModal = screen.getByTestId('round-result-modal');
    expect(resultModal).toBeInTheDocument();
    expect(screen.getByTestId('replay-board-grid')).toBeInTheDocument();
    // Primary board-grid remains unique (no duplicate testid collision)
    expect(screen.getAllByTestId('board-grid')).toHaveLength(1);

    // Replay controls step backwards & forwards cleanly
    const slider = screen.getByTestId('replay-slider') as HTMLInputElement;
    expect(slider.value).toBe('2');
    expect(screen.getByTestId('replay-next-btn')).toBeDisabled();

    await user.click(screen.getByTestId('replay-prev-btn'));
    expect(slider.value).toBe('1');
    fireEvent.change(slider, { target: { value: '0' } });
    expect(slider.value).toBe('0');
    expect(screen.getByTestId('replay-prev-btn')).toBeDisabled();

    await user.click(screen.getByTestId('replay-next-btn'));
    await user.click(screen.getByTestId('replay-next-btn'));
    expect(slider.value).toBe('2');

    // Run solver analysis
    await user.click(screen.getByTestId('analyze-solution-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('solution-status')).toHaveAttribute(
        'data-status',
        'solved',
      );
    });

    // Advance to MatchEndModal
    await user.click(screen.getByTestId('next-round-btn'));
    const matchEndModal = screen.getByTestId('match-end-modal');
    expect(matchEndModal).toBeInTheDocument();
    expect(matchEndModal).toHaveAttribute('data-winner', '1');

    // Rematch starts a fresh match directly in 'place'
    await user.click(screen.getByTestId('rematch-btn'));
    expect(screen.queryByTestId('match-end-modal')).not.toBeInTheDocument();
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'place');
    expect(screen.getByTestId('scoreboard-p1')).toHaveAttribute('data-score', '0');
    expect(screen.getByTestId('scoreboard-p2')).toHaveAttribute('data-score', '0');

    // Complete another quick round to test back-to-lobby-btn directly
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));
    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    await user.click(screen.getByTestId('proof-forfeit-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    await user.click(screen.getByTestId('next-round-btn'));

    await user.click(screen.getByTestId('back-to-lobby-btn'));
    expect(screen.getByTestId('lobby-screen')).toBeInTheDocument();
  });

  it('transitions Bo5 Round 1 -> RoundResultModal -> OrderChoiceModal -> Round 2', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createSolvedAnalysisBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'bo5',
          timerPreset: 'unlimited',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));
    expect(screen.getByTestId('round-indicator')).toHaveAttribute('data-round', '1');
    expect(screen.getByTestId('timer-display')).toHaveAttribute('data-mode', 'unlimited');

    // Place A on an empty cell of campaign-r1 (0,0 is empty on campaign-r1)
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    await user.click(screen.getByTestId('proof-forfeit-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));

    // Round 1 ended with P2 winning -> P1 (loser) chooses order for Round 2
    expect(screen.getByTestId('round-result-modal')).toBeInTheDocument();
    await user.click(screen.getByTestId('next-round-btn'));

    expect(screen.getByTestId('order-choice-modal')).toBeInTheDocument();
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute(
      'data-phase',
      'order-choice',
    );
    expect(screen.getByTestId('active-player-indicator')).toHaveAttribute(
      'data-player',
      '0',
    );

    // P1 chooses to go second -> P2 starts Round 2
    await user.click(screen.getByTestId('choose-second-btn'));
    expect(screen.queryByTestId('order-choice-modal')).not.toBeInTheDocument();
    expect(screen.getByTestId('round-indicator')).toHaveAttribute('data-round', '2');
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'place');
    expect(screen.getByTestId('active-player-indicator')).toHaveAttribute(
      'data-player',
      '1',
    );
  });

  it('auto-hides stale impossible and forfeit ConfirmDialogs when countdown timer expires into round-end', async () => {
    const user = userEvent.setup();
    let currentNow = 10_000;
    const now = () => currentNow;

    render(
      <App
        aiBridge={createSolvedAnalysisBridge()}
        rng={() => 0.1}
        now={now}
        timerTickMs={20}
        initialSettings={{
          mode: 'local',
          format: 'single',
          timerPreset: 'fast',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    // Turn 1: P1 places A at (0,0)
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    // Turn 2 ('place'): open Impossible confirm dialog, then expire placement timer (90s)
    await user.click(screen.getByTestId('declare-impossible-btn'));
    expect(screen.getByTestId('confirm-dialog')).toHaveAttribute(
      'data-confirm-kind',
      'impossible',
    );

    currentNow += 95_000;
    await waitFor(() => {
      expect(screen.getByTestId('phase-indicator')).toHaveAttribute(
        'data-phase',
        'round-end',
      );
    });

    expect(screen.getByTestId('round-result-modal')).toHaveAttribute(
      'data-end-reason',
      'late',
    );
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();

    // Scrub replay slider to step 0, click analyze-solution-btn -> slider jumps back to final frame
    const slider = screen.getByTestId('replay-slider') as HTMLInputElement;
    const maxStep = slider.max;
    fireEvent.change(slider, { target: { value: '0' } });
    expect(slider.value).toBe('0');
    await user.click(screen.getByTestId('analyze-solution-btn'));
    expect(slider.value).toBe(maxStep);
    await waitFor(() => {
      expect(screen.getByTestId('solution-status')).toHaveAttribute(
        'data-status',
        'solved',
      );
    });

    // Advance -> Rematch and verify stale dialog never resurrects, then test 'forfeit' expiry
    await user.click(screen.getByTestId('next-round-btn'));
    await user.click(screen.getByTestId('rematch-btn'));
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'prove');

    await user.click(screen.getByTestId('proof-forfeit-btn'));
    expect(screen.getByTestId('confirm-dialog')).toHaveAttribute(
      'data-confirm-kind',
      'forfeit',
    );

    // Expire proof timer (150s)
    currentNow += 155_000;
    await waitFor(() => {
      expect(screen.getByTestId('phase-indicator')).toHaveAttribute(
        'data-phase',
        'round-end',
      );
    });

    expect(screen.getByTestId('round-result-modal')).toHaveAttribute(
      'data-end-reason',
      'unproved',
    );
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
  });
});

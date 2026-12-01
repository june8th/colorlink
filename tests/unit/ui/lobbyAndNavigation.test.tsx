import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../../src/App';
import { ALL_BOARDS } from '../../../src/engine';
import type { AiBridge } from '../../../src/state';

function createNoopBridge(): AiBridge {
  return {
    computeTurn: vi.fn().mockResolvedValue({
      type: 'place',
      placements: [{ color: 'A', r: 0, c: 0 }],
    }),
    computeProof: vi.fn().mockResolvedValue({ type: 'forfeit' }),
    solveBoard: vi.fn().mockResolvedValue({
      status: 'impossible',
      reason: 'test',
      nodesVisited: 1,
      elapsedMs: 1,
    }),
    chooseOrder: vi.fn().mockResolvedValue('first'),
    cancel: vi.fn(),
    dispose: vi.fn(),
  };
}

describe('Lobby screen, global controls, tutorial modal, and leave-game guard', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders lobby defaults with Korean locale, Unlimited timer, and all 15 boards simultaneously', () => {
    render(<App aiBridge={createNoopBridge()} />);

    expect(screen.getByTestId('lobby-screen')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('컬러 링크');

    expect(screen.getByTestId('lang-toggle')).toHaveAttribute('data-locale', 'ko');
    expect(screen.getByTestId('mute-toggle')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('mute-toggle')).toHaveAttribute('data-muted', 'false');

    expect(screen.getByTestId('mode-ai')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('mode-ai')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('difficulty-normal')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('format-bo5')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('timer-unlimited')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('timer-unlimited')).toHaveAttribute('data-selected', 'true');

    // All 15 boards must be mounted and selectable simultaneously
    expect(ALL_BOARDS).toHaveLength(15);
    for (const preset of ALL_BOARDS) {
      expect(screen.getByTestId(`board-select-${preset.id}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('board-select-campaign-r1')).toHaveAttribute(
      'data-selected',
      'true',
    );
  });

  it('switches play mode, AI difficulty, match format, timer preset, and board selection cleanly', async () => {
    const user = userEvent.setup();
    render(<App aiBridge={createNoopBridge()} />);

    await user.click(screen.getByTestId('difficulty-hard'));
    expect(screen.getByTestId('difficulty-hard')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('difficulty-hard')).toHaveAttribute('data-selected', 'true');

    await user.click(screen.getByTestId('mode-local'));
    expect(screen.getByTestId('mode-local')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('difficulty-easy')).toBeDisabled();
    expect(screen.getByTestId('difficulty-normal')).toBeDisabled();
    expect(screen.getByTestId('difficulty-hard')).toBeDisabled();

    await user.click(screen.getByTestId('format-single'));
    expect(screen.getByTestId('format-single')).toHaveAttribute('data-selected', 'true');

    await user.click(screen.getByTestId('timer-fast'));
    expect(screen.getByTestId('timer-fast')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('timer-unlimited')).toHaveAttribute('data-selected', 'false');

    await user.click(screen.getByTestId('board-select-classic-7x7'));
    expect(screen.getByTestId('board-select-classic-7x7')).toHaveAttribute(
      'data-selected',
      'true',
    );
    expect(screen.getByTestId('board-select-classic-7x7')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('navigates all 5 steps of RulesTutorialModal and preserves active match state', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createNoopBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    // Start game and stage piece A on (0, 0)
    await user.click(screen.getByTestId('start-game-btn'));
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-staged', 'true');

    // Open rules modal via single global rules-btn
    expect(screen.getAllByTestId('rules-btn')).toHaveLength(1);
    await user.click(screen.getByTestId('rules-btn'));

    const modal = screen.getByTestId('rules-modal');
    expect(modal).toHaveAttribute('data-step', '1');
    expect(screen.getByTestId('rules-prev-btn')).toBeDisabled();

    // Advance to Step 3 (adjacent 6-cell detour diagram)
    await user.click(screen.getByTestId('rules-next-btn'));
    expect(modal).toHaveAttribute('data-step', '2');
    await user.click(screen.getByTestId('rules-next-btn'));
    expect(modal).toHaveAttribute('data-step', '3');
    expect(within(modal).getByTestId('tutorial-demo-grid')).toBeInTheDocument();
    // Ensure zero board-grid / cell-* testid collisions while modal is open
    expect(screen.getAllByTestId('board-grid')).toHaveLength(1);
    expect(screen.getAllByTestId('cell-0-0')).toHaveLength(1);

    // Advance to Step 5
    await user.click(screen.getByTestId('rules-next-btn'));
    await user.click(screen.getByTestId('rules-next-btn'));
    expect(modal).toHaveAttribute('data-step', '5');
    expect(screen.getByTestId('rules-next-btn')).toBeDisabled();

    // Close modal and verify staged placement is untouched
    await user.click(screen.getByTestId('rules-close-btn'));
    expect(screen.queryByTestId('rules-modal')).not.toBeInTheDocument();
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-staged', 'true');
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-color', 'A');
  });

  it('guards home-btn during active matches with ConfirmDialog and preserves state on cancel', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createNoopBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));
    expect(screen.getByTestId('game-screen')).toBeInTheDocument();

    await user.click(screen.getByTestId('home-btn'));
    const dialog = screen.getByTestId('confirm-dialog');
    expect(dialog).toHaveAttribute('data-confirm-kind', 'leave-game');

    // Cancel keeps game active
    await user.click(screen.getByTestId('confirm-dialog-cancel'));
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('game-screen')).toBeInTheDocument();

    // Accept returns to lobby
    await user.click(screen.getByTestId('home-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    expect(screen.getByTestId('lobby-screen')).toBeInTheDocument();
  });

  it('toggles language and mute live mid-game without losing board state under React StrictMode', async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <App
          aiBridge={createNoopBridge()}
          rng={() => 0.1}
          initialSettings={{
            mode: 'local',
            format: 'single',
            selectedBoardId: 'classic-7x7',
          }}
        />
      </StrictMode>,
    );

    await user.click(screen.getByTestId('start-game-btn'));
    await user.click(screen.getByTestId('piece-color-B'));
    await user.click(screen.getByTestId('cell-1-1'));
    expect(screen.getByTestId('cell-1-1')).toHaveAttribute('data-color', 'B');

    await user.click(screen.getByTestId('lang-toggle'));
    expect(screen.getByTestId('lang-toggle')).toHaveAttribute('data-locale', 'en');
    expect(screen.getByTestId('cell-1-1')).toHaveAttribute('data-color', 'B');
    expect(screen.getByTestId('cell-1-1')).toHaveAttribute('data-staged', 'true');

    await user.click(screen.getByTestId('mute-toggle'));
    expect(screen.getByTestId('mute-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('mute-toggle')).toHaveAttribute('data-muted', 'true');
  });
});

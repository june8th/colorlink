import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../../src/App';
import type { AiBridge } from '../../../src/state';

function createMockBridge(): AiBridge {
  return {
    computeTurn: vi.fn().mockResolvedValue({
      type: 'place',
      placements: [{ color: 'A', r: 0, c: 0 }],
    }),
    computeProof: vi.fn().mockResolvedValue({ type: 'forfeit' }),
    solveBoard: vi.fn().mockResolvedValue({
      status: 'impossible',
      reason: 'mock',
      nodesVisited: 1,
      elapsedMs: 1,
    }),
    chooseOrder: vi.fn().mockResolvedValue('first'),
    cancel: vi.fn(),
    dispose: vi.fn(),
  };
}

describe('Interactive placement, scratchpad, Impossible confirmation, and Proof Mode', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('enforces Turn 1 (1 piece, Impossible disabled), Turn 2+ (2 different colors), and clean move-log-list', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    // Before Turn 1: move-log-list has strictly 0 <li> items and Impossible is disabled
    const moveLog = screen.getByTestId('move-log-list');
    expect(moveLog).toHaveAttribute('data-empty', 'true');
    expect(within(moveLog).queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByTestId('declare-impossible-btn')).toBeDisabled();
    expect(screen.getByTestId('active-player-indicator')).toHaveAttribute('data-player', '0');

    // Stage A at (0,0), unstage by clicking cell again, then re-stage and clear
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-cell-type', 'piece');
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-color', 'A');
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-staged', 'true');

    await user.click(screen.getByTestId('cell-0-0'));
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-cell-type', 'empty');
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-staged', 'false');

    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('clear-staged-btn'));
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-cell-type', 'empty');

    // Confirm Turn 1 placement
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-cell-type', 'piece');
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-staged', 'false');
    expect(screen.getByTestId('piece-color-A')).toHaveAttribute('data-remaining', '1');
    expect(within(moveLog).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByTestId('active-player-indicator')).toHaveAttribute('data-player', '1');
    expect(screen.getByTestId('declare-impossible-btn')).toBeEnabled();

    // Turn 2: attempting same color B twice triggers same-color error
    await user.click(screen.getByTestId('piece-color-B'));
    await user.click(screen.getByTestId('cell-2-0'));
    await user.click(screen.getByTestId('piece-color-B'));
    await user.click(screen.getByTestId('cell-2-1'));
    expect(screen.getByTestId('placement-error-alert')).toBeInTheDocument();
    expect(screen.getByTestId('confirm-placement-btn')).toBeDisabled();

    // Pick distinct color C and confirm Turn 2
    await user.click(screen.getByTestId('piece-color-C'));
    await user.click(screen.getByTestId('cell-2-1'));
    await user.click(screen.getByTestId('confirm-placement-btn'));
    expect(within(moveLog).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByTestId('active-player-indicator')).toHaveAttribute('data-player', '0');
  });

  it('draws scratchpad paths without mutating cell attributes and auto-clears on Local 2P handoff', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    const toggleBtn = screen.getByTestId('scratchpad-toggle-btn');
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
    expect(toggleBtn).toHaveAttribute('data-selected', 'true');

    // Sketch on empty cells (0,0) -> (0,1)
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('cell-0-1'));

    // Cell attributes must remain completely untouched
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-cell-type', 'empty');
    expect(screen.getByTestId('cell-0-0')).not.toHaveAttribute('data-color');
    expect(screen.getByTestId('cell-0-0')).not.toHaveAttribute('data-path-color');
    expect(screen.getByTestId('cell-0-0')).toHaveAttribute('data-scratchpad-color', 'A');

    // Clear memos button clears paths while keeping scratchpad active
    await user.click(screen.getByTestId('scratchpad-clear-btn'));
    expect(screen.getByTestId('cell-0-0')).not.toHaveAttribute('data-scratchpad-color');
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

    // Draw again, turn off scratchpad, confirm Turn 1 -> scratchpad auto-resets for P2
    await user.click(screen.getByTestId('cell-3-3'));
    await user.click(toggleBtn);
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));
    expect(screen.getByTestId('cell-3-3')).not.toHaveAttribute('data-scratchpad-color');
  });

  it('supports Impossible double-confirm, retryable invalid proof, seamless auto-partner 6-cell proof, and undo', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    // Turn 1: P1 places A at (0,0)
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    // Turn 2: P2 clicks Declare Impossible -> Cancel -> stays in 'place'
    await user.click(screen.getByTestId('declare-impossible-btn'));
    expect(screen.getByTestId('confirm-dialog')).toHaveAttribute(
      'data-confirm-kind',
      'impossible',
    );
    await user.click(screen.getByTestId('confirm-dialog-cancel'));
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'place');

    // Accept Impossible -> enters 'prove' with P1 as Prover
    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'prove');
    expect(screen.getByTestId('active-player-indicator')).toHaveAttribute('data-player', '0');

    // proof-submit-btn is ALWAYS clickable for human Prover; submitting empty shows error without ending round
    const submitBtn = screen.getByTestId('proof-submit-btn');
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);
    expect(screen.getByTestId('proof-error-banner')).toBeInTheDocument();
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'prove');

    // Seamless click-to-step from unpaired piece A at (0,0) -> (0,5) (6 cells)
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('cell-0-1'));
    await user.click(screen.getByTestId('cell-0-2'));
    await user.click(screen.getByTestId('cell-0-3'));
    await user.click(screen.getByTestId('cell-0-4'));
    await user.click(screen.getByTestId('cell-0-5'));

    const pairRow = screen.getByTestId('proof-pair-A');
    expect(pairRow).toHaveAttribute('data-valid', 'true');
    expect(pairRow).toHaveAttribute('data-length', '6');

    // Verify ghost partner and data-path-color invariant on all 6 cells
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-cell-type', 'piece');
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-color', 'A');
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-staged', 'true');
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-partner', 'true');
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-path-color', 'A');
    expect(screen.getByTestId('cell-0-2')).toHaveAttribute('data-cell-type', 'empty');
    expect(screen.getByTestId('cell-0-2')).toHaveAttribute('data-path-color', 'A');

    // Click previous cell (0,4) to undo 1 step -> length drops to 5 and ghost partner pulls back
    await user.click(screen.getByTestId('cell-0-4'));
    expect(pairRow).toHaveAttribute('data-length', '5');
    expect(pairRow).toHaveAttribute('data-valid', 'false');
    expect(screen.getByTestId('cell-0-4')).toHaveAttribute('data-partner', 'true');
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-cell-type', 'empty');

    // Step back onto (0,5) and submit valid proof -> round won by P1!
    await user.click(screen.getByTestId('cell-0-5'));
    expect(pairRow).toHaveAttribute('data-valid', 'true');
    await user.click(submitBtn);

    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'round-end');
    expect(screen.getByTestId('round-result-modal')).toHaveAttribute(
      'data-end-reason',
      'proved',
    );
    expect(screen.getByTestId('scoreboard-p1')).toHaveAttribute('data-score', '1');
  });

  it('supports explicit partner placement from ProofChecklist and proof forfeit double-confirm', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));

    // Select unpaired row A in checklist, then click non-adjacent empty cell (0,5)
    const pairButton = within(screen.getByTestId('proof-pair-A')).getAllByRole('button')[0];
    await user.click(pairButton);
    await user.click(screen.getByTestId('cell-0-5'));
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-partner', 'true');
    expect(screen.getByTestId('cell-0-5')).toHaveAttribute('data-color', 'A');

    // Forfeit cancel keeps proof mode; forfeit accept ends round with reason='forfeit'
    await user.click(screen.getByTestId('proof-forfeit-btn'));
    expect(screen.getByTestId('confirm-dialog')).toHaveAttribute(
      'data-confirm-kind',
      'forfeit',
    );
    await user.click(screen.getByTestId('confirm-dialog-cancel'));
    expect(screen.getByTestId('phase-indicator')).toHaveAttribute('data-phase', 'prove');

    await user.click(screen.getByTestId('proof-forfeit-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));
    expect(screen.getByTestId('round-result-modal')).toHaveAttribute(
      'data-end-reason',
      'forfeit',
    );
    expect(screen.getByTestId('scoreboard-p2')).toHaveAttribute('data-score', '1');
  });

  it('deduplicates mobile touch pointerdown + touchstart (both orders) when tapping destination endpoint to complete a 6-cell proof', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    // Turn 1 (P1): A at (0,0)
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    // Turn 2 (P2): A at (0,5) and B at (4,0) -> A is a committed pair at (0,0) & (0,5)
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-5'));
    await user.click(screen.getByTestId('piece-color-B'));
    await user.click(screen.getByTestId('cell-4-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    // Turn 3 (P1): Declare Impossible -> P2 proves
    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));

    const pairA = screen.getByTestId('proof-pair-A');
    const destCell = screen.getByTestId('cell-0-5');
    const boardGrid = screen.getByTestId('board-grid');

    // Step 1..5 along row 0
    for (const c of [0, 1, 2, 3, 4]) {
      await user.click(screen.getByTestId(`cell-0-${c}`));
    }
    expect(pairA).toHaveAttribute('data-length', '5');

    // Order A: pointerDown(touch) -> touchStart -> pointerUp(touch) -> touchEnd -> click
    fireEvent.pointerDown(destCell, { pointerId: 10, pointerType: 'touch' });
    fireEvent.touchStart(destCell, { touches: [{ clientX: 0, clientY: 0 }] });
    fireEvent.pointerUp(window, { pointerId: 10, pointerType: 'touch' });
    fireEvent.touchEnd(boardGrid);
    fireEvent.click(destCell, { detail: 1 });

    expect(pairA).toHaveAttribute('data-length', '6');
    expect(pairA).toHaveAttribute('data-valid', 'true');

    // Clear and verify Reverse Order B: touchStart -> pointerDown(touch) -> touchEnd -> pointerUp(touch) -> click
    await user.click(screen.getByTestId('proof-clear-all-btn'));
    expect(pairA).toHaveAttribute('data-length', '0');

    for (const c of [0, 1, 2, 3, 4]) {
      await user.click(screen.getByTestId(`cell-0-${c}`));
    }
    expect(pairA).toHaveAttribute('data-length', '5');

    fireEvent.touchStart(destCell, { touches: [{ clientX: 0, clientY: 0 }] });
    fireEvent.pointerDown(destCell, { pointerId: 11, pointerType: 'touch' });
    fireEvent.touchEnd(boardGrid);
    fireEvent.pointerUp(window, { pointerId: 11, pointerType: 'touch' });
    fireEvent.click(destCell, { detail: 1 });

    expect(pairA).toHaveAttribute('data-length', '6');
    expect(pairA).toHaveAttribute('data-valid', 'true');
  });

  it('deduplicates mobile touch pointerdown + touchstart (both orders) on explicit partner placement without starting a path', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));

    const pairRowA = screen.getByTestId('proof-pair-A');
    const pairBtnA = within(pairRowA).getAllByRole('button')[0];
    const targetCell = screen.getByTestId('cell-2-5');
    const boardGrid = screen.getByTestId('board-grid');

    // Order A: pointerDown(touch) -> touchStart -> pointerUp -> touchEnd -> click
    await user.click(pairBtnA);
    fireEvent.pointerDown(targetCell, { pointerId: 20, pointerType: 'touch' });
    fireEvent.touchStart(targetCell, { touches: [{ clientX: 0, clientY: 0 }] });
    fireEvent.pointerUp(window, { pointerId: 20, pointerType: 'touch' });
    fireEvent.touchEnd(boardGrid);
    fireEvent.click(targetCell, { detail: 1 });

    expect(targetCell).toHaveAttribute('data-partner', 'true');
    expect(targetCell).toHaveAttribute('data-color', 'A');
    expect(pairRowA).toHaveAttribute('data-length', '0');

    // Clear and verify Reverse Order B: touchStart -> pointerDown(touch) -> touchEnd -> pointerUp -> click
    await user.click(screen.getByTestId('proof-clear-all-btn'));
    await user.click(pairBtnA);

    fireEvent.touchStart(targetCell, { touches: [{ clientX: 0, clientY: 0 }] });
    fireEvent.pointerDown(targetCell, { pointerId: 21, pointerType: 'touch' });
    fireEvent.touchEnd(boardGrid);
    fireEvent.pointerUp(window, { pointerId: 21, pointerType: 'touch' });
    fireEvent.click(targetCell, { detail: 1 });

    expect(targetCell).toHaveAttribute('data-partner', 'true');
    expect(targetCell).toHaveAttribute('data-color', 'A');
    expect(pairRowA).toHaveAttribute('data-length', '0');
  });

  it('keeps drag anchor synced with real path tip when grazing another piece, another path, or a self-revisit cell mid-drag', async () => {
    const user = userEvent.setup();
    render(
      <App
        aiBridge={createMockBridge()}
        rng={() => 0.1}
        initialSettings={{
          mode: 'local',
          format: 'single',
          selectedBoardId: 'classic-7x7',
        }}
      />,
    );

    await user.click(screen.getByTestId('start-game-btn'));

    // Turn 1 (P1): A at (0,0)
    await user.click(screen.getByTestId('piece-color-A'));
    await user.click(screen.getByTestId('cell-0-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    // Turn 2 (P2): B at (2,0) and C at (5,0)
    await user.click(screen.getByTestId('piece-color-B'));
    await user.click(screen.getByTestId('cell-2-0'));
    await user.click(screen.getByTestId('piece-color-C'));
    await user.click(screen.getByTestId('cell-5-0'));
    await user.click(screen.getByTestId('confirm-placement-btn'));

    // Turn 3 (P1): Declare Impossible -> P2 proves
    await user.click(screen.getByTestId('declare-impossible-btn'));
    await user.click(screen.getByTestId('confirm-dialog-accept'));

    // Draw B's proof path occupying (1,2) so we can test grazing another color's path
    for (const [r, c] of [
      [2, 0],
      [2, 1],
      [2, 2],
      [1, 2],
      [1, 3],
      [1, 4],
    ]) {
      await user.click(screen.getByTestId(`cell-${r}-${c}`));
    }
    expect(screen.getByTestId('proof-pair-B')).toHaveAttribute('data-valid', 'true');

    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = (x: number, y: number): Element | null => {
      const c = Math.floor(x / 50);
      const r = Math.floor(y / 50);
      return document.querySelector(`[data-testid="cell-${r}-${c}"]`);
    };

    const moveToCell = (r: number, c: number) => {
      fireEvent.pointerMove(window, {
        pointerId: 30,
        clientX: c * 50 + 25,
        clientY: r * 50 + 25,
      });
    };

    try {
      const pairA = screen.getByTestId('proof-pair-A');

      // Single continuous drag from A(0,0) grazing 3 distinct obstacle classes without lifting
      fireEvent.pointerDown(screen.getByTestId('cell-0-0'), {
        pointerId: 30,
        pointerType: 'mouse',
        button: 0,
      });
      expect(pairA).toHaveAttribute('data-length', '1');

      moveToCell(1, 0);
      expect(pairA).toHaveAttribute('data-length', '2');

      // 1. Graze opponent piece B at (2,0) -> rejected, tip stays (1,0)
      moveToCell(2, 0);
      expect(pairA).toHaveAttribute('data-length', '2');

      // Turn orthogonally from real tip (1,0) to (1,1) -> accepted
      moveToCell(1, 1);
      expect(pairA).toHaveAttribute('data-length', '3');

      // 2. Graze B's proof path at (1,2) -> rejected, tip stays (1,1)
      moveToCell(1, 2);
      expect(pairA).toHaveAttribute('data-length', '3');

      // Turn orthogonally from real tip (1,1) to (0,1) -> accepted
      moveToCell(0, 1);
      expect(pairA).toHaveAttribute('data-length', '4');

      // 3. Graze self-revisit cell (0,0) (already visited, not previous cell (1,1)) -> rejected
      moveToCell(0, 0);
      expect(pairA).toHaveAttribute('data-length', '4');

      // Continue orthogonally from real tip (0,1) to (0,2) -> (0,3) -> 6-cell valid proof
      moveToCell(0, 2);
      expect(pairA).toHaveAttribute('data-length', '5');
      moveToCell(0, 3);
      expect(pairA).toHaveAttribute('data-length', '6');
      expect(pairA).toHaveAttribute('data-valid', 'true');

      fireEvent.pointerUp(window, { pointerId: 30, pointerType: 'mouse' });
    } finally {
      document.elementFromPoint = originalElementFromPoint;
    }
  });
});

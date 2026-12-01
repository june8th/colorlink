import { expect, test } from '@playwright/test';
import { ColorLinkPage, type E2EPlayerId } from './helpers/colorlink';

test.describe('Tier 2 — Confirmation Guards & Virtual-Clock Timer Expiry', () => {
  test('T2-GTT-01: Double-confirm cancel guard on Impossible declaration preserves placement turn', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(false);

    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'place');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 1, c: 0 } },
        { color: 'C', cell: { r: 1, c: 1 } },
      ],
    });
    await expect(app.cellLocator({ r: 1, c: 0 })).toHaveAttribute('data-color', 'B');
    await expect(app.cellLocator({ r: 1, c: 1 })).toHaveAttribute('data-color', 'C');
    app.assertNoRuntimeErrors();
  });

  test('T2-GTT-02: Double-confirm cancel guard on Proof Forfeit preserves drawn proof', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);

    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    expect((await app.drawProofColor('A', pathA, true)).entry.valid).toBe(true);

    await app.forfeitProof(false);

    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'prove');
    expect((await app.getProofEntry('A')).valid).toBe(true);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[firstPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T2-GTT-03: Double-confirm cancel guard on Home leave preserves active game', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });

    await app.homeBtn.click();
    await expect(app.confirmDialog).toBeVisible();
    await app.confirmDialogCancel.click();

    await expect(app.confirmDialog).toBeHidden();
    await expect(app.gameScreen).toBeVisible();
    await expect(app.lobbyScreen).toBeHidden();
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));
    app.assertNoRuntimeErrors();
  });

  test('T2-GTT-04: Placement timer expiry under timer-fast awards opponent +1 pt via virtual clock', async ({
    page,
  }) => {
    await page.clock.install();
    const app = new ColorLinkPage(page);
    await app.goto();

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'fast',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    const initialTimer = await app.getTimerState();
    expect(initialTimer.mode).toBe('countdown');
    expect(initialTimer.seconds).not.toBeNull();

    await page.clock.fastForward(30_000);
    await page.clock.runFor(1_000);

    const midTimer = await app.getTimerState();
    expect(midTimer.seconds ?? 999).toBeLessThan(initialTimer.seconds ?? 90);

    await page.clock.fastForward(65_000);
    await page.clock.runFor(2_000);

    await app.waitForPhase(['round-end', 'match-end']);
    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T2-GTT-05: Proof timer expiry under timer-fast awards Declarer +1 pt via virtual clock', async ({
    page,
  }) => {
    await page.clock.install();
    const app = new ColorLinkPage(page);
    await app.goto();

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'fast',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);

    const proofTimer = await app.getTimerState();
    expect(proofTimer.mode).toBe('countdown');
    expect(proofTimer.seconds ?? 0).toBeGreaterThan(90);
    expect(proofTimer.seconds ?? 999).toBeLessThanOrEqual(150);

    await page.clock.fastForward(152_000);
    await page.clock.runFor(2_000);

    await app.waitForPhase(['round-end', 'match-end']);
    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });
});

test.describe('Tier 2 — Mobile Touch Drag Without Scroll Hijack', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('T2-GTT-06: Mobile vertical touch drag draws proof cleanly with touch-action none and zero scroll hijack', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);

    const touchAction = await page.evaluate(() => {
      const grid = document.querySelector('[data-testid="board-grid"]');
      const cell = document.querySelector('[data-testid="cell-0-0"]');
      return {
        grid: grid ? window.getComputedStyle(grid).touchAction : '',
        cell: cell ? window.getComputedStyle(cell).touchAction : '',
      };
    });
    expect(touchAction.grid === 'none' || touchAction.cell === 'none').toBe(true);

    const verticalPath = [0, 1, 2, 3, 4, 5].map((r) => ({ r, c: 0 }));
    const { entry, scrollDelta } = await app.drawProofColor('A', verticalPath, true, {
      useTouch: true,
      useCdpTouch: true,
      allowClickFallback: false,
    });

    expect(scrollDelta).toBeLessThanOrEqual(2);
    expect(entry.length).toBe(6);
    expect(entry.valid).toBe(true);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[firstPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });
});

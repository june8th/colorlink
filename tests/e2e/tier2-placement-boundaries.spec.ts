import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  POOL_COLORS,
  findEmptyCells,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 2 — Placement Boundaries & Exhaustion Rules', () => {
  test('T2-PLC-01: Same-color double placement is rejected on Turn 2+', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });

    await app.stagePiece('B', { r: 1, c: 0 });
    const colorBBtn = app.pieceColorLocator('B');
    if (await colorBBtn.isEnabled()) {
      await colorBBtn.click();
    }
    await app.cellLocator({ r: 1, c: 1 }).click();

    const stagedBCount = await page
      .locator('[data-testid^="cell-"][data-staged="true"][data-color="B"]')
      .count();
    expect(stagedBCount).toBeLessThanOrEqual(1);
    await expect(app.confirmPlacementBtn).toBeDisabled();

    // Staging a distinct second color unlocks confirmation
    await app.stagePiece('C', { r: 1, c: 2 });
    await expect(app.confirmPlacementBtn).toBeEnabled();
    await app.confirmPlacement();
    app.assertNoRuntimeErrors();
  });

  test('T2-PLC-02: Placement on wall cells is rejected', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'donut',
    });

    const grid = await app.readGrid();
    expect(grid.wallCells.length).toBeGreaterThan(0);
    const wall = grid.wallCells[0];

    await app.selectColor('A');
    await app.cellLocator(wall).click();

    await expect(app.cellLocator(wall)).toHaveAttribute('data-cell-type', 'wall');
    await expect(app.cellLocator(wall)).not.toHaveAttribute('data-staged', 'true');
    await expect(app.pieceColorLocator('A')).toHaveAttribute('data-remaining', '2');
    await expect(app.confirmPlacementBtn).toBeDisabled();
    app.assertNoRuntimeErrors();
  });

  test('T2-PLC-03: Placement on occupied player and fixed X/Y cells is rejected', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'campaign-r1',
    });

    const grid = await app.readGrid();
    const fixedX = grid.piecesByColor['X']?.[0];
    expect(fixedX).toBeDefined();
    const emptyCell = findEmptyCells(grid, 1)[0];

    await app.playOpeningTurn({ color: 'A', cell: emptyCell });

    await app.selectColor('B');
    if (fixedX) {
      await app.cellLocator(fixedX).click();
      await expect(app.cellLocator(fixedX)).toHaveAttribute('data-cell-type', 'piece');
      await expect(app.cellLocator(fixedX)).toHaveAttribute('data-color', 'X');
      await expect(app.cellLocator(fixedX)).toHaveAttribute('data-fixed', 'true');
      await expect(app.cellLocator(fixedX)).not.toHaveAttribute('data-staged', 'true');
    }

    await app.cellLocator(emptyCell).click();
    await expect(app.cellLocator(emptyCell)).toHaveAttribute('data-cell-type', 'piece');
    await expect(app.cellLocator(emptyCell)).toHaveAttribute('data-color', 'A');
    await expect(app.cellLocator(emptyCell)).toHaveAttribute('data-fixed', 'false');
    await expect(app.cellLocator(emptyCell)).not.toHaveAttribute('data-staged', 'true');

    await expect(app.pieceColorLocator('B')).toHaveAttribute('data-remaining', '2');
    await expect(app.confirmPlacementBtn).toBeDisabled();
    app.assertNoRuntimeErrors();
  });

  test('T2-PLC-04: Turn 1 rejects Impossible declaration and enforces at most 1 piece', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await expect(app.declareImpossibleBtn).toBeDisabled();

    await app.stagePiece('A', { r: 0, c: 0 });
    await app.selectColor('B');
    await app.cellLocator({ r: 0, c: 1 }).click();

    await app.confirmPlacement();

    const placedCount = await app.countNonFixedPieces();
    expect(placedCount).toBe(1);
    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'place');
    app.assertNoRuntimeErrors();
  });

  test('T2-PLC-05: Turn 2 immediate Impossible declaration after Turn 1 single piece', async ({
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
    await expect(app.declareImpossibleBtn).toBeEnabled();

    await app.declareImpossible(true);
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));

    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    const { entry } = await app.drawProofColor('A', pathA, true);
    expect(entry.valid).toBe(true);
    expect(entry.length).toBe(6);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[firstPlayer]).toBe(1);
    expect(scores[secondPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T2-PLC-06: Forced Impossible when fewer than 2 pool colors remain after 27 pieces', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'campaign-r4',
    });

    const initialGrid = await app.readGrid();
    const cells = findEmptyCells(initialGrid, 27);
    expect(cells.length).toBe(27);

    // Turn 1: A (1 piece; A:1)
    await app.playOpeningTurn({ color: POOL_COLORS[0], cell: cells[0] });

    // Turns 2..14: (A,B), (B,C), ..., (M,N) => 27 pieces placed, A..M=0, N=1
    let idx = 1;
    for (let i = 0; i < POOL_COLORS.length - 1; i += 1) {
      await app.playStandardTurn({
        moves: [
          { color: POOL_COLORS[i], cell: cells[idx] },
          { color: POOL_COLORS[i + 1], cell: cells[idx + 1] },
        ],
      });
      idx += 2;
    }

    expect(await app.countNonFixedPieces()).toBe(27);
    for (let i = 0; i < POOL_COLORS.length - 1; i += 1) {
      await expect(app.pieceColorLocator(POOL_COLORS[i])).toHaveAttribute('data-remaining', '0');
    }
    await expect(app.pieceColorLocator('N')).toHaveAttribute('data-remaining', '1');
    await expect(app.confirmPlacementBtn).toBeDisabled();

    // Only 1 color remains so a 2-color placement is impossible; declaring Impossible works cleanly
    await expect(app.declareImpossibleBtn).toBeEnabled();
    await app.declareImpossible(true);
    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'prove');
    app.assertNoRuntimeErrors();
  });
});

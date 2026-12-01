import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  POOL_COLORS,
  findEmptyCells,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 1 — Placement Turns, Shared 28-Piece Pool & Move Log', () => {
  test('T1-PLC-01: Opening Turn (Turn 1) places exactly 1 piece and switches active player', async ({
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

    await expect(app.confirmPlacementBtn).toBeDisabled();

    await app.stagePiece('A', { r: 0, c: 0 });
    await expect(app.confirmPlacementBtn).toBeEnabled();
    await app.confirmPlacement();

    const cell = app.cellLocator({ r: 0, c: 0 });
    await expect(cell).toHaveAttribute('data-cell-type', 'piece');
    await expect(cell).toHaveAttribute('data-color', 'A');
    await expect(cell).toHaveAttribute('data-fixed', 'false');
    await expect(cell).not.toHaveAttribute('data-staged', 'true');
    await expect(app.pieceColorLocator('A')).toHaveAttribute('data-remaining', '1');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));
    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'place');
    app.assertNoRuntimeErrors();
  });

  test('T1-PLC-02: Standard Turn (Turn 2+) requires 2 pieces of strictly different colors', async ({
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

    await app.stagePiece('B', { r: 0, c: 1 });
    await expect(app.confirmPlacementBtn).toBeDisabled();

    await app.stagePiece('C', { r: 0, c: 2 });
    await expect(app.confirmPlacementBtn).toBeEnabled();
    await app.confirmPlacement();

    await expect(app.cellLocator({ r: 0, c: 1 })).toHaveAttribute('data-color', 'B');
    await expect(app.cellLocator({ r: 0, c: 1 })).not.toHaveAttribute('data-staged', 'true');
    await expect(app.cellLocator({ r: 0, c: 2 })).toHaveAttribute('data-color', 'C');
    await expect(app.cellLocator({ r: 0, c: 2 })).not.toHaveAttribute('data-staged', 'true');
    await expect(app.pieceColorLocator('B')).toHaveAttribute('data-remaining', '1');
    await expect(app.pieceColorLocator('C')).toHaveAttribute('data-remaining', '1');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));
    app.assertNoRuntimeErrors();
  });

  test('T1-PLC-03: Shared 28-piece pool dual encoding and shared color exhaustion', async ({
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

    for (const color of POOL_COLORS) {
      const btn = app.pieceColorLocator(color);
      await expect(btn).toBeVisible();
      await expect(btn).toHaveAttribute('data-remaining', '2');
      await expect(btn).toContainText(color);
    }

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await expect(app.pieceColorLocator('A')).toHaveAttribute('data-remaining', '1');

    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: { r: 0, c: 5 } },
        { color: 'B', cell: { r: 1, c: 0 } },
      ],
    });

    const colorABtn = app.pieceColorLocator('A');
    await expect(colorABtn).toHaveAttribute('data-remaining', '0');
    if (await colorABtn.isEnabled()) {
      await colorABtn.click();
      await expect(colorABtn).not.toHaveAttribute('data-selected', 'true');
    } else {
      await expect(colorABtn).toBeDisabled();
    }
    app.assertNoRuntimeErrors();
  });

  test('T1-PLC-04: Clear staged pieces resets staging without mutating board or turn', async ({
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

    await app.stagePiece('B', { r: 1, c: 1 });
    await app.stagePiece('C', { r: 1, c: 2 });
    await app.clearStaged();

    await expect(app.cellLocator({ r: 1, c: 1 })).toHaveAttribute('data-cell-type', 'empty');
    await expect(app.cellLocator({ r: 1, c: 1 })).not.toHaveAttribute('data-staged', 'true');
    await expect(app.cellLocator({ r: 1, c: 2 })).toHaveAttribute('data-cell-type', 'empty');
    await expect(app.cellLocator({ r: 1, c: 2 })).not.toHaveAttribute('data-staged', 'true');
    await expect(app.pieceColorLocator('B')).toHaveAttribute('data-remaining', '2');
    await expect(app.pieceColorLocator('C')).toHaveAttribute('data-remaining', '2');
    await expect(app.confirmPlacementBtn).toBeDisabled();
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await app.playStandardTurn({
      moves: [
        { color: 'D', cell: { r: 2, c: 2 } },
        { color: 'E', cell: { r: 2, c: 3 } },
      ],
    });
    await expect(app.cellLocator({ r: 2, c: 2 })).toHaveAttribute('data-color', 'D');
    await expect(app.cellLocator({ r: 2, c: 3 })).toHaveAttribute('data-color', 'E');
    app.assertNoRuntimeErrors();
  });

  test('T1-PLC-05: Bluffing and area-overflow placements are legal during Placement Phase', async ({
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

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 0, c: 1 } },
        { color: 'C', cell: { r: 0, c: 2 } },
      ],
    });
    await app.playStandardTurn({
      moves: [
        { color: 'D', cell: { r: 0, c: 3 } },
        { color: 'E', cell: { r: 0, c: 4 } },
      ],
    });
    await app.playStandardTurn({
      moves: [
        { color: 'F', cell: { r: 0, c: 5 } },
        { color: 'G', cell: { r: 0, c: 6 } },
      ],
    });
    await app.playStandardTurn({
      moves: [
        { color: 'H', cell: { r: 1, c: 0 } },
        { color: 'I', cell: { r: 1, c: 1 } },
      ],
    });

    const grid = await app.readGrid();
    for (const c of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) {
      expect(grid.piecesByColor[c]?.length, `Color ${c} should be on board`).toBe(1);
    }
    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'place');
    await expect(app.declareImpossibleBtn).toBeEnabled();
    app.assertNoRuntimeErrors();
  });

  test('T1-PLC-06: Move log records committed turns chronologically', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    expect(await app.getMoveLogCount()).toBe(0);

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    expect(await app.getMoveLogCount()).toBe(1);
    await expect(app.moveLogList).toContainText('A');

    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 1, c: 1 } },
        { color: 'C', cell: { r: 2, c: 2 } },
      ],
    });
    expect(await app.getMoveLogCount()).toBe(2);
    await expect(app.moveLogList).toContainText('B');
    await expect(app.moveLogList).toContainText('C');
    app.assertNoRuntimeErrors();
  });

  test('T1-PLC-07: Pre-placed fixed pieces render with data-fixed and stay separate from A-N pool', async ({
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
    const fixedX = grid.piecesByColor['X']?.filter((c) => c.fixed) ?? [];
    const fixedY = grid.piecesByColor['Y']?.filter((c) => c.fixed) ?? [];
    expect(fixedX.length).toBe(2);
    expect(fixedY.length).toBe(2);

    await expect(page.getByTestId('piece-color-X')).toHaveCount(0);
    await expect(page.getByTestId('piece-color-Y')).toHaveCount(0);

    const empty = findEmptyCells(grid, 1)[0];
    await app.playOpeningTurn({ color: 'A', cell: empty });

    for (const fx of [...fixedX, ...fixedY]) {
      await expect(app.cellLocator(fx)).toHaveAttribute('data-fixed', 'true');
      await expect(app.cellLocator(fx)).toHaveAttribute('data-color', fx.color ?? '');
    }
    app.assertNoRuntimeErrors();
  });
});

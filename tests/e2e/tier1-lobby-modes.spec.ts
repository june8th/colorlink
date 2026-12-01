import { expect, test } from '@playwright/test';
import {
  CAMPAIGN_BOARD_IDS,
  ColorLinkPage,
  TACTICAL_BOARD_IDS,
} from './helpers/colorlink';

test.describe('Tier 1 — Lobby, Play Modes, Formats, Timers & Board Presets', () => {
  test('T1-LOB-01: Lobby renders with Korean default locale and Unlimited timer selected by default', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();

    await expect(app.lobbyScreen).toBeVisible();
    await expect(app.gameScreen).toBeHidden();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');

    expect(await app.isControlSelected(app.timerUnlimited)).toBe(true);
    expect(await app.isControlSelected(app.timerFast)).toBe(false);
    expect(await app.isControlSelected(app.timerOfficial)).toBe(false);

    await expect(app.modeAi).toBeVisible();
    await expect(app.modeLocal).toBeVisible();
    await expect(app.formatBo5).toBeVisible();
    await expect(app.formatSingle).toBeVisible();
    await expect(app.startGameBtn).toBeEnabled();
    await expect(app.rulesBtn).toBeVisible();
    await expect(app.muteToggle).toBeVisible();

    await app.startGame();
    await expect(app.timerDisplay).toHaveAttribute('data-mode', 'unlimited');
    app.assertNoRuntimeErrors();
  });

  test('T1-LOB-02: Play mode switching between AI difficulties and Local 2P', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();

    await app.modeAi.click();
    for (const diff of ['easy', 'normal', 'hard'] as const) {
      const btn = page.getByTestId(`difficulty-${diff}`);
      await expect(btn).toBeVisible();
      await expect(btn).toBeEnabled();
      await btn.click();
    }

    await app.modeLocal.click();
    const easyBtn = page.getByTestId('difficulty-easy');
    const easyVisible = await easyBtn.isVisible();
    if (easyVisible) {
      await expect(easyBtn).toBeDisabled();
    } else {
      await expect(easyBtn).toBeHidden();
    }

    await app.startGame({
      mode: 'ai',
      difficulty: 'hard',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await expect(app.boardGrid).toHaveAttribute('data-width', '7');
    await expect(app.boardGrid).toHaveAttribute('data-height', '7');
    app.assertNoRuntimeErrors();
  });

  test('T1-LOB-03: Match format selection between Best-of-5 Campaign and Single Round', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();

    await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });

    expect(await app.getRoundNumber()).toBe(1);
    const bo5Grid = await app.readGrid();
    expect(bo5Grid.width).toBe(9);
    expect(bo5Grid.height).toBe(9);
    expect(bo5Grid.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));

    await app.clickHome(true);

    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    const singleGrid = await app.readGrid();
    expect(singleGrid.width).toBe(7);
    expect(singleGrid.height).toBe(7);
    expect(singleGrid.wallCells.length).toBe(0);
    expect(singleGrid.fixedColors.length).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T1-LOB-04: Timer preset selection (Unlimited, Fast 90s/150s, Official 180s/300s)', async ({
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
    const unlimitedState = await app.getTimerState();
    expect(unlimitedState.mode).toBe('unlimited');
    expect(unlimitedState.text.length).toBeGreaterThan(0);

    await app.clickHome(true);
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'fast',
      boardId: 'classic-7x7',
    });
    const fastState = await app.getTimerState();
    expect(fastState.mode).toBe('countdown');
    expect(fastState.seconds).not.toBeNull();
    expect(fastState.seconds ?? 0).toBeGreaterThanOrEqual(80);
    expect(fastState.seconds ?? 0).toBeLessThanOrEqual(90);

    await app.clickHome(true);
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'official',
      boardId: 'classic-7x7',
    });
    const officialState = await app.getTimerState();
    expect(officialState.mode).toBe('countdown');
    expect(officialState.seconds).not.toBeNull();
    expect(officialState.seconds ?? 0).toBeGreaterThanOrEqual(170);
    expect(officialState.seconds ?? 0).toBeLessThanOrEqual(180);
    app.assertNoRuntimeErrors();
  });

  test('T1-LOB-05: All 5 Campaign board presets are selectable and load valid boards', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    for (const boardId of CAMPAIGN_BOARD_IDS) {
      await app.startGame({
        mode: 'local',
        format: 'single',
        timerPreset: 'unlimited',
        boardId,
      });

      const grid = await app.readGrid();
      expect(grid.width, `${boardId} width`).toBeGreaterThanOrEqual(7);
      expect(grid.height, `${boardId} height`).toBeGreaterThanOrEqual(7);
      expect(grid.emptyCells.length, `${boardId} empty cells`).toBeGreaterThan(0);

      if (boardId === 'campaign-r1') {
        expect(grid.piecesByColor['X']?.filter((c) => c.fixed).length).toBe(2);
        expect(grid.piecesByColor['Y']?.filter((c) => c.fixed).length).toBe(2);
      } else if (boardId === 'campaign-r2') {
        expect(grid.wallCells.length).toBeGreaterThan(0);
      } else if (boardId === 'campaign-r4') {
        expect(grid.fixedColors.length).toBe(0);
        expect(grid.wallCells.length).toBe(0);
      }

      await app.clickHome(true);
    }

    app.assertNoRuntimeErrors();
  });

  test('T1-LOB-06: All 10 Tactical board presets are selectable and load valid boards', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    const shapedIds = new Set(['donut', 'four-rooms', 'h-shape', 'heart', 'hourglass']);

    for (const boardId of TACTICAL_BOARD_IDS) {
      await app.startGame({
        mode: 'local',
        format: 'single',
        timerPreset: 'unlimited',
        boardId,
      });

      const grid = await app.readGrid();
      expect(grid.emptyCells.length, `${boardId} playable cells`).toBeGreaterThanOrEqual(18);

      if (boardId === 'classic-7x7') {
        expect(grid.width).toBe(7);
        expect(grid.height).toBe(7);
        expect(grid.emptyCells.length).toBe(49);
        expect(grid.wallCells.length).toBe(0);
      } else if (shapedIds.has(boardId)) {
        expect(grid.wallCells.length, `${boardId} walls`).toBeGreaterThan(0);
      }

      await app.clickHome(true);
    }

    app.assertNoRuntimeErrors();
  });

  test('T1-LOB-07: Lobby-to-game transition and confirmed Home return reset game cleanly', async ({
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

    await expect(app.gameScreen).toBeVisible();
    await expect(app.lobbyScreen).toBeHidden();

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    expect(await app.countNonFixedPieces()).toBe(1);

    await app.homeBtn.click();
    await expect(app.confirmDialog).toBeVisible();
    await app.confirmDialogAccept.click();

    await expect(app.lobbyScreen).toBeVisible();
    await expect(app.gameScreen).toBeHidden();

    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    expect(await app.countNonFixedPieces()).toBe(0);
    app.assertNoRuntimeErrors();
  });
});

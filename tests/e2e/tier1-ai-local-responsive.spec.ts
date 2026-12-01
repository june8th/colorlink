import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  POOL_COLORS,
  findEmptyCells,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 1 — AI Opponent, Local 2P Pass-and-Play & Responsive Layout', () => {
  test('T1-AIR-01: AI opponent (Easy) executes legal placement turns via Web Worker', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'ai',
      difficulty: 'easy',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    const initialSync = await app.waitForHumanOrResolution(15_000);
    expect(initialSync.phase).toBe('place');
    expect(initialSync.activePlayer).toBe(0);

    const beforeHumanCount = await app.countNonFixedPieces();
    const expectedAfterHuman = beforeHumanCount + (beforeHumanCount === 0 ? 1 : 2);
    const logBefore = await app.getMoveLogCount();

    if (beforeHumanCount === 0) {
      await app.playOpeningTurn({ ensureProvable: true });
    } else {
      await app.playStandardTurn({ ensureProvable: true });
    }

    const postAiSync = await app.waitForHumanOrResolution(15_000);
    expect(postAiSync.phase).toBe('place');
    expect(postAiSync.activePlayer).toBe(0);

    const afterAiCount = await app.countNonFixedPieces();
    expect(afterAiCount).toBe(expectedAfterHuman + 2);
    expect(await app.getMoveLogCount()).toBeGreaterThanOrEqual(logBefore + 2);

    let totalRemaining = 0;
    for (const c of POOL_COLORS) {
      totalRemaining += await app.getPoolRemaining(c);
    }
    expect(totalRemaining).toBe(28 - afterAiCount);
    app.assertNoRuntimeErrors();
  });

  test('T1-AIR-02: AI opponent (Normal and Hard) completes legal turn exchanges cleanly', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    for (const difficulty of ['normal', 'hard'] as const) {
      await app.startGame({
        mode: 'ai',
        difficulty,
        format: 'single',
        timerPreset: 'unlimited',
        boardId: 'classic-7x7',
      });

      const ready = await app.waitForHumanOrResolution(15_000);
      expect(ready.phase).toBe('place');

      const placedBefore = await app.countNonFixedPieces();
      const expectedAfterHuman = placedBefore + (placedBefore === 0 ? 1 : 2);
      if (placedBefore === 0) {
        await app.playOpeningTurn({ ensureProvable: true });
      } else {
        await app.playStandardTurn({ ensureProvable: true });
      }

      const afterAi = await app.waitForHumanOrResolution(20_000);
      expect(['place', 'prove', 'round-end', 'match-end']).toContain(afterAi.phase);
      if (afterAi.phase === 'place') {
        expect(await app.countNonFixedPieces()).toBe(expectedAfterHuman + 2);
      }

      await app.clickHome(true);
    }

    app.assertNoRuntimeErrors();
  });

  test('T1-AIR-03: AI proves a solvable board automatically when Player challenges', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'ai',
      difficulty: 'normal',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    const ready = await app.waitForHumanOrResolution(15_000);
    expect(ready.phase).toBe('place');

    if ((await app.countNonFixedPieces()) === 0) {
      await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
      const next = await app.waitForHumanOrResolution(15_000);
      expect(next.phase).toBe('place');
    }

    await app.declareImpossible(true, { allowImmediateResolution: true });
    await app.waitForPhase(['round-end', 'match-end'], 20_000);

    const scores = await app.getScores();
    expect(scores[1]).toBe(1);
    expect(scores[0]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T1-AIR-04: AI handles provably impossible board cleanly by calling Impossible or forfeiting', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'ai',
      difficulty: 'easy',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    let expectedWinner: E2EPlayerId | null = null;

    for (let step = 0; step < 8; step += 1) {
      const sync = await app.waitForHumanOrResolution(20_000);
      if (sync.phase === 'round-end' || sync.phase === 'match-end') {
        break;
      }

      if (sync.phase === 'prove') {
        // Branch A: AI detected impossibility and challenged Human
        expectedWinner = 1;
        await app.forfeitProof(true);
        break;
      }

      const grid = await app.readGrid();
      const activeColorCount = Object.keys(grid.piecesByColor).length;
      const nonFixed = await app.countNonFixedPieces();

      if (activeColorCount >= 9 && nonFixed > 0) {
        // Branch B: 9+ colors on 49-cell 7x7 => mathematically impossible (9*6=54 > 49)
        expectedWinner = 0;
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
        break;
      }

      const available = await app.getAvailablePoolColors();
      const freshColors = available.filter((c) => !grid.piecesByColor[c]);
      const pickPool = Array.from(new Set([...freshColors, ...available]));
      expect(pickPool.length).toBeGreaterThanOrEqual(2);
      const empties = findEmptyCells(grid, 2);

      if (nonFixed === 0) {
        await app.playOpeningTurn({ color: pickPool[0], cell: empties[0] });
      } else {
        await app.playStandardTurn({
          moves: [
            { color: pickPool[0], cell: empties[0] },
            { color: pickPool[1], cell: empties[1] },
          ],
        });
      }
    }

    const finalPhase = await app.waitForPhase(['round-end', 'match-end'], 20_000);
    expect(['round-end', 'match-end']).toContain(finalPhase);
    const scores = await app.getScores();
    expect(scores[0] + scores[1]).toBe(1);
    expect(expectedWinner).not.toBeNull();
    if (expectedWinner !== null) {
      expect(scores[expectedWinner]).toBe(1);
    }
    app.assertNoRuntimeErrors();
  });

  test('T1-AIR-05: Local 2-Player pass-and-play alternates turns and completes full round', async ({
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
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 2, c: 0 } },
        { color: 'C', cell: { r: 4, c: 0 } },
      ],
    });
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));

    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: { r: 0, c: 5 } },
        { color: 'B', cell: { r: 2, c: 5 } },
      ],
    });
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await app.declareImpossible(true);
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));

    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    const pathB = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 2, c }));
    const pathC = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 4, c }));

    expect((await app.drawProofColor('A', pathA, false)).entry.valid).toBe(true);
    expect((await app.drawProofColor('B', pathB, false)).entry.valid).toBe(true);
    expect((await app.drawProofColor('C', pathC, true)).entry.valid).toBe(true);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[firstPlayer]).toBe(1);
    expect(scores[secondPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T1-AIR-06: Responsive Desktop (1280x800) and Mobile (390x844) layout integrity', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);

    for (const vp of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await app.goto();
      await app.assertNoHorizontalOverflow();

      await app.startGame({
        mode: 'local',
        format: 'single',
        timerPreset: 'unlimited',
        boardId: 'classic-7x7',
      });
      await app.assertNoHorizontalOverflow();

      const boardBox = await app.boardGrid.boundingBox();
      expect(boardBox).not.toBeNull();
      if (boardBox) {
        expect(boardBox.x).toBeGreaterThanOrEqual(-1);
        expect(boardBox.x + boardBox.width).toBeLessThanOrEqual(vp.width + 2);
      }

      const cellBox = await app.cellLocator({ r: 0, c: 0 }).boundingBox();
      expect(cellBox).not.toBeNull();
      if (cellBox) {
        expect(cellBox.width).toBeGreaterThanOrEqual(24);
        expect(cellBox.height).toBeGreaterThanOrEqual(24);
      }

      await expect(app.pieceColorLocator('A')).toBeVisible();
      await expect(app.confirmPlacementBtn).toBeVisible();
      await expect(app.declareImpossibleBtn).toBeVisible();

      await app.openRules();
      await app.assertNoHorizontalOverflow();
      await app.closeRules();
    }

    app.assertNoRuntimeErrors();
  });
});

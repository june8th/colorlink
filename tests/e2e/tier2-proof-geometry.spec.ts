import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  findStraightEmptyRun,
  findWallAdjacentEmpty,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 2 — Proof Geometry, Path Boundaries & Validation Invariants', () => {
  test('T2-GEO-01: Adjacent same-color pair rejects direct 2-cell link and accepts 6-cell detour', async ({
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
    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: { r: 0, c: 1 } },
        { color: 'B', cell: { r: 5, c: 0 } },
      ],
    });
    await app.declareImpossible(true);

    const pathB = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 5, c }));
    expect((await app.drawProofColor('B', pathB, true)).entry.valid).toBe(true);

    const directA = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
    ];
    await app.drawProofColor('A', directA, false);
    const shortA = await app.getProofEntry('A');
    expect(shortA.valid).toBe(false);
    expect(shortA.length).toBeLessThan(6);
    await app.assertInvalidProofRejected();

    const detourA = [
      { r: 0, c: 0 },
      { r: 1, c: 0 },
      { r: 2, c: 0 },
      { r: 2, c: 1 },
      { r: 1, c: 1 },
      { r: 0, c: 1 },
    ];
    const validA = await app.drawProofColor('A', detourA, false);
    expect(validA.entry.valid).toBe(true);
    expect(validA.entry.length).toBe(6);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-02: Exact length boundary rejects 5-cell path and accepts 6-cell path', async ({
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

    const path5 = [0, 1, 2, 3, 4].map((c) => ({ r: 0, c }));
    const res5 = await app.drawProofColor('A', path5, true);
    expect(res5.entry.length).toBe(5);
    expect(res5.entry.valid).toBe(false);
    await app.assertInvalidProofRejected();

    await app.clearAllProofPaths();
    const path6 = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    const res6 = await app.drawProofColor('A', path6, true);
    expect(res6.entry.length).toBe(6);
    expect(res6.entry.valid).toBe(true);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[firstPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-03: Self-adjacent 3x2 U-turn path is accepted', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.playOpeningTurn({ color: 'A', cell: { r: 1, c: 1 } });
    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: { r: 1, c: 2 } },
        { color: 'B', cell: { r: 5, c: 0 } },
      ],
    });
    await app.declareImpossible(true);

    const uTurnA = [
      { r: 1, c: 1 },
      { r: 2, c: 1 },
      { r: 3, c: 1 },
      { r: 3, c: 2 },
      { r: 2, c: 2 },
      { r: 1, c: 2 },
    ];
    const pathB = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 5, c }));

    const resA = await app.drawProofColor('A', uTurnA, false);
    const resB = await app.drawProofColor('B', pathB, true);
    expect(resA.entry).toEqual({ color: 'A', valid: true, length: 6 });
    expect(resB.entry).toEqual({ color: 'B', valid: true, length: 6 });

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[secondPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-04: Unused empty cells are allowed in a valid proof', async ({ page }) => {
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

    const gridBeforeSubmit = await app.readGrid();
    const untouchedEmpty = gridBeforeSubmit.flat.filter(
      (c) => c.type === 'empty' && c.pathColor === null,
    );
    expect(untouchedEmpty.length).toBe(43);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[firstPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-05: Path traversal through wall cell is rejected', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'donut',
    });

    const grid = await app.readGrid();
    const adj = findWallAdjacentEmpty(grid);
    expect(adj).not.toBeNull();
    if (!adj) return;

    await app.playOpeningTurn({ color: 'A', cell: adj.emptyCell });
    await app.declareImpossible(true);

    const pairA = app.proofPairLocator('A');
    if (await pairA.isVisible()) {
      await pairA.click().catch(() => undefined);
    }
    const dragCoords = adj.beyondCell
      ? [adj.emptyCell, adj.wallCell, adj.beyondCell]
      : [adj.emptyCell, adj.wallCell];
    await app.dragPath(dragCoords);

    await expect(app.cellLocator(adj.wallCell)).toHaveAttribute('data-cell-type', 'wall');
    const wallPathColor = (await app.cellLocator(adj.wallCell).getAttribute('data-path-color')) ?? '';
    expect(wallPathColor).toBe('');
    const entryA = await app.getProofEntry('A');
    expect(entryA.valid).toBe(false);
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-06: Diagonal step is rejected during path drawing', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);

    const pairA = app.proofPairLocator('A');
    if (await pairA.isVisible()) {
      await pairA.click().catch(() => undefined);
    }
    const c00 = await app.getCellCenter({ r: 0, c: 0 });
    const c11 = await app.getCellCenter({ r: 1, c: 1 });
    await page.mouse.move(c00.x, c00.y);
    await page.mouse.down();
    await page.mouse.move(c11.x, c11.y, { steps: 1 });
    await page.mouse.up();

    const diagCoords = [0, 1, 2, 3, 4, 5].map((i) => ({ r: i, c: i }));
    await app.clickPath(diagCoords);

    expect((await app.cellLocator({ r: 0, c: 1 }).getAttribute('data-path-color')) ?? '').toBe('');
    expect((await app.cellLocator({ r: 1, c: 0 }).getAttribute('data-path-color')) ?? '').toBe('');
    expect((await app.cellLocator({ r: 1, c: 1 }).getAttribute('data-path-color')) ?? '').toBe('');
    const entryA = await app.getProofEntry('A');
    expect(entryA.valid).toBe(false);
    expect(entryA.length).toBeLessThanOrEqual(1);
    await app.assertInvalidProofRejected();
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-07: Path crossing / overlap and self-revisiting loop are rejected', async ({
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

    await app.playOpeningTurn({ color: 'A', cell: { r: 2, c: 0 } });
    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: { r: 2, c: 5 } },
        { color: 'B', cell: { r: 0, c: 2 } },
      ],
    });
    await app.declareImpossible(true);

    // Sub-case A: Crossing A's row-2 path with B's col-2 path at (2,2)
    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 2, c }));
    expect((await app.drawProofColor('A', pathA, false)).entry.valid).toBe(true);

    const pairB = app.proofPairLocator('B');
    if (await pairB.isVisible()) {
      await pairB.click().catch(() => undefined);
    }
    const crossingB = [0, 1, 2, 3, 4, 5].map((r) => ({ r, c: 2 }));
    await app.dragPath(crossingB);
    const entryAAfterCross = await app.getProofEntry('A');
    const entryBAfterCross = await app.getProofEntry('B');
    expect(entryAAfterCross.valid && entryBAfterCross.valid).toBe(false);
    await app.assertInvalidProofRejected();

    // Sub-case B: Self-revisiting loop attempting to inflate B's length to 6
    await app.clearAllProofPaths();
    if (await pairB.isVisible()) {
      await pairB.click().catch(() => undefined);
    }
    const selfLoopB = [
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 1, c: 3 },
      { r: 1, c: 2 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
    ];
    await app.dragPath(selfLoopB);
    const entryB = await app.getProofEntry('B');
    expect(entryB.valid).toBe(false);
    expect(entryB.length).toBeLessThanOrEqual(4);
    await app.assertInvalidProofRejected();
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-08: Path through another piece is rejected', async ({ page }) => {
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
        { color: 'C', cell: { r: 6, c: 0 } },
      ],
    });
    await app.declareImpossible(true);

    const pairA = app.proofPairLocator('A');
    if (await pairA.isVisible()) {
      await pairA.click().catch(() => undefined);
    }
    const blockedDragA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    await app.dragPath(blockedDragA);

    await expect(app.cellLocator({ r: 0, c: 1 })).toHaveAttribute('data-cell-type', 'piece');
    await expect(app.cellLocator({ r: 0, c: 1 })).toHaveAttribute('data-color', 'B');
    const entryA = await app.getProofEntry('A');
    expect(entryA.valid).toBe(false);
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-09: Forgetting pre-placed fixed X and Y pairs is rejected', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'campaign-r1',
    });

    const grid = await app.readGrid();
    const run6 =
      findStraightEmptyRun(grid, 6, 'horizontal') ?? findStraightEmptyRun(grid, 6, 'vertical');
    expect(run6).not.toBeNull();
    if (!run6) return;

    await app.playOpeningTurn({ color: 'A', cell: run6[0] });
    await app.declareImpossible(true);

    const resA = await app.drawProofColor('A', run6, true);
    expect(resA.entry.valid).toBe(true);

    expect((await app.getProofEntry('X')).valid).toBe(false);
    expect((await app.getProofEntry('Y')).valid).toBe(false);
    await app.assertInvalidProofRejected();
    app.assertNoRuntimeErrors();
  });

  test('T2-GEO-10: Locked pieces are immovable in Proof Mode and invalid submission allows fix-and-resubmit', async ({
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
    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: { r: 0, c: 5 } },
        { color: 'B', cell: { r: 2, c: 0 } },
      ],
    });
    await app.declareImpossible(true);

    // Clicking pre-existing pieces or Clear All must not remove locked pieces
    await app.cellLocator({ r: 0, c: 0 }).click();
    await app.cellLocator({ r: 2, c: 0 }).click();
    await app.clearAllProofPaths();

    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-cell-type', 'piece');
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.cellLocator({ r: 0, c: 5 })).toHaveAttribute('data-cell-type', 'piece');
    await expect(app.cellLocator({ r: 0, c: 5 })).toHaveAttribute('data-color', 'A');
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-cell-type', 'piece');
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-color', 'B');

    // Submit incomplete proof (only A drawn, B missing) -> non-fatal rejection
    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    expect((await app.drawProofColor('A', pathA, false)).entry.valid).toBe(true);
    await app.assertInvalidProofRejected();

    // Fix B and resubmit -> succeeds!
    const pathB = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 2, c }));
    expect((await app.drawProofColor('B', pathB, true)).entry.valid).toBe(true);
    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });
});

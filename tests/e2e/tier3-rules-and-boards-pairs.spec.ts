import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  MIN_PATH_LENGTH,
  cloneGridWithPlacements,
  findMultiPairProof,
  findShortUnpairedPath,
  findStraightEmptyRun,
  pickProvableOpeningCell,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 3 — Rules, Timers & Fixed-Piece Board Pairwise Combinations', () => {
  test('T3.6: Timer presets (fast and official) pair with invalid proof retry and live countdown', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    // Part A: timer-fast (90s place / 150s prove) + invalid proof retry
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'fast',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    const placeTimerFast = await app.getTimerState();
    expect(placeTimerFast.mode).toBe('countdown');
    expect(placeTimerFast.seconds ?? 999).toBeLessThanOrEqual(90);

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 2, c: 0 } },
        { color: 'C', cell: { r: 4, c: 0 } },
      ],
    });
    await app.declareImpossible(true);

    const proveTimerFast = await app.getTimerState();
    expect(proveTimerFast.mode).toBe('countdown');
    expect(proveTimerFast.seconds ?? 0).toBeGreaterThan(90);
    expect(proveTimerFast.seconds ?? 999).toBeLessThanOrEqual(150);

    // Draw intentionally short 3-cell path for A and attempt submit
    const grid = await app.readGrid();
    const shortA = findShortUnpairedPath(grid, { r: 0, c: 0 }, new Set<string>(), 3);
    expect(shortA).not.toBeNull();
    if (shortA) {
      await app.drawProofColor('A', shortA.path, true);
    }
    await app.assertInvalidProofRejected();

    // Verify timer keeps ticking after invalid submission
    const afterInvalidSec = (await app.getTimerState()).seconds ?? 150;
    await expect
      .poll(async () => (await app.getTimerState()).seconds ?? 999, { timeout: 5_000 })
      .toBeLessThan(afterInvalidSec);

    // Clear and submit valid proof
    await app.clearAllProofPaths();
    await app.solveAndSubmitProof();
    expect((await app.getScores())[secondPlayer]).toBe(1);

    // Part B: timer-official (180s place / 300s prove)
    await app.advanceToMatchEnd();
    await app.backToLobby();

    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'official',
      boardId: 'classic-7x7',
    });
    const placeTimerOfficial = await app.getTimerState();
    expect(placeTimerOfficial.mode).toBe('countdown');
    expect(placeTimerOfficial.seconds ?? 0).toBeGreaterThan(90);
    expect(placeTimerOfficial.seconds ?? 999).toBeLessThanOrEqual(180);

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);

    const proveTimerOfficial = await app.getTimerState();
    expect(proveTimerOfficial.mode).toBe('countdown');
    expect(proveTimerOfficial.seconds ?? 0).toBeGreaterThan(180);
    expect(proveTimerOfficial.seconds ?? 999).toBeLessThanOrEqual(300);
    app.assertNoRuntimeErrors();
  });

  test('T3.7: Fixed X/Y boards (campaign-r1 and campaign-r5) validate fixed-cell protection, omission rejection, and full proof', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    // Part A: campaign-r1
    const { activePlayer: r1First } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'campaign-r1',
    });

    const r1Grid = await app.readGrid();
    expect(r1Grid.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));
    const fixedX = r1Grid.piecesByColor['X']?.[0];
    expect(fixedX).toBeDefined();

    // Attempt to place A onto fixed X -> must be rejected
    await app.selectColor('A');
    if (fixedX) {
      await app.cellLocator(fixedX).click();
      await expect(app.cellLocator(fixedX)).toHaveAttribute('data-color', 'X');
      await expect(app.cellLocator(fixedX)).toHaveAttribute('data-fixed', 'true');
      await expect(app.cellLocator(fixedX)).not.toHaveAttribute('data-staged', 'true');
    }

    const run6 =
      findStraightEmptyRun(r1Grid, MIN_PATH_LENGTH, 'horizontal') ??
      findStraightEmptyRun(r1Grid, MIN_PATH_LENGTH, 'vertical');
    const run6Provable =
      run6 !== null &&
      findMultiPairProof(cloneGridWithPlacements(r1Grid, [{ color: 'A', cell: run6[0] }])) !==
        null;
    const openCellR1 = run6 && run6Provable ? run6[0] : pickProvableOpeningCell(r1Grid, 'A');
    await app.playOpeningTurn({ color: 'A', cell: openCellR1 });
    await app.declareImpossible(true);

    // Draw ONLY A (omitting fixed X and Y) -> rejected
    if (run6 && run6Provable) {
      expect((await app.drawProofColor('A', run6, true)).entry.valid).toBe(true);
    }
    expect((await app.getProofEntry('X')).valid).toBe(false);
    expect((await app.getProofEntry('Y')).valid).toBe(false);
    await app.assertInvalidProofRejected();

    // Clear and solve full board including X, Y, and unpaired A
    await app.clearAllProofPaths();
    await app.solveAndSubmitProof();
    expect((await app.getScores())[r1First]).toBe(1);

    // Part B: campaign-r5 (10x10 Crossed X/Y)
    await app.advanceToMatchEnd();
    await app.backToLobby();

    const { activePlayer: r5First } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'campaign-r5',
    });

    const r5Grid = await app.readGrid();
    expect(r5Grid.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));
    const openCellR5 = pickProvableOpeningCell(r5Grid, 'A');
    await app.playOpeningTurn({ color: 'A', cell: openCellR5 });
    await app.declareImpossible(true);

    const { solution } = await app.solveAndSubmitProof();
    expect(solution.paths['X']?.length ?? 0).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
    expect(solution.paths['Y']?.length ?? 0).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
    expect(solution.paths['A']?.length ?? 0).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
    expect((await app.getScores())[r5First]).toBe(1);
    app.assertNoRuntimeErrors();
  });
});

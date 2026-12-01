import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  MIN_PATH_LENGTH,
  pickProvableOpeningCell,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 1 — Impossible Declaration & Proof Mode', () => {
  test('T1-IMP-01: Impossible declaration transitions place to prove and assigns Prover role', async ({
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
    const logBefore = await app.getMoveLogCount();

    await app.declareImpossible(true);

    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'prove');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));
    await expect(app.proofChecklist).toBeVisible();
    await expect(app.proofSubmitBtn).toBeVisible();
    await expect(app.proofClearAllBtn).toBeVisible();
    await expect(app.proofForfeitBtn).toBeVisible();
    expect(await app.getMoveLogCount()).toBeGreaterThan(logBefore);
    app.assertNoRuntimeErrors();
  });

  test('T1-IMP-02: Unpaired partner placement and >=6-cell orthogonal proof awards Prover +1 pt', async ({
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
    await app.declareImpossible(true);

    const pathA = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const { entry } = await app.drawProofColor('A', pathA, true);
    expect(entry.valid).toBe(true);
    expect(entry.length).toBe(6);

    for (const c of pathA) {
      await expect(app.cellLocator(c)).toHaveAttribute('data-path-color', 'A');
    }

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[firstPlayer]).toBe(1);
    expect(scores[secondPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T1-IMP-03: Multi-pair proof with both paired and unpaired colors succeeds', async ({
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
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    const pathA = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const pathB = [
      { r: 2, c: 0 },
      { r: 2, c: 1 },
      { r: 2, c: 2 },
      { r: 2, c: 3 },
      { r: 2, c: 4 },
      { r: 2, c: 5 },
    ];

    const resA = await app.drawProofColor('A', pathA, false);
    const resB = await app.drawProofColor('B', pathB, true);
    expect(resA.entry).toEqual({ color: 'A', valid: true, length: 6 });
    expect(resB.entry).toEqual({ color: 'B', valid: true, length: 6 });

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T1-IMP-04: Proof checklist tracks active colors only and updates data-length and data-valid live', async ({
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
        { color: 'B', cell: { r: 2, c: 0 } },
        { color: 'C', cell: { r: 4, c: 0 } },
      ],
    });
    await app.declareImpossible(true);

    const initialChecklist = await app.getProofChecklist();
    expect(Object.keys(initialChecklist).sort()).toEqual(['A', 'B', 'C']);
    expect(initialChecklist['A']?.valid).toBe(false);
    expect(initialChecklist['B']?.valid).toBe(false);
    expect(initialChecklist['C']?.valid).toBe(false);

    const shortA = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
    ];
    const shortRes = await app.drawProofColor('A', shortA, true);
    expect(shortRes.entry.valid).toBe(false);
    expect(shortRes.entry.length).toBe(4);

    await app.clearAllProofPaths();
    const fullA = [...shortA, { r: 0, c: 4 }, { r: 0, c: 5 }];
    const fullRes = await app.drawProofColor('A', fullA, true);
    expect(fullRes.entry.valid).toBe(true);
    expect(fullRes.entry.length).toBe(6);

    const afterChecklist = await app.getProofChecklist();
    expect(afterChecklist['B']?.valid).toBe(false);
    expect(afterChecklist['C']?.valid).toBe(false);
    app.assertNoRuntimeErrors();
  });

  test('T1-IMP-05: Drag-back undo and proof-clear-all-btn work cleanly in Proof Mode', async ({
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
    await app.declareImpossible(true);

    // Drag forward (0,0)->(0,1)->(0,2)->(0,3)->(0,4) and drag back to (0,3) before releasing
    const dragWithUndo = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 3 },
    ];
    await app.dragPath(dragWithUndo);

    const retractedCellPath = (await app.cellLocator({ r: 0, c: 4 }).getAttribute('data-path-color')) ?? '';
    expect(retractedCellPath).not.toBe('A');
    const afterUndo = await app.getProofEntry('A');
    expect(afterUndo.length).toBe(4);
    expect(afterUndo.valid).toBe(false);

    await app.clearAllProofPaths();
    const fullPath = [
      { r: 0, c: 0 },
      { r: 0, c: 1 },
      { r: 0, c: 2 },
      { r: 0, c: 3 },
      { r: 0, c: 4 },
      { r: 0, c: 5 },
    ];
    const drawn = await app.drawProofColor('A', fullPath, true);
    expect(drawn.entry.valid).toBe(true);

    await app.clearAllProofPaths();

    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-cell-type', 'piece');
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.cellLocator({ r: 0, c: 5 })).toHaveAttribute('data-cell-type', 'empty');
    const clearedEntry = await app.getProofEntry('A');
    expect(clearedEntry.valid).toBe(false);
    expect(clearedEntry.length).toBeLessThanOrEqual(1);
    app.assertNoRuntimeErrors();
  });

  test('T1-IMP-06: Proof forfeit awards Declarer +1 pt', async ({ page }) => {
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
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('T1-IMP-07: Proof on board with pre-placed fixed X and Y pairs succeeds', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'campaign-r1',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    const initialGrid = await app.readGrid();
    const openCell = pickProvableOpeningCell(initialGrid, 'A');
    await app.playOpeningTurn({ color: 'A', cell: openCell });
    await app.declareImpossible(true);

    const checklist = await app.getProofChecklist();
    expect(Object.keys(checklist)).toEqual(expect.arrayContaining(['X', 'Y', 'A']));

    const { solution } = await app.solveAndSubmitProof();
    expect(solution.paths['X']?.length ?? 0).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
    expect(solution.paths['Y']?.length ?? 0).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);
    expect(solution.paths['A']?.length ?? 0).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);

    const scores = await app.getScores();
    expect(scores[firstPlayer]).toBe(1);
    expect(scores[secondPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });
});

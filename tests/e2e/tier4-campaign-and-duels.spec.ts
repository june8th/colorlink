import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  coordKey,
  findAdjacentEmptyWithDetourSpace,
  findEmptyCells,
  findUnpairedPath,
  type E2EGridCoord,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 4 — Real-World Campaign & Tactical Duel Scenarios', () => {
  test('S1: Full Local 2P Best-of-5 Campaign Sweep (3-0) with Replay and Rematch Reset', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    const { activePlayer: pWin } = await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    const pLose = (1 - pWin) as E2EPlayerId;

    // Round 1 (campaign-r1): pWin opens -> pLose declares Impossible -> pWin proves (1-0)
    expect(await app.getRoundNumber()).toBe(1);
    const r1Grid = await app.readGrid();
    expect(r1Grid.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));

    await app.playOpeningTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.solveAndSubmitProof();

    const s1 = await app.getScores();
    expect(s1[pWin]).toBe(1);
    expect(s1[pLose]).toBe(0);

    await expect(app.roundResultModal).toBeVisible();
    const r1MaxStep = Number((await app.replaySlider.getAttribute('max')) ?? '0');
    await app.scrubReplay(0);
    await app.scrubReplay(r1MaxStep);
    await app.nextRound();

    // Round 2 (campaign-r2): pLose chooses first -> pLose opens -> pWin standard turn -> pLose calls Impossible -> pWin proves (2-0)
    await app.chooseOrder('first');
    expect(await app.getRoundNumber()).toBe(2);
    const r2Grid = await app.readGrid();
    expect(r2Grid.width === 11 || r2Grid.wallCells.length > 0).toBe(true);

    await app.playOpeningTurn({ ensureProvable: true });
    await app.playStandardTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.solveAndSubmitProof();

    const s2 = await app.getScores();
    expect(s2[pWin]).toBe(2);
    expect(s2[pLose]).toBe(0);
    await expect(app.roundResultModal).toBeVisible();
    await app.nextRound();

    // Round 3 (campaign-r3): pLose chooses second -> pWin opens -> pLose standard turn -> pWin calls Impossible -> pLose forfeits (3-0)
    await app.chooseOrder('second');
    expect(await app.getRoundNumber()).toBe(3);

    await app.playOpeningTurn({ ensureProvable: true });
    await app.playStandardTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    const s3 = await app.getScores();
    expect(s3[pWin]).toBe(3);
    expect(s3[pLose]).toBe(0);

    await app.advanceToMatchEnd();
    await expect(app.matchEndModal).toBeVisible();

    // Rematch resets to Round 1 and 0-0
    await app.rematch();
    expect(await app.getScores()).toEqual([0, 0]);
    expect(await app.getRoundNumber()).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('S2: Full Local 2P Best-of-5 Broadcast Thriller (3-2 across all 5 Campaign Boards)', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    const { activePlayer: pA } = await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    const pB = (1 - pA) as E2EPlayerId;

    // R1 (campaign-r1): pA opens -> pB Impossible -> pA proves => pA:1, pB:0
    expect(await app.getRoundNumber()).toBe(1);
    await app.playOpeningTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.solveAndSubmitProof();
    expect((await app.getScores())[pA]).toBe(1);
    expect((await app.getScores())[pB]).toBe(0);
    await app.nextRound();

    // R2 (campaign-r2): loser pB chooses second -> pA opens -> pB places 2 -> pA places 2 -> pB Impossible -> pA forfeits => pA:1, pB:1
    await app.chooseOrder('second');
    expect(await app.getRoundNumber()).toBe(2);
    await app.playOpeningTurn({ ensureProvable: true });
    await app.playStandardTurn({ ensureProvable: true });
    await app.playStandardTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    expect((await app.getScores())[pA]).toBe(1);
    expect((await app.getScores())[pB]).toBe(1);
    await app.nextRound();

    // R3 (campaign-r3): loser pA chooses first -> pA opens -> pB Impossible -> pA proves => pA:2, pB:1
    await app.chooseOrder('first');
    expect(await app.getRoundNumber()).toBe(3);
    await app.playOpeningTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.solveAndSubmitProof();
    expect((await app.getScores())[pA]).toBe(2);
    expect((await app.getScores())[pB]).toBe(1);
    await app.nextRound();

    // R4 (campaign-r4, Blank Arena): loser pB chooses first -> assert 0 fixed & 0 walls -> pB opens -> pA places 2 -> pB Impossible -> pA forfeits => pA:2, pB:2
    await app.chooseOrder('first');
    expect(await app.getRoundNumber()).toBe(4);
    const r4Grid = await app.readGrid();
    expect(r4Grid.fixedColors.length).toBe(0);
    expect(r4Grid.wallCells.length).toBe(0);

    await app.playOpeningTurn({ ensureProvable: true });
    await app.playStandardTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    expect((await app.getScores())[pA]).toBe(2);
    expect((await app.getScores())[pB]).toBe(2);
    await app.nextRound();

    // R5 (campaign-r5, Crossed X/Y): loser pA chooses second (pB opens) -> pB opens -> pA Impossible -> pB proves => pA:2, pB:3
    await app.chooseOrder('second');
    expect(await app.getRoundNumber()).toBe(5);
    const r5Grid = await app.readGrid();
    expect(r5Grid.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));

    await app.playOpeningTurn({ ensureProvable: true });
    await app.declareImpossible(true);
    await app.solveAndSubmitProof();

    const finalScores = await app.getScores();
    expect(finalScores[pA]).toBe(2);
    expect(finalScores[pB]).toBe(3);

    await app.advanceToMatchEnd();
    await expect(app.matchEndModal).toBeVisible();
    await app.backToLobby();
    await expect(app.lobbyScreen).toBeVisible();
    app.assertNoRuntimeErrors();
  });

  test('S3: Local 2P Bluff-and-Catch Duel with Adjacent 6-Cell U-Turn Detour and Error Recovery', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: p1Player } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const p2Player = (1 - p1Player) as E2EPlayerId;

    const initialGrid = await app.readGrid();
    const candidate = findAdjacentEmptyWithDetourSpace(initialGrid);
    expect(candidate).not.toBeNull();
    if (!candidate) return;

    const detourReserved = new Set(candidate.detourPath.map(coordKey));
    const remainingEmpties = findEmptyCells(initialGrid, initialGrid.emptyCells.length, detourReserved);
    let p3: E2EGridCoord | null = null;
    let pathB: E2EGridCoord[] | null = null;

    for (const cell of remainingEmpties) {
      const res = findUnpairedPath(initialGrid, cell, detourReserved, 6);
      if (res) {
        p3 = cell;
        pathB = res.path;
        break;
      }
    }
    expect(p3).not.toBeNull();
    expect(pathB).not.toBeNull();
    if (!p3 || !pathB) return;

    // Turn 1: p1Player places A at p1
    await app.playOpeningTurn({ color: 'A', cell: candidate.p1 });

    // Turn 2: p2Player places A adjacent at p2 + B at p3
    await app.playStandardTurn({
      moves: [
        { color: 'A', cell: candidate.p2 },
        { color: 'B', cell: p3 },
      ],
    });

    // Turn 3: p1Player takes the bait and declares Impossible -> p2Player proves
    await app.declareImpossible(true);
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(p2Player));

    // Step 1: Attempt illegal 2-cell direct line for A -> rejected
    await app.drawProofColor('A', [candidate.p1, candidate.p2], false);
    const shortA = await app.getProofEntry('A');
    expect(shortA.valid).toBe(false);
    expect(shortA.length).toBeLessThan(6);
    await app.assertInvalidProofRejected();

    // Step 2: Clear, draw canonical 6-cell U-turn detour for A + disjoint 6-cell path for B
    await app.clearAllProofPaths();
    const resA = await app.drawProofColor('A', candidate.detourPath, false);
    const resB = await app.drawProofColor('B', pathB, true);
    expect(resA.entry).toEqual({ color: 'A', valid: true, length: 6 });
    expect(resB.entry).toEqual({ color: 'B', valid: true, length: 6 });

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);

    const scores = await app.getScores();
    expect(scores[p2Player]).toBe(1);
    expect(scores[p1Player]).toBe(0);
    app.assertNoRuntimeErrors();
  });
});

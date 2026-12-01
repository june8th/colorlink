import { expect, test } from '@playwright/test';
import { ColorLinkPage, coordKey, findMultiPairProof } from './helpers/colorlink';

test.describe('Tier 4 — Real-World AI Match Scenarios (Easy, Normal & Hard Web Worker)', () => {
  test('S4: Single-Round vs Easy AI with Multi-Turn Play, Impossible Challenge & Solver Analysis', async ({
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

    let aiHasPlayed = false;

    for (let turn = 0; turn < 3; turn += 1) {
      const sync = await app.waitForHumanOrResolution(20_000);
      if (sync.phase === 'round-end' || sync.phase === 'match-end') break;

      if (sync.phase === 'prove') {
        const grid = await app.readGrid();
        if (findMultiPairProof(grid)) {
          await app.solveAndSubmitProof();
        } else {
          await app.forfeitProof(true);
        }
        break;
      }

      const nonFixed = await app.countNonFixedPieces();
      if (nonFixed > 0) aiHasPlayed = true;

      if (aiHasPlayed && turn >= 1 && (await app.declareImpossibleBtn.isEnabled())) {
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
        break;
      }

      if (nonFixed === 0) {
        await app.playOpeningTurn({ ensureProvable: true });
      } else {
        await app.playStandardTurn({ ensureProvable: true });
      }
      aiHasPlayed = true;
    }

    // Ensure round reaches terminal phase
    const currentPhase = await app.getPhase();
    if (currentPhase === 'place') {
      const sync = await app.waitForHumanOrResolution(20_000);
      if (sync.phase === 'place' && (await app.declareImpossibleBtn.isEnabled())) {
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
      } else if (sync.phase === 'prove') {
        await app.forfeitProof(true);
      }
    }

    await app.waitForPhase(['round-end', 'match-end'], 25_000);
    const scores = await app.getScores();
    expect(scores[0] + scores[1]).toBe(1);

    await expect(app.roundResultModal).toBeVisible();
    await app.scrubReplay(0);
    const solverStatus = await app.analyzeSolution(15_000);
    expect(solverStatus.length).toBeGreaterThan(0);

    await app.advanceToMatchEnd();
    await app.backToLobby();
    await expect(app.lobbyScreen).toBeVisible();
    app.assertNoRuntimeErrors();
  });

  test('S5: Single-Round vs Normal AI on Shaped Tactical Board (donut) with Wall & Log Audit', async ({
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
      boardId: 'donut',
    });

    const initialGrid = await app.readGrid();
    const wallKeys = new Set(initialGrid.wallCells.map(coordKey));
    expect(wallKeys.size).toBeGreaterThan(0);

    const assertWallsIntact = async (): Promise<void> => {
      const latest = await app.readGrid();
      for (const wk of wallKeys) {
        const [rStr, cStr] = wk.split(',');
        expect(latest.cells[Number(rStr)]?.[Number(cStr)]?.type).toBe('wall');
      }
    };

    let prevLogCount = await app.getMoveLogCount();

    for (let step = 0; step < 3; step += 1) {
      const sync = await app.waitForHumanOrResolution(20_000);
      await assertWallsIntact();

      const curLogCount = await app.getMoveLogCount();
      expect(curLogCount).toBeGreaterThanOrEqual(prevLogCount);
      prevLogCount = curLogCount;

      if (sync.phase === 'round-end' || sync.phase === 'match-end') break;
      if (sync.phase === 'prove') {
        const g = await app.readGrid();
        if (findMultiPairProof(g)) {
          await app.solveAndSubmitProof();
        } else {
          await app.forfeitProof(true);
        }
        break;
      }

      const nonFixed = await app.countNonFixedPieces();
      if (step >= 1 && nonFixed > 0 && (await app.declareImpossibleBtn.isEnabled())) {
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
        break;
      }

      if (nonFixed === 0) {
        await app.playOpeningTurn({ ensureProvable: true });
      } else {
        await app.playStandardTurn({ ensureProvable: true });
      }
    }

    // Ensure round reaches terminal phase
    const currentPhase = await app.getPhase();
    if (currentPhase === 'place') {
      const sync = await app.waitForHumanOrResolution(20_000);
      if (sync.phase === 'place' && (await app.declareImpossibleBtn.isEnabled())) {
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
      } else if (sync.phase === 'prove') {
        await app.forfeitProof(true);
      }
    }

    await app.waitForPhase(['round-end', 'match-end'], 25_000);
    await assertWallsIntact();
    const scores = await app.getScores();
    expect(scores[0] + scores[1]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('S6: Best-of-5 Campaign vs Hard AI with Non-Blocking Worker, R1 Resolution & R2 Transition', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    await app.startGame({
      mode: 'ai',
      difficulty: 'hard',
      format: 'bo5',
      timerPreset: 'unlimited',
    });

    const r1Grid = await app.readGrid();
    expect(r1Grid.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));

    // Verify main thread responsiveness while Hard AI worker initializes/thinks
    const muteBefore = await app.getMuteSignature();
    await app.toggleMute();
    expect(await app.getMuteSignature()).not.toBe(muteBefore);
    await app.toggleMute();

    const sync1 = await app.waitForHumanOrResolution(25_000);
    if (sync1.phase === 'place') {
      const nonFixed = await app.countNonFixedPieces();
      if (nonFixed === 0) {
        await app.playOpeningTurn({ ensureProvable: true });
        const sync2 = await app.waitForHumanOrResolution(25_000);
        if (sync2.phase === 'place') {
          await app.declareImpossible(true, { allowImmediateResolution: true });
          await app.waitForPhase(['round-end', 'match-end'], 25_000);
        } else if (sync2.phase === 'prove') {
          await app.forfeitProof(true);
        }
      } else {
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
      }
    } else if (sync1.phase === 'prove') {
      await app.forfeitProof(true);
    }

    // In Bo5, finishing Round 1 shows round-result-modal (NOT match-end-modal)
    await expect(app.roundResultModal).toBeVisible();
    await expect(app.matchEndModal).toBeHidden();
    const scores = await app.getScores();
    expect(scores[0] + scores[1]).toBe(1);

    await app.nextRound();
    const r2State = await app.waitForHumanOrResolution(25_000);
    if (r2State.phase === 'order-choice') {
      await app.chooseOrder('first');
    }

    expect(await app.getRoundNumber()).toBe(2);
    const r2Grid = await app.readGrid();
    expect(r2Grid.width !== r1Grid.width || r2Grid.wallCells.length > 0).toBe(true);
    app.assertNoRuntimeErrors();
  });
});

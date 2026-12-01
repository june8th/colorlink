import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  POOL_COLORS,
  findEmptyCells,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 1 — Scoring, Match Progression, Order Choice & Rematch', () => {
  test('T1-SCR-01: Single Round format finishes match at 1 point', async ({ page }) => {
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

    await app.advanceToMatchEnd();
    await expect(app.matchEndModal).toBeVisible();
    await expect(app.rematchBtn).toBeVisible();
    await expect(app.backToLobbyBtn).toBeVisible();
    app.assertNoRuntimeErrors();
  });

  test('T1-SCR-02: Best-of-5 Round 1 to Round 2 opens order-choice-modal for Round 1 loser', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.playOpeningTurn({ color: 'A' });
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);

    await expect(app.roundResultModal).toBeVisible();
    await app.nextRound();

    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'order-choice');
    await expect(app.orderChoiceModal).toBeVisible();
    await expect(app.chooseFirstBtn).toBeVisible();
    await expect(app.chooseSecondBtn).toBeVisible();
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));
    app.assertNoRuntimeErrors();
  });

  test('T1-SCR-03: Loser first/second choice sets next-round starter and advances campaign board', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: r1First } = await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });

    const r1Grid = await app.readGrid();

    // Round 1: r1First forfeits -> r1Loser = r1First
    await app.playOpeningTurn({ color: 'A' });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    await expect(app.roundResultModal).toBeVisible();
    await app.nextRound();

    const r1Loser = r1First;
    await app.chooseOrder('first');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(r1Loser));
    expect(await app.getRoundNumber()).toBe(2);

    const r2Grid = await app.readGrid();
    expect(r2Grid.wallCells.length).toBeGreaterThan(0);
    expect(r2Grid.width !== r1Grid.width || r2Grid.wallCells.length !== r1Grid.wallCells.length).toBe(
      true,
    );

    // Round 2: r1Loser opens and forfeits -> r2Loser = r1Loser
    const r2Empty = findEmptyCells(r2Grid, 1)[0];
    await app.playOpeningTurn({ color: 'A', cell: r2Empty });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    await expect(app.roundResultModal).toBeVisible();
    await app.nextRound();

    const r2Loser = r1Loser;
    const r2Winner = (1 - r2Loser) as E2EPlayerId;
    await app.chooseOrder('second');
    expect(await app.getRoundNumber()).toBe(3);
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(r2Winner));
    app.assertNoRuntimeErrors();
  });

  test('T1-SCR-04: Best-of-5 full 3-0 sweep ends match at 3 points', async ({ page }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: r1First } = await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    const targetWinner = (1 - r1First) as E2EPlayerId;
    const targetLoser = r1First;

    for (let round = 1; round <= 3; round += 1) {
      expect(await app.getRoundNumber()).toBe(round);
      await app.playOpeningTurn({ color: 'A' });
      await app.declareImpossible(true);
      await app.forfeitProof(true);

      const scores = await app.getScores();
      expect(scores[targetWinner]).toBe(round);
      expect(scores[targetLoser]).toBe(0);

      if (round < 3) {
        await expect(app.roundResultModal).toBeVisible();
        await app.nextRound();
        await app.chooseOrder('first');
      }
    }

    await app.advanceToMatchEnd();
    await expect(app.matchEndModal).toBeVisible();
    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'match-end');
    app.assertNoRuntimeErrors();
  });

  test('T1-SCR-05: Best-of-5 alternating winners (1-1 split then 3-1) flips loser chooser dynamically', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: playerA } = await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    const playerB = (1 - playerA) as E2EPlayerId;

    // Round 1: playerA opens -> playerB calls Impossible -> playerA forfeits -> playerB wins (0-1)
    await app.playOpeningTurn({ color: 'A' });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    expect((await app.getScores())[playerB]).toBe(1);
    expect((await app.getScores())[playerA]).toBe(0);
    await app.nextRound();

    // Round 2: playerA (R1 loser) chooses second -> playerB opens -> playerA calls Impossible -> playerB forfeits -> 1-1
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(playerA));
    await app.chooseOrder('second');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(playerB));

    await app.playOpeningTurn({ color: 'A' });
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    const tiedScores = await app.getScores();
    expect(tiedScores[0]).toBe(1);
    expect(tiedScores[1]).toBe(1);
    await app.nextRound();

    // Round 3: now playerB is R2 loser! Chooses first -> playerB opens & forfeits -> playerA 2-1
    await expect(app.orderChoiceModal).toBeVisible();
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(playerB));
    await app.chooseOrder('first');
    await app.playOpeningTurn({ color: 'A' });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    expect((await app.getScores())[playerA]).toBe(2);
    expect((await app.getScores())[playerB]).toBe(1);
    await app.nextRound();

    // Round 4: playerB chooses first -> opens & forfeits -> playerA wins 3-1
    await app.chooseOrder('first');
    await app.playOpeningTurn({ color: 'A' });
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    const finalScores = await app.getScores();
    expect(finalScores[playerA]).toBe(3);
    expect(finalScores[playerB]).toBe(1);
    await app.advanceToMatchEnd();
    await expect(app.matchEndModal).toBeVisible();
    app.assertNoRuntimeErrors();
  });

  test('T1-SCR-06: Match-end Rematch resets board and pool, and Back-to-Lobby exits cleanly', async ({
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
    await app.forfeitProof(true);
    await app.advanceToMatchEnd();

    await app.rematch();
    expect(await app.getScores()).toEqual([0, 0]);
    const resetGrid = await app.readGrid();
    expect(resetGrid.width).toBe(7);
    expect(resetGrid.height).toBe(7);
    expect(await app.countNonFixedPieces()).toBe(0);
    for (const c of POOL_COLORS) {
      await expect(app.pieceColorLocator(c)).toHaveAttribute('data-remaining', '2');
    }

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);
    await app.forfeitProof(true);
    await app.advanceToMatchEnd();

    await app.backToLobby();
    await expect(app.lobbyScreen).toBeVisible();
    await expect(app.gameScreen).toBeHidden();
    app.assertNoRuntimeErrors();
  });
});

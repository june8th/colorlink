import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  MIN_PATH_LENGTH,
  findMultiPairProof,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 3 — Cross-Feature State & UI Pairwise Combinations', () => {
  test('T3.1: KO/EN locale switch preserves mid-game staged pieces and mid-proof paths', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    const logAfterTurn1 = await app.getMoveLogCount();

    // Stage 1 piece on Turn 2, then toggle KO -> EN
    await app.stagePiece('B', { r: 2, c: 0 });
    const koText = await app.gameScreen.innerText();
    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'en');
    const enText = await app.gameScreen.innerText();
    expect(enText).not.toBe(koText);

    // Verify committed A, staged B, and move log survived locale switch
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-staged', 'true');
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-color', 'B');
    expect(await app.getMoveLogCount()).toBe(logAfterTurn1);

    // Finish Turn 2 and declare Impossible on Turn 3
    await app.stagePiece('C', { r: 4, c: 0 });
    await app.confirmPlacement();
    await app.declareImpossible(true);

    // Draw A's valid path in EN, then toggle EN -> KO
    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    const resA = await app.drawProofColor('A', pathA, true);
    expect(resA.entry.valid).toBe(true);
    expect(resA.entry.length).toBe(6);

    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');

    // Drawn path A must survive locale toggle
    const afterToggleA = await app.getProofEntry('A');
    expect(afterToggleA.valid).toBe(true);
    expect(afterToggleA.length).toBe(6);
    for (const c of pathA) {
      await expect(app.cellLocator(c)).toHaveAttribute('data-path-color', 'A');
    }

    // Complete B & C and submit
    const pathB = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 2, c }));
    const pathC = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 4, c }));
    expect((await app.drawProofColor('B', pathB, true)).entry.valid).toBe(true);
    expect((await app.drawProofColor('C', pathC, true)).entry.valid).toBe(true);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[secondPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T3.2: Scratchpad mode isolates real board and auto-clears on Local 2P turn handoff', async ({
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

    await app.toggleScratchpad();
    const trialRow = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 3, c }));
    await app.dragPath(trialRow);

    const gridDuringMemo = await app.readGrid();
    expect(gridDuringMemo.flat.filter((c) => c.type === 'piece').length).toBe(1);
    await expect(app.pieceColorLocator('B')).toHaveAttribute('data-remaining', '2');

    await app.clearScratchpad();
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');

    // Draw another memo path, toggle scratchpad off, and confirm Turn 2 handoff
    await app.dragPath(trialRow);
    await app.toggleScratchpad();

    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 1, c: 0 } },
        { color: 'C', cell: { r: 1, c: 1 } },
      ],
    });

    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(firstPlayer));
    for (const c of trialRow) {
      await expect(app.cellLocator(c)).toHaveAttribute('data-cell-type', 'empty');
      expect((await app.cellLocator(c).getAttribute('data-path-color')) ?? '').toBe('');
    }
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.cellLocator({ r: 1, c: 0 })).toHaveAttribute('data-color', 'B');
    await expect(app.cellLocator({ r: 1, c: 1 })).toHaveAttribute('data-color', 'C');
    app.assertNoRuntimeErrors();
  });

  test('T3.3: Interactive tutorial modal preserves mid-match staged placement and mid-proof paths', async ({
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
    await app.stagePiece('B', { r: 2, c: 0 });

    // Open tutorial mid-placement, step forward & back, then close
    await app.openRules();
    await app.nextRulesSlide();
    await app.nextRulesSlide();
    await app.prevRulesSlide();
    await app.closeRules();

    // Staged B must survive tutorial open/close
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-staged', 'true');
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-color', 'B');

    await app.stagePiece('C', { r: 4, c: 0 });
    await app.confirmPlacement();
    await app.declareImpossible(true);

    // Draw valid path for A, then open/step/close tutorial mid-proof
    const pathA = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 0, c }));
    expect((await app.drawProofColor('A', pathA, true)).entry.valid).toBe(true);

    await app.openRules();
    await app.nextRulesSlide();
    await app.closeRules();

    expect((await app.getProofEntry('A')).valid).toBe(true);
    for (const c of pathA) {
      await expect(app.cellLocator(c)).toHaveAttribute('data-path-color', 'A');
    }

    const pathB = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 2, c }));
    const pathC = [0, 1, 2, 3, 4, 5].map((c) => ({ r: 4, c }));
    expect((await app.drawProofColor('B', pathB, true)).entry.valid).toBe(true);
    expect((await app.drawProofColor('C', pathC, true)).entry.valid).toBe(true);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    expect((await app.getScores())[secondPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T3.4: Audio mute toggle persists cleanly across full phase lifecycle', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();

    const unmutedSig = await app.getMuteSignature();
    await app.toggleMute();
    const mutedSig = await app.getMuteSignature();
    expect(mutedSig).not.toBe(unmutedSig);

    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    // Mute state persists from lobby -> place
    expect(await app.getMuteSignature()).toBe(mutedSig);
    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });

    // Unmute before Impossible alert
    await app.toggleMute();
    expect(await app.getMuteSignature()).toBe(unmutedSig);
    await app.declareImpossible(true);

    // Mute again during prove -> round-end
    await app.toggleMute();
    expect(await app.getMuteSignature()).toBe(mutedSig);
    await app.forfeitProof(true);
    expect(await app.getMuteSignature()).toBe(mutedSig);
    app.assertNoRuntimeErrors();
  });

  test('T3.5: Accidental-leave Home guard protects active placement and active proof states', async ({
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
    await app.stagePiece('B', { r: 2, c: 0 });

    // Cancel home leave during placement
    await app.clickHome(false);
    await expect(app.gameScreen).toBeVisible();
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-staged', 'true');
    await expect(app.cellLocator({ r: 2, c: 0 })).toHaveAttribute('data-color', 'B');

    await app.stagePiece('C', { r: 4, c: 0 });
    await app.confirmPlacement();
    await app.declareImpossible(true);

    const grid = await app.readGrid();
    const sol = findMultiPairProof(grid, MIN_PATH_LENGTH);
    expect(sol).not.toBeNull();
    if (!sol) return;

    const firstColor = Object.keys(sol.paths)[0];
    expect(
      (await app.drawProofColor(firstColor, sol.paths[firstColor], Boolean(sol.partners[firstColor])))
        .entry.valid,
    ).toBe(true);

    // Cancel home leave during proof -> proof state preserved
    await app.clickHome(false);
    await expect(app.phaseIndicator).toHaveAttribute('data-phase', 'prove');
    expect((await app.getProofEntry(firstColor)).valid).toBe(true);

    // Confirm home leave -> cleanly exits to lobby
    await app.clickHome(true);
    await expect(app.lobbyScreen).toBeVisible();
    await expect(app.gameScreen).toBeHidden();
    app.assertNoRuntimeErrors();
  });
});

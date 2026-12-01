import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  POOL_COLORS,
  findEmptyCells,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 1 — Scratchpad, i18n, Audio Mute, Rules Tutorial, Replay & Solver Reveal', () => {
  test('T1-UX-01: Placement Scratchpad draws virtual paths without mutating real board state', async ({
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
    const memoCells = [
      { r: 1, c: 0 },
      { r: 1, c: 1 },
      { r: 1, c: 2 },
      { r: 1, c: 3 },
      { r: 1, c: 4 },
      { r: 1, c: 5 },
    ];
    await app.dragPath(memoCells);

    for (const c of memoCells) {
      await expect(app.cellLocator(c)).toHaveAttribute('data-cell-type', 'empty');
      await expect(app.cellLocator(c)).not.toHaveAttribute('data-staged', 'true');
    }
    await expect(app.pieceColorLocator('B')).toHaveAttribute('data-remaining', '2');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await expect(app.scratchpadClearBtn).toBeVisible();
    await app.clearScratchpad();

    await app.toggleScratchpad();
    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 1, c: 0 } },
        { color: 'C', cell: { r: 1, c: 1 } },
      ],
    });
    await expect(app.cellLocator({ r: 1, c: 0 })).toHaveAttribute('data-color', 'B');
    await expect(app.cellLocator({ r: 1, c: 1 })).toHaveAttribute('data-color', 'C');
    app.assertNoRuntimeErrors();
  });

  test('T1-UX-02: Scratchpad auto-clears on Local 2P turn handoff', async ({ page }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    await app.toggleScratchpad();
    const memoRow = [
      { r: 3, c: 0 },
      { r: 3, c: 1 },
      { r: 3, c: 2 },
      { r: 3, c: 3 },
      { r: 3, c: 4 },
      { r: 3, c: 5 },
    ];
    await app.dragPath(memoRow);
    await app.toggleScratchpad();

    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    for (const c of memoRow) {
      await expect(app.cellLocator(c)).toHaveAttribute('data-cell-type', 'empty');
      const pathColor = (await app.cellLocator(c).getAttribute('data-path-color')) ?? '';
      expect(pathColor).toBe('');
    }
    app.assertNoRuntimeErrors();
  });

  test('T1-UX-03: Korean default locale and instant KO/EN toggle preserve active game state', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();

    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');
    const koLobbyText = await app.lobbyScreen.innerText();
    expect(/[가-힣]/.test(koLobbyText)).toBe(true);

    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'en');
    const enLobbyText = await app.lobbyScreen.innerText();
    expect(/[A-Za-z]/.test(enLobbyText)).toBe(true);
    expect(enLobbyText).not.toBe(koLobbyText);

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;
    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });

    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');
    const koGameText = await app.gameScreen.innerText();
    expect(/[가-힣]/.test(koGameText)).toBe(true);
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'en');
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));
    app.assertNoRuntimeErrors();
  });

  test('T1-UX-04: Audio mute toggle operates cleanly across lobby and gameplay without Web Audio errors', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();

    const sig0 = await app.getMuteSignature();
    await app.toggleMute();
    const sig1 = await app.getMuteSignature();
    expect(sig1).not.toBe(sig0);

    await app.toggleMute();
    const sig2 = await app.getMuteSignature();
    expect(sig2).toBe(sig0);

    await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });

    await app.toggleMute();
    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);
    app.assertNoRuntimeErrors();
  });

  test('T1-UX-05: Interactive Rules Tutorial modal navigates all steps and closes cleanly', async ({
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
    await app.openRules();

    await expect(app.rulesPrevBtn).toBeDisabled();
    const slideTexts: string[] = [];
    slideTexts.push((await app.rulesModal.innerText()).trim());

    let stepCount = 0;
    while (
      stepCount < 12 &&
      (await app.rulesNextBtn.isVisible()) &&
      (await app.rulesNextBtn.isEnabled())
    ) {
      await app.nextRulesSlide();
      slideTexts.push((await app.rulesModal.innerText()).trim());
      stepCount += 1;
    }

    const uniqueSlides = new Set(slideTexts);
    expect(uniqueSlides.size).toBeGreaterThanOrEqual(3);
    expect(uniqueSlides.size).toBe(slideTexts.length);

    await app.prevRulesSlide();
    const backToPrev = (await app.rulesModal.innerText()).trim();
    expect(backToPrev).toBe(slideTexts[slideTexts.length - 2]);

    await app.closeRules();
    await expect(app.cellLocator({ r: 0, c: 0 })).toHaveAttribute('data-color', 'A');
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));
    app.assertNoRuntimeErrors();
  });

  test('T1-UX-06: Post-round Replay Viewer scrubs through initial board and committed turns', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });

    const grid = await app.readGrid();
    const empties = findEmptyCells(grid, 5);
    await app.playOpeningTurn({ color: 'A', cell: empties[0] });
    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: empties[1] },
        { color: 'C', cell: empties[2] },
      ],
    });
    await app.playStandardTurn({
      moves: [
        { color: 'D', cell: empties[3] },
        { color: 'E', cell: empties[4] },
      ],
    });
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    await expect(app.roundResultModal).toBeVisible();
    await expect(app.replaySlider).toBeVisible();

    const maxAttr = await app.replaySlider.getAttribute('max');
    const maxStep = Number(maxAttr ?? '0');
    expect(maxStep).toBeGreaterThanOrEqual(3);

    await app.scrubReplay(0);
    expect(Number(await app.replaySlider.inputValue())).toBe(0);

    await app.stepReplayNext();
    expect(Number(await app.replaySlider.inputValue())).toBe(1);

    await app.stepReplayNext();
    expect(Number(await app.replaySlider.inputValue())).toBe(2);

    await app.stepReplayPrev();
    expect(Number(await app.replaySlider.inputValue())).toBe(1);
    app.assertNoRuntimeErrors();
  });

  test('T1-UX-07: Post-round Solver Analysis reveals Solvable and Impossible verdicts', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    // Case 1: Solvable board (Round 1 of Bo5 with 1 placed piece)
    await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    await app.playOpeningTurn({ color: 'A', ensureProvable: true });
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    await expect(app.roundResultModal).toBeVisible();
    const solvedText = await app.analyzeSolution(15_000);
    expect(solvedText.length).toBeGreaterThan(0);

    // Case 2: Mathematically impossible board on campaign-r1 (81 cells; X+Y + 12 pool colors = 14 colors => 14*6=84 > 81)
    await app.clickHome(true);
    await app.startGame({
      mode: 'local',
      format: 'bo5',
      timerPreset: 'unlimited',
    });

    const grid = await app.readGrid();
    const cells = findEmptyCells(grid, 13);
    await app.playOpeningTurn({ color: POOL_COLORS[0], cell: cells[0] });
    for (let i = 1; i <= 11; i += 2) {
      await app.playStandardTurn({
        moves: [
          { color: POOL_COLORS[i], cell: cells[i] },
          { color: POOL_COLORS[i + 1], cell: cells[i + 1] },
        ],
      });
    }

    await app.declareImpossible(true);
    await app.forfeitProof(true);
    await expect(app.roundResultModal).toBeVisible();

    const impossibleText = await app.analyzeSolution(15_000);
    expect(impossibleText.length).toBeGreaterThan(0);
    expect(impossibleText).not.toBe(solvedText);
    app.assertNoRuntimeErrors();
  });
});

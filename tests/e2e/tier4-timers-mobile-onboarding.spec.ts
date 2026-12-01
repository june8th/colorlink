import { expect, test } from '@playwright/test';
import { ColorLinkPage, type E2EPlayerId } from './helpers/colorlink';

test.describe('Tier 4 — Mobile End-to-End Scenario', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('S7: Mobile-Viewport (390x844) End-to-End Round with Drag Proof, Scratchpad & Locale Switch', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.assertNoHorizontalOverflow();

    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'en');

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;
    await app.assertNoHorizontalOverflow();

    // Scratchpad trial drag on mobile viewport
    await app.toggleScratchpad();
    const scratchPath = [0, 1, 2, 3, 4, 5].map((r) => ({ r, c: 3 }));
    const { scrollDelta: scratchScroll } = await app.touchDragPath(scratchPath, {
      useCdpTouch: true,
    });
    expect(scratchScroll).toBeLessThanOrEqual(2);
    expect(await app.countNonFixedPieces()).toBe(0);
    await app.clearScratchpad();
    await app.toggleScratchpad();

    // Turn 1 & Turn 2 -> Turn 3 declares Impossible -> secondPlayer proves
    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.playStandardTurn({
      moves: [
        { color: 'B', cell: { r: 2, c: 0 } },
        { color: 'C', cell: { r: 4, c: 0 } },
      ],
    });
    await app.declareImpossible(true);
    await app.assertNoHorizontalOverflow();

    const { maxScrollDelta } = await app.solveAndSubmitProof({
      useTouch: true,
      useCdpTouch: true,
      allowClickFallback: false,
    });
    expect(maxScrollDelta).toBeLessThanOrEqual(2);

    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);

    await app.assertNoHorizontalOverflow();
    await app.advanceToMatchEnd();
    await app.assertNoHorizontalOverflow();
    await app.backToLobby();
    await expect(app.lobbyScreen).toBeVisible();
    app.assertNoRuntimeErrors();
  });
});

test.describe('Tier 4 — Timed Matches & New-Player Onboarding', () => {

  test('S8: Timed Web-Fast Match with Live Countdown, Audio Mute, Home Guard & Proof Retry', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.toggleMute();

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'fast',
      boardId: 'four-rooms',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    const timerStart = await app.getTimerState();
    expect(timerStart.mode).toBe('countdown');
    expect(timerStart.seconds).not.toBeNull();
    const sec1 = timerStart.seconds ?? 90;
    expect(sec1).toBeLessThanOrEqual(90);

    await expect
      .poll(async () => (await app.getTimerState()).seconds ?? 999, { timeout: 5_000 })
      .toBeLessThan(sec1);

    await app.playOpeningTurn({ ensureProvable: true });

    // Accidental Home Guard cancel preserves Turn 2 and active timer
    await app.clickHome(false);
    await expect(app.gameScreen).toBeVisible();
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(secondPlayer));

    await app.playStandardTurn({ ensureProvable: true });
    await app.declareImpossible(true);

    const proofTimer = await app.getTimerState();
    expect(proofTimer.mode).toBe('countdown');
    const proofSec1 = proofTimer.seconds ?? 150;
    expect(proofSec1).toBeGreaterThan(90);
    expect(proofSec1).toBeLessThanOrEqual(150);

    // Invalid empty proof submission is rejected without ending round while timer ticks
    await app.assertInvalidProofRejected();
    await expect
      .poll(async () => (await app.getTimerState()).seconds ?? 999, { timeout: 5_000 })
      .toBeLessThan(proofSec1);

    // Recover with valid proof and win
    await app.solveAndSubmitProof();
    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);
    app.assertNoRuntimeErrors();
  });

  test('S9: New-Player Onboarding Journey and Broadcast-Official Timed Match on Shaped Board (heart)', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    // Verify Korean default locale & Unlimited timer selected by default
    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');
    expect(await app.isControlSelected(app.timerUnlimited)).toBe(true);

    // Complete interactive rules guide walkthrough forward & back
    await app.openRules();
    const seenTexts = new Set<string>();
    seenTexts.add((await app.rulesModal.innerText()).trim());
    let steps = 0;
    while (
      steps < 12 &&
      (await app.rulesNextBtn.isVisible()) &&
      (await app.rulesNextBtn.isEnabled())
    ) {
      await app.nextRulesSlide();
      seenTexts.add((await app.rulesModal.innerText()).trim());
      steps += 1;
    }
    expect(seenTexts.size).toBeGreaterThanOrEqual(3);
    await app.prevRulesSlide();
    await app.closeRules();

    // Launch Broadcast-Official timed match on shaped heart board
    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'official',
      boardId: 'heart',
    });
    const secondPlayer = (1 - firstPlayer) as E2EPlayerId;

    const placeTimer = await app.getTimerState();
    expect(placeTimer.mode).toBe('countdown');
    expect(placeTimer.seconds ?? 999).toBeLessThanOrEqual(180);
    expect(placeTimer.seconds ?? 0).toBeGreaterThan(90);

    const heartGrid = await app.readGrid();
    expect(heartGrid.wallCells.length).toBeGreaterThan(0);

    // Plan with Scratchpad, clear, and toggle off
    await app.toggleScratchpad();
    const sampleEmpty = heartGrid.emptyCells.slice(0, 3);
    await app.dragPath(sampleEmpty);
    await app.clearScratchpad();
    await app.toggleScratchpad();

    await app.playOpeningTurn({ ensureProvable: true });
    await app.playStandardTurn({ ensureProvable: true });
    await app.declareImpossible(true);

    const proofTimer = await app.getTimerState();
    expect(proofTimer.mode).toBe('countdown');
    expect(proofTimer.seconds ?? 0).toBeGreaterThan(180);
    expect(proofTimer.seconds ?? 999).toBeLessThanOrEqual(300);

    await app.solveAndSubmitProof();
    const scores = await app.getScores();
    expect(scores[secondPlayer]).toBe(1);
    expect(scores[firstPlayer]).toBe(0);

    await expect(app.roundResultModal).toBeVisible();
    await app.scrubReplay(0);
    const status = await app.analyzeSolution(15_000);
    expect(status.length).toBeGreaterThan(0);

    await app.advanceToMatchEnd();
    await app.backToLobby();
    await expect(app.lobbyScreen).toBeVisible();
    app.assertNoRuntimeErrors();
  });
});

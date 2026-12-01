import { expect, test } from '@playwright/test';
import {
  ColorLinkPage,
  MIN_PATH_LENGTH,
  coordKey,
  findEmptyCells,
  type E2EPlayerId,
} from './helpers/colorlink';

test.describe('Tier 3 — AI Difficulty, Replay/Analysis & Mobile Pairwise Combinations', () => {
  test('T3.8: AI difficulties (easy/normal/hard) pair cleanly with single and bo5 match formats', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const app = new ColorLinkPage(page);
    await app.goto();

    // Pair 1: easy + single (classic-7x7)
    await app.startGame({
      mode: 'ai',
      difficulty: 'easy',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    const g1 = await app.readGrid();
    expect(g1.width).toBe(7);
    expect(g1.height).toBe(7);
    const sync1 = await app.waitForHumanOrResolution(15_000);
    expect(sync1.phase).toBe('place');
    const beforeCount1 = await app.countNonFixedPieces();
    const expectedAfterHuman1 = beforeCount1 + (beforeCount1 === 0 ? 1 : 2);
    if (beforeCount1 === 0) {
      await app.playOpeningTurn({ ensureProvable: true });
    } else {
      await app.playStandardTurn({ ensureProvable: true });
    }
    const afterAi1 = await app.waitForHumanOrResolution(15_000);
    expect(['place', 'prove', 'round-end', 'match-end']).toContain(afterAi1.phase);
    if (afterAi1.phase === 'place') {
      expect(await app.countNonFixedPieces()).toBe(expectedAfterHuman1 + 2);
    }
    await app.clickHome(true);

    // Pair 2: normal + bo5 (campaign R1 -> R2 transition)
    await app.startGame({
      mode: 'ai',
      difficulty: 'normal',
      format: 'bo5',
      timerPreset: 'unlimited',
    });
    const g2 = await app.readGrid();
    expect(g2.fixedColors).toEqual(expect.arrayContaining(['X', 'Y']));
    const sync2 = await app.waitForHumanOrResolution(20_000);
    if (sync2.phase === 'place') {
      if ((await app.countNonFixedPieces()) === 0) {
        await app.playOpeningTurn({ ensureProvable: true });
        const afterAi = await app.waitForHumanOrResolution(20_000);
        if (afterAi.phase === 'place') {
          await app.declareImpossible(true, { allowImmediateResolution: true });
          await app.waitForPhase(['round-end', 'match-end'], 25_000);
        } else if (afterAi.phase === 'prove') {
          await app.forfeitProof(true);
        }
      } else {
        await app.declareImpossible(true, { allowImmediateResolution: true });
        await app.waitForPhase(['round-end', 'match-end'], 25_000);
      }
    } else if (sync2.phase === 'prove') {
      await app.forfeitProof(true);
    }

    await expect(app.roundResultModal).toBeVisible();
    await expect(app.matchEndModal).toBeHidden();
    const r1Scores = await app.getScores();
    expect(r1Scores[0] + r1Scores[1]).toBe(1);

    await app.nextRound();
    const r2Ready = await app.waitForHumanOrResolution(20_000);
    if (r2Ready.phase === 'order-choice') {
      await app.chooseOrder('first');
    }
    expect(await app.getRoundNumber()).toBe(2);
    await app.clickHome(true);

    // Pair 3: hard + single (donut) — verify AI never overwrites walls
    await app.startGame({
      mode: 'ai',
      difficulty: 'hard',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'donut',
    });
    const donutBefore = await app.readGrid();
    const wallKeys = new Set(donutBefore.wallCells.map(coordKey));
    expect(wallKeys.size).toBeGreaterThan(0);

    const sync3 = await app.waitForHumanOrResolution(20_000);
    expect(sync3.phase).toBe('place');
    const beforeCount3 = await app.countNonFixedPieces();
    const expectedAfterHuman3 = beforeCount3 + (beforeCount3 === 0 ? 1 : 2);
    if (beforeCount3 === 0) {
      await app.playOpeningTurn({ ensureProvable: true });
    } else {
      await app.playStandardTurn({ ensureProvable: true });
    }
    const afterAi3 = await app.waitForHumanOrResolution(20_000);
    expect(['place', 'prove', 'round-end', 'match-end']).toContain(afterAi3.phase);
    if (afterAi3.phase === 'place') {
      expect(await app.countNonFixedPieces()).toBe(expectedAfterHuman3 + 2);
    }

    const donutAfter = await app.readGrid();
    for (const wk of wallKeys) {
      const [rStr, cStr] = wk.split(',');
      const cell = donutAfter.cells[Number(rStr)]?.[Number(cStr)];
      expect(cell?.type).toBe('wall');
    }
    app.assertNoRuntimeErrors();
  });

  test('T3.9: Post-round replay slider, solver analysis reveal, and loser order choice pair cleanly', async ({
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
    const r1Second = (1 - r1First) as E2EPlayerId;

    const initGrid = await app.readGrid();
    const empties = findEmptyCells(initGrid, 5);

    // Turn 1 (+1), Turn 2 (+2), Turn 3 (+2) => 5 player pieces placed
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

    // Turn 4 (r1Second) declares Impossible -> r1First forfeits -> r1Second wins R1, r1First is loser
    await app.declareImpossible(true);
    await app.forfeitProof(true);

    await expect(app.roundResultModal).toBeVisible();
    const maxStep = Number((await app.replaySlider.getAttribute('max')) ?? '0');
    expect(maxStep).toBeGreaterThanOrEqual(3);

    await app.scrubReplay(0);
    expect(Number(await app.replaySlider.inputValue())).toBe(0);
    await app.stepReplayNext();
    expect(Number(await app.replaySlider.inputValue())).toBe(1);
    await app.stepReplayNext();
    expect(Number(await app.replaySlider.inputValue())).toBe(2);
    await app.stepReplayNext();
    expect(Number(await app.replaySlider.inputValue())).toBe(3);
    await app.stepReplayPrev();
    expect(Number(await app.replaySlider.inputValue())).toBe(2);

    const status = await app.analyzeSolution(15_000);
    expect(status.length).toBeGreaterThan(0);

    await app.nextRound();
    await expect(app.orderChoiceModal).toBeVisible();
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(r1First));

    // Loser chooses second -> R1 winner (r1Second) goes first in Round 2
    await app.chooseOrder('second');
    expect(await app.getRoundNumber()).toBe(2);
    await expect(app.activePlayerIndicator).toHaveAttribute('data-player', String(r1Second));
    app.assertNoRuntimeErrors();
  });

});

test.describe('Tier 3 — Mobile Viewport Pairwise Combinations', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('T3.10: Mobile viewport (390x844) pairs Scratchpad, KO/EN locale toggle, and Proof checklist', async ({
    page,
  }) => {
    const app = new ColorLinkPage(page);
    await app.goto();
    await app.assertNoHorizontalOverflow();

    const { activePlayer: firstPlayer } = await app.startGame({
      mode: 'local',
      format: 'single',
      timerPreset: 'unlimited',
      boardId: 'classic-7x7',
    });
    await app.assertNoHorizontalOverflow();

    // Toggle KO -> EN -> KO
    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'en');
    await app.toggleLocale();
    await expect(app.langToggle).toHaveAttribute('data-locale', 'ko');

    // Scratchpad trial drag on mobile viewport
    await app.toggleScratchpad();
    const scratchPath = [0, 1, 2, 3, 4, 5].map((r) => ({ r, c: 2 }));
    const scratchDrag = await app.touchDragPath(scratchPath, { useCdpTouch: true });
    expect(scratchDrag.scrollDelta).toBeLessThanOrEqual(2);
    expect(await app.countNonFixedPieces()).toBe(0);
    await app.clearScratchpad();
    await app.toggleScratchpad();

    // Play Turn 1, declare Impossible, draw proof via CDP touch drag
    await app.playOpeningTurn({ color: 'A', cell: { r: 0, c: 0 } });
    await app.declareImpossible(true);

    await app.assertNoHorizontalOverflow();
    await expect(app.proofChecklist).toBeVisible();

    const proofPath = [0, 1, 2, 3, 4, 5].map((r) => ({ r, c: 0 }));
    const { entry, scrollDelta } = await app.drawProofColor('A', proofPath, true, {
      useTouch: true,
      useCdpTouch: true,
      allowClickFallback: false,
    });
    expect(scrollDelta).toBeLessThanOrEqual(2);
    expect(entry.valid).toBe(true);
    expect(entry.length).toBeGreaterThanOrEqual(MIN_PATH_LENGTH);

    await app.submitProof();
    await app.waitForPhase(['round-end', 'match-end']);
    await app.assertNoHorizontalOverflow();
    expect((await app.getScores())[firstPlayer]).toBe(1);
    app.assertNoRuntimeErrors();
  });
});

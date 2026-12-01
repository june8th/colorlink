import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import App from '../../src/App';
import {
  ALL_PIECE_COLORS,
  BO5_MAX_ROUNDS,
  BO5_TARGET_SCORE,
  CAMPAIGN_BOARD_IDS,
  DEFAULT_TIMER_PRESET,
  FIXED_COLORS,
  KNOWN_BOARD_IDS,
  MIN_PATH_LENGTH,
  OPENING_TURN_PLACEMENT_COUNT,
  PIECES_PER_POOL_COLOR,
  PLACEMENT_ERROR_MESSAGE_KEYS,
  POOL_COLORS,
  PROOF_ERROR_MESSAGE_KEYS,
  SINGLE_MAX_ROUNDS,
  SINGLE_TARGET_SCORE,
  STANDARD_TURN_PLACEMENT_COUNT,
  TACTICAL_BOARD_IDS,
  TIMER_PRESETS,
  TOTAL_POOL_COLORS,
  TOTAL_POOL_PIECES,
  isFixedColor,
  isPieceColor,
  isPoolColor,
  type AiProofDecision,
  type AiTurnDecision,
  type BoardPreset,
  type BoardState,
  type MatchState,
  type PlacementMove,
  type ProofSubmission,
  type ProofValidationResult,
  type ScratchpadPaths,
  type SolveResult,
} from '../../src/engine/types';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '../../src/i18n/types';

describe('Shared engine & i18n contracts', () => {
  it('defines the exact 14 pool colors (A-N) and 3 fixed colors (X-Z) with zero overlap', () => {
    expect(POOL_COLORS).toHaveLength(14);
    expect(POOL_COLORS).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
      'G',
      'H',
      'I',
      'J',
      'K',
      'L',
      'M',
      'N',
    ]);
    expect(new Set(POOL_COLORS).size).toBe(TOTAL_POOL_COLORS);

    expect(FIXED_COLORS).toEqual(['X', 'Y', 'Z']);
    expect(ALL_PIECE_COLORS).toHaveLength(17);
    expect(new Set(ALL_PIECE_COLORS).size).toBe(17);

    expect(PIECES_PER_POOL_COLOR).toBe(2);
    expect(POOL_COLORS.length * PIECES_PER_POOL_COLOR).toBe(TOTAL_POOL_PIECES);
    expect(TOTAL_POOL_PIECES).toBe(28);
  });

  it('defines core Color Link rule & match constants accurately', () => {
    expect(MIN_PATH_LENGTH).toBe(6);
    expect(OPENING_TURN_PLACEMENT_COUNT).toBe(1);
    expect(STANDARD_TURN_PLACEMENT_COUNT).toBe(2);
    expect(BO5_TARGET_SCORE).toBe(3);
    expect(BO5_MAX_ROUNDS).toBe(5);
    expect(SINGLE_TARGET_SCORE).toBe(1);
    expect(SINGLE_MAX_ROUNDS).toBe(1);
  });

  it('provides accurate runtime color type guards', () => {
    expect(isPoolColor('A')).toBe(true);
    expect(isPoolColor('N')).toBe(true);
    expect(isPoolColor('X')).toBe(false);
    expect(isPoolColor('.')).toBe(false);

    expect(isFixedColor('X')).toBe(true);
    expect(isFixedColor('Y')).toBe(true);
    expect(isFixedColor('Z')).toBe(true);
    expect(isFixedColor('A')).toBe(false);

    expect(isPieceColor('A')).toBe(true);
    expect(isPieceColor('X')).toBe(true);
    expect(isPieceColor('#')).toBe(false);
  });

  it('configures timer presets with Unlimited as default', () => {
    expect(DEFAULT_TIMER_PRESET).toBe('unlimited');
    expect(TIMER_PRESETS.unlimited).toEqual({
      placeSec: null,
      proveSec: null,
      choiceSec: null,
    });
    expect(TIMER_PRESETS.fast).toEqual({
      placeSec: 90,
      proveSec: 150,
      choiceSec: 45,
    });
    expect(TIMER_PRESETS.official).toEqual({
      placeSec: 180,
      proveSec: 300,
      choiceSec: 180,
    });
  });

  it('defines 15 unique board IDs (5 campaign + 10 tactical)', () => {
    expect(CAMPAIGN_BOARD_IDS).toHaveLength(5);
    expect(TACTICAL_BOARD_IDS).toHaveLength(10);
    expect(KNOWN_BOARD_IDS).toHaveLength(15);
    expect(new Set(KNOWN_BOARD_IDS).size).toBe(15);
    expect(KNOWN_BOARD_IDS).toContain('campaign-r1');
    expect(KNOWN_BOARD_IDS).toContain('classic-7x7');
  });

  it('maps all 9 proof validation error codes and 8 placement error codes to i18n keys', () => {
    expect(Object.keys(PROOF_ERROR_MESSAGE_KEYS)).toHaveLength(9);
    expect(Object.keys(PLACEMENT_ERROR_MESSAGE_KEYS)).toHaveLength(8);
    expect(PROOF_ERROR_MESSAGE_KEYS['path-too-short']).toBe('proof.error.pathTooShort');
    expect(PLACEMENT_ERROR_MESSAGE_KEYS['same-color']).toBe('place.error.sameColor');
  });

  it('sets Korean as default locale and supports ko/en', () => {
    expect(DEFAULT_LOCALE).toBe('ko');
    expect(SUPPORTED_LOCALES).toEqual(['ko', 'en']);
  });

  it('verifies core engine/solver/worker contract fixtures are JSON-serializable', () => {
    const preset: BoardPreset = {
      id: 'classic-7x7',
      category: 'tactical',
      difficulty: 'hard',
      width: 7,
      height: 7,
      layout: Array.from({ length: 7 }, () => '.......'),
    };

    const poolRemaining = Object.fromEntries(
      POOL_COLORS.map((c) => [c, PIECES_PER_POOL_COLOR]),
    ) as Record<(typeof POOL_COLORS)[number], number>;

    const board: BoardState = {
      presetId: preset.id,
      width: 7,
      height: 7,
      cells: Array.from({ length: 7 }, () => Array.from({ length: 7 }, () => '.')),
      fixedPieces: [],
      placedPieces: [],
      poolRemaining,
      playableCellCount: 49,
      emptyCellCount: 49,
    };

    const move: PlacementMove = { color: 'A', r: 0, c: 0 };
    const proof: ProofSubmission = {
      partners: [{ color: 'A', r: 0, c: 5 }],
      paths: {
        A: [
          { r: 0, c: 0 },
          { r: 0, c: 1 },
          { r: 0, c: 2 },
          { r: 0, c: 3 },
          { r: 0, c: 4 },
          { r: 0, c: 5 },
        ],
      },
    };
    const validation: ProofValidationResult = { ok: true };
    const solve: SolveResult = { status: 'solved', proof, nodesVisited: 12, elapsedMs: 3 };
    const aiTurn: AiTurnDecision = { type: 'place', placements: [move] };
    const aiProof: AiProofDecision = { type: 'submit', proof };
    const scratchpad: ScratchpadPaths = {
      A: [
        { r: 0, c: 0 },
        { r: 0, c: 1 },
      ],
    };

    const match: MatchState = {
      phase: 'lobby',
      settings: {
        mode: 'ai',
        difficulty: 'normal',
        format: 'bo5',
        timerPreset: DEFAULT_TIMER_PRESET,
        selectedBoardId: 'classic-7x7',
      },
      targetScore: BO5_TARGET_SCORE,
      maxRounds: BO5_MAX_ROUNDS,
      scores: [0, 0],
      roundNumber: 0,
      boardOrder: [...CAMPAIGN_BOARD_IDS],
      currentRound: null,
      completedRounds: [],
      orderChooser: null,
      coinTossWinner: null,
      matchWinner: null,
      phaseStartedAtMs: 0,
    };

    expect(JSON.parse(JSON.stringify(board))).toEqual(board);
    expect(JSON.parse(JSON.stringify(match))).toEqual(match);
    expect(JSON.parse(JSON.stringify(solve))).toEqual(solve);
    expect(validation.ok).toBe(true);
    expect(aiTurn.type).toBe('place');
    expect(aiProof.type).toBe('submit');
    expect(scratchpad.A).toHaveLength(2);
  });
});

describe('App lobby shell smoke test', () => {
  it('renders lobby-screen in Korean by default and toggles lang-toggle between ko and en', async () => {
    const user = userEvent.setup();
    render(createElement(App));

    const lobby = screen.getByTestId('lobby-screen');
    expect(lobby).toBeInTheDocument();

    const langToggle = screen.getByTestId('lang-toggle');
    expect(langToggle).toHaveAttribute('data-locale', 'ko');
    expect(document.documentElement.lang).toBe('ko');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('컬러 링크');

    await user.click(langToggle);
    expect(langToggle).toHaveAttribute('data-locale', 'en');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Color Link');

    await user.click(langToggle);
    expect(langToggle).toHaveAttribute('data-locale', 'ko');
    expect(document.documentElement.lang).toBe('ko');
  });
});

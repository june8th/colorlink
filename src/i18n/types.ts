import type {
  KnownBoardId,
  PLACEMENT_ERROR_MESSAGE_KEYS,
  PlacementValidationErrorCode,
  PROOF_ERROR_MESSAGE_KEYS,
  ProofValidationErrorCode,
} from '../engine/types';

/** Supported UI locales (Korean is the default locale). */
export type Locale = 'ko' | 'en';

export const DEFAULT_LOCALE: Locale = 'ko';

export const SUPPORTED_LOCALES = ['ko', 'en'] as const;

/** Interpolation parameter map for `{param}` placeholders inside translation strings. */
export type TranslationParams = Record<string, string | number>;

/** Compile-time synced keys for all 9 proof validation errors. */
export type ProofErrorTranslationKey =
  (typeof PROOF_ERROR_MESSAGE_KEYS)[ProofValidationErrorCode];

/** Compile-time synced keys for all 8 placement validation errors. */
export type PlacementErrorTranslationKey =
  (typeof PLACEMENT_ERROR_MESSAGE_KEYS)[PlacementValidationErrorCode];

/** Compile-time synced keys for all 15 board names and descriptions. */
export type BoardTranslationKey =
  | `board.${KnownBoardId}.name`
  | `board.${KnownBoardId}.desc`;

/** Complete set of canonical UI translation keys enforced across `ko.ts` and `en.ts`. */
export type TranslationKey =
  // App & Global Navigation
  | 'app.title'
  | 'app.subtitle'
  | 'app.tagline'
  | 'nav.langToggle'
  | 'nav.mute'
  | 'nav.unmute'
  | 'nav.rules'
  | 'nav.home'
  | 'nav.leaveGameTitle'
  | 'nav.leaveGameMessage'

  // Lobby Screen
  | 'lobby.modeLabel'
  | 'lobby.modeAi'
  | 'lobby.modeAiDesc'
  | 'lobby.modeLocal'
  | 'lobby.modeLocalDesc'
  | 'lobby.difficultyLabel'
  | 'lobby.difficultyEasy'
  | 'lobby.difficultyNormal'
  | 'lobby.difficultyHard'
  | 'lobby.formatLabel'
  | 'lobby.formatBo5'
  | 'lobby.formatBo5Desc'
  | 'lobby.formatSingle'
  | 'lobby.formatSingleDesc'
  | 'lobby.timerLabel'
  | 'lobby.timerUnlimited'
  | 'lobby.timerUnlimitedDesc'
  | 'lobby.timerFast'
  | 'lobby.timerFastDesc'
  | 'lobby.timerOfficial'
  | 'lobby.timerOfficialDesc'
  | 'lobby.boardLabel'
  | 'lobby.boardCampaignTab'
  | 'lobby.boardTacticalTab'
  | 'lobby.boardCellsCount'
  | 'lobby.boardFixedPieces'
  | 'lobby.boardMaxColors'
  | 'lobby.startGame'
  | 'lobby.openRules'

  // Difficulty Badges
  | 'difficulty.easy'
  | 'difficulty.medium'
  | 'difficulty.normal'
  | 'difficulty.hard'

  // Players, Phases & Top HUD
  | 'player.p1'
  | 'player.p2'
  | 'player.ai'
  | 'player.you'
  | 'player.turnOf'
  | 'hud.round'
  | 'hud.roundOf'
  | 'hud.firstTo'
  | 'hud.score'
  | 'hud.turn'
  | 'hud.emptyCells'
  | 'hud.activeColors'
  | 'hud.capacityWarning'
  | 'hud.timerUnlimited'
  | 'hud.aiThinking'
  | 'hud.localHandoff'
  | 'phase.lobby'
  | 'phase.coinToss'
  | 'phase.orderChoice'
  | 'phase.place'
  | 'phase.prove'
  | 'phase.roundEnd'
  | 'phase.matchEnd'

  // Coin Toss & Between-Round Order Choice
  | 'order.coinTossTitle'
  | 'order.coinTossResult'
  | 'order.coinTossContinue'
  | 'order.choiceTitle'
  | 'order.choiceDesc'
  | 'order.chooseFirst'
  | 'order.chooseFirstDesc'
  | 'order.chooseSecond'
  | 'order.chooseSecondDesc'

  // Placement Phase, Piece Tray & Scratchpad
  | 'place.instructionOpening'
  | 'place.instructionStandard'
  | 'place.instructionForcedImpossible'
  | 'place.pieceTrayTitle'
  | 'place.remainingCount'
  | 'place.stagedCount'
  | 'place.confirm'
  | 'place.clearStaged'
  | 'place.declareImpossible'
  | 'place.declareImpossibleConfirmTitle'
  | 'place.declareImpossibleConfirmBody'
  | 'place.scratchpadToggle'
  | 'place.scratchpadActive'
  | 'place.scratchpadHint'
  | 'place.scratchpadClear'
  | PlacementErrorTranslationKey

  // Proof Mode & Checklist
  | 'proof.bannerTitle'
  | 'proof.bannerDesc'
  | 'proof.checklistTitle'
  | 'proof.statusValid'
  | 'proof.statusTooShort'
  | 'proof.statusUnpaired'
  | 'proof.statusNotConnected'
  | 'proof.partnerHint'
  | 'proof.drawHint'
  | 'proof.clearColor'
  | 'proof.clearAll'
  | 'proof.submit'
  | 'proof.forfeit'
  | 'proof.forfeitConfirmTitle'
  | 'proof.forfeitConfirmBody'
  | 'proof.aiProving'
  | 'proof.errorTitle'
  | ProofErrorTranslationKey

  // Move Log
  | 'log.title'
  | 'log.empty'
  | 'log.turnPlaced'
  | 'log.turnImpossible'
  | 'log.turnTimeout'

  // Common Buttons & Dialogs
  | 'common.confirm'
  | 'common.cancel'
  | 'common.close'
  | 'common.next'
  | 'common.prev'
  | 'common.reset'
  | 'common.backToLobby'

  // Round Result, Replay & Post-Round Solver Reveal
  | 'result.roundWinner'
  | 'result.reasonProved'
  | 'result.reasonForfeit'
  | 'result.reasonUnproved'
  | 'result.reasonLate'
  | 'result.nextRound'
  | 'result.viewMatchResult'
  | 'replay.title'
  | 'replay.stepLabel'
  | 'replay.initialBoard'
  | 'replay.winningProof'
  | 'replay.prev'
  | 'replay.next'
  | 'replay.analyzeSolution'
  | 'replay.analyzing'
  | 'replay.solutionSolved'
  | 'replay.solutionImpossible'
  | 'replay.solutionTimeout'
  | 'replay.showSolution'
  | 'replay.hideSolution'

  // Match End
  | 'matchEnd.title'
  | 'matchEnd.winnerBanner'
  | 'matchEnd.finalScore'
  | 'matchEnd.roundHistory'
  | 'matchEnd.rematch'
  | 'matchEnd.backToLobby'

  // Interactive Rules & Visual Mini-Tutorial (5 Steps)
  | 'rules.modalTitle'
  | 'rules.stepIndicator'
  | 'rules.step1.title'
  | 'rules.step1.body'
  | 'rules.step2.title'
  | 'rules.step2.body'
  | 'rules.step3.title'
  | 'rules.step3.body'
  | 'rules.step3.exampleCaption'
  | 'rules.step4.title'
  | 'rules.step4.body'
  | 'rules.step5.title'
  | 'rules.step5.body'

  // All 15 Curated Board Names & Descriptions
  | BoardTranslationKey;

/** Strict dictionary enforced for both Korean (`ko.ts`) and English (`en.ts`). */
export type TranslationDictionary = Record<TranslationKey, string>;

/**
 * Translation lookup function supporting `{param}` interpolation.
 * Accepts canonical `TranslationKey` (with full IDE autocomplete) as well as
 * dynamic keys (such as `ProofValidationError.messageKey` or `BoardPreset.nameKey`).
 */
export type TranslateFn = (
  key: TranslationKey | (string & {}),
  params?: TranslationParams,
) => string;

/** React i18n context contract consumed across the application UI. */
export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: TranslateFn;
}

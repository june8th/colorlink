import type {
  GameMode,
  MatchPhase,
  MatchState,
  PlacementMove,
  PlayerId,
  RoundEndReason,
} from '../engine';
import type { TranslationKey, TranslateFn } from '../i18n';

export const PHASE_LABEL_KEYS: Record<MatchPhase, TranslationKey> = {
  lobby: 'phase.lobby',
  'coin-toss': 'phase.coinToss',
  'order-choice': 'phase.orderChoice',
  place: 'phase.place',
  prove: 'phase.prove',
  'round-end': 'phase.roundEnd',
  'match-end': 'phase.matchEnd',
};

export const ROUND_END_REASON_KEYS: Record<RoundEndReason, TranslationKey> = {
  proved: 'result.reasonProved',
  forfeit: 'result.reasonForfeit',
  unproved: 'result.reasonUnproved',
  late: 'result.reasonLate',
};

export function getPlayerName(
  player: PlayerId,
  mode: GameMode,
  t: TranslateFn,
): string {
  if (mode === 'ai') {
    return player === 0 ? t('player.you') : t('player.ai');
  }
  return player === 0 ? t('player.p1') : t('player.p2');
}

export function getActivePlayerId(match: MatchState): PlayerId {
  const round = match.currentRound;
  switch (match.phase) {
    case 'place':
      return round?.activePlayer ?? 0;
    case 'prove':
      return round?.prover ?? round?.activePlayer ?? 0;
    case 'order-choice':
      return match.orderChooser ?? 0;
    case 'coin-toss':
      return match.coinTossWinner ?? 0;
    case 'round-end':
      return round?.winner ?? 0;
    case 'match-end':
      return match.matchWinner ?? round?.winner ?? 0;
    default:
      return 0;
  }
}

export function formatCountdownMs(ms: number | null): string {
  if (ms === null) {
    return '--:--';
  }
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCoord(r: number, c: number): string {
  return `(${r + 1},${c + 1})`;
}

export function formatPlacementMoves(placements: readonly PlacementMove[]): string {
  return placements
    .map((move) => `${move.color}${formatCoord(move.r, move.c)}`)
    .join(' + ');
}

export function isActiveMatchPhase(phase: MatchPhase): boolean {
  return (
    phase === 'coin-toss' ||
    phase === 'order-choice' ||
    phase === 'place' ||
    phase === 'prove' ||
    phase === 'round-end'
  );
}

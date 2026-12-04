/**
 * High-contrast, colorblind-friendly 17-color piece palette for Color Link.
 *
 * Includes 14 shared pool colors ('A'..'N') and 3 board-fixed colors ('X', 'Y', 'Z').
 * Every color pairs a distinct fill/glow with a WCAG AA+ foreground letter ink
 * ('#FFFFFF' or '#0B0F19') for dual letter + color encoding on obsidian dark surfaces.
 *
 * Pure TypeScript — zero React, DOM, or external dependencies.
 */

import { FIXED_COLORS, POOL_COLORS } from './types';
import type { PieceColor, PieceColorMeta } from './types';

/** Complete visual & accessibility metadata for all 17 Color Link piece colors. */
export const PIECE_PALETTE: Readonly<Record<PieceColor, PieceColorMeta>> = {
  A: {
    color: 'A',
    hex: '#FF2442',
    glowHex: '#FF6B81',
    textHex: '#0B0F19',
    isFixed: false,
  },
  B: {
    color: 'B',
    hex: '#3B82F6',
    glowHex: '#93C5FD',
    textHex: '#0B0F19',
    isFixed: false,
  },
  C: {
    color: 'C',
    hex: '#FFF01F',
    glowHex: '#FFF88A',
    textHex: '#0B0F19',
    isFixed: false,
  },
  D: {
    color: 'D',
    hex: '#00E676',
    glowHex: '#69F0AE',
    textHex: '#0B0F19',
    isFixed: false,
  },
  E: {
    color: 'E',
    hex: '#FF7A00',
    glowHex: '#FFB366',
    textHex: '#0B0F19',
    isFixed: false,
  },
  F: {
    color: 'F',
    hex: '#00E5FF',
    glowHex: '#80F2FF',
    textHex: '#0B0F19',
    isFixed: false,
  },
  G: {
    color: 'G',
    hex: '#A855F7',
    glowHex: '#D8B4FE',
    textHex: '#0B0F19',
    isFixed: false,
  },
  H: {
    color: 'H',
    hex: '#FF2E97',
    glowHex: '#FF85C2',
    textHex: '#0B0F19',
    isFixed: false,
  },
  I: {
    color: 'I',
    hex: '#B8FF00',
    glowHex: '#DBFF80',
    textHex: '#0B0F19',
    isFixed: false,
  },
  J: {
    color: 'J',
    hex: '#E040FB',
    glowHex: '#F39CFF',
    textHex: '#0B0F19',
    isFixed: false,
  },
  K: {
    color: 'K',
    hex: '#14F1C9',
    glowHex: '#80F9E3',
    textHex: '#0B0F19',
    isFixed: false,
  },
  L: {
    color: 'L',
    hex: '#FFB800',
    glowHex: '#FFDA66',
    textHex: '#0B0F19',
    isFixed: false,
  },
  M: {
    color: 'M',
    hex: '#818CF8',
    glowHex: '#C7D2FE',
    textHex: '#0B0F19',
    isFixed: false,
  },
  N: {
    color: 'N',
    hex: '#FF9E7D',
    glowHex: '#FFD0BF',
    textHex: '#0B0F19',
    isFixed: false,
  },
  X: {
    color: 'X',
    hex: '#3E5170',
    glowHex: '#CBD5E1',
    textHex: '#FFFFFF',
    isFixed: true,
  },
  Y: {
    color: 'Y',
    hex: '#FFFFFF',
    glowHex: '#E0F2FE',
    textHex: '#0B0F19',
    isFixed: true,
  },
  Z: {
    color: 'Z',
    hex: '#FFD700',
    glowHex: '#FEF08A',
    textHex: '#0B0F19',
    isFixed: true,
  },
};

/** Ordered metadata list for the 14 shared pool colors ('A'..'N'). */
export const POOL_PALETTE: readonly PieceColorMeta[] = POOL_COLORS.map(
  (color) => PIECE_PALETTE[color],
);

/** Ordered metadata list for the 3 board-fixed colors ('X', 'Y', 'Z'). */
export const FIXED_PALETTE: readonly PieceColorMeta[] = FIXED_COLORS.map(
  (color) => PIECE_PALETTE[color],
);

/** Lookup metadata for any Color Link piece color. */
export function getPieceColorMeta(color: PieceColor): PieceColorMeta {
  return PIECE_PALETTE[color];
}

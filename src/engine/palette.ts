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
    hex: '#E11D48',
    glowHex: '#FB7185',
    textHex: '#FFFFFF',
    isFixed: false,
  },
  B: {
    color: 'B',
    hex: '#2563EB',
    glowHex: '#60A5FA',
    textHex: '#FFFFFF',
    isFixed: false,
  },
  C: {
    color: 'C',
    hex: '#FDE047',
    glowHex: '#FEF08A',
    textHex: '#0B0F19',
    isFixed: false,
  },
  D: {
    color: 'D',
    hex: '#10B981',
    glowHex: '#6EE7B7',
    textHex: '#0B0F19',
    isFixed: false,
  },
  E: {
    color: 'E',
    hex: '#F97316',
    glowHex: '#FDBA74',
    textHex: '#0B0F19',
    isFixed: false,
  },
  F: {
    color: 'F',
    hex: '#06B6D4',
    glowHex: '#67E8F9',
    textHex: '#0B0F19',
    isFixed: false,
  },
  G: {
    color: 'G',
    hex: '#7C3AED',
    glowHex: '#A78BFA',
    textHex: '#FFFFFF',
    isFixed: false,
  },
  H: {
    color: 'H',
    hex: '#F472B6',
    glowHex: '#FBCFE8',
    textHex: '#0B0F19',
    isFixed: false,
  },
  I: {
    color: 'I',
    hex: '#84CC16',
    glowHex: '#BEF264',
    textHex: '#0B0F19',
    isFixed: false,
  },
  J: {
    color: 'J',
    hex: '#E879F9',
    glowHex: '#F5D0FE',
    textHex: '#0B0F19',
    isFixed: false,
  },
  K: {
    color: 'K',
    hex: '#0F766E',
    glowHex: '#2DD4BF',
    textHex: '#FFFFFF',
    isFixed: false,
  },
  L: {
    color: 'L',
    hex: '#B45309',
    glowHex: '#F59E0B',
    textHex: '#FFFFFF',
    isFixed: false,
  },
  M: {
    color: 'M',
    hex: '#93C5FD',
    glowHex: '#DBEAFE',
    textHex: '#0B0F19',
    isFixed: false,
  },
  N: {
    color: 'N',
    hex: '#FCA5A5',
    glowHex: '#FEE2E2',
    textHex: '#0B0F19',
    isFixed: false,
  },
  X: {
    color: 'X',
    hex: '#1E293B',
    glowHex: '#94A3B8',
    textHex: '#FFFFFF',
    isFixed: true,
  },
  Y: {
    color: 'Y',
    hex: '#F8FAFC',
    glowHex: '#FFFFFF',
    textHex: '#0B0F19',
    isFixed: true,
  },
  Z: {
    color: 'Z',
    hex: '#D4AF37',
    glowHex: '#FDE68A',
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

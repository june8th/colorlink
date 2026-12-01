import { describe, expect, it } from 'vitest';
import {
  ALL_PIECE_COLORS,
  FIXED_COLORS,
  FIXED_PALETTE,
  PIECE_PALETTE,
  POOL_COLORS,
  POOL_PALETTE,
  getPieceColorMeta,
  isFixedColor,
} from '../../../src/engine';

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Engine palette', () => {
  it('defines metadata for all 17 piece colors (14 pool + 3 fixed)', () => {
    expect(Object.keys(PIECE_PALETTE)).toHaveLength(17);
    expect(POOL_PALETTE).toHaveLength(14);
    expect(FIXED_PALETTE).toHaveLength(3);

    expect(POOL_PALETTE.map((m) => m.color)).toEqual([...POOL_COLORS]);
    expect(FIXED_PALETTE.map((m) => m.color)).toEqual([...FIXED_COLORS]);

    for (const color of ALL_PIECE_COLORS) {
      const meta = getPieceColorMeta(color);
      expect(meta).toEqual(PIECE_PALETTE[color]);
      expect(meta.color).toBe(color);
      expect(meta.isFixed).toBe(isFixedColor(color));
      expect(meta.hex).toMatch(/^#[0-9A-F]{6}$/);
      expect(meta.glowHex).toMatch(/^#[0-9A-F]{6}$/);
      expect(['#FFFFFF', '#0B0F19']).toContain(meta.textHex);
    }
  });

  it('uses unique fill and glow hex colors across all 17 pieces', () => {
    const hexes = ALL_PIECE_COLORS.map((c) => PIECE_PALETTE[c].hex);
    const glows = ALL_PIECE_COLORS.map((c) => PIECE_PALETTE[c].glowHex);
    expect(new Set(hexes).size).toBe(17);
    expect(new Set(glows).size).toBe(17);
  });

  it('satisfies WCAG AA (>= 4.5:1) foreground text contrast for every color', () => {
    for (const color of ALL_PIECE_COLORS) {
      const meta = getPieceColorMeta(color);
      const ratio = contrastRatio(meta.hex, meta.textHex);
      expect(ratio, `Color ${color} contrast ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('provides strong non-text contrast (>= 3.0:1) against obsidian dark board for all 14 pool colors', () => {
    const obsidianBg = '#0C111D';
    for (const color of POOL_COLORS) {
      const meta = getPieceColorMeta(color);
      const ratio = contrastRatio(meta.hex, obsidianBg);
      expect(ratio, `Pool color ${color} vs obsidian ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3.0);
    }
  });

  it('is plain JSON and structuredClone serializable', () => {
    expect(JSON.parse(JSON.stringify(PIECE_PALETTE))).toEqual(PIECE_PALETTE);
    expect(structuredClone(POOL_PALETTE)).toEqual(POOL_PALETTE);
    expect(structuredClone(FIXED_PALETTE)).toEqual(FIXED_PALETTE);
  });
});

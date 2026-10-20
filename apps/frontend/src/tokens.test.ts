import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, 'index.css'), 'utf8');

const tokens = new Map([...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1] ?? '', m[2] ?? '']));

function token(name: string): string {
  const value = tokens.get(name);
  if (!value) throw new Error(`Token mancante: ${name}`);
  return value;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

describe('colori del design system (WCAG 2.2 AA)', () => {
  it('il verde brand su crema e su bianco ha contrasto sufficiente', () => {
    expect(contrast(token('brand'), token('cream'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('brand'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['free', 'busy', 'closed', 'past', 'unpaid'])('lo stato «%s» ha testo leggibile sul suo sfondo', (state) => {
    expect(contrast(token(`${state}-fg`), token(`${state}-bg`))).toBeGreaterThanOrEqual(4.5);
  });

  it('il testo degli stati è leggibile anche sul crema', () => {
    for (const state of ['free', 'busy', 'closed', 'past', 'unpaid']) {
      expect(contrast(token(`${state}-fg`), token('cream'))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('il brand su surface e su canvas ha contrasto ≥ 4,5', () => {
    expect(contrast(token('brand'), token('surface'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('brand'), token('canvas'))).toBeGreaterThanOrEqual(4.5);
  });

  it('il testo degli stati è leggibile anche su surface', () => {
    for (const state of ['free', 'busy', 'closed', 'past', 'unpaid']) {
      expect(contrast(token(`${state}-fg`), token('surface'))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('movimento e carattere', () => {
  it('con la riduzione del movimento le animazioni si spengono', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('animation-duration: 0.01ms !important');
    expect(css).toContain('transition-duration: 0.01ms !important');
  });

  it("il carattere è Inter, servito dall'app", () => {
    expect(css).toContain("--font-sans: 'Inter Variable'");
    expect(css).not.toContain('fonts.googleapis.com');
  });
});

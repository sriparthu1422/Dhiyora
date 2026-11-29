import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, readTokens } from './contrast.js';

const css = readFileSync(new URL('../styles/theme.css', import.meta.url), 'utf8');

/** [foreground token, background token, minimum ratio]. 4.5 = text (WCAG AA), 3 = borders/focus. */
const PAIRS: [string, string, number][] = [
  ['foreground', 'background', 4.5],
  ['card-foreground', 'card', 4.5],
  ['popover-foreground', 'popover', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['primary-foreground', 'primary-hover', 4.5],
  ['highlight-foreground', 'highlight-hover', 4.5],
  ['primary', 'background', 4.5], // links
  ['primary', 'card', 4.5],
  ['secondary-foreground', 'secondary', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['destructive', 'background', 4.5],
  ['destructive', 'card', 4.5],
  ['success-foreground', 'success', 4.5],
  ['success', 'background', 4.5],
  ['success-muted-foreground', 'success-muted', 4.5],
  ['info', 'background', 4.5],
  ['info-muted-foreground', 'info-muted', 4.5],
  ['highlight-foreground', 'highlight', 4.5],
  ['highlight-muted-foreground', 'highlight-muted', 4.5],
  ['warning-muted-foreground', 'warning-muted', 4.5],
  ['destructive-muted-foreground', 'destructive-muted', 4.5],
  ['sidebar-foreground', 'sidebar', 4.5],
  ['sidebar-accent-foreground', 'sidebar-accent', 4.5],
  ['sidebar-primary-foreground', 'sidebar-primary', 4.5],
  ['input', 'background', 3], // form field borders
  ['input', 'card', 3],
  ['ring', 'background', 3], // keyboard focus outline
  ['ring', 'card', 3],
  ['sidebar-ring', 'sidebar', 3],
  ['chart-1', 'card', 3],
  ['chart-2', 'card', 3],
  ['chart-3', 'card', 3],
  ['chart-4', 'card', 3],
];

describe.each([':root', '.dark'] as const)('theme %s — WCAG 2.2 AA contrast', (selector) => {
  const tokens = readTokens(css, selector);

  it.each(PAIRS)('%s on %s ≥ %s:1', (fg, bg, min) => {
    expect(tokens[fg], `missing --${fg}`).toBeDefined();
    expect(tokens[bg], `missing --${bg}`).toBeDefined();
    expect(contrastRatio(tokens[fg]!, tokens[bg]!)).toBeGreaterThanOrEqual(min);
  });
});

describe('contrast helpers', () => {
  it('computes known ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#4f46e5')).toBeCloseTo(6.29, 2);
  });
});

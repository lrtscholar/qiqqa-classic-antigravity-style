import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditPaletteContrast,
  contrastRatio,
  ensureContrast,
  harmonizePaletteContrast,
  paletteContrastPairs,
  WCAG_AA_NORMAL,
  WCAG_AAA_NORMAL,
} from '../../src/a11y_contrast.ts';
import {
  createDefaultAppearanceSettings,
  CURATED_THEMES,
  resolveActivePalette,
} from '../../src/theme_and_layout.ts';

test('contrast ratio matches WCAG reference values', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 10) / 10, 21);
  assert.equal(Math.round(contrastRatio('#777777', '#ffffff') * 100) / 100, 4.48);
});

test('ensureContrast leaves passing colors untouched and fixes failing ones minimally', () => {
  assert.equal(ensureContrast('#111111', ['#ffffff'], 4.5), '#111111');
  const fixed = ensureContrast('#9a9a9a', ['#ffffff', '#f4f4f4'], 4.5);
  assert.ok(contrastRatio(fixed, '#f4f4f4') >= 4.5);
  assert.ok(contrastRatio(fixed, '#f4f4f4') < 5.2, 'should not over-darken');
  const onDark = ensureContrast('#334155', ['#0b1220'], 4.5);
  assert.ok(contrastRatio(onDark, '#0b1220') >= 4.5);
});

test('there are exactly 40 curated palettes (24 Looseleaf + 16 Classic/Studio)', () => {
  assert.equal(CURATED_THEMES.length, 40);
  assert.equal(CURATED_THEMES.filter((t) => t.looseleafStyle).length, 24);
});

test('every curated palette clears WCAG AA for text, muted and link ink on all chrome surfaces', () => {
  const failures: string[] = [];
  for (const theme of CURATED_THEMES) {
    const resolved = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id });
    for (const pair of paletteContrastPairs(resolved)) {
      const r = contrastRatio(pair.fg, pair.bg);
      if (r < WCAG_AA_NORMAL) failures.push(`${theme.id} ${pair.label} ${r.toFixed(2)}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('high-contrast palettes reach AAA', () => {
  for (const id of ['hc-light', 'hc-dark'] as const) {
    const resolved = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: id });
    assert.equal(auditPaletteContrast(resolved).level, 'AAA', id);
    assert.ok(auditPaletteContrast(resolved).minRatio >= WCAG_AAA_NORMAL);
  }
});

test('harmonizing keeps palette identity (only ink tokens change)', () => {
  const t = CURATED_THEMES.find((x) => x.id === 'solarized-light')!;
  const h = harmonizePaletteContrast(t);
  assert.equal(h.surface, t.surface);
  assert.equal(h.base, t.base);
  assert.notEqual(h.link, t.link);
});

test('custom themes are harmonized too', () => {
  const s = createDefaultAppearanceSettings();
  s.themeId = 'custom';
  s.customColors = { base: '#cccccc', surface: '#ffffff', text: '#aaaaaa', accent: '#ffcc00' };
  assert.notEqual(auditPaletteContrast(resolveActivePalette(s)).level, 'fail');
});

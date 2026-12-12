import test from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio } from '../../src/a11y_contrast.ts';
import { createDefaultAppearanceSettings, looseleafColors, resolveActivePalette } from '../../src/theme_appearance.ts';
import { CURATED_THEMES } from '../../src/theme_palettes.ts';

test('the default desktop uses the Sage and Cream stocks, writing ink and marker', () => {
  const palette = resolveActivePalette(createDefaultAppearanceSettings());
  const p = looseleafColors(palette);
  assert.equal(palette.id, 'looseleaf');
  assert.deepEqual(['desk', 'paper', 'slip', 'card', 'pad', 'photo', 'ink', 'hi', 'action-color'].map(
    name => p[`--ll-${name}`]
  ), ['#a8c8bb', '#f8f5ee', '#fbf8f1', '#fbf6e9', '#f8f2de', '#fffdf6', '#2a2420', '#f8dc4c', '#df6b3c']);
});

test('legible marker, controls and ink on each light and dark Looseleaf stock', () => {
  const themes = CURATED_THEMES.filter(t => t.looseleafStyle);
  assert.ok(themes.some(t => t.scheme === 'light') && themes.some(t => t.scheme === 'dark'));
  for (const theme of themes) {
    const palette = resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id });
    const p = looseleafColors(palette);
    const check = (fg: string, bg: string, target: number) => {
      const ratio = contrastRatio(p[`--ll-${fg}`], p[`--ll-${bg}`]);
      assert.ok(ratio >= target, `${theme.id} ${fg} on ${bg} has contrast ${ratio.toFixed(2)}`);
    };
    for (const stock of ['desk', 'paper', 'paper-shade', 'slip', 'card', 'pad', 'photo', 'check',
      'hi', 'hover-wash', 'sticky-yellow']) {
      for (const ink of ['ink', 'ink-soft', 'ink-you']) check(ink, stock, 4.5);
      check('control-color', stock, 3);
    }
    check('action-text', 'action-color', 4.5);
  }
});

test('custom Looseleaf marker ink adapts even when the chosen accent matches the text', () => {
  const s = createDefaultAppearanceSettings();
  for (const accent of ['#2a2420', '#777777', '#faefa2', '#fffffa']) {
    const p = looseleafColors(resolveActivePalette({
      ...s, themeId: 'custom', customColors: { ...s.customColors, accent },
    }));
    assert.equal(p['--ll-action-color'], accent);
    assert.ok(contrastRatio(p['--ll-action-text'], accent) >= 4.5);
  }
});

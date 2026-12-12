import test from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, parseHexColor, toHexColor } from '../../src/a11y_contrast.ts';
import { createDefaultAppearanceSettings, looseleafColors, resolveActivePalette } from '../../src/theme_appearance.ts';
import { computeScaleColor } from '../../src/office_calc_model.ts';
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
      const { r, g, b } = parseHexColor(p[`--ll-${stock}`]);
      const edge = theme.scheme === 'dark' ? 255 : 0;
      const tint = (v: number) => v + (edge - v) * 9 / 255;
      const textured = toHexColor({ r: tint(r), g: tint(g), b: tint(b) });
      assert.ok(contrastRatio(p['--ll-warning'], textured) >= 4.5, `${theme.id} warning on ${stock}${textured}`);
    }
    check('action-text', 'action-color', 4.5);
  }
});

test('Calc color scales keep readable numbers on every Looseleaf paper', () => {
  for (const theme of CURATED_THEMES.filter(t => t.looseleafStyle)) {
    const colors = looseleafColors(resolveActivePalette({ ...createDefaultAppearanceSettings(), themeId: theme.id }));
    const paper = parseHexColor(colors['--ll-paper']);
    for (const scale of ['viridis', 'coolwarm', 'gyr'] as const) {
      for (let n = 0; n <= 100; n++) {
        const tint = computeScaleColor(n / 100, scale)!;
        const [r, g, b, alpha] = tint.bg.slice(5, -1).split(',').map(Number);
        const background = toHexColor({
          r: paper.r + (r - paper.r) * alpha,
          g: paper.g + (g - paper.g) * alpha,
          b: paper.b + (b - paper.b) * alpha,
        });
        const ratio = contrastRatio(colors['--ll-ink'], background);
        assert.ok(ratio >= 4.5, `${theme.id} ${scale} at ${n}% has contrast ${ratio.toFixed(2)}`);
      }
    }
  }
});

test('custom paper keeps the index, sheet and controls legible without changing saved swatches', () => {
  const s = createDefaultAppearanceSettings();
  for (const surface of ['#111111', '#ffffff', '#717171', '#787878', '#1f9717', '#0000ff', '#fc005e']) {
    for (const base of [s.customColors.base, '#101010', '#fcfcfc', '#927488', '#009600']) {
      const customColors = { ...s.customColors, base, surface };
      const palette = resolveActivePalette({ ...s, themeId: 'custom', customColors });
      const p = looseleafColors(palette);
      assert.deepEqual(customColors, { ...s.customColors, base, surface });
      for (const stock of ['desk', 'desk-deep', 'paper', 'paper-shade', 'slip', 'card', 'pad', 'photo',
        'check', 'hi', 'hover-wash', 'sticky-yellow']) {
        for (const ink of ['ink', 'ink-soft', 'ink-you', 'warning', 'control-color',
          'studio-spruce', 'studio-blue', 'studio-plum', 'studio-clay']) {
          const ratio = contrastRatio(p[`--ll-${ink}`], p[`--ll-${stock}`]);
          assert.ok(ratio >= (ink === 'control-color' ? 3 : 4.5), `${base}/${surface} ${ink} on ${stock}: ${ratio}`);
        }
      }
    }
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

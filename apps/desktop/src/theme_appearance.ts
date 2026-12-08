// Appearance settings: load/save, palette resolution and applying the theme, typography and scale to the DOM.

import { contrastRatio, ensureContrast, harmonizePaletteContrast } from './a11y_contrast';
import {
  CURATED_THEMES,
  type LooseleafPenWeightId,
  type LooseleafRuleStyleId,
  mixHex,
  type PdfPaperTintId,
  relativeLuminance,
  type ThemeId,
  type ThemePaletteTokens,
  type UiDensityId,
  type UiFontFamilyId,
  type WorkspacePresetId,
} from './theme_palettes';
import { findTheme } from './theme_gallery';
import { computeSkinTokens } from './theme_skin';
import { preserveUnreadable, readLocal, saveLocal, saveLocalJson } from './local_store';

export interface CustomThemeColors {
  base: string;
  surface: string;
  text: string;
  accent: string;
  looseleafMode?: boolean;
}

export interface AppearanceSettings {
  themeId: ThemeId;
  customColors: CustomThemeColors;
  uiFontFamily: UiFontFamilyId;
  uiScalePct: number; // 90..150
  uiDensity: UiDensityId;
  llRuleStyle: LooseleafRuleStyleId;
  llPenWeight: LooseleafPenWeightId;
  llHandCorners: boolean;
  pdfPaperTint: PdfPaperTintId;
  readingRulerEnabled: boolean;
  minimapEnabled: boolean;
  activePreset: WorkspacePresetId;
}

const APPEARANCE_STORAGE_KEY = 'folio_appearance_v7';
const LOOSELEAF_DEFAULT_MIGRATION_KEY = 'folio_looseleaf_default_v090';

export function createDefaultAppearanceSettings(): AppearanceSettings {
  return {
    themeId: 'looseleaf',
    customColors: {
      base: '#a8c8bb',
      surface: '#f8f5ee',
      text: '#2a2420',
      accent: '#df6b3c',
      looseleafMode: true,
    },
    uiFontFamily: 'system',
    uiScalePct: 100,
    uiDensity: 'comfortable',
    llRuleStyle: 'ruled',
    llPenWeight: 'fountain',
    llHandCorners: true,
    pdfPaperTint: 'white',
    readingRulerEnabled: false,
    minimapEnabled: true,
    activePreset: 'balanced',
  };
}

export function loadAppearanceSettings(): AppearanceSettings {
  const def = createDefaultAppearanceSettings();
  try {
    const raw = readLocal(APPEARANCE_STORAGE_KEY);
    if (!raw) {
      saveLocal(LOOSELEAF_DEFAULT_MIGRATION_KEY, '1', 'the appearance settings');
      return def;
    }
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not saved appearance settings');
    const merged: AppearanceSettings = {
      ...def,
      ...parsed,
      customColors: { ...def.customColors, ...(parsed.customColors ?? {}) },
    };
    if (!readLocal(LOOSELEAF_DEFAULT_MIGRATION_KEY)) {
      saveLocal(LOOSELEAF_DEFAULT_MIGRATION_KEY, '1', 'the appearance settings');
      if (!parsed.themeId || parsed.themeId === 'qiqqa-blue') {
        merged.themeId = 'looseleaf';
        saveAppearanceSettings(merged);
      }
    }
    return merged;
  } catch {
    preserveUnreadable(APPEARANCE_STORAGE_KEY, 'appearance settings');
    return def;
  }
}

export function saveAppearanceSettings(s: AppearanceSettings) {
  if (saveLocalJson(APPEARANCE_STORAGE_KEY, s, 'the appearance settings')) {
    saveLocal(LOOSELEAF_DEFAULT_MIGRATION_KEY, '1', 'the appearance settings');
  }
}

/**
 * Resolves the active palette and lifts its ink (text, muted pencil, link) to WCAG AA
 * (AAA for high-contrast themes) against every paper/desk surface it is painted on.
 */
export function resolveActivePalette(s: AppearanceSettings): ThemePaletteTokens {
  const raw = resolveRawPalette(s);
  // Gallery themes also paint text on the darker chrome shade (hover strips, library banners).
  return harmonizePaletteContrast(raw, raw.skin ? [raw.verydark] : []);
}

function resolveRawPalette(s: AppearanceSettings): ThemePaletteTokens {
  if (s.themeId !== 'custom') {
    return findTheme(s.themeId) ?? CURATED_THEMES[0];
  }
  const c = s.customColors;
  const isDark = relativeLuminance(c.surface) < 0.42;
  const pole = isDark ? '#ffffff' : '#000000';
  const oppPole = isDark ? '#000000' : '#ffffff';
  const isLl = c.looseleafMode !== false;
  return {
    id: 'custom',
    name: 'Custom User Theme',
    category: 'Classic & Daylight',
    scheme: isDark ? 'dark' : 'light',
    looseleafStyle: isLl,
    llMarker: c.accent,
    llHi: isDark ? mixHex(c.accent, c.surface, 0.65) : '#f8dc4c',
    base: c.base,
    light: mixHex(c.base, oppPole, isDark ? 0.12 : 0.42),
    verylight: mixHex(c.base, oppPole, isDark ? 0.2 : 0.72),
    verydark: mixHex(c.base, pole, 0.12),
    veryverydark: mixHex(c.base, pole, 0.34),
    surface: c.surface,
    text: c.text,
    muted: mixHex(c.text, c.surface, 0.32),
    link: c.accent,
    bibtexOk: isDark ? '#163826' : '#dcfce7',
    bibtexMissing: mixHex(c.surface, c.base, 0.5),
    bibtexErr: isDark ? '#451d23' : '#fee2e2',
  };
}

const FONT_STACKS: Record<UiFontFamilyId, string> = {
  system:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', Roboto, 'Helvetica Neue', Arial, sans-serif",
  looseleaf:
    "'Kevin Sans Hand', 'Kevin Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  humanist: "'Calibri', 'Optima', 'Candara', 'Segoe UI', sans-serif",
  serif: "'Georgia', 'Cambria', 'Charter', 'Times New Roman', serif",
  mono: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', 'Consolas', monospace",
  dyslexic: "'Verdana', 'Trebuchet MS', 'Comic Sans MS', sans-serif",
};

export function applyAppearanceSettingsToDom(s: AppearanceSettings) {
  const pal = resolveActivePalette(s);
  const root = document.documentElement;
  const isLl = Boolean(pal.looseleafStyle);
  const isDark = pal.scheme === 'dark';

  root.setAttribute('data-theme', isDark ? 'dark' : 'qiqqa');
  root.setAttribute('data-color-scheme', pal.scheme);
  root.setAttribute('data-v7-theme', pal.id);
  root.setAttribute('data-q-theme', pal.id);
  root.setAttribute('data-ll-style', isLl ? '1' : '0');
  root.setAttribute('data-ll-rule', s.llRuleStyle || 'ruled');
  root.setAttribute('data-ll-pen', s.llPenWeight || 'fountain');
  root.setAttribute('data-ll-corners', s.llHandCorners !== false ? 'hand' : 'crisp');
  root.setAttribute('data-density', s.uiDensity);
  root.setAttribute('data-paper-tint', s.pdfPaperTint);
  // Theme Gallery skins: component shapes in theme_skins.css, fills from contrast-checked --sk-* tokens.
  const skin = !isLl && pal.skin ? pal.skin : 'none';
  root.setAttribute('data-skin', skin);
  root.setAttribute('data-sk-pattern', skin === 'none' ? 'none' : (pal.pattern ?? 'none'));
  const skinTokens = skin !== 'none' ? computeSkinTokens(pal) : undefined;
  if (skinTokens) {
    for (const [k, v] of Object.entries(skinTokens.vars)) root.style.setProperty(k, v);
  } else {
    // Looseleaf and Classic themes carry no skin: drop any --sk-* left by a previous gallery theme.
    for (const k of Array.from(root.style)) if (k.startsWith('--sk-')) root.style.removeProperty(k);
  }
  root.style.colorScheme = pal.scheme;

  const onLink = contrastRatio('#0f172a', pal.link) > contrastRatio('#ffffff', pal.link) ? '#0f172a' : '#ffffff';

  // Classic Qiqqa CSS tokens (--q-*)
  root.style.setProperty('--q-base', pal.base);
  root.style.setProperty('--q-light', pal.light);
  root.style.setProperty('--q-verylight', pal.verylight);
  root.style.setProperty('--q-verydark', pal.verydark);
  root.style.setProperty('--q-veryverydark', pal.veryverydark);
  root.style.setProperty('--q-surface', pal.surface);
  root.style.setProperty('--q-text', pal.text);
  root.style.setProperty('--q-muted', pal.muted);
  root.style.setProperty('--q-link', pal.link);
  root.style.setProperty('--q-accent', pal.link);
  // 3D shelf spines: white lettering on a dark spine tinted with the palette's link colour (≥ 7:1).
  root.style.setProperty('--q-spine-start', '#111827');
  root.style.setProperty('--q-spine-end', ensureContrast(mixHex(pal.link, '#111827', 0.55), ['#ffffff'], 7));
  root.style.setProperty(
    '--q-wordmark',
    ensureContrast(
      pal.link,
      [pal.base, pal.light, pal.verylight, pal.verydark, pal.surface, mixHex(pal.base, pal.scheme === 'dark' ? '#000000' : '#1f2937', 0.14)],
      4.5
    )
  );
  root.style.setProperty('--q-on-link', onLink);
  root.style.setProperty('--q-bibtex-ok', pal.bibtexOk);
  root.style.setProperty('--q-bibtex-missing', pal.bibtexMissing);
  root.style.setProperty('--q-bibtex-err', pal.bibtexErr);
  // Semantic status inks (ratings, FSRS intervals, pass/warn/fail) tuned to ≥ 4.5:1 on every surface.
  const statusBgs = [pal.surface, pal.light, pal.verylight, pal.base, pal.verydark, ...Object.values(skinTokens?.textFills ?? {})];
  const statusTarget = pal.id.startsWith('hc-') ? 7 : 4.5;
  root.style.setProperty('--q-star', ensureContrast(pal.scheme === 'dark' ? '#fbbf24' : '#b45309', statusBgs, statusTarget));
  root.style.setProperty('--q-danger-text', ensureContrast(pal.scheme === 'dark' ? '#f87171' : '#b91c1c', statusBgs, statusTarget));
  root.style.setProperty('--q-warn-text', ensureContrast(pal.scheme === 'dark' ? '#fbbf24' : '#b45309', statusBgs, statusTarget));
  root.style.setProperty('--q-ok-text', ensureContrast(pal.scheme === 'dark' ? '#4ade80' : '#15803d', statusBgs, statusTarget));
  // Placeholders are read as text, so they meet the same contrast as other text on every field background.
  root.style.setProperty(
    '--q-placeholder',
    ensureContrast(pal.muted, [...statusBgs, pal.scheme === 'dark' ? '#111111' : '#ffffff'], statusTarget)
  );
  root.style.setProperty('--q-info-text', ensureContrast(pal.scheme === 'dark' ? '#93c5fd' : '#1d4ed8', statusBgs, statusTarget));

  // Looseleaf Stationer CSS tokens (--ll-*) so all 24 Looseleaf combinations render matching paper/desk/ink/marker!
  if (isLl) {
    const marker = pal.llMarker ?? pal.link;
    const hi = pal.llHi ?? (isDark ? mixHex(marker, pal.surface, 0.68) : '#f8dc4c');
    const penPx = s.llPenWeight === 'fine' ? '1.15px' : s.llPenWeight === 'bold' ? '2.15px' : '1.55px';
    root.style.setProperty('--ll-desk', pal.base);
    root.style.setProperty('--ll-desk-deep', mixHex(pal.base, isDark ? '#000000' : '#1f2937', 0.14));
    root.style.setProperty('--ll-paper', pal.surface);
    root.style.setProperty('--ll-paper-shade', mixHex(pal.surface, pal.text, 0.08));
    root.style.setProperty('--ll-slip', pal.verylight);
    root.style.setProperty('--ll-card', mixHex(pal.surface, pal.light, 0.35));
    root.style.setProperty('--ll-pad', pal.light);
    root.style.setProperty('--ll-photo', isDark ? mixHex(pal.surface, '#ffffff', 0.05) : mixHex(pal.surface, '#ffffff', 0.65));
    root.style.setProperty('--ll-ink', pal.text);
    root.style.setProperty('--ll-ink-soft', pal.muted);
    root.style.setProperty('--ll-ink-you', pal.link);
    root.style.setProperty('--ll-pencil-mark', isDark ? mixHex(pal.text, pal.surface, 0.45) : mixHex(pal.text, pal.surface, 0.42));
    root.style.setProperty('--ll-marker', marker);
    root.style.setProperty('--ll-hi', hi);
    root.style.setProperty('--ll-hover-wash', isDark ? mixHex(hi, pal.surface, 0.38) : mixHex(hi, '#ffffff', 0.55));
    // Every stop of the primary-button marker gradient keeps the ink at ≥ 4.5:1, so button labels stay readable.
    const towards = isDark ? pal.surface : '#ffffff';
    const legibleStop = (c: string) => {
      let w = 0;
      let out = c;
      while (contrastRatio(pal.text, out) < 4.6 && w < 1) {
        w += 0.06;
        out = mixHex(c, towards, w);
      }
      return out;
    };
    const stops = isDark
      ? [mixHex(marker, pal.surface, 0.56), mixHex(marker, pal.surface, 0.44), mixHex(hi, pal.surface, 0.3)]
      : [mixHex(marker, '#ffffff', 0.48), mixHex(marker, '#ffffff', 0.34), mixHex(hi, '#ffffff', 0.36)];
    const [g0, g1, g2] = stops.map(legibleStop);
    root.style.setProperty('--ll-primary-grad', `linear-gradient(104deg, ${g0} 0%, ${g1} 52%, ${g2} 100%)`);
    root.style.setProperty('--ll-sticky-yellow', isDark ? mixHex('#fbbf24', pal.surface, 0.72) : mixHex(hi, '#ffffff', 0.25));
    root.style.setProperty('--ll-rule-blue', pal.llRuleBlue ?? (isDark ? '#3c5a78' : '#8fb0d4'));
    root.style.setProperty('--ll-rule-red', pal.llRuleRed ?? (isDark ? '#9e514b' : '#d9776a'));
    root.style.setProperty('--ll-pen-w', penPx);
    root.style.setProperty(
      '--ll-radius-hand',
      s.llHandCorners !== false ? '3px 8px 4px 7px / 7px 4px 8px 3px' : '4px'
    );
    root.style.setProperty(
      '--ll-radius-card',
      s.llHandCorners !== false ? '4px 9px 5px 8px / 8px 5px 9px 4px' : '6px'
    );
  }

  // Studio Extended CSS tokens (--bg-*, --ink-*, --accent-*, --paper-*) so Word, Excel, Notes, Ink & FSRS match seamlessly!
  root.style.setProperty('--bg-canvas', pal.verylight);
  root.style.setProperty('--bg-surface', pal.surface);
  root.style.setProperty('--bg-surface-2', pal.light);
  root.style.setProperty('--bg-chrome', pal.base);
  root.style.setProperty('--bg-chrome-hover', pal.verydark);
  root.style.setProperty('--bg-selected', mixHex(pal.link, pal.surface, 0.84));
  root.style.setProperty('--paper-bg', pal.surface);
  root.style.setProperty('--paper-line', pal.verydark);
  root.style.setProperty('--border-hairline', pal.verydark);
  root.style.setProperty('--border-strong', pal.veryverydark);
  root.style.setProperty('--ink-primary', pal.text);
  root.style.setProperty('--ink-secondary', pal.muted);
  root.style.setProperty('--ink-muted', pal.muted);
  root.style.setProperty('--accent-primary', pal.link);
  root.style.setProperty('--accent-primary-soft', mixHex(pal.link, pal.surface, 0.86));
  // Status inks are used as text, so they get the same contrast-checked values as --q-ok-text / --q-danger-text.
  root.style.setProperty('--accent-success', ensureContrast(isDark ? '#4ade80' : '#15803d', statusBgs, statusTarget));
  root.style.setProperty('--accent-danger', ensureContrast(isDark ? '#f87171' : '#b91c1c', statusBgs, statusTarget));

  // Typography & Scale (auto-selects Looseleaf's hand-lettered Kevin Sans when any Looseleaf palette is active & font is Default)
  const effectiveFontId: UiFontFamilyId =
    isLl && s.uiFontFamily === 'system' ? 'looseleaf' : s.uiFontFamily;
  const fontStack =
    s.uiFontFamily === 'system' && pal.fontStack ? pal.fontStack : (FONT_STACKS[effectiveFontId] ?? FONT_STACKS.system);
  const scale = Math.max(0.9, Math.min(1.5, (s.uiScalePct || 100) / 100));
  root.style.setProperty('--ui-font-sans', fontStack);
  root.style.setProperty('--font-sans', fontStack);
  root.style.setProperty('--ui-scale', String(scale));
  root.style.setProperty('--ui-base-px', `${(12 * scale).toFixed(2)}px`);
  lastUiScale = scale;
  applyResponsiveTextFactor();
  if (!textFactorListener && typeof window !== 'undefined') {
    textFactorListener = true;
    window.addEventListener('resize', applyResponsiveTextFactor);
  }
  return pal;
}

let lastUiScale = 1;
let textFactorListener = false;

/**
 * --q-fs multiplies every small inline font size: 1 up to 1600 px wide, growing to 1.4 at 2240 px and above,
 * times the user's Text & Control Scale. Small text also never drops below 11 px.
 */
function applyResponsiveTextFactor() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const widthFactor = Math.max(1, Math.min(1.4, window.innerWidth / 1600));
  document.documentElement.style.setProperty('--q-fs', (widthFactor * lastUiScale).toFixed(3));
}

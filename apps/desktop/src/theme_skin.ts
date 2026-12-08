// Skin tokens for gallery themes: every fill a skin paints behind text, contrast-checked against the
// palette's ink. Pure functions (no DOM), unit-tested in Node; theme_appearance writes them as --sk-* vars.

import { contrastRatio, ensureContrast, isHighContrastPaletteId } from './a11y_contrast';
import { mixHex, type ThemePaletteTokens } from './theme_palettes';

/** WCAG 1.4.11 non-text contrast (3:1) plus a small margin. */
export const NON_TEXT_TARGET = 3.1;

export interface SkinTokens {
  /** CSS custom properties to set on <html>. */
  vars: Record<string, string>;
  /** Background fills that carry palette text, muted text and links. */
  textFills: Record<string, string>;
  /** Outline colours (non-text, 3:1) and the fills they must stand out from. */
  edges: string[];
  edgeBgs: string[];
  /** Selection / active-state markers (accent and title stripe), 3:1 against every fill. */
  markers: string[];
  /** The primary-button fill and the ink drawn on it. */
  primaryFills: string[];
  onPrimary: string;
}

/** Moves a fill away from the inks until each ink reaches `ratio` on it (fills that already pass are unchanged). */
export function fillFor(fill: string, inks: string[], ratio: number): string {
  return ensureContrast(fill, inks, ratio);
}

export function computeSkinTokens(pal: ThemePaletteTokens): SkinTokens {
  const dark = pal.scheme === 'dark';
  // A small margin over AA (4.5) / AAA (7) so rounding in the browser never tips a pair under the line.
  const target = isHighContrastPaletteId(pal.id) ? 7.1 : 4.6;
  const inks = [pal.text, pal.muted, pal.link];
  const fill = (c: string) => fillFor(c, inks, target);
  const rawAccent = pal.llMarker ?? pal.link;
  const rawTitle = pal.titleColor ?? rawAccent;
  const toward = dark ? '#000000' : '#ffffff';

  const accent = rawAccent;
  const title = rawTitle;
  const textFills: Record<string, string> = {
    '--sk-btn-bg': fill(dark ? mixHex(pal.light, '#ffffff', 0.04) : mixHex(pal.surface, '#ffffff', 0.4)),
    '--sk-btn-bg2': fill(pal.light),
    '--sk-btn-hover': fill(mixHex(pal.light, accent, dark ? 0.16 : 0.12)),
    '--sk-selected-bg': fill(mixHex(pal.surface, accent, dark ? 0.24 : 0.2)),
    '--sk-head-bg': fill(mixHex(pal.light, title, dark ? 0.22 : 0.16)),
    '--sk-field-bg': fill(dark ? mixHex(pal.surface, '#000000', 0.18) : mixHex(pal.surface, '#ffffff', 0.7)),
    '--sk-chrome-bg': fill(pal.base),
    '--sk-chrome-bg2': fill(mixHex(pal.base, toward, 0.18)),
    '--sk-rule': fill(mixHex(pal.light, pal.link, dark ? 0.2 : 0.14)),
  };

  // Primary buttons: the accent fill with whichever of white / near-black / ink reads best, then the
  // fill is nudged (keeping its hue) until that ink clears the target on every gradient stop.
  const p0 = rawAccent;
  const p1 = mixHex(rawAccent, dark ? '#000000' : '#ffffff', 0.18);
  const candidates = ['#ffffff', '#111111', pal.text];
  const onPrimary = candidates.reduce((best, c) =>
    Math.min(contrastRatio(c, p0), contrastRatio(c, p1)) > Math.min(contrastRatio(best, p0), contrastRatio(best, p1)) ? c : best
  );
  const primaryFills = [p0, p1].map((c) => ensureContrast(c, [onPrimary], target));

  // Decorative strokes (no text on them): edges, bevel light/shade and title stripes. Outline-led skins
  // draw in ink; soft skins (clay, sculpt, paper cut, glass) keep a quiet edge that still outlines controls.
  const skin = pal.skin ?? 'none';
  const inkEdge = ['sketch', 'brutal', 'sticker', 'onebit', 'pixel', 'riso'].includes(skin);
  const strong = inkEdge ? pal.text : skin === 'scifi' ? pal.link : pal.veryverydark;
  const lo2 = dark ? mixHex(pal.base, '#000000', 0.5) : mixHex(pal.base, '#000000', 0.25);
  // Selection markers, active-tab bars and title stripes are the only cue for state: also 3:1 (WCAG 1.4.11).
  const markerBgs = [pal.surface, pal.light, pal.verylight, pal.base, ...Object.values(textFills)];
  const accentMark = ensureContrast(rawAccent, markerBgs, NON_TEXT_TARGET);
  const titleMark = ensureContrast(rawTitle, markerBgs, NON_TEXT_TARGET);
  // Control outlines are non-text UI (WCAG 1.4.11): at least 3:1 against every fill they border.
  const edgeBgs = [pal.surface, pal.light, pal.verylight, pal.base, ...Object.values(textFills)];
  const outline = (c: string) => ensureContrast(c, edgeBgs, NON_TEXT_TARGET);
  const soft = outline(mixHex(strong, pal.surface, 0.45));
  const edge = ['clay', 'neumorph', 'papercut', 'glass'].includes(skin) ? soft : outline(strong);
  const vars: Record<string, string> = {
    ...textFills,
    '--sk-primary-bg': primaryFills[0],
    '--sk-primary-bg2': primaryFills[1],
    '--sk-on-primary': onPrimary,
    '--sk-edge': edge,
    '--sk-edge-soft': skin === 'pixel' ? outline(lo2) : soft,
    '--sk-title': titleMark,
    '--sk-accent': accentMark,
    '--sk-hi': dark ? mixHex(pal.light, '#ffffff', 0.22) : '#ffffff',
    '--sk-lo': dark ? '#000000' : mixHex(pal.base, '#000000', 0.45),
    '--sk-lo2': lo2,
    '--sk-shadow-ink': dark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.2)',
    '--sk-glow': mixHex(pal.link, pal.surface, 0.35),
  };
  return {
    vars,
    textFills,
    primaryFills,
    onPrimary,
    edges: [vars['--sk-edge'], vars['--sk-edge-soft']],
    edgeBgs,
    markers: [accentMark, titleMark],
  };
}

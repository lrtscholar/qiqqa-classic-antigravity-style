// v1.1.0 WCAG 2.2 contrast engine for every Looseleaf, Classic Qiqqa and Studio palette.
//
// Palettes keep their hand-picked character: `harmonizePaletteContrast` only nudges the
// foreground ink (text, muted pencil, link ink) toward the palette's own pole until it clears
// WCAG AA (4.5:1) against every chrome surface it is painted on (paper, slip, pad and desk).
// High-contrast palettes are lifted to AAA (7:1). Pure functions, no DOM: unit-tested in Node.

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export const WCAG_AA_NORMAL = 4.5;
export const WCAG_AA_LARGE = 3;
export const WCAG_AAA_NORMAL = 7;

export function parseHexColor(hex: string): RgbColor {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0,
  };
}

export function toHexColor(c: RgbColor): string {
  const h = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** WCAG 2.x relative luminance (sRGB). */
export function wcagLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two opaque colors (1..21). */
export function contrastRatio(fgHex: string, bgHex: string): number {
  const a = wcagLuminance(fgHex);
  const b = wcagLuminance(bgHex);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mix(a: RgbColor, b: RgbColor, w: number): RgbColor {
  return { r: a.r * (1 - w) + b.r * w, g: a.g * (1 - w) + b.g * w, b: a.b * (1 - w) + b.b * w };
}

/**
 * Returns the closest variant of `fgHex` (mixed toward black on light paper, white on dark paper)
 * whose contrast against *every* background in `bgHexes` reaches `minRatio`. Returns `fgHex`
 * unchanged when it already passes, so curated palettes are only touched where they fail.
 */
export function ensureContrast(fgHex: string, bgHexes: string[], minRatio: number): string {
  const passes = (hex: string) => bgHexes.every((bg) => contrastRatio(hex, bg) >= minRatio);
  if (passes(fgHex)) return fgHex;
  const avgBgLum = bgHexes.reduce((s, bg) => s + wcagLuminance(bg), 0) / Math.max(1, bgHexes.length);
  const pole: RgbColor = avgBgLum > 0.18 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  const fg = parseHexColor(fgHex);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (passes(toHexColor(mix(fg, pole, mid)))) hi = mid;
    else lo = mid;
  }
  return toHexColor(mix(fg, pole, hi));
}

export interface ContrastPaletteLike {
  id: string;
  scheme: 'light' | 'dark';
  base: string;
  light: string;
  verylight: string;
  surface: string;
  text: string;
  muted: string;
  link: string;
}

/** Text/background pairs the UI actually paints (paper, slip cards, pads, desk chrome & status bar). */
export function paletteContrastPairs(p: ContrastPaletteLike): { label: string; fg: string; bg: string }[] {
  const out: { label: string; fg: string; bg: string }[] = [];
  const bgs: [string, string][] = [
    ['surface', p.surface],
    ['verylight', p.verylight],
    ['light', p.light],
    ['base', p.base],
  ];
  for (const [fgName, fg] of [
    ['text', p.text],
    ['muted', p.muted],
    ['link', p.link],
  ] as const) {
    for (const [bgName, bg] of bgs) {
      out.push({ label: `${fgName}/${bgName}`, fg, bg });
    }
  }
  return out;
}

export function isHighContrastPaletteId(id: string): boolean {
  return id === 'hc-light' || id === 'hc-dark';
}

/** Lifts text, muted and link ink so every painted pair clears AA (AAA for high-contrast themes). */
export function harmonizePaletteContrast<T extends ContrastPaletteLike>(p: T, extraBgs: string[] = []): T {
  const target = isHighContrastPaletteId(p.id) ? WCAG_AAA_NORMAL : WCAG_AA_NORMAL;
  const bgs = [p.surface, p.verylight, p.light, p.base, ...extraBgs];
  return {
    ...p,
    text: ensureContrast(p.text, bgs, target),
    muted: ensureContrast(p.muted, bgs, target),
    link: ensureContrast(p.link, bgs, target),
  };
}

export interface PaletteContrastReport {
  id: string;
  minRatio: number;
  worstPair: string;
  level: 'AAA' | 'AA' | 'fail';
}

export function auditPaletteContrast(p: ContrastPaletteLike): PaletteContrastReport {
  let minRatio = Infinity;
  let worstPair = '';
  for (const pair of paletteContrastPairs(p)) {
    const r = contrastRatio(pair.fg, pair.bg);
    if (r < minRatio) {
      minRatio = r;
      worstPair = pair.label;
    }
  }
  return {
    id: p.id,
    minRatio: Math.round(minRatio * 100) / 100,
    worstPair,
    level: minRatio >= WCAG_AAA_NORMAL ? 'AAA' : minRatio >= WCAG_AA_NORMAL ? 'AA' : 'fail',
  };
}

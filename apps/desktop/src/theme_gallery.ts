// Theme Gallery: whole-app themes beyond Looseleaf and Classic Qiqqa, each a palette plus a component skin.
//
// Every theme here is an original token set. Projects named in `inspiredBy` were used as visual references
// only; no code, CSS, fonts or images were copied from them (see docs/THEME_GALLERY.md for licenses and
// credits). Names avoid trademarks: a theme that recalls a vendor's desktop gets a generic name.
// Ink, muted and link colours are lifted to WCAG AA at runtime by harmonizePaletteContrast, and every skin
// fill is checked by computeSkinTokens (theme_skin.ts), so a palette's raw colours here can be expressive.

import {
  CURATED_THEMES,
  GALLERY_FAMILIES,
  type GalleryFamilyLabel,
  mixHex,
  type ThemeId,
  type ThemePaletteTokens,
  type ThemePatternId,
  type ThemeSkinId,
} from './theme_palettes';

/** System-only font stacks (no bundled fonts besides Looseleaf's Kevin Sans, which ships already). */
export const GALLERY_FONTS = {
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', Roboto, 'Helvetica Neue', Arial, sans-serif",
  hand: "'Kevin Sans Hand', 'Kevin Sans', 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', -apple-system, 'Segoe UI', sans-serif",
  typewriter: "'Courier Prime', 'American Typewriter', 'Courier New', Courier, monospace",
  serif: "'Charter', 'Iowan Old Style', 'Georgia', 'Cambria', 'Times New Roman', serif",
  book: "'ETBembo', 'Palatino Linotype', 'Book Antiqua', Palatino, 'Georgia', serif",
  latex: "'Latin Modern Roman', 'CMU Serif', 'Computer Modern Serif', 'Cambria', 'Times New Roman', serif",
  display: "'Didot', 'Bodoni 72', 'Bodoni MT', 'Playfair Display', 'Georgia', serif",
  grotesk: "'Helvetica Neue', 'Helvetica', 'Arial', 'Nimbus Sans', sans-serif",
  geometric: "'Futura', 'Century Gothic', 'Avenir Next', 'Avenir', 'Segoe UI', sans-serif",
  rounded: "'Nunito', 'Varela Round', 'Arial Rounded MT Bold', 'SF Pro Rounded', 'Segoe UI', sans-serif",
  humanist: "'Optima', 'Candara', 'Calibri', 'Segoe UI', sans-serif",
  retro: "'Tahoma', 'Verdana', 'MS Sans Serif', 'Geneva', 'Segoe UI', sans-serif",
  lucida: "'Lucida Grande', 'Lucida Sans Unicode', 'Segoe UI', 'Helvetica Neue', sans-serif",
  chicago: "'Chicago', 'Charcoal', 'Geneva', 'Verdana', 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', 'IBM Plex Mono', 'Cascadia Code', 'Fira Code', 'Consolas', monospace",
  pixel: "'Lucida Console', 'Courier New', 'Consolas', monospace",
  techno: "'Bank Gothic', 'Eurostile', 'Microgramma', 'Bahnschrift', 'Segoe UI', sans-serif",
} as const;
export type GalleryFontId = keyof typeof GALLERY_FONTS;

/** Default font for each skin, unless the theme names its own. */
const SKIN_FONT: Record<ThemeSkinId, GalleryFontId> = {
  none: 'system',
  stationery: 'serif',
  sketch: 'hand',
  sticker: 'hand',
  editorial: 'serif',
  academic: 'book',
  swiss: 'grotesk',
  modern: 'system',
  flat: 'system',
  soft: 'rounded',
  capsule: 'rounded',
  brutal: 'grotesk',
  riso: 'grotesk',
  clay: 'rounded',
  neumorph: 'rounded',
  papercut: 'humanist',
  glass: 'system',
  gloss: 'lucida',
  metal: 'lucida',
  bevel: 'retro',
  luna: 'retro',
  onebit: 'chicago',
  terminal: 'mono',
  pixel: 'pixel',
  scifi: 'techno',
};

interface GalleryOpts {
  /** Pane pattern. */
  p?: ThemePatternId;
  /** Font stack id (defaults to the skin's). */
  f?: GalleryFontId;
  /** Fill colour for primary buttons and markers (defaults to the accent). */
  m?: string;
  /** Title-bar / stripe colour (defaults to the accent). */
  t?: string;
  /** Visual reference(s) this theme was inspired by. */
  by?: string;
  /** One-line description shown in the picker. */
  d?: string;
}

/**
 * Builds a gallery palette from five colours, "desk paper pad ink accent":
 * desk = app chrome behind panes, paper = main surface, pad = sidebars and cards, ink = text, accent = links.
 */
function theme(
  family: GalleryFamilyLabel,
  id: `g-${string}`,
  name: string,
  skin: ThemeSkinId,
  scheme: 'L' | 'D',
  colors: string,
  o: GalleryOpts = {}
): ThemePaletteTokens {
  const [desk, paper, pad, ink, accent] = colors.trim().split(/\s+/);
  const dark = scheme === 'D';
  return {
    id,
    name,
    category: family,
    scheme: dark ? 'dark' : 'light',
    llMarker: o.m ?? accent,
    base: desk,
    light: pad,
    verylight: dark ? mixHex(pad, '#ffffff', 0.05) : mixHex(paper, '#ffffff', 0.5),
    verydark: dark ? mixHex(desk, '#000000', 0.25) : mixHex(paper, ink, 0.15),
    veryverydark: mixHex(ink, paper, dark ? 0.5 : 0.42),
    surface: paper,
    text: ink,
    muted: mixHex(ink, paper, 0.3),
    link: accent,
    bibtexOk: dark ? '#173826' : '#dcfce7',
    bibtexMissing: mixHex(paper, desk, 0.3),
    bibtexErr: dark ? '#451d23' : '#fee2e2',
    skin,
    pattern: o.p ?? 'none',
    fontStack: GALLERY_FONTS[o.f ?? SKIN_FONT[skin]],
    titleColor: o.t ?? o.m ?? accent,
    blurb: o.d ?? '',
    inspiredBy: o.by ?? '',
  };
}

const fam =
  (family: GalleryFamilyLabel) =>
  (id: `g-${string}`, name: string, skin: ThemeSkinId, scheme: 'L' | 'D', colors: string, o?: GalleryOpts) =>
    theme(family, id, name, skin, scheme, colors, o);

const ST = fam('Stationery Papers');
const HD = fam('Hand-Drawn & Sketch');
const ED = fam('Editorial & Academic Print');
const GW = fam('Design Gallery: Web & Dashboards');
const GM = fam('Design Gallery: Mobile Apps');
const TD = fam('Tactile & Dimensional');
const NB = fam('Bold & Neobrutalist');
const RD = fam('Retro Desktops');
const RT = fam('Terminals & Pixel Art');
const GD = fam('Graphic Design Movements');
const SF = fam('Sci-Fi & Neon');
const CP = fam('Community Presets');
const KP = fam('Multi-Theme Kit Palettes');

const EPH = 'Ephemera (MIT)';
const DMD = 'design-md gallery (MIT)';
const RDS = 'Retro Design System (MIT)';
const ARCA = 'Arca UI (license unverified: visual reference only)';
const TWK = 'adapted from tweakcn presets (Apache-2.0)';
const DSY = 'daisyUI themes (MIT)';

export const GALLERY_THEMES: ThemePaletteTokens[] = [
  // Stationery Papers: ruled inputs, folder tabs, typewriter buttons and ledger tables.
  ST('g-st-cream', 'Cream Stationery', 'stationery', 'L', '#d9cdb4 #fbf6ea #f4ecd8 #2b2418 #9a3412', { p: 'ruled', by: EPH, d: 'Cream writing paper, folder tabs and typewriter keys' }),
  ST('g-st-kraft', 'Kraft Envelope', 'stationery', 'L', '#c9ab84 #efe2cb #e3cfae #2a1d10 #7c2d12', { p: 'ruled', by: EPH, d: 'Brown kraft paper with stamped labels' }),
  ST('g-st-ledger', 'Green Ledger', 'stationery', 'L', '#bccdb3 #f6f8ef #e9f0dc #1f2a1c #166534', { p: 'ledger', f: 'typewriter', by: EPH, d: 'Accountant ledger columns in green ink' }),
  ST('g-st-blueprint', 'Blueprint Sheet', 'stationery', 'D', '#0b3a66 #124a80 #0f4274 #eaf2ff #9bd2ff', { p: 'grid', f: 'mono', by: EPH, d: 'White linework on cyanotype blue' }),
  ST('g-st-newsprint', 'Newsprint', 'stationery', 'L', '#d3cfc5 #f2efe7 #e7e3d8 #1a1a1a #b91c1c', { p: 'ruled', by: EPH, d: 'Grey pulp paper with red headline ink' }),
  ST('g-st-carbon', 'Carbon Copy', 'stationery', 'D', '#121418 #1c1f26 #23272f #ecedf0 #8fb3ff', { p: 'ruled', f: 'typewriter', by: EPH, d: 'Blue-black carbon paper, typed in white' }),
  ST('g-st-receipt', 'Thermal Receipt', 'stationery', 'L', '#dedcd6 #fdfdfb #f3f2ee #222222 #444444', { p: 'dots', f: 'typewriter', by: EPH, d: 'Till-roll paper with dotted tear lines' }),
  ST('g-st-airmail', 'Airmail Envelope', 'stationery', 'L', '#cfdcec #fbfaf5 #eef2f7 #14233a #b42318', { p: 'ruled', m: '#1d4ed8', by: EPH, d: 'Onionskin paper with red and blue airmail edging' }),

  ST('g-st-legal-pad', 'Legal Pad', 'stationery', 'L', '#d8cf9a #fdf6c3 #f7eeb0 #1f2a44 #b42318', { p: 'ruled', by: 'jawnpaper (license unverified: visual reference only)', d: 'Yellow legal pad with a red margin rule' }),
  ST('g-st-sticky', 'Sticky Note Yellow', 'stationery', 'L', '#e8dc8a #fff6a8 #fdef8c #262016 #9a4a00', { f: 'hand', by: 'jawnpaper (license unverified: visual reference only)', d: 'Stacked sticky notes in marker' }),
  ST('g-st-parchment', 'Parchment Callouts', 'stationery', 'L', '#e2d3b0 #f8f0dc #efe3c6 #2b2114 #8b3a1a', { m: '#d4a017', by: 'jawnpaper (license unverified: visual reference only)', d: 'Parchment with taped corners and ink stamps' }),
  ST('g-st-dot-journal', 'Dot-Grid Journal', 'stationery', 'L', '#dcd8cf #fbfaf6 #f3f1ea #22201c #2f5fb3', { p: 'dots', m: '#f2c94c', by: 'jawnpaper, Hugo Notebook (MIT)', d: 'Bullet-journal dots with a highlighter' }),
  ST('g-st-graph-pad', 'French Graph Pad', 'stationery', 'L', '#d6dde3 #fbfcfd #eef3f6 #1c2430 #c2410c', { p: 'grid', f: 'typewriter', t: '#ea580c', by: 'Bloc for Obsidian (MIT)', d: 'Graph-pad ruling, typewriter headings, an orange cover band' }),
  ST('g-st-field-guide', 'Paper Field Guide', 'stationery', 'L', '#e6dfcf #fbf7ec #f2ecdd #111111 #1f4fd1', { f: 'mono', by: 'The Paper Style Field Guide (reference only)', d: 'Cream stock, black and blue ink, mono labels' }),
  ST('g-st-dossier', 'Dossier Printout', 'stationery', 'L', '#dcd5c4 #f7f2e5 #ede6d4 #1c1a16 #7a2e12', { p: 'ledger', f: 'mono', by: 'Dossier UI (MIT)', d: 'Archival case file: numbered, ruled and monospaced' }),
  ST('g-st-dossier-dark', 'Dossier Night File', 'stationery', 'D', '#14130f #1c1a15 #23211b #ece5d2 #e3a857', { p: 'ledger', f: 'mono', by: 'Dossier UI (MIT)', d: 'The case file on dark stock' }),
  ST('g-st-papernote', 'Papernote Quiet', 'modern', 'L', '#e7e3da #fbfaf6 #f3f1eb #26231e #3d5a80', { p: 'dots', f: 'serif', by: 'Papernote UI (MIT)', d: 'Barely-there paper grain for long sessions' }),
  ST('g-st-papernote-dark', 'Papernote Night', 'modern', 'D', '#181714 #201e1a #282520 #ebe6dc #9cb8e0', { f: 'serif', by: 'Papernote UI (MIT)', d: 'Quiet paper character after dark' }),
  ST('g-st-fiber', 'Fibre Paper', 'papercut', 'L', '#ddd3c2 #f9f4ea #efe7d8 #2a241c #8a4b2a', { p: 'grain', by: 'Paper Shaders (Apache-2.0, technique reference)', d: 'Visible paper fibre and grain' }),
  // Hand-Drawn & Sketch: wobbly ink outlines, marker fills and stickers.
  HD('g-hd-paper-sketch', 'Wobbly Paper Sketch', 'sketch', 'L', '#e8e8e6 #ffffff #f6f6f4 #41403e #0b62c4', { p: 'ruled', by: 'PaperCSS (ISC)', d: 'Irregular pen borders on plain white paper' }),
  HD('g-hd-doodle', 'Doodle Notebook', 'sketch', 'L', '#efebe1 #fffdf7 #f7f3e8 #222222 #c2253b', { p: 'dots', by: 'DoodleCSS (MIT)', d: 'Marker doodles on a dot-grid notebook' }),
  HD('g-hd-wired', 'Wired Outline', 'sketch', 'L', '#e8ebef #ffffff #f1f3f5 #1b1b1b #3b5bdb', { by: 'wired-elements (MIT)', d: 'Rough wireframe outlines, nothing filled in' }),
  HD('g-hd-sketchy', 'Sketchy Marker', 'sketch', 'L', '#f1f1f0 #ffffff #f6f6f5 #212529 #333333', { m: '#ffe066', by: 'Bootswatch Sketchy (MIT)', d: 'Felt-tip outlines with a yellow highlighter' }),
  HD('g-hd-rough', 'Rough Pencil', 'sketch', 'L', '#ebe6dc #fbf9f4 #f3efe6 #262321 #c2410c', { p: 'grid', by: 'Sketchcn (MIT)', d: 'Rough pencil boxes where no two outlines match' }),
  HD('g-hd-wireframe-mono', 'Monochrome Wireframe', 'sketch', 'L', '#dedede #fafafa #efefef #111111 #3f3f3f', { f: 'mono', by: 'blackchalk (MIT)', d: 'Grey wireframe sketchbook for focused work' }),
  HD('g-hd-chalkboard', 'Chalkboard', 'sketch', 'D', '#1f2b24 #2a3a31 #324438 #f4f1e8 #f6e27f', { by: 'blackchalk (MIT)', d: 'Chalk lines on a green slate board' }),
  HD('g-hd-handdrawn-kit', 'Hand-Drawn Kit', 'sketch', 'L', '#f1eee8 #ffffff #f8f5ef #2d2a26 #2f6fdf', { by: 'handdrawn.css (CC0)', d: 'Quick hand-drawn controls with blue ink' }),
  HD('g-hd-sticker', 'Sticker Pop', 'sticker', 'L', '#ffd9e3 #fffaf0 #fff1c9 #2b1d3a #e03a7a', { by: 'PlopUI (MIT)', d: 'Die-cut stickers, washi tape and marker lettering' }),
  HD('g-hd-washi', 'Washi Scrapbook', 'sticker', 'L', '#cfe8e3 #fffdf8 #fdf0d5 #263238 #d1495b', { p: 'dots', m: '#f4a261', by: 'PlopUI (MIT)', d: 'Taped-down paper scraps in teal and coral' }),
  HD('g-hd-crayon', 'Crayon Box', 'sticker', 'L', '#fde9b8 #fffcf2 #fff4d6 #2a2116 #2563eb', { m: '#f97316', by: 'PlopUI (MIT)', d: 'Primary crayon colours on manila paper' }),

  HD('g-hd-notebook-blog', 'Notebook Blog', 'sketch', 'L', '#e6e3da #fdfcf8 #f5f3ec #2a2a2a #c0392b', { p: 'dots', m: '#ffe08a', by: 'Hugo Notebook (MIT)', d: 'Dotted notebook pages with pale marker accents' }),
  HD('g-hd-notebook-night', 'Notebook Blog Night', 'sketch', 'D', '#16181d #1e2128 #252932 #e9e6df #f2b8a0', { p: 'dots', by: 'Hugo Notebook (MIT)', d: 'The dotted notebook in dark mode' }),
  HD('g-hd-spiral', 'Spiral Scrapbook', 'sticker', 'L', '#f9cfe0 #fffaf3 #ffeef5 #2d1b26 #c2185b', { p: 'ruled', m: '#ff8fb8', by: 'Gelpen (Framer template terms: visual reference only)', d: 'Pink spiral cover, taped snapshots, torn paper' }),
  HD('g-hd-zine-collage', 'Zine Collage', 'riso', 'L', '#e9e2d3 #faf6ee #f1ebdf #141414 #c1121f', { p: 'halftone', m: '#ffd60a', f: 'typewriter', by: 'Zine Portfolio, defuss-shadcn (MIT)', d: 'Cut-out letters, stamps and ticket stubs' }),
  // Editorial & Academic Print: book serifs, sidenote margins and LaTeX looks.
  ED('g-ed-tufte', 'Tufte Handout', 'academic', 'L', '#ece7d6 #fffff8 #f7f4e6 #111111 #7a2e1c', { by: 'adapted from Tufte CSS (MIT)', d: 'Ivory handout paper and book serif' }),
  ED('g-ed-latex', 'LaTeX Article', 'academic', 'L', '#e4e4e4 #fffffe #f4f4f4 #111111 #990000', { f: 'latex', by: 'LaTeX.css (MIT)', d: 'A typeset journal article' }),
  ED('g-ed-latex-dark', 'LaTeX Article Dark', 'academic', 'D', '#121212 #1a1a1a #222222 #f0f0f0 #8ab4f8', { f: 'latex', by: 'LaTeX.css (MIT)', d: 'The typeset article, inverted for night reading' }),
  ED('g-ed-zine', 'Zine Mark', 'editorial', 'L', '#e8e3d8 #fbfaf6 #f2efe7 #111111 #d6194b', { f: 'display', by: ARCA, d: 'Magazine composition with heavy rules' }),
  ED('g-ed-water-light', 'Water Light', 'flat', 'L', '#efefef #ffffff #f6f6f6 #363636 #0076d1', { by: 'Water.css (MIT)', d: 'Neutral classless page styles' }),
  ED('g-ed-water-dark', 'Water Dark', 'flat', 'D', '#161f27 #202b38 #263445 #dbdbdb #41adff', { by: 'Water.css (MIT)', d: 'The same neutral look after dark' }),
  ED('g-ed-mvp', 'MVP Page', 'modern', 'L', '#f2f2f2 #ffffff #f9f9f9 #000000 #118bee', { by: 'MVP.css (MIT)', d: 'Plain, bold, ship-it-today page styles' }),
  ED('g-ed-sakura', 'Sakura', 'editorial', 'L', '#f0e9eb #f9f9f9 #f4eef0 #4a4a4a #1d7484', { m: '#982c61', by: 'Sakura (MIT)', d: 'Soft blossom pinks with teal links' }),
  ED('g-ed-newcss', 'New Page', 'modern', 'L', '#e5e7eb #ffffff #f3f4f6 #40464f #0074d9', { t: '#1e2022', by: 'new.css (MIT)', d: 'Classless page with a dark header band' }),
  ED('g-ed-pico-light', 'Pico Light', 'modern', 'L', '#eef2f5 #ffffff #f6f8fa #373c44 #0172ad', { by: 'Pico CSS (MIT, archived)', d: 'Semantic, minimal and roomy' }),
  ED('g-ed-pico-dark', 'Pico Dark', 'modern', 'D', '#13171f #181c25 #1d222c #c2c7d0 #01aaff', { by: 'Pico CSS (MIT, archived)', d: 'Minimal and roomy in slate' }),
  ED('g-ed-simple-light', 'Simple Light', 'flat', 'L', '#f5f7ff #ffffff #f5f7ff #212121 #0d47a1', { by: 'Simple.css (MIT, archived)', d: 'Lightweight reading page' }),
  ED('g-ed-simple-dark', 'Simple Dark', 'flat', 'D', '#1b1b1b #212121 #2b2b2b #dcdcdc #ffb300', { by: 'Simple.css (MIT, archived)', d: 'Lightweight reading page with amber links' }),
  ED('g-ed-broadsheet', 'Broadsheet', 'editorial', 'L', '#dedad1 #f8f6f0 #eeebe3 #121212 #1f4e79', { f: 'display', p: 'ruled', d: 'Newspaper columns with a display serif' }),
  ED('g-ed-monograph', 'University Monograph', 'academic', 'L', '#d8d2c4 #fbf8f0 #f1ece0 #1d1a16 #5b2333', { d: 'Cloth-bound monograph in burgundy' }),

  ED('g-ed-tufte-dark', 'Tufte Handout Dark', 'academic', 'D', '#121212 #151515 #1c1c1c #ddddd0 #e0a88a', { by: 'adapted from Tufte CSS (MIT)', d: 'The handout in its dark appearance' }),
  ED('g-ed-masthead', 'Masthead Broadsheet', 'editorial', 'L', '#e4e0d6 #faf8f2 #f0ede4 #101010 #8b0000', { f: 'display', p: 'ruled', by: 'Masthead (MIT)', d: 'Nameplate, heavy rules and a latest-stories rail' }),
  ED('g-ed-masthead-dark', 'Masthead Night Edition', 'editorial', 'D', '#0e0e0e #151515 #1c1c1c #eeeae0 #e8b04b', { f: 'display', by: 'Masthead (MIT)', d: 'The front page in a dark edition' }),
  // Design Gallery: whole design systems grouped by product type.
  GW('g-dg-paper', 'Paper', 'editorial', 'L', '#ece7dc #faf8f3 #f3efe6 #1c1917 #9a3412', { by: DMD, d: 'Editorial: calm paper and serif headlines' }),
  GW('g-dg-swiss', 'Swiss', 'swiss', 'L', '#e5e5e5 #ffffff #f5f5f5 #0a0a0a #d4000f', { by: DMD, d: 'Minimal grid with a single red accent' }),
  GW('g-dg-ledger', 'Ledger Dashboard', 'modern', 'D', '#0c0f14 #12161d #171c25 #e6edf3 #34d399', { by: DMD, d: 'Dark SaaS dashboard in mint' }),
  GW('g-dg-mono', 'Mono', 'flat', 'L', '#ededed #ffffff #f7f7f7 #111111 #111111', { f: 'mono', by: DMD, d: 'Developer docs in monospace and black' }),
  GW('g-dg-atelier', 'Atelier', 'editorial', 'L', '#e8e1d6 #fbf8f3 #f3ede4 #1a1714 #8a6d3b', { f: 'display', by: DMD, d: 'Luxury fashion house with gold detail' }),
  GW('g-dg-noir', 'Noir', 'editorial', 'D', '#050505 #0e0e0e #161616 #f5f5f5 #e7c873', { f: 'display', by: DMD, d: 'Dark portfolio with gold type' }),
  GW('g-dg-harbor', 'Harbor', 'modern', 'L', '#e3e9f0 #ffffff #f3f6f9 #0f1c2e #1d4ed8', { by: DMD, d: 'Enterprise B2B in harbour blue' }),
  GW('g-dg-nordic', 'Nordic', 'modern', 'L', '#dfe6e9 #fbfcfc #eef3f4 #1f2d33 #3f7d8c', { f: 'humanist', by: DMD, d: 'Calm SaaS in fjord greys' }),
  GW('g-dg-clinic', 'Clinic', 'modern', 'L', '#dff1f1 #ffffff #f0f8f8 #0f2a2e #0e7490', { by: DMD, d: 'Clean healthcare teal' }),
  GW('g-dg-terra', 'Terra', 'soft', 'L', '#d9cfbd #faf6ee #efe7d8 #2a2318 #7c5a2b', { m: '#6b8e23', by: DMD, d: 'Earthy eco browns and olive' }),
  GW('g-dg-chalk', 'Chalk', 'soft', 'L', '#e7f0e2 #fffef8 #f4f7ec #22301f #2f855a', { m: '#f6ad55', by: DMD, d: 'Friendly education greens' }),
  GW('g-dg-pop', 'Pop', 'brutal', 'L', '#ffe066 #ffffff #fff6cc #000000 #e63946', { by: DMD, d: 'Neo-brutalist blocks and hard shadows' }),
  GW('g-dg-tideline', 'Tideline', 'modern', 'L', '#dbe7f0 #ffffff #f1f6fa #10202d #0369a1', { by: DMD, d: 'CRM and admin dashboard in ocean blue' }),
  GW('g-dg-vantage', 'Vantage', 'modern', 'D', '#0b1220 #111a2e #16213a #e2e8f0 #818cf8', { by: DMD, d: 'Dark admin dashboard in indigo' }),
  GW('g-dg-kiln', 'Kiln', 'modern', 'L', '#f1e4dc #fffaf7 #f8efe9 #2b1b14 #c2410c', { by: DMD, d: 'Project management in fired clay' }),
  GW('g-dg-morrow', 'Morrow', 'modern', 'L', '#eceae6 #ffffff #f6f5f2 #161616 #2d6a4f', { by: DMD, d: 'E-commerce neutrals with forest green' }),
  GW('g-dg-fieldstone', 'Fieldstone', 'modern', 'L', '#e2e0da #fcfbf8 #f2f0ea #23211d #475f4b', { f: 'serif', by: DMD, d: 'Real estate stone and sage' }),
  GM('g-dg-stride', 'Stride', 'capsule', 'D', '#0f1115 #171a20 #1e222a #f2f4f7 #c6f432', { by: DMD, d: 'Fitness app in electric lime' }),
  GM('g-dg-pantry', 'Pantry', 'soft', 'L', '#fde8d7 #fffaf5 #fff0e3 #2d1a0e #ea580c', { by: DMD, d: 'Food ordering in warm orange' }),
  GM('g-dg-calm', 'Calm', 'soft', 'L', '#e4ecef #fbfdfd #eff5f6 #1f3337 #4d7c8a', { by: DMD, d: 'Wellness app in misty blue' }),
  GM('g-dg-wallet', 'Wallet', 'modern', 'L', '#e8ecf4 #ffffff #f4f6fb #0d1526 #3b5bdb', { by: DMD, d: 'Finance app with trustworthy blues' }),
  GM('g-dg-focus', 'Focus', 'flat', 'L', '#ececf0 #ffffff #f6f6f9 #18181b #e11d48', { by: DMD, d: 'Task manager with one red signal' }),
  GM('g-dg-chatter', 'Chatter', 'capsule', 'L', '#e1effd #ffffff #f0f7ff #0c1a2b #2563eb', { by: DMD, d: 'Messaging bubbles in bright blue' }),
  GM('g-dg-voyage', 'Voyage', 'soft', 'L', '#d4ecf2 #fffdf8 #eef7f9 #12303a #0e7490', { m: '#f59e0b', by: DMD, d: 'Travel app: lagoon and sunshine' }),
  GM('g-dg-boutique', 'Boutique', 'editorial', 'L', '#efe7e2 #fffaf8 #f7efeb #1c1210 #9d174d', { f: 'display', by: DMD, d: 'Fashion shopping in Bodoni and berry' }),
  GM('g-dg-quest', 'Quest', 'soft', 'L', '#e5f6d9 #ffffff #f2fbea #1e2a16 #3f7f0f', { m: '#7ccf2a', f: 'rounded', by: DMD, d: 'Gamified learning with chunky buttons' }),
  GM('g-dg-care', 'Care', 'soft', 'L', '#e6f0fa #ffffff #f2f7fc #102236 #2563eb', { m: '#14b8a6', by: DMD, d: 'Healthcare app in reassuring blue' }),
  GM('g-dg-vinyl', 'Vinyl', 'capsule', 'D', '#0d0d0f #16161a #1d1d22 #f4f4f5 #f43f5e', { by: DMD, d: 'Music and podcast player in record red' }),
  GM('g-dg-hearth', 'Hearth', 'clay', 'L', '#efe6dc #fbf7f2 #f4ece3 #2a211a #c2410c', { by: DMD, d: 'Smart home in warm terracotta' }),
  GM('g-dg-fernwise', 'Fernwise', 'modern', 'L', '#dfe9e2 #fbfdfb #eef4f0 #13261b #2f6f4e', { by: DMD, d: 'Finance dashboard in fern green' }),

  // Tactile & Dimensional: clay, paper cut, soft sculpt, metal and gel.
  TD('g-td-papercut', 'Paper Cut', 'papercut', 'L', '#f3d9c9 #fffaf3 #fdebdc #2b1a12 #c2410c', { by: ARCA, d: 'Layered cut-paper surfaces with depth' }),
  TD('g-td-clay-dough', 'Clay Dough', 'clay', 'L', '#f6dfe9 #fff6fa #fbe7f0 #3a1f2b #c2255c', { by: ARCA, d: 'Rounded, molded play-dough forms' }),
  TD('g-td-hard-edge', 'Hard Edge Stack', 'brutal', 'L', '#d0ebff #ffffff #e7f5ff #000000 #1c7ed6', { by: ARCA, d: 'Sharp geometry and stacked hard shadows' }),
  TD('g-td-soft-sculpt', 'Soft Sculpt', 'neumorph', 'L', '#e6e9ef #e9ecf2 #e3e7ee #2d3340 #4c6ef5', { by: ARCA, d: 'Embossed, soft-lit surfaces' }),
  TD('g-td-orbit', 'Orbit Capsule', 'capsule', 'D', '#0b0d1a #12152a #191d38 #eef0ff #a78bfa', { m: '#7c5cff', by: ARCA, d: 'Futuristic capsules and gradients' }),
  TD('g-td-aura', 'Aura', 'glass', 'L', '#e9e4ff #faf8ff #f1edff #1d1638 #6d28d9', { by: ARCA, d: 'Frosted violet glow' }),
  TD('g-td-clarity', 'Clarity', 'modern', 'L', '#eef1f4 #ffffff #f7f9fb #111827 #2563eb', { by: ARCA, d: 'Crisp and quiet, nothing extra' }),
  TD('g-td-tinted-trays', 'Tinted Trays', 'soft', 'L', '#dde7e4 #f8fbfa #e9f1ee #1a2b26 #0f766e', { by: ARCA, d: 'Content sits in softly tinted trays' }),
  TD('g-td-pouf-lilac', 'Pouf Lilac', 'clay', 'L', '#e3dcff #fbf9ff #efeaff #2b2350 #6d4cff', { by: '1st-Pouf (MIT)', d: 'Puffy pastel clay in lilac' }),
  TD('g-td-pouf-peach', 'Pouf Peach', 'clay', 'L', '#ffe1d1 #fffaf6 #ffeee3 #3b2116 #e8590c', { by: '1st-Pouf (MIT)', d: 'Puffy pastel clay in peach' }),
  TD('g-td-pouf-night', 'Pouf Night', 'clay', 'D', '#1b1830 #25213f #2d2850 #f1edff #b9a7ff', { by: '1st-Pouf (MIT)', d: 'Puffy clay after dark' }),
  TD('g-td-brushed-metal', 'Brushed Metal', 'metal', 'L', '#c3c7cc #eceef0 #dfe2e6 #1a1d21 #1f5fbf', { p: 'pinstripe', by: 'skeuomorph/ui (MIT)', d: 'Brushed aluminium with inset fields' }),
  TD('g-td-gel', 'Gel Pinstripe', 'gloss', 'L', '#e6e6e6 #ffffff #f2f2f2 #111111 #1a73e8', { p: 'pinstripe', by: 'skeuomorph/ui (MIT)', d: 'Glossy gel buttons on pinstripes' }),
  TD('g-td-neu-mist', 'Neumorphic Mist', 'neumorph', 'L', '#e0e5ec #e0e5ec #dde3ea #31344b #5b6cff', { by: RDS, d: 'Extruded soft-plastic controls' }),
  TD('g-td-neu-night', 'Neumorphic Night', 'neumorph', 'D', '#23262d #262a31 #2b2f37 #e6e8ee #7aa2ff', { by: RDS, d: 'Soft extruded controls in graphite' }),
  TD('g-td-glassmorph', 'Frosted Glass', 'glass', 'D', '#101628 #18203a #1e2847 #eef2ff #7dd3fc', { by: RDS, d: 'Frosted panels over a deep night sky' }),

  // Bold & Neobrutalist: thick outlines, flat blocks and hard offset shadows.
  NB('g-nb-yellow', 'Brutal Banana', 'brutal', 'L', '#fde68a #ffffff #fef3c7 #000000 #6d4ed8', { m: '#a388ee', by: 'neobrutalism components (MIT)', d: 'Black outlines, yellow blocks, violet buttons' }),
  NB('g-nb-pink', 'Brutal Bubblegum', 'brutal', 'L', '#ffd1dc #ffffff #ffe4ec #000000 #c2185b', { m: '#ff6b9d', by: 'neobrutalism components (MIT)', d: 'Hot pink blocks with hard shadows' }),
  NB('g-nb-mint', 'Brutal Mint', 'brutal', 'L', '#bdf2d5 #ffffff #e3fbee #000000 #00794d', { m: '#2ee59d', by: 'neobrutalism components (MIT)', d: 'Mint blocks and black ink' }),
  NB('g-nb-retro', 'Retro Pop Yellow', 'brutal', 'L', '#f5f0e6 #ffffff #fffbea #000000 #7a5c00', { m: '#ffdb33', by: 'RetroUI free tier (MIT)', d: 'Playful type and sunny yellow buttons' }),
  NB('g-nb-bold', 'Bold Kit', 'brutal', 'L', '#c7d2fe #ffffff #eef2ff #000000 #b43c0c', { m: '#ff6b35', by: 'BoldKit (MIT)', d: 'Periwinkle and tangerine slabs' }),
  NB('g-nb-blue', 'Brutal Blue Accordion', 'brutal', 'L', '#dbe8ff #ffffff #eef4ff #000000 #1d4ed8', { m: '#88aaee', p: 'grid', by: 'neobrutalism components (MIT)', d: 'Blue fills, heavy rules on a grid backing' }),
  NB('g-nb-night', 'Brutal Night', 'brutal', 'D', '#111111 #1b1b1b #232323 #ffffff #ffd23f', { by: 'neobrutalism components (MIT)', d: 'White outlines and yellow on black' }),

  // Retro Desktops: bevels, title bars and classic window chrome (generic names, no vendor marks).
  RD('g-rd-95', "Retro Desktop '95", 'bevel', 'L', '#c0c0c0 #dfdfdf #d4d4d4 #000000 #000080', { by: '98.css (MIT), ' + RDS, d: 'Grey bevels and navy title bars' }),
  RD('g-rd-luna', 'Luna Desktop', 'luna', 'L', '#ece9d8 #ffffff #f4f3ee #000000 #0b4fc7', { t: '#0a58d8', m: '#3c8d0d', by: 'XP.css (MIT), ' + RDS, d: 'Rounded blue title bars and a green start button' }),
  RD('g-rd-aero', 'Aero Glass Desktop', 'glass', 'L', '#dbe7f4 #ffffff #eef4fb #1e1e1e #1f5fa8', { t: '#3a7bd5', f: 'system', by: '7.css (MIT)', d: 'Translucent glass frames in sky blue' }),
  RD('g-rd-platinum', 'Platinum Classic', 'bevel', 'L', '#dddddd #eeeeee #e5e5e5 #000000 #31319c', { t: '#9c9cce', f: 'chicago', by: RDS, d: 'Light platinum bevels and lavender highlights' }),
  RD('g-rd-onebit', 'One-Bit Classic', 'onebit', 'L', '#e8e8e8 #ffffff #f4f4f4 #000000 #000000', { p: 'dots', by: RDS, d: 'Pure black and white, like a 1-bit screen' }),
  RD('g-rd-workbench', 'Workbench Blue', 'bevel', 'D', '#0055aa #00468c #004c99 #ffffff #ff8800', { t: '#ff8800', by: RDS, d: 'Blue workbench with orange highlights' }),
  RD('g-rd-next', 'Grayscale Workstation', 'bevel', 'L', '#a9a9a9 #d6d6d6 #c4c4c4 #000000 #1a1a1a', { t: '#222222', f: 'grotesk', by: RDS, d: 'Black title bars and stepped greys' }),
  RD('g-rd-tabyellow', 'Yellow Tab Desktop', 'bevel', 'L', '#d8d8d8 #f0f0f0 #e4e4e4 #000000 #1c4f9c', { t: '#ffcb00', by: RDS, d: 'Yellow window tabs on soft grey' }),
  RD('g-rd-media', 'Media Player Skin', 'metal', 'D', '#232330 #2b2b3a #33334a #e6e6f0 #00e676', { t: '#ffd23f', f: 'mono', by: RDS, d: 'Metal skin with a green LCD readout' }),
  RD('g-rd-web1', 'Web 1.0 Homepage', 'bevel', 'L', '#e0e0e0 #ffffff #f0f0f0 #000000 #0000ee', { m: '#ff00ff', f: 'serif', by: RDS, d: 'Blue links, grey bevels, guestbook energy' }),
  RD('g-rd-web2', 'Web 2.0 Glossy', 'gloss', 'L', '#eaf3fb #ffffff #f4f9fd #222222 #d45500', { m: '#ff8a1f', by: RDS, d: 'Glossy badges and reflections' }),
  RD('g-rd-y2k', 'Y2K Chrome', 'gloss', 'L', '#d9dde3 #f5f7fa #e9edf2 #111827 #0066dd', { f: 'techno', by: RDS, d: 'Liquid chrome and ice blue' }),
  RD('g-rd-frutiger', 'Frutiger Aero', 'glass', 'L', '#cde9f7 #f8fdff #e6f5fc #0b2a3c #0a6aa8', { m: '#57c84d', by: RDS, d: 'Bubbles, sky and fresh green' }),
  RD('g-rd-ps1', 'Polygon Console Grey', 'bevel', 'L', '#bdbdbd #e0e0e0 #cfcfcf #111111 #0047ab', { t: '#5a5a5a', f: 'techno', by: RDS, d: 'Late-90s console grey plastic' }),

  // Terminals & Pixel Art.
  RT('g-rt-phosphor', 'Green Phosphor CRT', 'terminal', 'D', '#020a04 #04140a #071c0f #33ff66 #9dff9d', { p: 'scanlines', by: RDS, d: 'Glowing green phosphor terminal' }),
  RT('g-rt-amber', 'Amber Monochrome', 'terminal', 'D', '#0d0700 #140b00 #1c1000 #ffb000 #ffd27a', { p: 'scanlines', by: RDS, d: 'Warm amber terminal glow' }),
  RT('g-rt-cga', 'DOS Text Mode', 'terminal', 'D', '#000077 #0000aa #0000a0 #ffffff #55ffff', { m: '#ff55ff', by: RDS, d: 'Blue text mode with cyan and magenta' }),
  RT('g-rt-mainframe', 'Mainframe Terminal', 'terminal', 'D', '#000000 #050505 #0b0b0b #4be34b #66b3ff', { m: '#ff5555', by: RDS, d: 'Green fields and blue prompts' }),
  RT('g-rt-commander', 'Twin-Panel Commander', 'terminal', 'D', '#000066 #0000a8 #00009a #e8e8e8 #ffff55', { m: '#00aaaa', by: RDS, d: 'Two blue panels and a cyan cursor bar' }),
  RT('g-rt-meters', 'Meter Dashboard', 'terminal', 'D', '#0d0f12 #14171c #1a1e24 #dcdcdc #5fd7ff', { m: '#ff6e67', by: RDS, d: 'Resource-meter TUI in cyan and coral' }),
  RT('g-rt-matrix', 'Digital Rain', 'terminal', 'D', '#000000 #020a02 #041204 #00ff41 #9cff9c', { p: 'scanlines', by: RDS, d: 'Green code rain on black' }),
  RT('g-rt-ascii', 'ASCII Dungeon', 'terminal', 'D', '#000000 #0b0b0b #121212 #c0c0c0 #ffaa00', { by: RDS, d: 'Grey ASCII glyphs and amber items' }),
  RT('g-rt-teletext', 'Teletext', 'pixel', 'D', '#000000 #000000 #0a0a0a #ffffff #ffff00', { t: '#ff0000', m: '#00ffff', by: RDS, d: 'Blocky broadcast text pages' }),
  RT('g-rt-homebasic', '8-bit Home BASIC', 'pixel', 'D', '#352879 #40318d #483aa0 #b8afff #d6d0ff', { by: RDS, d: 'Light blue on blue, READY.' }),
  RT('g-rt-handheld', 'Pocket Handheld Green', 'pixel', 'L', '#8bac0f #9bbc0f #8bac0f #0f380f #306230', { by: RDS, d: 'Four shades of olive LCD green' }),
  RT('g-rt-console', '8-bit Console', 'pixel', 'L', '#e7e7e7 #ffffff #f4f4f4 #212529 #006bb3', { m: '#92cc41', by: 'NES.css (MIT)', d: 'Chunky pixel borders and primary colours' }),
  RT('g-rt-pixelquest', 'Pixel Quest', 'pixel', 'D', '#0f0f1a #1a1a2e #22223b #f5f5f5 #ff6b81', { m: '#ffd166', by: '8bitcn/ui (MIT)', d: 'Health, mana and XP-bar pixel UI' }),
  RT('g-rt-arcade', 'Arcade Neon', 'pixel', 'D', '#000000 #0b0b16 #12122a #ffffff #ffd300', { m: '#ff2a6d', by: RDS, d: 'Insert-coin neon on black' }),

  // Graphic Design Movements.
  GD('g-gd-swiss', 'Swiss International', 'swiss', 'L', '#f2f2f2 #ffffff #f7f7f7 #000000 #c8001a', { by: RDS, d: 'Grid, Helvetica and a red square' }),
  GD('g-gd-bauhaus', 'Bauhaus', 'swiss', 'L', '#f2e8cf #fffaf0 #f7efdc #111111 #1d4ed8', { m: '#e63946', t: '#f4c430', f: 'geometric', by: RDS, d: 'Primary red, blue and yellow geometry' }),
  GD('g-gd-memphis', 'Memphis', 'brutal', 'L', '#fff0f6 #ffffff #fff9db #1a1a1a #0077a8', { m: '#ff006e', p: 'dots', f: 'geometric', by: RDS, d: 'Squiggles, confetti and clashing pastels' }),
  GD('g-gd-riso', 'Risograph', 'riso', 'L', '#fbe8e3 #fffaf5 #fdf0ea #1d3557 #0060a0', { m: '#ff48b0', p: 'halftone', by: RDS, d: 'Fluorescent pink and blue, slightly misregistered' }),
  GD('g-gd-overprint', 'Overprint Dark Stock', 'riso', 'D', '#121014 #1a171d #221e26 #f6eef4 #ff6fb5', { m: '#ffd23f', p: 'halftone', by: 'Overprint (MIT)', d: 'Pink and yellow spot inks on dark stock' }),
  GD('g-gd-popart', 'Pop Art', 'brutal', 'L', '#ffe14d #ffffff #fff8cc #000000 #c00500', { m: '#0057e7', p: 'halftone', by: RDS, d: 'Comic halftone dots and primary inks' }),
  GD('g-gd-opart', 'Op Art', 'swiss', 'L', '#e0e0e0 #ffffff #f2f2f2 #000000 #000000', { p: 'pinstripe', f: 'geometric', by: RDS, d: 'Black and white optical stripes' }),
  GD('g-gd-industrial', 'Functional Industrial', 'flat', 'L', '#e4e2dd #f7f6f2 #edebe6 #1f1f1f #b4470f', { m: '#e8681a', f: 'grotesk', by: RDS, d: 'Less but better: grey, white and one orange' }),
  GD('g-gd-duotone', 'Duotone Poster', 'swiss', 'L', '#ffd8c2 #fff1e6 #ffe6d6 #1b1464 #c23a00', { m: '#ff4f00', f: 'geometric', by: RDS, d: 'Two inks: deep indigo and blaze orange' }),
  GD('g-gd-zen', 'Monochrome Zen', 'editorial', 'L', '#e9e7e2 #faf9f6 #f1efea #222222 #555555', { f: 'humanist', by: RDS, d: 'Quiet greys and generous space' }),
  GD('g-gd-gridpaper', 'Grid Paper', 'stationery', 'L', '#dfe8f1 #ffffff #f5f9fc #1e293b #2563eb', { p: 'grid', f: 'mono', by: RDS, d: 'Engineering grid paper in blue' }),
  GD('g-gd-cad', 'Blueprint CAD', 'swiss', 'D', '#08306b #0c3d82 #0a3676 #f0f6ff #ffd166', { p: 'grid', f: 'mono', by: RDS, d: 'CAD linework on blueprint blue' }),
  GD('g-gd-flat', 'Flat 2013', 'flat', 'L', '#ecf0f1 #ffffff #f4f6f7 #2c3e50 #2475b0', { m: '#e74c3c', by: RDS, d: 'Flat colour tiles, no shadows' }),
  GD('g-gd-maximal', 'Maximalist Banner', 'brutal', 'L', '#ffe66d #ffffff #fff5c2 #1a0033 #7b2cbf', { m: '#ff006e', by: RDS, d: 'Loud 90s banner colours' }),
  GD('g-gd-hypnagogic', 'Hypnagogic Dusk', 'glass', 'D', '#1c1030 #26173d #2e1d4a #f6e8ff #ff9ecd', { by: RDS, d: 'Hazy dusk pinks half asleep' }),
  GD('g-gd-glitch', 'Glitch Databend', 'scifi', 'D', '#0a0a0a #111111 #181818 #f0f0f0 #00fff0', { m: '#ff00c8', by: RDS, d: 'RGB split and corrupted edges' }),

  // Sci-Fi & Neon: clipped corners, HUD frames and glow.
  SF('g-sf-hud-cyan', 'HUD Cyan', 'scifi', 'D', '#020b14 #06141f #0a1c2b #d8f7ff #00e5ff', { p: 'grid', by: 'augmented-ui (BSD-2-Clause)', d: 'Clipped-corner HUD panels in cyan' }),
  SF('g-sf-hud-amber', 'HUD Amber', 'scifi', 'D', '#120a00 #1a1000 #221600 #ffe9c2 #ffb000', { by: 'augmented-ui (BSD-2-Clause)', d: 'Cockpit HUD in amber' }),
  SF('g-sf-cassette', 'Cassette Futurism', 'scifi', 'L', '#d8d2c0 #efe9d8 #e4ddc8 #1d1b16 #b43c0c', { m: '#1971c2', by: RDS, d: '80s control panels in beige and orange' }),
  SF('g-sf-vector', 'Vector Grid', 'scifi', 'D', '#000814 #001222 #001a30 #e0fbff #00d9ff', { p: 'grid', by: RDS, d: 'Glowing vector lines on a black grid' }),
  SF('g-sf-vaporwave', 'Vaporwave', 'glass', 'D', '#241734 #2e1f47 #362554 #fdf0ff #ff71ce', { m: '#01cdfe', by: RDS, d: 'Pastel sunset, marble and palm trees' }),
  SF('g-sf-synthwave', 'Synthwave', 'scifi', 'D', '#1a103d #221550 #2a1b5e #f9f7ff #ff7edb', { m: '#36f9f6', by: DSY, d: 'Outrun pink and cyan' }),
  SF('g-sf-cyber-yellow', 'Cyber Yellow', 'scifi', 'L', '#ffee00 #fffbd1 #fff6a3 #000000 #b0008a', { m: '#ff00c8', by: DSY + ', ' + TWK, d: 'Hazard yellow with magenta' }),
  SF('g-sf-vhs', 'VHS Tracking', 'terminal', 'D', '#0a0a12 #10101c #161626 #f2f2f2 #4dd0e1', { m: '#ff4081', p: 'scanlines', by: RDS, d: 'Tape noise and on-screen display text' }),

  // Community Presets: shadcn theme presets reimplemented as tokens.
  CP('g-cp-vintage-paper', 'Vintage Paper', 'stationery', 'L', '#e8dcc4 #f5f1e6 #ece5d8 #4a3f35 #8a6236', { p: 'ruled', by: TWK, d: 'Aged paper and sepia ink' }),
  CP('g-cp-claymorphism', 'Claymorphism', 'clay', 'L', '#e7e5e4 #f5f5f4 #eceae8 #1e293b #6366f1', { by: TWK, d: 'Soft clay cards in indigo' }),
  CP('g-cp-notebook', 'Notebook', 'sketch', 'L', '#ececec #fafafa #f3f3f3 #3a3a3a #555555', { p: 'ruled', by: TWK, d: 'Grey notebook with handwritten labels' }),
  CP('g-cp-caffeine', 'Caffeine', 'modern', 'L', '#ebe4dc #faf8f5 #f1ece6 #2a1f18 #644a40', { by: TWK, d: 'Coffee browns on cream' }),
  CP('g-cp-bubblegum', 'Bubblegum', 'soft', 'L', '#f8d8ea #fff5fa #fde8f3 #4b3b47 #b43c84', { m: '#d04f99', by: TWK, d: 'Bubblegum pinks, rounded and bouncy' }),
  CP('g-cp-amethyst', 'Amethyst Haze', 'modern', 'L', '#e6e1ef #f8f7fa #efebf5 #3d3c4f #7a68a0', { by: TWK, d: 'Dusty amethyst greys' }),
  CP('g-cp-solar-dusk', 'Solar Dusk', 'modern', 'L', '#f2e4d1 #fdfbf7 #f7efe3 #4a3b33 #b45309', { by: TWK, d: 'Golden hour amber' }),
  CP('g-cp-starry', 'Starry Night', 'modern', 'D', '#0f1a33 #16223f #1c2a4d #f4efd6 #ffd85c', { m: '#3f6cc9', by: TWK, d: 'Swirling navy and star gold' }),
  CP('g-cp-pastel', 'Pastel Dreams', 'soft', 'L', '#ece4fb #fbf8ff #f3edfd #374151 #8b6fe0', { by: TWK, d: 'Lavender pastel clouds' }),
  CP('g-cp-kodama', 'Kodama Grove', 'modern', 'L', '#e0dfc4 #f2f1e4 #e9e8d4 #4b4a3a #6d7a35', { by: TWK, d: 'Mossy forest-spirit greens' }),
  CP('g-cp-ocean', 'Ocean Breeze', 'modern', 'L', '#dbeefa #f0f8ff #e5f3fc #374151 #0284c7', { by: TWK, d: 'Fresh sea-spray blue' }),
  CP('g-cp-mocha', 'Mocha Mousse', 'modern', 'L', '#e4d4c5 #f1f0e5 #ebe2d6 #56453f #8a5e4b', { by: TWK, d: 'Creamy mocha and cocoa' }),
  CP('g-cp-quantum-rose', 'Quantum Rose', 'soft', 'L', '#fbd5e6 #fff0f8 #fde3ef #5c1039 #c3056a', { by: TWK, d: 'Saturated rose and magenta' }),
  CP('g-cp-luxury', 'Elegant Luxury', 'editorial', 'L', '#ece0cf #faf7f5 #f3ebe0 #1a1a1a #9b2c2c', { m: '#b8860b', f: 'display', by: TWK, d: 'Burgundy and gilt' }),
  CP('g-cp-sunset', 'Sunset Horizon', 'modern', 'L', '#ffe0d1 #fff9f5 #ffece2 #333333 #d9480f', { m: '#ff7e5f', by: TWK, d: 'Coral sunset gradient' }),
  CP('g-cp-midnight-bloom', 'Midnight Bloom', 'modern', 'D', '#14101f #1c1729 #231d33 #f0eaff #b388ff', { by: TWK, d: 'Night-blooming violet' }),
  CP('g-cp-northern', 'Northern Lights', 'glass', 'D', '#0c1a1f #12252c #173039 #e4f6f2 #34d399', { m: '#a78bfa', by: TWK, d: 'Aurora green and violet' }),
  CP('g-cp-candyland', 'Candyland', 'soft', 'L', '#fbe1ec #f7f9fa #fdeef4 #333333 #c2185b', { m: '#ffc0d9', by: TWK, d: 'Candy pink and mint' }),
  CP('g-cp-nature', 'Nature', 'modern', 'L', '#e5ecd9 #f8f5f0 #eef1e6 #2e3d2a #2e7d32', { by: TWK, d: 'Leaf green and bark' }),
  CP('g-cp-cosmic', 'Cosmic Night', 'modern', 'D', '#0d0b1f #15122e #1b173a #ece8ff #a48fff', { by: TWK, d: 'Deep space purple' }),
  CP('g-cp-graphite', 'Graphite', 'flat', 'L', '#e2e2e2 #f0f0f0 #e8e8e8 #333333 #505050', { by: TWK, d: 'Pencil-lead greys' }),
  CP('g-cp-bold-tech', 'Bold Tech', 'modern', 'L', '#ede7ff #ffffff #f6f2ff #312e81 #7c3aed', { by: TWK, d: 'Confident violet tech' }),
  CP('g-cp-soft-pop', 'Soft Pop', 'brutal', 'L', '#f7f2c4 #fbfbf3 #f6f4dc #000000 #4f46e5', { m: '#14b8a6', by: TWK, d: 'Gentle neo-brutalism in indigo and teal' }),
  CP('g-cp-clean-slate', 'Clean Slate', 'modern', 'L', '#e2e8f0 #f8fafc #eef2f7 #1e293b #6366f1', { by: TWK, d: 'Slate and indigo, nothing else' }),
  CP('g-cp-tangerine', 'Tangerine', 'modern', 'L', '#e8ebed #ffffff #f3f5f6 #333333 #c2410c', { m: '#e05d38', by: TWK, d: 'Juicy tangerine on grey' }),
  CP('g-cp-sage-garden', 'Sage Garden', 'soft', 'L', '#e5e9e0 #f8f7f4 #eef0ea #1a1f2e #5b6e60', { m: '#7c9082', by: TWK, d: 'Sage leaves and stone' }),
  CP('g-cp-violet-bloom', 'Violet Bloom', 'modern', 'L', '#ece8f7 #fdfdfd #f4f1fb #1a1625 #7033ff', { by: TWK, d: 'Bright violet on white' }),
  CP('g-cp-darkmatter', 'Darkmatter', 'modern', 'D', '#0c0c0e #141417 #1b1b1f #f0f0f0 #e78a53', { f: 'mono', by: TWK, d: 'Near-black with ember orange' }),
  CP('g-cp-retro-arcade', 'Retro Arcade', 'pixel', 'L', '#eee8d5 #fdf6e3 #f5efdc #073642 #b02669', { m: '#d33682', by: 'adapted from the Solarized palette (MIT)', d: 'Warm arcade cabinet on cream' }),
  CP('g-cp-perpetuity', 'Perpetuity', 'terminal', 'L', '#d4e8e8 #e8f0f0 #dcebeb #0a4a55 #06707a', { by: TWK, d: 'Teal terminal on pale aqua' }),

  // Multi-Theme Kit Palettes: daisyUI-style one-attribute themes, reimplemented as tokens.
  KP('g-kp-cupcake', 'Cupcake', 'soft', 'L', '#efeae6 #faf7f5 #f3eeea #291334 #2b8a8f', { m: '#65c3c8', by: DSY, d: 'Frosting pastels' }),
  KP('g-kp-bumblebee', 'Bumblebee', 'soft', 'L', '#f5f5f4 #ffffff #fafaf9 #1c1917 #8a5a00', { m: '#f9d72f', by: DSY, d: 'Honey yellow and black' }),
  KP('g-kp-emerald', 'Emerald', 'modern', 'L', '#e8ebef #ffffff #f3f5f7 #333c4d #1f8a53', { m: '#66cc8a', by: DSY, d: 'Emerald on cool white' }),
  KP('g-kp-corporate', 'Corporate', 'flat', 'L', '#e5e6e6 #ffffff #f2f2f2 #181a2a #3456e0', { by: DSY, d: 'Sensible business blue' }),
  KP('g-kp-retro', 'Retro', 'soft', 'L', '#e4d8b4 #ece3ca #e8ddbf #282425 #9c3c36', { m: '#ef9995', by: DSY, d: 'Faded 70s cream and salmon' }),
  KP('g-kp-valentine', 'Valentine', 'soft', 'L', '#f0d6e8 #fae7f4 #f5ddee #632c3b #b03049', { m: '#e96d7b', by: DSY, d: 'Rosy valentine pinks' }),
  KP('g-kp-garden', 'Garden', 'modern', 'L', '#e9e7e7 #ffffff #f4f3f3 #100f0f #c4005f', { m: '#f40076', by: DSY, d: 'Fuchsia blooms on white' }),
  KP('g-kp-lofi', 'Lo-Fi', 'flat', 'L', '#ebebeb #ffffff #f5f5f5 #000000 #0d0d0d', { f: 'grotesk', by: DSY, d: 'Black and white, nothing more' }),
  KP('g-kp-wireframe', 'Wireframe', 'sketch', 'L', '#eeeeee #ffffff #f7f7f7 #333333 #444444', { f: 'mono', by: DSY, d: 'Grey boxes for thinking' }),
  KP('g-kp-pastel', 'Pastel', 'soft', 'L', '#ecebf7 #ffffff #f6f5fc #333333 #8a5f96', { m: '#d1c1d7', by: DSY, d: 'Chalky pastels' }),
  KP('g-kp-fantasy', 'Fantasy', 'modern', 'L', '#f2f2f2 #ffffff #f8f8f8 #1f2937 #6e0b75', { by: DSY, d: 'Wizard purple and parchment white' }),
  KP('g-kp-cmyk', 'CMYK', 'flat', 'L', '#eeeeee #ffffff #f6f6f6 #111111 #1673b5', { m: '#e8488a', by: DSY, d: 'Process cyan, magenta and yellow' }),
  KP('g-kp-autumn', 'Autumn', 'modern', 'L', '#e4e4e4 #f1f1f1 #eaeaea #141414 #8c0327', { by: DSY, d: 'Crimson and harvest' }),
  KP('g-kp-acid', 'Acid', 'capsule', 'L', '#f3f3f3 #fafafa #f6f6f6 #000000 #b000b0', { m: '#ff7400', by: DSY, d: 'Rave magenta and orange' }),
  KP('g-kp-lemonade', 'Lemonade', 'soft', 'L', '#f3fae4 #ffffff #f9fdf0 #151d0d #3f7a02', { m: '#e9e92f', by: DSY, d: 'Lime and lemon zest' }),
  KP('g-kp-winter', 'Winter', 'modern', 'L', '#e8f0fc #ffffff #f2f7ff #394e6a #0465d6', { by: DSY, d: 'Crisp winter blue' }),
  KP('g-kp-caramel', 'Caramel Latte', 'soft', 'L', '#f4e3cc #fff7ed #fbeedd #4a2613 #8a4f0a', { by: DSY, d: 'Caramel and milk foam' }),
  KP('g-kp-silk', 'Silk', 'modern', 'L', '#efeae6 #f7f5f3 #f2efeb #4b4743 #1c1c29', { by: DSY, d: 'Undyed silk and charcoal' }),
  KP('g-kp-synthwave', 'Synthwave Purple', 'scifi', 'D', '#1a103d #2d1b69 #261659 #f9f7fd #e779c1', { m: '#58c7f3', by: DSY, d: 'Neon pink on purple' }),
  KP('g-kp-halloween', 'Halloween', 'modern', 'D', '#1b1816 #212121 #292624 #f5f5f5 #ff8f00', { by: DSY, d: 'Pumpkin orange on night' }),
  KP('g-kp-forest', 'Forest', 'modern', 'D', '#171212 #1b1717 #221e1e #d6d5d5 #1eb854', { by: DSY, d: 'Dark forest floor and moss' }),
  KP('g-kp-lagoon', 'Deep Lagoon', 'gloss', 'D', '#1e4570 #2a5590 #23508a #e8f7fc #09ecf3', { m: '#966fb3', by: DSY, d: 'Deep water with aqua highlights' }),
  KP('g-kp-black', 'Black', 'flat', 'D', '#000000 #000000 #0d0d0d #d6d6d6 #ffffff', { by: DSY, d: 'Pure black, white ink' }),
  KP('g-kp-luxury', 'Luxury', 'editorial', 'D', '#09090b #171618 #1e1d20 #e8e0c8 #dca54c', { f: 'display', by: DSY, d: 'Black lacquer and gold' }),
  KP('g-kp-vampire', 'Vampire Night', 'modern', 'D', '#21222c #282a36 #2f3241 #f8f8f2 #ff79c6', { m: '#bd93f9', by: 'adapted from the Dracula colour scheme (MIT)', d: 'Midnight purple with pink and violet' }),
  KP('g-kp-business', 'Business', 'flat', 'D', '#1c1c1c #202020 #282828 #cdcdcd #6fa8e8', { m: '#1c4e80', by: DSY, d: 'Boardroom charcoal' }),
  KP('g-kp-night', 'Night', 'modern', 'D', '#0f172a #1e293b #243246 #d6dde8 #38bdf8', { by: DSY, d: 'Slate blue night' }),
  KP('g-kp-coffee', 'Coffee', 'modern', 'D', '#1d1319 #261b25 #2e2230 #e0c9a0 #db924b', { by: DSY, d: 'Espresso and crema' }),
  KP('g-kp-dim', 'Dim', 'modern', 'D', '#242933 #2a303c #313847 #b2ccd6 #9fe88d', { by: DSY, d: 'Dimmed slate with fresh green' }),
  KP('g-kp-sunset', 'Sunset Night', 'modern', 'D', '#0f1c26 #121c22 #1a2730 #c8d8e6 #ff865b', { m: '#fd6f9c', by: DSY, d: 'Coral and rose after sunset' }),
  KP('g-kp-abyss', 'Abyss', 'modern', 'D', '#00141e #001c29 #002536 #e6f6ff #c0ff00', { by: DSY, d: 'Deep sea with acid lime' }),
];

/** Every selectable theme: the 40 curated palettes followed by the gallery. */
export const ALL_THEMES: ThemePaletteTokens[] = [...CURATED_THEMES, ...GALLERY_THEMES];

export function findTheme(id: ThemeId): ThemePaletteTokens | undefined {
  return ALL_THEMES.find((t) => t.id === id);
}

/** Picker groups: curated categories first, then the gallery families, each with its themes. */
export function themeGroups(): { label: string; themes: ThemePaletteTokens[] }[] {
  const order: string[] = [
    'Looseleaf Daylight & Studio (16)',
    'Looseleaf Nocturnal Desk (8)',
    'Classic & Daylight',
    'Parchment & Botanical',
    'Dark & Low-Light',
    'High-Contrast',
    ...GALLERY_FAMILIES,
  ];
  return order
    .map((label) => ({ label, themes: ALL_THEMES.filter((t) => t.category === label) }))
    .filter((g) => g.themes.length > 0);
}

/** For the status-bar day/night toggle: a theme of the other scheme in the same family (same skin first). */
export function oppositeSchemeTheme(t: ThemePaletteTokens): ThemePaletteTokens | undefined {
  const others = ALL_THEMES.filter((x) => x.category === t.category && x.scheme !== t.scheme);
  return others.find((x) => x.skin === t.skin) ?? others[0];
}

/** Keep the status bar and Configuration in the same theme family on a day/night switch. */
export function toggledThemeId(active: ThemePaletteTokens): ThemeId {
  const toLight = active.scheme === 'dark';
  if (active.looseleafStyle) return toLight ? 'looseleaf' : 'll-night-library';
  if (active.id === 'hc-dark' || active.id === 'hc-light') return toLight ? 'hc-light' : 'hc-dark';
  if (active.id.startsWith('g-')) {
    const sibling = oppositeSchemeTheme(active);
    if (sibling) return sibling.id;
  }
  return toLight ? 'qiqqa-blue' : 'dark-slate';
}

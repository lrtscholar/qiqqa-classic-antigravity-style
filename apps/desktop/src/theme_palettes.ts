// Curated theme palettes: theme ids, palette tokens and the 24 Looseleaf + 16 Classic/Studio themes.

// ============================================================================
// 1. Unified Theme Studio (24 Looseleaf Color Combinations + 16 Classic/Studio + Custom)
//    Note: All Looseleaf & Studio color combinations count as 1 single feature total!
// ============================================================================

export type ThemeId =
  // 16 Daylight / Botanical / Studio Looseleaf Combinations
  | 'looseleaf'
  | 'll-oxford-blueprint'
  | 'll-terracotta-linen'
  | 'll-matcha-bamboo'
  | 'll-lavender-press'
  | 'll-sunlit-ochre'
  | 'll-rosewood-blush'
  | 'll-nordic-fjord'
  | 'll-bodleian-vellum'
  | 'll-kyoto-sakura'
  | 'll-eucalyptus-slate'
  | 'll-sienna-sketchbook'
  | 'll-cornflower-journal'
  | 'll-pistachio-cream'
  | 'll-pebble-architect'
  | 'll-coastal-seafoam'
  // 8 Nocturnal Lamp-Lit Dark Looseleaf Combinations
  | 'll-night-library'
  | 'll-midnight-mahogany'
  | 'll-astronomer-indigo'
  | 'll-espresso-noir'
  | 'll-charcoal-chalkboard'
  | 'll-deep-fjord-night'
  | 'll-plum-velvet-night'
  | 'll-oled-inkwell'
  // 16 Classic Qiqqa & Modern Studio Themes + Custom
  | 'qiqqa-blue'
  | 'qiqqa-silver'
  | 'daylight-ivory'
  | 'rose-quartz'
  | 'lavender-mist'
  | 'warm-parchment'
  | 'oxford-sepia'
  | 'botanical-sage'
  | 'emerald-mint'
  | 'solarized-light'
  | 'dark-slate'
  | 'oled-midnight'
  | 'nord-polar'
  | 'solarized-dark'
  | 'hc-light'
  | 'hc-dark'
  // Theme Gallery (theme_gallery.ts): every gallery id starts with "g-".
  | `g-${string}`
  | 'custom';

export type UiFontFamilyId = 'system' | 'looseleaf' | 'humanist' | 'serif' | 'mono' | 'dyslexic';
export type UiDensityId = 'compact' | 'comfortable' | 'spacious';
export type LooseleafRuleStyleId = 'ruled' | 'dots' | 'graph' | 'plain';
export type LooseleafPenWeightId = 'fine' | 'fountain' | 'bold';
export type PdfPaperTintId =
  | 'white'
  | 'cream'
  | 'sepia'
  | 'sage'
  | 'mist'
  | 'dark_invert'
  | 'oled_dim';

export type WorkspacePresetId = 'balanced' | 'zen_reading' | 'synthesis_matrix' | 'drafting_split';

export type ThemeCategoryLabel =
  | 'Looseleaf Daylight & Studio (16)'
  | 'Looseleaf Nocturnal Desk (8)'
  | 'Classic & Daylight'
  | 'Parchment & Botanical'
  | 'Dark & Low-Light'
  | 'High-Contrast'
  | GalleryFamilyLabel;

/** Theme Gallery families (theme_gallery.ts), in the order the picker shows them. */
export const GALLERY_FAMILIES = [
  'Stationery Papers',
  'Hand-Drawn & Sketch',
  'Editorial & Academic Print',
  'Design Gallery: Web & Dashboards',
  'Design Gallery: Mobile Apps',
  'Tactile & Dimensional',
  'Bold & Neobrutalist',
  'Retro Desktops',
  'Terminals & Pixel Art',
  'Graphic Design Movements',
  'Sci-Fi & Neon',
  'Community Presets',
  'Multi-Theme Kit Palettes',
] as const;
export type GalleryFamilyLabel = (typeof GALLERY_FAMILIES)[number];

/** Component skins: how buttons, tabs, cards and fields are drawn (theme_skins.css). */
export type ThemeSkinId =
  | 'none'
  | 'stationery'
  | 'sketch'
  | 'sticker'
  | 'editorial'
  | 'academic'
  | 'swiss'
  | 'modern'
  | 'flat'
  | 'soft'
  | 'capsule'
  | 'brutal'
  | 'riso'
  | 'clay'
  | 'neumorph'
  | 'papercut'
  | 'glass'
  | 'gloss'
  | 'metal'
  | 'bevel'
  | 'luna'
  | 'onebit'
  | 'terminal'
  | 'pixel'
  | 'scifi';

/** Background patterns painted on sidebar panes (lines are contrast-checked like any background). */
export type ThemePatternId = 'none' | 'ruled' | 'ledger' | 'grid' | 'dots' | 'halftone' | 'pinstripe' | 'scanlines' | 'grain';

export interface ThemePaletteTokens {
  id: ThemeId;
  name: string;
  category: ThemeCategoryLabel;
  scheme: 'light' | 'dark';
  looseleafStyle?: boolean;
  llMarker?: string;
  llHi?: string;
  llRuleBlue?: string;
  llRuleRed?: string;
  base: string;
  light: string;
  verylight: string;
  verydark: string;
  veryverydark: string;
  surface: string;
  text: string;
  muted: string;
  link: string;
  bibtexOk: string;
  bibtexMissing: string;
  bibtexErr: string;
  /** Gallery themes: component skin, pane pattern, font stack, title-bar colour and credits. */
  skin?: ThemeSkinId;
  pattern?: ThemePatternId;
  fontStack?: string;
  titleColor?: string;
  blurb?: string;
  inspiredBy?: string;
}

// Colour helpers shared by the palette builders and the appearance engine.
export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export function mixHex(a: string, b: string, weightB: number): string {
  const [r1, g1, b1] = parseHexRgb(a);
  const [r2, g2, b2] = parseHexRgb(b);
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(r1 * (1 - w) + r2 * w);
  const g = Math.round(g1 * (1 - w) + g2 * w);
  const bl = Math.round(b1 * (1 - w) + b2 * w);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl
    .toString(16)
    .padStart(2, '0')}`;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function mkLooseleafLight(
  id: ThemeId,
  name: string,
  desk: string,
  paper: string,
  pad: string,
  ink: string,
  marker: string,
  hi: string,
  link: string,
  ruleBlue = '#8fb0d4',
  ruleRed = '#d9776a'
): ThemePaletteTokens {
  return {
    id,
    name,
    category: 'Looseleaf Daylight & Studio (16)',
    scheme: 'light',
    looseleafStyle: true,
    llMarker: marker,
    llHi: hi,
    llRuleBlue: ruleBlue,
    llRuleRed: ruleRed,
    base: desk,
    light: pad,
    verylight: mixHex(paper, '#ffffff', 0.48),
    verydark: mixHex(paper, ink, 0.16),
    veryverydark: ink,
    surface: paper,
    text: ink,
    muted: mixHex(ink, paper, 0.28),
    link,
    bibtexOk: '#dfe9d8',
    bibtexMissing: mixHex(paper, desk, 0.26),
    bibtexErr: '#f6b8b0',
  };
}

function mkLooseleafDark(
  id: ThemeId,
  name: string,
  desk: string,
  paper: string,
  pad: string,
  ink: string,
  marker: string,
  hi: string,
  link: string,
  ruleBlue = '#4a6b8a',
  ruleRed = '#9f524c'
): ThemePaletteTokens {
  return {
    id,
    name,
    category: 'Looseleaf Nocturnal Desk (8)',
    scheme: 'dark',
    looseleafStyle: true,
    llMarker: marker,
    llHi: hi,
    llRuleBlue: ruleBlue,
    llRuleRed: ruleRed,
    base: desk,
    light: pad,
    verylight: mixHex(pad, '#ffffff', 0.06),
    verydark: mixHex(desk, '#000000', 0.28),
    veryverydark: mixHex(ink, paper, 0.35),
    surface: paper,
    text: ink,
    muted: mixHex(ink, paper, 0.26),
    link,
    bibtexOk: '#183a28',
    bibtexMissing: mixHex(paper, desk, 0.4),
    bibtexErr: '#4c1f24',
  };
}

export const CURATED_THEMES: ThemePaletteTokens[] = [
  // =========================================================================
  // A. 16 Looseleaf Daylight, Botanical & Studio Matching Color Combinations
  // =========================================================================
  {
    id: 'looseleaf',
    name: '1. Looseleaf Sage & Cream (Default)',
    category: 'Looseleaf Daylight & Studio (16)',
    scheme: 'light',
    looseleafStyle: true,
    llMarker: '#df6b3c',
    llHi: '#f8dc4c',
    llRuleBlue: '#8fb0d4',
    llRuleRed: '#d9776a',
    base: '#a8c8bb',
    light: '#f8f2de',
    verylight: '#fbf8f1',
    verydark: '#d8d0c0',
    veryverydark: '#2a2420',
    surface: '#f8f5ee',
    text: '#2a2420',
    muted: '#4a433c',
    link: '#2c4f9e',
    bibtexOk: '#dfe9d8',
    bibtexMissing: '#ece6da',
    bibtexErr: '#f6b8b0',
  },
  mkLooseleafLight(
    'll-oxford-blueprint',
    '2. Looseleaf Oxford Blueprint & Ivory',
    '#9db8d4',
    '#f9f7f2',
    '#eef4fb',
    '#1b2838',
    '#2563eb',
    '#fde047',
    '#1d4ed8',
    '#7da4cf',
    '#d96b6b'
  ),
  mkLooseleafLight(
    'll-terracotta-linen',
    '3. Looseleaf Terracotta & Raw Linen',
    '#d8a48f',
    '#fbf7f0',
    '#f7ede2',
    '#2d1e18',
    '#c84b31',
    '#f9d964',
    '#9a3412',
    '#b8a398',
    '#c84b31'
  ),
  mkLooseleafLight(
    'll-matcha-bamboo',
    '4. Looseleaf Matcha & Bamboo Washi',
    '#b5cba6',
    '#f7f8ef',
    '#eef3e2',
    '#1f2b1d',
    '#4d7c0f',
    '#e6f46c',
    '#166534',
    '#8eb596',
    '#cc6f5e'
  ),
  mkLooseleafLight(
    'll-lavender-press',
    '5. Looseleaf Lavender Letterpress',
    '#beb8dc',
    '#faf8fd',
    '#f2effa',
    '#231e34',
    '#6d28d9',
    '#f9e076',
    '#4c1d95',
    '#a39cd1',
    '#d46a84'
  ),
  mkLooseleafLight(
    'll-sunlit-ochre',
    '6. Looseleaf Sunlit Ochre & Canary',
    '#dfc48b',
    '#fcf9ee',
    '#fbf3d0',
    '#2b2212',
    '#b45309',
    '#fde047',
    '#92400e',
    '#9ab4cf',
    '#d96b59'
  ),
  mkLooseleafLight(
    'll-rosewood-blush',
    '7. Looseleaf Rosewood & Cotton Blush',
    '#d4aeb8',
    '#fdf8f9',
    '#f8edf0',
    '#2c1920',
    '#be185d',
    '#fce277',
    '#9d174d',
    '#ba9eb0',
    '#cf5975'
  ),
  mkLooseleafLight(
    'll-nordic-fjord',
    '8. Looseleaf Nordic Fjord & Birch',
    '#9ec2cc',
    '#f6f9fa',
    '#eaf2f5',
    '#16262e',
    '#0e7490',
    '#f8e16c',
    '#0f52ba',
    '#7fb0c4',
    '#d4726a'
  ),
  mkLooseleafLight(
    'll-bodleian-vellum',
    '9. Looseleaf Bodleian Archival Vellum',
    '#c7b597',
    '#f7f0e0',
    '#efe4cb',
    '#281e13',
    '#9a3412',
    '#f6d55c',
    '#7c2d12',
    '#9caab8',
    '#c4604e'
  ),
  mkLooseleafLight(
    'll-kyoto-sakura',
    '10. Looseleaf Kyoto Sakura & Rice Washi',
    '#e6c4cb',
    '#fffafb',
    '#fcf0f3',
    '#2a1a1f',
    '#db2777',
    '#fde68a',
    '#9d174d',
    '#c7a6b8',
    '#db5879'
  ),
  mkLooseleafLight(
    'll-eucalyptus-slate',
    '11. Looseleaf Eucalyptus & Bristol',
    '#a3bfb8',
    '#f5f8f7',
    '#e9f1ef',
    '#192624',
    '#0f766e',
    '#f7df63',
    '#115e59',
    '#85afa8',
    '#d17266'
  ),
  mkLooseleafLight(
    'll-sienna-sketchbook',
    '12. Looseleaf Burnt Sienna & Kraft',
    '#c89f7e',
    '#f8f1e5',
    '#f0e4d0',
    '#2b1d12',
    '#c2410c',
    '#fbd85d',
    '#9a3412',
    '#9faab5',
    '#c24e3a'
  ),
  mkLooseleafLight(
    'll-cornflower-journal',
    '13. Looseleaf Cornflower & French Ruled',
    '#a9bee3',
    '#f8f9fd',
    '#edf2fc',
    '#192236',
    '#1d4ed8',
    '#fde047',
    '#1e40af',
    '#86a4dc',
    '#d96b78'
  ),
  mkLooseleafLight(
    'll-pistachio-cream',
    '14. Looseleaf Pistachio & Buttercream',
    '#c5d6af',
    '#fcfaf0',
    '#f5f3dc',
    '#23291a',
    '#65a30d',
    '#fef08a',
    '#3f6212',
    '#9ab899',
    '#cf715f'
  ),
  mkLooseleafLight(
    'll-pebble-architect',
    '15. Looseleaf Architect Pebble & Bond',
    '#bfc4c9',
    '#fafafa',
    '#f1f3f5',
    '#181b20',
    '#dc2626',
    '#fde047',
    '#1d4ed8',
    '#94a3b8',
    '#dc2626'
  ),
  mkLooseleafLight(
    'll-coastal-seafoam',
    '16. Looseleaf Coastal Seafoam & Sand',
    '#9fd1c8',
    '#f9f8f3',
    '#ebf5f2',
    '#132825',
    '#0284c7',
    '#f9e168',
    '#0369a1',
    '#7ab8c2',
    '#d9776a'
  ),

  // =========================================================================
  // B. 8 Looseleaf Nocturnal Lamp-Lit Dark Desk Combinations (WCAG AAA Chalk Ink)
  // =========================================================================
  mkLooseleafDark(
    'll-night-library',
    "17. Looseleaf Banker's Lamp Green (Dark)",
    '#12211b',
    '#1a2c25',
    '#20352d',
    '#f1ede4',
    '#f59e0b',
    '#2f5241',
    '#6ee7b7',
    '#385c4c',
    '#9f524c'
  ),
  mkLooseleafDark(
    'll-midnight-mahogany',
    '18. Looseleaf Midnight Mahogany & Gold',
    '#1d1412',
    '#271c19',
    '#31231f',
    '#f6ede5',
    '#fb923c',
    '#4d3427',
    '#fdba74',
    '#5c433a',
    '#a84c42'
  ),
  mkLooseleafDark(
    'll-astronomer-indigo',
    '19. Looseleaf Astronomer Indigo & Star',
    '#121829',
    '#1a2238',
    '#212b46',
    '#eef2ff',
    '#38bdf8',
    '#2c3d68',
    '#7dd3fc',
    '#3b4e7a',
    '#9e5163'
  ),
  mkLooseleafDark(
    'll-espresso-noir',
    '20. Looseleaf Espresso Noir & Chalk',
    '#171412',
    '#211d1a',
    '#292420',
    '#f4eee6',
    '#fbbf24',
    '#463b29',
    '#fcd34d',
    '#4d453e',
    '#9c5046'
  ),
  mkLooseleafDark(
    'll-charcoal-chalkboard',
    '21. Looseleaf Slate Chalkboard & Chalk',
    '#15181c',
    '#1e2329',
    '#252b33',
    '#f1f5f9',
    '#facc15',
    '#364150',
    '#93c5fd',
    '#424e5e',
    '#9c5151'
  ),
  mkLooseleafDark(
    'll-deep-fjord-night',
    '22. Looseleaf Deep Fjord Nocturne',
    '#0e1e24',
    '#162b33',
    '#1c353f',
    '#e8f5f8',
    '#2dd4bf',
    '#234a57',
    '#5eead4',
    '#315866',
    '#9a5252'
  ),
  mkLooseleafDark(
    'll-plum-velvet-night',
    '23. Looseleaf Velvet Plum & Rose-Gold',
    '#1f1422',
    '#2a1b2e',
    '#332238',
    '#f8edf9',
    '#f472b6',
    '#4b2e53',
    '#f9a8d4',
    '#573b61',
    '#ad4c68'
  ),
  mkLooseleafDark(
    'll-oled-inkwell',
    '24. Looseleaf True OLED Inkwell',
    '#05070a',
    '#0d1016',
    '#131820',
    '#f8fafc',
    '#60a5fa',
    '#1d3557',
    '#7dd3fc',
    '#2d3b4e',
    '#8f4444'
  ),

  // =========================================================================
  // C. Classic Qiqqa & Modern Studio Themes (Non-Looseleaf Crisp Chrome)
  // =========================================================================
  {
    id: 'qiqqa-blue',
    name: 'Classic Qiqqa Powder Blue',
    category: 'Classic & Daylight',
    scheme: 'light',
    base: '#dce6f2',
    light: '#eaf1f9',
    verylight: '#f6f9fc',
    verydark: '#c5d5e8',
    veryverydark: '#9ab0cb',
    surface: '#ffffff',
    text: '#111827',
    muted: '#475569',
    link: '#0b4f9c',
    bibtexOk: '#d8f8d3',
    bibtexMissing: '#f1f5f9',
    bibtexErr: '#fee2e2',
  },
  {
    id: 'qiqqa-silver',
    name: 'Platinum Silver Studio',
    category: 'Classic & Daylight',
    scheme: 'light',
    base: '#e5e7eb',
    light: '#f1f3f5',
    verylight: '#f9fafb',
    verydark: '#d1d5db',
    veryverydark: '#9ca3af',
    surface: '#ffffff',
    text: '#111827',
    muted: '#4b5563',
    link: '#1d4ed8',
    bibtexOk: '#dcfce7',
    bibtexMissing: '#f3f4f6',
    bibtexErr: '#fee2e2',
  },
  {
    id: 'daylight-ivory',
    name: 'Modern Daylight Paper',
    category: 'Classic & Daylight',
    scheme: 'light',
    base: '#f1f0ec',
    light: '#f7f6f3',
    verylight: '#fcfbf9',
    verydark: '#e2e0d8',
    veryverydark: '#b8b5aa',
    surface: '#ffffff',
    text: '#18181b',
    muted: '#52525b',
    link: '#0f5394',
    bibtexOk: '#dcfce7',
    bibtexMissing: '#f4f4f5',
    bibtexErr: '#fee2e2',
  },
  {
    id: 'rose-quartz',
    name: 'Warm Rose Quartz',
    category: 'Classic & Daylight',
    scheme: 'light',
    base: '#f2dfe4',
    light: '#f9ecef',
    verylight: '#fdf7f8',
    verydark: '#e4c7cf',
    veryverydark: '#be95a1',
    surface: '#ffffff',
    text: '#1f1218',
    muted: '#5f434d',
    link: '#9d174d',
    bibtexOk: '#dcfce7',
    bibtexMissing: '#faf5f7',
    bibtexErr: '#ffe4e6',
  },
  {
    id: 'lavender-mist',
    name: 'Classic Qiqqa Mist',
    category: 'Classic & Daylight',
    scheme: 'light',
    base: '#e4e2f2',
    light: '#efeff9',
    verylight: '#f8f8fc',
    verydark: '#d0cde6',
    veryverydark: '#a4a0c4',
    surface: '#ffffff',
    text: '#171526',
    muted: '#4c4966',
    link: '#3730a3',
    bibtexOk: '#dcfce7',
    bibtexMissing: '#f3f2fa',
    bibtexErr: '#fee2e2',
  },

  // Parchment & Botanical (5)
  {
    id: 'warm-parchment',
    name: 'Bodleian Warm Parchment',
    category: 'Parchment & Botanical',
    scheme: 'light',
    base: '#ece3d0',
    light: '#f4eee1',
    verylight: '#fbf8f1',
    verydark: '#ddd0b6',
    veryverydark: '#b6a382',
    surface: '#fffdf8',
    text: '#261e14',
    muted: '#61523f',
    link: '#8c3b14',
    bibtexOk: '#deefd2',
    bibtexMissing: '#f5efe2',
    bibtexErr: '#f9d7d3',
  },
  {
    id: 'oxford-sepia',
    name: 'Deep Archival Sepia (Low Blue-Light)',
    category: 'Parchment & Botanical',
    scheme: 'light',
    base: '#e3d5ba',
    light: '#ede2cc',
    verylight: '#f6efdf',
    verydark: '#d1be9a',
    veryverydark: '#a69069',
    surface: '#faf4e6',
    text: '#291f12',
    muted: '#5e4c34',
    link: '#7c2d12',
    bibtexOk: '#d9ead3',
    bibtexMissing: '#efe5d0',
    bibtexErr: '#f4cccc',
  },
  {
    id: 'botanical-sage',
    name: 'Botanical Sage & Forest',
    category: 'Parchment & Botanical',
    scheme: 'light',
    base: '#dce8df',
    light: '#eaf2ec',
    verylight: '#f6faf7',
    verydark: '#c5d8ca',
    veryverydark: '#95b29d',
    surface: '#fcfffd',
    text: '#122117',
    muted: '#3f5947',
    link: '#14532d',
    bibtexOk: '#d1fae5',
    bibtexMissing: '#eef5f0',
    bibtexErr: '#fee2e2',
  },
  {
    id: 'emerald-mint',
    name: 'Cambridge Mint & Pine',
    category: 'Parchment & Botanical',
    scheme: 'light',
    base: '#d7ece8',
    light: '#e6f5f2',
    verylight: '#f4fbf9',
    verydark: '#beddd7',
    veryverydark: '#8cb7af',
    surface: '#ffffff',
    text: '#0f2421',
    muted: '#3b5c57',
    link: '#0f766e',
    bibtexOk: '#d1fae5',
    bibtexMissing: '#edf7f5',
    bibtexErr: '#fee2e2',
  },
  {
    id: 'solarized-light',
    name: 'Solarized Academic Light',
    category: 'Parchment & Botanical',
    scheme: 'light',
    base: '#eee8d5',
    light: '#f5f0e0',
    verylight: '#fdf6e3',
    verydark: '#dfd8c2',
    veryverydark: '#b5ad96',
    surface: '#fdf6e3',
    text: '#073642',
    muted: '#586e75',
    link: '#268bd2',
    bibtexOk: '#e2eed0',
    bibtexMissing: '#f2ecda',
    bibtexErr: '#f8d7d5',
  },

  // Dark & Low-Light (4 — zero purple-on-dark!)
  {
    id: 'dark-slate',
    name: 'Classic Dark Slate',
    category: 'Dark & Low-Light',
    scheme: 'dark',
    base: '#1e2430',
    light: '#252d3b',
    verylight: '#2d3748',
    verydark: '#151a23',
    veryverydark: '#3b475c',
    surface: '#19202b',
    text: '#e2e8f0',
    muted: '#94a3b8',
    link: '#60a5fa',
    bibtexOk: '#173826',
    bibtexMissing: '#232b38',
    bibtexErr: '#451d23',
  },
  {
    id: 'oled-midnight',
    name: 'True Black OLED',
    category: 'Dark & Low-Light',
    scheme: 'dark',
    base: '#0a0d12',
    light: '#11161f',
    verylight: '#171e29',
    verydark: '#040608',
    veryverydark: '#2b3545',
    surface: '#000000',
    text: '#f1f5f9',
    muted: '#94a3b8',
    link: '#38bdf8',
    bibtexOk: '#0f2e1d',
    bibtexMissing: '#121821',
    bibtexErr: '#3b151b',
  },
  {
    id: 'nord-polar',
    name: 'Nord Polar Night',
    category: 'Dark & Low-Light',
    scheme: 'dark',
    base: '#2e3440',
    light: '#3b4252',
    verylight: '#434c5e',
    verydark: '#242933',
    veryverydark: '#4c566a',
    surface: '#292e39',
    text: '#eceff4',
    muted: '#aeb8c7',
    link: '#88c0d0',
    bibtexOk: '#243b31',
    bibtexMissing: '#353c4a',
    bibtexErr: '#4a252b',
  },
  {
    id: 'solarized-dark',
    name: 'Solarized Deep Teal',
    category: 'Dark & Low-Light',
    scheme: 'dark',
    base: '#073642',
    light: '#0b4351',
    verylight: '#115060',
    verydark: '#002b36',
    veryverydark: '#2c6270',
    surface: '#002b36',
    text: '#eee8d5',
    muted: '#93a1a1',
    link: '#2aa198',
    bibtexOk: '#0f4438',
    bibtexMissing: '#083a46',
    bibtexErr: '#4a2024',
  },

  // High-Contrast Accessibility (2)
  {
    id: 'hc-light',
    name: 'WCAG AAA High-Contrast Light',
    category: 'High-Contrast',
    scheme: 'light',
    base: '#e5e7eb',
    light: '#f3f4f6',
    verylight: '#ffffff',
    verydark: '#d1d5db',
    veryverydark: '#111827',
    surface: '#ffffff',
    text: '#000000',
    muted: '#1f2937',
    link: '#003399',
    bibtexOk: '#bbf7d0',
    bibtexMissing: '#f3f4f6',
    bibtexErr: '#fecaca',
  },
  {
    id: 'hc-dark',
    name: 'WCAG AAA High-Contrast Dark',
    category: 'High-Contrast',
    scheme: 'dark',
    base: '#0b0b0b',
    light: '#161616',
    verylight: '#222222',
    verydark: '#000000',
    veryverydark: '#d4d4d8',
    surface: '#000000',
    text: '#ffffff',
    muted: '#e4e4e7',
    link: '#fde047',
    bibtexOk: '#14532d',
    bibtexMissing: '#18181b',
    bibtexErr: '#7f1d1d',
  },
];

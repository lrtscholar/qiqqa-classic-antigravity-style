// v0.7.0 Unified Theme Studio (16 Curated Scholarly Themes + Live Custom Theme Builder +
// Typography / Scale / Density / PDF Paper Tint / Sioyek Reading Ruler) &
// Universal Reshapable, Movable (Swap Left<->Right / Dock Bottom / Float), Reorderable Sidebars.

import { contrastRatio, ensureContrast, harmonizePaletteContrast } from './a11y_contrast';
import { icon } from './icons';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
  | 'High-Contrast';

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
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(LOOSELEAF_DEFAULT_MIGRATION_KEY, '1');
      return def;
    }
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    const merged: AppearanceSettings = {
      ...def,
      ...parsed,
      customColors: { ...def.customColors, ...(parsed.customColors ?? {}) },
    };
    if (!localStorage.getItem(LOOSELEAF_DEFAULT_MIGRATION_KEY)) {
      localStorage.setItem(LOOSELEAF_DEFAULT_MIGRATION_KEY, '1');
      if (!parsed.themeId || parsed.themeId === 'qiqqa-blue') {
        merged.themeId = 'looseleaf';
        saveAppearanceSettings(merged);
      }
    }
    return merged;
  } catch {
    return def;
  }
}

export function saveAppearanceSettings(s: AppearanceSettings) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(s));
    localStorage.setItem(LOOSELEAF_DEFAULT_MIGRATION_KEY, '1');
  } catch {
    // ignore storage quota errors
  }
}

function parseHexRgb(hex: string): [number, number, number] {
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

function mixHex(a: string, b: string, weightB: number): string {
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

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Resolves the active palette and lifts its ink (text, muted pencil, link) to WCAG AA
 * (AAA for high-contrast themes) against every paper/desk surface it is painted on.
 */
export function resolveActivePalette(s: AppearanceSettings): ThemePaletteTokens {
  return harmonizePaletteContrast(resolveRawPalette(s));
}

function resolveRawPalette(s: AppearanceSettings): ThemePaletteTokens {
  if (s.themeId !== 'custom') {
    return CURATED_THEMES.find((t) => t.id === s.themeId) ?? CURATED_THEMES[0];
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
  root.style.colorScheme = pal.scheme;

  const onLink = relativeLuminance(pal.link) > 0.52 ? '#0f172a' : '#ffffff';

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
  const statusBgs = [pal.surface, pal.light, pal.verylight, pal.base, pal.verydark];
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
  root.style.setProperty('--accent-success', isDark ? '#4ade80' : '#15803d');
  root.style.setProperty('--accent-danger', isDark ? '#f87171' : '#b91c1c');

  // Typography & Scale (auto-selects Looseleaf's hand-lettered Kevin Sans when any Looseleaf palette is active & font is Default)
  const effectiveFontId: UiFontFamilyId =
    isLl && s.uiFontFamily === 'system' ? 'looseleaf' : s.uiFontFamily;
  const fontStack = FONT_STACKS[effectiveFontId] ?? FONT_STACKS.system;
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

// ============================================================================
// 2. Universal Reshapable, Movable & Reorderable Sidebar Layout Manager
// ============================================================================

export type SidebarId =
  | 'start_right'
  | 'library_left'
  | 'library_right'
  | 'reader_left'
  | 'reader_right';

export type SidebarDockMode = 'left' | 'right' | 'bottom' | 'float';

export interface SidebarPanelConfig {
  id: SidebarId;
  title: string;
  dock: SidebarDockMode;
  collapsed: boolean;
  widthPx: number;
  defaultWidthPx: number;
  minWidthPx: number;
  maxWidthPx: number;
  bottomHeightPx: number;
  floatRect: { x: number; y: number; w: number; h: number };
  sectionOrder: string[];
  hiddenSections: string[];
}

const SIDEBAR_STORAGE_KEY = 'folio_sidebar_layouts_v7';

export function createDefaultSidebarLayouts(): Record<SidebarId, SidebarPanelConfig> {
  return {
    start_right: {
      id: 'start_right',
      title: 'Quick-Start & Studio Tools',
      dock: 'right',
      collapsed: false,
      widthPx: 288,
      defaultWidthPx: 288,
      minWidthPx: 190,
      maxWidthPx: 500,
      bottomHeightPx: 220,
      floatRect: { x: 980, y: 92, w: 310, h: 520 },
      sectionOrder: ['webcasts', 'extensions'],
      hiddenSections: [],
    },
    library_left: {
      id: 'library_left',
      title: 'Filter Explorer',
      dock: 'left',
      collapsed: false,
      widthPx: 252,
      defaultWidthPx: 252,
      minWidthPx: 175,
      maxWidthPx: 480,
      bottomHeightPx: 230,
      floatRect: { x: 40, y: 100, w: 280, h: 560 },
      sectionOrder: [
        'sort',
        'tags',
        'autotags',
        'stage',
        'author',
        'publication',
        'year',
        'rating',
        'theme',
        'type',
      ],
      hiddenSections: [],
    },
    library_right: {
      id: 'library_right',
      title: 'Document Inspector',
      dock: 'right',
      collapsed: false,
      widthPx: 308,
      defaultWidthPx: 308,
      minWidthPx: 210,
      maxWidthPx: 560,
      bottomHeightPx: 250,
      floatRect: { x: 960, y: 100, w: 340, h: 600 },
      sectionOrder: ['properties', 'annotations', 'preview'],
      hiddenSections: [],
    },
    reader_left: {
      id: 'reader_left',
      title: 'Discovery InfoBar',
      dock: 'left',
      collapsed: false,
      widthPx: 214,
      defaultWidthPx: 214,
      minWidthPx: 165,
      maxWidthPx: 440,
      bottomHeightPx: 215,
      floatRect: { x: 36, y: 104, w: 260, h: 540 },
      sectionOrder: [
        'duplicates',
        'online',
        'linked',
        'citations',
        'also_by',
        'keywords',
        'themes',
        'relevant',
        'portals',
      ],
      hiddenSections: [],
    },
    reader_right: {
      id: 'reader_right',
      title: 'Metadata & Notes',
      dock: 'right',
      collapsed: false,
      widthPx: 274,
      defaultWidthPx: 274,
      minWidthPx: 200,
      maxWidthPx: 540,
      bottomHeightPx: 240,
      floatRect: { x: 980, y: 104, w: 320, h: 580 },
      sectionOrder: ['properties', 'annotations', 'preview'],
      hiddenSections: [],
    },
  };
}

let cachedSidebarLayouts: Record<SidebarId, SidebarPanelConfig> | null = null;

export function getSidebarLayouts(): Record<SidebarId, SidebarPanelConfig> {
  if (cachedSidebarLayouts) return cachedSidebarLayouts;
  const defaults = createDefaultSidebarLayouts();
  try {
    const raw = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<SidebarId, Partial<SidebarPanelConfig>>>;
      for (const k of Object.keys(defaults) as SidebarId[]) {
        if (parsed[k]) {
          defaults[k] = {
            ...defaults[k],
            ...parsed[k],
            floatRect: { ...defaults[k].floatRect, ...(parsed[k]?.floatRect ?? {}) },
            sectionOrder:
              Array.isArray(parsed[k]?.sectionOrder) && parsed[k]!.sectionOrder!.length > 0
                ? parsed[k]!.sectionOrder!
                : defaults[k].sectionOrder,
            hiddenSections: Array.isArray(parsed[k]?.hiddenSections)
              ? parsed[k]!.hiddenSections!
              : [],
          };
        }
      }
    }
  } catch {
    // ignore corrupt storage
  }
  cachedSidebarLayouts = defaults;
  return defaults;
}

export function saveSidebarLayouts() {
  if (!cachedSidebarLayouts) return;
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(cachedSidebarLayouts));
  } catch {
    // ignore
  }
}

export function resetAllSidebarLayouts() {
  cachedSidebarLayouts = createDefaultSidebarLayouts();
  saveSidebarLayouts();
}

export function swapViewSidebars(view: 'start' | 'library' | 'reader') {
  const layouts = getSidebarLayouts();
  if (view === 'start') {
    layouts.start_right.dock = layouts.start_right.dock === 'left' ? 'right' : 'left';
    layouts.start_right.collapsed = false;
  } else if (view === 'library') {
    const a = layouts.library_left.dock;
    const b = layouts.library_right.dock;
    if ((a === 'left' && b === 'right') || (a === 'right' && b === 'left')) {
      layouts.library_left.dock = b;
      layouts.library_right.dock = a;
    } else {
      layouts.library_left.dock = a === 'left' ? 'right' : 'left';
      layouts.library_right.dock = layouts.library_left.dock === 'left' ? 'right' : 'left';
    }
    layouts.library_left.collapsed = false;
    layouts.library_right.collapsed = false;
  } else {
    const a = layouts.reader_left.dock;
    const b = layouts.reader_right.dock;
    if ((a === 'left' && b === 'right') || (a === 'right' && b === 'left')) {
      layouts.reader_left.dock = b;
      layouts.reader_right.dock = a;
    } else {
      layouts.reader_left.dock = a === 'left' ? 'right' : 'left';
      layouts.reader_right.dock = layouts.reader_left.dock === 'left' ? 'right' : 'left';
    }
    layouts.reader_left.collapsed = false;
    layouts.reader_right.collapsed = false;
  }
  saveSidebarLayouts();
}

export function orderAndFilterSections<T extends { id: string }>(
  items: T[],
  cfg: SidebarPanelConfig
): T[] {
  const orderMap = new Map<string, number>();
  cfg.sectionOrder.forEach((id, i) => orderMap.set(id, i));
  const hidden = new Set(cfg.hiddenSections);
  const visible = items.filter((it) => !hidden.has(it.id));
  const pool = visible.length > 0 ? visible : items.slice(0, 1);
  return [...pool].sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
}

export interface SidebarSectionMeta {
  id: string;
  label: string;
}

export function openSidebarSectionsModal(
  sidebarId: SidebarId,
  availableSections: SidebarSectionMeta[],
  onChanged: () => void
) {
  document.getElementById('qiqqa-sidebar-sections-modal')?.remove();
  const layouts = getSidebarLayouts();
  const cfg = layouts[sidebarId];
  // Ensure every available section ID is present in sectionOrder
  for (const s of availableSections) {
    if (!cfg.sectionOrder.includes(s.id)) cfg.sectionOrder.push(s.id);
  }

  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-sidebar-sections-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const renderInner = () => {
    const orderedIds = cfg.sectionOrder.filter((id) => availableSections.some((s) => s.id === id));
    wrap.innerHTML = `
      <div class="qiqqa-modal-window" style="width:460px;">
        <div class="qiqqa-modal-titlebar">
          <span>Customize Sidebar: ${escapeHtml(cfg.title)}</span>
          <button class="aug-small-btn" id="qssm-close">✕</button>
        </div>
        <div style="padding:12px 14px;background:var(--q-surface);display:flex;flex-direction:column;gap:10px;">
          <div>
            <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:5px;">Dock Position &amp; Width</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${(['left', 'right', 'bottom', 'float'] as SidebarDockMode[])
                .map(
                  (d) =>
                    `<button class="aug-small-btn ${cfg.dock === d ? 'primary' : ''}" data-qssm-dock="${d}">${
                      d === 'left'
                        ? '◧ Dock Left'
                        : d === 'right'
                          ? '◨ Dock Right'
                          : d === 'bottom'
                            ? '⬓ Dock Bottom'
                            : '❐ Float Panel'
                    }</button>`
                )
                .join('')}
              <button class="aug-small-btn" id="qssm-reset-size" title="Reset width/height to default">↺ Reset Size (${cfg.defaultWidthPx}px)</button>
            </div>
          </div>

          <div>
            <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:4px;">Reorder &amp; Show/Hide Sections</div>
            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:6px;">Use ↑/↓ to reorder sections or uncheck sections you rarely use.</div>
            <div style="display:flex;flex-direction:column;gap:4px;max-height:280px;overflow-y:auto;">
              ${orderedIds
                .map((id, idx) => {
                  const meta = availableSections.find((s) => s.id === id)!;
                  const visible = !cfg.hiddenSections.includes(id);
                  return `
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:5px 8px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                      <label style="display:flex;align-items:center;gap:7px;cursor:pointer;font-size:12px;font-weight:500;">
                        <input type="checkbox" data-qssm-vis="${escapeHtml(id)}" ${visible ? 'checked' : ''} />
                        <span>${escapeHtml(meta.label)}</span>
                      </label>
                      <div style="display:inline-flex;gap:3px;">
                        <button class="aug-small-btn" data-qssm-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move section up">↑</button>
                        <button class="aug-small-btn" data-qssm-dn="${idx}" ${idx === orderedIds.length - 1 ? 'disabled' : ''} title="Move section down">↓</button>
                      </div>
                    </div>`;
                })
                .join('')}
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:4px;border-top:1px solid var(--q-verydark);">
            <button class="aug-small-btn" id="qssm-reset-all">Restore Default Order</button>
            <button class="aug-small-btn primary" id="qssm-done">Done</button>
          </div>
        </div>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-qssm-dock]').forEach((btn) =>
      btn.addEventListener('click', () => {
        cfg.dock = btn.dataset.qssmDock as SidebarDockMode;
        cfg.collapsed = false;
        saveSidebarLayouts();
        onChanged();
        renderInner();
      })
    );
    wrap.querySelector('#qssm-reset-size')?.addEventListener('click', () => {
      cfg.widthPx = cfg.defaultWidthPx;
      cfg.bottomHeightPx = 225;
      saveSidebarLayouts();
      onChanged();
    });
    wrap.querySelectorAll<HTMLInputElement>('[data-qssm-vis]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const id = chk.dataset.qssmVis!;
        if (chk.checked) {
          cfg.hiddenSections = cfg.hiddenSections.filter((x) => x !== id);
        } else {
          const remaining = availableSections.filter(
            (s) => s.id !== id && !cfg.hiddenSections.includes(s.id)
          );
          if (remaining.length > 0 && !cfg.hiddenSections.includes(id)) {
            cfg.hiddenSections.push(id);
          } else {
            chk.checked = true;
          }
        }
        saveSidebarLayouts();
        onChanged();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-qssm-up]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.qssmUp);
        if (i > 0) {
          const tmp = orderedIds[i - 1];
          orderedIds[i - 1] = orderedIds[i];
          orderedIds[i] = tmp;
          cfg.sectionOrder = orderedIds;
          saveSidebarLayouts();
          onChanged();
          renderInner();
        }
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-qssm-dn]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.qssmDn);
        if (i < orderedIds.length - 1) {
          const tmp = orderedIds[i + 1];
          orderedIds[i + 1] = orderedIds[i];
          orderedIds[i] = tmp;
          cfg.sectionOrder = orderedIds;
          saveSidebarLayouts();
          onChanged();
          renderInner();
        }
      })
    );
    wrap.querySelector('#qssm-reset-all')?.addEventListener('click', () => {
      const def = createDefaultSidebarLayouts()[sidebarId];
      cfg.sectionOrder = [...def.sectionOrder];
      cfg.hiddenSections = [];
      saveSidebarLayouts();
      onChanged();
      renderInner();
    });
    const closeModal = () => {
      window.removeEventListener('keydown', onEsc, true);
      wrap.remove();
    };
    wrap.querySelector('#qssm-close')?.addEventListener('click', closeModal);
    wrap.querySelector('#qssm-done')?.addEventListener('click', closeModal);
  };

  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      window.removeEventListener('keydown', onEsc, true);
      wrap.remove();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  renderInner();
  wrap.addEventListener('click', (ev) => {
    if (ev.target === wrap) {
      window.removeEventListener('keydown', onEsc, true);
      wrap.remove();
    }
  });
  document.body.appendChild(wrap);
}

/**
 * Renders the sleek 24px reshapable/movable header bar inside any sidebar panel,
 * wiring Swap Left/Right, Dock Bottom, Float Panel, Customize Sections, and Collapse.
 */
export function renderSidebarHeaderBarHtml(
  sidebarId: SidebarId,
  overrideTitle?: string
): string {
  const cfg = getSidebarLayouts()[sidebarId];
  const title = overrideTitle || cfg.title;
  return `
    <div class="q-sidebar-header-bar" data-sb-header="${sidebarId}">
      <span class="q-sidebar-header-title" title="${escapeHtml(title)} — Drag splitter edge to resize, or move Left / Right / Bottom / Float!">${escapeHtml(title)}</span>
      <span class="q-sidebar-header-actions">
        <button class="q-sb-icon-btn" data-sb-swap="${sidebarId}" title="Move / Swap Sidebar Left ↔ Right">${icon('swap_h', 12)}</button>
        <button class="q-sb-icon-btn ${cfg.dock === 'bottom' ? 'active' : ''}" data-sb-bottom="${sidebarId}" title="${cfg.dock === 'bottom' ? 'Dock back to Side' : 'Dock Sidebar at Bottom'}">${icon('dock_bottom', 12)}</button>
        <button class="q-sb-icon-btn ${cfg.dock === 'float' ? 'active' : ''}" data-sb-float="${sidebarId}" title="${cfg.dock === 'float' ? 'Pin Floating Panel back to Side' : 'Detach as Floating Draggable Panel'}">${icon('dock_float', 12)}</button>
        <button class="q-sb-icon-btn" data-sb-gear="${sidebarId}" title="Reorder or Show/Hide Sections in this Sidebar">${icon('settings', 12)}</button>
        <button class="q-sb-icon-btn" data-sb-collapse="${sidebarId}" title="${cfg.dock === 'float' ? 'Dock & Collapse Sidebar' : 'Collapse Sidebar'}">✕</button>
      </span>
    </div>
  `;
}

export interface AdaptiveSidebarSlotSpec {
  id: SidebarId;
  toggleBtnId?: string;
  availableSections: SidebarSectionMeta[];
  mountContent: (bodyHost: HTMLElement, cfg: SidebarPanelConfig) => void;
  forceHidden?: boolean;
  autoCollapsedOverride?: boolean;
  onClearAutoCollapse?: () => void;
}

const splitExpandedOverrides = new Set<SidebarId>();
const activeStageObservers = new Map<HTMLElement, ResizeObserver>();

/**
 * Mounts a responsive, reshapable, movable multi-sidebar stage around `mountCenter`.
 * Supports Left, Right, Bottom, and Draggable Floating sidebars with 60fps pointer-capture splitters!
 */
export function mountAdaptiveSidebarStage(
  stageRoot: HTMLElement,
  opts: {
    viewKind: 'start' | 'library' | 'reader';
    mountCenter: (centerHost: HTMLElement) => void;
    sidebars: AdaptiveSidebarSlotSpec[];
    onLayoutMutated: () => void;
  }
) {
  for (const [el, obs] of Array.from(activeStageObservers.entries())) {
    if (el === stageRoot || !el.isConnected) {
      obs.disconnect();
      activeStageObservers.delete(el);
    }
  }

  const layouts = getSidebarLayouts();
  stageRoot.innerHTML = '';
  stageRoot.className = 'q-adaptive-stage-root';

  const activeDockGroups = document.querySelectorAll('.dtl-group').length;
  const measuredW = stageRoot.getBoundingClientRect().width;
  const isNarrowOrSplitPane = activeDockGroups > 1 || (measuredW > 0 && measuredW < 880);
  if (!isNarrowOrSplitPane && !opts.sidebars.some((s) => s.autoCollapsedOverride)) {
    splitExpandedOverrides.clear();
  }
  if (isNarrowOrSplitPane) {
    stageRoot.classList.add('q-compact-pane');
  }

  const isEffectivelyCollapsed = (spec: AdaptiveSidebarSlotSpec, cfg: SidebarPanelConfig): boolean => {
    if (cfg.collapsed) return true;
    if (spec.autoCollapsedOverride && !splitExpandedOverrides.has(spec.id)) return true;
    if (isNarrowOrSplitPane && cfg.dock !== 'float' && !splitExpandedOverrides.has(spec.id)) {
      return true;
    }
    return false;
  };

  const toggleCollapsedState = (spec: AdaptiveSidebarSlotSpec, cfg: SidebarPanelConfig, expand: boolean) => {
    if (isNarrowOrSplitPane) {
      if (expand) {
        splitExpandedOverrides.add(spec.id);
        cfg.collapsed = false;
      } else {
        splitExpandedOverrides.delete(spec.id);
      }
    } else if (spec.autoCollapsedOverride) {
      if (expand) {
        spec.onClearAutoCollapse?.();
        splitExpandedOverrides.add(spec.id);
        cfg.collapsed = false;
      } else {
        splitExpandedOverrides.delete(spec.id);
        cfg.collapsed = true;
      }
    } else {
      cfg.collapsed = !expand;
    }
    saveSidebarLayouts();
    opts.onLayoutMutated();
  };

  const topRow = document.createElement('div');
  topRow.className = 'q-adaptive-top-row';
  stageRoot.appendChild(topRow);

  const visibleSpecs = opts.sidebars.filter((s) => !s.forceHidden);
  const leftSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'left');
  const rightSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'right');
  const bottomSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'bottom');
  const floatSpecs = visibleSpecs.filter((s) => layouts[s.id].dock === 'float');

  const wireHeaderButtons = (hostEl: HTMLElement, spec: AdaptiveSidebarSlotSpec) => {
    const cfg = layouts[spec.id];
    hostEl.querySelector(`[data-sb-swap="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (cfg.dock === 'bottom' || cfg.dock === 'float') {
        cfg.dock = spec.id.endsWith('_left') ? 'right' : 'left';
        saveSidebarLayouts();
      } else {
        swapViewSidebars(opts.viewKind);
      }
      splitExpandedOverrides.add(spec.id);
      opts.onLayoutMutated();
    });
    hostEl.querySelector(`[data-sb-bottom="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      cfg.dock = cfg.dock === 'bottom' ? (spec.id.endsWith('_left') ? 'left' : 'right') : 'bottom';
      cfg.collapsed = false;
      splitExpandedOverrides.add(spec.id);
      saveSidebarLayouts();
      opts.onLayoutMutated();
    });
    hostEl.querySelector(`[data-sb-float="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      cfg.dock = cfg.dock === 'float' ? (spec.id.endsWith('_left') ? 'left' : 'right') : 'float';
      cfg.collapsed = false;
      splitExpandedOverrides.add(spec.id);
      saveSidebarLayouts();
      opts.onLayoutMutated();
    });
    hostEl.querySelector(`[data-sb-gear="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      openSidebarSectionsModal(spec.id, spec.availableSections, opts.onLayoutMutated);
    });
    hostEl.querySelector(`[data-sb-collapse="${spec.id}"]`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (cfg.dock === 'float') {
        cfg.dock = spec.id.endsWith('_left') ? 'left' : 'right';
      }
      toggleCollapsedState(spec, cfg, false);
    });
  };

  const buildSidePanel = (spec: AdaptiveSidebarSlotSpec, side: 'left' | 'right') => {
    const cfg = layouts[spec.id];
    const collapsedNow = isEffectivelyCollapsed(spec, cfg);
    const region = document.createElement('div');
    region.className = `collapsible-region q-sidebar-dock-${side}`;
    region.dataset.sidebarId = spec.id;

    const edgeStrip = document.createElement('div');
    edgeStrip.className = 'collapsible-edge';
    if (spec.toggleBtnId) edgeStrip.id = spec.toggleBtnId;
    edgeStrip.title = `${collapsedNow ? 'Expand' : 'Collapse'} ${cfg.title} (Right-click for Sidebar Move/Dock options)`;
    edgeStrip.textContent =
      side === 'left' ? (collapsedNow ? '›' : '‹') : collapsedNow ? '‹' : '›';
    edgeStrip.addEventListener('click', () => {
      toggleCollapsedState(spec, cfg, collapsedNow);
    });
    edgeStrip.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      openSidebarSectionsModal(spec.id, spec.availableSections, opts.onLayoutMutated);
    });

    if (collapsedNow) {
      const collapsedRail = document.createElement('button');
      collapsedRail.className = 'q-collapsed-sidebar-rail';
      collapsedRail.title = `Click to expand ${cfg.title}`;
      collapsedRail.innerHTML = `<span>${escapeHtml(cfg.title)}</span>`;
      collapsedRail.addEventListener('click', () => {
        toggleCollapsedState(spec, cfg, true);
      });
      if (side === 'left') {
        region.appendChild(collapsedRail);
        region.appendChild(edgeStrip);
      } else {
        region.appendChild(edgeStrip);
        region.appendChild(collapsedRail);
      }
      topRow.appendChild(region);
      return;
    }

    const panelBox = document.createElement('div');
    panelBox.className = 'q-resizable-sidebar-box';
    const maxStageSideW =
      measuredW > 320 ? Math.max(180, Math.floor(measuredW * 0.44)) : cfg.maxWidthPx;
    // A sidebar left at its default width grows with the wide-screen text factor, so its larger text still fits.
    const wideFactor = typeof window === 'undefined' ? 1 : Math.max(1, Math.min(1.4, window.innerWidth / 1600));
    const effectiveW =
      cfg.widthPx === cfg.defaultWidthPx ? Math.min(cfg.maxWidthPx, Math.round(cfg.defaultWidthPx * wideFactor)) : cfg.widthPx;
    panelBox.style.width = `${Math.min(effectiveW, maxStageSideW)}px`;
    panelBox.innerHTML = renderSidebarHeaderBarHtml(spec.id);
    const bodyHost = document.createElement('div');
    bodyHost.className = 'q-resizable-sidebar-body';
    panelBox.appendChild(bodyHost);

    const splitter = document.createElement('div');
    splitter.className = 'q-sidebar-splitter-v';
    splitter.dataset.sidebarSplitter = spec.id;
    splitter.title = `Drag to resize ${cfg.title} (${cfg.widthPx}px) · Double-click to reset`;

    splitter.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      splitter.setPointerCapture(ev.pointerId);
      const startX = ev.clientX;
      const startW = panelBox.getBoundingClientRect().width || cfg.widthPx;
      const maxAllowed = Math.min(
        cfg.maxWidthPx,
        Math.max(cfg.minWidthPx + 30, Math.floor(stageRoot.getBoundingClientRect().width * 0.5))
      );
      const onMove = (me: PointerEvent) => {
        const dx = side === 'left' ? me.clientX - startX : startX - me.clientX;
        const nextW = Math.round(Math.max(cfg.minWidthPx, Math.min(maxAllowed, startW + dx)));
        cfg.widthPx = nextW;
        panelBox.style.width = `${nextW}px`;
      };
      const onDone = () => {
        splitter.removeEventListener('pointermove', onMove);
        splitter.removeEventListener('pointerup', onDone);
        splitter.removeEventListener('pointercancel', onDone);
        splitter.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      splitter.addEventListener('pointermove', onMove);
      splitter.addEventListener('pointerup', onDone);
      splitter.addEventListener('pointercancel', onDone);
      splitter.addEventListener('lostpointercapture', onDone);
    });
    splitter.addEventListener('dblclick', () => {
      cfg.widthPx = cfg.defaultWidthPx;
      panelBox.style.width = `${cfg.widthPx}px`;
      saveSidebarLayouts();
    });

    if (side === 'left') {
      region.appendChild(panelBox);
      region.appendChild(edgeStrip);
      topRow.appendChild(region);
      topRow.appendChild(splitter);
    } else {
      topRow.appendChild(splitter);
      region.appendChild(edgeStrip);
      region.appendChild(panelBox);
      topRow.appendChild(region);
    }

    spec.mountContent(bodyHost, cfg);
    wireHeaderButtons(panelBox, spec);
  };

  // 1. Left Docked Sidebars
  for (const s of leftSpecs) buildSidePanel(s, 'left');

  // 2. Center Main Viewport
  const centerHost = document.createElement('div');
  centerHost.className = 'q-adaptive-center-host';
  topRow.appendChild(centerHost);
  opts.mountCenter(centerHost);

  // 3. Right Docked Sidebars
  for (const s of rightSpecs) buildSidePanel(s, 'right');

  // 4. Bottom Docked Sidebars
  const activeBottomCount = Math.max(1, bottomSpecs.length);
  for (const spec of bottomSpecs) {
    const cfg = layouts[spec.id];
    const collapsedNow = isEffectivelyCollapsed(spec, cfg);
    if (collapsedNow) {
      const botBar = document.createElement('button');
      botBar.className = 'q-collapsed-bottom-bar';
      botBar.textContent = `▲ Expand ${cfg.title}`;
      botBar.addEventListener('click', () => {
        toggleCollapsedState(spec, cfg, true);
      });
      stageRoot.appendChild(botBar);
      continue;
    }

    const hSplitter = document.createElement('div');
    hSplitter.className = 'q-sidebar-splitter-h';
    hSplitter.title = `Drag vertically to resize ${cfg.title} · Double-click to reset`;
    const botPane = document.createElement('div');
    botPane.className = 'q-bottom-sidebar-pane q-sidebar-dock-bottom';
    const stageH = stageRoot.getBoundingClientRect().height || window.innerHeight;
    const maxEachH = Math.max(130, Math.floor((stageH * 0.44) / activeBottomCount));
    botPane.style.height = `${Math.min(cfg.bottomHeightPx, maxEachH)}px`;
    botPane.innerHTML = renderSidebarHeaderBarHtml(spec.id, `${cfg.title} (Bottom Dock)`);
    const bodyHost = document.createElement('div');
    bodyHost.className = 'q-bottom-sidebar-body';
    botPane.appendChild(bodyHost);

    hSplitter.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      hSplitter.setPointerCapture(ev.pointerId);
      const startY = ev.clientY;
      const startH = botPane.getBoundingClientRect().height || cfg.bottomHeightPx;
      const onMove = (me: PointerEvent) => {
        const dy = startY - me.clientY;
        const curStageH = stageRoot.getBoundingClientRect().height || window.innerHeight;
        const capH = Math.max(130, Math.floor((curStageH * 0.48) / activeBottomCount));
        const nextH = Math.round(Math.max(120, Math.min(capH, startH + dy)));
        cfg.bottomHeightPx = nextH;
        botPane.style.height = `${nextH}px`;
      };
      const onDone = () => {
        hSplitter.removeEventListener('pointermove', onMove);
        hSplitter.removeEventListener('pointerup', onDone);
        hSplitter.removeEventListener('pointercancel', onDone);
        hSplitter.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      hSplitter.addEventListener('pointermove', onMove);
      hSplitter.addEventListener('pointerup', onDone);
      hSplitter.addEventListener('pointercancel', onDone);
      hSplitter.addEventListener('lostpointercapture', onDone);
    });
    hSplitter.addEventListener('dblclick', () => {
      cfg.bottomHeightPx = 215;
      botPane.style.height = '215px';
      saveSidebarLayouts();
    });

    stageRoot.appendChild(hSplitter);
    stageRoot.appendChild(botPane);
    spec.mountContent(bodyHost, cfg);
    wireHeaderButtons(botPane, spec);
  }

  // 5. Floating Overlay Sidebars (clamped to stageRoot bounds & kept visible on window resize!)
  const floatingEls: { el: HTMLElement; cfg: SidebarPanelConfig }[] = [];
  const clampFloatToStage = (el: HTMLElement, cfg: SidebarPanelConfig) => {
    const sr = stageRoot.getBoundingClientRect();
    const sW = sr.width > 120 ? sr.width : window.innerWidth;
    const sH = sr.height > 120 ? sr.height : window.innerHeight - 60;
    const w = Math.max(210, Math.min(cfg.floatRect.w, sW - 20));
    const h = Math.max(180, Math.min(cfg.floatRect.h, sH - 20));
    const x = Math.max(8, Math.min(cfg.floatRect.x, Math.max(8, sW - w - 8)));
    const y = Math.max(8, Math.min(cfg.floatRect.y, Math.max(8, sH - Math.min(h, 96))));
    el.style.width = `${Math.round(w)}px`;
    el.style.height = `${Math.round(h)}px`;
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  };

  for (const spec of floatSpecs) {
    const cfg = layouts[spec.id];
    if (cfg.collapsed) {
      cfg.dock = spec.id.endsWith('_left') ? 'left' : 'right';
      saveSidebarLayouts();
      buildSidePanel(spec, cfg.dock);
      continue;
    }
    const fl = document.createElement('div');
    fl.className = 'q-floating-sidebar-win';
    fl.dataset.sidebarId = spec.id;
    fl.innerHTML = renderSidebarHeaderBarHtml(spec.id, `❐ ${cfg.title}`);
    const bodyHost = document.createElement('div');
    bodyHost.className = 'q-resizable-sidebar-body';
    fl.appendChild(bodyHost);

    const resizeGrip = document.createElement('div');
    resizeGrip.className = 'q-float-resize-grip';
    resizeGrip.title = 'Drag corner to resize floating sidebar';
    fl.appendChild(resizeGrip);

    stageRoot.appendChild(fl);
    clampFloatToStage(fl, cfg);
    floatingEls.push({ el: fl, cfg });

    const headerEl = fl.querySelector<HTMLElement>(`[data-sb-header="${spec.id}"]`);
    headerEl?.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      ev.preventDefault();
      headerEl.setPointerCapture(ev.pointerId);
      const sx = ev.clientX;
      const sy = ev.clientY;
      const origX = fl.offsetLeft;
      const origY = fl.offsetTop;
      const onMove = (me: PointerEvent) => {
        const sr = stageRoot.getBoundingClientRect();
        const sW = sr.width > 120 ? sr.width : window.innerWidth;
        const sH = sr.height > 120 ? sr.height : window.innerHeight - 60;
        const curW = fl.offsetWidth || cfg.floatRect.w;
        cfg.floatRect.x = Math.round(Math.max(6, Math.min(Math.max(6, sW - curW - 6), origX + (me.clientX - sx))));
        cfg.floatRect.y = Math.round(Math.max(6, Math.min(Math.max(6, sH - 56), origY + (me.clientY - sy))));
        fl.style.left = `${cfg.floatRect.x}px`;
        fl.style.top = `${cfg.floatRect.y}px`;
      };
      const onDone = () => {
        headerEl.removeEventListener('pointermove', onMove);
        headerEl.removeEventListener('pointerup', onDone);
        headerEl.removeEventListener('pointercancel', onDone);
        headerEl.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      headerEl.addEventListener('pointermove', onMove);
      headerEl.addEventListener('pointerup', onDone);
      headerEl.addEventListener('pointercancel', onDone);
      headerEl.addEventListener('lostpointercapture', onDone);
    });

    resizeGrip.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      resizeGrip.setPointerCapture(ev.pointerId);
      const sx = ev.clientX;
      const sy = ev.clientY;
      const origW = fl.offsetWidth || cfg.floatRect.w;
      const origH = fl.offsetHeight || cfg.floatRect.h;
      const onMove = (me: PointerEvent) => {
        const sr = stageRoot.getBoundingClientRect();
        const maxW = Math.max(220, (sr.width || window.innerWidth) - fl.offsetLeft - 8);
        const maxH = Math.max(200, (sr.height || window.innerHeight) - fl.offsetTop - 8);
        cfg.floatRect.w = Math.round(Math.max(210, Math.min(maxW, origW + (me.clientX - sx))));
        cfg.floatRect.h = Math.round(Math.max(180, Math.min(maxH, origH + (me.clientY - sy))));
        fl.style.width = `${cfg.floatRect.w}px`;
        fl.style.height = `${cfg.floatRect.h}px`;
      };
      const onDone = () => {
        resizeGrip.removeEventListener('pointermove', onMove);
        resizeGrip.removeEventListener('pointerup', onDone);
        resizeGrip.removeEventListener('pointercancel', onDone);
        resizeGrip.removeEventListener('lostpointercapture', onDone);
        saveSidebarLayouts();
      };
      resizeGrip.addEventListener('pointermove', onMove);
      resizeGrip.addEventListener('pointerup', onDone);
      resizeGrip.addEventListener('pointercancel', onDone);
      resizeGrip.addEventListener('lostpointercapture', onDone);
    });

    spec.mountContent(bodyHost, cfg);
    wireHeaderButtons(fl, spec);
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver((entries) => {
      if (!stageRoot.isConnected) {
        ro.disconnect();
        activeStageObservers.delete(stageRoot);
        return;
      }
      const w = entries[0]?.contentRect.width ?? stageRoot.clientWidth;
      stageRoot.classList.toggle('q-compact-pane', w > 0 && w < 880);
      for (const item of floatingEls) {
        clampFloatToStage(item.el, item.cfg);
      }
    });
    ro.observe(stageRoot);
    activeStageObservers.set(stageRoot, ro);
  }
}

// ============================================================================
// 3. Slide-Over Quick Appearance, Sidebar & Workspace Preset Drawer
// ============================================================================

export function openQuickAppearanceDrawer(opts: {
  appearance: AppearanceSettings;
  isNovice: boolean;
  touchMode: boolean;
  onApplyAppearance: (next: AppearanceSettings) => void;
  onApplyPreset: (preset: WorkspacePresetId) => void;
  onToggleNovice: () => void;
  onToggleTouch: () => void;
  onOpenFullConfig: () => void;
  onRerender: () => void;
}) {
  const existing = document.getElementById('qiqqa-quick-appearance-drawer');
  if (existing) {
    existing.remove();
    return;
  }

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-quick-appearance-drawer';
  backdrop.className = 'q-drawer-backdrop';

  const renderDrawer = () => {
    const a = opts.appearance;
    const activePal = resolveActivePalette(a);
    const categories: ThemeCategoryLabel[] = [
      'Looseleaf Daylight & Studio (16)',
      'Looseleaf Nocturnal Desk (8)',
      'Classic & Daylight',
      'Parchment & Botanical',
      'Dark & Low-Light',
      'High-Contrast',
    ];

    backdrop.innerHTML = `
      <div class="q-appearance-drawer" role="dialog" aria-label="Themes, Sidebars &amp; Workspace Customization">
        <div class="q-drawer-header">
          <div style="display:flex;align-items:center;gap:7px;font-weight:700;font-size:13.5px;">
            ${icon('palette', 16)} Themes (24 Looseleaf + 16 Classic), Layout &amp; Preferences
          </div>
          <div style="display:flex;gap:5px;">
            <button class="aug-small-btn" id="qad-full-cfg" title="Open Full 10-Tab Qiqqa Configuration (Shift+F1)">All Settings</button>
            <button class="aug-small-btn" id="qad-close">✕</button>
          </div>
        </div>

        <div class="q-drawer-body">
          <!-- Workspace Presets -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">1-Click Workspace Presets (Alt+1..4)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              ${(
                [
                  ['balanced', '1. Balanced Qiqqa', 'Classic 3-column layout'],
                  ['zen_reading', '2. Deep Reading Zen', 'Full-bleed PDF + Focus Ruler'],
                  ['synthesis_matrix', '3. Synthesis Studio', 'Library + Matrix comparison'],
                  ['drafting_split', '4. Manuscript Split', 'PDF Reader + Word .docx'],
                ] as const
              )
                .map(
                  ([id, title, sub]) => `
                  <button class="q-preset-card ${a.activePreset === id ? 'active' : ''}" data-qad-preset="${id}">
                    <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${title}</div>
                    <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${sub}</div>
                  </button>`
                )
                .join('')}
            </div>
          </div>

          <!-- 24 Looseleaf Matching Color Combinations + 16 Classic/Studio + Custom -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Primary Theme Switcher (Looseleaf Default ↔ Classic Qiqqa)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
              <button
                class="q-preset-card ${a.themeId === 'looseleaf' ? 'active' : ''}"
                data-qad-theme="looseleaf"
                id="qad-featured-looseleaf"
                style="text-align:left;"
              >
                <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">✎ Looseleaf (Default)</div>
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Hand-drawn paper, ink &amp; highlighter</div>
              </button>
              <button
                class="q-preset-card ${a.themeId === 'qiqqa-blue' ? 'active' : ''}"
                data-qad-theme="qiqqa-blue"
                id="qad-featured-qiqqa"
                style="text-align:left;"
              >
                <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">🏛 Classic Qiqqa Blue</div>
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Original WPF Powder Blue chrome</div>
              </button>
            </div>

            <!-- Looseleaf Stationer Customizer (Paper Rule, Pen Weight, Hand Corners) -->
            <div style="margin-bottom:10px;padding:8px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                <strong style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">✎ Looseleaf Stationer Customizer ${activePal.looseleafStyle ? '(Active)' : '(Select a Looseleaf palette)'}</strong>
                <label style="display:inline-flex;align-items:center;gap:5px;font-size:max(11px, calc(11px * var(--q-fs, 1)));cursor:pointer;">
                  <input type="checkbox" id="qad-ll-corners" ${a.llHandCorners !== false ? 'checked' : ''} />
                  <span>Hand-Cut Corners</span>
                </label>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
                <div>
                  <div style="color:var(--q-muted);margin-bottom:3px;font-weight:600;">Sidebar Paper Rule</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${(
                      [
                        ['ruled', 'Ruled'],
                        ['dots', 'Dot Grid'],
                        ['graph', 'Graph'],
                        ['plain', 'Plain'],
                      ] as const
                    )
                      .map(
                        ([id, lbl]) =>
                          `<button class="aug-small-btn ${(a.llRuleStyle || 'ruled') === id ? 'primary' : ''}" data-qad-ll-rule="${id}" style="padding:2px 6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${lbl}</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div>
                  <div style="color:var(--q-muted);margin-bottom:3px;font-weight:600;">Fountain-Pen Outline</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${(
                      [
                        ['fine', '0.35 Fine'],
                        ['fountain', '0.7 Fountain'],
                        ['bold', '1.1 Bold'],
                      ] as const
                    )
                      .map(
                        ([id, lbl]) =>
                          `<button class="aug-small-btn ${(a.llPenWeight || 'fountain') === id ? 'primary' : ''}" data-qad-ll-pen="${id}" style="padding:2px 6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${lbl}</button>`
                      )
                      .join('')}
                  </div>
                </div>
              </div>
            </div>

            <div class="q-drawer-sec-title">24 Looseleaf Matching Color Combinations + 16 Classic/Studio</div>
            ${categories
              .map(
                (cat) => `
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);margin:7px 0 4px 0;text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(cat)}</div>
                <div class="q-theme-swatch-grid">
                  ${CURATED_THEMES.filter((t) => t.category === cat)
                    .map(
                      (t) => `
                      <button
                        class="q-theme-card-btn ${a.themeId === t.id ? 'active' : ''}"
                        data-qad-theme="${t.id}"
                        title="${escapeHtml(t.name)}"
                      >
                        <span class="q-theme-mini-preview" style="background:${t.base};border-color:${t.veryverydark};">
                          <span style="background:${t.surface};color:${t.text};border-bottom:2px solid ${t.llMarker ?? t.link};">Aa</span>
                        </span>
                        <span class="q-theme-card-lbl">${escapeHtml(t.name)}</span>
                      </button>`
                    )
                    .join('')}
                </div>`
              )
              .join('')}

            <!-- Custom User Palette Builder -->
            <div style="margin-top:8px;padding:8px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;flex-wrap:wrap;">
                <strong style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Custom Theme Palette Builder</strong>
                <div style="display:inline-flex;align-items:center;gap:8px;">
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));cursor:pointer;">
                    <input type="checkbox" id="qad-c-llmode" ${a.customColors.looseleafMode !== false ? 'checked' : ''} />
                    <span>Looseleaf Skin</span>
                  </label>
                  <button class="aug-small-btn ${a.themeId === 'custom' ? 'primary' : ''}" id="qad-use-custom">Use Custom</button>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
                <label style="display:flex;flex-direction:column;gap:2px;">Desk/Chrome<input type="color" id="qad-c-base" value="${a.customColors.base}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
                <label style="display:flex;flex-direction:column;gap:2px;">Paper<input type="color" id="qad-c-surf" value="${a.customColors.surface}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
                <label style="display:flex;flex-direction:column;gap:2px;">Ink<input type="color" id="qad-c-text" value="${a.customColors.text}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
                <label style="display:flex;flex-direction:column;gap:2px;">Marker<input type="color" id="qad-c-acc" value="${a.customColors.accent}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
              </div>
            </div>
          </div>

          <!-- Typography, Scale & Density -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Typography, UI Density &amp; Scale</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
              <label style="font-size:max(11px, calc(11px * var(--q-fs, 1)));display:flex;flex-direction:column;gap:3px;min-width:0;">
                <span>Interface Font</span>
                <select id="qad-font" style="width:100%;min-width:0;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);">
                  <option value="system" ${a.uiFontFamily === 'system' ? 'selected' : ''}>Theme Default (Auto)</option>
                  <option value="looseleaf" ${a.uiFontFamily === 'looseleaf' ? 'selected' : ''}>Looseleaf Hand (Kevin Sans)</option>
                  <option value="humanist" ${a.uiFontFamily === 'humanist' ? 'selected' : ''}>Clean System / Humanist Sans</option>
                  <option value="serif" ${a.uiFontFamily === 'serif' ? 'selected' : ''}>Editorial Serif (Georgia/Charter)</option>
                  <option value="mono" ${a.uiFontFamily === 'mono' ? 'selected' : ''}>Technical Mono</option>
                  <option value="dyslexic" ${a.uiFontFamily === 'dyslexic' ? 'selected' : ''}>High-Legibility Wide</option>
                </select>
              </label>
              <label style="font-size:max(11px, calc(11px * var(--q-fs, 1)));display:flex;flex-direction:column;gap:3px;">
                <span>Text &amp; Control Scale (${a.uiScalePct}%)</span>
                <select id="qad-scale" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);">
                  ${[90, 100, 110, 125, 140, 150]
                    .map((p) => `<option value="${p}" ${a.uiScalePct === p ? 'selected' : ''}>${p}%</option>`)
                    .join('')}
                </select>
              </label>
            </div>
            <div style="display:flex;gap:5px;">
              ${(['compact', 'comfortable', 'spacious'] as UiDensityId[])
                .map(
                  (d) =>
                    `<button class="aug-small-btn ${a.uiDensity === d ? 'primary' : ''}" data-qad-density="${d}" style="flex:1;text-transform:capitalize;">${d}</button>`
                )
                .join('')}
            </div>
          </div>

          <!-- PDF Paper Tint & Reading Aids -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">PDF / EPUB Paper Comfort &amp; Reading Aids</div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
              ${(
                [
                  ['white', 'Crisp White', '#ffffff'],
                  ['cream', 'Warm Cream', '#fbf6e8'],
                  ['sepia', 'Archival Sepia', '#f1e4c8'],
                  ['sage', 'Eye-Care Sage', '#e5f1e7'],
                  ['mist', 'Nordic Mist', '#e8eef6'],
                  ['oled_dim', 'Night Amber', '#dfd0b4'],
                  ['dark_invert', 'Night Invert', '#18181b'],
                ] as const
              )
                .map(
                  ([id, lbl, hex]) => `
                  <button class="aug-small-btn ${a.pdfPaperTint === id ? 'primary' : ''}" data-qad-tint="${id}" style="display:inline-flex;align-items:center;gap:5px;">
                    <span style="width:11px;height:11px;border-radius:2px;background:${hex};border:1px solid #64748b;display:inline-block;"></span>${lbl}
                  </button>`
                )
                .join('')}
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
                <input type="checkbox" id="qad-ruler" ${a.readingRulerEnabled ? 'checked' : ''} />
                <span><strong>Sioyek Focus Reading Ruler</strong> (highlights active line on PDF pages)</span>
              </label>
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
                <input type="checkbox" id="qad-minimap" ${a.minimapEnabled ? 'checked' : ''} />
                <span><strong>Scrollbar Annotation Minimap</strong> (shows colour ticks along PDF edge)</span>
              </label>
            </div>
          </div>

          <!-- Sidebar Reshaping & Ergonomics -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Sidebars, Touch &amp; Toolbar Mode</div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
              <button class="aug-small-btn" id="qad-swap-lib">⇄ Swap Library Sidebars</button>
              <button class="aug-small-btn" id="qad-swap-rdr">⇄ Swap Reader Sidebars</button>
              <button class="aug-small-btn" id="qad-reset-sb">↺ Reset All Sidebar Widths &amp; Docks</button>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="qad-expert" ${!opts.isNovice ? 'checked' : ''} />
                <span>Expert Mode (Show all advanced Qiqqa tools)</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="qad-touch" ${opts.touchMode ? 'checked' : ''} />
                <span>Touch &amp; Stylus Wider Splitters</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    `;

    const commit = (patch: Partial<AppearanceSettings>) => {
      const next: AppearanceSettings = { ...opts.appearance, ...patch };
      opts.appearance = next;
      saveAppearanceSettings(next);
      applyAppearanceSettingsToDom(next);
      opts.onApplyAppearance(next);
      renderDrawer();
    };

    backdrop.querySelector('#qad-close')?.addEventListener('click', closeDrawer);
    backdrop.querySelector('#qad-full-cfg')?.addEventListener('click', () => {
      closeDrawer();
      opts.onOpenFullConfig();
    });
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = b.dataset.qadPreset as WorkspacePresetId;
        opts.onApplyPreset(p);
        renderDrawer();
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-theme]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ themeId: b.dataset.qadTheme as ThemeId });
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-ll-rule]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ llRuleStyle: b.dataset.qadLlRule as LooseleafRuleStyleId });
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-ll-pen]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ llPenWeight: b.dataset.qadLlPen as LooseleafPenWeightId });
      })
    );
    backdrop.querySelector<HTMLInputElement>('#qad-ll-corners')?.addEventListener('change', (e) => {
      commit({ llHandCorners: (e.target as HTMLInputElement).checked });
    });
    backdrop.querySelector('#qad-use-custom')?.addEventListener('click', () => {
      commit({ themeId: 'custom' });
    });
    backdrop.querySelector<HTMLInputElement>('#qad-c-llmode')?.addEventListener('change', (e) => {
      commit({
        themeId: 'custom',
        customColors: {
          ...opts.appearance.customColors,
          looseleafMode: (e.target as HTMLInputElement).checked,
        },
      });
    });
    const bindCustomColor = (sel: string, key: 'base' | 'surface' | 'text' | 'accent') => {
      backdrop.querySelector<HTMLInputElement>(sel)?.addEventListener('input', (e) => {
        const nextCustom: CustomThemeColors = {
          ...opts.appearance.customColors,
          [key]: (e.target as HTMLInputElement).value,
        };
        const next: AppearanceSettings = {
          ...opts.appearance,
          themeId: 'custom',
          customColors: nextCustom,
        };
        opts.appearance = next;
        saveAppearanceSettings(next);
        applyAppearanceSettingsToDom(next);
        opts.onApplyAppearance(next);
      });
    };
    bindCustomColor('#qad-c-base', 'base');
    bindCustomColor('#qad-c-surf', 'surface');
    bindCustomColor('#qad-c-text', 'text');
    bindCustomColor('#qad-c-acc', 'accent');

    backdrop.querySelector<HTMLSelectElement>('#qad-font')?.addEventListener('change', (e) => {
      commit({ uiFontFamily: (e.target as HTMLSelectElement).value as UiFontFamilyId });
    });
    backdrop.querySelector<HTMLSelectElement>('#qad-scale')?.addEventListener('change', (e) => {
      commit({ uiScalePct: Number((e.target as HTMLSelectElement).value) || 100 });
    });
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-density]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ uiDensity: b.dataset.qadDensity as UiDensityId });
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-tint]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ pdfPaperTint: b.dataset.qadTint as PdfPaperTintId });
      })
    );
    backdrop.querySelector<HTMLInputElement>('#qad-ruler')?.addEventListener('change', (e) => {
      commit({ readingRulerEnabled: (e.target as HTMLInputElement).checked });
    });
    backdrop.querySelector<HTMLInputElement>('#qad-minimap')?.addEventListener('change', (e) => {
      commit({ minimapEnabled: (e.target as HTMLInputElement).checked });
    });
    backdrop.querySelector('#qad-swap-lib')?.addEventListener('click', () => {
      swapViewSidebars('library');
      opts.onRerender();
    });
    backdrop.querySelector('#qad-swap-rdr')?.addEventListener('click', () => {
      swapViewSidebars('reader');
      opts.onRerender();
    });
    backdrop.querySelector('#qad-reset-sb')?.addEventListener('click', () => {
      resetAllSidebarLayouts();
      opts.onRerender();
    });
    backdrop.querySelector('#qad-expert')?.addEventListener('change', () => {
      opts.onToggleNovice();
      renderDrawer();
    });
    backdrop.querySelector('#qad-touch')?.addEventListener('change', () => {
      opts.onToggleTouch();
      renderDrawer();
    });
  };

  const closeDrawer = () => {
    window.removeEventListener('keydown', onEscDrawer, true);
    backdrop.remove();
  };
  const onEscDrawer = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeDrawer();
    }
  };
  window.addEventListener('keydown', onEscDrawer, true);

  renderDrawer();
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeDrawer();
  });
  document.body.appendChild(backdrop);
}

// Crisp 16px/20px/28px inline SVG desktop icon set for the 1-for-1 Classic Qiqqa UI.
// Zero external dependencies, crisp at all DPIs, inherits `currentColor`.

import { html, rawHtml, type SafeHtml } from './html_util';

export type IconName =
  | 'home'
  | 'library'
  | 'pdf'
  | 'epub'
  | 'vanilla'
  | 'plus'
  | 'folder'
  | 'import'
  | 'export'
  | 'search'
  | 'sparkles'
  | 'split'
  | 'word'
  | 'sheet'
  | 'ink'
  | 'notes'
  | 'brainstorm'
  | 'cards'
  | 'expedition'
  | 'citations'
  | 'review'
  | 'report'
  | 'pivot'
  | 'settings'
  | 'sync'
  | 'popout'
  | 'star'
  | 'tag'
  | 'filter'
  | 'duplicate'
  | 'quote'
  | 'book'
  | 'touch'
  | 'sun'
  | 'moon'
  | 'close'
  | 'chevron'
  | 'globe'
  | 'hand'
  | 'box_annot'
  | 'highlighter'
  | 'text_select'
  | 'camera'
  | 'zoom_in'
  | 'zoom_out'
  | 'rotate'
  | 'fullscreen'
  | 'bookmark'
  | 'sniffer'
  | 'wizard'
  | 'help'
  | 'print'
  | 'play'
  | 'pause'
  | 'speaker'
  | 'trash'
  | 'copy'
  | 'lock'
  | 'chart'
  | 'dock_left'
  | 'dock_right'
  | 'dock_bottom'
  | 'dock_float'
  | 'eraser'
  | 'arrow_left'
  | 'arrow_right'
  | 'palette'
  | 'command'
  | 'swap_h'
  | 'todo'
  | 'calendar'
  | 'timer'
  | 'journal'
  | 'matrix'
  | 'discourse'
  | 'lint'
  | 'ruler'
  | 'paperclip'
  | 'warning'
  | 'info'
  | 'related'
  | 'shuffle';

const PATHS: Record<IconName, string> = {
  home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/>',
  library:
    '<path d="M4 19.5V5a2 2 0 0 1 2-2h2.5v16.5H6a2 2 0 0 1-2-2Z"/><path d="M8.5 3H13v16.5H8.5"/><path d="M13 4.5l4.2-1 2.8 14.8-4.2 1Z"/>',
  pdf: '<path d="M6 2h9l5 5v15H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  epub: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  vanilla: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  folder:
    '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z"/>',
  import:
    '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  export:
    '<path d="M12 15V3m0 0l-4 4m4-4l4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>',
  sparkles:
    '<path d="M12 3l1.6 4.8L18.4 9.5l-4.8 1.7L12 16l-1.6-4.8L5.6 9.5l4.8-1.7L12 3Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M12 12h9"/>',
  word: '<path d="M5 3h10l4 4v14H5V3Z"/><path d="M15 3v4h4"/><path d="M8 12l1.5 5 1.5-3.5L12.5 17 14 12"/>',
  sheet:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/>',
  ink: '<path d="M17 3a2.8 2.8 0 1 1 4 4L8.5 19.5 3 21l1.5-5.5L17 3Z"/>',
  notes: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  brainstorm:
    '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M6.7 7.4l3.1 2.7M17.3 7.4l-3.1 2.7M6.7 16.6l3.1-2.7M17.3 16.6l-3.1-2.7"/>',
  cards:
    '<rect x="3" y="6" width="15" height="13" rx="2"/><path d="M7 6V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-2"/>',
  expedition:
    '<circle cx="12" cy="12" r="9"/><polygon points="16.2 7.8 14.1 14.1 7.8 16.2 9.9 9.9 16.2 7.8"/>',
  citations:
    '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.3 10.9l7.4-3.8M8.3 13.1l7.4 3.8"/>',
  review:
    '<path d="M9 11l3 3L21 5"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11"/>',
  report: '<path d="M6 3h12v18H6z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  pivot:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  popout:
    '<path d="M14 4h6v6"/><path d="M10 14L20 4"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
  star: '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
  tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V4a1 1 0 0 1 1-1h9l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  filter: '<polygon points="22 3 2 3 10 12.5 10 19 14 21 14 12.5 22 3"/>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  quote: '<path d="M6 17h3l2-4V7H5v6h3M15 17h3l2-4V7h-6v6h3"/>',
  book: '<path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2V4Z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8V4Z"/>',
  touch:
    '<path d="M12 11V4a1.5 1.5 0 0 1 3 0v5"/><path d="M15 9a1.5 1.5 0 0 1 3 0v2"/><path d="M18 11a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L5 14a1.5 1.5 0 0 1 2.2-2L10 14V6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/>',
  hand: '<path d="M18 11V6a1.5 1.5 0 0 0-3 0v4"/><path d="M15 10V4.5a1.5 1.5 0 0 0-3 0V10"/><path d="M12 10V6a1.5 1.5 0 0 0-3 0v7"/><path d="M9 12l-1.8-1.8a1.5 1.5 0 0 0-2.2 2l3.8 5.2A5 5 0 0 0 12.8 20H15a5 5 0 0 0 5-5v-4a1.5 1.5 0 0 0-3 0"/>',
  box_annot:
    '<rect x="3" y="4" width="18" height="14" rx="1.5" stroke-dasharray="3 2"/><path d="M7 9h10M7 13h6"/>',
  highlighter:
    '<path d="M9 11l-6 6v3h3l6-6"/><path d="M21 7l-4-4-8 8 4 4 8-8Z"/><path d="M3 21h18"/>',
  text_select:
    '<path d="M5 4h14M12 4v16M9 20h6"/><path d="M4 9h3M17 9h3M4 15h3M17 15h3"/>',
  camera:
    '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  zoom_in: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35M11 8v6M8 11h6"/>',
  zoom_out: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35M8 11h6"/>',
  rotate: '<path d="M21 4v6h-6"/><path d="M20.5 15a9 9 0 1 1-2.1-9.4L21 10"/>',
  fullscreen:
    '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  sniffer:
    '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21"/><path d="M8 10h4M10 8v4"/>',
  wizard:
    '<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><circle cx="12" cy="17.5" r="0.6"/>',
  print:
    '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  speaker:
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14"/>',
  trash:
    '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  chart: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
  dock_left:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="3" y="4" width="9" height="16" fill="currentColor" fill-opacity="0.28"/>',
  dock_right:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="4" width="9" height="16" fill="currentColor" fill-opacity="0.28"/>',
  dock_bottom:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="3" y="12" width="18" height="8" fill="currentColor" fill-opacity="0.28"/>',
  dock_float:
    '<rect x="3" y="7" width="13" height="13" rx="2"/><rect x="8" y="3" width="13" height="11" rx="2" fill="currentColor" fill-opacity="0.2"/>',
  eraser:
    '<path d="M20 20H7L3 16a2 2 0 0 1 0-2.8L13.6 2.6a2 2 0 0 1 2.8 0L21 7.2a2 2 0 0 1 0 2.8L11 20"/>',
  arrow_left: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  arrow_right: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H12a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5c0-2.8-4-5-9-5Z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/>',
  command:
    '<path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 0 0 0-6Z"/>',
  swap_h: '<path d="M7 16l-4-4 4-4M3 12h18M17 8l4 4-4 4"/>',
  todo: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l2 2 4-4M7 15h10"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18M7 15h2M12 15h5"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6M12 2v3"/>',
  journal:
    '<path d="M4 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4Z"/><path d="M8 4v17M11 8h6M11 12h6M11 16h4"/>',
  matrix:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  discourse:
    '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
  lint: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
  ruler: '<rect x="2" y="8" width="20" height="8" rx="1.5"/><path d="M6 8v3M10 8v5M14 8v3M18 8v5"/>',
  paperclip: '<path d="m20 11-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.8-8.8a3.8 3.8 0 0 1 5.4 5.4l-8.8 8.8a2 2 0 0 1-2.8-2.8L14 6.6"/>',
  warning: '<path d="M10.5 4a1.7 1.7 0 0 1 3 0l8.2 14.5a1.7 1.7 0 0 1-1.5 2.5H3.8a1.7 1.7 0 0 1-1.5-2.5Z"/><path d="M12 9v4m0 4h.01"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7h.01M10.5 11H12v6m-1.5 0h3"/>',
  related: '<path d="m8.5 10.5-4 4a3.6 3.6 0 0 0 5.1 5.1l4-4m-3.2-7.2 4-4a3.6 3.6 0 0 1 5.1 5.1l-4 4M9 15l6-6"/>',
  shuffle:
    '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
};

export function icon(name: IconName, size = 16, cls = ''): SafeHtml {
  // PATHS holds fixed SVG markup from this file; size and class are escaped by html``.
  return html`<svg class="qi-icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${rawHtml(PATHS[name])}</svg>`;
}

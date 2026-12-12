// Highlight palettes for the reader: Folio's 12 semantic colours, or Zotero's eight annotation
// colours (so highlights made here match the colours Zotero users know and exchange in PDFs).
// The choice is a synced reader preference.

import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import { QIQQA_HIGHLIGHT_COLOURS } from './qiqqa_widgets_core';

export type HighlightPaletteId = 'folio' | 'zotero';

/** Zotero's annotation colours, in Zotero's order. */
export const ZOTERO_ANNOTATION_COLOURS: { id: string; name: string; hex: string }[] = [
  { id: 'yellow', name: 'Yellow', hex: '#ffd400' },
  { id: 'red', name: 'Red', hex: '#ff6666' },
  { id: 'green', name: 'Green', hex: '#5fb236' },
  { id: 'blue', name: 'Blue', hex: '#2ea8e5' },
  { id: 'purple', name: 'Purple', hex: '#a28ae5' },
  { id: 'magenta', name: 'Magenta', hex: '#e56eee' },
  { id: 'orange', name: 'Orange', hex: '#f19837' },
  { id: 'gray', name: 'Gray', hex: '#aaaaaa' },
];

const KEY = 'folio_reader_palette_v1';

export function loadHighlightPalette(): HighlightPaletteId {
  return loadLocalJson(KEY, 'the highlight palette', (v) => {
    const p = asRecord(v)?.palette;
    return p === 'zotero' || p === 'folio' ? p : null;
  }, () => 'folio' as HighlightPaletteId);
}

export function saveHighlightPalette(p: HighlightPaletteId): boolean {
  return saveLocalJson(KEY, { palette: p }, 'the highlight palette');
}

/** The Zotero colour with this hex (any case), if it is one. */
export function zoteroColourOf(hex: string): { id: string; name: string; hex: string } | undefined {
  const h = hex.trim().toLowerCase();
  return ZOTERO_ANNOTATION_COLOURS.find((c) => c.hex === h);
}

const HUE_NAMES: [number, string][] = [
  [15, 'Red'],
  [45, 'Orange'],
  [70, 'Yellow'],
  [160, 'Green'],
  [200, 'Cyan'],
  [255, 'Blue'],
  [290, 'Purple'],
  [335, 'Pink'],
  [360, 'Red'],
];

/**
 * A readable name for a highlight colour: the Zotero name, else Folio's semantic colour name,
 * else a plain colour word from its hue ("Blue", "Gray"…), for labels and screen readers.
 */
export function colourNameOf(hex: string): string {
  const h = hex.trim().toLowerCase();
  const z = zoteroColourOf(h);
  if (z) return z.name;
  const folio = QIQQA_HIGHLIGHT_COLOURS.find((c) => c.hex.toLowerCase() === h);
  if (folio) return `${folio.name} (${folio.semanticLabel})`;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(h);
  if (!m) return 'Custom colour';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max - min < 0.08) return l > 0.85 ? 'White' : l < 0.15 ? 'Black' : 'Gray';
  const d = max - min;
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  const name = HUE_NAMES.find(([limit]) => hue < limit)?.[1] ?? 'Red';
  return l < 0.3 ? `Dark ${name.toLowerCase()}` : l > 0.8 ? `Light ${name.toLowerCase()}` : name;
}

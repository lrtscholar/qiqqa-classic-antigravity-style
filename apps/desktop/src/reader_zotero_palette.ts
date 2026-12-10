// Highlight palettes for the reader: Folio's 12 semantic colours, or Zotero's eight annotation
// colours (so highlights made here match the colours Zotero users know and exchange in PDFs).
// The choice is a synced reader preference.

import { asRecord, loadLocalJson, saveLocalJson } from './local_store';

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

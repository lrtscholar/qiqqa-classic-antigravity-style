// Dual-mode bridge: calls native Tauri v2 Rust commands when inside the desktop binary
// and degrades smoothly to local TypeScript mirrors when previewed in a plain browser.

export interface DocRecord {
  id: string;
  doc_kind: 'pdf' | 'epub_reflow' | 'epub_fixed' | 'vanilla';
  title: string;
  authors_display: string;
  year: number | null;
  venue: string;
  reading_stage: string;
  rating: number;
  is_favourite: boolean;
  page_or_spine_cnt: number;
  citekey: string;
  doi: string | null;
  tags: string[];
  auto_tags: string[];
  abstract_text: string;
  excerpt_html: string;
  portals: { id: string; label: string; target: string; caption: string; formula?: string }[];
}

export interface SrsCardItem {
  id: string;
  card_kind: 'basic' | 'cloze' | 'image_occlusion' | 'math_formula';
  source_label: string;
  front: string;
  back: string;
  stability: number;
  difficulty: number;
  reps: number;
  occlusion_labels?: string[];
}

export interface ScreeningDoc {
  id: string;
  title: string;
  authors: string;
  year: number;
  venue: string;
  abstract_text: string;
  score: number;
  decision: -1 | 0 | 1;
}

export interface InkSample {
  x: number;
  y: number;
  pressure: number;
  tilt_x: number;
  tilt_y: number;
  dt_ms: number;
}

export interface InkStrokeItem {
  id: string;
  layerId?: string;
  tool: 'pen' | 'fountain' | 'highlighter' | 'shape';
  color: string;
  width: number;
  points: InkSample[];
  audioOffsetMs: number;
  snappedLabel?: string;
}

export interface CanvasBoardNode {
  id: string;
  type: 'text' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  kindTag: string;
  color?: string;
}

export interface CanvasBoardEdge {
  id: string;
  fromNode: string;
  toNode: string;
  label?: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

export async function invokeDesktop<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  try {
    return await window.__TAURI_INTERNALS__!.invoke<T>(cmd, args);
  } catch {
    return null;
  }
}

/// Pure-TypeScript mirror of `folio-ink::smart_invert_argb_for_dark_mode` (Saber-inspired HSL).
export function smartInvertHexForDarkMode(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  // Invert luminance smoothly while preserving chroma & hue
  const invL = Math.min(0.93, Math.max(0.18, 1.0 - l));
  const q = invL < 0.5 ? invL * (1 + s) : invL + s - invL * s;
  const p = 2 * invL - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const nr = Math.round(hue2rgb(h + 1 / 3) * 255);
  const ng = Math.round(hue2rgb(h) * 255);
  const nb = Math.round(hue2rgb(h - 1 / 3) * 255);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

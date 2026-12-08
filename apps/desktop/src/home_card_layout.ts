// Home (F1) card layout math: column spans and drag-reorder (pure, unit-tested).

/** Widths a Home card can take on the 12-column grid: a third, a half, two thirds or full. */
export const HOME_CARD_SPANS = [4, 6, 8, 12] as const;
export type HomeCardSpan = (typeof HOME_CARD_SPANS)[number];

const SPAN_NAMES: Record<HomeCardSpan, string> = {
  4: 'One third',
  6: 'Half',
  8: 'Two thirds',
  12: 'Full width',
};

export function spanName(span: HomeCardSpan): string {
  return SPAN_NAMES[span];
}

/** Any saved value becomes the nearest allowed span (old builds saved only 6 or 12). */
export function normalizeSpan(v: unknown, fallback: HomeCardSpan = 12): HomeCardSpan {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  let best: HomeCardSpan = HOME_CARD_SPANS[0];
  for (const s of HOME_CARD_SPANS) if (Math.abs(s - n) < Math.abs(best - n)) best = s;
  return best;
}

/** The next span when the width button is pressed: 4 → 6 → 8 → 12 → 4. */
export function nextSpan(span: HomeCardSpan): HomeCardSpan {
  const i = HOME_CARD_SPANS.indexOf(span);
  return HOME_CARD_SPANS[(i + 1) % HOME_CARD_SPANS.length];
}

/**
 * Span for a card dragged by its resize grip to `widthPx`, on a grid `gridPx` wide with `gapPx`
 * between columns. Snaps to the nearest allowed span.
 */
export function snapSpanToWidth(widthPx: number, gridPx: number, gapPx: number): HomeCardSpan {
  if (!(gridPx > 0)) return 12;
  const col = (gridPx - gapPx * 11) / 12;
  if (!(col > 0)) return 12;
  const cols = (widthPx + gapPx) / (col + gapPx);
  return normalizeSpan(cols);
}

/**
 * Moves `dragId` to just before (or after) `targetId` in `order`. Hidden cards keep their slots
 * relative to each other; an unknown id or a drop on itself returns the order unchanged.
 */
export function moveCard<T extends string>(order: readonly T[], dragId: T, targetId: T, after: boolean): T[] {
  if (dragId === targetId || !order.includes(dragId) || !order.includes(targetId)) return [...order];
  const rest = order.filter((id) => id !== dragId);
  const at = rest.indexOf(targetId) + (after ? 1 : 0);
  rest.splice(at, 0, dragId);
  return rest;
}

/** Keeps known ids once each (in saved order) and adds new cards next to their default neighbour. */
export function migrateCardOrder<T extends string>(saved: unknown, defaults: readonly T[]): T[] {
  const known = new Set<string>(defaults);
  const out: T[] = [];
  if (Array.isArray(saved)) {
    for (const id of saved) if (typeof id === 'string' && known.has(id) && !out.includes(id as T)) out.push(id as T);
  }
  if (out.length === 0) return [...defaults];
  defaults.forEach((id, i) => {
    if (out.includes(id)) return;
    const prev = i > 0 ? out.indexOf(defaults[i - 1]) : -1;
    out.splice(prev + 1, 0, id);
  });
  return out;
}

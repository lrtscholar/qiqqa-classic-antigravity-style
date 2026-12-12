// Drag papers out of the library into another app: the shell registers a provider that formats
// the dragged papers with the Quick Copy setting. Rendering is asynchronous on desktop, so the
// library warms the cache on pointer-down and the drag uses it when it is ready.

export interface QuickCopyDragProvider {
  /** Starts formatting these papers (called on pointer-down, before a drag can begin). */
  warm(docIds: string[]): void;
  /** Formatted text for these papers if ready, else null. */
  get(docIds: string[]): { html: string; text: string } | null;
}

let provider: QuickCopyDragProvider | null = null;

export function setQuickCopyDragProvider(p: QuickCopyDragProvider | null): void {
  provider = p;
}

export function warmQuickCopyDrag(docIds: string[]): void {
  provider?.warm(docIds);
}

export function quickCopyDragData(docIds: string[]): { html: string; text: string } | null {
  return provider?.get(docIds) ?? null;
}

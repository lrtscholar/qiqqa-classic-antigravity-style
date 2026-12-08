// Pointer-driven drag-reorder and edge-resize for Home (F1) cards. Pointer events (not HTML5
// drag-and-drop) so it works the same in the desktop webview, where native drag-drop handling can
// swallow HTML5 drag events. The drag handle also moves its card with the arrow keys.

import { snapSpanToWidth, spanName, type HomeCardSpan } from './home_card_layout';

export interface CardDragHandlers {
  /** Drop `dragId` before (or after) `targetId`. */
  onMove: (dragId: string, targetId: string, after: boolean) => void;
  /** Keyboard move by one place (-1 earlier, +1 later). */
  onStep: (id: string, delta: -1 | 1) => void;
  onResize: (id: string, span: HomeCardSpan) => void;
}

const DRAG_THRESHOLD_PX = 4;

function cardOf(el: Element | null): HTMLElement | null {
  return (el?.closest('[data-hub-card]') as HTMLElement | null) ?? null;
}

function clearDropMarks(grid: Element) {
  grid.querySelectorAll('.q-hub-drop-before, .q-hub-drop-after').forEach((el) =>
    el.classList.remove('q-hub-drop-before', 'q-hub-drop-after')
  );
}

export function wireCardDragAndResize(host: HTMLElement, h: CardDragHandlers): void {
  const grid = host.querySelector<HTMLElement>('.q-home-hub-grid');
  if (!grid) return;

  // Reorder: drag the ⠿ handle onto another card.
  grid.querySelectorAll<HTMLButtonElement>('[data-hub-drag]').forEach((handle) => {
    const id = handle.dataset.hubDrag!;
    handle.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') h.onStep(id, -1);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') h.onStep(id, 1);
      else return;
      e.preventDefault();
    });
    handle.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      const card = cardOf(handle);
      if (!card) return;
      down.preventDefault();
      handle.setPointerCapture(down.pointerId);
      let dragging = false;
      let drop: { target: string; after: boolean } | null = null;
      const move = (e: PointerEvent) => {
        if (!dragging && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_THRESHOLD_PX) return;
        dragging = true;
        card.classList.add('q-hub-dragging');
        clearDropMarks(grid);
        drop = null;
        const over = cardOf(document.elementFromPoint(e.clientX, e.clientY));
        if (!over || over === card) return;
        const r = over.getBoundingClientRect();
        // Wide cards stack vertically, so the drop side follows the pointer's height; narrow ones sit side by side.
        const wide = r.width > grid.clientWidth * 0.7;
        const after = wide ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
        over.classList.add(after ? 'q-hub-drop-after' : 'q-hub-drop-before');
        drop = { target: over.dataset.hubCard!, after };
      };
      const end = (commit: boolean) => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', esc, true);
        card.classList.remove('q-hub-dragging');
        clearDropMarks(grid);
        if (commit && dragging && drop) h.onMove(id, drop.target, drop.after);
      };
      const up = () => end(true);
      const cancel = () => end(false);
      const esc = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        end(false);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', esc, true);
    });
  });

  // Resize: a grip on each card's right edge snaps the width to 4, 6, 8 or 12 columns.
  grid.querySelectorAll<HTMLElement>(':scope > [data-hub-card]').forEach((card) => {
    const id = card.dataset.hubCard!;
    const grip = document.createElement('span');
    grip.className = 'q-hub-resize';
    grip.setAttribute('aria-hidden', 'true');
    grip.title = 'Drag to resize (snaps to a third, half, two thirds or full width)';
    card.appendChild(grip);
    grip.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      down.preventDefault();
      grip.setPointerCapture(down.pointerId);
      const left = card.getBoundingClientRect().left;
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const before = card.style.gridColumn;
      let span: HomeCardSpan | null = null;
      card.classList.add('q-hub-resizing');
      const move = (e: PointerEvent) => {
        span = snapSpanToWidth(e.clientX - left, grid.clientWidth, gap);
        card.style.gridColumn = `span ${span}`;
        card.dataset.hubResizeLabel = `${spanName(span)} (${span}/12)`;
      };
      const end = (commit: boolean) => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', cancel);
        card.classList.remove('q-hub-resizing');
        delete card.dataset.hubResizeLabel;
        if (commit && span) h.onResize(id, span);
        else card.style.gridColumn = before;
      };
      const up = () => end(true);
      const cancel = () => end(false);
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', cancel);
    });
  });
}

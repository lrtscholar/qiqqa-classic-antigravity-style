// Callout annotations: a box note with a leader line to an anchor point on the page
// (Acrobat / PDF-XChange "Callout" tool). Drawn as SVG over the box layer; the anchor dot
// can be dragged in Box mode.
import type { PdfBoxAnnotationItem } from './qiqqa_widgets';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Point on the box edge closest to the anchor (all values are page fractions). */
export function nearestEdgePoint(
  box: Pick<PdfBoxAnnotationItem, 'left' | 'top' | 'width' | 'height'>,
  a: { x: number; y: number }
): { x: number; y: number } {
  const x = Math.max(box.left, Math.min(box.left + box.width, a.x));
  const y = Math.max(box.top, Math.min(box.top + box.height, a.y));
  const inside = x === a.x && y === a.y;
  if (!inside) return { x, y };
  // Anchor inside the box: leave from the nearest side.
  const d = [a.x - box.left, box.left + box.width - a.x, a.y - box.top, box.top + box.height - a.y];
  const m = d.indexOf(Math.min(...d));
  return m === 0 ? { x: box.left, y: a.y } : m === 1 ? { x: box.left + box.width, y: a.y } : m === 2 ? { x: a.x, y: box.top } : { x: a.x, y: box.top + box.height };
}

/** Where a callout box goes when the user only clicked: up and to the right of the anchor. */
export function placeCalloutBox(
  anchor: { x: number; y: number },
  drop: { x: number; y: number } | null,
  size = { w: 0.3, h: 0.1 }
): { left: number; top: number; width: number; height: number } {
  const target = drop ?? { x: anchor.x + 0.06, y: anchor.y - 0.14 };
  const left = Math.max(0, Math.min(1 - size.w, drop ? target.x : anchor.x > 0.6 ? anchor.x - size.w - 0.06 : target.x));
  const top = Math.max(0, Math.min(1 - size.h, target.y));
  return { left, top, width: size.w, height: size.h };
}

function pct(n: number): string {
  return (n * 100).toFixed(3);
}

/** Updates the leader line and dot of one callout to match the box's current geometry. */
export function syncCalloutLeader(layer: HTMLElement, box: PdfBoxAnnotationItem): void {
  if (!box.calloutAnchor) return;
  const line = layer.querySelector<SVGLineElement>(`line[data-callout-for="${CSS.escape(box.id)}"]`);
  const dot = layer.querySelector<HTMLElement>(`[data-callout-dot="${CSS.escape(box.id)}"]`);
  const e = nearestEdgePoint(box, box.calloutAnchor);
  if (line) {
    line.setAttribute('x1', pct(box.calloutAnchor.x));
    line.setAttribute('y1', pct(box.calloutAnchor.y));
    line.setAttribute('x2', pct(e.x));
    line.setAttribute('y2', pct(e.y));
  }
  if (dot) {
    dot.style.left = `${pct(box.calloutAnchor.x)}%`;
    dot.style.top = `${pct(box.calloutAnchor.y)}%`;
  }
}

/**
 * Draws leader lines for every callout box in `boxes` into the box layer. In Box mode the anchor
 * dots can be dragged; `onAnchorMoved` persists the change.
 */
export function renderCalloutLeaders(
  layer: HTMLElement,
  boxes: PdfBoxAnnotationItem[],
  interactive: boolean,
  onAnchorMoved: (box: PdfBoxAnnotationItem) => void
): void {
  layer.querySelector('.pdf-callout-svg')?.remove();
  layer.querySelectorAll('.pdf-callout-dot').forEach((d) => d.remove());
  const callouts = boxes.filter((b) => b.calloutAnchor);
  if (callouts.length === 0) return;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'pdf-callout-svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const b of callouts) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('data-callout-for', b.id);
    line.setAttribute('stroke', b.color || '#0284c7');
    line.setAttribute('stroke-width', '1.6');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);
  }
  layer.prepend(svg);
  for (const b of callouts) {
    const dot = document.createElement('span');
    dot.className = `pdf-callout-dot${interactive ? ' interactive' : ''}`;
    dot.dataset.calloutDot = b.id;
    dot.style.background = b.color || '#0284c7';
    dot.title = interactive ? 'Drag, or focus and use arrow keys (Shift for bigger steps), to move what this callout points at' : 'Callout anchor';
    layer.appendChild(dot);
    syncCalloutLeader(layer, b);
    if (!interactive) continue;
    dot.tabIndex = 0;
    dot.setAttribute('role', 'slider');
    dot.setAttribute('aria-label', 'Callout pointer position. Arrow keys move it.');
    const describe = () => {
      const a = b.calloutAnchor ?? { x: 0, y: 0 };
      dot.setAttribute('aria-valuetext', `${Math.round(a.x * 100)}% across, ${Math.round(a.y * 100)}% down`);
    };
    describe();
    let keyMoved = false;
    dot.addEventListener('keydown', (ev) => {
      const step = ev.shiftKey ? 0.05 : 0.01;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      if (!d) return;
      ev.preventDefault();
      ev.stopPropagation();
      const a = b.calloutAnchor ?? { x: 0, y: 0 };
      b.calloutAnchor = { x: Math.max(0, Math.min(1, a.x + d[0])), y: Math.max(0, Math.min(1, a.y + d[1])) };
      syncCalloutLeader(layer, b);
      describe();
      keyMoved = true;
    });
    dot.addEventListener('blur', () => {
      if (!keyMoved) return;
      keyMoved = false;
      onAnchorMoved(b);
    });
    dot.addEventListener('keyup', (ev) => {
      if (keyMoved && ev.key.startsWith('Arrow') && !ev.repeat) {
        keyMoved = false;
        onAnchorMoved(b);
      }
    });
    dot.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dot.setPointerCapture(ev.pointerId);
      const sr = layer.getBoundingClientRect();
      const move = (me: PointerEvent) => {
        b.calloutAnchor = {
          x: Math.max(0, Math.min(1, (me.clientX - sr.left) / Math.max(1, sr.width))),
          y: Math.max(0, Math.min(1, (me.clientY - sr.top) / Math.max(1, sr.height))),
        };
        syncCalloutLeader(layer, b);
      };
      const done = () => {
        dot.removeEventListener('pointermove', move);
        dot.removeEventListener('pointerup', done);
        dot.removeEventListener('pointercancel', done);
        onAnchorMoved(b);
      };
      dot.addEventListener('pointermove', move);
      dot.addEventListener('pointerup', done);
      dot.addEventListener('pointercancel', done);
    });
  }
}

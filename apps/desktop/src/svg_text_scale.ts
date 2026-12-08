/**
 * Keeps chart and diagram labels readable at every window size.
 *
 * Charts are drawn in a fixed viewBox and scaled to their container, so the same 12-unit label renders at
 * about 8 px in a narrow pane and 26 px on a 2560 px screen. This pass sets each label's font size so that
 * it renders between `minPx` (scaled by the user's Text Scale) and a modest ceiling above its design size.
 */
const BASE_ATTR = 'data-base-font';

function textFactor(): number {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--q-fs'));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/** Re-runs the pass when a chart changes size without a window resize (for example when a split opens beside it). */
let resizeObserver: ResizeObserver | null = null;
const observed = new WeakSet<SVGSVGElement>();

export function normalizeSvgText(root: ParentNode = document, minPx = 12) {
  const fs = textFactor();
  const floor = Math.max(11, minPx * Math.min(fs, 1.25));
  root.querySelectorAll<SVGSVGElement>('svg[viewBox]').forEach((svg) => {
    if (svg.closest('[data-svg-fixed-text]')) return;
    if (resizeObserver && !observed.has(svg)) {
      observed.add(svg);
      resizeObserver.observe(svg);
    }
    const vb = svg.viewBox.baseVal;
    const r = svg.getBoundingClientRect();
    if (!vb || vb.width <= 0 || vb.height <= 0 || r.width < 40 || r.height < 30) return;
    const k = Math.min(r.width / vb.width, r.height / vb.height);
    if (!Number.isFinite(k) || k <= 0) return;
    svg.querySelectorAll<SVGTextElement>('text').forEach((t) => {
      let base = parseFloat(t.getAttribute(BASE_ATTR) || '');
      if (!Number.isFinite(base)) {
        t.style.fontSize = '';
        base = parseFloat(getComputedStyle(t).fontSize) || 12;
        t.setAttribute(BASE_ATTR, String(base));
      }
      const ceiling = Math.max(floor + 2, base * 1.2 * fs);
      const rendered = Math.min(ceiling, Math.max(floor, base * k));
      const units = rendered / k;
      if (Math.abs(units - base) < 0.05) t.style.fontSize = '';
      else t.style.fontSize = `${units.toFixed(2)}px`;
    });
    stackAndFitHeaderLines(svg);
    // Let charts that place labels by estimate re-check collisions at the final size.
    svg.dispatchEvent(new CustomEvent('svgtextscaled'));
  });
}

/**
 * Header lines marked `data-stack-below` move down when the marked line above them grew, and lines marked `data-fit-width`
 * are condensed to that many viewBox units when the enlarged text would run past the chart edges.
 */
function stackAndFitHeaderLines(svg: SVGSVGElement) {
  let prev: SVGTextElement | null = null;
  svg.querySelectorAll<SVGTextElement>('text[data-stack-below], text[data-fit-width]').forEach((t) => {
    const designY = parseFloat(t.getAttribute('data-design-y') || t.getAttribute('y') || '0');
    if (!t.hasAttribute('data-design-y')) t.setAttribute('data-design-y', String(designY));
    // data-stack-below sits under the previous marked line of the same chart.
    const above = t.hasAttribute('data-stack-below') ? prev : null;
    if (above) {
      const aboveY = parseFloat(above.getAttribute('y') || '0');
      const aboveSize = parseFloat(above.style.fontSize || above.getAttribute('font-size') || '12');
      const ownSize = parseFloat(t.style.fontSize || t.getAttribute('font-size') || '12');
      t.setAttribute('y', String(Math.max(designY, aboveY + aboveSize * 0.3 + ownSize * 0.95)));
    }
    const fit = parseFloat(t.getAttribute('data-fit-width') || '');
    if (Number.isFinite(fit) && fit > 0) {
      t.removeAttribute('textLength');
      t.removeAttribute('lengthAdjust');
      if (t.getComputedTextLength() > fit) {
        t.setAttribute('textLength', String(fit));
        t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
    }
    prev = t;
  });
}

let installed = false;
export function installSvgTextScaler() {
  if (installed || typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
  installed = true;
  let raf = 0;
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      normalizeSvgText();
    });
  };
  if (typeof ResizeObserver !== 'undefined') resizeObserver = new ResizeObserver(() => schedule());
  new MutationObserver((records) => {
    for (const rec of records) {
      for (const n of Array.from(rec.addedNodes)) {
        if (n instanceof Element && (n.tagName.toLowerCase() === 'svg' || n.querySelector?.('svg'))) {
          schedule();
          return;
        }
        if (n instanceof SVGElement) {
          schedule();
          return;
        }
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  schedule();
}

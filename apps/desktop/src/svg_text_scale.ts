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

export function normalizeSvgText(root: ParentNode = document, minPx = 12) {
  const fs = textFactor();
  const floor = Math.max(11, minPx * Math.min(fs, 1.25));
  root.querySelectorAll<SVGSVGElement>('svg[viewBox]').forEach((svg) => {
    if (svg.closest('[data-svg-fixed-text]')) return;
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
    // Let charts that place labels by estimate re-check collisions at the final size.
    svg.dispatchEvent(new CustomEvent('svgtextscaled'));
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

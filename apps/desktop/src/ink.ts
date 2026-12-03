import getStroke from 'perfect-freehand';
import { type InkSample, type InkStrokeItem, smartInvertHexForDarkMode } from './bridge';

export interface InkLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export type PaperModeType = 'fixed' | 'continuous' | 'infinite';

/// Converts a `perfect-freehand` outline polygon into a smooth closed SVG path string.
export function getSvgPathFromStroke(points: number[][]): string {
  if (!points.length) return '';
  const d = points.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ['M', ...points[0], 'Q'] as (string | number)[]
  );
  d.push('Z');
  return d.join(' ');
}

/// Computes calligraphic polygon points for a vector ink stroke using `perfect-freehand`.
export function computeCalligraphicPolygon(stroke: InkStrokeItem): number[][] {
  const input = stroke.points.map((p) => [p.x, p.y, p.pressure || 0.5]);
  const isFountain = stroke.tool === 'fountain';
  const isHighlighter = stroke.tool === 'highlighter';
  return getStroke(input, {
    size: isHighlighter ? stroke.width : Math.max(2, stroke.width * 1.4),
    thinning: isHighlighter ? 0.05 : isFountain ? 0.72 : 0.42,
    smoothing: 0.55,
    streamline: 0.5,
    simulatePressure: false,
    start: { taper: isFountain ? 14 : 0, cap: true },
    end: { taper: isFountain ? 18 : 0, cap: true },
  });
}

/// Renders an entire vector ink notebook page on HTML5 Canvas2D with paper templates,
/// Saber HSL dark-mode inversion, layer visibility, lasso selection highlight, and
/// `perfect-freehand` filled calligraphic outlines.
export function renderInkCanvasSurface(
  canvas: HTMLCanvasElement,
  opts: {
    strokes: InkStrokeItem[];
    layers: InkLayer[];
    selectedStrokeIds: Set<string>;
    lassoPolygon: { x: number; y: number }[];
    template: 'dot_grid' | 'ruled' | 'grid' | 'cornell' | 'blank';
    paperMode: PaperModeType;
    theme: 'light' | 'dark';
    smartDarkInvert: boolean;
    audioPlayheadMs: number;
  }
) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.max(1, Math.floor(r.width * dpr));
  const targetH = Math.max(1, Math.floor(r.height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  const style = getComputedStyle(document.documentElement);
  const paperBg = style.getPropertyValue('--paper-bg').trim() || '#fffdf8';
  const paperLine = style.getPropertyValue('--paper-line').trim() || '#e4ddd0';
  const accentPortal = style.getPropertyValue('--accent-portal').trim() || '#1d4ed8';

  // Background fill
  ctx.fillStyle = paperBg;
  ctx.fillRect(0, 0, r.width, r.height);

  // Subtle paper mode frame indicator for Fixed/Continuous sheets
  if (opts.paperMode === 'fixed') {
    ctx.strokeStyle = paperLine;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 12, Math.max(100, r.width - 36), Math.max(100, r.height - 24));
  } else if (opts.paperMode === 'continuous') {
    ctx.strokeStyle = paperLine;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(0, r.height * 0.5);
    ctx.lineTo(r.width, r.height * 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Paper template ruling
  ctx.strokeStyle = paperLine;
  ctx.fillStyle = paperLine;
  ctx.lineWidth = 1;
  if (opts.template === 'dot_grid') {
    for (let x = 24; x < r.width; x += 24) {
      for (let y = 24; y < r.height; y += 24) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  } else if (opts.template === 'ruled') {
    for (let y = 36; y < r.height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(r.width, y);
      ctx.stroke();
    }
  } else if (opts.template === 'grid') {
    for (let x = 24; x < r.width; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, r.height);
      ctx.stroke();
    }
    for (let y = 24; y < r.height; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(r.width, y);
      ctx.stroke();
    }
  } else if (opts.template === 'cornell') {
    ctx.strokeStyle = '#c88c7b';
    ctx.beginPath();
    ctx.moveTo(190, 0);
    ctx.lineTo(190, r.height - 96);
    ctx.moveTo(0, r.height - 96);
    ctx.lineTo(r.width, r.height - 96);
    ctx.stroke();
    ctx.strokeStyle = paperLine;
    for (let y = 36; y < r.height - 96; y += 28) {
      ctx.beginPath();
      ctx.moveTo(190, y);
      ctx.lineTo(r.width, y);
      ctx.stroke();
    }
  }

  const visibleLayerIds = new Set(opts.layers.filter((l) => l.visible).map((l) => l.id));

  for (const stroke of opts.strokes) {
    if (stroke.layerId && !visibleLayerIds.has(stroke.layerId)) continue;
    if (stroke.audioOffsetMs > opts.audioPlayheadMs) continue;
    if (stroke.points.length < 2) continue;

    const effectiveColor =
      opts.theme === 'dark' && opts.smartDarkInvert
        ? smartInvertHexForDarkMode(stroke.color)
        : stroke.color;

    const isSelected = opts.selectedStrokeIds.has(stroke.id);
    ctx.save();
    ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.34 : 1.0;

    if (stroke.tool === 'shape') {
      ctx.strokeStyle = effectiveColor;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    } else {
      const poly = computeCalligraphicPolygon(stroke);
      if (poly.length >= 3) {
        const path = new Path2D(getSvgPathFromStroke(poly));
        ctx.fillStyle = effectiveColor;
        ctx.fill(path);
      }
    }

    if (isSelected) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of stroke.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = accentPortal;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(minX - 6, minY - 6, maxX - minX + 12, maxY - minY + 12);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // Draw active lasso selection marquee
  if (opts.lassoPolygon.length > 1) {
    ctx.save();
    ctx.strokeStyle = accentPortal;
    ctx.fillStyle = 'rgba(29, 78, 216, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(opts.lassoPolygon[0].x, opts.lassoPolygon[0].y);
    for (let i = 1; i < opts.lassoPolygon.length; i++) {
      ctx.lineTo(opts.lassoPolygon[i].x, opts.lassoPolygon[i].y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/// Deterministic point-in-polygon hit-test for lasso stroke selection.
export function pointInPolygon(pt: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/// Deterministic geometric Snap-to-Shape detector (Line / Circle / Rectangle).
export function snapFreehandStroke(points: InkSample[]): { points: InkSample[]; label: string } | null {
  if (points.length < 6) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) {
      pathLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    }
  }
  const first = points[0];
  const last = points[points.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 20) return null;

  // Straight line
  if (chord > 0.88 * pathLen) {
    return {
      label: 'Line',
      points: [
        { ...first, pressure: 0.6 },
        { ...last, pressure: 0.6 },
      ],
    };
  }

  // Closed shape -> Circle vs Rectangle
  if (chord < 0.32 * diag) {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = Math.max(8, w / 2);
    const ry = Math.max(8, h / 2);
    let radialErr = 0;
    for (const p of points) {
      const nr = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
      radialErr += Math.abs(nr - 1.0);
    }
    radialErr /= points.length;
    if (radialErr < 0.22) {
      const snapped: InkSample[] = [];
      for (let i = 0; i <= 36; i++) {
        const ang = (i / 36) * Math.PI * 2;
        snapped.push({
          x: cx + Math.cos(ang) * rx,
          y: cy + Math.sin(ang) * ry,
          pressure: 0.6,
          tilt_x: 0,
          tilt_y: 0,
          dt_ms: i * 4,
        });
      }
      return { label: 'Circle / Ellipse', points: snapped };
    }
    return {
      label: 'Rectangle',
      points: [
        { x: minX, y: minY, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 0 },
        { x: maxX, y: minY, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 10 },
        { x: maxX, y: maxY, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 20 },
        { x: minX, y: maxY, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 30 },
        { x: minX, y: minY, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 40 },
      ],
    };
  }
  return null;
}

/// Exports vector ink strokes as clean calligraphic SVG (`<path>` polygons).
export function exportInkStrokesSvg(strokes: InkStrokeItem[]): string {
  const paths = strokes
    .filter((s) => s.points.length >= 2)
    .map((s) => {
      if (s.tool === 'shape') {
        const d = s.points
          .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
        return `  <path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" />`;
      }
      const poly = computeCalligraphicPolygon(s);
      const d = getSvgPathFromStroke(poly);
      const opacity = s.tool === 'highlighter' ? '0.35' : '1.0';
      return `  <path d="${d}" fill="${s.color}" fill-opacity="${opacity}" />`;
    })
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">\n${paths}\n</svg>`;
}

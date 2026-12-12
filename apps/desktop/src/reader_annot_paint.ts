// Draws Folio's annotations for one page onto a 2D canvas (print with annotations, thumbnails).
// Positions are page fractions, so the same call works at any size.
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

export function paintAnnotationsOnCanvas(g: CanvasRenderingContext2D, extra: DocExtraUserMeta, page: number, w: number, h: number): void {
  g.save();
  for (const hl of extra.highlights ?? []) {
    if (hl.page !== page || hl.cfi) continue;
    const style = hl.style ?? 'highlight';
    for (const r of hl.rects ?? []) {
      const x = r.left * w;
      const y = r.top * h;
      const rw = r.width * w;
      const rh = r.height * h;
      if (style === 'highlight') {
        g.globalCompositeOperation = 'multiply';
        g.globalAlpha = 0.4;
        g.fillStyle = hl.color;
        g.fillRect(x, y, rw, rh);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        continue;
      }
      g.strokeStyle = hl.color;
      g.lineWidth = Math.max(1, rh * 0.08);
      g.beginPath();
      if (style === 'strike') {
        g.moveTo(x, y + rh * 0.55);
        g.lineTo(x + rw, y + rh * 0.55);
      } else if (style === 'underline') {
        g.moveTo(x, y + rh * 0.94);
        g.lineTo(x + rw, y + rh * 0.94);
      } else {
        const step = Math.max(2, rh * 0.25);
        let up = false;
        g.moveTo(x, y + rh * 0.96);
        for (let cx = x + step; cx <= x + rw; cx += step) {
          up = !up;
          g.lineTo(cx, y + rh * (up ? 0.84 : 0.96));
        }
      }
      g.stroke();
    }
  }
  for (const b of extra.boxAnnotations ?? []) {
    if (b.page !== page) continue;
    const x = b.left * w;
    const y = b.top * h;
    const bw = b.width * w;
    const bh = b.height * h;
    g.globalAlpha = 0.15;
    g.fillStyle = b.color;
    g.fillRect(x, y, bw, bh);
    g.globalAlpha = 1;
    g.strokeStyle = b.color;
    g.lineWidth = Math.max(1, w / 400);
    g.strokeRect(x, y, bw, bh);
    if (b.calloutAnchor) {
      g.beginPath();
      g.moveTo(x, y + bh / 2);
      g.lineTo(b.calloutAnchor.x * w, b.calloutAnchor.y * h);
      g.stroke();
    }
    const text = (b.text || '').trim();
    if (text && !b.suppressText) {
      const size = Math.max(7, Math.min(14, w / 70));
      g.font = `${size}px sans-serif`;
      g.fillStyle = '#111';
      const words = text.split(/\s+/);
      let line = '';
      let ly = y + size + 2;
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (g.measureText(next).width > bw - 6 && line) {
          g.fillText(line, x + 3, ly);
          line = word;
          ly += size * 1.2;
          if (ly > y + bh - 2) break;
        } else line = next;
      }
      if (line && ly <= y + bh - 2) g.fillText(line, x + 3, ly);
    }
  }
  for (const s of extra.inkStrokes?.[page] ?? []) {
    if (!s.points || s.points.length < 2) continue;
    g.strokeStyle = s.color;
    g.lineWidth = Math.max(0.6, (s.width ?? 2.6) * (w / 900));
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(s.points[0].x * w, s.points[0].y * h);
    for (const p of s.points.slice(1)) g.lineTo(p.x * w, p.y * h);
    g.stroke();
  }
  g.restore();
}

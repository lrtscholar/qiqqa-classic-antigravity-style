// Pure size and 3D placement math for the paper shelf (no DOM, unit-tested).

/** Front-cover height / width. Between US Letter (1.29) and A4 (1.41). */
export const COVER_ASPECT = 1.35;

/** Width the 3D card styles were first drawn for; spacing scales from it. */
const DESIGN_COVER_W = 190;

/** Shelf, tabletop and Home strip covers at 100 %. Wide enough for a 13 px title on the cover. */
export const SHELF_COVER_BASE_W = 150;

export interface CoverDims {
  w: number;
  h: number;
}

/**
 * Cover size for the stage views (Cover-Flow, Carousel, Gallery Wall, Z-Tunnel): at 100 % the front cover
 * fills about 62 % of the stage height, so the title on it reads without zooming. `sizePct` scales that.
 */
export function stageCoverDims(viewportW: number, viewportH: number, sizePct: number): CoverDims {
  const fitH = Math.max(220, viewportH) * 0.62;
  const auto = Math.max(150, Math.min(fitH / COVER_ASPECT, Math.max(150, viewportW * 0.42)));
  const w = Math.round(Math.max(90, auto * (sizePct / 100)));
  return { w, h: Math.round(w * COVER_ASPECT) };
}

/** Cover size for the bookshelf, tabletop piles and the Home strip. */
export function shelfCoverDims(sizePct: number, base = SHELF_COVER_BASE_W): CoverDims {
  const w = Math.round(base * (sizePct / 100));
  return { w, h: Math.round(w * COVER_ASPECT) };
}

/** Title type on the cover label, in CSS px: grows with the cover, never below 12 px. */
export function coverTitlePx(coverW: number): number {
  return Math.round(Math.max(12, Math.min(30, coverW * 0.085)) * 10) / 10;
}

/**
 * Scale to render page 1 at so the cover stays sharp at its displayed size on this screen. Rounded up to
 * quarter steps so covers of similar size share one cached render.
 */
export function coverRenderScale(coverW: number, devicePixelRatio: number, pageWidthPt: number): number {
  const exact = (coverW * Math.max(1, devicePixelRatio || 1)) / Math.max(72, pageWidthPt);
  const stepped = Math.ceil(exact * 4) / 4;
  return Math.max(0.5, Math.min(2.5, stepped));
}

export interface SlotPlacement {
  transform: string;
  opacity: number;
  zIndex: number;
  hidden: boolean;
}

function fmt(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

/** Classic cover-flow: the active cover faces you, the others fold away to each side. */
export function coverflowPlacement(offset: number, spacingPx: number, coverW: number): SlotPlacement {
  const k = coverW / DESIGN_COVER_W;
  const absOff = Math.abs(offset);
  const tx = offset === 0 ? 0 : Math.sign(offset) * (spacingPx * 0.78 + (absOff - 1) * spacingPx * 0.56) * k;
  const tz = (offset === 0 ? 115 : -absOff * 68) * k;
  const ry = offset === 0 ? 0 : offset < 0 ? 54 : -54;
  return {
    transform: `translate3d(${fmt(tx)}px, 0px, ${fmt(tz)}px) rotateY(${ry}deg)`,
    opacity: absOff > 9 ? 0 : Math.round((1 - absOff * 0.065) * 100) / 100,
    zIndex: 1000 - absOff,
    hidden: absOff > 9,
  };
}

/** Carousel ring: papers stand on a turntable around you; the active one is at the front. */
export function carouselPlacement(offset: number, count: number, coverW: number, spacingPx: number): SlotPlacement {
  // Few papers sit on an arc in front of you; many fill the ring, 15° apart.
  const stepDeg = Math.max(15, Math.min(30, 360 / Math.max(1, count)));
  const gap = coverW * (0.06 + spacingPx / 1500);
  const radius = (coverW + gap) / (2 * Math.tan((stepDeg * Math.PI) / 360));
  const angle = offset * stepDeg;
  const absAngle = Math.abs(angle);
  const hidden = absAngle > 165;
  return {
    transform: `translateZ(${fmt(-radius)}px) rotateY(${fmt(angle)}deg) translateZ(${fmt(radius)}px)`,
    opacity: hidden ? 0 : Math.round(Math.max(0.25, 1 - absAngle / 200) * 100) / 100,
    zIndex: 1000 - Math.round(absAngle),
    hidden,
  };
}

/** Rows that fit a gallery wall of this height. */
export function wallRows(viewportH: number, coverH: number): number {
  return Math.max(1, Math.min(4, Math.floor((viewportH * 0.92) / (coverH * 1.08))));
}

/**
 * Gallery wall: papers hang in columns on a wall that curves toward you, like a reading-room wall.
 * Column `col` is relative to the active paper's column.
 */
export function wallPlacement(col: number, row: number, rows: number, coverW: number, coverH: number): SlotPlacement {
  const radius = coverW * 4.2;
  const stepDeg = (((coverW * 1.1) / radius) * 180) / Math.PI;
  const angle = -col * stepDeg;
  const ty = (row - (rows - 1) / 2) * coverH * 1.08;
  const hidden = Math.abs(angle) > 80;
  return {
    transform: `translateZ(${fmt(radius)}px) rotateY(${fmt(angle)}deg) translateZ(${fmt(-radius)}px) translateY(${fmt(ty)}px)`,
    opacity: hidden ? 0 : Math.round(Math.max(0.35, 1 - Math.abs(col) * 0.08) * 100) / 100,
    zIndex: 1000 - Math.round(Math.abs(col) * 10),
    hidden,
  };
}

/** Chronological depth tunnel: papers recede along a gentle spiral, newest first. */
export function tunnelPlacement(offset: number, spacingPx: number, coverW: number): SlotPlacement {
  const k = coverW / DESIGN_COVER_W;
  const absOff = Math.abs(offset);
  const spiralAngle = offset * 0.52;
  const radius = offset === 0 ? 0 : (120 + absOff * 22) * k;
  const tx = offset === 0 ? 0 : Math.sin(spiralAngle) * radius;
  const ty = offset === 0 ? 0 : Math.cos(spiralAngle) * 38 * k;
  const tz = (offset === 0 ? 130 : -offset * spacingPx * 1.18) * k;
  const ry = offset === 0 ? 0 : -Math.sin(spiralAngle) * 22;
  return {
    transform: `translate3d(${fmt(tx)}px, ${fmt(ty)}px, ${fmt(tz)}px) rotateY(${fmt(ry)}deg)`,
    opacity: offset < -2 ? 0.16 : Math.round(Math.max(0.18, Math.min(1, 1 - absOff * 0.08)) * 100) / 100,
    zIndex: 1000 - absOff,
    hidden: false,
  };
}

/** Pointer tilt for a hovered cover: x/y are 0..1 across the card. */
export function hoverTilt(x: number, y: number, maxDeg = 10): { rx: number; ry: number } {
  const cx = Math.max(0, Math.min(1, x)) - 0.5;
  const cy = Math.max(0, Math.min(1, y)) - 0.5;
  return { rx: Math.round(-cy * 2 * maxDeg * 10) / 10, ry: Math.round(cx * 2 * maxDeg * 10) / 10 };
}

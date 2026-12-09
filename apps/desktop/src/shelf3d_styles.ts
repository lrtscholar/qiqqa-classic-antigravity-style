// Theme-aware stylesheet for the 3D Shelf & Citation Galaxy suite, injected once.

// ============================================================================
// IDEMPOTENT THEME-ADAPTIVE CSS INJECTION (`#folio-shelf3d-galaxy-styles`)
// ============================================================================

import { ensureStyleSheet } from './style_sheets';

export function ensureShelf3dGalaxyStyles(): void {
  if (typeof document === 'undefined') return;
  ensureStyleSheet('folio-shelf3d-galaxy-styles', () => `
    .s3g-root {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 580px;
      background: var(--q-surface);
      color: var(--q-text);
      font-size: 12px;
      overflow: hidden;
      user-select: none;
    }
    .s3g-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 7px 12px;
      background: var(--q-light);
      border-bottom: 1px solid var(--q-veryverydark);
    }
    .s3g-subtab-group, .s3g-pill-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .s3g-btn {
      min-height: 24px;
      padding: 4px 9px;
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
      font-weight: 600;
      border: 1px solid var(--q-veryverydark);
      background: var(--q-surface);
      color: var(--q-text);
      border-radius: 4px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: background 0.12s ease, transform 0.08s ease;
    }
    .s3g-btn:hover {
      background: var(--q-base);
    }
    .s3g-btn.active {
      background: var(--q-link);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link);
    }
    .s3g-input, .s3g-select {
      min-height: 26px;
      padding: 3px 7px;
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid var(--q-veryverydark);
      border-radius: 4px;
    }
    .s3g-toolbar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding: 6px 12px;
      background: var(--q-surface);
      border-bottom: 1px solid var(--q-veryverydark);
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
    }
    .s3g-slider-lbl {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--q-muted);
      font-weight: 600;
    }
    .s3g-slider-lbl input[type="range"] {
      width: 78px;
      accent-color: var(--q-link);
    }
    /* 3D Cover-Flow Stage */
    .s3g-stage-wrap {
      position: relative;
      flex: 1;
      min-height: 360px;
      overflow: hidden;
      background: radial-gradient(circle at 50% 38%, var(--q-light) 0%, var(--q-surface) 62%, var(--q-base) 100%);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      outline: none;
    }
    .s3g-cf-viewport {
      position: relative;
      flex: 1;
      width: 100%;
      min-height: 295px;
      display: flex;
      align-items: center;
      justify-content: center;
      transform-style: preserve-3d;
      overflow: hidden;
    }
    .s3g-cf-world {
      position: relative;
      width: var(--s3g-cover-w, 190px);
      height: var(--s3g-cover-h, 256px);
      transform-style: preserve-3d;
      transition: transform 0.34s cubic-bezier(0.22, 0.78, 0.24, 1);
    }
    .s3g-book-slot {
      --s3g-card-w: var(--s3g-cover-w, 190px);
      position: absolute;
      left: 0;
      top: 0;
      width: var(--s3g-cover-w, 190px);
      height: var(--s3g-cover-h, 256px);
      transform-style: preserve-3d;
      transition: transform 0.38s cubic-bezier(0.2, 0.82, 0.25, 1), opacity 0.28s ease;
      cursor: pointer;
    }
    .s3g-book-flipper {
      position: relative;
      width: 100%;
      height: 100%;
      transform-style: preserve-3d;
      transition: transform 0.56s cubic-bezier(0.32, 0.72, 0.24, 1);
    }
    .s3g-book-slot.is-flipped .s3g-book-flipper {
      transform: rotateY(180deg);
    }
    .s3g-book-front, .s3g-book-back {
      position: absolute;
      inset: 0;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      border-radius: 3px 6px 6px 3px;
      border: 1px solid var(--q-veryverydark);
      box-shadow: 0 14px 28px rgba(0, 0, 0, 0.28);
      overflow: hidden;
      background: var(--q-surface);
    }
    .s3g-book-front canvas.s3g-cover-canvas {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: cover;
    }
    .s3g-book-back {
      transform: rotateY(180deg);
      padding: 9px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      background: var(--q-light);
      color: var(--q-text);
      font-size: max(11px, calc(10.5px * var(--q-fs, 1)));
      overflow-y: auto;
      user-select: text;
    }
    .s3g-book-spine {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      transform-origin: left center;
      transform: rotateY(-90deg);
      background: linear-gradient(90deg, var(--q-spine-start, #111827), var(--q-spine-end, #1e3a8a));
      color: #ffffff;
      border: 1px solid rgba(0,0,0,0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      writing-mode: vertical-rl;
      font-size: max(11px, calc(9px * var(--q-fs, 1)));
      font-weight: 700;
      letter-spacing: 0.3px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 4px 0;
    }
    .s3g-book-pages-edge {
      position: absolute;
      top: 3px;
      bottom: 3px;
      right: 0;
      transform-origin: right center;
      transform: rotateY(90deg);
      background: repeating-linear-gradient(
        90deg,
        #f8f5ec 0px,
        #f8f5ec 2px,
        #d8d2c5 2px,
        #d8d2c5 3px
      );
      border-top: 1px solid #cbc3b4;
      border-bottom: 1px solid #cbc3b4;
    }
    .s3g-ribbon {
      position: absolute;
      top: -1px;
      right: 12px;
      width: 14px;
      height: 32px;
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%);
      box-shadow: 0 2px 5px rgba(0,0,0,0.3);
      z-index: 3;
    }
    .s3g-foil-badges {
      position: absolute;
      left: 6px;
      bottom: 6px;
      right: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      pointer-events: none;
      z-index: 3;
    }
    .s3g-foil-pill {
      padding: 2px 5px;
      border-radius: 3px;
      font-size: max(11px, calc(9.5px * var(--q-fs, 1)));
      font-weight: 700;
      background: #111827;
      color: #fbbf24;
      border: 1px solid rgba(251, 191, 36, 0.55);
      box-shadow: 0 2px 6px rgba(0,0,0,0.35);
    }
    .s3g-hl-glow {
      color: #67e8f9;
      border-color: rgba(103, 232, 249, 0.65);
      box-shadow: 0 0 8px rgba(34, 211, 238, 0.45);
    }
    .s3g-fav-pin {
      position: absolute;
      top: 6px;
      left: 6px;
      background: rgba(190, 18, 60, 0.9);
      color: #fff;
      font-size: max(11px, calc(10px * var(--q-fs, 1)));
      padding: 1px 5px;
      border-radius: 999px;
      z-index: 3;
      box-shadow: 0 2px 5px rgba(0,0,0,0.3);
    }
    .s3g-reflection {
      position: absolute;
      left: 0;
      right: 0;
      top: calc(100% + 6px);
      height: 76px;
      transform: scaleY(-1);
      opacity: 0.24;
      pointer-events: none;
      filter: blur(1.2px);
      mask-image: linear-gradient(to bottom, rgba(0,0,0,0.8), transparent 88%);
      -webkit-mask-image: linear-gradient(to bottom, rgba(0,0,0,0.8), transparent 88%);
      border-radius: 4px;
      background: linear-gradient(135deg, var(--q-base), var(--q-veryverydark));
    }
    /* Bookshelf & Tabletop Views */
    .s3g-bookshelf-scroll, .s3g-tabletop-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .s3g-shelf-row {
      position: relative;
      padding: 12px 16px 20px 16px;
      background: linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.05) 86%, rgba(0,0,0,0.18) 100%);
      border-bottom: 12px solid var(--q-veryverydark);
      border-radius: 4px;
      box-shadow: 0 10px 18px rgba(0,0,0,0.14);
    }
    .s3g-shelf-title {
      font-weight: 700;
      font-size: 12.5px;
      margin-bottom: 10px;
      color: var(--q-link);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .s3g-shelf-books {
      display: flex;
      align-items: flex-end;
      gap: 14px;
      flex-wrap: wrap;
      perspective: 950px;
    }
    .s3g-mini-book {
      --s3g-card-w: var(--s3g-mini-w, 150px);
      width: var(--s3g-mini-w, 150px);
      height: calc(var(--s3g-mini-w, 150px) * 1.35);
      position: relative;
      transform-style: preserve-3d;
      transform: rotateY(-14deg) rotateX(4deg);
      transition: transform 0.22s ease;
      cursor: pointer;
    }
    .s3g-mini-book:hover {
      transform: rotateY(0deg) translateY(-8px) scale(1.06);
      z-index: 5;
    }
    .s3g-piles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(max(265px, calc(var(--s3g-mini-w, 150px) * 2.2)), 1fr));
      gap: 16px;
    }
    .s3g-pile-mat {
      background: var(--q-light);
      border: 1.5px dashed var(--q-veryverydark);
      border-radius: 8px;
      padding: 10px 12px;
      min-height: 235px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .s3g-pile-mat.drag-over {
      border-color: var(--q-link);
      background: var(--q-base);
    }
    .s3g-pile-stack-stage {
      position: relative;
      flex: 1;
      min-height: calc(var(--s3g-mini-w, 150px) * 1.35 + 40px);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    /* Split Workspace for Topo & Citation Galaxy */
    .s3g-split-pane {
      flex: 1;
      display: grid;
      grid-template-columns: 1fr 330px;
      /* The map and its legend fill the visible area; the analytics below scroll into view. */
      height: 100%;
      min-height: 430px;
      overflow: hidden;
    }
    @media (max-width: 960px) {
      .s3g-split-pane {
        grid-template-columns: 1fr;
      }
    }
    .s3g-canvas-host {
      position: relative;
      overflow: hidden;
      background: var(--q-surface);
      display: flex;
      flex-direction: column;
    }
    .s3g-side-inspector {
      border-left: 1px solid var(--q-veryverydark);
      background: var(--q-light);
      padding: 10px 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      user-select: text;
    }
    .s3g-card {
      background: var(--q-surface);
      border: 1px solid var(--q-veryverydark);
      border-radius: 5px;
      padding: 8px 10px;
    }
    .s3g-table {
      width: 100%;
      border-collapse: collapse;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
    }
    .s3g-table th, .s3g-table td {
      padding: 4px 6px;
      border-bottom: 1px solid var(--q-veryverydark);
      text-align: left;
    }
    .s3g-table th {
      background: var(--q-light);
      cursor: pointer;
      font-weight: 700;
    }
    .s3g-table tr:hover td {
      background: var(--q-base);
    }
    .s3g-badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: max(11px, calc(10px * var(--q-fs, 1)));
      font-weight: 700;
      border: 1px solid var(--q-veryverydark);
      background: var(--q-light);
      color: var(--q-text);
    }
    /* Home Hub F1 Strip */
    .s3g-home-card {
      background: var(--q-surface);
      border: 1px solid var(--q-veryverydark);
      border-radius: 6px;
      margin: 8px 0;
      overflow: hidden;
    }
    /* Readable cover labels: the title sits on the cover in real text, sized with the cover. */
    .s3g-book-front { transform: rotateX(var(--s3g-rx, 0deg)) rotateY(var(--s3g-ry, 0deg)); transition: transform 0.18s ease-out; }
    .s3g-book-front canvas.s3g-cover-canvas { width: 100% !important; height: 100% !important; }
    .s3g-title-band {
      position: absolute; left: 0; right: 0; bottom: 0; z-index: 2;
      padding: calc(var(--s3g-card-w) * 0.05) calc(var(--s3g-card-w) * 0.06);
      background: var(--q-surface); color: var(--q-text);
      border-top: 1px solid var(--q-veryverydark);
      box-shadow: 0 -6px 14px rgba(0, 0, 0, 0.12);
      display: flex; flex-direction: column; gap: 3px;
    }
    .s3g-cover-title {
      font-family: var(--q-serif, Georgia, 'Times New Roman', serif);
      font-weight: 700;
      font-size: clamp(12px, calc(var(--s3g-card-w) * 0.085), 30px);
      line-height: 1.2;
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
      overflow-wrap: anywhere;
    }
    .s3g-cover-byline {
      font-size: clamp(11px, calc(var(--s3g-card-w) * 0.055), 18px);
      line-height: 1.25;
      opacity: 0.9;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .s3g-jacket {
      position: absolute; inset: 0; z-index: 1;
      /* Room at the top for the rating badge and stage ribbon. */
      padding: calc(var(--s3g-card-w) * 0.08 + 26px) calc(var(--s3g-card-w) * 0.09) calc(var(--s3g-card-w) * 0.08);
      display: flex; flex-direction: column; gap: calc(var(--s3g-card-w) * 0.05);
      color: #fdfbf7;
      background:
        linear-gradient(90deg, rgba(0, 0, 0, 0.28), rgba(0, 0, 0, 0) 9%),
        linear-gradient(160deg, hsl(var(--s3g-jacket-hue, 210) 42% 22%), hsl(calc(var(--s3g-jacket-hue, 210) + 24) 46% 13%));
    }
    .s3g-jacket .s3g-cover-title { font-size: clamp(13px, calc(var(--s3g-card-w) * 0.1), 36px); -webkit-line-clamp: 6; }
    .s3g-jacket .s3g-cover-byline { margin-top: auto; }
    .s3g-jacket-venue {
      font-size: clamp(11px, calc(var(--s3g-card-w) * 0.05), 15px);
      letter-spacing: 0.08em; text-transform: uppercase;
      padding-bottom: calc(var(--s3g-card-w) * 0.04);
      border-bottom: 1px solid rgba(253, 251, 247, 0.45);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .s3g-label-band .s3g-foil-badges, .s3g-label-jacket .s3g-foil-badges {
      top: 6px; bottom: auto; left: auto; right: 32px; justify-content: flex-end; z-index: 3;
    }
    .s3g-fav-pin { z-index: 3; }
    /* Pointer tilt with a soft sheen. */
    .s3g-book-front::after {
      content: ''; position: absolute; inset: 0; z-index: 4; pointer-events: none; opacity: 0;
      background: radial-gradient(circle at var(--s3g-sx, 50%) var(--s3g-sy, 30%), rgba(255, 255, 255, 0.32), rgba(255, 255, 255, 0) 55%);
      transition: opacity 0.2s ease;
    }
    .s3g-book-front.s3g-tilting::after { opacity: 1; }
    .s3g-book-slot.s3g-active .s3g-book-front { box-shadow: 0 22px 44px rgba(0, 0, 0, 0.34); }
    .s3g-front-label-only .s3g-book-slot:not(.s3g-active) .s3g-title-band,
    .s3g-front-label-only .s3g-mini-book:not(.s3g-active) .s3g-title-band,
    .s3g-front-label-only .s3g-book-slot:not(.s3g-active) .s3g-jacket > :not(.s3g-jacket-venue),
    .s3g-front-label-only .s3g-mini-book:not(.s3g-active) .s3g-jacket > :not(.s3g-jacket-venue) { visibility: hidden; }
    .s3g-size-lbl span { min-width: 3.2em; font-variant-numeric: tabular-nums; }
    @media (prefers-reduced-motion: reduce) {
      .s3g-book-front { transform: none !important; }
      .s3g-book-front::after { display: none; }
    }
    .s3g-home-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 11px;
      background: var(--q-light);
      border-bottom: 1px solid var(--q-veryverydark);
      font-weight: 700;
      font-size: 12px;
    }
  `);
}

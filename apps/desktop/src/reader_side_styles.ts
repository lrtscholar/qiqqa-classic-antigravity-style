// Styles for the reader sidebar (Annotations · Pages · Outline · References), the translate
// dialog and the print-with-annotations sheet. Mounted once through style_sheets.ts.
import { setStyleSheet } from './style_sheets';

let mounted = false;

export function ensureReaderSideStyles(): void {
  if (mounted) return;
  mounted = true;
  setStyleSheet(
    'reader-side-panel',
    `
.rsp-host { border-bottom: 1px solid var(--q-verydark); margin-bottom: 6px; padding-bottom: 6px; }
.rsp-tabs { display: flex; flex-wrap: wrap; gap: 2px; margin-bottom: 6px; }
.rsp-tab { flex: 1 1 auto; min-height: 26px; min-width: 24px; padding: 2px 6px; border: 1px solid var(--q-verydark);
  background: var(--q-surface); color: var(--q-text); border-radius: 4px; cursor: pointer; font-size: max(11px, calc(11px * var(--q-fs, 1))); }
.rsp-tab[aria-selected="true"], .rsp-tab[aria-pressed="true"] { background: var(--q-link); color: var(--q-on-link, #fff); border-color: var(--q-link); font-weight: 700; }
.rsp-row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-bottom: 5px; }
.rsp-row > input[type="search"], .rsp-row > input[type="text"] { flex: 1 1 110px; min-width: 0; min-height: 26px; padding: 2px 6px; }
.rsp-row > input[type="number"] { width: 58px; min-height: 26px; }
.rsp-btn { min-height: 26px; min-width: 24px; }
.rsp-muted { color: var(--q-muted); font-size: max(11px, calc(10.5px * var(--q-fs, 1))); }
.rsp-note { color: var(--q-muted); font-size: max(11px, calc(10.5px * var(--q-fs, 1))); margin: 4px 0; line-height: 1.35; }
.rsp-facets { border: 1px solid var(--q-verydark); border-radius: 4px; padding: 5px; margin-bottom: 6px; }
.rsp-facets h4 { margin: 2px 0 3px; font-size: max(11px, calc(10.5px * var(--q-fs, 1))); color: var(--q-muted); font-weight: 700; }
.rsp-chip { min-height: 24px; min-width: 24px; padding: 1px 6px; border: 1px solid var(--q-verydark); border-radius: 12px;
  background: var(--q-surface); color: var(--q-text); cursor: pointer; font-size: max(11px, calc(10.5px * var(--q-fs, 1))); }
.rsp-chip[aria-pressed="true"] { outline: 2px solid var(--q-link); font-weight: 700; }
.rsp-swatch { width: 24px; height: 24px; padding: 0; border-radius: 50%; border: 2px solid var(--q-verydark); cursor: pointer; }
.rsp-swatch[aria-pressed="true"] { outline: 3px solid var(--q-link); outline-offset: 1px; }
.rsp-list { display: flex; flex-direction: column; gap: 4px; max-height: 52vh; overflow: auto; padding-right: 2px; }
.rsp-card { display: flex; gap: 4px; align-items: flex-start; border: 1px solid var(--q-verydark); border-left-width: 5px;
  border-radius: 4px; padding: 3px 4px; background: var(--q-surface); }
.rsp-card.is-selected { outline: 2px solid var(--q-link); }
.rsp-card input[type="checkbox"] { width: 18px; height: 18px; margin: 3px 2px 0 0; flex-shrink: 0; }
.rsp-card-main { flex: 1 1 auto; min-width: 0; text-align: left; background: none; border: 0; padding: 0; color: var(--q-text); cursor: pointer; font: inherit; }
.rsp-card-head { display: flex; gap: 6px; font-size: max(11px, calc(10.5px * var(--q-fs, 1))); color: var(--q-muted); }
.rsp-card-text { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: max(11px, calc(11px * var(--q-fs, 1))); }
.rsp-card-comment { font-style: italic; font-size: max(11px, calc(10.5px * var(--q-fs, 1))); margin-top: 2px; }
.rsp-card-tags { font-size: max(11px, calc(10px * var(--q-fs, 1))); color: var(--q-link); margin-top: 2px; }
.rsp-thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(86px, 1fr)); gap: 6px; max-height: 60vh; overflow: auto; }
.rsp-thumb { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--q-verydark);
  border-radius: 4px; background: var(--q-surface); color: var(--q-text); cursor: pointer; min-height: 60px; }
.rsp-thumb[aria-current="page"] { outline: 3px solid var(--q-link); }
.rsp-thumb canvas { max-width: 100%; height: auto; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,0.25); }
.rsp-thumb-ph { width: 72px; height: 94px; background: var(--q-light); }
.rsp-outline { max-height: 56vh; overflow: auto; }
.rsp-outline ul { list-style: none; margin: 0; padding-left: 12px; }
.rsp-outline > ul { padding-left: 0; }
.rsp-ol-item { display: flex; gap: 3px; align-items: center; }
.rsp-ol-go { flex: 1 1 auto; text-align: left; min-height: 24px; background: none; border: 0; color: var(--q-link); cursor: pointer; font: inherit; padding: 1px 2px; }
.rsp-ol-go:disabled { color: var(--q-muted); cursor: default; }
.rsp-ol-page { color: var(--q-muted); font-size: max(11px, calc(10px * var(--q-fs, 1))); font-variant-numeric: tabular-nums; }
.rsp-ref { border-bottom: 1px solid var(--q-verydark); padding: 4px 0; font-size: max(11px, calc(11px * var(--q-fs, 1))); }
.rsp-ref-meta { color: var(--q-muted); font-size: max(11px, calc(10.5px * var(--q-fs, 1))); }
.rsp-badge { display: inline-block; padding: 0 5px; border-radius: 8px; font-size: max(10px, calc(10px * var(--q-fs, 1))); font-weight: 700;
  background: var(--q-bibtex-ok, #dcfce7); color: var(--q-ok-text, #14532d); }
.rsp-flash { position: absolute; pointer-events: none; border: 3px solid var(--q-link); border-radius: 3px; z-index: 30;
  animation: rsp-flash 1.8s ease-out forwards; }
@keyframes rsp-flash { 0% { opacity: 1; } 100% { opacity: 0; } }
.rsp-translate-out { white-space: pre-wrap; border: 1px solid var(--q-verydark); border-radius: 4px; padding: 8px; min-height: 60px;
  background: var(--q-surface); margin: 8px 0; }
.rsp-setup { border: 1px solid var(--q-verydark); border-radius: 4px; padding: 6px 10px; margin: 8px 0; background: var(--q-surface); }
.rsp-setup p { margin: 4px 0; }
.rsp-translate-src { white-space: pre-wrap; color: var(--q-muted); max-height: 140px; overflow: auto; }
#rsp-print-root { display: none; }
@media print {
  body.rsp-printing > *:not(#rsp-print-root) { display: none !important; }
  body.rsp-printing #rsp-print-root { display: block !important; }
  .rsp-print-page { display: block; width: 100%; height: auto; page-break-after: always; break-after: page; }
  .rsp-print-page:last-child { page-break-after: auto; break-after: auto; }
}
`
  );
}

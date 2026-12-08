// Theme-aware stylesheet for the Academic Office & Stats Lab, injected once.

// ============================================================================
// Idempotent Theme-Adaptive CSS Injection
// ============================================================================

export function ensureOfficeStatsStyles(): void {
  if (document.getElementById('folio-academic-office-stats-styles')) return;
  const style = document.createElement('style');
  style.id = 'folio-academic-office-stats-styles';
  style.textContent = `
    .aos-root {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--q-surface);
      color: var(--q-text);
      font-family: inherit;
      font-size: 13px;
      line-height: 1.45;
      box-sizing: border-box;
    }
    .aos-root *, .aos-root *::before, .aos-root *::after {
      box-sizing: border-box;
    }
    .aos-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 14px;
      background: var(--q-light);
      border-bottom: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
    }
    .aos-suite-tabs {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .aos-suite-tab {
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--q-text) 20%, transparent);
      background: var(--q-surface);
      color: var(--q-text);
      padding: 6px 12px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 12.5px;
      cursor: pointer;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .aos-suite-tab:hover {
      background: color-mix(in srgb, var(--q-base) 32%, var(--q-surface));
    }
    .aos-suite-tab.active {
      background: var(--q-link);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link);
    }
    .aos-binder summary .aos-btn {
      flex-shrink: 0;
    }
    .aos-binder [data-binder-jump] {
      display: block;
    }
    .aos-btn {
      min-height: 24px;
      min-width: 24px;
      white-space: nowrap;
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      background: var(--q-surface);
      color: var(--q-text);
      padding: 5px 10px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .aos-btn:hover {
      background: color-mix(in srgb, var(--q-base) 35%, var(--q-surface));
    }
    .aos-btn-primary {
      background: var(--q-link);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link);
      font-weight: 600;
    }
    .aos-btn-primary:hover {
      filter: brightness(1.08);
      background: var(--q-link);
    }
    .aos-btn-sm {
      padding: 3px 7px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
    }
    .aos-input, .aos-select, .aos-textarea {
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 24%, transparent);
      border-radius: 5px;
      padding: 5px 8px;
      font-size: 12.5px;
      font-family: inherit;
    }
    .aos-input:focus, .aos-select:focus, .aos-textarea:focus {
      outline: 2px solid color-mix(in srgb, var(--q-link) 55%, transparent);
      border-color: var(--q-link);
    }
    .aos-body {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 12px 14px 24px;
    }
    .aos-figure-wrap { container-type: inline-size; }
    .aos-fig-scroll-hint { display: none; margin: 4px 0 0; }
    @container (max-width: 1010px) { .aos-fig-scroll-hint { display: block; } }
    /* Dark themes: show white publication figures with inverted colours on screen (downloads keep the original colours). */
    :root[data-color-scheme='dark'] .aos-svg-figure svg { filter: invert(0.9) hue-rotate(180deg); }
    .aos-grid-2 {
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) minmax(310px, 1fr);
      gap: 12px;
      align-items: start;
    }
    @media (max-width: 1080px) {
      .aos-grid-2 {
        grid-template-columns: 1fr;
      }
    }
    /* Placed after .aos-grid-2 so it wins: the PRISMA figure needs about 940px for 11px labels, so below a
       two-column fit the box counts move underneath it. */
    @container (max-width: 1900px) {
      .aos-grid-2.aos-grid-figure { grid-template-columns: 1fr; }
    }
    .aos-card {
      background: color-mix(in srgb, var(--q-light) 48%, var(--q-surface));
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
      border-radius: 8px;
      padding: 11px 13px;
      margin-bottom: 11px;
    }
    .aos-card-title {
      font-weight: 700;
      font-size: 13px;
      margin: 0 0 8px 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      color: var(--q-text);
    }
    .aos-muted {
      color: var(--q-muted);
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
    }
    .aos-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 600;
      background: color-mix(in srgb, var(--q-base) 45%, var(--q-surface));
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
    }
    .aos-badge-ok {
      background: rgba(22, 163, 74, 0.16);
      color: var(--q-text);
      border-color: rgba(22, 163, 74, 0.45);
    }
    .aos-badge-warn {
      background: rgba(217, 119, 6, 0.18);
      color: var(--q-text);
      border-color: rgba(217, 119, 6, 0.5);
    }
    .aos-badge-err {
      background: rgba(220, 38, 38, 0.18);
      color: var(--q-text);
      border-color: rgba(220, 38, 38, 0.52);
    }
    .aos-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 7px 9px;
      background: var(--q-light);
      border: 1px solid color-mix(in srgb, var(--q-text) 15%, transparent);
      border-radius: 7px;
      margin-bottom: 10px;
    }
    .aos-ms-editor {
      width: 100%;
      min-height: 410px;
      resize: vertical;
      line-height: 1.65;
      font-size: 13.5px;
      padding: 14px 16px;
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      border-radius: 7px;
    }
    .aos-paper-preview {
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      border-radius: 8px;
      padding: 28px 34px;
      max-width: 920px;
      margin: 0 auto;
      box-shadow: 0 4px 18px rgba(0,0,0,0.07);
    }
    .aos-paper-preview.tpl-ieee .aos-paper-columns {
      column-count: 2;
      column-gap: 26px;
      text-align: justify;
    }
    .aos-paper-preview.tpl-abdc_amj, .aos-paper-preview.tpl-apa7, .aos-paper-preview.tpl-phd_chapter {
      line-height: 1.85;
      font-family: Georgia, "Times New Roman", serif;
    }
    .aos-paper-preview.tpl-aer {
      font-family: "Palatino Linotype", Georgia, serif;
      line-height: 1.65;
    }
    .aos-ins {
      background: rgba(22, 163, 74, 0.2);
      text-decoration: underline;
      padding: 0 2px;
      border-radius: 2px;
    }
    .aos-del {
      background: rgba(220, 38, 38, 0.2);
      text-decoration: line-through;
      padding: 0 2px;
      border-radius: 2px;
    }
    .aos-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .aos-table th, .aos-table td {
      border: 1px solid color-mix(in srgb, var(--q-text) 18%, transparent);
      padding: 5px 7px;
      text-align: left;
      vertical-align: top;
    }
    .aos-table th {
      background: var(--q-light);
      font-weight: 700;
    }
    .aos-calc-wrap {
      overflow-x: auto;
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      border-radius: 6px;
      background: var(--q-surface);
    }
    .aos-calc-table {
      border-collapse: collapse;
      width: 100%;
      min-width: 720px;
      font-size: 12px;
    }
    .aos-calc-table th {
      background: var(--q-light);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 20%, transparent);
      padding: 4px 6px;
      text-align: center;
      font-weight: 700;
      user-select: none;
    }
    .aos-calc-table td {
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
      padding: 0;
      min-width: 92px;
      height: 26px;
    }
    .aos-calc-cell {
      width: 100%;
      height: 100%;
      padding: 4px 6px;
      cursor: cell;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .aos-calc-cell.selected {
      outline: 2px solid var(--q-link);
      outline-offset: -2px;
    }
    .aos-prisma-warn, .aos-prisma-ok {
      margin: 0 0 8px;
      padding: 6px 8px;
      border-radius: 6px;
      color: var(--q-text);
      font-size: max(12px, calc(12px * var(--q-fs, 1)));
    }
    .aos-prisma-warn { background: color-mix(in srgb, #dc2626 12%, var(--q-surface)); border: 1px solid #dc2626; }
    .aos-prisma-warn ul { margin: 4px 0 0 18px; padding: 0; }
    .aos-prisma-ok { background: color-mix(in srgb, #16a34a 10%, var(--q-surface)); border: 1px solid #16a34a; }
    .aos-nowrap { white-space: nowrap; flex-shrink: 0; }
    .aos-sample-notice {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 14px;
      background: color-mix(in srgb, var(--q-star, #b45309) 14%, var(--q-surface));
      color: var(--q-text);
      border-bottom: 1px solid color-mix(in srgb, var(--q-text) 20%, transparent);
      font-size: max(12px, calc(12.5px * var(--q-fs, 1)));
    }
    .aos-svg-frame {
      background: var(--q-surface);
      border: 1px solid color-mix(in srgb, var(--q-text) 18%, transparent);
      border-radius: 7px;
      padding: 8px;
      overflow-x: auto;
      text-align: center;
    }
    .aos-svg-frame svg {
      max-width: 100%;
      height: auto;
    }
    /* Publication figures shrink to fit down to 940px, where the 13px labels are still 11px; below that they scroll. */
    .aos-svg-figure svg {
      max-width: none;
      width: clamp(940px, 100%, 1300px);
    }
    @container (max-width: 1000px) {
      .aos-svg-figure { padding: 4px; }
    }
    .aos-slide-stage {
      border-radius: 10px;
      padding: 28px 34px;
      min-height: 390px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border: 2px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      box-shadow: 0 6px 22px rgba(0,0,0,0.09);
    }
    .aos-slide-theme-looseleaf_paper {
      background: var(--q-light);
      color: var(--q-text);
    }
    .aos-slide-theme-oxford_navy {
      background: #13294b;
      color: #f8fafc;
    }
    .aos-slide-theme-eth_minimal {
      background: #ffffff;
      color: #111827;
    }
    .aos-slide-theme-midnight_keynote {
      background: #0f172a;
      color: #e2e8f0;
    }
    .aos-poster-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-top: 12px;
    }
    @media (max-width: 980px) {
      .aos-poster-grid {
        grid-template-columns: 1fr;
      }
    }
    .aos-kpi-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    .aos-kpi {
      background: var(--q-surface);
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
      border-radius: 6px;
      padding: 7px 9px;
    }
    .aos-kpi-val {
      font-size: 16px;
      font-weight: 700;
      color: var(--q-link);
    }
    .aos-pill-list {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
  `;
  document.head.appendChild(style);
}

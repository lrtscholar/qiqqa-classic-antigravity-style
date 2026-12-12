// Theme-aware stylesheet for the knowledge suites, injected once.

// ============================================================================
// IDEMPOTENT THEME-NATIVE STYLESHEET (adopted sheet 'folio-knowledge-suites-styles', see style_sheets.ts)
// ============================================================================

import { ensureStyleSheet } from './style_sheets';

export function ensureKnowledgeSuiteStyles(): void {
  if (typeof document === 'undefined') return;
  ensureStyleSheet('folio-knowledge-suites-styles', () => `
    .fks-root {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 640px;
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      font-size: 13px;
      line-height: 1.48;
      overflow: hidden;
      border-radius: 6px;
    }
    .fks-root [data-db-agg] { min-height: 26px; }
    .fks-rating { display: inline-flex; min-width: 130px; padding: 3px; }
    .fks-rating input[type=radio] {
      appearance: none;
      display: grid;
      place-content: center;
      width: 26px;
      min-width: 26px;
      height: 28px;
      color: var(--q-text);
      background: transparent;
      border: 0;
      margin: 0;
      cursor: pointer;
      font-size: 19px;
    }
    .fks-rating input::before { content: '☆'; }
    .fks-rating input:checked::before, .fks-rating input:has(~ input:checked)::before { content: '★'; }
    .fks-rating input:focus-visible { outline: 2px solid currentColor; outline-offset: -1px; }
    .fks-root input[data-db-cell][type=checkbox], .fks-root [data-peek-chk] {
      min-width: 24px;
      min-height: 24px;
    }
    #fks-note-recovery, #fks-field-recovery, #fks-quick-recovery, #fks-addition-recovery {
      flex: none;
      max-height: 32%;
      overflow: auto;
      background: var(--q-light);
      color: var(--q-text);
    }
    #fks-note-recovery section, #fks-field-recovery section, #fks-quick-recovery section, #fks-addition-recovery section {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 12px;
      padding: 8px 12px;
      border-inline-start: 3px solid var(--q-link);
      overflow-wrap: anywhere;
    }
    #fks-note-recovery details[open] { flex-basis: 100%; }
    #fks-note-recovery summary { cursor: pointer; min-height: 28px; line-height: 28px; }
    #fks-field-recovery span { flex-basis: 100%; }
    #fks-field-recovery label, #fks-addition-recovery label { flex: 1 1 190px; min-width: 0; font-weight: 600; }
    #fks-addition-recovery textarea { display: block; width: 100%; color: var(--q-text); background: var(--q-surface); }
    #fks-addition-recovery button, #not-peek-discard-chk, #ank-discard-card { min-height: 28px; }
    #fks-field-recovery button, #fks-quick-recovery button, #fks-quick-recovery select { min-height: 28px; }
    #fks-quick-recovery label { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
    #fks-quick-recovery select { max-width: 100%; }
    #fks-note-recovery textarea, #fks-field-recovery textarea, #fks-quick-recovery textarea {
      display: block;
      box-sizing: border-box;
      width: 100%;
      min-height: 64px;
      font: 400 13px/1.45 system-ui, sans-serif;
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid var(--q-verydark);
    }
    .fks-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      background: var(--q-light, #f8f2de);
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
    }
    .fks-suite-tabs, .fks-view-options {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .fks-suite-tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 26%, transparent);
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      font-weight: 600;
      font-size: 12.5px;
      cursor: pointer;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .fks-suite-tab:hover {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 35%, var(--q-surface, #f8f5ee));
    }
    .fks-suite-tab.is-active {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 16%, var(--q-base, #a8c8bb));
      border-color: var(--q-link, #2c4f9e);
      color: var(--q-text, #2a2420);
      box-shadow: inset 0 -2px 0 var(--q-link, #2c4f9e);
    }
    .fks-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 600;
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 14%, var(--q-surface, #f8f5ee));
      color: var(--q-link, #2c4f9e);
      border: 1px solid color-mix(in srgb, var(--q-link, #2c4f9e) 28%, transparent);
    }
    .fks-badge-warn {
      background: color-mix(in srgb, #d97706 16%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #b45309 80%, var(--q-text, #2a2420));
      border-color: color-mix(in srgb, #d97706 38%, transparent);
    }
    .fks-badge-ok {
      background: color-mix(in srgb, #059669 16%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #047857 82%, var(--q-text, #2a2420));
      border-color: color-mix(in srgb, #059669 38%, transparent);
    }
    .fks-badge-danger {
      background: color-mix(in srgb, #dc2626 16%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #b91c1c 84%, var(--q-text, #2a2420));
      border-color: color-mix(in srgb, #dc2626 38%, transparent);
    }
    .fks-quickbar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .fks-input, .fks-select, .fks-textarea {
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 30%, transparent);
      border-radius: 5px;
      padding: 4px 8px;
      font-size: 12px;
      font-family: inherit;
    }
    .fks-input:focus, .fks-select:focus, .fks-textarea:focus {
      outline: 2px solid color-mix(in srgb, var(--q-link, #2c4f9e) 45%, transparent);
      border-color: var(--q-link, #2c4f9e);
    }
    #ank-empty-start-cram,
    #ank-empty-go-create {
      white-space: normal;
      max-width: 100%;
      text-align: center;
    }
    .fks-btn {
      min-height: 24px;
      min-width: 24px;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 9px;
      border-radius: 5px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
      background: var(--q-light, #f8f2de);
      color: var(--q-text, #2a2420);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .fks-btn:hover {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 42%, var(--q-light, #f8f2de));
    }
    .fks-btn[hidden] { display: none; }
    #fks-restore-review table { width: 100%; color: inherit; text-align: left; }
    #fks-restore-review th, #fks-restore-review td { padding: 4px 8px; }
    #fks-restore-review button { min-height: 28px; }
    #fks-restore-review .studio-modal-body { min-height: 0; overflow: auto; }
    .fks-btn-primary {
      background: var(--q-link, #2c4f9e);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link, #2c4f9e);
      font-weight: 600;
    }
    .fks-btn-primary:hover {
      filter: brightness(1.08);
      background: var(--q-link, #2c4f9e);
    }
    .fks-btn-xs {
      padding: 2px 6px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      border-radius: 4px;
    }
    .fks-body {
      flex: 1;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    /* --- Three-column & Split Panes --- */
    .fks-sidebar .fks-input,
    .fks-sidebar .fks-select {
      min-width: 0;
      max-width: 100%;
      text-overflow: ellipsis;
    }
    .fks-sidebar > * { min-width: 0; max-width: 100%; }
    .fks-sidebar {
      width: 256px;
      min-width: 215px;
      max-width: 310px;
      display: flex;
      flex-direction: column;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 55%, var(--q-surface, #f8f5ee));
      border-right: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      overflow-y: auto;
      padding: 8px;
      gap: 8px;
    }
    .fks-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      background: var(--q-surface, #f8f5ee);
    }
    .fks-inspector {
      overflow-wrap: anywhere;
      width: 286px;
      min-width: 240px;
      display: flex;
      flex-direction: column;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 42%, var(--q-surface, #f8f5ee));
      border-left: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      overflow-y: auto;
      padding: 10px;
      gap: 10px;
    }
    .fks-inspector > div { min-width: 0; flex-shrink: 0; }
    .fks-inspector .fks-btn { flex: none; }
    .fks-inspector code { white-space: normal; overflow-wrap: anywhere; }
    .fks-mention-heading {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .fks-mention-heading strong {
      min-width: 0;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      line-height: 1.5;
    }
    .fks-subbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
      padding: 6px 10px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 68%, var(--q-surface, #f8f5ee));
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
    }
    .fks-section-title {
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--q-muted, #4a433c);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 4px;
    }
    .fks-table-scroll.has-more-right {
      mask-image: linear-gradient(to right, #000 calc(100% - 48px), rgba(0, 0, 0, 0.25));
      -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 48px), rgba(0, 0, 0, 0.25));
    }
    .fks-tree-folder {
      margin-bottom: 4px;
    }
    .fks-tree-folder-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 6px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 12px;
      color: var(--q-muted, #4a433c);
      background: color-mix(in srgb, var(--q-veryverydark, #2a2420) 6%, transparent);
    }
    .fks-note-item {
      display: flex;
      width: 100%;
      min-height: 26px;
      background: transparent;
      text-align: start;
      font-family: inherit;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      padding: 5px 8px;
      margin-top: 2px;
      border-radius: 5px;
      cursor: pointer;
      font-size: 12px;
      color: var(--q-text, #2a2420);
      border: 1px solid transparent;
    }
    .fks-note-item:hover {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 28%, transparent);
    }
    .fks-note-item.is-active {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 15%, var(--q-surface, #f8f5ee));
      border-color: color-mix(in srgb, var(--q-link, #2c4f9e) 42%, transparent);
      font-weight: 600;
    }
    /* --- Mini Calendar --- */
    .fks-minical {
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      border-radius: 6px;
      padding: 6px;
      background: var(--q-surface, #f8f5ee);
    }
    .fks-minical-grid {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 2px;
      text-align: center;
      font-size: max(11px, calc(10.5px * var(--q-fs, 1)));
      margin-top: 4px;
    }
    .fks-minical-day {
      padding: 3px 0;
      min-height: 24px;
      border-radius: 4px;
      cursor: pointer;
      position: relative;
      border: none;
      background: transparent;
      color: var(--q-text, #2a2420);
      font-size: max(11px, calc(10.5px * var(--q-fs, 1)));
    }
    .fks-minical-day:hover {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 18%, transparent);
    }
    .fks-minical-day.is-today {
      font-weight: 700;
      outline: 1px solid var(--q-link, #2c4f9e);
    }
    .fks-minical-day.has-log::after {
      content: '';
      display: block;
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--q-link, #2c4f9e);
      margin: 1px auto 0;
    }
    /* --- Split Editor & Academic Preview --- */
    .fks-split-panes {
      flex: 1;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    .fks-editor-col {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border-right: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      position: relative;
    }
    .fks-editor-textarea {
      flex: 1;
      width: 100%;
      resize: none;
      border: none;
      padding: 14px 16px;
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.8px;
      line-height: 1.62;
      box-sizing: border-box;
    }
    .fks-editor-textarea:focus {
      outline: none;
    }
    .fks-preview-col {
      flex: 1;
      min-width: 0;
      overflow-y: auto;
      padding: 16px 20px;
      background: color-mix(in srgb, var(--q-verylight, #fbf8f1) 65%, var(--q-surface, #f8f5ee));
    }
    .fks-fm-box {
      padding: 8px 12px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 52%, var(--q-surface, #f8f5ee));
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 18%, transparent);
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .fks-popover {
      position: absolute;
      left: 16px;
      top: 44px;
      z-index: 35;
      width: min(380px, calc(100% - 32px));
      max-height: 250px;
      overflow-y: auto;
      background: var(--q-surface, #f8f5ee);
      border: 1px solid var(--q-link, #2c4f9e);
      border-radius: 7px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
      padding: 6px;
    }
    .fks-popover-item {
      display: flex;
      flex-direction: column;
      width: 100%;
      text-align: left;
      padding: 5px 8px;
      border: none;
      background: transparent;
      color: var(--q-text, #2a2420);
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
    }
    .fks-popover-item:hover {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 16%, transparent);
    }
    /* --- Rendered Callouts, WikiLinks, Transclusions & Dataview --- */
    .fks-md h1, .fks-md h2, .fks-md h3 {
      margin: 0.7em 0 0.35em;
      line-height: 1.28;
    }
    .fks-md h1 { font-size: 1.38em; border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 16%, transparent); padding-bottom: 4px; }
    .fks-md h2 { font-size: 1.16em; }
    .fks-md h3 { font-size: 1.04em; }
    .fks-md p { margin: 0.45em 0; }
    .fks-wikilink {
      color: var(--q-link, #2c4f9e);
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 11%, transparent);
      padding: 1px 5px;
      border-radius: 4px;
      text-decoration: none;
      font-weight: 600;
      cursor: pointer;
      border-bottom: 1px dashed color-mix(in srgb, var(--q-link, #2c4f9e) 55%, transparent);
    }
    .fks-citekey-missing {
      color: var(--q-text);
      font-weight: 600;
      margin-left: 6px;
    }
    .fks-wikilink.is-missing {
      opacity: 0.78;
      border-bottom-style: dotted;
    }
    .fks-citekey-link {
      color: color-mix(in srgb, #0d9488 80%, var(--q-link, #2c4f9e));
      background: color-mix(in srgb, #0d9488 14%, transparent);
      padding: 1px 6px;
      border-radius: 4px;
      font-weight: 600;
      cursor: pointer;
    }
    .fks-callout {
      margin: 10px 0;
      padding: 9px 12px;
      border-left: 4px solid var(--q-link, #2c4f9e);
      border-radius: 5px;
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 9%, var(--q-surface, #f8f5ee));
    }
    .fks-callout-claim { border-left-color: #2563eb; background: color-mix(in srgb, #2563eb 10%, var(--q-surface, #f8f5ee)); }
    .fks-callout-evidence { border-left-color: #059669; background: color-mix(in srgb, #059669 10%, var(--q-surface, #f8f5ee)); }
    .fks-callout-warning { border-left-color: #d97706; background: color-mix(in srgb, #d97706 11%, var(--q-surface, #f8f5ee)); }
    .fks-callout-question { border-left-color: #7c3aed; background: color-mix(in srgb, #7c3aed 10%, var(--q-surface, #f8f5ee)); }
    .fks-callout-title {
      font-weight: 700;
      font-size: 12px;
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .fks-transclude {
      margin: 10px 0;
      padding: 10px 12px;
      border: 1px solid color-mix(in srgb, var(--q-link, #2c4f9e) 35%, transparent);
      border-left: 3px solid var(--q-link, #2c4f9e);
      border-radius: 6px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 45%, var(--q-surface, #f8f5ee));
    }
    .fks-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin: 8px 0;
    }
    .fks-table th, .fks-table td {
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      padding: 5px 8px;
      text-align: left;
      vertical-align: middle;
    }
    .fks-table th {
      background: color-mix(in srgb, var(--q-light, #f8f2de) 75%, var(--q-surface, #f8f5ee));
      font-weight: 700;
      color: var(--q-text, #2a2420);
    }
    .fks-table tfoot td {
      background: color-mix(in srgb, var(--q-light, #f8f2de) 55%, var(--q-surface, #f8f5ee));
      font-weight: 600;
    }
    /* --- JSONCanvas 1.0 Infinite Board --- */
    .fks-canvas-viewport {
      flex: 1;
      position: relative;
      overflow: hidden;
      background-color: var(--q-surface, #f8f5ee);
      background-image: radial-gradient(color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent) 1px, transparent 1px);
      background-size: 20px 20px;
      user-select: none;
    }
    .fks-canvas-stage {
      position: absolute;
      left: 0;
      top: 0;
      width: 2600px;
      height: 1800px;
      transform-origin: 0 0;
    }
    .fks-cnode {
      position: absolute;
      border-radius: 8px;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 34%, transparent);
      background: var(--q-surface, #f8f5ee);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-sizing: border-box;
    }
    .fks-cnode.is-group {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 14%, transparent);
      border-style: dashed;
      box-shadow: none;
      z-index: 1;
    }
    .fks-cnode:not(.is-group) {
      z-index: 3;
    }
    .fks-cnode.is-selected {
      outline: 2px solid var(--q-link, #2c4f9e);
    }
    .fks-cnode-hdr {
      padding: 4px 8px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 700;
      cursor: grab;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 75%, var(--q-surface, #f8f5ee));
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 16%, transparent);
    }
    .fks-cnode-body {
      flex: 1;
      padding: 7px 9px;
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
      overflow: auto;
    }
    .fks-cnode-resize {
      position: absolute;
      right: 0;
      bottom: 0;
      width: 13px;
      height: 13px;
      cursor: nwse-resize;
      background: linear-gradient(135deg, transparent 50%, var(--q-muted, #4a433c) 50%);
      opacity: 0.55;
    }
    /* --- Notion Kanban, Calendar, Gantt, Gallery, Side-Peek --- */
    .fks-kanban-wrap {
      flex: 1;
      display: flex;
      gap: 10px;
      padding: 12px;
      overflow-x: auto;
      align-items: flex-start;
    }
    .fks-kanban-col {
      min-width: 248px;
      width: 260px;
      max-height: 100%;
      display: flex;
      flex-direction: column;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 58%, var(--q-surface, #f8f5ee));
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      border-radius: 7px;
      padding: 8px;
      gap: 7px;
      overflow-y: auto;
    }
    .fks-kanban-col.is-at-wip {
      border-color: color-mix(in srgb, #b45309 70%, transparent);
    }
    .fks-kanban-col.is-over-wip {
      border: 2px solid #b91c1c;
      background: color-mix(in srgb, #b91c1c 8%, var(--q-surface, #f8f5ee));
    }
    .fks-canvas-viewport.is-drop-target {
      outline: 3px dashed var(--q-link, #2c4f9e);
      outline-offset: -6px;
    }
    .fks-empty-vault {
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .fks-empty-card {
      max-width: 560px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 20px 22px;
      background: var(--q-surface, #fff);
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 18%, transparent);
      border-radius: 10px;
    }
    .fks-empty-card h2 {
      margin: 0;
      font-size: 18px;
    }
    .fks-empty-card p {
      margin: 0;
      color: var(--q-text);
      font-size: 13px;
      line-height: 1.5;
    }
    .fks-empty-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: flex-end;
    }
    .fks-empty-field {
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 12px;
    }
    .fks-template-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 8px;
    }
    .fks-template-card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      text-align: left;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      background: var(--q-surface, #fff);
      color: var(--q-text);
      cursor: pointer;
      font: inherit;
      font-size: 12px;
    }
    .fks-template-card:hover,
    .fks-template-card:focus-visible {
      border-color: var(--q-link, #2c4f9e);
    }
    .fks-rel-cell {
      display: flex;
      flex-wrap: wrap;
      gap: 3px;
      align-items: center;
      min-width: 150px;
    }
    .fks-rel-chip {
      cursor: pointer;
      border: none;
      font: inherit;
    }
    .fks-muted {
      color: var(--q-muted);
      font-size: 12px;
    }
    .fks-check-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      min-height: 24px;
    }
    .fks-blockref {
      border-bottom: 1px dashed var(--q-link, #2c4f9e);
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 7%, transparent);
      color: inherit;
      text-decoration: none;
      padding: 0 2px;
      border-radius: 3px;
    }
    .fks-blockref.is-missing {
      color: #b91c1c;
      border-bottom-color: #b91c1c;
    }
    .fks-block-flash {
      outline: 2px solid var(--q-link, #2c4f9e);
      outline-offset: 2px;
      border-radius: 3px;
    }
    .fks-transclude-src {
      font-size: 12px;
      margin-bottom: 4px;
    }
    .fks-props-grid {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
    }
    .fks-prop-row {
      display: grid;
      grid-template-columns: minmax(90px, 160px) 100px minmax(120px, 1fr) auto;
      gap: 6px;
      align-items: center;
    }
    .fks-prop-row.fks-prop-add {
      grid-template-columns: minmax(90px, 160px) 100px auto;
    }
    .fks-prop-key {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fks-prop-row .fks-input {
      width: 100%;
      box-sizing: border-box;
      padding: 2px 6px;
    }
    .fks-type-answer {
      width: min(460px, 100%);
      font-size: 15px;
      padding: 8px 10px;
      font-family: var(--font-mono, ui-monospace, monospace);
    }
    .fks-typed-compare {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-bottom: 10px;
      font-size: 13px;
    }
    .fks-typed-verdict.is-correct {
      color: var(--q-ok-text, #047857);
      font-weight: 700;
    }
    .fks-typed-verdict.is-wrong {
      color: var(--q-danger-text, #b91c1c);
      font-weight: 700;
    }
    .fks-typed-label {
      display: inline-block;
      min-width: 72px;
      color: var(--q-muted);
    }
    .fks-typed-ok {
      color: var(--q-ok-text, #047857);
    }
    .fks-typed-wrong {
      color: var(--q-danger-text, #b91c1c);
      text-decoration: line-through;
    }
    .fks-typed-missing {
      color: var(--q-text);
      background: color-mix(in srgb, var(--q-muted) 22%, transparent);
    }
    .fks-kanban-card {
      background: var(--q-surface, #f8f5ee);
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 24%, transparent);
      border-radius: 6px;
      padding: 8px 9px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: grab;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
    }
    .fks-kanban-card:hover {
      border-color: var(--q-link, #2c4f9e);
    }
    .fks-cal-grid {
      display: grid;
      grid-template-columns: repeat(7, minmax(110px, 1fr));
      gap: 6px;
      padding: 12px;
      overflow: auto;
    }
    .fks-chk-text { flex: 1; }
    .fks-chk-text.is-done { text-decoration: line-through; opacity: 0.7; }
    .fks-cal-cell {
      min-height: 98px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      border-radius: 6px;
      padding: 5px;
      background: var(--q-surface, #f8f5ee);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .fks-cal-cell.is-today {
      border-color: var(--q-link);
      box-shadow: inset 0 0 0 1px var(--q-link);
    }
    .fks-gallery-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
      gap: 12px;
      padding: 12px;
      overflow-y: auto;
    }
    .fks-gallery-card {
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 24%, transparent);
      border-radius: 8px;
      background: var(--q-surface, #f8f5ee);
      padding: 11px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .fks-peek-drawer {
      width: 370px;
      min-width: 320px;
      border-left: 2px solid var(--q-link, #2c4f9e);
      background: var(--q-surface, #f8f5ee);
      overflow-y: auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    /* --- Anki Study Card, Occlusion & Heatmap --- */
    .fks-anki-card-box {
      max-width: 720px;
      width: 100%;
      margin: 14px auto;
      padding: 20px 24px;
      border-radius: 10px;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
      background: color-mix(in srgb, var(--q-verylight, #fbf8f1) 72%, var(--q-surface, #f8f5ee));
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.08);
    }
    .fks-cloze-blank {
      display: inline-block;
      padding: 1px 8px;
      border-radius: 4px;
      font-weight: 700;
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 18%, var(--q-surface, #f8f5ee));
      color: var(--q-link, #2c4f9e);
      border: 1px solid color-mix(in srgb, var(--q-link, #2c4f9e) 45%, transparent);
    }
    .fks-cloze-reveal {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 4px;
      font-weight: 700;
      background: color-mix(in srgb, #059669 20%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #047857 86%, var(--q-text, #2a2420));
      border: 1px solid color-mix(in srgb, #059669 45%, transparent);
    }
    .fks-rating-bar {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-top: 14px;
    }
    .fks-rate-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 8px 6px;
      border-radius: 7px;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      cursor: pointer;
      font-weight: 700;
    }
    .fks-rate-btn:hover {
      transform: translateY(-1px);
      border-color: var(--q-link, #2c4f9e);
    }
    .fks-occlusion-stage {
      position: relative;
      width: 100%;
      max-width: 560px;
      aspect-ratio: 16 / 9;
      margin: 10px auto;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 32%, transparent);
      border-radius: 8px;
      overflow: hidden;
      background: var(--q-surface, #f8f5ee);
      user-select: none;
    }
    .fks-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(10, 14, 20, 0.54);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .fks-modal {
      width: min(760px, 94vw);
      max-height: 85vh;
      overflow-y: auto;
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      border: 1.5px solid var(--q-veryverydark, #2a2420);
      border-radius: 9px;
      padding: 16px 18px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.34);
    }
  `);
}

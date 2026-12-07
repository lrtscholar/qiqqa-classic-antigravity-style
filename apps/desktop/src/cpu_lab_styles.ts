// HTML helpers and the lab's theme-aware stylesheet.
import { tokenizeContentWords } from './cpu_lab_search';

// ============================================================================
// HTML Helpers & Idempotent Theme-Aware Style Injection
// ============================================================================

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function highlightQueryTermsHtml(text: string, query: string): string {
  const safe = escapeHtml(text);
  const { rawTokens } = tokenizeContentWords(query);
  const terms = Array.from(new Set(rawTokens.filter((w) => w.length >= 3))).slice(0, 8);
  if (terms.length === 0) return safe;
  const pattern = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`\\b(${pattern}[a-z0-9]*)`, 'gi');
  return safe.replace(re, '<mark class="cai-mark">$1</mark>');
}

export function copyTextToClipboard(text: string, onToast: (msg: string) => void, label: string): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => onToast(`${label} copied to clipboard`),
      () => onToast(`Prepared ${label}`)
    );
  } else {
    onToast(`Prepared ${label}`);
  }
}

export function ensureCpuAiLabStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('folio-cpu-ai-lab-styles')) return;
  const styleEl = document.createElement('style');
  styleEl.id = 'folio-cpu-ai-lab-styles';
  styleEl.textContent = `
    .cai-root {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 14px 16px 28px;
      color: var(--q-text);
      background: var(--q-surface);
      min-height: 100%;
      box-sizing: border-box;
      font-size: 13px;
      line-height: 1.48;
    }
    .cai-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      background: var(--q-base);
      border: 1px solid var(--q-veryverydark);
      border-radius: 8px;
    }
    .cai-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .cai-title {
      font-size: 15px;
      font-weight: 700;
      color: var(--q-text);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .cai-subtitle {
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
      color: var(--q-muted);
    }
    .cai-header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .cai-btn {
      min-height: 24px;
      min-width: 24px;
      white-space: nowrap;
      appearance: none;
      background: var(--q-light);
      color: var(--q-text);
      border: 1px solid var(--q-veryverydark);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: filter 0.12s ease, transform 0.08s ease;
    }
    .cai-btn:hover {
      filter: brightness(0.96);
      border-color: var(--q-link);
    }
    .cai-btn:active {
      transform: translateY(1px);
    }
    .cai-btn-primary {
      background: var(--q-link);
      color: var(--q-surface);
      border-color: var(--q-link);
    }
    .cai-btn-active {
      outline: 2px solid var(--q-link);
      outline-offset: -1px;
      background: var(--q-surface);
    }
    .cai-btn-sm {
      padding: 3px 8px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      border-radius: 5px;
    }
    .cai-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 600;
      background: var(--q-light);
      color: var(--q-text);
      border: 1px solid var(--q-veryverydark);
    }
    .cai-badge-accent {
      color: var(--q-link);
      border-color: var(--q-link);
      background: var(--q-surface);
    }
    .cai-drawer {
      background: var(--q-light);
      border: 1px solid var(--q-veryverydark);
      border-radius: 8px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cai-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
      gap: 12px;
    }
    .cai-grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 10px;
    }
    .cai-nav {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      padding: 6px;
      background: var(--q-light);
      border: 1px solid var(--q-veryverydark);
      border-radius: 8px;
    }
    .cai-tab-btn {
      appearance: none;
      background: transparent;
      color: var(--q-muted);
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.12s ease;
    }
    .cai-tab-btn:hover {
      color: var(--q-text);
      background: var(--q-surface);
    }
    .cai-tab-btn.is-active {
      background: var(--q-surface);
      color: var(--q-link);
      border-color: var(--q-veryverydark);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .cai-card {
      background: var(--q-surface);
      border: 1px solid var(--q-veryverydark);
      border-radius: 8px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cai-card-alt {
      background: var(--q-light);
    }
    .cai-input, .cai-select, .cai-textarea {
      width: 100%;
      box-sizing: border-box;
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid var(--q-veryverydark);
      border-radius: 6px;
      padding: 7px 10px;
      font-size: 12.5px;
      font-family: inherit;
    }
    .cai-input:focus, .cai-select:focus, .cai-textarea:focus {
      outline: 2px solid var(--q-link);
      outline-offset: -1px;
    }
    .cai-textarea {
      min-height: 92px;
      resize: vertical;
      line-height: 1.45;
    }
    .cai-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .cai-row-between {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .cai-slider-group {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 150px;
      flex: 1;
    }
    .cai-slider-group label {
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 600;
      color: var(--q-muted);
      display: flex;
      justify-content: space-between;
    }
    .cai-slider-group input[type="range"] {
      width: 100%;
      accent-color: var(--q-link);
      cursor: pointer;
    }
    .cai-score-bars {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 8px;
      padding: 6px 8px;
      background: var(--q-light);
      border-radius: 6px;
      border: 1px solid var(--q-veryverydark);
    }
    .cai-bar-track {
      height: 6px;
      background: var(--q-surface);
      border: 1px solid var(--q-veryverydark);
      border-radius: 999px;
      overflow: hidden;
      margin-top: 3px;
    }
    .cai-bar-fill {
      height: 100%;
      background: var(--q-link);
      border-radius: 999px;
    }
    .cai-bar-fill-alt {
      height: 100%;
      background: var(--q-text);
      opacity: 0.68;
      border-radius: 999px;
    }
    .cai-mark {
      background: var(--q-base);
      color: var(--q-text);
      padding: 0 3px;
      border-radius: 3px;
      font-weight: 600;
    }
    .cai-cite-link {
      color: var(--q-link);
      font-weight: 700;
      cursor: pointer;
      text-decoration: underline;
      background: transparent;
      border: none;
      padding: 0 2px;
      font-size: inherit;
      font-family: inherit;
    }
    .cai-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .cai-table th, .cai-table td {
      border: 1px solid var(--q-veryverydark);
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }
    .cai-table th {
      background: var(--q-base);
      color: var(--q-text);
      font-weight: 700;
    }
    .cai-chip {
      appearance: none;
      background: var(--q-surface);
      color: var(--q-muted);
      border: 1px solid var(--q-veryverydark);
      border-radius: 999px;
      padding: 2px 9px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      cursor: pointer;
    }
    .cai-chip:hover {
      color: var(--q-link);
      border-color: var(--q-link);
    }
    .cai-muted {
      color: var(--q-muted);
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
    }
    .cai-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
    }
    .cai-paper-checklist {
      max-height: 175px;
      overflow-y: auto;
      border: 1px solid var(--q-veryverydark);
      border-radius: 6px;
      padding: 6px 8px;
      background: var(--q-surface);
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: 4px 10px;
    }
    .cai-llm-checks { margin: 6px 0 0; padding-left: 1.4em; display: flex; flex-direction: column; gap: 6px; }
    .cai-llm-check { line-height: 1.45; }
    .cai-llm-check .cai-badge { white-space: normal; }
    .cai-quote-box {
      border-left: 3px solid var(--q-link);
      padding: 6px 10px;
      background: var(--q-light);
      border-radius: 0 6px 6px 0;
      font-size: 12px;
      color: var(--q-text);
    }
  `;
  document.head.appendChild(styleEl);
}

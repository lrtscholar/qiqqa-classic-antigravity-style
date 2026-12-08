// Configuration (Shift+F1) block for the optional Deep OCR: off by default, local servers only.
import { checkDeepOcrServer, loadDeepOcrSettings, saveDeepOcrSettings } from './deep_ocr';
import { DEEP_OCR_DEFAULT_ENDPOINTS, type DeepOcrProvider } from './deep_ocr_core';
import { escapeHtml } from './ui_modal';

export function renderDeepOcrConfigHtml(): string {
  const s = loadDeepOcrSettings();
  const field = 'padding:3px 6px;border:1px solid var(--q-veryverydark);background:var(--q-surface);color:var(--q-text);';
  return `
    <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 30%,transparent);border-radius:4px;">
      <label><input type="checkbox" id="cfg-deepocr-on" ${s.enabled ? 'checked' : ''} /> <strong>Deep OCR (optional):</strong> turn tables, formulas and charts on a page into Markdown with a PaddleOCR-VL model you run locally</label>
      <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.45;">
        The built-in OCR (Tesseract) stays the default and needs nothing extra. Deep OCR uses your own copy of
        PaddleOCR-VL (<code>PaddlePaddle/PaddleOCR-VL-1.8</code> on Hugging Face; Apache-2.0, about 1B parameters, GGUF builds available)
        served by llama.cpp (<code>llama-server -m &lt;model&gt;.gguf --mmproj &lt;mmproj&gt;.gguf --port 8080 --temp 0</code>) or Ollama.
        Folio downloads nothing and sends page images only to that server on this computer. Expect a minute or more per page on a CPU.
      </div>
      ${
        s.enabled
          ? `
      <div style="display:grid;grid-template-columns:150px 1fr;gap:6px 10px;align-items:center;">
        <label for="cfg-deepocr-provider">Server</label>
        <select id="cfg-deepocr-provider" style="${field}">
          <option value="llamacpp" ${s.provider === 'llamacpp' ? 'selected' : ''}>llama.cpp llama-server (port 8080)</option>
          <option value="ollama" ${s.provider === 'ollama' ? 'selected' : ''}>Ollama (port 11434)</option>
        </select>
        <label for="cfg-deepocr-url">Address</label>
        <input id="cfg-deepocr-url" type="text" value="${escapeHtml(s.endpointUrl)}" style="${field}" aria-describedby="cfg-deepocr-url-help" />
        <span></span>
        <span id="cfg-deepocr-url-help" style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Must be 127.0.0.1 or localhost on port 8080 or 11434. The app's security policy blocks every other address and port, so other local services stay out of reach.</span>
        <label for="cfg-deepocr-model">Model name</label>
        <input id="cfg-deepocr-model" type="text" value="${escapeHtml(s.model)}" style="${field}" placeholder="Name as Ollama lists it" />
        <label for="cfg-deepocr-timeout">Time limit per page (s)</label>
        <input id="cfg-deepocr-timeout" type="number" min="15" max="900" step="15" value="${s.timeoutSec}" style="${field}width:10ch;" />
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <button class="aug-small-btn" id="cfg-deepocr-check">Check server</button>
        <span id="cfg-deepocr-status" role="status" aria-live="polite" style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"></span>
      </div>
      <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Run it from the reader: OCR button, then <em>Deep OCR Page…</em>.</div>`
          : ''
      }
    </div>`;
}

export function wireDeepOcrConfig(container: HTMLElement, onRerender: () => void): void {
  const q = <T extends HTMLElement>(sel: string) => container.querySelector<T>(sel);
  q<HTMLInputElement>('#cfg-deepocr-on')?.addEventListener('change', (e) => {
    const s = loadDeepOcrSettings();
    s.enabled = (e.target as HTMLInputElement).checked;
    saveDeepOcrSettings(s);
    onRerender();
  });
  q<HTMLSelectElement>('#cfg-deepocr-provider')?.addEventListener('change', (e) => {
    const s = loadDeepOcrSettings();
    const next = (e.target as HTMLSelectElement).value === 'ollama' ? 'ollama' : 'llamacpp';
    const prevDefault = DEEP_OCR_DEFAULT_ENDPOINTS[s.provider];
    s.provider = next as DeepOcrProvider;
    if (s.endpointUrl === prevDefault) s.endpointUrl = DEEP_OCR_DEFAULT_ENDPOINTS[s.provider];
    saveDeepOcrSettings(s);
    onRerender();
  });
  const bindText = (sel: string, apply: (v: string) => void) =>
    q<HTMLInputElement>(sel)?.addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value);
    });
  bindText('#cfg-deepocr-url', (v) => {
    const s = loadDeepOcrSettings();
    s.endpointUrl = v.trim() || DEEP_OCR_DEFAULT_ENDPOINTS[s.provider];
    saveDeepOcrSettings(s);
  });
  bindText('#cfg-deepocr-model', (v) => {
    const s = loadDeepOcrSettings();
    s.model = v.trim() || s.model;
    saveDeepOcrSettings(s);
  });
  bindText('#cfg-deepocr-timeout', (v) => {
    const s = loadDeepOcrSettings();
    const n = Number(v);
    if (Number.isFinite(n)) s.timeoutSec = n;
    saveDeepOcrSettings(s);
  });
  const btn = q<HTMLButtonElement>('#cfg-deepocr-check');
  btn?.addEventListener('click', () => {
    const out = q<HTMLElement>('#cfg-deepocr-status');
    if (out) {
      out.textContent = 'Checking…';
      out.style.color = '';
    }
    btn.disabled = true;
    void checkDeepOcrServer(loadDeepOcrSettings()).then((r) => {
      btn.disabled = false;
      if (!out) return;
      out.textContent = r.message;
      out.style.color = r.ok ? 'var(--q-ok-text)' : 'var(--q-danger-text)';
    });
  });
}

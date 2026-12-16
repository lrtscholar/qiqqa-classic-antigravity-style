// "Translate" for a reader selection, with the user's own local model (Ollama or a llama.cpp /
// OpenAI-compatible server on this computer, set up in the CPU AI Lab). Nothing leaves the
// computer. Without a configured local model the dialog says how to set one up and translates
// nothing.
import { copyTextReporting } from './copy_text';
import { generateLocalCpuLlmText } from './cpu_lab_model';
import { loadLabState } from './cpu_lab_state';
import { html, setHtml } from './html_util';
import { loadLocalJson, saveLocalJson } from './local_store';
import type { DocRecord } from './bridge';
import { emitReaderClip, readerProvenanceUrl } from './reader_clip_events';
import { activePdfId } from './pdf_file_details';
import { ensureReaderSideStyles } from './reader_side_styles';
import { openStudioModal } from './ui_modal';

const PREFS_KEY = 'folio_reader_prefs_v1';

export const TRANSLATE_LANGUAGES = [
  'English', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Dutch',
  'Russian', 'Japanese', 'Korean', 'Arabic', 'Hindi', 'Turkish', 'Polish', 'Swedish', 'Indonesian', 'Vietnamese', 'Persian', 'Ukrainian', 'Greek', 'Hebrew',
] as const;

interface ReaderPrefs {
  translateTo: string;
}

function validPrefs(v: unknown): ReaderPrefs | null {
  const r = v as Partial<ReaderPrefs> | null;
  if (!r || typeof r !== 'object') return null;
  return { translateTo: typeof r.translateTo === 'string' && (TRANSLATE_LANGUAGES as readonly string[]).includes(r.translateTo) ? r.translateTo : 'English' };
}

export function loadReaderPrefs(): ReaderPrefs {
  return loadLocalJson(PREFS_KEY, 'reader preferences', validPrefs, () => ({ translateTo: 'English' }));
}

function saveReaderPrefs(p: ReaderPrefs): void {
  saveLocalJson(PREFS_KEY, p, 'reader preferences');
}

/** System prompt for a faithful translation that keeps citations, numbers and symbols. */
export function translationPrompt(target: string): string {
  return [
    `Translate the user's text into ${target}.`,
    'Return only the translation, with no preface, notes or quotation marks.',
    'Keep citations such as (Smith, 2020) or [12], numbers, units, formulas, variable names and proper names unchanged.',
    'Keep technical terms precise; if a term has no standard translation, keep the original term in parentheses after it.',
  ].join(' ');
}

/** Why translation cannot run now, or null when a local model is configured. */
export function localModelProblem(conn: { enabled: boolean; chatModel: string; endpointUrl: string }): string | null {
  if (!conn.enabled) return 'The local model connector is turned off.';
  if (!conn.chatModel.trim()) return 'No chat model is chosen for the local model connector.';
  if (!conn.endpointUrl.trim()) return 'No local model server address is set.';
  return null;
}

export function openTranslateDialog(text: string, doc: DocRecord, page: number, onToast: (m: string) => void, onOpenSettings?: () => void): void {
  const sourcePdfId = activePdfId(doc);
  ensureReaderSideStyles();
  const source = text.replace(/\s+/g, ' ').trim().slice(0, 6000);
  const prefs = loadReaderPrefs();
  let result = '';
  let error: string | null = null;
  let busy = false;
  let ctrl: AbortController | null = null;

  const run = (rerender: () => void) => {
    const conn = loadLabState().connector;
    if (localModelProblem(conn)) return;
    ctrl?.abort();
    ctrl = new AbortController();
    busy = true;
    error = null;
    result = '';
    rerender();
    void generateLocalCpuLlmText(conn, translationPrompt(prefs.translateTo), source, {
      signal: ctrl.signal,
      onToken: (soFar) => {
        result = soFar;
        const out = document.getElementById('rsp-tr-out');
        if (out) out.textContent = soFar;
      },
    }).then((res) => {
      busy = false;
      if (res.ok) result = res.text;
      else if (!res.stopped) error = `The local model did not translate the text: ${res.error ?? 'no answer'}.`;
      rerender();
    });
  };

  const modal = openStudioModal({
    id: 'reader-translate',
    title: 'Translate selection',
    width: '640px',
    onClose: () => ctrl?.abort(),
    render: (body, handle) => {
      const conn = loadLabState().connector;
      const problem = localModelProblem(conn);
      setHtml(
        body,
        html`
          <div class="rsp-row">
            <label for="rsp-tr-lang">Translate into</label>
            <select id="rsp-tr-lang">${TRANSLATE_LANGUAGES.map((l) => html`<option value="${l}" ${l === prefs.translateTo ? 'selected' : ''}>${l}</option>`)}</select>
            ${problem ? '' : html`<button type="button" class="aug-small-btn primary rsp-btn" id="rsp-tr-go" ${busy ? 'disabled' : ''}>${busy ? 'Translating…' : result ? 'Translate again' : 'Translate'}</button>`}
            ${busy ? html`<button type="button" class="aug-small-btn rsp-btn" id="rsp-tr-stop">Stop</button>` : ''}
          </div>
          <div class="rsp-translate-src" aria-label="Selected text">${source}</div>
          ${problem
            ? html`<div role="alert" class="rsp-setup">
                <p><strong>Translate needs a local model, and none is ready.</strong> ${problem}</p>
                <p>Translation runs on this computer with your own model, so the text never leaves it. To set one up:
                install Ollama (or start a llama.cpp server on port 8080), pull a model that knows your languages
                (for example <code>ollama pull qwen2.5:7b</code>), then open the CPU AI Lab, turn on the local model connector,
                press Test and choose the chat model.</p>
                ${onOpenSettings ? html`<button type="button" class="aug-small-btn rsp-btn" id="rsp-tr-settings">Open the CPU AI Lab</button>` : ''}
              </div>`
            : html`<div class="rsp-translate-out" id="rsp-tr-out" aria-live="polite">${result || (busy ? '' : 'Press Translate.')}</div>
              <p class="rsp-muted">Model: ${conn.chatModel} at ${conn.endpointUrl}. Machine translation can be wrong; check it against the original.</p>`}
          ${error ? html`<p role="alert" class="q-closable-banner">${error}</p>` : ''}
          ${result && !busy
            ? html`<div class="rsp-row">
                <button type="button" class="aug-small-btn rsp-btn" id="rsp-tr-copy">Copy translation</button>
                <button type="button" class="aug-small-btn rsp-btn" id="rsp-tr-clip">Add to Clipboard Stack</button>
              </div>`
            : ''}
        `
      );
      body.querySelector<HTMLSelectElement>('#rsp-tr-lang')?.addEventListener('change', (e) => {
        prefs.translateTo = (e.target as HTMLSelectElement).value;
        saveReaderPrefs(prefs);
        if (result) run(() => handle.rerender());
      });
      body.querySelector('#rsp-tr-go')?.addEventListener('click', () => run(() => handle.rerender()));
      body.querySelector('#rsp-tr-stop')?.addEventListener('click', () => ctrl?.abort());
      body.querySelector('#rsp-tr-settings')?.addEventListener('click', () => {
        handle.close();
        onOpenSettings?.();
      });
      body.querySelector('#rsp-tr-copy')?.addEventListener('click', () => void copyTextReporting(result, 'Copied the translation', onToast));
      body.querySelector('#rsp-tr-clip')?.addEventListener('click', () => {
        const ok = emitReaderClip({
          text: result,
          contentType: 'text',
          origin: 'Reader',
          sourceDocId: doc.id,
          sourcePdfId,
          citekey: doc.citekey,
          authors: doc.authors_display,
          year: doc.year ?? null,
          page,
          note: `${prefs.translateTo} translation (local model) of: ${source.slice(0, 300)}`,
          provenanceUrl: readerProvenanceUrl(doc.id, page, sourcePdfId),
          createdAt: new Date().toISOString(),
        });
        onToast(ok ? 'Added the translation to the Clipboard Stack.' : 'The Clipboard Stack did not take the translation; use Copy translation instead.');
      });
    },
  });
  // Start right away when a model is configured.
  if (!localModelProblem(loadLabState().connector)) run(() => modal.rerender());
}

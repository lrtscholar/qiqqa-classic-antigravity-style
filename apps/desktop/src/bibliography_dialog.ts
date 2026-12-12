// Create Bibliography dialog (Zotero parity): style, language, output mode (citations or
// bibliography), live preview, and output as rich-text copy, RTF, HTML, plain text or print.

import { html, rawHtml, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { BROWSER_STYLES, sortStyles, type BrowserStyleId, type CiteOutputMode, type CitePrefs } from './csl_style_core';
import { loadCitePrefs, loadCslLibrary, saveCitePrefs, type CslLibrary } from './csl_style_store';
import { bibliographyHtmlDocument, bibliographyRtf, cslEngineAvailable, renderCitations, type RenderResult } from './csl_render';
import { copyPieces, printPieces, saveTextOutput } from './cite_output';
import type { DocWithExtra } from './csl_items_core';
import { describeDesktopError } from './desktop_step';

export interface BibliographyDialogOpts {
  /** What the items are, for the title ("3 selected papers", "smart collection “Thesis”"). */
  sourceLabel: string;
  items: DocWithExtra[];
  onToast: (msg: string) => void;
  /** Opens Configuration at the style manager. */
  onManageStyles?: () => void;
}

export function openBibliographyDialog(opts: BibliographyDialogOpts): void {
  if (opts.items.length === 0) {
    opts.onToast('Select or filter some papers first; there is nothing to cite.');
    return;
  }
  const prefs: CitePrefs = loadCitePrefs();
  let lib: CslLibrary | null = null;
  let styleKey = prefs.defaultStyle;
  let locale = prefs.locale;
  let mode: CiteOutputMode = 'bibliography';
  let result: RenderResult | null = null;
  let error = '';
  let seq = 0;
  const csl = cslEngineAvailable();

  const pieces = () => (result ? (mode === 'bibliography' ? result.entries : result.citations) : []);

  const rerender = async (body: HTMLElement) => {
    const my = ++seq;
    if (!lib) lib = await loadCslLibrary();
    if (csl && !lib.styles.some((s) => s.key === styleKey)) styleKey = lib.styles[0]?.key ?? '';
    try {
      const r = await renderCitations({ items: opts.items, styleKey, locale, bibliography: true }, lib.styles, lib.locales, prefs);
      if (my !== seq) return;
      result = r;
      error = '';
    } catch (e) {
      if (my !== seq) return;
      result = null;
      error = describeDesktopError(e);
    }
    paint(body);
  };

  const paint = (body: HTMLElement) => {
    const styles = lib ? sortStyles(lib.styles) : [];
    const list = pieces();
    setHtml(
      body,
      html`
        <div class="cite-row">
          <label for="bib-style">Citation style</label>
          ${csl
            ? html`<select id="bib-style" class="cite-grow">
                ${styles.map(
                  (s) =>
                    html`<option value="${s.key}" ${s.key === styleKey ? 'selected' : ''}>${s.meta.title}${s.meta.isDependent ? ' (dependent)' : ''}</option>`
                )}
              </select>`
            : html`<select id="bib-style" class="cite-grow">
                ${BROWSER_STYLES.map((b) => html`<option value="${b.id}" ${b.id === prefs.browserStyle ? 'selected' : ''}>${b.label}</option>`)}
              </select>`}
          ${opts.onManageStyles ? html`<button class="aug-small-btn" id="bib-manage">Manage styles…</button>` : ''}
        </div>
        <div class="cite-row">
          <label for="bib-locale">Language</label>
          <select id="bib-locale" ${csl ? '' : 'disabled'}>
            <option value="" ${locale === '' ? 'selected' : ''}>Style default${result ? ` (${result.locale})` : ''}</option>
            <option value="en-US" ${locale === 'en-US' ? 'selected' : ''}>English (US), built in</option>
            ${(lib?.locales ?? [])
              .filter((l) => l.lang !== 'en-US')
              .map((l) => html`<option value="${l.lang}" ${locale === l.lang ? 'selected' : ''}>${l.lang}</option>`)}
          </select>
          <span role="radiogroup" aria-label="Output mode" class="cite-row">
            <label><input type="radio" name="bib-mode" value="bibliography" ${mode === 'bibliography' ? 'checked' : ''} /> Bibliography</label>
            <label><input type="radio" name="bib-mode" value="citations" ${mode === 'citations' ? 'checked' : ''} /> Citations</label>
          </span>
        </div>
        ${csl
          ? ''
          : html`<p class="cite-note">
              This browser build formats with Folio's built-in formatters. Installed CSL styles render in the desktop app, which runs the
              full CSL engine.
            </p>`}
        ${error ? html`<p class="cite-warn" role="alert">Could not format: ${error}</p>` : ''}
        ${result && result.missingIds.length ? html`<p class="cite-warn">Not found: ${result.missingIds.join(', ')}</p>` : ''}
        <div class="cite-preview ${result?.hangingIndent && mode === 'bibliography' ? 'cite-hanging' : ''}" aria-live="polite" aria-label="Preview">
          ${result
            ? list.length
              ? list.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>`)
              : html`<p class="cite-empty">This style has no ${mode === 'bibliography' ? 'bibliography' : 'citation'} layout.</p>`
            : html`<p class="cite-empty">${error ? 'No preview.' : 'Formatting…'}</p>`}
        </div>
        <div class="cite-actions">
          <button class="aug-small-btn primary" id="bib-copy" ${list.length ? '' : 'disabled'}>Copy to clipboard</button>
          <button class="aug-small-btn" id="bib-rtf" ${list.length ? '' : 'disabled'}>Save as RTF</button>
          <button class="aug-small-btn" id="bib-html" ${list.length ? '' : 'disabled'}>Save as HTML</button>
          <button class="aug-small-btn" id="bib-txt" ${list.length ? '' : 'disabled'}>Save as plain text</button>
          <button class="aug-small-btn" id="bib-print" ${list.length ? '' : 'disabled'}>Print</button>
        </div>
      `
    );
    body.querySelector<HTMLSelectElement>('#bib-style')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      if (csl) styleKey = v;
      else prefs.browserStyle = v as BrowserStyleId;
      void rerender(body);
    });
    body.querySelector<HTMLSelectElement>('#bib-locale')?.addEventListener('change', (e) => {
      locale = (e.target as HTMLSelectElement).value;
      void rerender(body);
    });
    body.querySelectorAll<HTMLInputElement>('input[name="bib-mode"]').forEach((r) =>
      r.addEventListener('change', () => {
        mode = r.value === 'citations' ? 'citations' : 'bibliography';
        paint(body);
        body.querySelector<HTMLInputElement>(`input[name="bib-mode"][value="${mode}"]`)?.focus();
      })
    );
    body.querySelector('#bib-manage')?.addEventListener('click', () => {
      handle.close();
      opts.onManageStyles?.();
    });
    const what = mode === 'bibliography' ? `${list.length} bibliography entr${list.length === 1 ? 'y' : 'ies'}` : `${list.length} citation${list.length === 1 ? '' : 's'}`;
    const remember = () => {
      // Remember the last style used, as Zotero does.
      if (csl) prefs.defaultStyle = styleKey;
      prefs.locale = locale;
      saveCitePrefs(prefs);
    };
    body.querySelector('#bib-copy')?.addEventListener('click', () => {
      remember();
      void copyPieces(list, prefs.copyAsHtml, what, opts.onToast);
    });
    const title = result ? `${result.styleTitle} – ${opts.sourceLabel}` : 'Bibliography';
    const hanging = !!result?.hangingIndent && mode === 'bibliography';
    body.querySelector('#bib-rtf')?.addEventListener('click', () => {
      remember();
      void saveTextOutput({ title: 'Save bibliography as RTF', fileName: 'bibliography.rtf', ext: 'rtf', mime: 'application/rtf', content: bibliographyRtf(list, hanging), report: opts.onToast });
    });
    body.querySelector('#bib-html')?.addEventListener('click', () => {
      remember();
      void saveTextOutput({ title: 'Save bibliography as HTML', fileName: 'bibliography.html', ext: 'html', mime: 'text/html', content: bibliographyHtmlDocument(title, list, hanging), report: opts.onToast });
    });
    body.querySelector('#bib-txt')?.addEventListener('click', () => {
      remember();
      void saveTextOutput({ title: 'Save bibliography as text', fileName: 'bibliography.txt', ext: 'txt', mime: 'text/plain', content: `${list.map((p) => p.text).join('\n\n')}\n`, report: opts.onToast });
    });
    body.querySelector('#bib-print')?.addEventListener('click', () => {
      remember();
      printPieces(list, hanging);
    });
  };

  const handle = openStudioModal({
    id: 'cite-bibliography-dialog',
    title: `Create bibliography from ${opts.sourceLabel}`,
    width: '760px',
    render: (body) => {
      paint(body);
      void rerender(body);
    },
  });
}

// Scan a manuscript (LaTeX .aux or .tex, Markdown/Pandoc): list the cited keys, which are in the
// library and which are missing, then tag the cited papers and save a smart collection for them.

import type { DocRecord } from './bridge';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { copyTextReporting } from './copy_text';
import { citedTagName, matchKeysToLibrary, scanManuscriptKeys, type KeyMatch, type ManuscriptKind } from './manuscript_scan_core';

export interface ManuscriptScanOpts {
  docs: DocRecord[];
  onToast: (msg: string) => void;
  /** Adds `tag` to the papers; resolves when saved. */
  onTagDocs: (docIds: string[], tag: string) => Promise<number>;
  /** Saves a smart collection that shows papers with `tag`. */
  onSaveSmartCollection: (name: string, tag: string) => void;
}

const KIND_LABEL: Record<ManuscriptKind, string> = { aux: 'LaTeX .aux file', latex: 'LaTeX source', markdown: 'Markdown / Pandoc' };

export function openManuscriptScanDialog(opts: ManuscriptScanOpts): void {
  let fileName = '';
  let kind: ManuscriptKind | null = null;
  let matches: KeyMatch[] = [];
  let counts = new Map<string, number>();
  let tag = '';
  let pasteText = '';

  const scan = (text: string, name: string) => {
    const res = scanManuscriptKeys(text, name);
    fileName = name;
    kind = res.kind;
    counts = new Map(res.keys.map((k) => [k.key, k.count]));
    matches = matchKeysToLibrary(res.keys, opts.docs);
    tag = citedTagName(name || 'pasted manuscript');
  };

  const paint = (body: HTMLElement) => {
    const found = matches.filter((m) => m.docId);
    const missing = matches.filter((m) => !m.docId);
    const byId = new Map(opts.docs.map((d) => [d.id, d]));
    setHtml(
      body,
      html`
        <div class="cite-row">
          <button class="aug-small-btn primary" id="ms-pick">Choose a file…</button>
          <input type="file" id="ms-file" accept=".aux,.tex,.ltx,.md,.markdown,.qmd,.rmd,.txt,.typ" hidden />
          <span class="cite-note">or paste the text below</span>
        </div>
        <textarea id="ms-paste" class="cite-textarea cite-mono" spellcheck="false" aria-label="Manuscript text">${pasteText}</textarea>
        <div class="cite-actions"><button class="aug-small-btn" id="ms-scan-paste">Scan pasted text</button></div>
        ${kind
          ? html`
              <p class="cite-note" role="status">
                ${fileName || 'Pasted text'} (${KIND_LABEL[kind]}): ${matches.length} cited key${matches.length === 1 ? '' : 's'},
                <span class="cite-ok">${found.length} in the library</span>, <span class="cite-missing">${missing.length} missing</span>.
              </p>
              ${matches.length
                ? html`<div class="cite-scroll">
                    <table class="cite-table">
                      <thead><tr><th scope="col">Key</th><th scope="col">Cited</th><th scope="col">In the library</th></tr></thead>
                      <tbody>
                        ${matches.map((m) => {
                          const d = m.docId ? byId.get(m.docId) : undefined;
                          return html`<tr>
                            <td class="cite-mono">${m.key}</td>
                            <td>${counts.get(m.key) ?? 1}×</td>
                            <td>${d
                              ? html`<span class="cite-ok">✓</span> ${d.title}${m.caseMismatch ? html` <span class="cite-missing">(key differs in case: @${d.citekey})</span>` : ''}`
                              : html`<span class="cite-missing">Missing</span>`}</td>
                          </tr>`;
                        })}
                      </tbody>
                    </table>
                  </div>`
                : html`<p class="cite-note">No citations were found.</p>`}
              ${found.length
                ? html`<div class="cite-row">
                    <label for="ms-tag">Tag</label>
                    <input id="ms-tag" type="text" class="cite-grow" value="${tag}" />
                    <button class="aug-small-btn primary" id="ms-apply">Tag ${found.length} paper${found.length === 1 ? '' : 's'} and save a smart collection</button>
                  </div>`
                : ''}
              ${missing.length ? html`<div class="cite-actions"><button class="aug-small-btn" id="ms-copy-missing">Copy missing keys</button></div>` : ''}
            `
          : ''}
      `
    );
    const fileInput = body.querySelector<HTMLInputElement>('#ms-file')!;
    body.querySelector('#ms-pick')?.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      void f.text().then((text) => {
        scan(text, f.name);
        paint(body);
      });
    });
    body.querySelector('#ms-scan-paste')?.addEventListener('click', () => {
      pasteText = body.querySelector<HTMLTextAreaElement>('#ms-paste')?.value ?? '';
      scan(pasteText, '');
      paint(body);
    });
    body.querySelector<HTMLInputElement>('#ms-tag')?.addEventListener('input', (e) => (tag = (e.target as HTMLInputElement).value));
    body.querySelector('#ms-apply')?.addEventListener('click', () => {
      const t = tag.trim();
      if (!t) return opts.onToast('Type a tag first.');
      const ids = [...new Set(found.map((m) => m.docId!))];
      void opts.onTagDocs(ids, t).then((n) => {
        opts.onSaveSmartCollection(t, t);
        opts.onToast(`Tagged ${n} paper${n === 1 ? '' : 's'} “${t}” and saved the smart collection “${t}”.`);
      });
    });
    body.querySelector('#ms-copy-missing')?.addEventListener('click', () =>
      void copyTextReporting(missing.map((m) => m.key).join('\n'), `Copied ${missing.length} missing keys.`, opts.onToast)
    );
  };

  openStudioModal({ id: 'cite-manuscript-scan', title: 'Scan a manuscript for citations', width: '760px', render: (body) => paint(body) });
}

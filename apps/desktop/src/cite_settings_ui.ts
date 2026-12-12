// Configuration → Citing and writing: CSL style manager, locales, Quick Copy, auto-export,
// pull export and cite-as-you-write help, and the journal abbreviation list.

import { html, setHtml } from './html_util';
import { isTauriRuntime, pickNativeSavePath } from './bridge';
import { openExternal } from './open_external';
import { copyTextReporting } from './copy_text';
import { describeDesktopError } from './desktop_step';
import { newId } from './new_id';
import {
  BROWSER_STYLES,
  EXPORT_FORMATS,
  ZOTERO_STYLE_REPOSITORY,
  dependentsOf,
  localeDownloadUrl,
  resolveRenderableStyle,
  sortStyles,
  styleKeyFromId,
  type BrowserStyleId,
  type CitePrefs,
  type ExportFormatId,
} from './csl_style_core';
import {
  fetchCslSource,
  installLocaleXml,
  installStyleXml,
  loadCitePrefs,
  loadCslLibrary,
  loadJournalAbbrevText,
  removeLocale,
  removeStyle,
  saveCitePrefs,
  saveJournalAbbrevText,
  type CslLibrary,
} from './csl_style_store';
import {
  autoExportPathProblem,
  autoExportPauseReason,
  describeAutoExportScope,
  suggestedExportFileName,
  type AutoExport,
  type AutoExportScope,
} from './auto_export_core';
import { currentAutoExportLibrary, loadAutoExports, onAutoExportsChanged, runAutoExport, saveAutoExports } from './auto_export';
import { caywCurlExamples, pullCurlCommand, pullExportUrl, type PullScope } from './cayw_core';
import { parseAbbreviationList } from './bib_lint_fixes_core';

export interface CiteSettingsCtx {
  onToast: (msg: string) => void;
  smartCollections: () => { id: string; name: string }[];
  /** Collections in tree order (depth 0 = top level). */
  collections: () => { id: string; name: string; depth: number }[];
  tags: () => string[];
  /** The local API's state (desktop): whether it is on, and its token. Null when it could not be read. */
  apiSettings: () => Promise<LocalApiState | null>;
  /** Turns the local API on or off; reports failures itself and returns the new state or null. */
  setApiEnabled: (on: boolean) => Promise<LocalApiState | null>;
  /** Current chords for Quick Copy, for the help text. */
  quickCopyShortcuts: () => { bibliography: string; citation: string };
  onScanManuscript: () => void;
}

export interface LocalApiState {
  enabled: boolean;
  token: string;
}

let unsubscribe: (() => void) | null = null;

/** Renders the section into `host` (a mount point inside Configuration). */
export function renderCiteSettings(host: HTMLElement, ctx: CiteSettingsCtx): void {
  const desktop = isTauriRuntime();
  let lib: CslLibrary | null = null;
  let prefs: CitePrefs = loadCitePrefs();
  let busy = '';
  let lastWarnings: string[] = [];
  let pasteOpen = false;
  let api: LocalApiState | null = null;
  let apiLoaded = false;
  let showToken = false;
  let pull: { scope: string; format: ExportFormatId } = { scope: 'library', format: 'bibtex' };
  let draft: { scope: string; format: ExportFormatId; path: string; trigger: 'change' | 'manual' } = {
    scope: 'library',
    format: 'bibtex',
    path: '',
    trigger: 'change',
  };

  const say = (m: string) => ctx.onToast(m);
  const refresh = async () => {
    lib = await loadCslLibrary();
    paint();
  };

  const install = async (what: string, run: () => Promise<void>) => {
    busy = what;
    paint();
    try {
      await run();
    } catch (e) {
      say(`Could not ${what}: ${describeDesktopError(e)}`);
    }
    busy = '';
    await refresh();
  };

  const installXml = (xml: string, from: string) =>
    install('install the style', async () => {
      const out = await installStyleXml(xml, lib?.styles ?? []);
      lastWarnings = out.warnings;
      const names = out.installed.map((s) => `“${s.meta.title}”`).join(' and ');
      say(
        out.parentMissing
          ? `Installed ${names} from ${from}, but its parent style is missing: ${out.parentMissing}. Add the parent style to use it.`
          : `Installed ${names} from ${from}.`
      );
    });

  const scopeFromDraft = (): AutoExportScope | null => {
    if (draft.scope === 'library') return { kind: 'library' };
    if (draft.scope.startsWith('smart:')) {
      const id = draft.scope.slice(6);
      const sc = ctx.smartCollections().find((c) => c.id === id);
      return sc ? { kind: 'smart', id, name: sc.name } : null;
    }
    if (draft.scope.startsWith('col:') || draft.scope.startsWith('colsub:')) {
      const sub = draft.scope.startsWith('colsub:');
      const id = draft.scope.slice(sub ? 7 : 4);
      const col = ctx.collections().find((c) => c.id === id);
      return col ? { kind: 'collection', id, name: col.name, subcollections: sub } : null;
    }
    if (draft.scope.startsWith('tag:')) return { kind: 'tag', tag: draft.scope.slice(4) };
    return null;
  };

  const pullScope = (): PullScope | null => {
    if (pull.scope === 'library') return { kind: 'library' };
    if (pull.scope.startsWith('smart:')) return { kind: 'smart', id: pull.scope.slice(6) };
    if (pull.scope.startsWith('colsub:')) return { kind: 'collection', id: pull.scope.slice(7), subcollections: true };
    if (pull.scope.startsWith('col:')) return { kind: 'collection', id: pull.scope.slice(4), subcollections: false };
    if (pull.scope.startsWith('tag:')) return { kind: 'tag', tag: pull.scope.slice(4) };
    return null;
  };
  const pullFileName = () => `${pull.scope === 'library' ? 'library' : 'export'}.${EXPORT_FORMATS.find((f) => f.id === pull.format)?.ext ?? 'txt'}`;

  const paint = () => {
    const styles = lib ? sortStyles(lib.styles) : [];
    const exports = desktop ? loadAutoExports() : [];
    const exportLibrary = desktop ? currentAutoExportLibrary() : null;
    const sc = ctx.quickCopyShortcuts();
    const abbrevText = loadJournalAbbrevText();
    const abbrev = parseAbbreviationList(abbrevText);
    setHtml(
      host,
      html`
        <p class="cite-note">
          ${desktop
            ? 'Folio formats citations with the CSL engine (hayagriva) and any CSL 1.0.2 style you install. Styles and locales are stored in the app data folder.'
            : 'This browser build stores installed styles in the browser, but formats with Folio’s built-in formatters; the desktop app runs the full CSL engine.'}
          Folio ships two clean-sheet styles; install others from the Zotero style repository or any .csl file.
        </p>
        ${busy ? html`<p class="cite-note" role="status">Working: ${busy}…</p>` : ''}
        ${lastWarnings.map((w) => html`<p class="cite-warn">${w}</p>`)}
        ${(lib?.problems ?? []).map((p) => html`<p class="cite-warn">${p}</p>`)}
        <div class="cite-section">Citation styles</div>
        <div class="cite-scroll">
          <table class="cite-table">
            <thead><tr><th scope="col">Style</th><th scope="col">Kind</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              ${styles.map((s) => {
                const deps = dependentsOf(styles, s.key).length;
                const parentOk = !s.meta.isDependent || resolveRenderableStyle(styles, s.key) !== null;
                return html`<tr>
                  <td>
                    ${s.meta.title}${s.key === prefs.defaultStyle ? html`<span class="cite-badge">default</span>` : ''}
                    ${s.builtIn ? html`<span class="cite-badge">built in</span>` : ''}
                  </td>
                  <td>
                    ${s.meta.isDependent
                      ? html`Dependent on <code>${styleKeyFromId(s.meta.parentId ?? '')}</code>${parentOk ? '' : html` <span class="cite-missing">(parent not installed)</span>`}`
                      : html`${s.meta.styleClass === 'note' ? 'Notes' : 'In-text'}${s.meta.hasBibliography ? ', bibliography' : ''}${deps ? `, parent of ${deps}` : ''}`}
                  </td>
                  <td class="cite-actions-cell">
                    <button class="aug-small-btn" data-cs-default="${s.key}" ${s.key === prefs.defaultStyle ? 'disabled' : ''} aria-label="Make ${s.meta.title} the default style">Set default</button>
                    ${s.builtIn ? '' : html`<button class="aug-small-btn" data-cs-remove="${s.key}" aria-label="Remove ${s.meta.title}">Remove</button>`}
                  </td>
                </tr>`;
              })}
            </tbody>
          </table>
        </div>
        <div class="cite-actions">
          <button class="aug-small-btn" id="cs-get-more">Get more styles…</button>
          <button class="aug-small-btn" id="cs-add-file">Add from file…</button>
          <input type="file" id="cs-style-file" accept=".csl,.xml,application/xml,text/xml" hidden />
          <button class="aug-small-btn" id="cs-paste-toggle" aria-expanded="${String(pasteOpen)}">Paste style XML…</button>
        </div>
        ${desktop
          ? html`<div class="cite-row">
              <label for="cs-url" class="cite-grow">Install from the style repository (style id, zotero.org/styles link or GitHub link)
                <input id="cs-url" type="text" class="cite-grow" placeholder="apa, or https://www.zotero.org/styles/nature" spellcheck="false" />
              </label>
              <button class="aug-small-btn primary" id="cs-url-go">Install</button>
            </div>`
          : html`<p class="cite-note">To install from the repository in the browser, download the .csl file and add it from a file.</p>`}
        ${pasteOpen
          ? html`<div>
              <label for="cs-paste">CSL style XML</label>
              <textarea id="cs-paste" class="cite-textarea cite-mono" spellcheck="false"></textarea>
              <button class="aug-small-btn primary" id="cs-paste-go">Install pasted style</button>
            </div>`
          : ''}

        <div class="cite-section">Languages (CSL locales)</div>
        <p class="cite-note">English (US) terms are built in. Add other languages from a CSL locale file${desktop ? ' or by language code' : ''}.</p>
        <ul>
          <li>en-US <span class="cite-badge">built in</span></li>
          ${(lib?.locales ?? []).map((l) => html`<li>${l.lang} <button class="aug-small-btn" data-cs-rmloc="${l.lang}" aria-label="Remove locale ${l.lang}">Remove</button></li>`)}
        </ul>
        <div class="cite-actions">
          <button class="aug-small-btn" id="cs-add-locale">Add locale file…</button>
          <input type="file" id="cs-locale-file" accept=".xml,application/xml,text/xml" hidden />
          ${desktop
            ? html`<label>Language code <input id="cs-locale-code" type="text" size="7" placeholder="de-DE" spellcheck="false" /></label>
                <button class="aug-small-btn" id="cs-locale-go">Download locale</button>`
            : ''}
        </div>

        <div class="cite-section">Quick Copy</div>
        <div class="cite-row">
          <label for="cs-qc">Item format</label>
          <select id="cs-qc" class="cite-grow">
            ${desktop
              ? styles.map((s) => html`<option value="style:${s.key}" ${prefs.quickCopy === `style:${s.key}` ? 'selected' : ''}>Style: ${s.meta.title}</option>`)
              : html`<option value="style:${prefs.defaultStyle}" ${prefs.quickCopy.startsWith('style:') ? 'selected' : ''}>Style: built-in formatter</option>`}
            ${EXPORT_FORMATS.map((f) => html`<option value="export:${f.id}" ${prefs.quickCopy === `export:${f.id}` ? 'selected' : ''}>Export: ${f.label}</option>`)}
          </select>
          <label><input type="checkbox" id="cs-qc-html" ${prefs.copyAsHtml ? 'checked' : ''} /> Copy as rich text (HTML) too</label>
        </div>
        ${desktop
          ? ''
          : html`<div class="cite-row">
              <label for="cs-browser-style">Built-in formatter</label>
              <select id="cs-browser-style">
                ${BROWSER_STYLES.map((b) => html`<option value="${b.id}" ${prefs.browserStyle === b.id ? 'selected' : ''}>${b.label}</option>`)}
              </select>
            </div>`}
        <p class="cite-note">
          Select papers in the library, then press <kbd>${sc.bibliography || 'unassigned'}</kbd> to copy bibliography entries or
          <kbd>${sc.citation || 'unassigned'}</kbd> to copy citations. Dragging papers into a word processor drops the formatted
          bibliography. Change the keys under Customize → Shortcuts.
        </p>

        <div class="cite-section">Auto-export (keep a .bib or CSL-JSON file up to date)</div>
        ${desktop
          ? html`
              ${exports.length
                ? html`<div class="cite-scroll">
                    <table class="cite-table">
                      <thead><tr><th scope="col">What</th><th scope="col">File</th><th scope="col">Last run</th><th scope="col">Actions</th></tr></thead>
                      <tbody>
                        ${exports.map(
                          (a) => {
                            const pause = autoExportPauseReason(a, exportLibrary);
                            return html`<tr>
                              <td>${a.library?.title ?? 'Library unassigned'} · ${describeAutoExportScope(a.scope)} · ${EXPORT_FORMATS.find((f) => f.id === a.format)?.label ?? a.format} · ${a.trigger === 'change' ? 'on change' : 'on demand'}</td>
                              <td class="cite-mono">${a.path}</td>
                              <td>${pause || a.lastError ? html`<span class="cite-missing">${pause ?? a.lastError}</span>` : a.lastExportAt ? `${new Date(a.lastExportAt).toLocaleString()} (${a.lastCount ?? 0} items)` : 'Not yet'}</td>
                              <td class="cite-actions-cell">
                                <button class="aug-small-btn" data-ae-run="${a.id}" ${pause ? 'disabled' : ''}>Export now</button>
                                <button class="aug-small-btn" data-ae-del="${a.id}">Remove</button>
                              </td>
                            </tr>`;
                          }
                        )}
                      </tbody>
                    </table>
                  </div>`
                : html`<p class="cite-note">No auto-exports yet.</p>`}
              <p class="cite-note">${exportLibrary ? `New rules belong to “${exportLibrary.title}”.` : 'Auto-export is available when the library has loaded.'}</p>
              <div class="cite-row">
                <label>Export
                  <select id="ae-scope">
                    <option value="library" ${draft.scope === 'library' ? 'selected' : ''}>Whole library</option>
                    ${ctx.collections().map((c) => html`<option value="col:${c.id}" ${draft.scope === `col:${c.id}` ? 'selected' : ''}>Collection: ${'– '.repeat(c.depth)}${c.name}</option>`)}
                    ${ctx.collections().map((c) => html`<option value="colsub:${c.id}" ${draft.scope === `colsub:${c.id}` ? 'selected' : ''}>Collection with subcollections: ${'– '.repeat(c.depth)}${c.name}</option>`)}
                    ${ctx.smartCollections().map((c) => html`<option value="smart:${c.id}" ${draft.scope === `smart:${c.id}` ? 'selected' : ''}>Smart collection: ${c.name}</option>`)}
                    ${ctx.tags().map((t) => html`<option value="tag:${t}" ${draft.scope === `tag:${t}` ? 'selected' : ''}>Tag: ${t}</option>`)}
                  </select>
                </label>
                <label>as
                  <select id="ae-format">
                    ${EXPORT_FORMATS.map((f) => html`<option value="${f.id}" ${draft.format === f.id ? 'selected' : ''}>${f.label}</option>`)}
                  </select>
                </label>
                <label>
                  <select id="ae-trigger" aria-label="When to export">
                    <option value="change" ${draft.trigger === 'change' ? 'selected' : ''}>whenever the library changes</option>
                    <option value="manual" ${draft.trigger === 'manual' ? 'selected' : ''}>only when I click Export now</option>
                  </select>
                </label>
              </div>
              <div class="cite-row">
                <label for="ae-path">File</label>
                <input id="ae-path" type="text" class="cite-grow cite-mono" value="${draft.path}" spellcheck="false" />
                <button class="aug-small-btn" id="ae-browse">Browse…</button>
                <button class="aug-small-btn primary" id="ae-add" ${exportLibrary ? '' : 'disabled'}>Add auto-export</button>
              </div>
            `
          : html`<p class="cite-note">Auto-export writes files on your computer, so it is available in the desktop app.</p>`}

        <div class="cite-section">Pull export and cite-as-you-write for editors</div>
        ${desktop
          ? html`<p class="cite-note">
                Auto-export (above) writes files directly and needs no token. Pull export and cite-as-you-write are for editors and
                scripts that fetch from Folio while it runs (127.0.0.1:23119). They are part of the local API and need its token (not
                the browser connector's), sent as the <code>X-Folio-Token</code> header or a <code>token=</code> parameter. A
                <code>/folio/cayw</code> request brings Folio to the front with a picker and returns the citation in the chosen format
                (pandoc, latex, biblatex, natbib, typst, mmd, scannable-cite, formatted-citation, formatted-bibliography or json; add
                <code>selected=1</code> to use the papers selected in the library without a picker).
              </p>
              <div class="cite-row">
                <label><input type="checkbox" role="switch" id="cs-api-on" ${api?.enabled ? 'checked' : ''} ${apiLoaded && api ? '' : 'disabled'} /> Local API on</label>
                <span class="cite-note" id="cs-api-state" role="status">${!apiLoaded ? 'Reading the local API setting…' : !api ? 'Could not read the local API setting.' : api.enabled ? 'On: editors and scripts with the token can read your library.' : 'Off: pull export and cite-as-you-write answer 403 until you turn it on.'}</span>
              </div>
              <div class="cite-row">
                <label>Pull
                  <select id="cs-pull-scope">
                    <option value="library" ${pull.scope === 'library' ? 'selected' : ''}>Whole library</option>
                    ${ctx.collections().map((c) => html`<option value="col:${c.id}" ${pull.scope === `col:${c.id}` ? 'selected' : ''}>Collection: ${'– '.repeat(c.depth)}${c.name}</option>`)}
                    ${ctx.collections().map((c) => html`<option value="colsub:${c.id}" ${pull.scope === `colsub:${c.id}` ? 'selected' : ''}>Collection with subcollections: ${'– '.repeat(c.depth)}${c.name}</option>`)}
                    ${ctx.smartCollections().map((c) => html`<option value="smart:${c.id}" ${pull.scope === `smart:${c.id}` ? 'selected' : ''}>Smart collection: ${c.name}</option>`)}
                    ${ctx.tags().map((t) => html`<option value="tag:${t}" ${pull.scope === `tag:${t}` ? 'selected' : ''}>Tag: ${t}</option>`)}
                  </select>
                </label>
                <label>as
                  <select id="cs-pull-format">
                    ${EXPORT_FORMATS.map((f) => html`<option value="${f.id}" ${pull.format === f.id ? 'selected' : ''}>${f.label}</option>`)}
                  </select>
                </label>
              </div>
              <pre class="cite-mono cite-scroll" id="cs-pull-url">${(() => {
                const sc = pullScope();
                return sc && exportLibrary ? pullExportUrl(sc, pull.format, null, exportLibrary.id) : '';
              })()}</pre>
              <div class="cite-actions">
                <button class="aug-small-btn" id="cs-pull-copy" ${exportLibrary ? '' : 'disabled'}>Copy pull URL</button>
                <button class="aug-small-btn" id="cs-pull-curl" ${exportLibrary ? '' : 'disabled'}>Copy curl command</button>
                <button class="aug-small-btn" id="cs-pull-token" ${api && exportLibrary ? '' : 'disabled'}>Copy URL with token</button>
              </div>
              <p class="cite-note">${exportLibrary?.id === 'sample'
                ? 'This URL works while the sample library is open.'
                : exportLibrary ? `This URL is for “${exportLibrary.title}”. Older URLs without a library parameter follow the open library.` : 'Wait for the library to load before copying a pull URL.'}</p>
              <p class="cite-warn">
                The token lets anyone who has it read your libraries while Folio runs. Keep it out of files you commit to git or
                share (Overleaf projects, Makefiles, <code>\\addbibresource[location=remote]</code> lines, editor settings): send it as the
                <code>X-Folio-Token</code> header from an environment variable, as the curl command does with <code>$FOLIO_TOKEN</code>.
                Use the URL with the token only in files that stay on this computer.
              </p>
              ${showToken && api && exportLibrary
                ? html`<pre class="cite-mono cite-scroll">${caywCurlExamples(api.token, exportLibrary.id).join('\n')}</pre>
                    <button class="aug-small-btn" id="cs-copy-curl">Copy examples</button>`
                : html`<button class="aug-small-btn" id="cs-show-curl" ${api && exportLibrary ? '' : 'disabled'}>Show examples with my token</button>`}`
          : html`<p class="cite-note">The local connector runs in the desktop app.</p>`}
        <div class="cite-actions">
          <button class="aug-small-btn" id="cs-scan">Scan a manuscript (.aux, .tex or Markdown) for citations…</button>
        </div>

        <div class="cite-section">Journal abbreviations</div>
        <p class="cite-note">
          Your own list, one journal per line as <code>Full Journal Name = Abbrev. J. Name</code>. The linter offers these
          abbreviations, and styles that use short journal titles print them. Folio does not ship a list.
        </p>
        <textarea id="cs-abbrev" class="cite-textarea cite-mono" spellcheck="false" aria-label="Journal abbreviation list">${abbrevText}</textarea>
        ${abbrev.badLines.length ? html`<p class="cite-warn">Lines without “ = ”: ${abbrev.badLines.join(', ')}</p>` : ''}
        <div class="cite-actions"><button class="aug-small-btn" id="cs-abbrev-save">Save list (${abbrev.entries.length} journals)</button></div>
      `
    );
    wire(exportLibrary);
  };

  const savePrefs = (next: CitePrefs, msg?: string) => {
    prefs = next;
    if (saveCitePrefs(prefs) && msg) say(msg);
  };

  const wire = (exportLibrary: ReturnType<typeof currentAutoExportLibrary>) => {
    const q = <T extends Element>(sel: string) => host.querySelector<T>(sel);
    host.querySelectorAll<HTMLButtonElement>('[data-cs-default]').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.dataset.csDefault!;
        const quick = prefs.quickCopy === `style:${prefs.defaultStyle}` ? `style:${key}` : prefs.quickCopy;
        savePrefs({ ...prefs, defaultStyle: key, quickCopy: quick }, 'Default style changed.');
        paint();
      })
    );
    host.querySelectorAll<HTMLButtonElement>('[data-cs-remove]').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.dataset.csRemove!;
        const deps = dependentsOf(lib?.styles ?? [], key);
        void install('remove the style', async () => {
          await removeStyle(key);
          if (prefs.defaultStyle === key) savePrefs({ ...prefs, defaultStyle: 'folio-author-year' });
          if (prefs.quickCopy === `style:${key}`) savePrefs({ ...prefs, quickCopy: `style:${prefs.defaultStyle}` });
          say(deps.length ? `Removed. ${deps.length} dependent style(s) now need this parent again.` : 'Removed the style.');
        });
      })
    );
    q('#cs-get-more')?.addEventListener('click', () => void openExternal(ZOTERO_STYLE_REPOSITORY));
    const fileInput = q<HTMLInputElement>('#cs-style-file');
    q('#cs-add-file')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void f.text().then((xml) => installXml(xml, f.name));
    });
    q('#cs-paste-toggle')?.addEventListener('click', () => {
      pasteOpen = !pasteOpen;
      paint();
      q<HTMLTextAreaElement>('#cs-paste')?.focus();
    });
    q('#cs-paste-go')?.addEventListener('click', () => {
      const xml = q<HTMLTextAreaElement>('#cs-paste')?.value ?? '';
      pasteOpen = false;
      void installXml(xml, 'pasted XML');
    });
    q('#cs-url-go')?.addEventListener('click', () => {
      const url = q<HTMLInputElement>('#cs-url')?.value.trim() ?? '';
      if (!url) return say('Type a style id (such as apa) or a style link first.');
      void install('download the style', async () => {
        const xml = await fetchCslSource(url);
        const out = await installStyleXml(xml, lib?.styles ?? []);
        lastWarnings = out.warnings;
        say(
          `Installed ${out.installed.map((s) => `“${s.meta.title}”`).join(' and ')}${out.parentMissing ? `; its parent is missing: ${out.parentMissing}` : ''}.`
        );
      });
    });
    const locInput = q<HTMLInputElement>('#cs-locale-file');
    q('#cs-add-locale')?.addEventListener('click', () => locInput?.click());
    locInput?.addEventListener('change', () => {
      const f = locInput.files?.[0];
      if (f)
        void f.text().then((xml) =>
          install('install the locale', async () => {
            say(`Installed the ${await installLocaleXml(xml)} locale.`);
          })
        );
    });
    q('#cs-locale-go')?.addEventListener('click', () => {
      const code = q<HTMLInputElement>('#cs-locale-code')?.value.trim() ?? '';
      const url = localeDownloadUrl(code);
      if (!url) return say('Type a language code such as de-DE or fr-FR.');
      void install('download the locale', async () => {
        say(`Installed the ${await installLocaleXml(await fetchCslSource(url))} locale.`);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-cs-rmloc]').forEach((b) =>
      b.addEventListener('click', () => void install('remove the locale', () => removeLocale(b.dataset.csRmloc!)))
    );
    q<HTMLSelectElement>('#cs-qc')?.addEventListener('change', (e) => savePrefs({ ...prefs, quickCopy: (e.target as HTMLSelectElement).value }, 'Quick Copy format saved.'));
    q<HTMLInputElement>('#cs-qc-html')?.addEventListener('change', (e) => savePrefs({ ...prefs, copyAsHtml: (e.target as HTMLInputElement).checked }));
    q<HTMLSelectElement>('#cs-browser-style')?.addEventListener('change', (e) =>
      savePrefs({ ...prefs, browserStyle: (e.target as HTMLSelectElement).value as BrowserStyleId }, 'Formatter saved.')
    );
    // Auto-export form.
    const syncDraft = () => {
      draft = {
        scope: q<HTMLSelectElement>('#ae-scope')?.value ?? 'library',
        format: (q<HTMLSelectElement>('#ae-format')?.value ?? 'bibtex') as ExportFormatId,
        path: q<HTMLInputElement>('#ae-path')?.value.trim() ?? '',
        trigger: q<HTMLSelectElement>('#ae-trigger')?.value === 'manual' ? 'manual' : 'change',
      };
    };
    ['#ae-scope', '#ae-format', '#ae-trigger', '#ae-path'].forEach((s) => q(s)?.addEventListener('change', syncDraft));
    q('#ae-browse')?.addEventListener('click', () => {
      syncDraft();
      const scope = scopeFromDraft();
      const library = currentAutoExportLibrary();
      if (!library) return say('Wait for the library to finish loading.');
      const fmt = EXPORT_FORMATS.find((f) => f.id === draft.format)!;
      void pickNativeSavePath({ title: `Auto-export ${fmt.label}`, defaultPath: suggestedExportFileName(scope ?? { kind: 'library' }, draft.format), extensions: [fmt.ext] }).then((p) => {
        if (p && currentAutoExportLibrary()?.id === library.id) {
          draft.path = p;
          paint();
        }
      });
    });
    q('#ae-add')?.addEventListener('click', () => {
      syncDraft();
      const scope = scopeFromDraft();
      if (!scope) return say('That collection no longer exists.');
      const problem = autoExportPathProblem(draft.path, draft.format);
      if (problem) return say(problem);
      const library = currentAutoExportLibrary();
      if (!library) return say('Wait for the library to finish loading.');
      const ae: AutoExport = {
        id: newId('ae'),
        library,
        scope,
        format: draft.format,
        path: draft.path,
        trigger: draft.trigger,
        lastExportAt: null,
        lastHash: null,
        lastError: null,
        lastCount: null,
      };
      if (!saveAutoExports([...loadAutoExports(), ae])) return;
      draft.path = '';
      void runAutoExport(ae, true).then((r) => {
        say(r.ok ? `Exported ${r.count} items to ${ae.path}.` : r.error);
        paint();
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-ae-run]').forEach((b) =>
      b.addEventListener('click', () => {
        const ae = loadAutoExports().find((a) => a.id === b.dataset.aeRun);
        if (ae) void runAutoExport(ae, true).then((r) => say(r.ok ? `Exported ${r.count} items to ${ae.path}.` : r.error));
      })
    );
    host.querySelectorAll<HTMLButtonElement>('[data-ae-del]').forEach((b) =>
      b.addEventListener('click', () => {
        saveAutoExports(loadAutoExports().filter((a) => a.id !== b.dataset.aeDel));
        say('Removed the auto-export (the file itself is kept).');
        paint();
      })
    );
    q('#cs-show-curl')?.addEventListener('click', () => {
      showToken = true;
      paint();
    });
    q('#cs-copy-curl')?.addEventListener('click', () => {
      if (!exportLibrary || currentAutoExportLibrary()?.id !== exportLibrary.id) return say('Wait for the library to finish loading.');
      void copyTextReporting(caywCurlExamples(api?.token ?? '', exportLibrary.id).join('\n'), 'Copied the examples.', say);
    });
    q<HTMLInputElement>('#cs-api-on')?.addEventListener('change', (e) => {
      const on = (e.currentTarget as HTMLInputElement).checked;
      void ctx.setApiEnabled(on).then((next) => {
        if (next) {
          api = next;
          say(next.enabled ? 'The local API is on.' : 'The local API is off.');
        }
        paint();
      });
    });
    q<HTMLSelectElement>('#cs-pull-scope')?.addEventListener('change', (e) => {
      pull = { ...pull, scope: (e.currentTarget as HTMLSelectElement).value };
      paint();
    });
    q<HTMLSelectElement>('#cs-pull-format')?.addEventListener('change', (e) => {
      pull = { ...pull, format: (e.currentTarget as HTMLSelectElement).value as ExportFormatId };
      paint();
    });
    const withPullScope = (run: (sc: PullScope, library: string) => void) => {
      const sc = pullScope();
      if (!sc) return say('Choose what to export first.');
      if (!exportLibrary || currentAutoExportLibrary()?.id !== exportLibrary.id) return say('Wait for the library to finish loading.');
      run(sc, exportLibrary.id);
    };
    q('#cs-pull-copy')?.addEventListener('click', () =>
      withPullScope((sc, library) => void copyTextReporting(pullExportUrl(sc, pull.format, null, library), 'Copied the pull URL. Send the local API token as the X-Folio-Token header.', say))
    );
    q('#cs-pull-curl')?.addEventListener('click', () =>
      withPullScope((sc, library) => void copyTextReporting(pullCurlCommand(sc, pull.format, pullFileName(), library), 'Copied the curl command. Set FOLIO_TOKEN to the local API token before you run it.', say))
    );
    q('#cs-pull-token')?.addEventListener('click', () =>
      withPullScope((sc, library) => {
        if (!api) return;
        void copyTextReporting(pullExportUrl(sc, pull.format, api.token, library), api.enabled ? 'Copied the URL with your token. Keep it out of shared files.' : 'Copied the URL with your token. Turn the local API on for it to work.', say);
      })
    );
    q('#cs-scan')?.addEventListener('click', () => ctx.onScanManuscript());
    q('#cs-abbrev-save')?.addEventListener('click', () => {
      const text = q<HTMLTextAreaElement>('#cs-abbrev')?.value ?? '';
      if (saveJournalAbbrevText(text)) say(`Saved ${parseAbbreviationList(text).entries.length} journal abbreviations.`);
      paint();
    });
  };

  unsubscribe?.();
  unsubscribe = onAutoExportsChanged(() => {
    if (host.isConnected) paint();
    else {
      unsubscribe?.();
      unsubscribe = null;
    }
  });
  paint();
  void refresh();
  if (desktop)
    void ctx.apiSettings().then((a) => {
      api = a;
      apiLoaded = true;
      if (host.isConnected) paint();
    });
}

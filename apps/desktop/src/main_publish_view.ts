// Publisher keeps a per-library working draft. Only a matching native compile can supply pages or a PDF.
import { setToast, state, type AppState } from './app_state';
import { shell } from './app_shell';
import {
  bytesToBase64, desktopStep, invokeDesktop, isTauriRuntime, pickNativeFiles, pickNativeSavePath,
  triggerBrowserDownload, type CompiledTypstResult, type WordBlockDto,
} from './bridge';
import { buildCitationKeyLookup } from './citation_keys';
import { html, safeUrl, setHtml } from './html_util';
import { buildQuickWordFile } from './word_browser';
import { writingCitationGroups } from './writing_citations';
import { editBindings, watchWritingInput, type CitationBinding, type SourceTransfer } from './writing_ranges';

type Format = AppState['publishFormat'];
const extensions = { typst: 'typ', latex: 'tex', pandoc: 'md', docx: 'docx' } as const;
const formats = { typst: 'Typst', pandoc: 'Pandoc', latex: 'LaTeX', docx: 'Word' } as const;
const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const numeric = () => state.cslStyle === 'ieee' || state.cslStyle === 'nature';

// A catalog refresh can reuse the same paper objects and update their metadata in place.
function bibliographyVersion(docs: AppState['docs']) {
  return JSON.stringify(docs.map((d) => [d.id, d.citekey, d.modified_at_ms, d.title, d.authors_display,
    d.year, d.venue, d.doi, d.csl, d.tags, d.abstract_text]));
}

// InCite uses a library sample. Never substitute it for the manuscript's own references,
// or re-mount the editor when the background read completes.
let bibliographyRequest = 0;
let sampleVersion = '';
function currentSample() {
  return JSON.stringify([state.activeLibraryId, state.cslStyle, bibliographyVersion(state.docs.slice(0, 10))]);
}

export async function refreshRustCslBibliography() {
  const request = ++bibliographyRequest;
  const { docs, activeLibraryId: libraryId } = state;
  const version = currentSample();
  if (sampleVersion !== version) state.rustCslBibLines = [];
  if (!isTauriRuntime() || !docs.length) return;
  const res = await invokeDesktop<[string[], string[]]>('render_library_csl_preview', {
    libraryId, citekeys: docs.slice(0, 10).map((d) => d.citekey), numeric: numeric(),
  });
  if (res && request === bibliographyRequest && state.docs === docs && version === currentSample()) {
    state.rustCslBibLines = res[1];
    sampleVersion = version;
  }
}

function draft() {
  const { activeLibraryId, docs, cslStyle, manuscriptTitle, manuscriptAuthor, manuscriptBody } = state;
  return { activeLibraryId, docs, cslStyle, manuscriptTitle, manuscriptAuthor, manuscriptBody };
}
type Draft = ReturnType<typeof draft>;

function unchanged(before: Draft) {
  return state.activeLibraryId === before.activeLibraryId && state.docs === before.docs &&
    state.cslStyle === before.cslStyle && state.manuscriptTitle === before.manuscriptTitle &&
    state.manuscriptAuthor === before.manuscriptAuthor && state.manuscriptBody === before.manuscriptBody;
}

function typstText(text: string) {
  return text.replace(/[\\$#@*_<>[\]`~]/g, (c) => '\\' + c);
}

// Ignore comments and raw examples when deciding whether a draft already
// supplies a bibliography. Keep the original manuscript intact for export.
function typstReferences(body: string) {
  // Indentation and smart quotes do not protect references in Typst markup.
  const pieces: string[] = [];
  let cursor = 0, i = 0;
  while (i < body.length) {
    const start = i;
    if (body[i] === '\\') i += 2;
    else if (body[i] === '`') {
      while (body[i] === '`') i++;
      const end = body.indexOf(body.slice(start, i), i);
      i = end < 0 ? body.length : end + i - start;
    } else if (body.startsWith('//', i) && body[i - 1] !== ':') {
      while (i < body.length && body[i] !== '\n' && body[i] !== '\r') i++;
    } else if (body.startsWith('/*', i)) {
      let depth = 1;
      i += 2;
      while (depth && i < body.length) {
        if (body.startsWith('/*', i)) { depth++; i += 2; }
        else if (body.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
    } else { i++; continue; }
    pieces.push(body.slice(cursor, start));
    cursor = i;
  }
  const markup = [...pieces, body.slice(cursor)].join(' ');
  const keys = new Set<string>();
  for (const match of markup.matchAll(/(?<![\p{L}\p{N}_])@([\p{L}\p{N}_:.-]+)/gu)) {
    keys.add(match[1].replace(/[.:]+$/, ''));
  }
  return { keys, supplied: /#bibliography\s*\(/.test(markup), full: /#(?:bibliography|cite)\s*\(|library\.bib/.test(markup) };
}

// Keep picker selections with the in-memory manuscript across dock redraws and
// catalog replacements. Use Writer's range tracking so deleting one occurrence
// does not release another occurrence of the same key.
const selections = new Map<string, { body: string; pins: CitationBinding[] }>();
function selectedPapers(event?: Event, transfer?: SourceTransfer) {
  const { activeLibraryId: libraryId, manuscriptBody: body } = state;
  const prior = selections.get(libraryId);
  if (!transfer && (!prior || prior.body === body)) return prior?.pins;
  const pins = editBindings(prior?.body ?? '', body, prior?.pins, event, transfer);
  // Writer can return only the prefix before a period when a whole passage
  // moves. Restore a Publisher key only if its complete spelling survived.
  if (prior && !transfer && pins) {
    for (const [i, pin] of pins.entries()) {
      if (!pin.docId || pin.libraryId !== libraryId || body[pin.start + pin.text.length] !== '.') continue;
      const full = /^@[\p{L}\p{N}_:.-]+/u.exec(body.slice(pin.start))?.[0].replace(/[.:]+$/, '');
      if (!full?.startsWith(pin.text + '.')) continue;
      const samePaper = prior.pins.some((p) => p.libraryId === libraryId && p.docId === pin.docId && p.text === full);
      pins[i] = { ...pin, text: full, docId: samePaper ? pin.docId : null };
    }
  }
  if (pins?.length) selections.set(libraryId, { body, pins });
  else selections.delete(libraryId);
  return pins;
}

// Both the compiler and the native save dialog may outlive an in-place catalog edit.
function checkReferences({ docs }: Draft, { keys, full }: ReturnType<typeof typstReferences>) {
  const references = () => full ? bibliographyVersion(docs) :
    keys.size ? bibliographyVersion(docs.filter((d) => keys.has(d.citekey))) : '';
  const version = references();
  return () => references() === version;
}

function typstSource(d: Draft, { keys, supplied } = typstReferences(d.manuscriptBody)) {
  const body = d.manuscriptBody;
  // The desktop compiler supplies library.bib as a virtual file. Leave a user's
  // own bibliography alone, and don't add one for a link to a Typst label.
  const bibliography = keys.size > 0 && !supplied && d.docs.some((doc) => keys.has(doc.citekey));
  const style = d.cslStyle === 'chicago' ? 'chicago-author-date' : d.cslStyle;
  return `#set page(paper: "a4", margin: 2.2cm)
#set text(size: 11pt)
#set heading(numbering: "1.1")

#align(center)[
  #text(size: 17pt, weight: "bold")[${typstText(d.manuscriptTitle)}]
  #v(0.4em)
  #text(size: 11pt)[${typstText(d.manuscriptAuthor)}]
]

${body}
${bibliography ? `\n#bibliography("library.bib", style: "${style}")\n` : ''}`;
}

// Use the writer's token boundaries so email, quoted examples, code and already
// bracketed markers survive conversion. Leave more complex syntax for its author.
function convertMarkers(text: string, latex = false) {
  let body = '', cursor = 0;
  const prose = (fragment: string) => latex ? latexText(fragment) : fragment;
  // Mask periods only in simple clusters. This lets Writer recognize a single
  // group while keeping exact offsets for the original Publisher spellings.
  const syntax = text.replace(/\[[ \t]*@[\w:.-]+(?:[ \t]*[,;][ \t]*@[\w:.-]+)*[ \t]*\]/g,
    (cluster) => cluster.replaceAll('.', '_'));
  for (const part of writingCitationGroups(syntax)) {
    if (part.locator || !part.citations?.length ||
        part.citations.some((c) => !/^[\w:.-]+$/.test(c.key))) continue;
    if (!latex && !part.text.startsWith('@')) continue;
    body += prose(text.slice(cursor, part.start)) + (latex
      ? `\\cite{${part.citations.map((c) => text.slice(c.start + 1, c.end)).join(',')}}` : `[${part.text}]`);
    cursor = part.end;
  }
  return body + prose(text.slice(cursor));
}

function latexText(value: string) {
  return value.replace(/[\\{}%#&_$^~]/g, (c) => {
    if (c === '\\') return '\\textbackslash{}';
    if (c === '~') return '\\textasciitilde{}';
    if (c === '^') return '\\textasciicircum{}';
    return '\\' + c;
  });
}

function textSource(d: Draft, format: Exclude<Format, 'docx'>) {
  if (format === 'typst') return typstSource(d);
  const { manuscriptTitle: title, manuscriptAuthor: author, manuscriptBody, cslStyle } = d;
  if (format === 'pandoc') {
    const body = convertMarkers(manuscriptBody).replace(/^= (.+)$/gm, '## $1');
    return `---\ntitle: ${JSON.stringify(title)}\nauthor: ${JSON.stringify(author)}\nbibliography: library.bib\ncsl: ${cslStyle}.csl\n---\n\n${body}`;
  }
  const body = convertMarkers(manuscriptBody, true).replace(/^= (.+)$/gm, '\\section{$1}');
  return `\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[backend=biber,style=${cslStyle === 'chicago' ? 'chicago-authordate' : cslStyle}]{biblatex}
\\addbibresource{library.bib}
\\title{${latexText(title)}}
\\author{${latexText(author)}}
\\begin{document}
\\maketitle

${body}

\\printbibliography
\\end{document}`;
}

function wordFile(d: Draft) {
  const blocks: WordBlockDto[] = [];
  if (d.manuscriptAuthor) blocks.push({ kind: 'paragraph', text: d.manuscriptAuthor, italic: true });
  for (const text of convertMarkers(d.manuscriptBody).split('\n')) {
    const heading = /^(={1,9}) (.+)$/.exec(text);
    blocks.push(heading ? { kind: 'heading', level: heading[1].length, text: heading[2] } : { kind: 'paragraph', text });
  }
  // A separate file with editable markers. Never load or change the open Quick Word draft.
  return buildQuickWordFile({ title: d.manuscriptTitle, blocks });
}

interface Compilation { input: Draft; pending: boolean; current: () => boolean }
// A request object distinguishes repeated compiles, including edit → undo while one
// is pending. A replacement library snapshot also invalidates the virtual bibliography.
const compilations = new WeakMap<AppState['docs'], Compilation>();

function invalidate() {
  compilations.delete(state.docs);
  state.compiledTypst = null;
  state.typstCompileError = null;
}

function currentCompilation() {
  const run = compilations.get(state.docs);
  if (run?.current()) return run;
  invalidate();
  return null;
}

async function compile(root: HTMLElement) {
  if (!isTauriRuntime() || currentCompilation()?.pending) return;
  invalidate();
  state.publishFormat = 'typst';
  const input = draft();
  const { docs, activeLibraryId: libraryId, manuscriptBody } = input;
  const references = typstReferences(manuscriptBody);
  const referencesMatch = checkReferences(input, references);
  const run = { input, pending: true, current: () => unchanged(input) && referencesMatch() };
  compilations.set(docs, run);
  root.dataset.source = 'false';
  paintPreview(root);
  const result = await desktopStep<CompiledTypstResult>('compile_typst_manuscript', {
    libraryId, typstSource: typstSource(input, references),
  }, 'compile the manuscript', (message) => {
    if (compilations.get(docs) === run && run.current()) setToast(message);
  });
  if (compilations.get(docs) !== run) return;
  run.pending = false;
  if (!run.current()) {
    compilations.delete(docs);
  } else if (!result.ok) {
    state.typstCompileError = result.error;
  } else if (!result.value?.pdf_base64 || !result.value.svg_pages?.length ||
      result.value.page_count !== result.value.svg_pages.length) {
    state.typstCompileError = 'The compiler did not return a complete set of pages and a PDF.';
  } else {
    state.compiledTypst = result.value;
  }
  // A dock redraw may have replaced the panel while the compiler was running.
  const active = document.getElementById('pub-workspace');
  if (active?.dataset.library === libraryId && libraryId === state.activeLibraryId) paintPreview(active);
}

async function exportPdf(root: HTMLElement) {
  const run = currentCompilation();
  const compiled = state.compiledTypst;
  if (!run || run.pending || !compiled) {
    paintPreview(root);
    return setToast('The draft or library changed. Compile again before exporting the PDF.');
  }
  if (!isTauriRuntime()) return;
  const outputPath = await pickNativeSavePath({
    title: 'Save compiled Typst PDF', defaultPath: 'manuscript.pdf', extensions: ['pdf'], onError: setToast,
  });
  if (!outputPath) return;
  if (state.activeLibraryId !== run.input.activeLibraryId ||
      currentCompilation() !== run || state.compiledTypst !== compiled) {
    if (root.isConnected && state.activeLibraryId === run.input.activeLibraryId) paintPreview(root);
    return setToast('The draft or library changed. Compile again before exporting the PDF.');
  }
  const written = await desktopStep<number>('write_base64_file',
    { outputPath, bytesBase64: compiled.pdf_base64 }, 'save the PDF', setToast);
  if (written.ok) setToast(`Saved PDF to ${outputPath}`);
}

async function saveManuscript() {
  const input = draft();
  const format = state.publishFormat;
  const extension = extensions[format];
  const defaultPath = `manuscript.${extension}`;
  try {
    const file = format === 'docx' ? wordFile(input) : textSource(input, format);
    if (!isTauriRuntime()) {
      if (typeof file === 'string') triggerBrowserDownload(defaultPath, new TextEncoder().encode(file), 'text/plain');
      else triggerBrowserDownload(defaultPath, file, docxType);
      return setToast(`Prepared ${defaultPath} for download.`);
    }
    const referencesMatch = checkReferences(input, typstReferences(input.manuscriptBody));
    const outputPath = await pickNativeSavePath({
      title: `Save ${formats[format]} manuscript`, defaultPath, extensions: [extension], onError: setToast,
    });
    if (!outputPath) return;
    if (!unchanged(input) || format !== state.publishFormat || !referencesMatch()) {
      return setToast('The manuscript, library or format changed. Review it and save again.');
    }
    const result = typeof file === 'string'
      ? await desktopStep<number>('write_text_file', { outputPath, content: file }, 'save the source', setToast)
      : await desktopStep<number>('write_base64_file',
          { outputPath, bytesBase64: bytesToBase64(file) }, 'save the Word document', setToast);
    if (result.ok) setToast(`Saved manuscript to ${outputPath}`);
  } catch (error) {
    setToast(`Could not save ${defaultPath}. ${String(error)}`);
  }
}

async function formatDocx() {
  const ready = () => state.nativeCatalogLoad !== 'loading' && state.nativeCatalogLoad !== 'error';
  if (!ready()) return setToast('Finish loading the library before formatting the Word bibliography.');
  const { docs, activeLibraryId: libraryId, cslStyle } = state;
  const citekeys = docs.map((doc) => doc.citekey);
  const docIds = docs.map((doc) => doc.id);
  const current = () => ready() && docs === state.docs && libraryId === state.activeLibraryId && cslStyle === state.cslStyle &&
    docs.length === citekeys.length && docs.every((d, i) => d.citekey === citekeys[i] && d.id === docIds[i]);
  const picked = await pickNativeFiles({ title: 'Select a Word manuscript', extensions: ['docx'], onError: setToast });
  if (!picked?.length) return;
  if (!current()) return setToast('The library or style changed. Choose the Word file again.');
  const outputPath = await pickNativeSavePath({
    title: 'Save a formatted Word copy', defaultPath: 'formatted-manuscript.docx', extensions: ['docx'], onError: setToast,
  });
  if (!outputPath) return;
  if (!current()) {
    return setToast('The library or style changed. Choose the Word file again.');
  }
  const normalize = (path: string) => path.replaceAll('\\', '/').toLowerCase();
  if (normalize(picked[0]) === normalize(outputPath)) return setToast('Choose a different filename to keep the original Word file.');
  const count = await desktopStep<number>('format_docx_file',
    { libraryId, inputPath: picked[0], outputPath, citekeys, docIds, numeric: numeric() }, 'format the Word file', setToast);
  if (count.ok) setToast(`Formatted ${count.value} citations and added the library bibliography to ${outputPath}`);
}

function draftPreview(d: Draft, word: boolean) {
  const text = word ? convertMarkers(d.manuscriptBody) : d.manuscriptBody;
  return html`<article class="pub-reading">
    ${d.manuscriptTitle && html`<h3>${d.manuscriptTitle}</h3>`}
    ${d.manuscriptAuthor && html`<p class="pub-byline">${d.manuscriptAuthor}</p>`}
    ${text.split('\n').map((line) => {
      const heading = /^(={1,9}) (.+)$/.exec(line);
      if (heading) return html`<h4>${heading[2]}</h4>`;
      return line && html`<p>${line}</p>`;
    })}
  </article>`;
}

function showCompiledPages(output: HTMLElement, compiled: CompiledTypstResult) {
  // Treat each SVG as an image, never as part of the application DOM. A page
  // can contain arbitrary manuscript text or URLs, even from a trusted compiler.
  setHtml(output, html`<div class="typst-svg-stack">
    ${compiled.svg_pages.map((_, index) => html`<div class="typst-svg-page">
      <img alt="Compiled manuscript page ${index + 1} of ${compiled.page_count}" draggable="false" />
    </div>`)}
  </div>`);
  output.querySelectorAll('img').forEach((img, index) => {
    const url = URL.createObjectURL(new Blob([compiled.svg_pages[index]], { type: 'image/svg+xml' }));
    const release = () => URL.revokeObjectURL(url);
    img.addEventListener('load', release, { once: true });
    img.addEventListener('error', () => {
      release();
      img.alt = `Could not display page ${index + 1}. Open the exported PDF to check it.`;
    }, { once: true });
    img.src = safeUrl(url, true);
  });
}

function paintPreview(root: HTMLElement) {
  const run = currentCompilation();
  const format = state.publishFormat;
  const typst = format === 'typst';
  const compiled = typst ? state.compiledTypst : null;
  const error = typst ? state.typstCompileError : null;
  const word = format === 'docx';
  const source = root.dataset.source === 'true' && !word;
  const toggle = root.querySelector<HTMLButtonElement>('#pub-toggle')!;
  toggle.hidden = word;
  toggle.textContent = source ? 'Show preview' : 'Show source';
  root.querySelector<HTMLSelectElement>('#pub-format-select')!.value = format;
  root.querySelector('#btn-save-pub-file')!.textContent = word ? 'Save DOCX' : 'Save source';
  const compileButton = root.querySelector<HTMLButtonElement>('#btn-compile-typst');
  if (compileButton) {
    root.querySelector('#pub-docx-mode')!.textContent = numeric() ? 'numeric' : 'author–date';
    // Keep keyboard focus on the button during the native call.
    compileButton.setAttribute('aria-disabled', String(!!run?.pending));
    root.querySelector<HTMLElement>('#btn-export-typst-pdf')!.hidden = !compiled;
  }
  const count = state.manuscriptBody.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  root.querySelector('#pub-count')!.textContent = `${count.toLocaleString()} ${count === 1 ? 'word' : 'words'}`;
  const heading = source ? `${formats[format]} source` : compiled ? 'Compiled pages' : 'Draft preview';
  root.querySelector('#pub-heading')!.textContent = heading;
  const status = root.querySelector<HTMLElement>('#pub-status')!;
  let message = source ? `Source for manuscript.${extensions[format]}` :
    word ? 'Word keeps citation markers editable.' : 'Text and headings only.';
  if (run?.pending) message = 'Compiling Typst pages and PDF…';
  if (compiled) {
    const pages = compiled.page_count;
    message = `PDF ready · ${pages} ${pages === 1 ? 'page' : 'pages'}`;
    if (compiled.warnings?.length) message += `\nCompiler warnings\n${compiled.warnings.join('\n')}`;
  }
  if (error) message = `Typst could not compile this draft.\n${error}`;
  status.classList.toggle('pub-error', !!error);
  if (status.textContent !== message) status.textContent = message;
  const output = root.querySelector<HTMLElement>('#pub-output')!;
  if (source) {
    setHtml(output, html`<pre class="pub-source">${textSource(draft(), format)}</pre>`);
  } else if (compiled) {
    showCompiledPages(output, compiled);
  } else {
    setHtml(output, draftPreview(draft(), word));
  }
}

export function renderPublishView(container: HTMLElement) {
  const libraryId = state.activeLibraryId;
  const desktop = isTauriRuntime();
  setHtml(container, html`
    <section class="pub-workspace" id="pub-workspace" data-library="${libraryId}" aria-labelledby="pub-title">
      <header class="workspace-header pub-toolbar">
        <div>
          <h1 class="workspace-title" id="pub-title">Write and publish</h1>
          <p>Save a copy before closing Folio.</p>
        </div>
        <div class="pub-actions">
          <label>File format
            <select id="pub-format-select" class="select-ctrl">
              ${(Object.keys(formats) as Format[]).map((f) =>
                html`<option value="${f}">${formats[f]} (.${extensions[f]})</option>`)}
            </select>
          </label>
          <label>Citation style
            <select id="csl-select" class="select-ctrl">
              <option value="apa">APA 7th</option>
              <option value="ieee">IEEE</option>
              <option value="chicago">Chicago</option>
              <option value="nature">Nature</option>
            </select>
          </label>
          <button type="button" class="btn btn-primary" id="btn-save-pub-file">Save source</button>
        </div>
      </header>

      <div class="pub-desk">
        <section class="pub-sheet pub-edit" aria-labelledby="pub-manuscript">
          <header class="pub-strip">
            <h2 id="pub-manuscript">Manuscript</h2>
            <span id="pub-count"></span>
          </header>
          <div class="pub-fields">
            <label class="pub-wide">Title
              <input id="pub-title-input" value="${state.manuscriptTitle}" />
            </label>
            <label>Author
              <input id="pub-author-input" value="${state.manuscriptAuthor}" />
            </label>
            <label>Insert citation
              <select id="pub-cite-picker" class="select-ctrl"></select>
            </label>
          </div>
          <label for="typst-editor">Typst editor</label>
          <textarea id="typst-editor" spellcheck="false"></textarea>
          <footer class="pub-extra">
            <button type="button" class="btn" id="btn-gen-ann-rep">Annotation report</button>
            ${desktop ? html`
              <button type="button" class="btn" id="btn-format-docx">Format DOCX…</button>
              <span>Format DOCX replaces [@key] markers with <span id="pub-docx-mode"></span> citations and adds the library bibliography to a copy.</span>
            ` : html`<span>Use Folio desktop to compile a PDF or format citations in an existing DOCX.</span>`}
          </footer>
        </section>
        <section class="pub-sheet pub-preview" aria-labelledby="pub-heading">
          <header class="pub-strip">
            <h2 id="pub-heading">Draft preview</h2>
            <div class="pub-actions">
              <button type="button" id="pub-toggle" class="btn" aria-controls="pub-output">Show source</button>
              ${desktop && html`
                <button type="button" class="btn" id="btn-compile-typst">Compile Typst</button>
                <button type="button" class="btn btn-primary" id="btn-export-typst-pdf" hidden>Export PDF</button>
              `}
            </div>
          </header>
          <p id="pub-status" role="status"></p>
          <div id="pub-output" role="region" tabindex="0" aria-labelledby="pub-heading"></div>
        </section>
      </div>
    </section>
  `);

  const root = container.querySelector<HTMLElement>('#pub-workspace')!;
  const title = root.querySelector<HTMLInputElement>('#pub-title-input')!;
  const author = root.querySelector<HTMLInputElement>('#pub-author-input')!;
  const editor = root.querySelector<HTMLTextAreaElement>('#typst-editor')!;
  const picker = root.querySelector<HTMLSelectElement>('#pub-cite-picker')!;
  const format = root.querySelector<HTMLSelectElement>('#pub-format-select')!;
  const style = root.querySelector<HTMLSelectElement>('#csl-select')!;
  editor.value = state.manuscriptBody;
  style.value = state.cslStyle;
  let papers = state.docs;
  const options = new Map<string, string>();
  function fillPicker() {
    papers = state.docs;
    options.clear();
    const lookup = buildCitationKeyLookup(papers);
    const choices = papers.filter((doc) => /^\w[\w:.-]*$/.test(doc.citekey) &&
      !/[.:]$/.test(doc.citekey) && lookup(doc.citekey).doc === doc);
    for (const doc of choices) options.set(doc.citekey, doc.id);
    setHtml(picker, html`
      <option value="">${choices.length ? 'Choose a paper…' : 'No unique citation keys'}</option>
      ${choices.map((doc) => html`<option value="${doc.citekey}">@${doc.citekey} — ${doc.title}</option>`)}
    `);
  }
  fillPicker();
  paintPreview(root);

  // A same-library catalog refresh can finish without redrawing this dock group.
  // Keep draft inputs usable, refresh paper choices, and verify the chosen ID at insertion.
  const current = () => root.isConnected && state.activeLibraryId === libraryId;
  function readyToExport() {
    if (!current()) return false;
    const pins = selectedPapers();
    if (!pins?.length) return true;
    const lookup = buildCitationKeyLookup(state.docs);
    for (const pin of pins) {
      const key = pin.text.slice(1);
      const doc = lookup(key).doc;
      if (doc && doc.id === pin.docId && doc.citekey === key) continue;
      invalidate();
      fillPicker();
      paintPreview(root);
      const message = `${pin.text} no longer identifies the selected paper. Delete this marker and choose the paper again under Insert citation.`;
      root.querySelector('#pub-status')!.textContent = message;
      setToast(message);
      return false;
    }
    return true;
  }
  root.addEventListener('focusin', () => {
    if (!current()) return;
    if (papers !== state.docs || editor.value !== state.manuscriptBody || style.value !== state.cslStyle) {
      if (papers !== state.docs) fillPicker();
      if (editor.value !== state.manuscriptBody) editor.value = state.manuscriptBody;
      style.value = state.cslStyle;
      paintPreview(root);
    }
  });
  function edited() {
    invalidate();
    paintPreview(root);
  }
  title.addEventListener('input', () => {
    if (!current()) return;
    state.manuscriptTitle = title.value;
    edited();
  });
  author.addEventListener('input', () => {
    if (!current()) return;
    state.manuscriptAuthor = author.value;
    edited();
  });
  watchWritingInput(editor);
  editor.addEventListener('input', (event) => {
    if (!current()) return;
    state.manuscriptBody = editor.value;
    selectedPapers(event);
    edited();
  });
  picker.addEventListener('change', () => {
    const key = picker.value;
    picker.value = '';
    if (!key || !current()) return;
    const doc = buildCitationKeyLookup(state.docs)(key).doc;
    if (!doc || options.get(key) !== doc.id || doc.citekey !== key || editor.value !== state.manuscriptBody) {
      fillPicker();
      return setToast('The paper or draft changed. Review it and choose a citation again.');
    }
    // Insert after a selection so choosing a citation never deletes a passage.
    const at = editor.selectionEnd;
    const left = at && !/[\s([{]/.test(editor.value[at - 1]) ? ' ' : '';
    const right = /[\p{L}\p{N}_@]/u.test(editor.value[at] ?? '') ? ' ' : '';
    selectedPapers();
    const replacement = `${left}@${key}${right}`;
    editor.setRangeText(replacement, at, at, 'end');
    state.manuscriptBody = editor.value;
    selectedPapers(undefined, {
      edit: { start: at, end: at, replacement },
      captured: [],
      bindings: [{ start: left.length, text: `@${key}`, libraryId, docId: doc.id }],
    });
    edited();
    editor.focus();
  });
  format.addEventListener('change', () => {
    if (!current()) return;
    state.publishFormat = format.value as Format;
    root.dataset.source = String(format.value !== 'docx');
    paintPreview(root);
  });
  style.addEventListener('change', () => {
    if (!current()) return;
    state.cslStyle = style.value as AppState['cslStyle'];
    edited();
    void refreshRustCslBibliography();
  });
  root.querySelector('#pub-toggle')!.addEventListener('click', () => {
    if (!current()) return;
    root.dataset.source = String(root.dataset.source !== 'true');
    paintPreview(root);
    root.querySelector('#pub-output')!.scrollTop = 0;
  });
  root.querySelector('#btn-compile-typst')?.addEventListener('click', () => readyToExport() && compile(root));
  root.querySelector('#btn-export-typst-pdf')?.addEventListener('click', () => readyToExport() && exportPdf(root));
  root.querySelector('#btn-save-pub-file')!.addEventListener('click', () => readyToExport() && saveManuscript());
  root.querySelector('#btn-format-docx')?.addEventListener('click', () => current() && formatDocx());
  root.querySelector('#btn-gen-ann-rep')!.addEventListener('click', () => current() && shell.handleGenerateAnnotationReport());
}

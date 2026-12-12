// A project draft lives in Research Studio. Writer and Notes receive a copy only on request.
import type { DocRecord } from './bridge';
import { pdfSourceAvailable } from './pdf_file_details';
import { copyTextReporting } from './copy_text';
import { downloadBlobFile } from './home_pro_util';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { isSampleDoc } from './sample_library';
import { writingInlineParts } from './writing_citations';
import { bindingIndex, bindCitations, matchesBinding } from './writing_bindings';
import { editBindings, type CitationBinding, type SourceTransfer, editCaptures, portableMarkdown, sliceCaptures, verifiedCaptures, watchWritingInput, type TextRange } from './writing_ranges';
import {
  STANCE_LABELS, analyzeDraft, argumentPlan, citationProblem, evidenceMarkdown, insertionText,
  isSourceExcerpt, keyCorrection, draftForNotes, sourceInsertionPoint, writingBlocks, writingCatalog, writingCitation,
  writingLocation, writingLocator,
  type DraftCitation, type WritingCatalog, type WritingEvidence,
} from './research_writing_core';

export interface ResearchWritingOptions {
  libraryId: string;
  projectId: string;
  title: string;
  question: string;
  draft: string;
  captured?: TextRange[];
  bindings?: CitationBinding[];
  wordTarget: number;
  docs: DocRecord[];
  paperIds: string[];
  evidence: WritingEvidence[];
  savePending?: boolean;
  onSave: (draft: string, wordTarget: number, captured?: TextRange[], bindings?: CitationBinding[]) => Promise<boolean>;
  onWriter: (markdown: string, captured?: TextRange[], bindings?: CitationBinding[]) => void;
  onNote: (markdown: string, captured?: TextRange[], bindings?: CitationBinding[]) => void;
  onOpen: (docId: string, page?: number, quote?: string, pdfId?: string) => void;
  onEvidence: () => void;
  onIdeas?: () => void;
  onToast: (message: string) => void;
}

type Rail = 'evidence' | 'references' | 'outline';
type Review = ReturnType<typeof analyzeDraft>;
const PAGE_SIZE = 20;

// Keep one programmatic edit per library/project for this session. A remount loses
// the textarea's native undo stack, and setRangeText does not create an undo item.
interface WritingEdit {
  before: string;
  after: string;
  beforeCaptured?: TextRange[];
  afterCaptured?: TextRange[];
  beforeBindings?: CitationBinding[];
  afterBindings?: CitationBinding[];
  label: 'insertion' | 'repair' | 'plan';
  start: number;
  end: number;
  scrollTop: number;
}
const projectEdits = new Map<string, WritingEdit>();

function sampleLabel(id: string): string {
  return isSampleDoc(id) ? ' · Sample library' : '';
}

function countLabel(n: number, what: string): string {
  return `${n.toLocaleString()} ${what}${n === 1 ? '' : 's'}`;
}

// A deliberately small, network-free preview. HTML, image URLs and other external markup
// are text. Only a citation that maps to a single local record gets a working source button.
function previewLine(line: string, catalog: WritingCatalog, captured: TextRange[], atBlock: number,
  bindings: Map<number, CitationBinding>): SafeHtml {
  const parts = writingInlineParts(line, 0, captured);
  const markup = parts.map((part, index) => {
    let value = part.kind === 'code' ? html`<code>${part.text}</code>`
      : html`${part.kind === 'math' ? line.slice(part.start, part.end) : part.text}`;
    if (part.citations?.length) {
      const pieces: (SafeHtml | string)[] = [];
      let start = part.start;
      for (const cite of part.citations) {
        const doc = cite.supported && catalog.resolve(cite.key);
        const binding = bindings.get(atBlock + cite.start);
        if (!doc || binding && !matchesBinding(binding, cite.key, doc, catalog.libraryId)) continue;
        const single = part.text === `[@${cite.key}]`;
        const at = single ? part.start : cite.start;
        const end = single ? part.end : cite.end;
        const next = parts[index + 1];
        const locator = single && next?.kind === 'text' && next.start === end
          ? writingLocator(next.text, doc) : null;
        const page = locator?.page ?? '';
        if (locator) next.text = next.text.slice(locator.length);
        const label = line.slice(at, end) + (locator ? ` (${locator.label})` : '');
        const pdfId = binding?.page === page ? binding.pdfId : undefined;
        if (locator && !pdfSourceAvailable(doc, { page: locator.page, pdfId })) {
          pieces.push(line.slice(start, at), html`<span class="rs-writing-problem">${label} · Original PDF unavailable</span>`);
          start = end;
          continue;
        }
        pieces.push(line.slice(start, at), html`<button type="button" class="rs-writing-citation" data-rw-open="${doc.id}"
          data-rw-page="${page}" data-rw-pdf="${pdfId ?? ''}" aria-label="${label} · ${doc.title}${sampleLabel(doc.id)}"
          title="Open ${doc.title}${sampleLabel(doc.id)}">${label}</button>`);
        start = end;
      }
      pieces.push(line.slice(start, part.end));
      value = html`${pieces}`;
    }
    if (part.bold) return html`<strong>${value}</strong>`;
    if (part.italic) return html`<em>${value}</em>`;
    return value;
  });
  return html`${markup}`;
}

export function renderWritingPreview(markdown: string, catalog: WritingCatalog, captured?: TextRange[], bindings?: CitationBinding[]): SafeHtml {
  const byStart = bindingIndex(bindings);
  const protectedText = verifiedCaptures(markdown, captured);
  const content: SafeHtml[] = [];
  let list: SafeHtml[] = [];
  const closeList = () => {
    if (list.length) content.push(html`<ul>${list}</ul>`);
    list = [];
  };
  for (const block of writingBlocks(markdown, protectedText)) {
    if (block.kind !== 'item') closeList();
    if (block.kind === 'code') {
      content.push(html`<pre><code>${block.text}</code></pre>`);
      continue;
    }
    const spans = sliceCaptures(protectedText, block.start, block.start + block.text.length);
    const line = previewLine(block.text, catalog, spans, block.start, byStart);
    if (block.kind === 'heading') content.push(html`<h3>${line}</h3>`);
    else if (block.kind === 'item') list.push(html`<li>${line}</li>`);
    else if (block.kind === 'quote') content.push(html`<blockquote>${line}</blockquote>`);
    else content.push(html`<p>${line}</p>`);
  }
  closeList();
  return html`${content}`;
}

function navigation(): SafeHtml {
  return html`<div class="rs-writing-switch" role="group" aria-label="Draft tools">
    <button type="button" class="rs-button" data-rw-rail="evidence" aria-pressed="true">Evidence</button>
    <button type="button" class="rs-button" data-rw-rail="references" aria-pressed="false">References</button>
    <button type="button" class="rs-button" data-rw-rail="outline" aria-pressed="false">Outline</button>
  </div>`;
}

function editorHtml(opts: ResearchWritingOptions): SafeHtml {
  return html`<section class="rs-writing" aria-label="Project writing">
    <div class="rs-writing-grid">
      <div class="rs-writing-sheet">
        <div class="rs-writing-tools">
          <div class="rs-writing-switch" role="group" aria-label="Draft view">
            <button class="rs-button" type="button" data-rw-edit aria-pressed="true">Draft</button>
            <button class="rs-button" type="button" data-rw-preview aria-pressed="false">Preview</button>
          </div>
          <button class="rs-button" type="button" data-rw-focus aria-pressed="false" title="Hide the side panel while writing">
            ${icon('fullscreen', 15)} Focus
          </button>
          <button class="rs-button" type="button" data-rw-undo hidden>Undo insertion</button>
          <div class="rs-writing-save">
            <span data-rw-save role="status"></span>
            <button class="rs-button" type="button" data-rw-retry hidden>Retry save</button>
          </div>
        </div>
        <div class="rs-writing-contact">
          <div class="rs-writing-goal">
            <strong data-rw-words></strong>
            <label>Target <input type="number" data-rw-target aria-label="Word target" value="${opts.wordTarget}"
              min="1" max="1000000" step="1" required /></label>
            <progress data-rw-progress aria-label="Draft word progress"></progress>
          </div>
          <span data-rw-totals></span>
          <button class="rs-button rs-writing-check" type="button" data-rw-issues hidden></button>
        </div>
        <div class="rs-writing-content">
          <textarea class="rs-writing-editor" aria-label="Project draft" spellcheck="true"
            placeholder="Start with your argument, or insert a passage from your evidence."></textarea>
          <article class="rs-writing-preview" aria-label="Markdown preview" tabindex="0" hidden></article>
        </div>
        <div class="rs-writing-actions">
          <button type="button" class="rs-button" data-rw-copy>${icon('copy', 15)} Copy</button>
          <button type="button" class="rs-button" data-rw-download>${icon('export', 15)} Download .md</button>
          <button type="button" class="rs-button" data-rw-note>${icon('notes', 15)} Save to Notes</button>
          <button type="button" class="rs-button is-primary" data-rw-writer>${icon('word', 15)} Send to Writer</button>
        </div>
        <div class="rs-writing-warning" data-rw-warning hidden>
          <p>Some citation keys need review. Writer may link the wrong source.</p>
          <button class="rs-button" type="button" data-rw-review>Review keys</button>
          <button class="rs-button" type="button" data-rw-continue>Send anyway</button>
        </div>
      </div>
      <aside class="rs-writing-rail" aria-label="Draft companion">
        ${navigation()}
        <div class="rs-writing-row rs-writing-repair" data-rw-repair hidden>
          <span data-rw-fixing></span>
          <button class="rs-button" type="button" data-rw-cancel>Cancel</button>
        </div>
        <input data-rw-search type="search" aria-label="Search project evidence" placeholder="Search evidence" />
        <div class="rs-writing-row rs-writing-filters" data-rw-filters hidden>
          <span data-rw-coverage></span>
          <label><input type="checkbox" data-rw-uncited> Uncited only</label>
        </div>
        <div class="rs-writing-results"></div>
      </aside>
    </div>
  </section>`;
}

function sourceButton(doc: DocRecord, page?: number, pdfId?: string): SafeHtml {
  const label = page ? `Open ${writingLocation(doc, page)}` : 'Open paper';
  return html`<button class="rs-button" type="button" data-rw-open="${doc.id}" data-rw-page="${page ?? ''}" data-rw-pdf="${pdfId ?? ''}"
    aria-label="${label} · ${doc.title || 'Untitled paper'}${sampleLabel(doc.id)}">${label}</button>`;
}

function evidenceCard(item: WritingEvidence, catalog: WritingCatalog): SafeHtml {
  const doc = catalog.byId.get(item.docId);
  const available = doc && pdfSourceAvailable(doc, item);
  const problem = citationProblem(doc, catalog);
  const excerpt = isSourceExcerpt(item.kind);
  const label = excerpt ? 'Insert excerpt' : 'Insert note';
  const origin = doc?.title || item.title || item.kind || 'Saved evidence';
  const location = writingLocation(doc, item.page, item.locator);
  return html`<li class="rs-writing-card">
    <div class="rs-writing-origin">${item.kind || 'Note'} · ${STANCE_LABELS[item.stance]}${sampleLabel(item.docId)}${item.checked === false ? ' · Needs checking' : ''}</div>
    ${item.claim && html`<strong>${item.claim}</strong>`}
    <p class="rs-writing-passage">${excerpt ? `“${item.text}”` : item.text}</p>
    ${item.interpretation.trim() && html`<p class="rs-writing-interpretation"><strong>My interpretation</strong> ${item.interpretation}</p>`}
    ${(doc || item.title) && html`<p class="rs-writing-source">${doc?.title || item.title}${!available && location ? ` · ${location}` : ''}</p>`}
    ${doc && !available && html`<p class="rs-writing-problem">Original PDF unavailable. Insertion keeps the recorded location as text.</p>`}
    ${problem && html`<p class="rs-writing-problem">${problem}. Check before citing.</p>`}
    <div class="rs-writing-row">
      <button class="rs-button" type="button" data-rw-insert="${item.id}"
        aria-label="${label} · ${origin}${location ? `, ${location}` : ''}${sampleLabel(item.docId)}">${label}</button>
      ${available && sourceButton(doc, item.page, item.pdfId)}
    </div>
  </li>`;
}

function referenceCard(doc: DocRecord, catalog: WritingCatalog, review: Review, repair?: DraftCitation): SafeHtml {
  const problem = citationProblem(doc, catalog);
  const mentions = review.mentions.get(doc.id)?.length ?? 0;
  const sample = sampleLabel(doc.id);
  return html`<li class="rs-writing-card">
    ${sample && html`<strong class="rs-writing-origin">Sample library</strong>`}
    <strong>${doc.title || 'Untitled paper'}</strong>
    <p class="rs-writing-source">${[doc.authors_display, doc.year].filter(Boolean).join(' · ')}</p>
    <div class="rs-writing-origin">${doc.citekey && `@${doc.citekey}`}</div>
    ${problem && html`<p class="rs-writing-problem">${problem}. Edit it in the library to cite this paper.</p>`}
    <div class="rs-writing-row">
      ${!problem && (repair
        ? html`<button class="rs-button is-primary" type="button" data-rw-replace="${doc.id}"
          aria-label="Replace key · @${repair.key} with @${doc.citekey}${sample}">Replace key</button>`
        : html`<button class="rs-button" type="button" data-rw-cite="${doc.id}"
          aria-label="Insert citation · @${doc.citekey}${sample}">Insert citation</button>`)}
      ${sourceButton(doc)}
      ${!repair && mentions > 0 && html`<button class="rs-button" type="button" data-rw-mention="${doc.id}"
        aria-label="Find in draft (${mentions}) · @${doc.citekey}${sample}" title="Go to the next citation of this paper">Find in draft (${mentions})</button>`}
    </div>
  </li>`;
}

function showMore(count: number, limit: number): SafeHtml {
  return html`${count > limit && html`<button class="rs-button" type="button" data-rw-more>Show more (${count - limit})</button>`}`;
}

function outlineHtml(review: Review, limit: number, canRepair: boolean): SafeHtml {
  return html`
    <div class="rs-writing-caption"><strong>Reverse outline</strong>
      <p>Read the opening sentences in order. Does each paragraph move the argument forward?</p>
    </div>
    ${review.issues.length > 0 && html`<div class="rs-writing-issues">
      <strong>Check citation keys</strong>
      ${review.issues.slice(0, limit).map((item, index) => html`<div class="rs-writing-key">
        <button type="button" class="rs-writing-jump" data-rw-issue="${index}">${item.issue} · @${item.key}</button>
        ${canRepair && html`<button type="button" class="rs-button" data-rw-fix="${index}" aria-label="Fix @${item.key}">Fix</button>`}
      </div>`)}
    </div>`}
    ${!review.paragraphs.length && html`<p class="rs-writing-hint">Your outline will appear as you write.</p>`}
    <ol class="rs-writing-list">
      ${review.paragraphs.slice(0, limit).map((p, index) => html`<li class="rs-writing-paragraph">
        ${p.heading && p.heading !== review.paragraphs[index - 1]?.heading && html`<strong>${p.heading}</strong>`}
        <button class="rs-writing-jump" type="button" data-rw-paragraph="${index}">
          <span>${index + 1}. ${p.lead}</span>
          <small>${countLabel(p.words, 'word')} · ${countLabel(p.sources, 'source')}${p.issues.length ? ' · Check keys' : ''}</small>
        </button>
        ${p.words >= 35 && !p.sources && !p.issues.length && html`<p class="rs-writing-hint">Would a source strengthen this paragraph?</p>`}
      </li>`)}
    </ol>
    ${showMore(Math.max(review.paragraphs.length, review.issues.length), limit)}
  `;
}

export function mountResearchWriting(host: HTMLElement, opts: ResearchWritingOptions): void {
  const catalog = writingCatalog(opts.docs, opts.libraryId);
  const evidenceById = new Map(opts.evidence.map((item) => [item.id, item]));
  const paperIds = new Set([...opts.paperIds, ...opts.evidence.map((item) => item.docId)]);
  const papers = [...paperIds].map((id) => catalog.byId.get(id)).filter((d): d is DocRecord => Boolean(d));
  const unavailable = paperIds.size - papers.length;
  const canRepair = papers.some((doc) => !citationProblem(doc, catalog));
  const hasQuery = (query: string, ...terms: string[]) => terms.some((term) => term.toLowerCase().includes(query));
  setHtml(host, editorHtml(opts));
  const root = host.querySelector<HTMLElement>('.rs-writing')!;
  const get = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-rw-${name}]`)!;
  const editor = root.querySelector<HTMLTextAreaElement>('.rs-writing-editor')!;
  const preview = root.querySelector<HTMLElement>('.rs-writing-preview')!;
  const rail = root.querySelector<HTMLElement>('.rs-writing-rail')!;
  const results = root.querySelector<HTMLElement>('.rs-writing-results')!;
  const search = get<HTMLInputElement>('search');
  const filters = get('filters');
  const uncited = get<HTMLInputElement>('uncited');
  const target = get<HTMLInputElement>('target');
  const progress = get<HTMLProgressElement>('progress');
  const issues = get<HTMLButtonElement>('issues');
  const warning = get('warning');
  const retry = get<HTMLButtonElement>('retry');
  const undo = get<HTMLButtonElement>('undo');
  const status = get('save');
  const outputs = root.querySelectorAll<HTMLButtonElement>('.rs-writing-actions button');
  let current: Rail = 'evidence';
  let limit = PAGE_SIZE;
  let wordTarget = opts.wordTarget;
  let timer: number | undefined;
  let plan = '';
  let repair: DraftCitation | undefined;
  let nativeEdit: WritingEdit | undefined;
  let pendingTransfer: SourceTransfer | undefined;
  let editCount = 0;
  editor.value = opts.draft;
  watchWritingInput(editor);
  let prior = editor.value;
  let captured = opts.captured && verifiedCaptures(prior, opts.captured);
  let bindings = bindCitations(prior, captured, opts.bindings, catalog);
  if (projectEdits.get(opts.projectId)?.after !== editor.value) projectEdits.delete(opts.projectId);
  let review = analyzeDraft(editor.value, catalog, captured, bindings);

  function undoableEdit() {
    const edit = projectEdits.get(opts.projectId);
    // Never restore over new typing, a different project, or a newer copy from another window.
    return edit?.after === editor.value && JSON.stringify(edit.afterCaptured) === JSON.stringify(captured) &&
      JSON.stringify(edit.afterBindings) === JSON.stringify(bindings) ? edit : undefined;
  }

  function updateUndo() {
    const edit = undoableEdit();
    undo.hidden = !edit;
    if (edit) undo.textContent = `Undo ${edit.label}`;
  }

  function undoEdit() {
    const edit = undoableEdit();
    if (!edit) return;
    projectEdits.delete(opts.projectId);
    nativeEdit = undefined;
    setPreview(false);
    editor.value = edit.before;
    prior = edit.before;
    captured = edit.beforeCaptured;
    bindings = edit.beforeBindings;
    editor.focus();
    editor.setSelectionRange(edit.start, edit.end);
    editor.scrollTop = edit.scrollTop;
    onEdit();
  }

  function updateSaveStatus(saved: boolean) {
    retry.hidden = saved;
    const message = saved ? 'Saved locally' : 'Draft not saved';
    if (status.textContent !== message) status.textContent = message;
    status.classList.toggle('rs-writing-problem', !saved);
  }

  let revision = 0;
  async function save() {
    const writing = ++revision;
    status.textContent = 'Saving…';
    const saved = await opts.onSave(editor.value, wordTarget, captured, bindings);
    if (writing === revision) updateSaveStatus(saved);
  }

  function showResults() {
    const query = search.value.trim().toLowerCase();
    get('repair').hidden = !repair;
    if (repair) get('fixing').textContent = `Choose a paper to replace @${repair.key} here.`;
    if (current === 'outline') {
      setHtml(results, outlineHtml(review, limit, canRepair));
      return;
    }
    if (current === 'references') {
      const cited = papers.filter((d) => review.citedIds.has(d.id)).length;
      get('coverage').textContent = `${cited} of ${papers.length} cited`;
      const matches = papers.filter((d) => (!uncited.checked || !review.citedIds.has(d.id))
        && hasQuery(query, d.title, d.authors_display, String(d.year ?? ''), `@${d.citekey}`));
      const message = !papers.length ? 'Add papers to this project to cite them here.'
        : !query && uncited.checked ? 'Every available project paper appears in this draft.' : 'No matching references.';
      setHtml(results, html`
        ${unavailable > 0 && html`<p class="rs-writing-hint">${countLabel(unavailable, 'paper')} unavailable in this library.</p>`}
        ${!matches.length && html`<p class="rs-writing-hint">${message}</p>`}
        <ul class="rs-writing-list">${matches.slice(0, limit).map((d) => referenceCard(d, catalog, review, repair))}</ul>
        ${showMore(matches.length, limit)}
      `);
      return;
    }
    const matches = opts.evidence.filter((item) => {
      const doc = catalog.byId.get(item.docId);
      return hasQuery(query, item.claim, item.text, item.interpretation, item.kind, item.stance, doc?.title || item.title || '', doc?.citekey ?? '');
    });
    setHtml(results, html`
      ${opts.evidence.length > 0 && html`<div class="rs-writing-row">
        <button type="button" class="rs-button" data-rw-plan>${icon('discourse', 15)} Plan an argument</button>
      </div>`}
      ${!matches.length && html`<p class="rs-writing-hint">${query ? 'No matching evidence.' : 'Collect passages or reading notes to build an argument here.'}</p>`}
      <ul class="rs-writing-list">${matches.slice(0, limit).map((item) => evidenceCard(item, catalog))}</ul>
      ${showMore(matches.length, limit)}
      <div class="rs-writing-row rs-writing-links">
        <button class="rs-button" type="button" data-rw-evidence>Open evidence</button>
        ${opts.onIdeas && html`<button class="rs-button" type="button" data-rw-ideas>Explore ideas</button>`}
      </div>
    `);
  }

  function selectRail(which: Rail) {
    if (timer !== undefined) analyze();
    if (which !== 'references') repair = undefined;
    current = which;
    limit = PAGE_SIZE;
    search.value = '';
    search.hidden = which === 'outline';
    filters.hidden = which !== 'references' || !papers.length;
    search.placeholder = which === 'references' ? 'Find a paper or @key' : 'Search evidence';
    search.setAttribute('aria-label', which === 'references' ? 'Search project references' : 'Search project evidence');
    for (const button of rail.querySelectorAll<HTMLButtonElement>('[data-rw-rail]')) {
      button.setAttribute('aria-pressed', String(button.dataset.rwRail === which));
    }
    showResults();
    results.scrollTop = 0;
  }

  function showRail(visible: boolean) {
    rail.hidden = !visible;
    root.classList.toggle('is-focused', !visible);
    const button = get<HTMLButtonElement>('focus');
    button.setAttribute('aria-pressed', String(!visible));
    button.title = visible ? 'Hide the side panel while writing' : 'Show the side panel';
    setHtml(button, html`${icon(visible ? 'fullscreen' : 'dock_right', 15)} ${visible ? 'Focus' : 'Show panel'}`);
  }

  function refreshCounts() {
    const n = review.issues.length;
    issues.textContent = `Check ${countLabel(n, 'key')}`;
    issues.hidden = !n;
    get('words').textContent = countLabel(review.words, 'word');
    get('totals').textContent = `${countLabel(review.paragraphs.length, 'paragraph')} · ${countLabel(review.citedIds.size, 'source')} cited`;
    progress.max = wordTarget;
    progress.value = Math.min(review.words, wordTarget);
    progress.setAttribute('aria-valuetext', `${review.words} of ${wordTarget} words`);
    if (current !== 'evidence') showResults();
  }

  function analyze() {
    window.clearTimeout(timer);
    timer = undefined;
    review = analyzeDraft(editor.value, catalog, captured, bindings);
    refreshCounts();
  }

  function onEdit(event?: Event) {
    if (prior !== editor.value || event || pendingTransfer) {
      const at = pendingTransfer?.edit;
      const transfer = at && editor.value === prior.slice(0, at.start) + at.replacement + prior.slice(at.end)
        ? pendingTransfer : undefined;
      pendingTransfer = undefined;
      bindings = editBindings(prior, editor.value, bindings, event, transfer, captured);
      captured = editCaptures(prior, editor.value, captured, event, transfer);
      bindings = bindCitations(editor.value, captured, bindings, catalog, true);
      prior = editor.value;
    }
    editCount++;
    updateUndo();
    warning.hidden = true;
    if (repair) {
      repair = undefined;
      showResults();
    }
    for (const output of outputs) output.disabled = !editor.value.trim();
    save();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { if (root.isConnected) analyze(); }, 150);
  }

  function setPreview(enabled: boolean) {
    get('preview').setAttribute('aria-pressed', String(enabled));
    get('edit').setAttribute('aria-pressed', String(!enabled));
    editor.hidden = enabled;
    preview.hidden = !enabled;
    if (enabled) {
      if (timer !== undefined) analyze();
      setHtml(preview, editor.value.trim() ? renderWritingPreview(editor.value, catalog, captured, bindings)
        : html`<p class="rs-writing-hint">Write a paragraph in Draft to preview it here.</p>`);
    }
  }

  function editRange(start: number, end: number, value: string, label: WritingEdit['label'], docId?: string) {
    const edit: WritingEdit = {
      before: editor.value, beforeCaptured: captured, beforeBindings: bindings, after: '', label, start: editor.selectionStart, end: editor.selectionEnd, scrollTop: editor.scrollTop,
    };
    setPreview(false);
    editor.setSelectionRange(start, start);
    editor.focus();
    editor.setSelectionRange(start, end);
    // Native insertText keeps the edit in the browser's undo stack. Some webviews
    // disable it or fire no input event. Check the value before trying a second write.
    const count = editCount;
    const prior = bindings?.find((b) => b.start === start && b.docId === docId && b.libraryId === opts.libraryId);
    pendingTransfer = {
      edit: { start, end, replacement: value }, captured: [],
      bindings: docId ? [{ ...prior, start: 0, text: value, docId, libraryId: opts.libraryId }] : undefined,
    };
    // The chosen paper may now own the same spelling. This still changes
    // the source and must be saved and undoable, without a fake text edit.
    const unchanged = edit.before.slice(start, end) === value;
    let native = false;
    try {
      native = !unchanged && document.execCommand?.('insertText', false, value) === true && editor.value !== edit.before;
    } catch {
      // A restricted webview can throw instead of reporting that insertText is disabled.
    }
    if (!unchanged && editor.value === edit.before) editor.setRangeText(value, start, end, 'end');
    edit.after = editor.value;
    if (edit.after === edit.before && !docId) { pendingTransfer = undefined; return; }
    projectEdits.set(opts.projectId, edit);
    nativeEdit = native ? edit : undefined;
    if (editCount === count) onEdit();
    edit.afterCaptured = captured;
    edit.afterBindings = bindings;
    updateUndo();
  }

  function insert(text: string, append = false) {
    if (!text) return;
    const at = append ? editor.value.length : sourceInsertionPoint(editor.value, editor.selectionEnd);
    editRange(at, at, insertionText(editor.value, at, text, append), append ? 'plan' : 'insertion');
  }

  function chooseCorrection(index: number) {
    if (timer !== undefined) analyze();
    const issue = review.issues[index];
    if (!issue) return;
    jumpTo({ rwIssue: String(index) });
    repair = issue;
    uncited.checked = false;
    selectRail('references');
    search.focus();
  }

  function replaceKey(id: string) {
    if (!repair) return;
    const replacement = keyCorrection(editor.value, repair, catalog.byId.get(id), catalog);
    if (!replacement) {
      opts.onToast('Check this citation again before replacing it.');
      return;
    }
    editRange(repair.start, repair.end, replacement, 'repair', id);
    selectRail('outline');
  }

  function reviewKeys() {
    warning.hidden = true;
    showRail(true);
    if (timer !== undefined) analyze();
    selectRail('outline');
    rail.querySelector<HTMLButtonElement>('.rs-writing-issues button')?.focus();
  }

  function showPlan() {
    plan = argumentPlan(opts.question, opts.evidence, catalog);
    const unchecked = opts.evidence.filter((item) => item.checked === false).length;
    search.hidden = true;
    setHtml(results, html`<div class="rs-writing-plan">
      <strong>Argument plan</strong>
      <p>Grouped by claim from all project evidence. Questions are writing prompts.</p>
      ${unchecked > 0 && html`<p>${countLabel(unchecked, 'evidence item')} still need${unchecked === 1 ? 's' : ''} checking.</p>`}
      <div class="rs-writing-row">
        <button type="button" class="rs-button is-primary" data-rw-append>Append to draft</button>
        <button type="button" class="rs-button" data-rw-back>Back</button>
      </div>
      <div class="rs-writing-plan-preview">${renderWritingPreview(plan, catalog, undefined, bindCitations(plan, undefined, undefined, catalog, true))}</div>
    </div>`);
    results.scrollTop = 0;
    get('append').focus();
  }

  function jumpTo(data: DOMStringMap) {
    if (timer !== undefined) analyze();
    const mentions = data.rwMention && review.mentions.get(data.rwMention);
    const match = mentions ? mentions.find((m) => m.start >= editor.selectionEnd) ?? mentions[0]
      : data.rwIssue !== undefined ? review.issues[Number(data.rwIssue)] : review.paragraphs[Number(data.rwParagraph)];
    if (!match) {
      opts.onToast('The draft changed. Choose a location in the updated list.');
      return;
    }
    setPreview(false);
    // Webviews reveal the caret on focus, but changing the selection on a focused textarea
    // can leave the chosen paragraph outside its viewport. Position the caret first.
    editor.setSelectionRange(match.start, match.start);
    editor.focus();
    editor.setSelectionRange(match.start, match.end);
    editor.scrollIntoView({ block: 'nearest' });
  }

  editor.addEventListener('input', onEdit);
  editor.addEventListener('keydown', (event) => {
    if (event.isComposing || event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey)
        || event.key.toLowerCase() !== 'z') return;
    const edit = undoableEdit();
    if (!edit || edit === nativeEdit) return;
    event.preventDefault();
    event.stopPropagation();
    undoEdit();
  });
  undo.addEventListener('click', undoEdit);
  target.addEventListener('change', () => {
    if (!target.checkValidity()) {
      target.reportValidity();
      target.value = String(wordTarget);
      return;
    }
    wordTarget = target.valueAsNumber;
    save();
    refreshCounts();
  });
  function filterResults() {
    limit = PAGE_SIZE;
    showResults();
    results.scrollTop = 0;
  }
  search.addEventListener('input', filterResults);
  uncited.addEventListener('change', filterResults);
  retry.addEventListener('click', save);
  get('edit').addEventListener('click', () => { setPreview(false); editor.focus(); });
  get('preview').addEventListener('click', () => setPreview(true));
  get('focus').addEventListener('click', () => showRail(rail.hidden));
  issues.addEventListener('click', reviewKeys);
  get('review').addEventListener('click', reviewKeys);
  get('continue').addEventListener('click', () => {
    warning.hidden = true;
    opts.onWriter(editor.value, captured, bindings);
  });
  get('writer').addEventListener('click', () => {
    if (timer !== undefined) analyze();
    if (!review.issues.length) opts.onWriter(editor.value, captured, bindings);
    else {
      warning.hidden = false;
      get('review').focus();
    }
  });
  get('note').addEventListener('click', () => {
    const note = draftForNotes(editor.value, catalog, opts.libraryId, captured, bindings);
    opts.onNote(note.text, note.captures, note.bindings);
  });
  get('copy').addEventListener('click', () => {
    void copyTextReporting(portableMarkdown(editor.value, captured), 'Copied the draft as Markdown.', opts.onToast);
  });
  get('download').addEventListener('click', () => {
    const title = opts.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 90);
    downloadBlobFile(`Folio - ${title || 'Research draft'}.md`, portableMarkdown(editor.value, captured), 'text/markdown;charset=utf-8');
  });

  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button || !root.contains(button)) return;
    const data = button.dataset;
    if (data.rwOpen && catalog.byId.has(data.rwOpen)) opts.onOpen(data.rwOpen, Number(data.rwPage) || undefined, undefined, data.rwPdf || undefined);
    if (data.rwRail) selectRail(data.rwRail as Rail);
    if ('rwParagraph' in data || 'rwIssue' in data || data.rwMention) jumpTo(data);
    if ('rwFix' in data) chooseCorrection(Number(data.rwFix));
    if ('rwCancel' in data) reviewKeys();
    if (data.rwReplace) replaceKey(data.rwReplace);
    if (data.rwCite) insert(writingCitation(catalog.byId.get(data.rwCite), catalog));
    if (data.rwInsert) {
      const item = evidenceById.get(data.rwInsert);
      if (item) insert(evidenceMarkdown(item, catalog));
    }
    if ('rwMore' in data) {
      const previous = limit;
      limit += PAGE_SIZE;
      showResults();
      const items = results.querySelectorAll<HTMLElement>('.rs-writing-list > li');
      (items[previous]?.querySelector('button') ?? results.querySelectorAll<HTMLButtonElement>('[data-rw-issue]')[previous])?.focus();
    }
    if ('rwPlan' in data) showPlan();
    if ('rwBack' in data) {
      search.hidden = false;
      showResults();
      get('plan').focus();
    }
    if ('rwAppend' in data) {
      insert(plan, true);
      selectRail('evidence');
    }
    if ('rwEvidence' in data) opts.onEvidence();
    if ('rwIdeas' in data) opts.onIdeas?.();
  });

  updateUndo();
  if (opts.savePending) updateSaveStatus(false);
  else status.textContent = editor.value ? 'Saved locally' : 'Ready to write';
  for (const output of outputs) output.disabled = !editor.value.trim();
  refreshCounts();
  showResults();
}

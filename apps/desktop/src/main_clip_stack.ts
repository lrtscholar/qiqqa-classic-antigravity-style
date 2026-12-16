// Scholarly Clipboard Manager — shell wiring: capture hooks, caret tracking, paste targets,
// the FIFO paste queue and the Ctrl+Shift+C / Ctrl+Shift+V / Ctrl+Alt+V actions.

import { shell } from './app_shell';
import { automaticClipMode } from './clip_stack_settings';
import { clipLocator, clipTableText } from './clip_stack_capture';
import { flashProvenanceRect } from './research_bus';
import { parseProvenanceUrl } from './research_bus_core';
import { saveWordDocToStorage, setToast, state } from './app_state';
import type { DocRecord } from './bridge';
import { clipWordBlocks, wordPasteReferences } from './word_transfer';
import { sourceVerifier } from './browser_library';
import { activePdfId, pdfSourceAvailable, UNAVAILABLE_PDF, validPdfId } from './pdf_file_details';
import { insertWritingText, pendingStackPastes } from './writing_history';
import { bindCitations, citationScope } from './writing_bindings';
import { clipInputEvent, compactCaptures, protectExcept, registerWordPaste, type TextRange } from './writing_ranges';
import {
  CLIP_DRAG_MIME,
  clipsToRows,
  clipCaptures,
  collectionClips,
  paperLabel,
  parseClipStackState,
  clipTimeFromEvent,
  clipTypeFromEvent,
  FOLIO_CLIP_EVENT,
  MAX_CLIPS,
  imageOrNull,
  type Clip,
  type ClipContentType,
  type ClipInput,
  type FolioClipDetail,
  type PasteFormatId,
} from './clip_stack_core';
import { clipDropCaret, dragCard, type ClipStackCtx, type ClipTarget } from './clip_stack_list';
import { openClipPicker } from './clip_stack_picker';
import { nativeSaveWarning } from './native_close';
import { advanceQueueCopy, captureClip, committedClipStack, confirmQueueCopy, getClipStack, clipClosePending, publishClipView, subscribeClipStack, unsavedClips } from './clip_stack_store';
import { copyQueueHead, queueAction, renderClipStackPane, STACK_UI, stackTextSelection } from './clip_stack_view';
import { canPasteInNote, matchesQueueWrite, reservedQueueCopy, selectedOutput, stackOutput, StackOutputs, type StackOutput } from './clip_stack_output';
import { deviceQueueMatches, protectOlderQueue, reserveOutput, withOutputWriter } from './clip_stack_receipt';
import { copyText, onTextCopied, type CopyOrigin } from './copy_text';
import { readerCopies } from './reader_clip_events';
import { openStudioModal } from './ui_modal';
import { html, setHtml } from './html_util';
import { withSuite } from './suite_loader';

// ---------------------------------------------------------------------------------------------
// Caret tracking: the last text field used outside the clipboard views.
// ---------------------------------------------------------------------------------------------

interface FieldMemo {
  el: HTMLElement;
  label: string;
  range: Range | null;
}
let lastField: FieldMemo | null = null;
const cursorListeners = new Set<() => void>();

function setLastField(next: FieldMemo | null): void {
  const changed = (lastField?.el ?? null) !== (next?.el ?? null);
  lastField = next;
  if (changed) for (const cb of [...cursorListeners]) cb();
}

function isClipUi(el: Element | null): boolean {
  return Boolean(el?.closest(STACK_UI));
}

function eventElement(event: Event): Element | null {
  const node = event.target;
  return node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
}

function editableOf(el: Element | null): HTMLElement | null {
  if (!el || isClipUi(el)) return null;
  if (el instanceof HTMLTextAreaElement && !el.readOnly && !el.disabled) return el;
  if (el instanceof HTMLInputElement && !el.readOnly && !el.disabled && /^(text|search|url|)$/.test(el.type)) return el;
  const ce = (el as HTMLElement).closest<HTMLElement>('[contenteditable="true"], [contenteditable=""]');
  return ce ?? null;
}

function tabForElement(el: Element): { title: string; kind: string; docId?: string } | null {
  const host = el.closest<HTMLElement>('[data-dtl-content]');
  const loc = host?.dataset.dtlContent as keyof typeof state.dockLayout.activeTabByGroup | undefined;
  if (!loc) return null;
  const tab = state.dockLayout.tabs.find((t) => t.id === state.dockLayout.activeTabByGroup[loc]);
  return tab ? { title: tab.title, kind: tab.kind, docId: tab.docId } : null;
}

function fieldLabel(el: HTMLElement): string {
  const tab = tabForElement(el);
  const own = el.getAttribute('aria-label') || (el as HTMLInputElement).placeholder || '';
  if (tab) return own && own.length < 40 ? `${tab.title} · ${own}` : tab.title;
  return own.slice(0, 40) || 'the text field';
}

function rememberField(el: HTMLElement) {
  setLastField({ el, label: fieldLabel(el), range: null });
}

type FieldTransfer = { target: HTMLElement; inputType: 'insertFromPaste' }
  | { target: HTMLElement; inputType: 'insertFromDrop'; caret: ReturnType<typeof clipDropCaret> };

function insertIntoField(text: string, captured: TextRange[] = [], clips: Clip[] = [],
  transfer?: FieldTransfer & { format: PasteFormatId }): boolean | 'blocked' {
  const el = transfer?.target ?? lastField?.el;
  if (!el?.isConnected || !text) return false;
  if (el.matches('#aos-w-body-ta, #aos-w-abs, .rs-writing-editor, [data-wblock]') && !checkWritingSources(clips)) return 'blocked';
  const drop = transfer?.inputType === 'insertFromDrop' ? transfer.caret : undefined;
  const inserted = (ok: boolean) => {
    if (ok && drop?.fallback) setToast('Drop position unavailable. Added the text at the end of the field.');
    return ok;
  };
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    // Split notes and memo fields lack the vault editor's captured ranges.
    const memo = el.matches('#not-peek-md, #not-peek-title');
    const note = el.matches('#obs-note-title, [data-nbody], [data-ntitle]');
    if (transfer) {
      if (el instanceof HTMLInputElement && /[\r\n]/.test(text)) {
        setToast('This field accepts one line. Choose a multiline editor to keep all lines.');
        return 'blocked';
      }
      el.focus();
      if (drop) el.setSelectionRange(drop.offset, drop.offset);
      // Omit data so the editor's large-text shortcut leaves this insertion
      // to the captured-range path below.
      if (!el.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true, cancelable: true, inputType: transfer.inputType,
      })) || !el.isConnected || el.disabled || el.readOnly) return false;
    }
    const before = el.value;
    // Single-line Word headings and bullets strip newlines. Retain the
    // resulting passage as one literal span if the field normalizes it.
    const normalized = text.replace(/\r\n?|\n/g, el instanceof HTMLInputElement ? '' : '\n');
    if (normalized !== text) {
      text = normalized;
      captured = [{ start: 0, text }];
    }
    const start = drop ? Math.min(drop.offset, before.length) : el.selectionStart ?? before.length;
    const end = drop ? start : el.selectionEnd ?? start;
    if (memo || note) {
      const owned = clipSources(clips).owned.every(Boolean);
      if (!canPasteInNote(text, clips, transfer?.format ?? getClipStack().format, () => owned, before.slice(0, start), before.slice(end))) {
        setToast(`Cannot verify every reference. Use Clipboard Stack → ${memo ? 'Notion row' : 'Obsidian note'} to keep the passage with its original sources.`);
        return 'blocked';
      }
    }
    if (el.maxLength >= 0 && before.length - (end - start) + text.length > el.maxLength) {
      setToast('The full passage does not fit in this field. Choose a longer text field.');
      return 'blocked';
    }
    if (el instanceof HTMLTextAreaElement && el.matches('#aos-w-body-ta, #aos-w-abs, .rs-writing-editor, #obs-md-textarea')) {
      // A note may belong to a different library. Its renderer escapes
      // captured Markdown. Only the explicit note destination makes links.
      if (el.matches('#obs-md-textarea') && text) {
        captured = compactCaptures(text, [...captured, ...protectExcept(text, captured)].sort((a, b) => a.start - b.start));
      }
      insertWritingText(el, { edit: { start, end, replacement: text }, captured });
      return inserted(!transfer || el.value !== before);
    }
    el.focus();
    el.setRangeText(text, start, end, 'end');
    const edit = { start, end, replacement: text };
    const event = clipInputEvent(edit, captured);
    if (el.matches('[data-wblock]')) {
      const bindings = bindCitations(text, captured, undefined, citationScope(state.docs, state.activeLibraryId), true);
      registerWordPaste(event, { edit, captured, bindings }, wordPasteReferences(text, captured, bindings));
    }
    el.dispatchEvent(event);
    return inserted(!transfer || el.value !== before);
  }
  el.focus();
  const sel = window.getSelection();
  const range = lastField?.el === el ? lastField.range : null;
  if (drop) {
    // An editor may remount on focus. Never issue an editing command
    // against a stale position or another field's selection.
    const refuse = () => {
      setToast('Could not place the text. Click in the editor and paste the clip.');
      return 'blocked' as const;
    };
    if (!sel || !el.isConnected || !el.contains(drop.node)) return refuse();
    try { sel.collapse(drop.node, drop.offset); }
    catch { return refuse(); }
    if (!sel.isCollapsed || !el.contains(sel.anchorNode) || !el.contains(document.activeElement)) return refuse();
  } else if (sel && range && el.contains(range.startContainer)) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const before = el.textContent;
  // CodeMirror and other contenteditable editors handle the beforeinput/input this produces.
  // execCommand is deprecated but remains the only way to insert into an editor's undo history.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return inserted(document.execCommand('insertText', false, text) && (!transfer || el.textContent !== before));
}

// ---------------------------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------------------------

const ORIGIN_BY_KIND: Record<string, string> = {
  reader: 'Reader',
  library: 'Library',
  notes: 'Notes',
  knowledge_suite: 'Vault & databases',
  cpu_ai: 'CPU AI Lab',
  office_stats: 'Writer · Calc',
  word: 'Word',
  sheet: 'Sheet',
  incite: 'InCite',
  sniffer: 'BibTeX Sniffer',
  matrix: 'Synthesis Matrix',
  journals: 'Journal pool',
  open_discovery: 'Open Discovery',
  start: 'Home',
};

function docProvenance(docId: string | null | undefined): Partial<ClipInput> {
  const matches = docId ? state.docs.filter((d) => d.id === docId) : [];
  const doc: DocRecord | undefined = matches.length === 1 ? matches[0] : undefined;
  if (!doc) return {};
  return { sourceDocId: doc.id, sourceLibraryId: state.activeLibraryId, sourcePdfId: activePdfId(doc),
    citekey: doc.citekey, authors: doc.authors_display, year: doc.year, title: doc.title, venue: doc.venue };
}

function looksLikeCitation(t: string): boolean {
  const s = t.trim();
  return (
    /^\[?@[\w:.-]+(\s*[;,]\s*@[\w:.-]+)*\]?$/.test(s) ||
    /^\([A-Z][\p{L}'-]+.*\d{4}[a-z]?(, p+\. ?\d+)?\)$/u.test(s) ||
    /^@\w+\{[^,]+,/.test(s)
  );
}

/** Provenance for a copy made at `node` (selection anchor or focused element). */
function contextAt(node: Node | null): Partial<ClipInput> & { contentType: ClipContentType } {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  const tab = el ? tabForElement(el) : null;
  const docEl = el?.closest<HTMLElement>('[data-clip-doc]');
  const docId = docEl?.dataset.clipDoc || tab?.docId || null;
  const pageEl = el?.closest<HTMLElement>('[data-page-sheet]');
  const page = pageEl ? Number(pageEl.dataset.pageSheet) || null : docId ? state.pdfPageByDoc[docId] ?? null : null;
  let contentType: ClipContentType = 'text';
  if (el?.closest('.katex, .katex-display, math')) contentType = 'equation';
  else if (el?.closest('table, .aos-calc-grid')) contentType = 'table';
  else if (pageEl || el?.closest('.epub-reader, [data-epub-text]')) contentType = 'quote';
  const owner = docEl?.dataset.clipLibrary;
  const file = docEl?.dataset.clipPdf;
  const metadata = owner && owner !== state.activeLibraryId ? { sourceDocId: docId } : docProvenance(docId);
  return {
    ...metadata,
    ...(owner && { sourceLibraryId: owner, sourcePdfId: validPdfId(file) ? file : undefined }),
    page,
    origin: (tab && ORIGIN_BY_KIND[tab.kind]) || tab?.title || '',
    contentType,
  };
}

function texFromSelection(sel: Selection): string | null {
  const node = sel.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  const katex = el?.closest('.katex');
  const tex = katex?.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
  return tex ? tex.trim() : null;
}

/** The text field holding a non-empty selection, if focus is in one (not a checkbox or button). */
function selectingTextField(el: Element | null): HTMLInputElement | HTMLTextAreaElement | null {
  const field =
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|url|email|tel|)$/.test(el.type)) ? el : null;
  if (!field || field.selectionStart == null || field.selectionStart === field.selectionEnd) return null;
  return field;
}

function selectedTextNow(): { text: string; node: Node | null } {
  const field = selectingTextField(document.activeElement);
  if (field) return { text: field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0), node: field };
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return { text: '', node: null };
  const tex = texFromSelection(sel);
  return { text: tex ?? sel.toString(), node: sel.anchorNode };
}

function plural(n: number, w = 'clip'): string {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}

const outputs = new StackOutputs();

function collectionOutput() {
  const s = getClipStack();
  return stackOutput(collectionClips(s), s);
}

function copyStackEvent(event: ClipboardEvent, selection?: StackOutput, cut?: HTMLTextAreaElement | HTMLInputElement) {
  // Do not fall back to an unguarded copy of a Stack preview if storage
  // refuses the check. A collection failure can still copy the original text.
  if (selection && !cut) event.preventDefault();
  if (!event.clipboardData || !event.cancelable) {
    if (cut) event.preventDefault();
    setToast('Cannot copy this selection here. Use Copy in Clipboard Stack.');
    return;
  }
  const output = selection ?? collectionOutput();
  const before = committedClipStack();
  const reservation = protectOlderQueue(before) && reserveOutput(output, true);
  if (!reservation) {
    if (cut) event.preventDefault();
    setToast(selection ? 'Could not save the clipboard source check. Check storage and retry, or use the clip’s Copy button.'
      : 'Could not check the collection sources. Only the ordinary copy is available. Review Clipboard Stack and retry.');
    return;
  }
  const confirm = () => {
    outputs.begin(output)();
    if (!reservation.confirm()) setToast('Could not confirm the copied sources. Review Clipboard Stack and retry.');
    if (selection && before.queue?.receipt) void confirmQueueCopy(output, before.queue.receipt);
  };
  if (cut) {
    // Let the editor do its own cut, including cancellation and native Undo.
    // Until its deletion is observed, both possible outputs remain guarded.
    const expected = cut.value.slice(0, cut.selectionStart!) + cut.value.slice(cut.selectionEnd!);
    const deleted = (e: Event) => {
      if (e instanceof InputEvent && e.inputType === 'deleteByCut' && cut.value === expected) confirm();
    };
    cut.addEventListener('input', deleted, { once: true });
    window.setTimeout(() => cut.removeEventListener('input', deleted), 0);
    return;
  }
  try {
    event.clipboardData.setData('text/plain', output.text);
  } catch {
    reservation.reject();
    setToast('Could not copy this text. Review Clipboard Stack and retry.');
    return;
  }
  event.preventDefault();
  if (selection) {
    // Only inspect the payload we just supplied to this event. If its
    // acceptance is uncertain, retain both the old and the new guards.
    let supplied: string | undefined;
    try { supplied = event.clipboardData.getData('text/plain'); } catch { supplied = undefined; }
    if (supplied !== output.text) {
      replaceQueuedCopy();
      setToast('Could not verify this selection. Use Copy in Clipboard Stack and retry.');
      return;
    }
  }
  confirm();
}

// A queued copy is saved on this device before its shared stack write.
type RecordResult = 'queued' | 'unsaved' | 'full' | 'empty';

function record(input: ClipInput, via: 'copy' | 'explicit' | 'event', at = Date.now()): RecordResult {
  const res = captureClip(input, at);
  if (res.full) {
    setToast(`Clipboard Stack is full of pinned clips (${MAX_CLIPS}). Unpin or delete some to capture more; this copy was not added.`);
    return 'full';
  }
  if (!res.clip) return 'empty';
  if (!res.accepted) {
    // The storage problem toast would be overwritten by a success message, so say it here.
    setToast(
      res.duplicate
        ? 'This passage is already in the Clipboard Stack, but the stack could not be saved just now: recent changes may be lost after a restart.'
        : 'Added to Clipboard Stack for this session only: it could not be saved, so the clip will be gone after a restart.',
    );
    return 'unsaved';
  }
  void res.saved.then((ok) => {
    if (!ok) setToast('The passage is saved for recovery on this device. Open Clipboard Stack to retry adding it.');
  });
  const s = getClipStack();
  const total = s.collectionMode ? collectionClips(s).length : s.clips.length;
  const where = res.clip.citekey ? ` from @${res.clip.citekey}${res.clip.page != null ? ` p. ${res.clip.page}` : ''}` : '';
  if (s.collectionMode) {
    setToast(`${res.duplicate ? 'Already collected' : 'Collected'}${where} · ${plural(total)} in this collection · Ctrl+V pastes all`);
  } else if (via !== 'copy') {
    setToast(`${res.duplicate ? 'Already in' : 'Added to'} Clipboard Stack${where} (${plural(total)}). Ctrl+Shift+V to paste.`);
  }
  if (res.evicted > 0) setToast(`Clipboard Stack is full: removed the ${plural(res.evicted, 'oldest unpinned clip')}.`);
  return 'queued';
}

function replaceQueuedCopy() {
  outputs.replaced();
  void confirmQueueCopy();
}

function onClipboardEvent(e: ClipboardEvent): void {
  const reader = readerCopies.get(e);
  if (reader === undefined && e.defaultPrevented) return;
  const target = eventElement(e);
  const field = selectingTextField(target) ?? selectingTextField(document.activeElement);
  // Capture the visible selection before invalidating the queue can rerender
  // this pane. Manual copies never enter capture or Collection Mode again.
  if (reader === undefined) {
    const selected = !field ? stackTextSelection(window.getSelection())
      : isClipUi(field) ? selectedOutput(field.value.slice(field.selectionStart!, field.selectionEnd!)) : undefined;
    if (selected?.text) {
      if (e.type !== 'cut') return copyStackEvent(e, selected);
      if (field && !field.readOnly && !field.disabled) return copyStackEvent(e, selected, field);
      e.preventDefault();
      setToast('This selection is read-only. Use Copy to transfer the text.');
      return;
    }
  }
  replaceQueuedCopy();
  if (e.type === 'cut') return;
  if (reader !== undefined) {
    readerCopies.delete(e);
    if (reader && automaticClipMode() === 'collection' && e.clipboardData) {
      copyStackEvent(e);
    }
    return;
  }
  const anchor = window.getSelection()?.anchorNode ?? null;
  const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  // Copies made inside the Clipboard Stack itself are not recorded again.
  if (field ? isClipUi(field) : isClipUi(anchorEl ?? target)) return;
  const mode = automaticClipMode();
  if (!mode) return;
  const sel = selectedTextNow();
  const fromData = e.clipboardData?.getData('text/plain') ?? '';
  const text = fromData || sel.text;
  if (!text.trim()) return;
  const got = record({ ...contextAt(sel.node ?? target), text }, 'copy');
  // A refused copy keeps its normal clipboard text rather than being replaced by the collection.
  if (got === 'queued' && mode === 'collection' && e.clipboardData) {
    copyStackEvent(e);
  }
}

function onProgrammaticCopy(text: string, origin: CopyOrigin): void {
  if (origin === 'internal') return;
  replaceQueuedCopy();
  const mode = automaticClipMode();
  if (!mode) return;
  if (origin === 'reader-captured') {
    if (mode === 'collection') void writeInternal(collectionOutput());
    return;
  }
  const ctx = contextAt(document.activeElement);
  if (looksLikeCitation(text)) ctx.contentType = 'citation';
  const got = record({ ...ctx, text }, 'copy');
  if (got === 'queued' && mode === 'collection') void writeInternal(collectionOutput());
}

type ReaderClipDetail = { [K in keyof FolioClipDetail]?: unknown };

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** Clips announced by other modules (the reader's copy, equation crop and snapshot tools). */
function onClipEvent(e: Event): void {
  const d = (e as CustomEvent<ReaderClipDetail>).detail;
  if (!d || typeof d !== 'object') return;
  const type = d.contentType === undefined && Array.isArray(d.tableRows) ? 'table' : clipTypeFromEvent(d.contentType);
  if ((type === 'image' || d.imageDataUrl !== undefined) && !imageOrNull(d.imageDataUrl)) {
    setToast('Clipboard Stack could not keep this image. Use a smaller PNG, JPEG or WebP crop.');
    return;
  }
  const url = str(d.provenanceUrl);
  const source = url && parseProvenanceUrl(url) || undefined;
  const docId = str(d.sourceDocId) ?? source?.docId ?? null;
  const owner = str(d.sourceLibraryId) ?? source?.libraryId;
  const file = str(d.sourcePdfId) ?? source?.pdfId;
  const conflict = (d.sourcePdfId !== undefined && !validPdfId(d.sourcePdfId)) ||
    (url && (!source || source.docId !== docId || (source.libraryId && source.libraryId !== owner) ||
      (source.pdfId && source.pdfId !== file)));
  // A delayed Reader response can arrive after switching libraries. Never fill
  // in authors or keys from a matching local ID when its origin disagrees.
  const prov: Partial<ClipInput> = conflict ? {} : owner && owner !== state.activeLibraryId
    ? { sourceLibraryId: owner } : docProvenance(docId);
  const page = typeof d.page === 'number' && Number.isFinite(d.page) ? d.page : null;
  let text = (type === 'equation' ? str(d.latex) : undefined) ?? str(d.text) ?? '';
  if (type === 'table' && Array.isArray(d.tableRows) && d.tableRows.length) {
    const table = clipTableText(d.tableRows);
    if (table === undefined) {
      setToast('Clipboard Stack could not read the table rows. Check the selection and copy again.');
      return;
    }
    text = table;
  }
  const pageEnd = typeof d.pageEnd === 'number' && Number.isFinite(d.pageEnd) && page != null && d.pageEnd > page ? d.pageEnd : null;
  if (!text.trim() && type === 'image') text = `Snapshot${str(d.citekey) ? ` from @${str(d.citekey)}` : ''}${page != null ? `, p. ${page}` : ''}`;
  const locator = clipLocator(d.provenanceUrl, { sourceDocId: docId, sourceLibraryId: prov.sourceLibraryId, sourcePdfId: file, page });
  if (d.provenanceUrl !== undefined && !locator) {
    setToast('Clipboard Stack could not verify the source link. Copy from the original page again.');
    return;
  }
  // Do not cancel the sender fallback unless the full clip is durably saved.
  const accepted = 'queued' === record(
    {
      ...prov,
      text,
      contentType: type,
      sourceDocId: docId,
      // A delayed event belongs to the captured file, even when a different
      // file for that paper is primary by the time the event arrives.
      sourcePdfId: conflict ? undefined : file,
      provenanceUrl: locator,
      citekey: str(d.citekey) ?? prov.citekey,
      authors: str(d.authors) ?? prov.authors,
      year: typeof d.year === 'number' ? d.year : prov.year,
      page,
      pageEnd,
      highlightColor: str(d.highlightColor) ?? null,
      imageDataUrl: str(d.imageDataUrl) ?? null,
      origin: str(d.origin) ?? 'Reader',
      note: str(d.note),
    },
    'event',
    clipTimeFromEvent(d.createdAt, Date.now())
  );
  // Tell the sender the clip was taken, so it does not also copy to the system clipboard.
  if (accepted) e.preventDefault();
}

/** Ctrl+Shift+C: adds the current selection without touching the system clipboard. */
export function addSelectionToClipStackNow(): void {
  const sel = selectedTextNow();
  if (!sel.text.trim()) {
    setToast('Select some text first, then press Ctrl+Shift+C to add it to the Clipboard Stack.');
    return;
  }
  record({ ...contextAt(sel.node), text: sel.text }, 'explicit');
}

function writeInternal(output: StackOutput): Promise<boolean> {
  // Queue gestures hold the same output writer from reservation to confirmation.
  if (output.queue) return publishOutput(output);
  return withOutputWriter(() => publishOutput(output)).catch(() => {
    setToast('Could not verify this copy. Check Clipboard Stack and try again.');
    return false;
  });
}

async function publishOutput(output: StackOutput): Promise<boolean> {
  const before = committedClipStack();
  if (output.queue && !reservedQueueCopy(output, before)) {
    setToast('The saved queue has changed. Review the latest clip before retrying. The clipboard is unchanged.');
    return false;
  }
  const reservation = (output.queue || protectOlderQueue(before)) && reserveOutput(output);
  if (!reservation) {
    setToast('Could not save the clipboard source check. The clipboard is unchanged. Check storage and retry.');
    return false;
  }
  const accepted = outputs.begin(output);
  const res = await copyText(output.text, undefined, 'internal');
  if (!res.ok) {
    reservation.reject();
    setToast(`Could not copy to the clipboard: ${res.error}`);
    return false;
  }
  accepted();
  const confirmed = reservation.confirm();
  const receipt = before.queue?.receipt;
  const ok = confirmed && outputs.isCurrent(output) && (!receipt || await confirmQueueCopy(output, receipt));
  const saved = committedClipStack();
  if (!ok || (output.queue && (!saved.queue?.receipt?.confirmed || !matchesQueueWrite(output, saved) || !deviceQueueMatches(saved)))) {
    publishClipView();
    setToast('The clipboard changed but Folio could not confirm this copy. Check the Stack and retry.');
    return false;
  }
  return true;
}

/** Identify a Stack write before the large-paste shortcut runs. At
 * the end of bubbling, respect cancellations and the actual destination. */
function onPasteEvent(e: ClipboardEvent): void {
  const destination = eventElement(e);
  if (e.defaultPrevented || !e.cancelable || !destination) return;
  const output = outputs.match(e.clipboardData?.getData('text/plain') ?? '', committedClipStack(), getClipStack());
  if (!output) return;
  const target = editableOf(destination);
  if (!target) return;
  pendingStackPastes.set(e, () => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    const { clips, format, text, separator } = output;
    const captured = clipCaptures(clips, format, text, separator);
    if (insertIntoField(text, captured, clips, { target, format, inputType: 'insertFromPaste' }) !== true) return;
    if (!outputs.mayAdvance(output, committedClipStack())) return;
    queueAction(clipCtx(), async () => {
      if (!outputs.isCurrent(output)) return;
      const next = await advanceQueueCopy(output);
      if (!next || !outputs.isCurrent(output)) return;
      if (next.queue) await copyQueueHead(clipCtx(), next);
      else setToast('Paste queue finished: every clip has been pasted.');
    });
  });
}

// Browser selection drags can start on a Text node and carry just plain
// text and HTML. Only whole-card gestures supply the verified clip payload.
const EDIT_DRAG = 'application/x-folio-stack-editor';
let dragEditor: Element | null = null;
let dragNotice = false;

function endStackDrag() {
  dragEditor = null;
  dragNotice = false;
}

function onStackDragStart(e: DragEvent) {
  endStackDrag();
  if (e.defaultPrevented) return;
  const source = eventElement(e);
  const data = e.dataTransfer;
  if (dragCard(e.target) && data && !data.types.includes('text/plain') && !data.types.includes('text/html')) return;
  if (!isClipUi(source) && !stackTextSelection(window.getSelection())) return;
  const field = selectingTextField(source);
  if (field && isClipUi(field) && data) {
    // Keep native repositioning and Undo inside the same draft. A peer
    // sees only the marker, so it cannot mistake the drag for ordinary text.
    try {
      data.setData(EDIT_DRAG, '1');
      if (data.types.includes(EDIT_DRAG)) {
        dragEditor = field.closest('.cs-edit') ?? field;
        return;
      }
    } catch { /* If the marker cannot travel, cancel the selection drag. */ }
  }
  e.preventDefault();
  try { data?.clearData(); } catch { /* Cancellation also covers read-only payloads. */ }
  setToast('Use Copy for selected text, or drag the clip handle to transfer the whole clip.');
}

function guardEditorDrag(e: DragEvent) {
  const data = e.dataTransfer;
  if (!data?.types.includes(EDIT_DRAG) && !dragEditor) return;
  const target = eventElement(e);
  if (dragEditor?.isConnected && target && dragEditor.contains(target) &&
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  e.preventDefault();
  e.stopPropagation();
  if (data) data.dropEffect = 'none';
  if (!dragNotice && !dragEditor?.contains(target)) {
    dragNotice = true;
    setToast('Use Copy to transfer selected text outside the clip editor.');
  }
}

/** Retain the supplied source identity on cross-window Stack drops. A board
 * with its own handler has already consumed the event before it reaches us. */
function onClipDrag(e: DragEvent): void {
  const data = e.dataTransfer;
  const destination = eventElement(e);
  if (e.defaultPrevented || !data?.types.includes(CLIP_DRAG_MIME) || !destination) return;
  const target = editableOf(destination);
  if (!target) return;
  e.preventDefault();
  if (e.type === 'dragover') {
    data.dropEffect = 'copy';
    return;
  }
  const text = data.getData('text/plain');
  let raw: unknown;
  try { raw = JSON.parse(data.getData(CLIP_DRAG_MIME)); } catch { raw = null; }
  const clips = parseClipStackState({ clips: raw })?.clips;
  if (!text || !clips?.length || !Array.isArray(raw) || raw.length !== clips.length) {
    setToast('Cannot read this Stack selection. Select the clips and try dragging again.');
    return;
  }
  const { format, separator } = getClipStack();
  insertIntoField(text, clipCaptures(clips, format, text, separator), clips, { target, format, inputType: 'insertFromDrop', caret: clipDropCaret(target, e) });
}

// ---------------------------------------------------------------------------------------------
// Paste targets
// ---------------------------------------------------------------------------------------------


// Decide ownership for each item before grouping. A private observation or a
// mismatched key must not inherit the other clips' literature note or deck.
function clipSources(clips: Clip[]) {
  const libraryId = state.activeLibraryId;
  const ids = new Set(clips.map((c) => c.sourceDocId));
  const rows = state.docs.filter((d) => ids.has(d.id));
  const unique = new Map<string, (typeof rows)[number] | undefined>();
  for (const d of rows) unique.set(d.id, unique.has(d.id) ? undefined : d);
  const keys = new Set(clips.map((c) => c.citekey.toLowerCase()).filter(Boolean));
  const counts = new Map<string, number>();
  for (const d of state.docs) {
    const key = d.citekey.toLowerCase();
    if (keys.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const owned = clips.map((c) => {
    const doc = c.sourceDocId && c.sourceLibraryId === libraryId && unique.get(c.sourceDocId);
    const key = c.citekey.toLowerCase();
    return doc && (!key || (counts.get(key) === 1 && key === doc.citekey.toLowerCase())) &&
      pdfSourceAvailable(doc, { pdfId: c.sourcePdfId, page: c.page ?? undefined }) ? doc : undefined;
  });
  const papers = clips.map((c) => ({
    libraryId: c.sourceLibraryId, docId: c.sourceDocId, citekey: c.citekey, title: c.title,
  }));
  const linked = owned.flatMap((doc) => doc ? [[doc.id, doc] as const] : []);
  return { libraryId, papers, owned, verify: sourceVerifier(new Map(linked)) };
}

function chooseNotionRow(clips: Clip[], formatted: string): void {
  void withSuite('knowledge', (k) => {
    const dbs = k.listNotionRowTargets();
    if (dbs.length === 0) {
      setToast('No Notion databases yet. Create one in Obsidian · Notion · Anki first.');
      return;
    }
    let dbId = dbs[0].dbId;
    const defaultTitle = clips.length === 1 ? paperLabel(clips[0]) : `Excerpts (${clips.length})`;
    openStudioModal({
      id: 'cs-notion-target',
      title: `Paste ${plural(clips.length)} into a Notion row memo`,
      width: '520px',
      render: (body, handle) => {
        const db = dbs.find((d) => d.dbId === dbId) ?? dbs[0];
        setHtml(
          body,
          html`<div class="cs-notion-form">
            <label>Database <select id="cs-n-db">${dbs.map((d) => html`<option value="${d.dbId}" ${d.dbId === db.dbId ? 'selected' : ''}>${d.dbName}</option>`)}</select></label>
            <label>Row <select id="cs-n-row"><option value="">+ New row</option>${db.rows.map((r) => html`<option value="${r.id}">${r.title}</option>`)}</select></label>
            <label>New row title <input id="cs-n-title" value="${defaultTitle}" /></label>
            <div role="status" id="cs-n-result"></div>
            <div class="cs-edit-row"><button class="aug-small-btn primary" id="cs-n-go">Append to memo</button><button class="aug-small-btn" data-close-modal>Cancel</button></div>
          </div>`
        );
        body.querySelector<HTMLSelectElement>('#cs-n-db')?.addEventListener('change', (e) => {
          dbId = (e.target as HTMLSelectElement).value;
          handle.rerender();
        });
        body.querySelector('[data-close-modal]')?.addEventListener('click', () => handle.close());
        const go = body.querySelector<HTMLButtonElement>('#cs-n-go')!;
        go.addEventListener('click', async () => {
          if (go.disabled) return;
          const rowId = body.querySelector<HTMLSelectElement>('#cs-n-row')?.value || null;
          const title = body.querySelector<HTMLInputElement>('#cs-n-title')?.value.trim() || defaultTitle;
          const result = body.querySelector<HTMLElement>('#cs-n-result')!;
          const controls = body.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, #cs-n-go');
          controls.forEach((control) => { control.disabled = true; });
          result.textContent = 'Saving the memo…';
          let row: string | null;
          try {
            const { papers, owned, verify } = clipSources(clips);
            row = await k.appendClipsToNotionRow(db.dbId, rowId, formatted, title,
              owned.every(Boolean) ? papers : [], verify);
          } catch {
            result.textContent = 'Could not confirm the save. Check the board before retrying.';
            setToast(result.textContent);
            return;
          } finally {
            controls.forEach((control) => { control.disabled = false; });
          }
          if (row === null) {
            result.textContent = 'Memo not saved. Check the selected row and storage, then retry.';
            setToast(result.textContent);
            return;
          }
          if (body.isConnected) handle.close();
          setToast(`Appended ${plural(clips.length)} to the memo of "${row}" in ${db.dbName}.`);
          shell.openKnowledgeSuiteNow('notion', 'top-right');
        });
      },
    });
    document.querySelector<HTMLSelectElement>('#cs-n-row')?.focus();
  }).catch((error: unknown) => setToast(`Could not open the board chooser. ${String(error)}`));
}

// The clipboard spans libraries. Never turn a linked clip into a reference
// to a different paper just because its old key is available here.
function checkWritingSources(clips: Clip[]): boolean {
  const mismatch = clips.some((clip) => {
    if (!clip.sourceDocId && !clip.citekey) return false;
    if (clip.sourceLibraryId !== state.activeLibraryId || !clip.sourceDocId) return true;
    const records = state.docs.filter((doc) => doc.id === clip.sourceDocId);
    const keys = state.docs.filter((doc) => doc.citekey.toLowerCase() === clip.citekey.toLowerCase());
    return records.length !== 1 || !pdfSourceAvailable(records[0], { pdfId: clip.sourcePdfId, page: clip.page ?? undefined }) ||
      !!clip.citekey && (keys.length !== 1 || keys[0] !== records[0]);
  });
  if (mismatch) setToast('One or more source papers have moved or changed key. Check the original library and PDF, or copy the text without citations.');
  return !mismatch;
}

const TARGETS: ClipTarget[] = [
  {
    id: 'vault',
    label: '💎 Obsidian note',
    title: 'Append to one verified paper’s literature note. Mixed or unknown sources go to an excerpt collection.',
    run: (clips, formatted, format) => {
      const { libraryId, papers, owned, verify } = clipSources(clips);
      const linked = owned.every(Boolean);
      const safe = clips.map((c, i) => owned[i] ? c : { ...c, sourceLibraryId: undefined });
      const captured = clipCaptures(safe, format, formatted, getClipStack().separator);
      return withSuite('knowledge', async (k) => {
        if (libraryId !== state.activeLibraryId) return;
        const res = await k.appendClipsToVault(formatted, papers, clips.length, linked ? libraryId : undefined, captured, verify);
        if (res === null) return setToast('Note not saved. Check the source papers and storage, then retry. Your clips remain in the stack.');
        setToast(`${res.created ? 'Created' : 'Appended to'} "${res.noteTitle}" in the Obsidian vault.`);
        if (libraryId === state.activeLibraryId) shell.openKnowledgeSuiteNow('obsidian', 'top-right');
      }).then(() => undefined);
    },
  },
  {
    id: 'writer',
    label: '✍ Writer Pro',
    title: 'Append to the end of the Academic Writer Pro manuscript',
    run: (clips, formatted, format) => {
      if (!checkWritingSources(clips)) return;
      const libraryId = state.activeLibraryId;
      const captures = clipCaptures(clips, format, formatted, getClipStack().separator);
      const docs = state.docs;
      const bindings = bindCitations(formatted, captures, undefined, citationScope(docs, libraryId), true);
      return import('./academic_office_and_stats_lab').then(async (o) => {
        const isCurrent = () => libraryId === state.activeLibraryId && docs === state.docs;
        const res = await o.appendToWriterProManuscript(docs, formatted, libraryId, { isCurrent, captures, bindings });
        if (!isCurrent()) return;
        setToast(`Appended ${plural(clips.length)} (${res.words} words) to "${res.title}" in Writer Pro.`);
        shell.openOfficeStatsLabNow('writer', 'top-right');
      }).catch((error: unknown) => setToast(error instanceof Error ? error.message : 'Could not append to Writer.'));
    },
  },
  {
    id: 'word',
    label: '📄 Word (.docx)',
    title: 'Append to the Word (.docx) document as quotes, bullets or a table',
    run: async (clips, formatted, format) => {
      if (!checkWritingSources(clips)) return;
      const copy = structuredClone(state.wordDoc);
      const captures = clipCaptures(clips, format, formatted, getClipStack().separator);
      const bindings = bindCitations(formatted, captures, undefined, citationScope(state.docs, state.activeLibraryId), true);
      copy.blocks.push(...clipWordBlocks(formatted, format, captures, bindings));
      if (!await saveWordDocToStorage(copy)) return;
      shell.openToolMdiTab('word', undefined, 'word', 'top-right');
      setToast(`Appended ${plural(clips.length)} to the Word (.docx) document.`);
    },
  },
  {
    id: 'notion',
    label: '🗂 Notion row…',
    title: 'Append to the memo of a Notion database row (or a new row)',
    run: (clips, formatted) => chooseNotionRow(clips, formatted),
  },
  {
    id: 'calc',
    label: '▦ Sheet rows',
    title: 'Open as a new sheet: Paper, Citekey, Page, Excerpt, Note, Type, Tags',
    run: (clips) => shell.sendMatrixToIronCalcTab(`Clips ${new Date().toISOString().slice(0, 10)}`, clipsToRows(clips), true),
  },
  {
    id: 'anki',
    label: '🃏 Anki cloze',
    title: 'One cloze card per clip in deck Clipboard::<citekey>',
    run: (clips) => {
      const { owned, verify, libraryId } = clipSources(clips);
      return withSuite('knowledge', async (k) => {
        const res = await k.addClipClozeCards(
          clips.map((c, i) => ({
            text: c.text, citekey: c.citekey, page: c.page, contentType: c.contentType, docId: owned[i]?.id ?? null,
          })), verify,
        );
        if (res === null) return setToast('Flashcards not saved. Check the source papers and storage, then retry. Your clips remain in the stack.');
        setToast(res.count ? `Created ${plural(res.count, 'card')} in ${res.deck}.` : 'No cards created: the clips are empty.');
        if (res.count && libraryId === state.activeLibraryId) shell.openKnowledgeSuiteNow('anki', 'top-right');
      }).then(() => undefined);
    },
  },
];

function canFollowClip(clip: Clip) {
  if (!clip.sourceDocId || clip.sourceLibraryId !== state.activeLibraryId) return false;
  const records = state.docs.filter((doc) => doc.id === clip.sourceDocId);
  return records.length === 1 && (!clip.citekey || records[0].citekey.toLowerCase() === clip.citekey.toLowerCase());
}

function clipCtx(): ClipStackCtx {
  return {
    onToast: setToast,
    onJump: (clip) => {
      const { sourceDocId: docId, page, sourceLibraryId: libraryId, sourcePdfId: pdfId, provenanceUrl: link } = clip;
      const records = state.docs.filter((doc) => doc.id === docId);
      if (!docId || !libraryId || !canFollowClip(clip)) {
        return setToast('Open the source library or recapture the passage to follow this link.');
      }
      if (!pdfSourceAvailable(records[0], { pdfId, page: page ?? undefined })) return setToast(UNAVAILABLE_PDF);
      const locator = clipLocator(link, { sourceDocId: docId, sourceLibraryId: libraryId, sourcePdfId: pdfId, page });
      const location = locator ? parseProvenanceUrl(locator) : null;
      shell.openDocInReader(docId, (location && location.page) || page || undefined);
      if (location?.rect) flashProvenanceRect({ ...location, pdfId }, libraryId);
    },
    copy: async (output, success) => {
      const ok = await writeInternal(output);
      if (ok && success) setToast(success);
      return ok;
    },
    insertAtCursor: insertIntoField,
    cursorLabel: () => (lastField && lastField.el.isConnected ? lastField.label : null),
    onCursorChange: (cb) => {
      cursorListeners.add(cb);
      return () => cursorListeners.delete(cb);
    },
    canJump: canFollowClip,
    targets: TARGETS,
  };
}

export function renderClipStackTab(container: HTMLElement): void {
  renderClipStackPane(container, clipCtx());
}

export function openClipStackPaneNow(): void {
  shell.openToolMdiTab('clipboard', undefined, undefined, state.dockLayout.focusedGroup === 'top-right' ? 'top-left' : 'top-right');
}

export function openClipPickerNow(): void {
  openClipPicker(clipCtx(), { onOpenPane: openClipStackPaneNow });
}

let installed = false;

/** Installs the document-level capture hooks once at startup. */
export function installClipStackCapture(): void {
  if (installed) return;
  installed = true;
  const protect = nativeSaveWarning('Wait for the clipboard save or review your unsaved clips in Clipboard Stack before closing.', clipClosePending);
  let showedPending = false;
  const checkRecovery = () => {
    protect();
    const waiting = unsavedClips().length;
    if (waiting && !showedPending) setToast('Open Clipboard Stack (Ctrl+Alt+V) to review a pending clip.');
    showedPending = waiting > 0;
  };
  subscribeClipStack(checkRecovery);
  subscribeClipStack((next) => outputs.observe(next));
  checkRecovery();
  document.addEventListener('copy', onClipboardEvent);
  document.addEventListener('cut', onClipboardEvent);
  document.addEventListener('dragstart', onStackDragStart, true);
  document.addEventListener('dragend', endStackDrag, true);
  document.addEventListener('dragover', guardEditorDrag, true);
  document.addEventListener('drop', guardEditorDrag, true);
  window.addEventListener('paste', onPasteEvent, true);
  window.addEventListener('paste', (event) => pendingStackPastes.get(event)?.());
  window.addEventListener('dragover', onClipDrag);
  window.addEventListener('drop', onClipDrag);
  window.addEventListener(FOLIO_CLIP_EVENT, onClipEvent);
  onTextCopied(onProgrammaticCopy);
  document.addEventListener('focusin', (e) => {
    const target = e.target as Element | null;
    const el = editableOf(target);
    if (el) rememberField(el);
    // Focus moved to another control outside the clipboard views: the caret target is gone.
    else if (target && !isClipUi(target)) setLastField(null);
  });
  // A click on blank space moves focus to <body> without a focusin; forget the field then too,
  // unless the click was inside the clipboard views (their buttons insert at the caret).
  document.addEventListener('pointerdown', (e) => {
    const target = e.target as Element | null;
    if (!target || isClipUi(target) || editableOf(target)) return;
    if (lastField && !lastField.el.contains(target)) setLastField(null);
  });
  document.addEventListener('selectionchange', () => {
    if (!lastField || lastField.el instanceof HTMLTextAreaElement || lastField.el instanceof HTMLInputElement) return;
    const sel = window.getSelection();
    if (sel && sel.rangeCount && lastField.el.contains(sel.anchorNode)) lastField.range = sel.getRangeAt(0).cloneRange();
  });
}

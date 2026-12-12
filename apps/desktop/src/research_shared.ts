import { noteSourceUrl } from './reader_clip_events';
import { literalNoteText as literal } from './literature_source';
import { activePdfId } from './pdf_file_details';
import { isChapterSource } from './source_metadata';
import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { isSampleDoc } from './sample_library';
import type { AtlasFilter } from './research_atlas_core';
import { sameProjectVersion, verifiedProject, sourceLocator } from './research_project';
import type { Evidence, Idea, ProjectPatch, ResearchLayout, ResearchProject, ResearchSection, Source } from './research_project';

export type ResearchTool = 'library' | 'matrix' | 'discourse' | 'discovery' | 'journals' | 'review' | 'copilot'
  | 'commands' | 'quick' | 'brainstorm' | 'notes' | 'anki' | 'writer' | 'themes' | 'submission' | 'clips';

/** A one-shot destination within a section. Ordinary navigation retains the last view. */
export type StudioStart = 'unchecked' | 'unassigned' | 'export' | 'decision' | 'missing' | 'choose' | 'project' | 'timeline';

/** A draft-only save can update the timestamp without refreshing the question,
 * evidence or brief on screen. Compare exactly what this action was based on. */
export function canFollowStep(studio: Studio, shown: ResearchProject, restore: string) {
  const { options } = studio;
  if (!options.isCurrent()) {
    // A peer import may have replaced both the workspace and its opener.
    // Never repaint the current catalog with a detached Studio snapshot.
    const current = document.querySelector<HTMLElement>(`.rs-root ${restore}`)
      ?? document.querySelector<HTMLElement>('.rs-root [data-guide], .rs-project-choice [data-project]');
    current?.focus();
    options.onToast(current ? 'The library changed. Review the updated project and try again.'
      : 'The library changed. Reopen Research Studio to continue.');
    return false;
  }
  const live = verifiedProject(options.libraryId, shown);
  if (live && sameProjectVersion(live, shown)) return true;
  options.onToast('The project changed. Review the latest steps before continuing.');
  studio.refresh(restore);
  return false;
}

export type VerifyDraft = (commit: () => boolean) => Promise<boolean>;
export type IdeaInput = { prompt?: string; paperIds?: string[]; text?: string; verify?: VerifyDraft };
export type SelectionHandoff = (verify: VerifyDraft) => void | Promise<void>;

/** A live DocRecord can be updated in place. A chart can freeze the sources
 * when showing a selection, before the user chooses a destination. */
export function selectionSources(studio: Studio, ids: Iterable<string>): VerifyDraft {
  return studio.options.sourceVerifier(new Map([...new Set(ids)].map((id) => [id, studio.byId.get(id)])));
}

/** Recheck a selection after the catalog read and at the destination lock.
 * Lists can supply IDs at click time, or a chart can supply its frozen view. */
export async function deliverSelection(studio: Studio, selected: Iterable<string> | VerifyDraft, button: HTMLButtonElement,
  restore: string, current: () => boolean, send: SelectionHandoff) {
  const { project, options } = studio;
  const live = () => button.isConnected && !button.disabled && current();
  const ready = () => live() && canFollowStep(studio, project, restore);
  if (!ready() || button.getAttribute('aria-busy') === 'true') return;
  const sources = typeof selected === 'function' ? selected : selectionSources(studio, selected);
  const verify: VerifyDraft = (commit) => sources(() => ready() && commit());
  button.setAttribute('aria-busy', 'true');
  try {
    // The catalog authorizes synchronous work only. Await an asynchronous
    // destination outside that read transaction and keep the action busy.
    let pending: Promise<void> | void = undefined;
    const ok = await verify(() => {
      pending = send(verify);
      return true;
    });
    await pending;
    if (!ok && live()) options.onToast('Could not verify the selection. Review the latest project and sources before continuing.');
  } finally {
    button.removeAttribute('aria-busy');
  }
}

export interface ResearchStudioOptions {
  initialGuide?: boolean;
  focusOnLaunch?: boolean;
  libraryId: string;
  isCurrent: (sourceIds?: string[]) => boolean;
  checkSources: (sourceIds: string[]) => Promise<boolean>;
  refreshSources: () => Promise<void>;
  sourceVerifier: (linked: ReadonlyMap<string, DocRecord | undefined>) => (action: () => boolean) => Promise<boolean>;
  libraryTitle: string;
  docs: DocRecord[];
  getExtra: (doc: DocRecord) => DocExtraUserMeta;
  readAnnotations?: (doc: DocRecord) => Promise<import('./reader_annotation_changes').ReportHighlight[] | undefined>;
  section: ResearchSection;
  initialDocId?: string;
  incomingPapers?: string[];
  initialSource?: Source;
  onClassic: () => void;
  onNavigate: (section: ResearchSection) => void;
  onOpen: (docId: string, page?: number, quote?: string, pdfId?: string) => void;
  onTool: (tool: ResearchTool) => void;
  onToast: (message: string) => void;
  onWriter: (text: string, captures?: import('./writing_ranges').TextRange[], bindings?: import('./writing_ranges').CitationBinding[],
    verify?: VerifyDraft) => void;
  onNote: (title: string, text: string, source?: 'draft', captures?: import('./writing_ranges').TextRange[],
    bindings?: import('./writing_ranges').CitationBinding[], verify?: VerifyDraft) => Promise<void>;
  onCard: (doc: DocRecord, front: string, back: string, evidenceId: string, verify?: VerifyDraft) => Promise<void>;
  onTable: (title: string, rows: string[][]) => void;
  onFocus: (goal: string, stillOpen?: () => boolean) => Promise<boolean>;
  onRefresh: () => void;
}

export interface Studio {
  options: ResearchStudioOptions;
  hasPendingDraft: () => boolean;
  project: ResearchProject;
  layout: ResearchLayout;
  /** All current sources keyed by their immutable library id. */
  byId: Map<string, DocRecord>;
  paperDocs: DocRecord[];
  save: (patch: ProjectPatch, sourceIds?: string[], preflight?: () => Promise<boolean>, verify?: VerifyDraft) => Promise<boolean>;
  refresh: (focusSelector?: string, afterSave?: 'saved') => Studio | undefined;
  /** Only after an explicit choice, creation, archive or recovery. */
  openProject: (id: string, section?: ResearchSection) => void;
  navigate: (section: ResearchSection, docId?: string, start?: StudioStart) => void;
  atlas: (filter: AtlasFilter) => void;
  capture: (source?: Source, existing?: Evidence, claim?: string) => void;
  idea: (input?: IdeaInput, existing?: Idea) => void;
  addTask: (text: string, docIds?: string[], verify?: VerifyDraft) => void;
  focus: (goal: string, stillOpen?: () => boolean) => void;
  editProject: () => void;
}

export function paperLabel(doc: DocRecord): string {
  return [doc.authors_display, doc.year, doc.venue].filter(Boolean).join(' · ');
}

export function paperTitle(doc: DocRecord): string {
  return doc.title.trim() || doc.citekey || 'Untitled reference';
}

export function sampleTag(id: string): SafeHtml {
  return isSampleDoc(id) ? html`<span class="rs-sample">Sample</span>` : html``;
}

export function paperButton(doc: DocRecord, page?: number): SafeHtml {
  return html`<button type="button" class="rs-link rs-paper-link" data-rs-open="${doc.id}" data-page="${page}" data-source-file="${page && activePdfId(doc)}">
    ${icon('book', 15)}<span>${paperTitle(doc)}${page ? ` · ${sourceLocator(page, isChapterSource(doc))}` : ''}</span>
  </button>`;
}

export function wirePaperButtons(host: HTMLElement, studio: Studio): void {
  host.querySelectorAll<HTMLButtonElement>('[data-rs-open]').forEach((el) => {
    el.addEventListener('click', () => {
      if (!canFollowStep(studio, studio.project, '[data-project]')) return;
      studio.options.onOpen(el.dataset.rsOpen!, Number(el.dataset.page) || undefined, undefined, el.dataset.sourceFile || undefined);
    });
  });
}

export function plural(count: number, singular: string, multiple = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : multiple}`;
}

export function emptyPanel(title: string, detail: string, actions: SafeHtml): SafeHtml {
  return html`<div class="rs-empty">
    <h3>${title}</h3><p>${detail}</p><div class="rs-actions">${actions}</div>
  </div>`;
}

export function formError(host: HTMLElement, message: string): void {
  const error = host.querySelector<HTMLElement>('[data-rs-error]');
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
}

/** Keep notes portable while preserving an exact Folio source link in the vault. */
export function sourceLink(doc: DocRecord, page?: number, libraryId?: string): string {
  const title = literal(paperTitle(doc).replace(/[\r\n]+/g, ' '));
  return `[${title}${page ? `, ${sourceLocator(page, isChapterSource(doc))}` : ''}](${noteSourceUrl(doc.id, page, libraryId, activePdfId(doc))})`;
}

export function clipText(value: string, length = 100): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length <= length ? clean : `${clean.slice(0, length - 1).trimEnd()}…`;
}

/** Apply the active Studio palette to both sides of the shared dialog chrome. */
export function themeStudioModal(body: HTMLElement, layout: ResearchLayout) {
  const bar = body.parentElement?.querySelector<HTMLElement>('.qiqqa-modal-titlebar');
  for (const el of [body, bar]) {
    if (!el) continue;
    el.classList.add('rs-scope');
    el.dataset.accent = layout.accent;
    el.dataset.typeSize = layout.typeSize;
  }
  const close = bar?.querySelector<HTMLButtonElement>('[data-close-modal]');
  if (close && !close.classList.contains('rs-close')) {
    close.className = 'rs-button is-quiet rs-close';
    setHtml(close, icon('close', 18));
  }
}

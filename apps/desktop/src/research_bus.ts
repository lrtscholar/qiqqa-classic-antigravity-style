import { localYmd } from './date_local';
import { activePdfId } from './pdf_file_details';
// v1.1.0 Unified Reactive Research Graph & Event Bus (DOM / suite glue).
//
// Observes the research graph after every persisted change, diffs it (research_bus_core.ts) and
// propagates highlights, box notes, tags, reading stages and citekey renames into the Obsidian
// literature notes, Synthesis Matrix, Anki/FSRS decks, Notion @Paper relations, Dataview, Citation
// Galaxy and Writer Pro bibliographies. Every propagated item keeps a folio:// provenance link back
// to the exact PDF page and bounding box.

import type { DocRecord, SrsCardItem } from './bridge';
import { syncMatrixHighlight } from './matrix_store';
import {
  buildResearchSnapshot,
  diffResearchSnapshots,
  matrixColumnForLabel,
  parseProvenanceUrl,
  provenanceUrl,
  citationStores,
  renameSuiteCitations,
  type Provenance,
  type ResearchEvent,
  type ResearchSnapshot,
  type SnapshotExtraInput,
} from './research_bus_core';
import { projectWrite } from './research_store_lock';
import { renameProjectCitations, unambiguousChanges, type KeyChange } from './research_renames';
import { getLoadedSuite, withSuite } from './suite_loader';
import { escapeHtml, openStudioModal } from './ui_modal';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import { editKnowledgeRecord } from './knowledge_store_lock';
import { renameClipSources } from './clip_stack_store';
import { editWritingRecord } from './writing_store_lock';
import { sourceLocator } from './research_project';
import { isChapterSource } from './source_metadata';

const BUS_KEY = 'folio_research_bus_v1';

export interface ResearchSyncRules {
  /** Refresh existing Obsidian literature notes when highlights/box notes/tags/stage change. */
  litNotesUpdate: boolean;
  /** Also create a literature note the first time a paper gets a highlight. */
  litNotesCreate: boolean;
  /** Route semantically coloured highlights into Synthesis Matrix cells. */
  matrix: boolean;
  /** Turn every new highlight into an FSRS cloze card. */
  anki: boolean;
  /** Follow verified key changes only in documents tied to this library. */
  citekeyRewrite: boolean;
}

export interface JournalEntry {
  ts: number;
  summary: string;
  targets: string[];
  prov?: Provenance;
}

interface BusPersisted {
  version: 1;
  rules: ResearchSyncRules;
  journal: JournalEntry[];
  /** docId → YYYY-MM-DD when the paper last moved into a "read" stage (feeds reading→writing nudges). */
  readLog: Record<string, string>;
}

const READ_STAGE_RE = /^(finished reading|read again|skim read|browsed)$/i;

const DEFAULT_RULES: ResearchSyncRules = {
  litNotesUpdate: true,
  litNotesCreate: false,
  matrix: true,
  anki: false,
  citekeyRewrite: true,
};

function loadBus(): BusPersisted {
  return loadLocalJson(
    BUS_KEY,
    'research sync rules and activity log',
    (v) => {
      const raw = asRecord(v) as Partial<BusPersisted> | null;
      if (!raw) return null;
      return {
        version: 1 as const,
        rules: { ...DEFAULT_RULES, ...(raw.rules ?? {}) },
        journal: Array.isArray(raw.journal) ? raw.journal.slice(0, 150) : [],
        readLog: raw.readLog && typeof raw.readLog === 'object' ? raw.readLog : {},
      };
    },
    () => ({ version: 1 as const, rules: { ...DEFAULT_RULES }, journal: [], readLog: {} })
  );
}

function saveBus(b: BusPersisted) {
  saveLocalJson(BUS_KEY, { ...b, journal: b.journal.slice(0, 150) }, 'the research sync rules and activity log');
}

export function getResearchSyncRules(): ResearchSyncRules {
  return loadBus().rules;
}

/** Papers that entered a read stage on or after `isoDate` (YYYY-MM-DD). */
export function countPapersReadSince(isoDate: string): number {
  return Object.values(loadBus().readLog).filter((d) => d >= isoDate).length;
}

export interface ResearchBusCtx {
  catalogWriteBlocked: () => boolean;
  getDocs: () => DocRecord[];
  /** Absent while a native catalog is partial or the browser library is still opening. */
  getLibraryId: () => string | undefined;
  getExtra: (d: DocRecord) => SnapshotExtraInput & {
    highlights?: { id: string; page: number; text: string; semanticLabel: string; color: string; comment: string; rects?: { left: number; top: number; width: number; height: number }[] }[];
  };
  /** Rewrites citekeys inside the shell's in-memory documents (Quick Word, manuscript, notes). */
  rewriteInMemoryCitekey: (changes: KeyChange[], libraryId: string) => number | Promise<number>;
  onNewSrsCards: (cards: SrsCardItem[]) => void;
  /** Re-renders visible suite panes so Notion/Dataview/Galaxy/Writer reflect the change. */
  onRefreshVisibleSuites: () => void;
  onOpenProvenance: (prov: Provenance) => void;
  onToast: (msg: string) => void;
}

let ctxRef: ResearchBusCtx | null = null;
let lastSnapshot: ResearchSnapshot | null = null;
let baselineLibrary: string | undefined;
let observeTimer: number | null = null;
let propagation = Promise.resolve();
const listeners = new Set<(events: ResearchEvent[]) => void>();

export function onResearchEvents(cb: (events: ResearchEvent[]) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function snapshotNow(): ResearchSnapshot {
  const ctx = ctxRef!;
  const docs = ctx.getDocs();
  const byId = new Map(docs.map((d) => [d.id, d]));
  return buildResearchSnapshot(docs, (id) => {
    const d = byId.get(id);
    return d ? ctx.getExtra(d) : undefined;
  });
}

export function installResearchBus(ctx: ResearchBusCtx) {
  ctxRef = ctx;
  rebaselineResearchGraph();
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-folio-prov]');
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    const prov = parseProvenanceUrl(a.dataset.folioProv || '', a.dataset.folioOwner);
    if (prov) ctx.onOpenProvenance(prov);
    else ctx.onToast('This source link is incomplete. Check it in the note editor.');
  });
}

/** Re-baselines without emitting (e.g. after the desktop vault replaces seed documents). */
export function rebaselineResearchGraph() {
  if (!ctxRef) return;
  lastSnapshot = snapshotNow();
  baselineLibrary = ctxRef.getLibraryId();
}

/** Schedules a diff of the research graph; call after any persisted mutation. */
export function observeResearchGraph() {
  if (!ctxRef) return;
  if (observeTimer !== null) window.clearTimeout(observeTimer);
  observeTimer = window.setTimeout(() => {
    observeTimer = null;
    // A committed browser retry schedules another observation. Leave the
    // original snapshot intact until the write has actually succeeded.
    if (ctxRef?.catalogWriteBlocked()) return;
    const next = snapshotNow();
    const previous = lastSnapshot;
    const libraryId = ctxRef?.getLibraryId();
    const events = previous && libraryId && baselineLibrary === libraryId ? diffResearchSnapshots(previous, next) : [];
    lastSnapshot = next;
    baselineLibrary = libraryId;
    if (previous && libraryId && events.length > 0) {
      // Serialize batches from rapid commits. Compare each with its own
      // committed catalog even if another write finishes while waiting.
      propagation = propagation.then(() => propagate(events, previous, next, libraryId)).catch(() => {
        ctxRef?.onToast('Could not update every linked entry. Review your citations before exporting.');
      });
    }
  }, 350);
}

async function propagate(events: ResearchEvent[], previous: ResearchSnapshot, next: ResearchSnapshot, libraryId: string) {
  const ctx = ctxRef!;
  if (ctx.getLibraryId() !== libraryId) return;
  const bus = loadBus();
  const rules = bus.rules;
  const docs = ctx.getDocs();
  const docById = new Map(docs.map((d) => [d.id, d]));
  const location = (prov: Provenance) => sourceLocator(prov.page, isChapterSource(docById.get(prov.docId)));
  const journal: JournalEntry[] = [];
  let needsSuiteRefresh = false;

  // 1. Citekey renames first so later steps write the new key.
  const renames = events.filter((ev) => ev.type === 'doc.citekey');
  const keyed = (snapshot: ResearchSnapshot) => Object.entries(snapshot).map(([id, d]) => ({ id, citekey: d.citekey }));
  const verified = rules.citekeyRewrite && renames.length ? unambiguousChanges(keyed(previous), keyed(next), renames) : [];
  const targets: string[] = [];
  if (verified.length) {
    const projects = await projectWrite(() => ctx.getLibraryId() === libraryId ? renameProjectCitations(libraryId, verified) : 0, 0);
    if (ctx.getLibraryId() !== libraryId) return;
    if (projects) targets.push(`${projects} Research Studio project(s)`);
    const clips = await renameClipSources(libraryId, verified, () => ctx.getLibraryId() === libraryId);
    if (ctx.getLibraryId() !== libraryId) return;
    if (clips) targets.push('Clipboard Stack');
    const stores = citationStores(libraryId);
    for (const key of Object.values(stores)) {
      let count = 0;
      const edit = (raw: Record<string, unknown>) => {
        if (ctx.getLibraryId() !== libraryId) return false;
        count = renameSuiteCitations(raw, key, libraryId, verified);
        return count > 0;
      };
      const subject = 'the renamed citation keys';
      const saved = key === stores.notes
        ? await editKnowledgeRecord(subject, edit)
        : await editWritingRecord(key, subject, edit);
      if (ctx.getLibraryId() !== libraryId) return;
      if (!saved || !count) continue;
      if (key === stores.notes) getLoadedSuite('knowledge')?.invalidateKnowledgeSuiteCache();
      targets.push(key === stores.notes ? 'Notes' : key === stores.office ? 'Office' : 'Synthesis Matrix');
    }
    if (await ctx.rewriteInMemoryCitekey(verified, libraryId)) targets.push('Manuscripts');
    if (ctx.getLibraryId() !== libraryId) return;
  }
  if (renames.length) needsSuiteRefresh = true;
  if (verified.length) {
    const summary = verified.map((ev) => `@${ev.from} → @${ev.to}`).join(', ');
    journal.push({ ts: Date.now(), summary, targets: targets.length ? targets : ['Library'] });
  }
  for (const ev of renames) {
    if (verified.some((change) => change.docId === ev.docId)) continue;
    const warning = rules.citekeyRewrite ? ' · Check citation ownership' : '';
    journal.push({ ts: Date.now(), summary: `@${ev.from} → @${ev.to}${warning}`, targets: ['Library'] });
  }

  // 1b. Reading-stage transitions feed the writing desk's reading→writing nudge.
  const today = localYmd();
  let readLogChanged = false;
  for (const ev of events) {
    if (ev.type === 'doc.stage' && READ_STAGE_RE.test(ev.to.trim())) {
      bus.readLog[ev.docId] = today;
      readLogChanged = true;
    }
  }
  if (readLogChanged) saveBus(bus);

  // 2. Annotation changes → literature notes, matrix, Anki.
  const touchedDocs = new Set<string>();
  for (const ev of events) {
    if (ev.type.startsWith('highlight.') || ev.type.startsWith('box.') || ev.type === 'doc.tags' || ev.type === 'doc.stage') {
      touchedDocs.add('prov' in ev ? ev.prov.docId : ev.docId);
    }
  }

  for (const ev of events) {
    const targets: string[] = [];
    if (rules.matrix && (ev.type === 'highlight.added' || ev.type === 'highlight.edited' || ev.type === 'highlight.removed')) {
      const { docId, annotationId, pdfId, page } = ev.prov;
      const old = annotationId && previous[docId]?.highlights[annotationId];
      const col = matrixColumnForLabel(ev.label);
      const oldCol = old && matrixColumnForLabel(old.label);
      const quote = ev.text.trim();
      const changed = ev.type !== 'highlight.edited' || !old || old.text !== ev.text || old.page !== page || col !== oldCol;
      if (changed && annotationId && (col || oldCol)) {
        const next = col && quote && ev.type !== 'highlight.removed'
          ? { column: col, page, quote, line: quote.replace(/[\r\n]+/g, ' ') + ' (' + location(ev.prov) + ')' }
          : undefined;
        const result = await syncMatrixHighlight(libraryId, docId, { annotationId, pdfId }, next);
        if (ctx.getLibraryId() !== libraryId) return;
        if (result === 'saved') targets.push(`Synthesis Matrix · ${col || oldCol}`);
        else if (result !== 'unchanged') ctx.onToast('The highlight could not update the Matrix. Review the saved cell.');
      }
    }
    if (ev.type === 'highlight.added' && rules.anki && ev.text.trim().length > 12) {
      const doc = docById.get(ev.prov.docId);
      if (doc) {
        const cards = await withSuite('knowledge', (k) =>
          k.autoGenerateAnkiDeckFromDocHighlights(doc, [{ page: ev.prov.page, text: ev.text, semanticLabel: ev.label, comment: ev.comment }])
        );
        if (cards?.length) {
          ctx.onNewSrsCards(cards);
          targets.push(`Anki · ${cards.length} card(s)`);
        }
      }
    }
    if (targets.length && ev.type !== 'doc.citekey') {
      journal.push({ ts: Date.now(), summary: describeEvent(ev, 'prov' in ev ? location(ev.prov) : ''), targets,
        prov: 'prov' in ev ? { ...ev.prov, libraryId } : undefined });
    }
  }

  if (rules.litNotesUpdate || rules.litNotesCreate) {
    for (const docId of touchedDocs) {
      const doc = docById.get(docId);
      if (!doc) continue;
      const k = await withSuite('knowledge', (m) => m);
      if (ctx.getLibraryId() !== libraryId) return;
      const exists = k.hasLiteratureNoteForDoc(doc, libraryId);
      const hasNewHighlight = events.some((e) => e.type === 'highlight.added' && e.prov.docId === docId);
      if (!exists && !(rules.litNotesCreate && hasNewHighlight)) continue;
      if (exists && !rules.litNotesUpdate) continue;
      const extra = ctx.getExtra(doc);
      const hls = (extra.highlights ?? []).map((h) => ({
        page: h.page,
        text: h.text,
        semanticLabel: h.semanticLabel,
        comment: h.comment,
        provUrl: provenanceUrl({
          libraryId,
          docId,
          pdfId: activePdfId(doc),
          citekey: doc.citekey,
          page: h.page,
          annotationId: h.id,
          rect: h.rects?.[0] ? { x: h.rects[0].left ?? 0, y: h.rects[0].top ?? 0, w: h.rects[0].width ?? 0, h: h.rects[0].height ?? 0 } : undefined,
        }),
      }));
      const r = await k.createOrUpdateLiteratureNoteForDoc(doc, hls, {
        silent: true, libraryId, existingOnly: !rules.litNotesCreate,
        isCurrent: () => ctx.getLibraryId() === libraryId,
      });
      if (ctx.getLibraryId() !== libraryId) return;
      if (!r) continue;
      journal.push({ ts: Date.now(), summary: `@${doc.citekey}: literature note ${r.needsReview ? 'ready for source review' : exists ? 'refreshed' : 'created'}`, targets: [`Obsidian · ${r.title}`] });
    }
  }

  if (events.some((e) => e.type === 'doc.tags' || e.type === 'doc.stage')) {
    needsSuiteRefresh = true;
    for (const ev of events) {
      if (ev.type === 'doc.tags') {
        journal.push({
          ts: Date.now(),
          summary: `@${ev.citekey}: tags ${[...ev.added.map((t) => `+${t}`), ...ev.removed.map((t) => `−${t}`)].join(' ')}`,
          targets: ['Notion @Paper', 'Dataview', 'Citation Galaxy'],
        });
      }
      if (ev.type === 'doc.stage') {
        journal.push({ ts: Date.now(), summary: `@${ev.citekey}: ${ev.from} → ${ev.to}`, targets: ['Notion @Paper', 'Dataview', 'Reading queue'] });
      }
    }
  }

  if (journal.length && !ctx.catalogWriteBlocked()) {
    const b = loadBus();
    b.journal = [...journal.reverse(), ...b.journal].slice(0, 150);
    saveBus(b);
    const msg = journal[0];
    ctx.onToast(`Synced ${msg.summary} → ${msg.targets.join(', ')}`);
  }
  for (const l of listeners) l(events);
  if (needsSuiteRefresh || journal.length) ctx.onRefreshVisibleSuites();
}

function describeEvent(ev: ResearchEvent, location: string): string {
  switch (ev.type) {
    case 'highlight.added':
      return `@${ev.prov.citekey} ${location}: “${ev.text.slice(0, 48)}${ev.text.length > 48 ? '…' : ''}”`;
    case 'highlight.removed':
      return `@${ev.prov.citekey} ${location}: highlight removed`;
    case 'highlight.edited':
      return `@${ev.prov.citekey} ${location}: highlight edited`;
    case 'box.added':
      return `@${ev.prov.citekey} ${location}: box note added`;
    case 'box.removed':
      return `@${ev.prov.citekey} ${location}: box note removed`;
    case 'doc.tags':
      return `@${ev.citekey}: tags changed`;
    case 'doc.stage':
      return `@${ev.citekey}: ${ev.to}`;
    case 'doc.citekey':
      return `@${ev.from} → @${ev.to}`;
  }
}

/** Draws a pulsing box over the provenance rectangle once the reader has rendered the page. */
export function flashProvenanceRect(prov: Provenance, libraryId: string, attempts = 30) {
  const sheet = Array.from(document.querySelectorAll<HTMLElement>(`[data-page-sheet="${prov.page}"][data-pane="primary"]`)).find((el) => {
    const reader = el.closest<HTMLElement>('[data-reader-document-id]');
    return el.offsetParent !== null && reader?.dataset.readerDocumentId === prov.docId &&
      reader.dataset.readerLibraryId === libraryId && (!prov.pdfId || prov.pdfId === reader.dataset.readerFileId);
  });
  if (!sheet) {
    if (attempts > 0) window.setTimeout(() => flashProvenanceRect(prov, libraryId, attempts - 1), 120);
    return;
  }
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  sheet.scrollIntoView({ block: 'center', behavior: motion ? 'instant' : 'smooth' });
  if (!prov.rect) return;
  const box = document.createElement('div');
  box.className = 'folio-prov-flash';
  box.setAttribute('aria-hidden', 'true');
  box.style.left = `${prov.rect.x * 100}%`;
  box.style.top = `${prov.rect.y * 100}%`;
  box.style.width = `${Math.max(0.02, prov.rect.w) * 100}%`;
  box.style.height = `${Math.max(0.012, prov.rect.h) * 100}%`;
  if (getComputedStyle(sheet).position === 'static') sheet.style.position = 'relative';
  sheet.appendChild(box);
  window.setTimeout(() => box.remove(), 2600);
}

export function openResearchSyncPanel() {
  const ctx = ctxRef;
  openStudioModal({
    id: 'research-sync-modal',
    title: 'Everything talks to everything: cross-suite sync & provenance',
    width: '820px',
    render: (body, h) => {
      const b = loadBus();
      const rule = (key: keyof ResearchSyncRules, label: string, hint: string) => `
        <label class="is-026d53c">
          <input type="checkbox" data-bus-rule="${key}" ${b.rules[key] ? 'checked' : ''}/>
          <span><strong>${label}</strong><br/><span class="is-81b933e">${hint}</span></span>
        </label>`;
      body.innerHTML = `
        <fieldset class="is-185e2e7">
          <legend class="is-e3ec02a">Sync rules</legend>
          ${rule('litNotesUpdate', 'Keep Obsidian literature notes in sync', 'Highlights, box notes, tags and stage flow into each paper’s literature note; your “Personal Synthesis” section is never touched.')}
          ${rule('litNotesCreate', 'Create a literature note on a paper’s first highlight', 'Off by default so the vault only grows when you ask.')}
          ${rule('matrix', 'Route coloured highlights into the Synthesis Matrix', 'Methodology → Method, Dataset/Code → Data, Result/Evidence/Key Claim → Finding, Critique → Limitations.')}
          ${rule('anki', 'Turn each new highlight into an FSRS cloze card', 'Off by default; cards land in the Anki deck with a page reference.')}
          ${rule('citekeyRewrite', 'Keep citations up to date in this library', 'Update clear matches in projects, linked notes, manuscripts, slides and edited matrix cells. Leave older files with no source library untouched.')}
          <p class="is-b9ea2cd">Notion @Paper relations, Dataview queries, Citation Galaxy nodes and Writer Pro bibliographies read papers live, so tags, stages and citekeys update there automatically.</p>
        </fieldset>
        <h3 class="is-a1128c3">Recent propagation (${b.journal.length})</h3>
        <ul class="is-9eced37">
          ${
            b.journal.length
              ? b.journal
                  .map(
                    (j, idx) => `<li class="is-560bfeb">
                      <span><span class="is-81b933e">${escapeHtml(new Date(j.ts).toLocaleString())}</span> · ${escapeHtml(j.summary)}<br/><span class="is-81b933e">→ ${escapeHtml(j.targets.join(' · '))}</span></span>
                      ${j.prov ? `<button class="aug-small-btn" data-bus-open="${idx}">Open source ↗</button>` : ''}
                    </li>`
                  )
                  .join('')
              : '<li class="is-81b933e">Highlight a passage or edit a citekey to see changes flow across suites.</li>'
          }
        </ul>`;
      body.querySelectorAll<HTMLInputElement>('[data-bus-rule]').forEach((cb) =>
        cb.addEventListener('change', () => {
          const cur = loadBus();
          cur.rules = { ...cur.rules, [cb.dataset.busRule as keyof ResearchSyncRules]: cb.checked };
          saveBus(cur);
          h.rerender();
        })
      );
      body.querySelectorAll<HTMLButtonElement>('[data-bus-open]').forEach((btn) =>
        btn.addEventListener('click', () => {
          // The button holds only an index; the provenance stays in memory, so no citekey
          // or path ever has to survive a round trip through an HTML attribute.
          const prov = b.journal[Number(btn.dataset.busOpen)]?.prov;
          if (!prov) return;
          h.close();
          ctx?.onOpenProvenance(prov);
        })
      );
    },
  });
}

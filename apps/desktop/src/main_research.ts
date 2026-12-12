// The Studio shares the existing Home tab. F1 still selects it. The user can switch
// between the two views for this window or make the Studio their startup view.
import { shell } from './app_shell';
import { setToast, state } from './app_state';
import { isTauriRuntime, type DocRecord } from './bridge';
import { browserLibraryStatus, browserSourcesAvailable, refreshBrowserSources, sourceVerifier } from './browser_library';
import { setFocusGoal, setTaskGoal } from './focus_goal';
import { html, setHtml } from './html_util';
import { clearPendingEvidence, evidenceTarget, setPendingEvidence } from './reader_evidence';
import { pdfPageWarning, pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
import { loadResearchLayout, type ResearchSection, type Source } from './research_project';
import type { CitationBinding, TextRange } from './writing_ranges';
import type { ResearchTool, VerifyDraft } from './research_shared';
import { loadSuite } from './suite_loader';
import { openStudioModal } from './ui_modal';
import { readAnnotationReportSource } from './main_doc_detail';

interface Request {
  guide?: boolean;
  initialDocId?: string;
  initialSource?: Source;
  incomingPapers?: string[];
  focus?: boolean;
}

let showStudio: boolean | undefined;
let section: ResearchSection = 'overview';
let pending: (Request & { libraryId: string }) | undefined;
let moduleLoaded: typeof import('./research_studio') | undefined;

export function openResearchStudio(page: ResearchSection = 'overview', request: Request = {}): void {
  showStudio = true;
  section = page;
  pending = { ...request, libraryId: state.activeLibraryId };
  shell.openToolMdiTab('start');
}

function classicHome(): void {
  showStudio = false;
  pending = undefined;
  shell.openToolMdiTab('start');
}

function openTool(tool: ResearchTool) {
  switch (tool) {
    case 'commands': return shell.openUniversalCommandPaletteNow();
    case 'quick': return shell.openQuickCaptureNow();
    case 'library': return shell.openToolMdiTab('library');
    case 'matrix': return shell.openToolMdiTab('matrix');
    case 'discourse': return shell.openToolMdiTab('discourse');
    case 'journals': return shell.openToolMdiTab('journals');
    case 'review': return shell.openToolMdiTab('review');
    case 'brainstorm': return shell.openToolMdiTab('canvas');
    case 'clips': return shell.openToolMdiTab('clipboard');
    case 'copilot': return shell.openCpuAiLabNow();
    case 'discovery': return shell.openOpenDiscoveryNow();
    case 'submission': return shell.openSubmissionDeskNow();
    case 'notes': return shell.openKnowledgeSuiteNow('obsidian');
    case 'anki': return shell.openKnowledgeSuiteNow('anki');
    case 'writer': return shell.openOfficeStatsLabNow('writer');
    case 'themes': return shell.openQuickAppearanceDrawerNow();
  }
}

function problem(action: string, error: unknown) {
  setToast(`Could not ${action}. ${error instanceof Error ? error.message : String(error)}`);
}

async function sendToNotes(title: string, text: string, libraryId: string, source?: 'draft', captured?: TextRange[],
  bindings?: CitationBinding[], verify?: VerifyDraft) {
  try {
    const k = await loadSuite('knowledge');
    if (libraryId !== state.activeLibraryId) {
      setToast('The library changed. Return to the project to create the note.');
      return;
    }
    if (!await k.createResearchNote(title, text, libraryId, source, captured, bindings, verify)) {
      setToast('Could not save a new note. Reopen the project and check the latest draft and its sources.');
      return;
    }
    setToast('Saved a new note in the vault inbox.');
    if (libraryId === state.activeLibraryId) shell.openKnowledgeSuiteNow('obsidian');
  } catch (err) {
    problem('create a note', err);
  }
}

async function makeCard(doc: DocRecord, front: string, back: string, evidenceId: string, verify?: VerifyDraft) {
  try {
    const k = await loadSuite('knowledge');
    const added = await k.addCardsToStudio([{
      id: `research-card-${evidenceId}`, deck_id: 'Default', card_kind: 'basic',
      source_label: doc.citekey ? `@${doc.citekey}` : doc.title, source_anchor_id: null,
      front, back, stability: 0, difficulty: 5, reps: 0, lapses: 0, state: 0, due_at_ms: Date.now(),
    }], ['research-studio', doc.citekey].filter(Boolean), verify);
    state.srsCards = [...k.studioCards()];
    setToast(added ? 'Created a flashcard in the Default deck.' : 'A flashcard for this entry already exists. Your review history is intact.');
  } catch (err) {
    problem('save the flashcard', err);
  }
}

async function offerWriterAppend(markdown: string, libraryId: string, docs: DocRecord[], captures?: TextRange[],
  bindings?: CitationBinding[], verify?: VerifyDraft) {
  try {
    const office = await loadSuite('office');
    const isCurrent = () => state.activeLibraryId === libraryId && docs === state.docs && researchCatalogStatus() === 'ready';
    if (!isCurrent()) {
      setToast('The library changed. Return to the project to send this draft.');
      return;
    }
    const snapshot = office.getWriterProSnapshot(docs, libraryId);
    if (!snapshot) {
      shell.openOfficeStatsLabNow('writer');
      setToast('Choose the Office file for this library, then send your project draft again.');
      return;
    }
    const title = snapshot.title || 'Untitled manuscript';
    openStudioModal({
      id: 'rs-send-to-writer', title: 'Append to Writer', width: '510px',
      render: (body, modal) => {
        body.classList.add('rs-scope', 'rs-dialog');
        body.dataset.accent = loadResearchLayout().accent;
        setHtml(body, html`<div class="rs-form">
          <p>Append this draft to the end of <strong>${title}</strong>? Your project keeps its own copy.</p>
          ${snapshot.isSample && html`<p class="rs-alert">The Office suite contains sample material. Check the manuscript before combining it with your work.</p>`}
          <details><summary>Current manuscript ending</summary><p class="rs-passage">${snapshot.bodyMarkdown.slice(-500) || 'Empty manuscript'}</p></details>
          <p role="alert" data-error class="rs-error" hidden></p>
          <div class="rs-actions">
            <button class="rs-button" data-cancel>Cancel</button>
            <button class="rs-button" data-open>Open Writer first</button>
            <button class="rs-button is-primary" data-append>Append draft</button>
          </div></div>`);
        body.querySelector('[data-cancel]')!.addEventListener('click', modal.close);
        body.querySelector('[data-open]')!.addEventListener('click', () => {
          modal.close();
          shell.openOfficeStatsLabNow('writer');
        });
        const append = body.querySelector<HTMLButtonElement>('[data-append]')!;
        append.addEventListener('click', async () => {
          const error = body.querySelector<HTMLElement>('[data-error]')!;
          if (append.disabled) return;
          append.disabled = true;
          append.textContent = 'Appending…';
          try {
            await office.appendToWriterProManuscript(docs, markdown, libraryId, {
              expected: snapshot, captures, bindings, verify, isCurrent: () => body.isConnected && isCurrent(),
            });
          } catch (reason) {
            error.textContent = reason instanceof Error ? reason.message : 'Could not save the Writer manuscript. Your project draft is still available.';
            error.hidden = false;
            append.disabled = false;
            append.textContent = 'Append draft';
            return;
          }
          if (!body.isConnected || !isCurrent()) return;
          modal.close();
          shell.openOfficeStatsLabNow('writer');
          setToast(`Appended the draft to “${title}”.`);
        });
      },
    });
  } catch (err) {
    problem('open Writer', err);
  }
}

function jumpToPaper(libraryId: string, id: string, page?: number, quote?: string, pdfId?: string) {
  const doc = state.docs.find((d) => d.id === id);
  if (state.activeLibraryId !== libraryId || !doc) {
    setToast('That paper is unavailable in the current library.');
    return;
  }
  if (!pdfSourceAvailable(doc, { page, pdfId })) return setToast(pdfPageWarning(doc, { page, pdfId }) ?? UNAVAILABLE_PDF);
  const target = evidenceTarget(libraryId, doc);
  if (page && quote && doc.doc_kind === 'pdf') setPendingEvidence(target, page, quote);
  else clearPendingEvidence(target);
  shell.openDocInReader(id, doc.doc_kind === 'vanilla' ? undefined : page);
}

/** Do not compute a chart or allow a write against the startup page of a larger library. */
export function researchCatalogStatus(): 'ready' | 'error' | 'loading' {
  if (isTauriRuntime()) {
    if (state.nativeCatalogLoad) return state.nativeCatalogLoad;
    // A completed empty desktop bootstrap can leave the labeled sample library visible.
    return state.citationLibraryLoad?.libraryId === state.activeLibraryId ? 'ready' : 'loading';
  }
  const status = browserLibraryStatus();
  return status === 'failed' ? 'error' : status === 'loading' ? 'loading' : 'ready';
}

function renderCatalogStatus(container: HTMLElement, status: 'loading' | 'error'): void {
  const failed = status === 'error';
  setHtml(container, html`<div class="rs-scope rs-root" data-accent="spruce" data-rs-loading>
    <div class="rs-content"><div class="rs-empty">
      <h2>Research Studio</h2>
      <p role="status">${failed ? 'Could not load the full library. Retry to open your projects and charts.' : 'Loading your library…'}</p>
      <div class="rs-actions">
        ${failed && html`<button class="rs-button is-primary" data-rs-retry>Retry</button>`}
        <button class="rs-button" data-rs-classic>Classic Home</button>
      </div>
    </div></div>
  </div>`);
  container.querySelector('[data-rs-classic]')!.addEventListener('click', classicHome);
  container.querySelector('[data-rs-retry]')?.addEventListener('click', () => {
    if (!isTauriRuntime()) {
      window.location.reload();
      return;
    }
    renderCatalogStatus(container, 'loading');
    void shell.hydrateFromNativeDesktop().then((ok) => {
      if (!ok && container.querySelector('[data-rs-loading]')) renderCatalogStatus(container, 'error');
    }).catch((error) => {
      problem('reload the library', error);
      if (container.querySelector('[data-rs-loading]')) renderCatalogStatus(container, 'error');
    });
  });
}

/** A stale lazy load must never replace a different tab or consume the next
 * reader selection if the user switches libraries during the first import. */
export function renderResearchHome(container: HTMLElement): boolean {
  if (!(showStudio ?? loadResearchLayout().home)) return false;
  const libraryId = state.activeLibraryId;
  const status = researchCatalogStatus();
  if (status !== 'ready') {
    renderCatalogStatus(container, status);
    return true;
  }
  const request = pending;
  const mount = (module: typeof import('./research_studio')) => {
    if (libraryId !== state.activeLibraryId || request !== pending) return;
    const latest = researchCatalogStatus();
    if (latest !== 'ready') return renderCatalogStatus(container, latest);
    const target = request?.libraryId === libraryId ? request : undefined;
    pending = undefined;
    const docs = state.docs;
    module.mountResearchStudio(container, {
      isCurrent: (ids) => {
        if (!container.isConnected || state.activeLibraryId !== libraryId || researchCatalogStatus() !== 'ready') return false;
        // The browser can receive unrelated rows while this dialog is open.
        // The live catalog is authoritative even while its redraw is deferred.
        if (docs !== state.docs && (isTauriRuntime() || !document.getElementById('rs-editor'))) return false;
        if (!ids?.length) return true;
        const missing = new Set(ids);
        for (const doc of state.docs) {
          missing.delete(doc.id);
          if (!missing.size) return true;
        }
        return false;
      },
      sourceVerifier, refreshSources: refreshBrowserSources,
      checkSources: async (ids) => isTauriRuntime() || browserSourcesAvailable(ids),
      libraryId, libraryTitle: state.libraries.find((l) => l.id === libraryId)?.title ?? 'Current library',
      docs, getExtra: shell.getDocExtra, section,
      readAnnotations: state.usingNativeVaultDocs && isTauriRuntime() ? async (doc) => {
        if (state.activeLibraryId !== libraryId || state.docs !== docs) return;
        const source = await readAnnotationReportSource([doc]);
        if (source?.native && !source.expired()) return source.highlights.get(doc);
      } : undefined,
      focusOnLaunch: !!target && !target.focus && !target.guide && !target.initialDocId &&
        !target.initialSource && !target.incomingPapers?.length,
      initialGuide: target?.guide, initialDocId: target?.initialDocId, initialSource: target?.initialSource, incomingPapers: target?.incomingPapers,
      onClassic: classicHome,
      onNavigate: (next) => { section = next; },
      onOpen: (id, page, quote, pdfId) => jumpToPaper(libraryId, id, page, quote, pdfId),
      onTool: openTool, onToast: setToast,
      onWriter: (text, spans, bindings, verify) => void offerWriterAppend(text, libraryId, docs, spans, bindings, verify),
      onNote: (title, text, source, spans, bindings, verify) => sendToNotes(title, text, libraryId, source, spans, bindings, verify),
      onCard: makeCard,
      onTable: shell.sendMatrixToIronCalcTab,
      onFocus: async (goal, stillOpen) => {
        if (stillOpen) {
          const result = await setTaskGoal(goal, stillOpen);
          if (result === 'saved') return true;
          if (result !== 'superseded') {
            setToast(result === 'stale' ? 'Home tasks changed. Choose an open task again.'
              : result === 'unsaved' ? 'Could not save the goal. Check local storage access.'
              : 'Review the current focus goal before replacing it.');
          }
          return false;
        }
        if (!await setFocusGoal(goal)) {
          setToast('Goal not saved. Check the Focus panel for a pending edit.');
          return false;
        }
        return true;
      },
      onRefresh: () => shell.renderWorkspace(),
    });
    shell.mountFirstRunModeChoice(container);
    if (target?.focus) module.showFocusPanel(container);
  };
  if (moduleLoaded) mount(moduleLoaded);
  else {
    const marker = document.createElement('p');
    marker.textContent = 'Opening Research Studio…';
    container.replaceChildren(marker);
    void import('./research_studio').then((module) => {
      moduleLoaded = module;
      if (marker.isConnected && marker.parentElement === container) mount(module);
    }).catch((err) => {
      if (!marker.isConnected) return;
      problem('open Research Studio', err);
      classicHome();
    });
  }
  return true;
}

// Flashcard (FSRS-6) view and the Review tab (citation network, screening queue).
import { getSelectedDoc, setToast, state } from './app_state';
import { html, rawHtml, setHtml } from './html_util';
import type { AppState } from './app_state';
import { shell } from './app_shell';
import {
  desktopStep,
  invokeDesktop,
  invokeDesktopOrThrow,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  triggerBrowserDownload,
} from './bridge';
import type {
  CitationNetworkDto,
  ExpeditionDto,
  SchedulePreviewDto,
  ScreeningDoc,
  ScreeningQueueDto,
  SrsCardItem,
} from './bridge';
import { checkCitationLink } from './citation_link';
import { SEED_SCREENING_POOL } from './data';
import { screeningCsv, type ScreeningDecision } from './screening_core';
import { installScreeningKeys, renderScreeningCard, renderScreeningSidebar, wireScreeningCard, type ScreeningWiring } from './screening_panel';
import { conflictsIn, loadWorkflow, queueFor, saveWorkflow, voteOutcome, type ReviewVote, type ReviewWorkflow } from './review_workflow';
import { renderConflicts, renderDualBar, renderDualCardNote, renderExtraction, renderFullText, renderStageTabs, wireReviewPanels } from './review_panels';
import { newId } from './new_id';
import { drawLiveCitationNetwork, renderLiveExpeditionHtml } from './discovery';
import type { RenderedGraphNode } from './discovery';
import { computeFsrs6PreviewAllRatings } from './fsrs6_core';

let renderedCitationNodes: RenderedGraphNode[] = [];
// ============================================================================
// Active Recall (FSRS-6 interval previews from the Rust fsrs crate + Card Creator + Anki .apkg Import)
// ============================================================================

function toNativeSrsCard(c: SrsCardItem) {
  return {
    id: c.id,
    deck_id: c.deck_id ?? `deck-${state.activeLibraryId}`,
    source_anchor_id: c.source_anchor_id ?? null,
    card_kind: c.card_kind,
    front_md: c.front,
    back_md: c.back,
    occlusion_json: null,
    state: c.state ?? 0,
    stability: c.stability,
    difficulty: c.difficulty,
    due_at_ms: c.due_at_ms ?? Date.now(),
    last_review_ms: null,
    reps: c.reps,
    lapses: c.lapses ?? 0,
    suspended: false,
    anki_guid: null,
    deleted_hlc: null,
  };
}

export async function refreshSrsIntervalPreview() {
  if (!isTauriRuntime() || state.srsCards.length === 0) return;
  const card = state.srsCards[state.srsIdx % state.srsCards.length];
  const prev = await invokeDesktop<SchedulePreviewDto>('preview_srs_card_intervals', {
    card: toNativeSrsCard(card),
  });
  state.srsPreview = prev;
  if (state.tab === 'srs' && state.srsShowAnswer) {
    shell.renderWorkspace();
  }
}

/** FSRS-6 interval preview computed in the webview, in days, for the four ratings. */
function localSrsIntervalPreview(card: SrsCardItem) {
  const all = computeFsrs6PreviewAllRatings(card, undefined, 0.9);
  const days = (r: 1 | 2 | 3 | 4) => Math.max(0, all[r].intervalDays);
  return { again_days: days(1), hard_days: days(2), good_days: days(3), easy_days: days(4) };
}

function fmtDays(days: number): string {
  if (days < 0.5) return `${Math.max(5, Math.round(days * 24 * 60))} min`;
  return `${Math.max(1, Math.round(days))} d`;
}

export function renderSrsView(container: HTMLElement) {
  const card = state.srsCards[state.srsIdx % Math.max(1, state.srsCards.length)] ?? null;
  // Interval labels come from the desktop scheduler when it answered, otherwise from the same
  // FSRS-6 formulas run here, never from a made-up rule of thumb.
  const prev = state.srsPreview ?? (card ? localSrsIntervalPreview(card) : null);
  const againLbl = prev ? fmtDays(prev.again_days) : '';
  const hardLbl = prev ? fmtDays(prev.hard_days) : '';
  const goodLbl = prev ? fmtDays(prev.good_days) : '';
  const easyLbl = prev ? fmtDays(prev.easy_days) : '';

  setHtml(container, html`
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Active Recall &amp; Incremental Reading</h1>
        <span class="workspace-subtitle">FSRS-6 scheduling · interval previews · Anki .apkg import and export · AnkiConnect</span>
      </div>
      <div class="toolbar">
        <button class="btn btn-primary" id="btn-toggle-creator">${state.srsShowCreator ? 'Close Creator' : '+ New Card'}</button>
        <button class="btn" id="btn-import-apkg">Import Anki .apkg</button>
        <button class="btn" id="btn-export-apkg">Export Anki .apkg</button>
        <button class="btn" id="btn-push-ankiconnect">Push via AnkiConnect</button>
        ${card ? html`<button class="btn" id="btn-next-card">Skip (${state.srsIdx + 1}/${state.srsCards.length})</button>` : ''}
      </div>
    </div>

    <div class="srs-stage">
      ${
        state.srsShowCreator
          ? html`
        <div class="inline-form-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;">Create New FSRS Flashcard</strong>
            <select id="new-card-kind" class="select-ctrl">
              <option value="basic">Basic Q&amp;A</option>
              <option value="cloze">Cloze Deletion</option>
              <option value="math_formula">LaTeX Formula</option>
              <option value="image_occlusion">Image Occlusion Labels</option>
            </select>
          </div>
          <input id="new-card-front" class="enrich-input" placeholder="Front prompt / question..." />
          <textarea id="new-card-back" rows="3" class="enrich-input" placeholder="Back answer (for Image Occlusion, comma-separated labels)..."></textarea>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn btn-primary" id="btn-save-new-card">Save FSRS Card</button>
          </div>
        </div>
      `
          : ''
      }

      ${
        card
          ? html`
        <div class="srs-card-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <span class="kind-chip kind-epub">${card.card_kind.replace('_', ' ')}</span>
            <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--accent-portal);">
              Anchor: ${card.source_label}
            </span>
          </div>

          <div style="font-family:var(--font-serif);font-size:19px;line-height:1.5;margin-bottom:14px;">
            ${card.front}
          </div>

          ${
            card.occlusion_labels
              ? html`
            <div class="occlusion-diagram">
              <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);margin-bottom:10px;">
                IMAGE OCCLUSION MASK (Click masked boxes to reveal labels):
              </div>
              <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
                ${card.occlusion_labels
                  .map((lbl, idx) => {
                    const open = state.revealedOcclusions.has(idx) || state.srsShowAnswer;
                    return html`${idx > 0 ? ' → ' : ''}<span class="occlusion-mask ${open ? 'revealed' : ''}" data-occ="${idx}">${open ? lbl : html`[ Occluded #${idx + 1} ]`}</span>`;
                  })}
              </div>
            </div>
          `
              : ''
          }

          ${
            state.srsShowAnswer
              ? html`
            <hr style="border:none;border-top:1px solid var(--border-hairline);margin:16px 0;" />
            <div style="font-family:var(--font-serif);font-size:16px;color:var(--ink-secondary);line-height:1.6;">
              ${card.back}
            </div>
            <div class="rating-bar">
              <button class="rating-btn" data-rate="1"><strong>1 · Again</strong><span>${againLbl}</span></button>
              <button class="rating-btn" data-rate="2"><strong>2 · Hard</strong><span>${hardLbl}</span></button>
              <button class="rating-btn" data-rate="3"><strong>3 · Good</strong><span>${goodLbl}</span></button>
              <button class="rating-btn" data-rate="4"><strong>4 · Easy</strong><span>${easyLbl}</span></button>
            </div>
          `
              : html`
            <div style="margin-top:18px;">
              <button class="btn btn-primary" id="btn-reveal-ans" style="width:100%;justify-content:center;padding:10px;">
                Show answer and FSRS-6 intervals
              </button>
            </div>
          `
          }

          <div style="margin-top:16px;font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);display:flex;justify-content:space-between;">
            <span>Stability S = ${card.stability.toFixed(1)} d · Difficulty D = ${card.difficulty.toFixed(1)}</span>
            <span>Reps: ${card.reps}</span>
          </div>
        </div>
      `
          : html`<div class="srs-card-box">No flashcards are due right now. Click <strong>+ New Card</strong> or highlight a passage in the Reader to make one.</div>`
      }
    </div>
  `);

  document.getElementById('btn-toggle-creator')?.addEventListener('click', () => {
    state.srsShowCreator = !state.srsShowCreator;
    shell.renderWorkspace();
  });

  document.getElementById('btn-save-new-card')?.addEventListener('click', async () => {
    const front = (document.getElementById('new-card-front') as HTMLInputElement | null)?.value.trim();
    const back = (document.getElementById('new-card-back') as HTMLTextAreaElement | null)?.value.trim();
    const kind = ((document.getElementById('new-card-kind') as HTMLSelectElement | null)?.value ||
      'basic') as SrsCardItem['card_kind'];
    if (!front || !back) {
      setToast('Enter both Front and Back for the flashcard');
      return;
    }
    let savedId = `card-new-${Date.now()}`;
    if (isTauriRuntime()) {
      const saved = await desktopStep<{ id: string }>(
        'create_flashcard_simple',
        { libraryId: state.activeLibraryId, sourceAnchorId: null, front, back, kind },
        'save the flashcard',
        setToast
      );
      if (!saved.ok) return;
      savedId = saved.value.id;
    }
    state.srsCards.unshift({
      id: savedId,
      card_kind: kind,
      source_label: 'Custom Studio Card',
      front,
      back,
      stability: 0,
      difficulty: 0,
      reps: 0,
      occlusion_labels:
        kind === 'image_occlusion'
          ? back
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
    });
    state.srsIdx = 0;
    state.srsShowCreator = false;
    state.srsShowAnswer = false;
    setToast(isTauriRuntime() ? 'Created a new flashcard.' : 'Created a new flashcard for this browser session.');
    shell.renderApp();
  });

  document.getElementById('btn-import-apkg')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Anki .apkg deck import runs natively via SQLite inside Tauri Desktop');
      return;
    }
    const files = await pickNativeFiles({
      title: 'Import Anki Deck (.apkg)',
      multiple: false,
      extensions: ['apkg'],
    });
    if (!files || files.length === 0) return;
    const imported = await desktopStep<unknown[]>(
      'import_apkg_file',
      { libraryId: state.activeLibraryId, filePath: files[0] },
      'import the Anki deck',
      setToast
    );
    if (!imported.ok) return;
    await shell.hydrateFromNativeDesktop(true);
    const n = imported.value.length;
    setToast(`Imported ${n} flashcard${n === 1 ? '' : 's'} from the Anki deck.`);
  });

  document.getElementById('btn-reveal-ans')?.addEventListener('click', () => {
    state.srsShowAnswer = true;
    void refreshSrsIntervalPreview();
    shell.renderWorkspace();
  });

  document.getElementById('btn-next-card')?.addEventListener('click', () => {
    state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
    state.srsShowAnswer = false;
    state.srsPreview = null;
    state.revealedOcclusions.clear();
    void refreshSrsIntervalPreview();
    shell.renderWorkspace();
  });

  document.getElementById('btn-export-apkg')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Export Anki .apkg Deck',
        defaultPath: 'folio-studio-deck.apkg',
        extensions: ['apkg'],
      });
      if (!outPath) return;
      const sz = await desktopStep<number>(
        'export_library_apkg_to_file',
        { deckName: 'Folio Studio Research', outputPath: outPath },
        'export the Anki deck',
        setToast
      );
      if (!sz.ok) return;
      setToast(`Exported the Anki deck (${sz.value} bytes) to ${outPath}`);
    } else {
      setToast('Anki .apkg export runs in the desktop app; this browser preview cannot write the file.');
    }
  });

  if (card) {
    document.getElementById('btn-push-ankiconnect')?.addEventListener('click', async () => {
      if (!isTauriRuntime()) {
        setToast('Sending cards to Anki runs in the desktop app.');
        return;
      }
      const res = await desktopStep<number>(
        'push_card_ankiconnect',
        { deckName: 'Folio Studio', card: toNativeSrsCard(card) },
        'send the card to Anki (open Anki with the AnkiConnect add-on and try again)',
        setToast
      );
      if (res.ok) setToast(`Sent the card to Anki (note ID ${res.value}).`);
    });

    container.querySelectorAll<HTMLElement>('[data-occ]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.occ);
        if (state.revealedOcclusions.has(idx)) state.revealedOcclusions.delete(idx);
        else state.revealedOcclusions.add(idx);
        shell.renderWorkspace();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const r = Number(btn.dataset.rate) as 1 | 2 | 3 | 4;
        let where = 'in this browser session';
        if (isTauriRuntime()) {
          const res = await desktopStep<{
            stability: number;
            difficulty: number;
            reps: number;
            state: number;
            due_at_ms: number;
          }>(
            'review_flashcard',
            { card: toNativeSrsCard(card), rating: r, durationMs: 2400 },
            'save the review',
            setToast
          );
          if (!res.ok) return;
          card.stability = res.value.stability;
          card.difficulty = res.value.difficulty;
          card.reps = res.value.reps;
          card.state = res.value.state;
          card.due_at_ms = res.value.due_at_ms;
          where = 'to the library';
        } else {
          // Same FSRS-6 formulas as the desktop scheduler, kept only for this browser session.
          const next = computeFsrs6PreviewAllRatings(card, undefined, 0.9)[r];
          card.stability = next.nextStability;
          card.difficulty = next.nextDifficulty;
          card.reps = (card.reps ?? 0) + 1;
          card.state = next.nextState;
          card.due_at_ms = next.nextDueMs;
          card.lapses = next.nextLapses;
        }
        state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
        state.srsShowAnswer = false;
        state.srsPreview = null;
        state.revealedOcclusions.clear();
        const days = Math.max(0, Math.round((card.due_at_ms ?? Date.now()) - Date.now()) / 86_400_000);
        setToast(
          `Review saved ${where}. Next review ${days < 1 ? 'later today' : `in about ${Math.round(days)} day${Math.round(days) === 1 ? '' : 's'}`}.`
        );
        shell.renderWorkspace();
      });
    });
  }
}

// ============================================================================
// Real ASReview ELAS + Local Citation Network + Expedition c-TF-IDF / AutoTags
// ============================================================================

export async function refreshReviewTabFromRust() {
  if (!isTauriRuntime()) return;
  if (state.reviewSubtab === 'elas') {
    const q = await invokeDesktop<ScreeningQueueDto>('get_screening_queue', {
      libraryId: state.activeLibraryId,
      modelPreset: state.screeningModelPreset,
    });
    if (q && q.items.length > 0) {
      state.screeningPool = q.items.map((it) => ({
        id: it.doc_id,
        title: it.title,
        authors: it.authors,
        year: it.year,
        venue: it.venue,
        abstract_text: it.abstract_text,
        score: it.score,
        decision: it.decision,
        reason: it.reason ?? '',
      }));
      state.consecutiveExcludes = q.consecutive_irrelevant;
      state.stoppingSuggested = q.stopping_suggested;
      if (state.tab === 'review') shell.renderWorkspace();
    }
  } else if (state.reviewSubtab === 'citations') {
    const net = await invokeDesktop<CitationNetworkDto>('get_citation_network_view', {
      libraryId: state.activeLibraryId,
    });
    if (net) {
      state.liveCitationNet = net;
      if (state.tab === 'review') shell.renderWorkspace();
    }
  } else if (state.reviewSubtab === 'expedition') {
    const exp = await invokeDesktopReporting<ExpeditionDto>('run_expedition_and_autotags', {
      libraryId: state.activeLibraryId,
      whitelist: state.autoTagRules.whitelist,
      blacklist: state.autoTagRules.blacklist,
      numThemes: 3,
      persistTags: false,
    }, setToast);
    if (exp) {
      state.liveExpedition = exp;
      if (state.tab === 'review') shell.renderWorkspace();
    }
  }
}

/** Decisions this session, newest last, so Undo (U) can restore the previous state. */
const screeningUndo: { id: string; decision: ScreeningDecision; reason: string }[] = [];

// Two-reviewer screening, full text and extraction (stored in folio_review_workflow_v1).
// Kept per review project (one per library), on this device only.
let reviewWf: { project: string; w: ReviewWorkflow } | null = null;
const reviewProject = (): string => `review-${state.activeLibraryId}`;
const workflow = (): ReviewWorkflow => {
  const project = reviewProject();
  if (reviewWf?.project !== project) {
    reviewWf = { project, w: loadWorkflow(project) };
    dualUndo.length = 0;
  }
  return reviewWf.w;
};
// Save to the project the workflow was loaded for, even if the library changed since.
const persistWorkflow = (w: ReviewWorkflow): boolean => saveWorkflow(reviewWf?.w === w ? reviewWf.project : reviewProject(), w);
const dualUndo: { id: string; reviewer: 0 | 1; prev: ReviewVote | null; prevFinal: ScreeningDecision; prevReason: string }[] = [];

/** Records the active reviewer's vote; when both agree the decision is final, when they differ it is a conflict. */
async function recordDualVote(w: ReviewWorkflow, doc: ScreeningDoc, dec: ScreeningDecision, reason: string): Promise<void> {
  const r = w.dual.active;
  const pair = (w.votes[doc.id] ??= [null, null]);
  dualUndo.push({ id: doc.id, reviewer: r, prev: pair[r], prevFinal: doc.decision, prevReason: doc.reason ?? '' });
  if (dualUndo.length > 50) dualUndo.shift();
  pair[r] = dec === 0 ? null : { decision: dec, reason: dec === -1 ? reason : '', at: Date.now() };
  if (!persistWorkflow(w)) return;
  const out = voteOutcome(pair);
  if (out.kind === 'agree') {
    await saveScreeningDecision(doc, out.decision, out.reason);
    return;
  }
  const other = w.dual.reviewers[1 - r];
  setToast(out.kind === 'conflict' ? `The votes on "${doc.title.slice(0, 40)}" differ: resolve it under Conflicts.` : `Vote saved for ${w.dual.reviewers[r]}; waiting for ${other}.`);
  shell.renderApp();
}

async function undoDualVote(w: ReviewWorkflow): Promise<void> {
  const last = dualUndo.pop();
  const doc = last ? state.screeningPool.find((d) => d.id === last.id) : undefined;
  if (!last || !doc) {
    setToast('Nothing to undo.');
    return;
  }
  (w.votes[doc.id] ??= [null, null])[last.reviewer] = last.prev;
  if (!persistWorkflow(w)) return;
  if (doc.decision !== last.prevFinal) await saveScreeningDecision(doc, last.prevFinal, last.prevReason);
  else shell.renderApp();
  setToast(`Undid ${w.dual.reviewers[last.reviewer]}'s vote on "${doc.title.slice(0, 40)}".`);
}

async function saveReviewCsv(name: string, csv: string, what: string): Promise<void> {
  if (isTauriRuntime()) {
    const outPath = await pickNativeSavePath({ title: `Export ${what}`, defaultPath: name, extensions: ['csv'] });
    if (!outPath) return;
    const wrote = await desktopStep<number>('write_text_file', { outputPath: outPath, content: csv }, 'save the file', setToast);
    if (wrote.ok) setToast(`Exported ${what} -> ${outPath}`);
  } else {
    triggerBrowserDownload(name, new TextEncoder().encode(csv), 'text/csv');
    setToast(`Downloaded ${what}`);
  }
}

/** Saves one screening decision (with its exclusion reason) and re-renders. Returns false when saving failed. */
async function saveScreeningDecision(doc: ScreeningDoc, dec: ScreeningDecision, reason: string): Promise<boolean> {
  if (isTauriRuntime() && state.usingNativeVaultDocs) {
    const res = await desktopStep<ScreeningQueueDto>(
      'record_screening_decision',
      {
        libraryId: state.activeLibraryId,
        docId: doc.id,
        decision: dec,
        predictedScore: doc.score,
        modelPreset: state.screeningModelPreset,
        reason,
      },
      'save the screening decision',
      setToast
    );
    if (!res.ok) return false;
    const updated = res.value;
    state.screeningPool = updated.items.map((it) => ({
      id: it.doc_id,
      title: it.title,
      authors: it.authors,
      year: it.year,
      venue: it.venue,
      abstract_text: it.abstract_text,
      score: it.score,
      decision: it.decision,
      reason: it.reason ?? '',
    }));
    state.consecutiveExcludes = updated.consecutive_irrelevant;
    state.stoppingSuggested = updated.stopping_suggested;
  } else {
    doc.decision = dec;
    doc.reason = dec === -1 ? reason : '';
    if (dec === 1) state.consecutiveExcludes = 0;
    else if (dec === -1) state.consecutiveExcludes += 1;
  }
  const left = state.screeningPool.filter((d) => d.decision === 0).length;
  const what = dec === 1 ? 'Included' : dec === -1 ? `Excluded${reason ? ` (${reason})` : ''}` : dec === 2 ? 'Marked maybe' : 'Cleared the decision on';
  setToast(`${what}: "${doc.title.slice(0, 40)}". ${left} left to screen.`);
  shell.renderApp();
  return true;
}

export function renderReviewView(container: HTMLElement) {
  const included = state.screeningPool.filter((d) => d.decision === 1).length;
  const excluded = state.screeningPool.filter((d) => d.decision === -1).length;
  const maybe = state.screeningPool.filter((d) => d.decision === 2).length;
  const unscreened = state.screeningPool
    .filter((d) => d.decision === 0)
    .sort((a, b) => b.score - a.score);
  const wf = workflow();
  const dualOn = wf.dual.on;
  const nextDoc = (dualOn ? queueFor(wf, state.screeningPool)[0] : unscreened[0]) ?? null;
  const canUndo = dualOn ? dualUndo.length > 0 : screeningUndo.length > 0;
  const pctDone = Math.round(((included + excluded + maybe) / Math.max(1, state.screeningPool.length)) * 100);
  const selDoc = getSelectedDoc();

  const titleMap = {
    elas: 'Systematic Review — Real Rust ASReview ELAS',
    citations: 'Local Citation Network (PageRank + Leiden)',
    expedition: 'Expedition c-TF-IDF Themes & YAKE AutoTags',
  };
  const subMap = {
    elas: 'CPU TF-IDF + Double-Balanced Linear SVM / Naive Bayes Active Learning',
    citations: 'petgraph PageRank · Co-Citation · Bibliographic Coupling · OpenCitations / OpenAlex',
    expedition: 'Deterministic Spherical K-Means + c-TF-IDF + YAKE Whitelist/Blacklist',
  };

  setHtml(container, html`
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">${titleMap[state.reviewSubtab]}</h1>
        <span class="workspace-subtitle">${subMap[state.reviewSubtab]}</span>
      </div>
      <div class="toolbar">
        ${
          state.reviewSubtab === 'elas'
            ? html`
          <select id="elas-model-select" class="select-ctrl">
            <option value="elas_ultra" ${state.screeningModelPreset === 'elas_ultra' ? 'selected' : ''}>Model: ELAS-Ultra (Linear SVM)</option>
            <option value="naive_bayes" ${state.screeningModelPreset === 'naive_bayes' ? 'selected' : ''}>Model: TF-IDF Naive Bayes</option>
          </select>
          <button class="btn" id="btn-export-prisma">Export PRISMA CSV</button>
        `
            : ''
        }
        ${
          state.reviewSubtab === 'citations'
            ? html`<button class="btn" id="btn-link-manual-cit">+ Link Papers</button>${
                selDoc
                  ? html`<button class="btn btn-primary" id="btn-fetch-live-cits">Fetch Citations for @${selDoc.citekey}</button>`
                  : ''
              }`
            : ''
        }
        <button class="btn ${state.reviewSubtab === 'elas' ? 'active-toggle' : ''}" id="sub-elas">ELAS Screening (${unscreened.length})</button>
        <button class="btn ${state.reviewSubtab === 'citations' ? 'active-toggle' : ''}" id="sub-cit">Citation Graph</button>
        <button class="btn ${state.reviewSubtab === 'expedition' ? 'active-toggle' : ''}" id="sub-exp">Expedition &amp; AutoTags</button>
      </div>
    </div>

    ${
      state.reviewSubtab === 'elas'
        ? html`
      <div class="split-library">
        <div class="pane" style="padding:20px 26px;">
          ${renderStageTabs(wf, state.screeningPool)}
          ${
            wf.stage === 'conflicts' && dualOn
              ? renderConflicts(wf, state.screeningPool)
              : wf.stage === 'fulltext'
                ? renderFullText(wf, state.screeningPool)
                : wf.stage === 'extract'
                  ? renderExtraction(wf, state.screeningPool)
                  : nextDoc
              ? html`
            ${dualOn ? renderDualCardNote(wf, nextDoc) : ''}
            ${renderScreeningCard(nextDoc, canUndo)}
          `
              : html`
            <div class="srs-card-box">
              <h2 style="font-family:var(--font-serif);margin-top:0;">${dualOn ? `Nothing left for ${wf.dual.reviewers[wf.dual.active]} to screen` : 'Screening Queue Complete'}</h2>
              <p>Included ${included}, maybe ${maybe}, excluded ${excluded}${dualOn ? `, ${conflictsIn(wf, state.screeningPool).length} conflict(s) to resolve` : ''}. Revisit the Maybe pile on the right, assess included records under Full text, or sync the counts into the PRISMA flow diagram (Office lab → PRISMA).</p>
              <div style="display:flex;gap:8px;">
                ${state.screeningPool.every((d) => d.id.startsWith('scr-')) ? html`<button class="btn btn-primary" id="btn-reset-screen">Reset practice records</button>` : ''}
                <button class="btn" id="btn-screen-undo" ${canUndo ? '' : 'disabled'}>Undo last</button>
              </div>
            </div>
          `
          }
        </div>
        <div class="pane" style="background:var(--bg-surface);">
          <div class="inspector-section">
            <h4>Stopping Rule Diagnostics</h4>
            <div style="margin-bottom:8px;">Screened: <strong>${included + excluded + maybe} / ${state.screeningPool.length}</strong> (${pctDone}%)</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pctDone}%"></div></div>
            <div style="margin-top:10px;font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
              <div>Included: ${included} · Maybe: ${maybe} · Excluded: ${excluded}</div>
              <div>Consecutive Excludes: ${state.consecutiveExcludes}${state.stoppingSuggested ? ' (STOPPING RULE REACHED)' : ''}</div>
              <div>Engine: Rust folio-review (${state.screeningModelPreset})</div>
            </div>
          </div>
          ${renderDualBar(wf, state.screeningPool)}
          ${renderScreeningSidebar(state.screeningPool)}
          <div class="inspector-section">
            <h4>Top Ranked Unscreened Queue</h4>
            ${unscreened
              .slice(0, 12)
              .map(
                (u) => html`
              <div style="padding:6px 0;border-bottom:1px solid var(--border-hairline);font-size:12px;">
                <span style="font-family:var(--font-mono);color:var(--accent-primary);">${(u.score * 100).toFixed(0)}%</span>
                ${u.title.slice(0, 52)}
              </div>`
              )
              }
          </div>
        </div>
      </div>
    `
        : state.reviewSubtab === 'citations'
          ? html`
      <div class="split-library">
        <div class="pane" style="position:relative;overflow:hidden;">
          <canvas id="citation-canvas" class="board-canvas"></canvas>
        </div>
        <div class="pane" style="background:var(--bg-surface);">
          <div class="inspector-section">
            <h4>Citation Graph Summary</h4>
            <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
              ${
                state.liveCitationNet
                  ? html`Nodes: ${state.liveCitationNet.analysis.nodes.length} · Edges: ${state.liveCitationNet.edges.length} · Leiden Communities: ${state.liveCitationNet.analysis.community_count}`
                  : isTauriRuntime()
                    ? 'Not computed yet: the citation network has not loaded for this library.'
                    : 'Not computed: the citation network is built by the desktop app.'
              }
            </div>
          </div>
          ${
            state.selectedCitationNode
              ? html`
            <div class="inspector-section">
              <h4>Selected Node Metrics</h4>
              <div style="font-family:var(--font-serif);font-weight:600;margin-bottom:4px;">${state.selectedCitationNode.label}</div>
              <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
                Key: ${state.selectedCitationNode.work_key}<br/>
                PageRank: ${state.selectedCitationNode.pagerank.toFixed(4)}<br/>
                In-Degree (Cited By): ${state.selectedCitationNode.in_degree} · Out-Degree: ${state.selectedCitationNode.out_degree}<br/>
                Leiden Community: #${state.selectedCitationNode.community_id + 1}
              </div>
            </div>
          `
              : html`<div class="inspector-section"><div style="font-size:12px;color:var(--ink-muted);">Click any node in the graph to inspect its PageRank, citation degrees, and Leiden community.</div></div>`
          }
          <div class="inspector-section">
            <h4>Top Co-Citations (Foundational Classics)</h4>
            ${
              (state.liveCitationNet?.analysis.top_cocitations ?? []).length === 0
                ? html`<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--ink-muted);">Enrich papers by DOI or click Fetch Citations above to populate co-citation pairs.</div>`
                : state.liveCitationNet!.analysis.top_cocitations
                    .slice(0, 5)
                    .map(
                      (p) =>
                        html`<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:3px 0;">• ${p.work_a.slice(0, 22)} ↔ ${p.work_b.slice(0, 22)} (${p.shared_count})</div>`
                    )
                    
            }
          </div>
          <div class="inspector-section">
            <h4>Top Bibliographic Coupling</h4>
            ${
              (state.liveCitationNet?.analysis.top_bib_coupling ?? []).length === 0
                ? html`<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--ink-muted);">Papers sharing outgoing references appear here automatically.</div>`
                : state.liveCitationNet!.analysis.top_bib_coupling
                    .slice(0, 5)
                    .map(
                      (p) =>
                        html`<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:3px 0;">• ${p.work_a.slice(0, 22)} ↔ ${p.work_b.slice(0, 22)} (${p.shared_count})</div>`
                    )
                    
            }
          </div>
        </div>
      </div>
    `
          : rawHtml(renderLiveExpeditionHtml(state.docs, state.autoTagRules, state.liveExpedition))
    }
  `);

  document.getElementById('sub-elas')?.addEventListener('click', () => {
    state.reviewSubtab = 'elas';
    shell.renderWorkspace();
    void refreshReviewTabFromRust();
  });
  document.getElementById('sub-cit')?.addEventListener('click', () => {
    state.reviewSubtab = 'citations';
    shell.renderWorkspace();
    void refreshReviewTabFromRust();
  });
  document.getElementById('sub-exp')?.addEventListener('click', () => {
    state.reviewSubtab = 'expedition';
    shell.renderWorkspace();
    void refreshReviewTabFromRust();
  });

  document.getElementById('elas-model-select')?.addEventListener('change', (e) => {
    state.screeningModelPreset = (e.target as HTMLSelectElement)
      .value as AppState['screeningModelPreset'];
    void refreshReviewTabFromRust();
  });

  document.getElementById('btn-export-prisma')?.addEventListener('click', async () => {
    const csv = screeningCsv(state.screeningPool);
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Export PRISMA Screening Decisions CSV',
        defaultPath: 'prisma-screening.csv',
        extensions: ['csv'],
      });
      if (!outPath) return;
      const wrote = await desktopStep<number>(
        'write_text_file',
        { outputPath: outPath, content: csv },
        'save the file',
        setToast
      );
      if (!wrote.ok) return;
      setToast(`Exported PRISMA CSV (${state.screeningPool.length} records) -> ${outPath}`);
    } else {
      triggerBrowserDownload('prisma-screening.csv', new TextEncoder().encode(csv), 'text/csv');
      setToast('Downloaded PRISMA screening CSV');
    }
  });

  document.getElementById('btn-link-manual-cit')?.addEventListener('click', async () => {
    const citing = window.prompt('Citing paper (citekey or DOI):', selDoc?.citekey || '');
    if (!citing || !citing.trim()) return;
    const cited = window.prompt('Cited paper (citekey or DOI):', '');
    if (!cited || !cited.trim()) return;
    const check = checkCitationLink(state.docs, citing, cited);
    if (!check.ok) {
      setToast(check.message);
      return;
    }
    if (!isTauriRuntime()) {
      setToast('Citation links are saved by the desktop app. Nothing was saved in this browser preview.');
      return;
    }
    try {
      const updated = await invokeDesktopOrThrow<CitationNetworkDto>('add_manual_citation_edge', {
        libraryId: state.activeLibraryId,
        citingKey: check.citing.citekey,
        citedKey: check.cited.citekey,
      });
      state.liveCitationNet = updated;
      setToast(`Saved citation link: @${check.citing.citekey} cites @${check.cited.citekey}`);
      shell.renderWorkspace();
    } catch (err) {
      setToast(`Could not save the citation link: ${String(err)}`);
    }
  });

  document.getElementById('btn-fetch-live-cits')?.addEventListener('click', async () => {
    if (!selDoc || !isTauriRuntime()) {
      setToast('Live OpenCitations/OpenAlex citation graph fetcher runs inside Tauri Desktop');
      return;
    }
    setToast(`Fetching backward & forward citations for @${selDoc.citekey}...`);
    try {
      const added = await invokeDesktopOrThrow<number>('fetch_live_citations_for_doc', {
        libraryId: state.activeLibraryId,
        docId: selDoc.id,
      });
      setToast(`Added ${added} real citation edge(s) to the citation graph.`);
      await refreshReviewTabFromRust();
    } catch (err) {
      setToast(`Citation fetch note: ${String(err)}`);
    }
  });

  const wiring: ScreeningWiring = {
    nextDoc,
    pool: state.screeningPool,
    decide: async (doc, dec, reason) => {
      if (wf.dual.on) {
        await recordDualVote(wf, doc, dec, reason);
        return;
      }
      const before = { id: doc.id, decision: doc.decision, reason: doc.reason ?? '' };
      if (await saveScreeningDecision(doc, dec, reason)) {
        if (dec !== 0) screeningUndo.push(before);
        if (screeningUndo.length > 50) screeningUndo.shift();
      }
    },
    undo: async () => {
      if (wf.dual.on) {
        await undoDualVote(wf);
        return;
      }
      const last = screeningUndo.pop();
      const doc = last ? state.screeningPool.find((d) => d.id === last.id) : undefined;
      if (!last || !doc) {
        setToast('Nothing to undo.');
        return;
      }
      if (await saveScreeningDecision(doc, last.decision, last.reason)) setToast(`Undid the decision on "${doc.title.slice(0, 40)}".`);
      else screeningUndo.push(last);
    },
  };
  wireScreeningCard(container, wiring);
  installScreeningKeys(() => (state.tab === 'review' && state.reviewSubtab === 'elas' && wf.stage === 'ta' ? wiring : null));
  wireReviewPanels(container, {
    w: wf,
    pool: state.screeningPool,
    commit: () => {
      persistWorkflow(wf);
      shell.renderApp();
    },
    decideFinal: (doc, dec, reason) => saveScreeningDecision(doc, dec, reason),
    openDoc: (id) => shell.openDocInReader(id),
    download: (name, text) => void saveReviewCsv(name, text, 'the extraction table'),
    toast: setToast,
    newId: () => newId('exf'),
  });

  document.getElementById('btn-reset-screen')?.addEventListener('click', () => {
    state.screeningPool = structuredClone(SEED_SCREENING_POOL);
    state.consecutiveExcludes = 0;
    state.stoppingSuggested = false;
    shell.renderApp();
  });

  document.getElementById('btn-run-expedition-rust')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Real Rust Spherical K-Means c-TF-IDF + YAKE AutoTags run inside Tauri Desktop');
      return;
    }
    setToast('Computing c-TF-IDF Expedition clusters & persisting YAKE AutoTags...');
    const exp = await invokeDesktopReporting<ExpeditionDto>('run_expedition_and_autotags', {
      libraryId: state.activeLibraryId,
      whitelist: state.autoTagRules.whitelist,
      blacklist: state.autoTagRules.blacklist,
      numThemes: 3,
      persistTags: true,
    }, setToast);
    if (exp) {
      state.liveExpedition = exp;
      await shell.hydrateFromNativeDesktop(true);
      setToast(`Found ${exp.themes.length} themes and updated the automatic tags on ${exp.tags_updated} papers.`);
      shell.renderWorkspace();
    }
  });

  document.getElementById('btn-add-whitelist')?.addEventListener('click', () => {
    const inp = document.getElementById('input-whitelist-term') as HTMLInputElement | null;
    const term = inp?.value.trim().toLowerCase();
    if (term && !state.autoTagRules.whitelist.includes(term)) {
      state.autoTagRules.whitelist.push(term);
      setToast(`Added "${term}" to AutoTags whitelist`);
      shell.renderWorkspace();
    }
  });
  document.getElementById('btn-add-blacklist')?.addEventListener('click', () => {
    const inp = document.getElementById('input-blacklist-term') as HTMLInputElement | null;
    const term = inp?.value.trim().toLowerCase();
    if (term && !state.autoTagRules.blacklist.includes(term)) {
      state.autoTagRules.blacklist.push(term);
      setToast(`Suppressed "${term}" in AutoTags blacklist`);
      shell.renderWorkspace();
    }
  });

  if (state.reviewSubtab === 'citations') {
    const canvas = document.getElementById('citation-canvas') as HTMLCanvasElement | null;
    if (canvas) {
      renderedCitationNodes = drawLiveCitationNetwork(
        canvas,
        state.liveCitationNet,
        state.selectedCitationNode?.work_key ?? null
      );
      canvas.onclick = (ev) => {
        const rect = canvas.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        const hit = renderedCitationNodes.find((n) => Math.hypot(n.x - x, n.y - y) <= n.rad + 6);
        if (hit) {
          state.selectedCitationNode = hit;
          shell.renderWorkspace();
        }
      };
    }
  }
}

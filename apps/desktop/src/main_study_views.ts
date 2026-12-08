// The Review tab (citation network, screening queue).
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
  pickNativeSavePath,
  triggerBrowserDownload,
} from './bridge';
import type {
  CitationNetworkDto,
  ExpeditionDto,
  ScreeningDoc,
  ScreeningQueueDto,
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

let renderedCitationNodes: RenderedGraphNode[] = [];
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

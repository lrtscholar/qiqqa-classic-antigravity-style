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
  ScreeningQueueDto,
} from './bridge';
import { checkCitationLink } from './citation_link';
import { SEED_SCREENING_POOL } from './data';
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

export function renderReviewView(container: HTMLElement) {
  const included = state.screeningPool.filter((d) => d.decision === 1).length;
  const excluded = state.screeningPool.filter((d) => d.decision === -1).length;
  const unscreened = state.screeningPool
    .filter((d) => d.decision === 0)
    .sort((a, b) => b.score - a.score);
  const nextDoc = unscreened[0] ?? null;
  const pctDone = Math.round(((included + excluded) / Math.max(1, state.screeningPool.length)) * 100);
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
          ${
            nextDoc
              ? html`
            <div class="srs-card-box">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <span class="kind-chip kind-pdf">ELAS PRIORITY SCORE: ${(nextDoc.score * 100).toFixed(0)}%</span>
                <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">${nextDoc.venue} (${nextDoc.year || 'n.d.'})</span>
              </div>
              <h2 style="font-family:var(--font-serif);margin:0 0 6px;">${nextDoc.title}</h2>
              <div style="font-size:12px;color:var(--ink-muted);margin-bottom:12px;">${nextDoc.authors}</div>
              <p style="font-family:var(--font-serif);font-size:15px;line-height:1.65;">${nextDoc.abstract_text || 'No abstract extracted yet — inspect full PDF or enrich by DOI.'}</p>
              <div style="display:flex;gap:10px;margin-top:18px;">
                <button class="btn btn-primary" id="btn-screen-inc" style="flex:1;justify-content:center;padding:10px;">✓ Include (Relevant)</button>
                <button class="btn" id="btn-screen-exc" style="flex:1;justify-content:center;padding:10px;">✕ Exclude (Irrelevant)</button>
              </div>
            </div>
          `
              : html`
            <div class="srs-card-box">
              <h2 style="font-family:var(--font-serif);margin-top:0;">Screening Queue Complete</h2>
              <p>Included ${included} records, excluded ${excluded} records. Export PRISMA CSV above or reset decisions.</p>
              <button class="btn btn-primary" id="btn-reset-screen">Reset Screening Pool</button>
            </div>
          `
          }
        </div>
        <div class="pane" style="background:var(--bg-surface);">
          <div class="inspector-section">
            <h4>Stopping Rule Diagnostics</h4>
            <div style="margin-bottom:8px;">Screened: <strong>${included + excluded} / ${state.screeningPool.length}</strong> (${pctDone}%)</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pctDone}%"></div></div>
            <div style="margin-top:10px;font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
              <div>Included: ${included} · Excluded: ${excluded}</div>
              <div>Consecutive Excludes: ${state.consecutiveExcludes}${state.stoppingSuggested ? ' (STOPPING RULE REACHED)' : ''}</div>
              <div>Engine: Rust folio-review (${state.screeningModelPreset})</div>
            </div>
          </div>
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
    const csv = [
      'doc_id,title,year,venue,score,decision',
      ...state.screeningPool.map(
        (d) =>
          `"${d.id}","${d.title.replaceAll('"', '""')}",${d.year},"${d.venue.replaceAll('"', '""')}",${d.score.toFixed(4)},${d.decision === 1 ? 'include' : d.decision === -1 ? 'exclude' : 'unscreened'}`
      ),
    ].join('\n');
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

  if (nextDoc) {
    const submitDecision = async (dec: 1 | -1) => {
      if (isTauriRuntime() && state.usingNativeVaultDocs) {
        const res = await desktopStep<ScreeningQueueDto>(
          'record_screening_decision',
          {
            libraryId: state.activeLibraryId,
            docId: nextDoc.id,
            decision: dec,
            predictedScore: nextDoc.score,
            modelPreset: state.screeningModelPreset,
          },
          'save the screening decision',
          setToast
        );
        if (!res.ok) return;
        const updated = res.value;
        {
          state.screeningPool = updated.items.map((it) => ({
            id: it.doc_id,
            title: it.title,
            authors: it.authors,
            year: it.year,
            venue: it.venue,
            abstract_text: it.abstract_text,
            score: it.score,
            decision: it.decision,
          }));
          state.consecutiveExcludes = updated.consecutive_irrelevant;
          state.stoppingSuggested = updated.stopping_suggested;
          setToast(
            `Saved. Re-ranked the ${state.screeningPool.filter((d) => d.decision === 0).length} records still to screen.`
          );
          shell.renderApp();
          return;
        }
      }
      nextDoc.decision = dec;
      state.consecutiveExcludes = dec === 1 ? 0 : state.consecutiveExcludes + 1;
      setToast(dec === 1 ? `Included "${nextDoc.title.slice(0, 32)}..."` : `Excluded paper`);
      shell.renderApp();
    };
    document.getElementById('btn-screen-inc')?.addEventListener('click', () => void submitDecision(1));
    document.getElementById('btn-screen-exc')?.addEventListener('click', () => void submitDecision(-1));
  }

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

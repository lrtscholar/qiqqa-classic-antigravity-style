// Split workspace citation map pane.

import { onAppearanceChange } from './theme_appearance';
import { checkCitationLink } from './citation_link';
import { invokeDesktopOrThrow, isTauriRuntime, type CitationNetworkDto } from './bridge';
import { drawLiveCitationNetwork, type RenderedGraphNode } from './discovery';
import { wordSourceIndex } from './word_citation_plan';
import { WRITER_KEY } from './writing_citations';
import { copyText } from './copy_text';
import { type SplitPaneConfig, type SplitWorkspaceHostCtx } from './split_workspace_state';
import { escapeHtml } from './html_util';

export function mountCitationMapSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx,
  rerenderWorkspace: () => void
) {
  let selectedKey: string | null = null;
  let renderedNodes: RenderedGraphNode[] = [];

  const renderMap = () => {
    controlsEl.innerHTML = `
      <select class="inline-select" data-cfilter>
        <option value="all" ${pane.citEdgeFilter === 'all' ? 'selected' : ''}>All Citations</option>
        <option value="backward" ${pane.citEdgeFilter === 'backward' ? 'selected' : ''}>Backward Refs</option>
        <option value="forward" ${pane.citEdgeFilter === 'forward' ? 'selected' : ''}>Forward Cited-By</option>
      </select>
      <button class="btn" data-clink-btn>+ Link Papers</button>
    `;

    const selNode = renderedNodes.find((n) => n.work_key === selectedKey) || null;
    bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;">
        <div style="display:flex;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border-hairline);background:var(--bg-surface-2);align-items:center;flex-wrap:wrap;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
          ${
            selNode
              ? `<span><strong>${escapeHtml(selNode.label)}</strong> · PR ${(selNode.pagerank * 100).toFixed(1)}% · In ${selNode.in_degree} / Out ${selNode.out_degree}</span>
                 <button class="btn btn-primary" data-ccite style="padding:2px 8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-left:auto;">Cite in Word and copy</button>
                 <button class="btn" data-copen style="padding:2px 8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">Open in P1</button>`
              : `<span style="color:var(--ink-muted);">Click any node to inspect citation links, open in Pane 1, or insert a citation into your Word doc.</span>`
          }
        </div>
        <div style="flex:1;position:relative;overflow:hidden;">
          <canvas data-ccanvas style="width:100%;height:100%;display:block;cursor:pointer;"></canvas>
        </div>
      </div>
    `;

    controlsEl.querySelector<HTMLSelectElement>('[data-cfilter]')?.addEventListener('change', (e) => {
      pane.citEdgeFilter = (e.target as HTMLSelectElement).value as SplitPaneConfig['citEdgeFilter'];
      renderMap();
    });

    controlsEl.querySelector('[data-clink-btn]')?.addEventListener('click', async () => {
      const citing = window.prompt('Citing paper (citekey or DOI):', '');
      if (!citing || !citing.trim()) return;
      const cited = window.prompt('Cited paper (citekey or DOI):', '');
      if (!cited || !cited.trim()) return;
      const check = checkCitationLink(ctx.docs, citing, cited);
      if (!check.ok) {
        ctx.onToast(check.message);
        return;
      }
      if (!isTauriRuntime()) {
        ctx.onToast('Citation links are saved by the desktop app. Nothing was saved in this browser preview.');
        return;
      }
      try {
        const net = await invokeDesktopOrThrow<CitationNetworkDto>('add_manual_citation_edge', {
          libraryId: ctx.libraryId,
          citingKey: check.citing.citekey,
          citedKey: check.cited.citekey,
        });
        ctx.citationNet = net;
        ctx.onCitationNetChange(net);
        ctx.onToast(`Saved citation link: @${check.citing.citekey} cites @${check.cited.citekey}`);
        renderMap();
      } catch (err) {
        ctx.onToast(`Could not save the citation link: ${String(err)}`);
      }
    });

    bodyEl.querySelector('[data-ccite]')?.addEventListener('click', async () => {
      if (!selNode) return;
      const matches = ctx.docs.filter((d) => d.id === selNode.work_key
        || d.citekey.toLowerCase() === selNode.work_key.toLowerCase()
        || d.doi && d.doi.toLowerCase() === selNode.work_key.toLowerCase());
      const source = matches[0];
      const citekey = source?.citekey;
      if (matches.length !== 1 || !citekey || !WRITER_KEY.test(citekey)
          || wordSourceIndex(ctx.docs).get(citekey.toLowerCase())?.id !== source.id) {
        ctx.onToast('Select a paper with a unique citation key in this library before citing it.');
        return;
      }
      if (!bodyEl.isConnected || !ctx.onWordReplace || ctx.isWordCurrent?.(ctx.wordDoc) === false) {
        ctx.onToast('The draft changed. Reopen Quick Word to continue.');
        return;
      }
      const draft = structuredClone(ctx.wordDoc);
      const token = `[@${citekey}]`;
      const at = draft.blocks.findIndex((b) => b.generatedList);
      draft.blocks.splice(at < 0 ? draft.blocks.length : at, 0, {
        kind: 'paragraph', text: token, formatted: [{ start: 0, text: token, keys: [citekey], docIds: [source.id] }],
      });
      const [next, copied] = await Promise.all([ctx.onWordReplace(draft), copyText(token)]);
      ctx.onToast(`${next ? 'Inserted ' + token + ' in Word.' : 'The draft changed. No citation was inserted.'} ${
        copied.ok ? 'Copied the citation.' : 'Could not copy the citation.'}`);
      rerenderWorkspace();
    });

    bodyEl.querySelector('[data-copen]')?.addEventListener('click', () => {
      if (!selNode) return;
      const matchDoc = ctx.docs.find(
        (d) =>
          d.citekey.toLowerCase() === selNode.work_key.toLowerCase() ||
          (d.doi && d.doi.toLowerCase() === selNode.work_key.toLowerCase()) ||
          d.id === selNode.work_key
      );
      if (matchDoc) {
        ctx.wsState.panes[0].kind = 'doc';
        ctx.wsState.panes[0].docId = matchDoc.id;
        ctx.wsState.panes[0].page = 1;
        ctx.onPersistState();
        ctx.onToast(`Opened "${matchDoc.title.slice(0, 32)}" in Pane 1`);
        rerenderWorkspace();
      } else {
        ctx.onToast(`Paper "${selNode.label}" is an external reference — import its PDF/DOI to read locally`);
      }
    });

    const canvas = bodyEl.querySelector<HTMLCanvasElement>('[data-ccanvas]');
    if (!canvas) return;
    // Filter edges if Backward/Forward selected around selectedKey
    let netView = ctx.citationNet;
    if (netView && selectedKey && pane.citEdgeFilter !== 'all') {
      const filteredEdges = netView.edges.filter((e) =>
        pane.citEdgeFilter === 'backward'
          ? e.citing_work_key === selectedKey
          : e.cited_work_key === selectedKey
      );
      netView = { ...netView, edges: filteredEdges };
    }

    const draw = () => {
      renderedNodes = drawLiveCitationNetwork(canvas, netView, selectedKey);
    };
    onAppearanceChange(canvas, draw);
    requestAnimationFrame(draw);

    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const hit = renderedNodes.find((n) => Math.hypot(n.x - x, n.y - y) <= n.rad + 6);
      selectedKey = hit ? hit.work_key : null;
      renderMap();
    });
  };

  renderMap();
}

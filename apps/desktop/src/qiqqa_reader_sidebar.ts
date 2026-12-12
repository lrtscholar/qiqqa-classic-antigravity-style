// Reader left InfoBar: duplicates, online databases, links, citations, keywords, themes and portals.
import { escapeHtml, getQiqqaTopicColour } from './qiqqa_widgets';
import type { SidebarSectionMeta } from './theme_and_layout';
import { runInPdfSearch } from './qiqqa_reader_search';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import type { ReaderSession } from './qiqqa_reader_types';
import { SIDE_PANEL_SECTION, sidePanelHostHtml } from './reader_side_panel';

export function buildReaderLeftSidebar(rv: ReaderSession): { sectionsMeta: SidebarSectionMeta[]; accordionMap: Record<string, string> } {
  const { ctx, doc, rs } = rv;

  // Compute Left Discovery InfoBar Accordions
  const firstAuthorSurname = (doc.authors_display.split(/[,; ]/)[0] || '').toLowerCase();
  const alsoByDocs = ctx.allDocs.filter(
    (d) =>
      d.id !== doc.id &&
      firstAuthorSurname.length > 2 &&
      d.authors_display.toLowerCase().includes(firstAuthorSurname)
  );
  const outboundIds =
    ctx.citationNet?.edges
      .filter((e) => e.citing_work_key.endsWith(doc.id))
      .map((e) => e.cited_work_key.replace(/^local:/, '')) ?? [];
  const inboundIds =
    ctx.citationNet?.edges
      .filter((e) => e.cited_work_key.endsWith(doc.id))
      .map((e) => e.citing_work_key.replace(/^local:/, '')) ?? [];
  const outboundDocs = ctx.allDocs.filter((d) => outboundIds.includes(d.id));
  const inboundDocs = ctx.allDocs.filter((d) => inboundIds.includes(d.id));
  const keywords = Array.from(
    new Set([
      ...doc.auto_tags,
      ...doc.tags,
      ...doc.title
        .split(/\W+/)
        .filter((w) => w.length > 4)
        .map((w) => w.toLowerCase()),
    ])
  ).slice(0, 20);
  const relevantDocs = ctx.allDocs.filter((d) => d.id !== doc.id).slice(0, 6);
  const duplicateDocs = ctx.allDocs.filter(
    (d) =>
      d.id !== doc.id &&
      ((doc.doi && d.doi === doc.doi) ||
        d.title.toLowerCase().slice(0, 28) === doc.title.toLowerCase().slice(0, 28))
  );

  const infoAcc = (key: string, title: string, bodyHtml: string) => {
    const open = !!rs.leftOpenAccordions[key];
    return `
      <div class="infobar-item">
        <button class="infobar-header" data-pr-acc="${key}">
          <span>${escapeHtml(title)}</span>
          <span>${open ? '−' : '+'}</span>
        </button>
        ${open ? `<div class="infobar-body" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));">${bodyHtml}</div>` : ''}
      </div>
    `;
  };

  const themesBodyHtml = (() => {
    if (!ctx.themes || ctx.themes.length === 0) {
      return `<span style="color:var(--q-muted);">Run Expedition to view paper theme pie chart.</span>`;
    }
    const sliceCount = Math.min(5, ctx.themes.length);
    let cumAngle = 0;
    const paths: string[] = [];
    for (let i = 0; i < sliceCount; i++) {
      const weight = i === 0 ? 0.36 : (1 - 0.36) / Math.max(1, sliceCount - 1);
      const startAngle = cumAngle * 2 * Math.PI;
      cumAngle += weight;
      const endAngle = cumAngle * 2 * Math.PI;
      const x1 = 50 + 42 * Math.cos(startAngle);
      const y1 = 50 + 42 * Math.sin(startAngle);
      const x2 = 50 + 42 * Math.cos(endAngle);
      const y2 = 50 + 42 * Math.sin(endAngle);
      const largeArc = weight > 0.5 ? 1 : 0;
      const col = getQiqqaTopicColour(i, ctx.themes.length);
      paths.push(
        `<path d="M50,50 L${x1.toFixed(1)},${y1.toFixed(1)} A42,42 0 ${largeArc},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${col}" stroke="#334155" stroke-width="1"/>`
      );
    }
    return `
      <div style="display:flex;justify-content:center;margin-bottom:6px;">
        <svg width="96" height="96" viewBox="0 0 100 100">${paths.join('')}</svg>
      </div>
      ${ctx.themes
        .slice(0, sliceCount)
        .map(
          (t, idx) =>
            `<div style="display:flex;align-items:center;gap:5px;margin-bottom:3px;">
              <span style="width:9px;height:9px;border-radius:2px;background:${getQiqqaTopicColour(idx, ctx.themes!.length)};display:inline-block;flex-shrink:0;"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(t.label)}</span>
            </div>`
        )
        .join('')}
    `;
  })();

  const readerLeftSectionsMeta: SidebarSectionMeta[] = [
    { id: 'duplicates', label: `Duplicates (${duplicateDocs.length})` },
    { id: 'online', label: 'Online Databases' },
    { id: 'linked', label: 'Linked Docs' },
    { id: 'citations', label: `Citations (${outboundDocs.length + inboundDocs.length})` },
    { id: 'also_by', label: `Also by (${alsoByDocs.length})` },
    { id: 'keywords', label: 'Keywords' },
    { id: 'themes', label: 'Themes Pie Chart' },
    { id: 'relevant', label: 'Relevant other PDFs' },
    { id: 'portals', label: `Sioyek Portals (${doc.portals.length})` },
  ];
  // Annotations, pages, outline and references (PDFs only).
  const withSidePanel = !rv.isEpub && rv.hasPdfPayload;
  if (withSidePanel) readerLeftSectionsMeta.unshift(SIDE_PANEL_SECTION);

  const readerAccordionMap: Record<string, string> = {
    duplicates: infoAcc(
      'duplicates',
      `Duplicates (${duplicateDocs.length})`,
      duplicateDocs.length === 0
        ? `<span style="color:var(--q-muted);">No duplicates detected.</span>`
        : duplicateDocs
            .map(
              (d) =>
                `<div style="padding:4px 5px;background:var(--q-bibtex-missing);border:1px solid var(--q-verydark);border-radius:3px;margin-bottom:3px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}">${escapeHtml(d.title.slice(0, 45))}</button></div>`
            )
            .join('')
    ),
    online: infoAcc(
      'online',
      'Online Databases',
      `<div style="display:flex;flex-direction:column;gap:4px;">
        <button class="aug-small-btn" id="pr-db-scholar">Google Scholar / Crossref</button>
        <button class="aug-small-btn" id="pr-db-pubmed">PubMed</button>
        <button class="aug-small-btn" id="pr-db-arxiv">arXiv.org</button>
      </div>`
    ),
    linked: infoAcc(
      'linked',
      'Linked Docs',
      `
        <select id="pr-link-doc-sel" style="width:100%;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-bottom:4px;">
          <option value="">Link another paper...</option>
          ${ctx.allDocs
            .filter((d) => d.id !== doc.id)
            .map(
              (d) =>
                `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 32))}</option>`
            )
            .join('')}
        </select>
        <button class="aug-small-btn" id="pr-link-doc-btn" style="width:100%;">+ Link Bi-Directionally</button>
      `
    ),
    citations: infoAcc(
      'citations',
      `Citations (${outboundDocs.length + inboundDocs.length})`,
      `
        <div style="font-weight:700;margin-bottom:2px;">Outbound (${outboundDocs.length})</div>
        ${
          outboundDocs.length === 0
            ? `<div style="color:var(--q-muted);margin-bottom:5px;">(none)</div>`
            : outboundDocs
                .map(
                  (d) =>
                    `<div><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">• ${escapeHtml(d.title.slice(0, 46))}</button></div>`
                )
                .join('')
        }
        <div style="font-weight:700;margin-top:4px;">Inbound (${inboundDocs.length})</div>
        ${
          inboundDocs.length === 0
            ? `<div style="color:var(--q-muted);">(none)</div>`
            : inboundDocs
                .map(
                  (d) =>
                    `<div><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">• ${escapeHtml(d.title.slice(0, 46))}</button></div>`
                )
                .join('')
        }
      `
    ),
    also_by: infoAcc(
      'also_by',
      `Also by (${alsoByDocs.length})`,
      alsoByDocs.length === 0
        ? `<span style="color:var(--q-muted);">No other papers by ${escapeHtml(firstAuthorSurname || 'this author')}.</span>`
        : alsoByDocs
            .map(
              (d) =>
                `<div style="margin-bottom:4px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">(${d.year ?? 'n.d.'}) ${escapeHtml(d.title.slice(0, 52))}</button></div>`
            )
            .join('')
    ),
    keywords: infoAcc(
      'keywords',
      'Keywords',
      `<div style="display:flex;flex-wrap:wrap;gap:4px;align-items:baseline;">
        ${keywords
          .map(
            (kw, i) =>
              `<button class="q-hyperlink" data-kw-search="${escapeHtml(kw)}" style="font-size:${Math.max(10.5, 15.5 - i * 0.25)}px;font-weight:${i < 3 ? '700' : '400'};text-decoration:none;">${escapeHtml(kw)}</button>`
          )
          .join(' ')}
      </div>`
    ),
    themes: infoAcc('themes', 'Themes', themesBodyHtml),
    relevant: infoAcc(
      'relevant',
      'Relevant other PDFs',
      relevantDocs
        .map(
          (d) =>
            `<div style="margin-bottom:4px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">${escapeHtml(d.title.slice(0, 50))}</button></div>`
        )
        .join('')
    ),
    portals: infoAcc(
      'portals',
      `Sioyek Portals (${doc.portals.length})`,
      `<div style="display:flex;flex-direction:column;gap:4px;">
        <button class="aug-small-btn ${rs.showPortalSplit ? 'primary' : ''}" id="pr-toggle-portal">${rs.showPortalSplit ? 'Hide Portal Preview' : 'Show Split Portal'}</button>
        <button class="aug-small-btn" id="pr-popout-portal">Pop Out Portal Window</button>
      </div>`
    ),
  };
  if (withSidePanel) readerAccordionMap[SIDE_PANEL_SECTION.id] = sidePanelHostHtml();
    return { sectionsMeta: readerLeftSectionsMeta, accordionMap: readerAccordionMap };
}

export function wireLeftSidebarLinks(rv: ReaderSession) {
  const { container, ctx, doc, rs } = rv;
    const pdfS = container.querySelector<HTMLInputElement>('#pr-pdf-search');
  // Left accordions & links
  container.querySelectorAll<HTMLButtonElement>('[data-pr-acc]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.prAcc!;
      rs.leftOpenAccordions[k] = !rs.leftOpenAccordions[k];
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-open-other]').forEach((b) =>
    b.addEventListener('click', () => ctx.onOpenOtherDoc(b.dataset.openOther!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-kw-search]').forEach((b) =>
    b.addEventListener('click', () => {
      if (pdfS) pdfS.value = b.dataset.kwSearch!;
      void runInPdfSearch(rv, b.dataset.kwSearch!, 0);
    })
  );
  container.querySelector('#pr-link-doc-btn')?.addEventListener('click', () => {
    const target = (container.querySelector('#pr-link-doc-sel') as HTMLSelectElement | null)?.value;
    if (target) ctx.onLinkTwoDocs(doc.id, target);
  });
  container.querySelector('#pr-db-scholar')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'scholar')
  );
  container.querySelector('#pr-db-pubmed')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'pubmed')
  );
  container.querySelector('#pr-db-arxiv')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'arxiv')
  );
  container.querySelector('#pr-toggle-portal')?.addEventListener('click', () => {
    rs.showPortalSplit = !rs.showPortalSplit;
    ctx.onRerender();
  });
  container.querySelector('#pr-close-portal')?.addEventListener('click', () => {
    rs.showPortalSplit = false;
    ctx.onRerender();
  });
  container.querySelectorAll('#pr-popout-portal, [data-open-portal]').forEach((button) =>
    button.addEventListener('click', () => ctx.onPopOutPortal(doc, doc.portals[rs.activePortalIdx]?.page ?? rs.page))
  );
  container.querySelector('#pr-jump-portal')?.addEventListener('click', () => {
    const page = doc.portals[rs.activePortalIdx]?.page;
    if (!page || !rv.loadedPdfProxy || page > rv.loadedPdfProxy.numPages) {
      ctx.onToast('The pinned page is unavailable. Check that this PDF has loaded.');
      return;
    }
    scrollReaderToPage(rv, page);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-portal-idx]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.activePortalIdx = Number(b.dataset.portalIdx) || 0;
      ctx.onRerender();
    })
  );

}

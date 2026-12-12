// Reader sidebar References tab: the open paper's reference list, from the PDF's own text (no
// network) or from OpenAlex (on request, for papers with a DOI). Rows already in the library are
// marked and open in the reader; rows with a DOI can be added through the identifier lookup,
// which adds only what the lookup service returns.
import type * as pdfjsLib from 'pdfjs-dist';
import { chunk } from './citation_refs_core';
import { fetchReferenceLists, loadRefCache } from './citation_refs';
import { html, setHtml } from './html_util';
import { normalizeDoi, parseOpenAlexItem, type ResolvedWork } from './metadata_resolve_core';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import type { ReaderSession } from './qiqqa_reader_types';
import { getDocIndex, jumpToPageRegion } from './reader_portals';
import { libraryMatch, rowsFromOpenAlex, rowsFromPdf, type RefRow } from './reader_refs_core';
import { fetchScholarlyJson } from './scholarly_fetch';

interface RefsSession {
  source: 'pdf' | 'openalex';
  openAlexRows: RefRow[] | null;
  busy: boolean;
  error: string | null;
  /** DOIs added in this session, and per-row messages. */
  added: Set<string>;
  pending: Set<string>;
}

/** Per document, for this app session (OpenAlex details are not stored). */
const sessions = new Map<string, RefsSession>();

function session(docId: string): RefsSession {
  let s = sessions.get(docId);
  if (!s) {
    s = { source: 'pdf', openAlexRows: null, busy: false, error: null, added: new Set(), pending: new Set() };
    sessions.set(docId, s);
  }
  return s;
}

async function loadOpenAlexRows(rv: ReaderSession, s: RefsSession): Promise<void> {
  const { doc } = rv;
  const rep = await fetchReferenceLists([doc], true);
  const entry = doc.doi ? loadRefCache().byDoi[normalizeDoi(doc.doi)] : undefined;
  if (!entry) {
    throw new Error(rep.error ?? 'OpenAlex has no record for this DOI');
  }
  const works = new Map<string, ResolvedWork>();
  for (const ids of chunk(entry.refs, 50)) {
    const json = await fetchScholarlyJson<{ results?: unknown[] }>(
      `https://api.openalex.org/works?filter=openalex:${ids.join('|')}&select=id,doi,title,display_name,publication_year,type,authorships,primary_location,biblio&per-page=50`
    );
    for (const raw of json.results ?? []) {
      const id = /(W\d+)\s*$/i.exec(String((raw as { id?: string } | null)?.id ?? ''))?.[1]?.toUpperCase();
      const w = parseOpenAlexItem(raw);
      if (id && w) works.set(id, w);
    }
  }
  s.openAlexRows = rowsFromOpenAlex(entry.refs, works);
}

export function renderRefsTab(rv: ReaderSession, panel: HTMLElement, pdfDoc: pdfjsLib.PDFDocumentProxy | null): void {
  const { ctx, doc } = rv;
  const s = session(doc.id);

  const draw = (pdfRows: RefRow[] | null, pdfError: string | null) => {
    const rows = s.source === 'openalex' ? s.openAlexRows : pdfRows;
    const docs = ctx.allDocs;
    const withMatch = (rows ?? []).map((r) => ({ r, match: libraryMatch(r, docs) }));
    const inLib = withMatch.filter((x) => x.match).length;
    setHtml(
      panel,
      html`<div class="rsp-tabs" role="group" aria-label="Reference source">
          <button type="button" class="rsp-tab" data-rsp-src="pdf" aria-pressed="${String(s.source === 'pdf')}">From the PDF</button>
          <button type="button" class="rsp-tab" data-rsp-src="openalex" aria-pressed="${String(s.source === 'openalex')}" ${doc.doi ? '' : 'disabled'}
            title="${doc.doi ? 'Load the reference list OpenAlex has for this DOI' : 'This paper has no DOI, so OpenAlex cannot be asked'}">From OpenAlex</button>
        </div>
        ${s.source === 'openalex' && !s.openAlexRows
          ? html`<p class="rsp-note">Asks OpenAlex (openalex.org) for the works this paper cites, by its DOI ${doc.doi ?? ''}.</p>
            <button type="button" class="aug-small-btn rsp-btn" id="rsp-oa-load" ${s.busy ? 'disabled' : ''}>${s.busy ? 'Loading…' : 'Load references from OpenAlex'}</button>`
          : ''}
        ${s.error && s.source === 'openalex' ? html`<p class="rsp-note" role="alert">${s.error}</p>` : ''}
        ${s.source === 'pdf' && !pdfRows && !pdfError ? html`<p class="rsp-note">${pdfDoc ? 'Reading the reference list in the PDF…' : 'References appear once the PDF has loaded.'}</p>` : ''}
        ${s.source === 'pdf' && pdfError ? html`<p class="rsp-note" role="alert">Could not read the PDF text (${pdfError}).</p>` : ''}
        ${rows
          ? rows.length
            ? html`<p class="rsp-muted" aria-live="polite">${rows.length} reference${rows.length === 1 ? '' : 's'} · ${inLib} in your library</p>`
            : html`<p class="rsp-note">${s.source === 'pdf' ? 'No reference list was found in the PDF text. Try OpenAlex if the paper has a DOI.' : 'OpenAlex lists no references for this paper.'}</p>`
          : ''}
        <div class="rsp-list" role="list" aria-label="References">
          ${withMatch.map(({ r, match }) => {
            const label = r.title || r.text;
            const meta = [r.authors, r.year ? String(r.year) : '', r.venue].filter(Boolean).join(' · ');
            const added = r.doi && s.added.has(r.doi);
            return html`<div role="listitem" class="rsp-ref">
              ${r.page ? html`<button type="button" class="rsp-ol-go" data-rsp-ref-jump="${r.key}" title="Show this entry on page ${r.page}">${label}</button>` : html`<div>${label}</div>`}
              ${meta ? html`<div class="rsp-ref-meta">${meta}</div>` : ''}
              ${r.doi ? html`<div class="rsp-ref-meta">DOI ${r.doi}</div>` : ''}
              <div class="rsp-row">
                ${match
                  ? html`<span class="rsp-badge">In library</span><button type="button" class="aug-small-btn rsp-btn" data-rsp-ref-open="${match.id}">Open</button>`
                  : added
                    ? html`<span class="rsp-badge">Added</span>`
                    : r.doi
                      ? html`<button type="button" class="aug-small-btn rsp-btn" data-rsp-ref-add="${r.doi}" ${s.pending.has(r.doi) || !ctx.onAddReferenceByIdentifier ? 'disabled' : ''}>${s.pending.has(r.doi) ? 'Adding…' : 'Add to library'}</button>`
                      : html`<span class="rsp-muted">No DOI to look up</span>`}
              </div>
            </div>`;
          })}
        </div>`
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-src]').forEach((b) =>
      b.addEventListener('click', () => {
        s.source = b.dataset.rspSrc as RefsSession['source'];
        draw(pdfRows, pdfError);
      })
    );
    panel.querySelector('#rsp-oa-load')?.addEventListener('click', () => {
      s.busy = true;
      s.error = null;
      draw(pdfRows, pdfError);
      loadOpenAlexRows(rv, s)
        .catch((err) => {
          s.error = `OpenAlex could not be asked (${err instanceof Error ? err.message : String(err)}). Nothing was changed.`;
        })
        .finally(() => {
          s.busy = false;
          if (panel.isConnected && rv.rs.sidePanel?.tab === 'refs') draw(pdfRows, pdfError);
        });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ref-jump]').forEach((b) =>
      b.addEventListener('click', () => {
        const r = (rows ?? []).find((x) => x.key === b.dataset.rspRefJump);
        if (!r?.page) return;
        if (r.top != null && rv.container.querySelector(`#pr-stage [data-page-sheet="${r.page}"]`)) jumpToPageRegion(rv, r.page, r.top, 0.03);
        else scrollReaderToPage(rv, r.page);
      })
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ref-open]').forEach((b) => b.addEventListener('click', () => ctx.onOpenOtherDoc(b.dataset.rspRefOpen!)));
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ref-add]').forEach((b) =>
      b.addEventListener('click', () => {
        const doi = b.dataset.rspRefAdd!;
        if (!ctx.onAddReferenceByIdentifier || s.pending.has(doi)) return;
        s.pending.add(doi);
        draw(pdfRows, pdfError);
        void ctx
          .onAddReferenceByIdentifier(doi)
          .then((res) => {
            if (res.ok) s.added.add(doi);
            ctx.onToast(res.message);
          })
          .catch((err) => ctx.onToast(`Could not add ${doi} (${err instanceof Error ? err.message : String(err)}).`))
          .finally(() => {
            s.pending.delete(doi);
            if (panel.isConnected && rv.rs.sidePanel?.tab === 'refs') draw(pdfRows, pdfError);
          });
      })
    );
  };

  if (!pdfDoc) {
    draw(null, null);
    return;
  }
  draw(null, null);
  getDocIndex(pdfDoc)
    .then((idx) => {
      if (panel.isConnected && rv.rs.sidePanel?.tab === 'refs') draw(rowsFromPdf(idx.refs), null);
    })
    .catch((err) => {
      if (panel.isConnected && rv.rs.sidePanel?.tab === 'refs') draw(null, err instanceof Error ? err.message : String(err));
    });
}

// Gioia data structure (1st-order concepts → 2nd-order themes → aggregate dimensions) linked to
// the Reader highlights that ground each concept, NVivo/ATLAS.ti style: tag a highlight with the
// concept name (or "code:<name>") in the Reader, or link it here; counts per paper come from the links.
import { triggerBlobDownload } from './office_download';
import { isSampleContent, saveState } from './office_state';
import type { AcademicOfficeStatsCtx, AxialCodeRow, GioiaEvidence, OfficeStatsPersistedState } from './office_types';
import { uid } from './office_util';
import { html, setHtml } from './html_util';

/** Row whose evidence list is open (kept across re-renders). */
let openRowId = '';
let pickerQuery = '';

export interface HighlightRef {
  docId: string;
  citekey: string;
  id: string;
  page: number;
  text: string;
  tags: string[];
  comment: string;
  semanticLabel: string;
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** True when a highlight is coded to `concept` by a tag ("concept" or "code:concept") or its semantic label. */
export function highlightCodedTo(h: Pick<HighlightRef, 'tags' | 'semanticLabel'>, concept: string): boolean {
  const c = norm(concept);
  if (!c) return false;
  return h.tags.some((t) => norm(t.replace(/^code:/i, '')) === c) || norm(h.semanticLabel) === c;
}

/** Adds every highlight coded to the row's concept that is not linked yet. Returns how many were added. */
export function linkTaggedHighlights(row: AxialCodeRow, all: HighlightRef[]): number {
  const have = new Set((row.evidence ?? []).map((e) => `${e.docId}/${e.highlightId}`));
  let added = 0;
  for (const h of all) {
    if (!highlightCodedTo(h, row.firstOrderConcept) || have.has(`${h.docId}/${h.id}`)) continue;
    (row.evidence ??= []).push({ docId: h.docId, highlightId: h.id, citekey: h.citekey, page: h.page, quote: h.text.slice(0, 600) });
    added++;
  }
  return added;
}

/** Case columns = papers with linked quotes; each row's counts = its quotes per paper. */
export function countEvidenceByPaper(rows: AxialCodeRow[], maxCases = 8): { caseNames: string[]; hits: number[][]; papersLeftOut: number } {
  const totals = new Map<string, number>();
  for (const r of rows) for (const e of r.evidence ?? []) totals.set(e.citekey, (totals.get(e.citekey) ?? 0) + 1);
  const caseNames = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, maxCases).map(([k]) => k);
  const hits = rows.map((r) => caseNames.map((k) => (r.evidence ?? []).filter((e) => e.citekey === k).length));
  return { caseNames, hits, papersLeftOut: Math.max(0, totals.size - caseNames.length) };
}

/** The case columns and counts before the last "Count by paper", for Undo (one step, this session). */
export interface CountUndo {
  /** The state the count was made in: a vault restore or reload replaces it, and Undo no longer applies. */
  owner: object;
  caseNames: string[];
  hits: number[][];
  rowIds: string[];
  /** The columns the count made; once they are renamed or changed, Undo would overwrite that edit. */
  countedNames: string[];
  /** The counts it wrote, per row of rowIds; a count typed over since then blocks Undo too. */
  countedHits: number[][];
}
let countUndo: CountUndo | null = null;

/** True while Undo count would put back exactly what the count replaced, and nothing edited since. */
export function countUndoApplies(undo: CountUndo | null, ps: { axialCaseNames: string[]; axialRows: AxialCodeRow[] }): undo is CountUndo {
  if (!undo || undo.owner !== ps || JSON.stringify(ps.axialCaseNames) !== JSON.stringify(undo.countedNames)) return false;
  return ps.axialRows.every((r) => {
    const i = undo.rowIds.indexOf(r.id);
    // A code added since the count has nothing to put back, so only a count typed into it matters.
    const counted = i >= 0 ? undo.countedHits[i] : undo.countedNames.map(() => 0);
    return JSON.stringify(r.caseHits) === JSON.stringify(counted);
  });
}

/** Puts back the columns and counts from before the count; codes added since get zeros. */
export function restoreCountedColumns(ps: { axialCaseNames: string[]; axialRows: AxialCodeRow[] }, undo: CountUndo): void {
  ps.axialCaseNames = [...undo.caseNames];
  for (const r of ps.axialRows) {
    const i = undo.rowIds.indexOf(r.id);
    r.caseHits = i >= 0 ? [...undo.hits[i]] : undo.caseNames.map(() => 0);
  }
}

function allHighlights(ctx: AcademicOfficeStatsCtx): HighlightRef[] {
  if (!ctx.getDocHighlights) return [];
  const out: HighlightRef[] = [];
  for (const d of ctx.docs) {
    for (const h of ctx.getDocHighlights(d.id)) {
      if (h.text.trim()) out.push({ ...h, docId: d.id, citekey: d.citekey });
    }
  }
  return out;
}

export function renderGioiaCard(host: HTMLElement, state: OfficeStatsPersistedState, ctx: AcademicOfficeStatsCtx, rerenderAll: () => void): void {
  const ps = state.prismaStats;
  const highlights = allHighlights(ctx);
  const openRow = ps.axialRows.find((r) => r.id === openRowId) ?? null;
  const q = norm(pickerQuery);
  const linkedKeys = new Set((openRow?.evidence ?? []).map((e) => `${e.docId}/${e.highlightId}`));
  const candidates = openRow
    ? highlights
        .filter((h) => !linkedKeys.has(`${h.docId}/${h.id}`))
        .filter((h) => !q || norm(`${h.text} ${h.citekey} ${h.tags.join(' ')} ${h.comment}`).includes(q))
        .slice(0, 30)
    : [];

  setHtml(host, html`
    <div class="aos-card">
      <div class="aos-card-title">
        <span>Gioia Data Structure &amp; Coding Matrix (linked to Reader highlights)</span>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button class="aos-btn aos-btn-sm" id="aos-ax-add">+ Code</button>
          <button class="aos-btn aos-btn-sm" id="aos-ax-link-all" title="Link every Reader highlight tagged with a concept's name (or code:name)">Link tagged highlights</button>
          <button class="aos-btn aos-btn-sm" id="aos-ax-count" title="Make the case columns the papers with linked quotes and count quotes per paper">Count by paper</button>
          ${countUndoApplies(countUndo, ps) ? html`<button class="aos-btn aos-btn-sm" id="aos-ax-count-undo" title="Put back the case columns and counts from before the last Count by paper">Undo count</button>` : ''}
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-ax-exp">Export Gioia .md</button>
        </div>
      </div>
      <div class="aos-muted" style="margin-bottom:6px;">${
        ctx.getDocHighlights
          ? `${highlights.length} highlight${highlights.length === 1 ? '' : 's'} in your library. Tag a highlight in the Reader with a concept's name to code it.`
          : 'Reader highlights are not available here.'
      }</div>
      ${
        isSampleContent() && ps.axialRows.some((r) => r.caseHits.some((h) => h > 0) && !(r.evidence ?? []).length)
          ? html`<div class="aos-muted" id="aos-ax-sample-note" role="note" style="margin-bottom:6px;"><strong>Sample counts.</strong> The case columns and counts are made-up examples, not coding from your library. “Count by paper” replaces them with counts of the quotes you link.</div>`
          : ''
      }
      <div style="overflow-x:auto;">
        <table class="aos-table">
          <thead>
            <tr>
              <th>1st-Order Concept</th><th>2nd-Order Theme</th><th>Aggregate Dimension</th>
              ${ps.axialCaseNames.map((cn) => html`<th title="${cn}">${cn.slice(0, 10)}</th>`)}
              <th>Total</th><th>Quotes</th><th><span class="sr-only">Delete</span></th>
            </tr>
          </thead>
          <tbody>
            ${ps.axialRows.map((ar, rIdx) => {
              const tot = ar.caseHits.reduce((a, b) => a + b, 0);
              const nq = ar.evidence?.length ?? 0;
              return html`<tr>
                <td><input class="aos-input" style="width:140px;padding:2px 4px;" data-ax-r="${rIdx}" data-ax-f="firstOrderConcept" value="${ar.firstOrderConcept}" placeholder="Concept" aria-label="1st-order concept"/></td>
                <td><input class="aos-input" style="width:120px;padding:2px 4px;" data-ax-r="${rIdx}" data-ax-f="secondOrderTheme" value="${ar.secondOrderTheme}" placeholder="Theme" aria-label="2nd-order theme"/></td>
                <td><input class="aos-input" style="width:115px;padding:2px 4px;" data-ax-r="${rIdx}" data-ax-f="aggregateDimension" value="${ar.aggregateDimension}" placeholder="Dimension" aria-label="Aggregate dimension"/></td>
                ${ps.axialCaseNames.map(
                  (cn, cIdx) => html`<td><input type="number" min="0" class="aos-input" style="width:44px;padding:2px;text-align:center;" data-ax-hit="${rIdx}:${cIdx}" value="${ar.caseHits[cIdx] ?? 0}" aria-label="${cn} count"/></td>`
                )}
                <td><strong>${tot}</strong></td>
                <td><button class="aos-btn aos-btn-sm ${ar.id === openRowId ? 'aos-btn-primary' : ''}" data-ax-open="${ar.id}" aria-expanded="${ar.id === openRowId ? 'true' : 'false'}">${nq} quote${nq === 1 ? '' : 's'}</button></td>
                <td><button class="aos-btn aos-btn-sm" data-ax-del="${rIdx}" aria-label="Delete this code">×</button></td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      ${
        openRow
          ? html`<div class="aos-card" style="margin-top:8px;" id="aos-ax-evidence">
          <div class="aos-card-title"><span>Evidence for “${openRow.firstOrderConcept || 'untitled concept'}”</span></div>
          ${
            (openRow.evidence ?? []).length === 0
              ? html`<div class="aos-muted">No quotes linked yet.</div>`
              : html`<ul style="margin:0 0 8px 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px;">
              ${(openRow.evidence ?? []).map(
                (e, i) => html`<li style="display:flex;gap:6px;align-items:flex-start;">
                  <span style="flex:1;">&ldquo;${e.quote.slice(0, 220)}${e.quote.length > 220 ? '…' : ''}&rdquo; <span class="aos-muted">@${e.citekey}, p. ${e.page}</span></span>
                  <button class="aos-btn aos-btn-sm" data-ax-goto="${i}">Open p. ${e.page}</button>
                  <button class="aos-btn aos-btn-sm" data-ax-unlink="${i}" aria-label="Unlink this quote">Unlink</button>
                </li>`
              )}
            </ul>`
          }
          <input class="aos-input" id="aos-ax-pick-q" style="width:100%;margin-bottom:4px;" placeholder="Search highlights to link (text, @citekey, tag)…" aria-label="Search highlights" value="${pickerQuery}"/>
          <div style="max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;">
            ${
              candidates.length === 0
                ? html`<div class="aos-muted">${highlights.length === 0 ? 'No highlights yet. Highlight passages in the Reader first.' : 'No matching highlights.'}</div>`
                : candidates.map(
                    (h, i) => html`<button class="aos-btn aos-btn-sm" style="text-align:left;white-space:normal;" data-ax-link="${i}">+ &ldquo;${h.text.slice(0, 140)}${h.text.length > 140 ? '…' : ''}&rdquo; <span class="aos-muted">@${h.citekey}, p. ${h.page}</span></button>`
                  )
            }
          </div>
        </div>`
          : ''
      }
    </div>
  `);

  const save = () => {
    saveState(state);
    rerenderAll();
  };
  host.querySelectorAll<HTMLInputElement>('[data-ax-f]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const row = ps.axialRows[Number(inp.dataset.axR)];
      const f = inp.dataset.axF as 'firstOrderConcept' | 'secondOrderTheme' | 'aggregateDimension';
      if (row && f) {
        row[f] = inp.value;
        saveState(state);
      }
    });
  });
  host.querySelectorAll<HTMLInputElement>('[data-ax-hit]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const [rStr, cStr] = (inp.dataset.axHit ?? '0:0').split(':');
      const row = ps.axialRows[Number(rStr)];
      if (row) {
        row.caseHits[Number(cStr)] = Math.max(0, parseInt(inp.value, 10) || 0);
        save();
      }
    });
  });
  host.querySelector<HTMLButtonElement>('#aos-ax-add')?.addEventListener('click', () => {
    const row: AxialCodeRow = { id: uid('ax'), firstOrderConcept: '', secondOrderTheme: '', aggregateDimension: '', caseHits: ps.axialCaseNames.map(() => 0), evidence: [] };
    ps.axialRows.push(row);
    openRowId = row.id;
    save();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ax-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [gone] = ps.axialRows.splice(Number(btn.dataset.axDel), 1);
      if (gone && gone.id === openRowId) openRowId = '';
      save();
      ctx.onToast(`Deleted the code${gone?.firstOrderConcept ? ` “${gone.firstOrderConcept}”` : ''}.`);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ax-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openRowId = openRowId === btn.dataset.axOpen ? '' : (btn.dataset.axOpen ?? '');
      pickerQuery = '';
      rerenderAll();
    });
  });
  host.querySelector<HTMLButtonElement>('#aos-ax-link-all')?.addEventListener('click', () => {
    let added = 0;
    for (const r of ps.axialRows) added += linkTaggedHighlights(r, highlights);
    save();
    ctx.onToast(added > 0 ? `Linked ${added} tagged highlight${added === 1 ? '' : 's'}.` : 'No new highlights are tagged with a concept name. Tag highlights in the Reader with the concept (or code:concept).');
  });
  host.querySelector<HTMLButtonElement>('#aos-ax-count')?.addEventListener('click', () => {
    const { caseNames, hits, papersLeftOut } = countEvidenceByPaper(ps.axialRows);
    if (caseNames.length === 0) {
      ctx.onToast('Link quotes to codes first; the counts come from them.');
      return;
    }
    // Hand-entered columns and counts are replaced: keep them for Undo.
    countUndo = {
      owner: ps,
      caseNames: [...ps.axialCaseNames],
      hits: ps.axialRows.map((r) => [...r.caseHits]),
      rowIds: ps.axialRows.map((r) => r.id),
      countedNames: caseNames.map((k) => `@${k}`),
      countedHits: hits.map((h) => [...h]),
    };
    ps.axialCaseNames = caseNames.map((k) => `@${k}`);
    ps.axialRows.forEach((r, i) => {
      r.caseHits = hits[i];
    });
    save();
    const left = papersLeftOut > 0 ? ` ${papersLeftOut} more paper${papersLeftOut === 1 ? ' has' : 's have'} linked quotes but no column (8 columns at most), so totals can be lower than the quote count.` : '';
    ctx.onToast(`Counted linked quotes across ${caseNames.length} paper${caseNames.length === 1 ? '' : 's'}; the previous columns can be put back with Undo count.${left}`);
  });
  host.querySelector<HTMLButtonElement>('#aos-ax-count-undo')?.addEventListener('click', () => {
    if (!countUndoApplies(countUndo, ps)) return;
    restoreCountedColumns(ps, countUndo);
    countUndo = null;
    save();
    ctx.onToast('Restored the case columns and counts from before Count by paper.');
  });
  const pick = host.querySelector<HTMLInputElement>('#aos-ax-pick-q');
  pick?.addEventListener('change', () => {
    pickerQuery = pick.value;
    rerenderAll();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ax-link]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const h = candidates[Number(btn.dataset.axLink)];
      if (!h || !openRow) return;
      const ev: GioiaEvidence = { docId: h.docId, highlightId: h.id, citekey: h.citekey, page: h.page, quote: h.text.slice(0, 600) };
      (openRow.evidence ??= []).push(ev);
      save();
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ax-unlink]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openRow?.evidence?.splice(Number(btn.dataset.axUnlink), 1);
      save();
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ax-goto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const e = openRow?.evidence?.[Number(btn.dataset.axGoto)];
      if (e) ctx.onOpenDoc(e.docId, e.page);
    });
  });
  host.querySelector<HTMLButtonElement>('#aos-ax-exp')?.addEventListener('click', () => {
    triggerBlobDownload('gioia_data_structure.md', buildGioiaMarkdown(ps.axialRows), 'text/markdown;charset=utf-8');
    ctx.onToast('Exported the Gioia data structure with its quotes (.md).');
  });
}

/** Markdown data structure grouped dimension → theme → concept, with each concept's quotes. */
export function buildGioiaMarkdown(rows: AxialCodeRow[]): string {
  const out: string[] = ['# Gioia Data Structure', ''];
  const dims = new Map<string, Map<string, AxialCodeRow[]>>();
  for (const r of rows) {
    const d = r.aggregateDimension.trim() || 'Unassigned dimension';
    const t = r.secondOrderTheme.trim() || 'Unassigned theme';
    const themes = dims.get(d) ?? new Map<string, AxialCodeRow[]>();
    themes.set(t, [...(themes.get(t) ?? []), r]);
    dims.set(d, themes);
  }
  for (const [d, themes] of dims) {
    out.push(`## ${d}`, '');
    for (const [t, list] of themes) {
      out.push(`### ${t}`, '');
      for (const r of list) {
        const total = r.caseHits.reduce((a, b) => a + b, 0);
        out.push(`- **${r.firstOrderConcept || 'Untitled concept'}** (count ${total}${r.evidence?.length ? `, ${r.evidence.length} linked quote${r.evidence.length === 1 ? '' : 's'}` : ''})`);
        for (const e of r.evidence ?? []) out.push(`  - “${e.quote.replace(/\s+/g, ' ').trim()}” (@${e.citekey}, p. ${e.page})`);
      }
      out.push('');
    }
  }
  return out.join('\n');
}

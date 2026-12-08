// Library Pro: smart collections, batch citekey formatter, CSL-JSON/RIS/BibTeX exchange and the static HTML portfolio.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { loadLocalJson, saveLocalJson } from './local_store';
import { downloadBlobFile } from './home_pro_util';
import { escapeHtml } from './html_util';

// ============================================================================
// 4. Library Pro: Smart Collections, Batch Citekey Formatter, CSL-JSON/RIS/BibTeX
//    Universal Importer/Exporter & Static HTML Portfolio Generator
// ============================================================================

export interface SmartLibraryCollection {
  id: string;
  name: string;
  query: string;
  minYear?: number;
  onlyAnnotated?: boolean;
  onlyFavourites?: boolean;
  stage?: string;
}

const SMART_COLLECTIONS_KEY = 'folio_smart_collections_v10';

export function loadSmartCollections(): SmartLibraryCollection[] {
  const defaults: SmartLibraryCollection[] = [
    { id: 'sc-recent', name: '🔥 Recent papers (2025 on)', query: '', minYear: 2025 },
    { id: 'sc-fav', name: '★ Starred Core Canon', query: '', onlyFavourites: true },
    { id: 'sc-unread', name: '📥 Unread Triage Inbox', query: '', stage: 'Unread' },
    { id: 'sc-annot', name: '🖍 Annotated & Highlighted', query: '', onlyAnnotated: true },
  ];
  // An empty list means the user removed every collection; only nothing stored gets the defaults.
  return loadLocalJson(
    SMART_COLLECTIONS_KEY,
    'smart collections',
    (v) => (Array.isArray(v) ? (v as SmartLibraryCollection[]) : null),
    () => defaults
  );
}

export function saveSmartCollections(cols: SmartLibraryCollection[]) {
  saveLocalJson(SMART_COLLECTIONS_KEY, cols, 'the smart collections');
}

export function estimateReadingMinutes(doc: DocRecord): number {
  const pages = Math.max(1, doc.page_or_spine_cnt || 10);
  // Academic paper reading speed (~2.4 min per dense two-column PDF page)
  return Math.max(3, Math.round(pages * 2.3));
}

export type CitekeyPatternId =
  | 'auth_year_word'
  | 'auth_year'
  | 'auth_underscore_year_venue'
  | 'upper_auth_year';

export function formatDocCitekeyByPattern(
  doc: DocRecord,
  pattern: CitekeyPatternId,
  used: Set<string>
): string {
  const firstAuthor =
    (doc.authors_display || 'author')
      .split(/[;,]| and /i)[0]
      .trim()
      .split(/\s+/)
      .slice(-1)[0]
      .replace(/[^a-zA-Z0-9]/g, '') || 'ref';
  const yr = String(doc.year || 2026);
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'over', 'under', 'across', 'towards', 'using']);
  const firstWord =
    (doc.title || 'paper')
      .split(/[^a-zA-Z0-9]+/)
      .map((w) => w.toLowerCase())
      .find((w) => w.length >= 4 && !stop.has(w)) || 'study';
  const venueShort =
    (doc.venue || 'jour')
      .split(/[^a-zA-Z0-9]+/)
      .filter((w) => w.length >= 3)
      .map((w) => w[0].toLowerCase())
      .join('')
      .slice(0, 5) || 'ref';

  let base = '';
  if (pattern === 'auth_year') base = `${firstAuthor.toLowerCase()}${yr}`;
  else if (pattern === 'auth_underscore_year_venue')
    base = `${firstAuthor.toLowerCase()}_${yr}_${venueShort}`;
  else if (pattern === 'upper_auth_year') base = `${firstAuthor.toUpperCase()}${yr}${firstWord}`;
  else base = `${firstAuthor.toLowerCase()}${yr}${firstWord}`;

  let candidate = base;
  let suffix = 97; // 'a'
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}${String.fromCharCode(suffix++)}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function openBatchCitekeyFormatterModal(opts: {
  docs: DocRecord[];
  onApply: (updated: { doc: DocRecord; newKey: string }[]) => void;
  onToast: (msg: string) => void;
}) {
  document.getElementById('folio-citekey-formatter-modal')?.remove();
  let pattern: CitekeyPatternId = 'auth_year_word';
  const wrap = document.createElement('div');
  wrap.id = 'folio-citekey-formatter-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const computePreview = () => {
    const used = new Set<string>();
    return opts.docs.map((doc) => ({
      doc,
      newKey: formatDocCitekeyByPattern(doc, pattern, used),
    }));
  };

  const render = () => {
    const preview = computePreview();
    wrap.innerHTML = `
      <div class="qiqqa-modal-window qiqqa-modal-card" style="width:min(650px,94vw);">
        <div class="qiqqa-modal-titlebar">
          <span>🔑 JabRef-Style Batch Citekey Pattern Formatter (${opts.docs.length} Documents)</span>
          <button class="aug-small-btn" id="ckf-close" aria-label="Close dialog" title="Close dialog">✕</button>
        </div>
        <div style="padding:14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(
              [
                ['auth_year_word', '[auth][year][shorttitle] (smith2026causal)'],
                ['auth_year', '[auth][year] (smith2026a)'],
                ['auth_underscore_year_venue', '[auth]_[year]_[venue] (smith_2026_amj)'],
                ['upper_auth_year', '[AUTH][year][word] (SMITH2026causal)'],
              ] as const
            )
              .map(
                ([id, lbl]) =>
                  `<button class="aug-small-btn ${pattern === id ? 'primary' : ''}" data-ckf-pat="${id}">${escapeHtml(lbl)}</button>`
              )
              .join('')}
          </div>
          <div style="max-height:260px;overflow-y:auto;border:1px solid var(--q-verydark);border-radius:4px;background:var(--q-verylight);">
            <table style="width:100%;border-collapse:collapse;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <thead>
                <tr style="background:var(--q-light);text-align:left;border-bottom:1px solid var(--q-verydark);">
                  <th style="padding:6px 8px;">Document</th>
                  <th style="padding:6px 8px;">Current Key</th>
                  <th style="padding:6px 8px;">New Key</th>
                </tr>
              </thead>
              <tbody>
                ${preview
                  .slice(0, 60)
                  .map(
                    ({ doc, newKey }) => `
                  <tr style="border-bottom:1px solid var(--q-verydark);">
                    <td style="padding:5px 8px;max-width:290px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(doc.title)}</td>
                    <td style="padding:5px 8px;color:var(--q-muted);"><code>@${escapeHtml(doc.citekey)}</code></td>
                    <td style="padding:5px 8px;font-weight:700;color:var(--q-link);"><code>@${escapeHtml(newKey)}</code></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:6px;">
            <button class="aug-small-btn" id="ckf-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="ckf-apply">✓ Apply Standardized Citekeys (${preview.length})</button>
          </div>
        </div>
      </div>
    `;
    wrap.querySelectorAll<HTMLButtonElement>('[data-ckf-pat]').forEach((b) =>
      b.addEventListener('click', () => {
        pattern = b.dataset.ckfPat as CitekeyPatternId;
        render();
      })
    );
    wrap.querySelector('#ckf-close')?.addEventListener('click', () => wrap.remove());
    wrap.querySelector('#ckf-cancel')?.addEventListener('click', () => wrap.remove());
    wrap.querySelector('#ckf-apply')?.addEventListener('click', () => {
      opts.onApply(preview);
      opts.onToast(`Standardized ${preview.length} BibTeX citekeys with zero collisions`);
      wrap.remove();
    });
  };

  render();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove();
  });
  document.body.appendChild(wrap);
}

export function exportDocsAsCslJson(docs: DocRecord[]): string {
  const items = docs.map((d) => ({
    id: d.citekey || d.id,
    type: 'article-journal',
    title: d.title,
    'container-title': d.venue || '',
    DOI: d.doi || undefined,
    page: String(d.page_or_spine_cnt || ''),
    abstract: d.abstract_text || '',
    issued: d.year ? { 'date-parts': [[d.year]] } : undefined,
    author: (d.authors_display || '')
      .split(/;| and /i)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => {
        if (name.includes(',')) {
          const [family, given] = name.split(',').map((p) => p.trim());
          return { family, given };
        }
        const parts = name.split(/\s+/);
        return {
          family: parts.slice(-1)[0] || name,
          given: parts.slice(0, -1).join(' '),
        };
      }),
  }));
  return JSON.stringify(items, null, 2);
}

export function exportDocsAsStaticHtmlPortfolio(
  libraryTitle: string,
  docs: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta
): string {
  const cards = docs
    .map((d) => {
      const ex = getExtra(d);
      const hls = ex.highlights ?? [];
      return `
      <article class="card" data-search="${escapeHtml(`${d.title} ${d.authors_display} ${d.venue} ${d.tags.join(' ')}`.toLowerCase())}">
        <div class="meta"><strong>@${escapeHtml(d.citekey)}</strong> · ${d.year ?? 'n.d.'} · <em>${escapeHtml(d.venue || 'Working Paper')}</em> · Stage: ${escapeHtml(d.reading_stage || 'Unread')}</div>
        <h3>${escapeHtml(d.title)}</h3>
        <div class="authors">${escapeHtml(d.authors_display)}</div>
        ${d.abstract_text ? `<p class="abs">${escapeHtml(d.abstract_text)}</p>` : ''}
        ${
          hls.length > 0
            ? `<div class="hls"><strong>Highlights (${hls.length}):</strong><ul>${hls
                .slice(0, 6)
                .map((h) => `<li>[p.${h.page}] “${escapeHtml(h.text)}”</li>`)
                .join('')}</ul></div>`
            : ''
        }
      </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><title>${escapeHtml(libraryTitle)} — Folio Studio Research Portfolio</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#f8f5ee;color:#2a2420;max-width:980px;margin:28px auto;padding:0 18px;}
  header{background:#fbf8f1;border:2px solid #2a2420;border-radius:8px;padding:16px 20px;margin-bottom:18px;}
  input{width:100%;box-sizing:border-box;padding:8px 12px;border:1.5px solid #2a2420;border-radius:6px;font-size:14px;margin-top:10px;}
  .card{background:#ffffff;border:1.5px solid #2a2420;border-radius:7px;padding:14px 18px;margin-bottom:12px;box-shadow:2px 2px 0 rgba(42,36,32,0.15);}
  .meta{font-size:12px;color:#57534e;} h3{margin:5px 0;font-size:16px;} .authors{font-size:13px;color:#44403c;}
  .abs{font-size:13px;line-height:1.5;color:#292524;} .hls{background:#fef9c3;padding:8px 12px;border-radius:5px;font-size:12.5px;margin-top:8px;}
</style></head><body>
<header>
  <h1 style="margin:0;font-size:21px;">${escapeHtml(libraryTitle)} — Static Literature Portfolio (${docs.length} Papers)</h1>
  <div style="font-size:12.5px;margin-top:4px;">Generated locally by Folio Studio v1.1.0 · Zero external dependencies</div>
  <input id="q" placeholder="Filter portfolio instantaneously by title, author, venue, or tag..." oninput="const v=this.value.toLowerCase();document.querySelectorAll('.card').forEach(c=>c.style.display=c.dataset.search.includes(v)?'':'none')"/>
</header>
${cards}
</body></html>`;
}

export function parseUniversalBibliographyText(raw: string): {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  abstract_text: string;
}[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const out: {
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    doi: string;
    abstract_text: string;
  }[] = [];

  // 1. CSL-JSON Array
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as Record<string, unknown>[];
      for (const it of arr) {
        const title = String(it.title ?? '').trim();
        if (!title) continue;
        const auArr = Array.isArray(it.author) ? (it.author as Record<string, string>[]) : [];
        const authors = auArr
          .map((a) => (a.family && a.given ? `${a.family}, ${a.given}` : a.family || a.literal || ''))
          .filter(Boolean);
        const dp = (it.issued as { 'date-parts'?: number[][] } | undefined)?.['date-parts'];
        const year = dp?.[0]?.[0] ?? null;
        out.push({
          title,
          authors: authors.length > 0 ? authors : ['Unknown'],
          year,
          venue: String(it['container-title'] ?? ''),
          doi: String(it.DOI ?? ''),
          abstract_text: String(it.abstract ?? ''),
        });
      }
      if (out.length > 0) return out;
    } catch {
      // fall through
    }
  }

  // 2. RIS (`TY  - ` ... `ER  -`)
  if (/^TY\s+-/m.test(trimmed)) {
    const blocks = trimmed.split(/\nER\s*-/);
    for (const blk of blocks) {
      const getField = (code: string) => {
        const m = blk.match(new RegExp(`^${code}\\s+-\\s*(.+)$`, 'm'));
        return m ? m[1].trim() : '';
      };
      const title = getField('TI') || getField('T1');
      if (!title) continue;
      const authors = Array.from(blk.matchAll(/^(?:AU|A1)\s+-\s*(.+)$/gm)).map((m) => m[1].trim());
      const py = parseInt((getField('PY') || getField('Y1')).slice(0, 4), 10);
      out.push({
        title,
        authors: authors.length > 0 ? authors : ['Unknown'],
        year: Number.isFinite(py) ? py : null,
        venue: getField('JO') || getField('T2') || getField('JF'),
        doi: getField('DO'),
        abstract_text: getField('AB'),
      });
    }
    if (out.length > 0) return out;
  }

  // 3. BibTeX / BibLaTeX (`@article{...}`)
  if (/@\w+\s*\{/.test(trimmed)) {
    const entries = trimmed.split(/(?=@\w+\s*\{)/);
    for (const ent of entries) {
      const getBib = (field: string) => {
        const m = ent.match(new RegExp(`${field}\\s*=\\s*[{"]([^}"]+)[}"]`, 'i'));
        return m ? m[1].replace(/\s+/g, ' ').trim() : '';
      };
      const title = getBib('title');
      if (!title) continue;
      const authorRaw = getBib('author');
      const authors = authorRaw
        ? authorRaw.split(/\s+and\s+/i).map((s) => s.trim())
        : ['Unknown'];
      const yr = parseInt(getBib('year') || getBib('date').slice(0, 4), 10);
      out.push({
        title,
        authors,
        year: Number.isFinite(yr) ? yr : null,
        venue: getBib('journal') || getBib('journaltitle') || getBib('booktitle'),
        doi: getBib('doi'),
        abstract_text: getBib('abstract'),
      });
    }
  }
  return out;
}

export function openUniversalBibExchangeModal(opts: {
  libraryTitle: string;
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onImportParsedRecords: (
    items: ReturnType<typeof parseUniversalBibliographyText>
  ) => void;
  onToast: (msg: string) => void;
}) {
  document.getElementById('folio-bib-exchange-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'folio-bib-exchange-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  wrap.innerHTML = `
    <div class="qiqqa-modal-window qiqqa-modal-card" style="width:min(680px,94vw);">
      <div class="qiqqa-modal-titlebar">
        <span>⇄ Universal Bibliography Importer &amp; Portfolio Exporter (BibTeX / RIS / CSL-JSON / HTML)</span>
        <button class="aug-small-btn" id="ubx-close" aria-label="Close dialog" title="Close dialog">✕</button>
      </div>
      <div style="padding:14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:12px;">
        <div style="padding:10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:5px;">
          <div style="font-weight:700;font-size:12px;margin-bottom:6px;">Export Current View (${opts.docs.length} Documents)</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="ubx-exp-html">🌐 Interactive Static HTML Portfolio (.html)</button>
            <button class="aug-small-btn" id="ubx-exp-csl">⬇ CSL-JSON for Pandoc/Typst (.json)</button>
            <button class="aug-small-btn" id="ubx-exp-csv">⬇ Spreadsheet Catalog (.csv)</button>
          </div>
        </div>

        <div>
          <div style="font-weight:700;font-size:12px;margin-bottom:4px;">Import Raw BibTeX / BibLaTeX, RIS, or CSL-JSON Paste</div>
          <textarea id="ubx-paste" placeholder="Paste @article{...} BibTeX, TY  - JOUR RIS records, or [...] CSL-JSON array here..." style="width:100%;min-height:175px;padding:9px;font-family:monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"></textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:6px;">
          <button class="aug-small-btn" id="ubx-cancel">Close</button>
          <button class="aug-small-btn primary" id="ubx-import">+ Parse &amp; Import References into Library</button>
        </div>
      </div>
    </div>
  `;

  wrap.querySelector('#ubx-exp-html')?.addEventListener('click', () => {
    const html = exportDocsAsStaticHtmlPortfolio(opts.libraryTitle, opts.docs, opts.getExtra);
    downloadBlobFile('folio_research_portfolio.html', html, 'text/html;charset=utf-8');
    opts.onToast(`Exported self-contained interactive HTML portfolio (${opts.docs.length} papers)`);
  });
  wrap.querySelector('#ubx-exp-csl')?.addEventListener('click', () => {
    downloadBlobFile('library_references.csl.json', exportDocsAsCslJson(opts.docs), 'application/json');
    opts.onToast(`Exported ${opts.docs.length} references as CSL-JSON`);
  });
  wrap.querySelector('#ubx-exp-csv')?.addEventListener('click', () => {
    const q = (s: string) => `"${(s ?? '').replace(/"/g, '""')}"`;
    const rows = [
      'Citekey,Year,Title,Authors,Venue,DOI,Stage,Rating,Pages,Tags',
      ...opts.docs.map((d) =>
        [
          q(d.citekey),
          d.year ?? '',
          q(d.title),
          q(d.authors_display),
          q(d.venue ?? ''),
          q(d.doi ?? ''),
          q(d.reading_stage),
          d.rating,
          d.page_or_spine_cnt,
          q(d.tags.join('; ')),
        ].join(',')
      ),
    ].join('\n');
    downloadBlobFile('library_catalog.csv', rows, 'text/csv;charset=utf-8');
    opts.onToast(`Exported ${opts.docs.length} rows to CSV`);
  });

  wrap.querySelector('#ubx-import')?.addEventListener('click', () => {
    const raw = wrap.querySelector<HTMLTextAreaElement>('#ubx-paste')?.value ?? '';
    const parsed = parseUniversalBibliographyText(raw);
    if (parsed.length === 0) {
      opts.onToast('No valid BibTeX, RIS, or CSL-JSON entries detected in paste.');
      return;
    }
    opts.onImportParsedRecords(parsed);
    wrap.remove();
  });

  wrap.querySelector('#ubx-close')?.addEventListener('click', () => wrap.remove());
  wrap.querySelector('#ubx-cancel')?.addEventListener('click', () => wrap.remove());
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove();
  });
  document.body.appendChild(wrap);
}

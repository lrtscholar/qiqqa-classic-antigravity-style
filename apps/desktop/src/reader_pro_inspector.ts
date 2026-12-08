// PDF/EPUB Reader Pro inspector: paper diff comparator, acronym glossary and cited references.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { escapeHtml } from './html_util';
import { estimateReadingMinutes } from './library_pro';

// ============================================================================
// 5. PDF / EPUB Reader Pro: Paper Diff Comparator, Acronym Glossary & Cited Refs
// ============================================================================

export function extractDocumentFullCorpusText(
  doc: DocRecord,
  extra: DocExtraUserMeta,
  marginNotes?: string[]
): string {
  const parts = [
    doc.title,
    doc.abstract_text,
    ...(extra.highlights ?? []).map((h) => h.text),
    ...(extra.boxAnnotations ?? []).map((b) => `${b.text} ${b.extractedText ?? ''}`),
    ...Object.values(extra.ocrPages ?? {}),
    ...(marginNotes ?? []),
  ];
  return parts.filter(Boolean).join('\n');
}

export function extractAcronymsFromCorpus(text: string): { acronym: string; expansion: string }[] {
  const found = new Map<string, string>();
  // Match patterns like "Free Spaced Repetition Scheduler (FSRS)" or "Reciprocal Rank Fusion (RRF)"
  const rx = /([A-Z][A-Za-z0-9-]+(?:\s+(?:of|for|and|in|on|by)?\s*[A-Z][A-Za-z0-9-]+){1,6})\s*\(([A-Z][A-Z0-9-]{1,8})\)/g;
  for (const m of text.matchAll(rx)) {
    const exp = m[1].trim();
    const acr = m[2].trim();
    if (!found.has(acr)) found.set(acr, exp);
  }
  // Built-in scholarly acronyms fallback when text mentions common abbreviations
  const common: Record<string, string> = {
    FSRS: 'Free Spaced Repetition Scheduler',
    BM25: 'Best Matching 25 Lexical Ranking',
    BM25F: 'Field-Weighted Best Matching 25',
    RRF: 'Reciprocal Rank Fusion',
    MMR: 'Maximal Marginal Relevance',
    MRL: 'Matryoshka Representation Learning',
    PRISMA: 'Preferred Reporting Items for Systematic Reviews and Meta-Analyses',
    ABDC: 'Australian Business Deans Council Journal Quality List',
    OCR: 'Optical Character Recognition',
    OLS: 'Ordinary Least Squares Regression',
    DOI: 'Digital Object Identifier',
    QCE: 'Question-Claim-Evidence Discourse Model',
  };
  for (const [k, v] of Object.entries(common)) {
    if (!found.has(k) && new RegExp(`\\b${k}\\b`).test(text)) {
      found.set(k, v);
    }
  }
  return Array.from(found.entries())
    .map(([acronym, expansion]) => ({ acronym, expansion }))
    .sort((a, b) => a.acronym.localeCompare(b.acronym));
}

export function openReaderProInspectorModal(opts: {
  doc: DocRecord;
  allDocs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  marginNotes?: string[];
  initialTab: 'diff' | 'glossary' | 'refs';
  onSendToObsidianLitNote?: (doc: DocRecord) => void;
  onGenerateAnkiFromHighlights?: (doc: DocRecord) => void;
  onOpenOtherDoc: (docId: string) => void;
  onToast: (msg: string) => void;
}) {
  document.getElementById('folio-reader-pro-modal')?.remove();
  let tab = opts.initialTab;
  let compareDocId = opts.allDocs.find((d) => d.id !== opts.doc.id)?.id ?? opts.doc.id;
  const wrap = document.createElement('div');
  wrap.id = 'folio-reader-pro-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const wordDiffHtml = (aText: string, bText: string): string => {
    const aWords = aText.split(/\s+/).filter(Boolean).slice(0, 260);
    const bWords = bText.split(/\s+/).filter(Boolean).slice(0, 260);
    const aSet = new Set(aWords.map((w) => w.toLowerCase()));
    const bSet = new Set(bWords.map((w) => w.toLowerCase()));
    const leftHtml = aWords
      .map((w) =>
        bSet.has(w.toLowerCase())
          ? escapeHtml(w)
          : `<span style="background:#fee2e2;color:#991b1b;padding:0 2px;border-radius:2px;">${escapeHtml(w)}</span>`
      )
      .join(' ');
    const rightHtml = bWords
      .map((w) =>
        aSet.has(w.toLowerCase())
          ? escapeHtml(w)
          : `<span style="background:#dcfce7;color:#166534;padding:0 2px;border-radius:2px;">${escapeHtml(w)}</span>`
      )
      .join(' ');
    return `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div style="padding:10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;font-size:12px;line-height:1.55;">
          <div style="font-weight:700;margin-bottom:5px;color:var(--q-link);">A: @${escapeHtml(opts.doc.citekey)}</div>
          ${leftHtml || '<em>No abstract/highlights</em>'}
        </div>
        <div style="padding:10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;font-size:12px;line-height:1.55;">
          <div style="font-weight:700;margin-bottom:5px;color:var(--q-link);">B: Selected Comparison Paper</div>
          ${rightHtml || '<em>No abstract/highlights</em>'}
        </div>
      </div>`;
  };

  const render = () => {
    const exA = opts.getExtra(opts.doc);
    const corpus = extractDocumentFullCorpusText(opts.doc, exA, opts.marginNotes);
    const acronyms = extractAcronymsFromCorpus(corpus);
    const otherDoc = opts.allDocs.find((d) => d.id === compareDocId) ?? opts.doc;
    const exB = opts.getExtra(otherDoc);
    const corpusB = extractDocumentFullCorpusText(otherDoc, exB);

    // Detect inline `(Author, 20XX)` or `Author et al. (20XX)` citations in corpus
    const citedMatches = Array.from(
      corpus.matchAll(/\b([A-Z][a-zA-Z-]+)(?:\s+et\s+al\.)?(?:,?\s+|\s*\()((?:19|20)\d{2})\b/g)
    ).map((m) => ({ author: m[1], year: Number(m[2]), raw: m[0] }));
    const uniqueRefs = new Map<string, { author: string; year: number; raw: string }>();
    for (const c of citedMatches) {
      uniqueRefs.set(`${c.author.toLowerCase()}_${c.year}`, c);
    }

    wrap.innerHTML = `
      <div class="qiqqa-modal-window qiqqa-modal-card" style="width:min(760px,95vw);">
        <div class="qiqqa-modal-titlebar">
          <span>🔬 Paper Companion Lab — @${escapeHtml(opts.doc.citekey)} (~${estimateReadingMinutes(opts.doc)}m read)</span>
          <button class="aug-small-btn" id="rpm-close" aria-label="Close dialog" title="Close dialog">✕</button>
        </div>
        <div style="padding:12px 14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="aug-small-btn ${tab === 'glossary' ? 'primary' : ''}" data-rpm-tab="glossary">📖 Acronym &amp; Term Glossary (${acronyms.length})</button>
              <button class="aug-small-btn ${tab === 'diff' ? 'primary' : ''}" data-rpm-tab="diff">⚖ Paper-vs-Paper Diff Comparator</button>
              <button class="aug-small-btn ${tab === 'refs' ? 'primary' : ''}" data-rpm-tab="refs">🔗 Detected In-Text Citations (${uniqueRefs.size})</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="aug-small-btn primary" id="rpm-obsidian">💎 Send to Obsidian Lit Note</button>
              <button class="aug-small-btn" id="rpm-anki">🧠 Auto-Build Anki Deck (${(exA.highlights ?? []).length} HLs)</button>
            </div>
          </div>

          <div style="max-height:390px;overflow-y:auto;">
            ${
              tab === 'glossary'
                ? acronyms.length === 0
                  ? `<div style="padding:20px;text-align:center;color:var(--q-muted);">No acronyms detected yet in abstract, highlights, or OCR text.</div>`
                  : `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:7px;">
                      ${acronyms
                        .map(
                          (a) => `
                        <div style="padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                          <strong style="color:var(--q-link);font-size:12.5px;">${escapeHtml(a.acronym)}</strong>
                          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-top:2px;">${escapeHtml(a.expansion)}</div>
                        </div>`
                        )
                        .join('')}
                    </div>`
                : tab === 'diff'
                  ? `
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:12px;">
                      <strong>Compare @${escapeHtml(opts.doc.citekey)} against:</strong>
                      <select id="rpm-cmp-sel" style="flex:1;padding:4px 6px;">
                        ${opts.allDocs
                          .map(
                            (d) =>
                              `<option value="${escapeHtml(d.id)}" ${d.id === compareDocId ? 'selected' : ''}>@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 56))}</option>`
                          )
                          .join('')}
                      </select>
                    </div>
                    ${wordDiffHtml(corpus, corpusB)}
                  `
                  : uniqueRefs.size === 0
                    ? `<div style="padding:20px;text-align:center;color:var(--q-muted);">No parenthetical Author (Year) citations detected in extracted passages yet. Run Local OCR or add highlights to scan more pages.</div>`
                    : `<div style="display:flex;flex-direction:column;gap:5px;">
                        ${Array.from(uniqueRefs.values())
                          .map((r) => {
                            const hit = opts.allDocs.find(
                              (d) =>
                                d.year === r.year &&
                                d.authors_display.toLowerCase().includes(r.author.toLowerCase())
                            );
                            return `
                              <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;font-size:12px;">
                                <span><strong>${escapeHtml(r.author)} (${r.year})</strong> — matched mention <code>${escapeHtml(r.raw)}</code></span>
                                ${
                                  hit
                                    ? `<button class="aug-small-btn primary" data-rpm-open="${escapeHtml(hit.id)}">✓ Open @${escapeHtml(hit.citekey)}</button>`
                                    : `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Not in local library yet</span>`
                                }
                              </div>`;
                          })
                          .join('')}
                      </div>`
            }
          </div>
        </div>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-rpm-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        tab = b.dataset.rpmTab as 'diff' | 'glossary' | 'refs';
        render();
      })
    );
    wrap.querySelector<HTMLSelectElement>('#rpm-cmp-sel')?.addEventListener('change', (e) => {
      compareDocId = (e.target as HTMLSelectElement).value;
      render();
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-rpm-open]').forEach((b) =>
      b.addEventListener('click', () => {
        opts.onOpenOtherDoc(b.dataset.rpmOpen!);
        wrap.remove();
      })
    );
    wrap.querySelector('#rpm-obsidian')?.addEventListener('click', () => {
      opts.onSendToObsidianLitNote?.(opts.doc);
      wrap.remove();
    });
    wrap.querySelector('#rpm-anki')?.addEventListener('click', () => {
      opts.onGenerateAnkiFromHighlights?.(opts.doc);
      wrap.remove();
    });
    wrap.querySelector('#rpm-close')?.addEventListener('click', () => wrap.remove());
  };

  render();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove();
  });
  document.body.appendChild(wrap);
}

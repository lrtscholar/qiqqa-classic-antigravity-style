// Questions-Claims-Evidence (QCE) discourse and CiTO citation-intent ledger (discourse tab).

import type { DocRecord, WordBlockDto } from './bridge';
import { isChapterSource } from './source_metadata';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';
import { loadLocalJson, saveLocalJson } from './local_store';
import { escapeHtml } from './html_util';

// ============================================================================
// 2. Questions–Claims–Evidence (QCE) Discourse & CiTO Citation-Intent Ledger
// ============================================================================

export type CitationIntentKind =
  | 'Supports'
  | 'Contrasts'
  | 'Extends'
  | 'UsesMethod'
  | 'UsesData'
  | 'Critiques';

export const CITO_URI_BY_INTENT: Record<CitationIntentKind, string> = {
  Supports: 'http://purl.org/spar/cito/supports',
  Contrasts: 'http://purl.org/spar/cito/disagreesWith',
  Extends: 'http://purl.org/spar/cito/extends',
  UsesMethod: 'http://purl.org/spar/cito/usesMethodIn',
  UsesData: 'http://purl.org/spar/cito/usesDataFrom',
  Critiques: 'http://purl.org/spar/cito/critiques',
};

export interface DiscourseEvidenceItem {
  id: string;
  sourceLibraryId?: string;
  docId: string;
  citekey: string;
  pageOrLoc: string;
  quote: string;
  intent: CitationIntentKind;
}

export interface DiscourseClaimItem {
  id: string;
  sourceLibraryId?: string;
  questionText: string;
  claimText: string;
  evidence: DiscourseEvidenceItem[];
}

const DISCOURSE_STORAGE_KEY = 'folio_discourse_qce_v7';

export function loadDiscourseClaims(docs: DocRecord[]): DiscourseClaimItem[] {
  // An empty list is the user's choice (every claim deleted); only nothing stored gets the samples.
  return loadLocalJson(
    DISCOURSE_STORAGE_KEY,
    'discourse claims',
    (v) => (Array.isArray(v) ? (v as DiscourseClaimItem[]) : null),
    () => sampleDiscourseClaims(docs)
  );
}

function sampleDiscourseClaims(docs: DocRecord[]): DiscourseClaimItem[] {
  const fsrs = docs.find((d) => d.id === 'doc-fsrs');
  const elas = docs.find((d) => d.id === 'doc-asreview');
  if (!fsrs && !elas) return [];
  return [
    {
      id: 'clm-1',
      questionText: 'RQ1: How do adaptive memory models compare against static spaced-repetition intervals?',
      claimText:
        'Sample claim: memory-model scheduling (difficulty, stability, retrievability) can reduce review workload compared with fixed intervals.',
      evidence: fsrs
        ? [
            {
              id: 'ev-1',
              docId: fsrs.id,
              citekey: fsrs.citekey,
              pageOrLoc: 'p.1',
              quote:
                'Sample note: the paper treats review scheduling as a stochastic shortest-path problem over a memory model of difficulty, stability and retrievability.',
              intent: 'Supports',
            },
          ]
        : [],
    },
    {
      id: 'clm-2',
      questionText: 'RQ2: Can lightweight CPU classifiers replace cloud LLMs for systematic literature screening?',
      claimText:
        'Sample claim: active-learning screening with simple local models can find most relevant records while keeping the process reproducible.',
      evidence: elas
        ? [
            {
              id: 'ev-2',
              docId: elas.id,
              citekey: elas.citekey,
              pageOrLoc: 'p.2',
              quote:
                'Sample note: ASReview ranks unscreened records with active learning so likely-relevant abstracts come first.',
              intent: 'UsesMethod',
            },
          ]
        : [],
    },
  ];
}

export function saveDiscourseClaims(claims: DiscourseClaimItem[]) {
  saveLocalJson(DISCOURSE_STORAGE_KEY, claims, 'the discourse claims');
}

/** Emit Word blocks while the exact source boundaries are known. Re-parsing
 * Markdown cannot distinguish nested quotation marks or example citekeys. */
export function discourseOutline(claims: DiscourseClaimItem[], docs: DocRecord[], libraryId: string) {
  const citekeys = new Set<string>();
  let allLinked = true;
  const blocks: WordBlockDto[] = [];
  const markdown = claims.map((claim) => {
    const owned = claim.sourceLibraryId === libraryId;
    if (!owned) allLinked = false;
    const prose = (text: string) => owned ? { text } : { text, captured: [{ start: 0, text }] };
    blocks.push({ kind: 'heading', level: 3, ...prose(claim.questionText) },
      { kind: 'paragraph', ...prose(`Claim: ${claim.claimText}`) });
    const lines = claim.evidence.map((item) => {
      const content = `[${item.intent}] "${item.quote}" (${item.pageOrLoc})`;
      const text = `${content} [@${item.citekey}]`;
      const matching = docs.filter((doc) => doc.citekey.toLowerCase() === item.citekey.toLowerCase());
      const linked = item.sourceLibraryId === libraryId && matching.length === 1 && matching[0].id === item.docId;
      // Preserve an older entry's text but never bind its key to a new library.
      blocks.push({ kind: 'bullet', text, captured: [{ start: 0, text: linked ? content : text }] });
      if (linked) citekeys.add(item.citekey);
      else allLinked = false;
      return `- ${text}`;
    });
    return `### ${claim.questionText}\n**Claim:** ${claim.claimText}\n${lines.join('\n')}`;
  }).join('\n\n');
  return { markdown, citekeys: allLinked ? [...citekeys] : [], blocks };
}

export function renderDiscourseLedgerTab(
  container: HTMLElement,
  opts: {
    docs: DocRecord[];
    libraryId: string;
    getExtra: (d: DocRecord) => DocExtraUserMeta;
    onOpenDoc: (docId: string) => void;
    onSendOutlineToWord: (outline: ReturnType<typeof discourseOutline>) => void;
    onToast: (msg: string) => void;
  }
) {
  const claims = loadDiscourseClaims(opts.docs);

  const intentBadgeStyle = (intent: CitationIntentKind): string => {
    const isDark = document.documentElement.getAttribute('data-color-scheme') === 'dark';
    switch (intent) {
      case 'Supports':
        return isDark
          ? 'background:#14532d;color:#bbf7d0;border-color:#22c55e;'
          : 'background:#dcfce7;color:#166534;border-color:#86efac;';
      case 'Contrasts':
      case 'Critiques':
        return isDark
          ? 'background:#7f1d1d;color:#fecaca;border-color:#f87171;'
          : 'background:#fee2e2;color:#991b1b;border-color:#fca5a5;';
      case 'Extends':
        return isDark
          ? 'background:#1e3a8a;color:#bfdbfe;border-color:#60a5fa;'
          : 'background:#dbeafe;color:#1e40af;border-color:#93c5fd;';
      case 'UsesMethod':
      case 'UsesData':
        return isDark
          ? 'background:#78350f;color:#fde68a;border-color:#fbbf24;'
          : 'background:#fef3c7;color:#92400e;border-color:#fcd34d;';
    }
  };

  const render = () => {
    const isDark = document.documentElement.getAttribute('data-color-scheme') === 'dark';
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--q-verylight);">
        <div class="aug-toolbar-tray" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px;">
              ${icon('discourse', 17)} Discourse QCE &amp; CiTO Citation-Intent Ledger
            </span>
            <button class="aug-small-btn primary" id="dl-add-claim">+ New Question / Claim</button>
            ${
              claims.length > 0
                ? `<select id="dl-harvest-target" title="Target Claim for Harvested Highlights" style="max-width:210px;padding:2px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                    ${claims
                      .map(
                        (c, i) =>
                          `<option value="${escapeHtml(c.id)}">Claim ${i + 1}: ${escapeHtml(c.claimText.slice(0, 32))}...</option>`
                      )
                      .join('')}
                  </select>`
                : ''
            }
            <button class="aug-small-btn" id="dl-harvest-hl">✦ Harvest Paper Highlights</button>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="dl-send-word">${icon('word', 13)} Send Argument Outline to Word (.docx)</button>
            <button class="aug-small-btn" id="dl-copy-jsonld">Copy CiTO JSON-LD</button>
          </div>
        </div>

        <div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:14px;">
          ${claims
            .map((clm) => {
              const supCnt = clm.evidence.filter((e) => e.intent === 'Supports' || e.intent === 'Extends').length;
              const conCnt = clm.evidence.filter((e) => e.intent === 'Contrasts' || e.intent === 'Critiques').length;
              const statusBadge =
                conCnt > 0 && supCnt > 0
                  ? `<span class="q-semantic-pill" style="${isDark ? 'background:#78350f;color:#fde68a;' : 'background:#fef3c7;color:#92400e;'}">⚡ Contested (${supCnt} Support · ${conCnt} Contrast)</span>`
                  : supCnt >= 1
                    ? `<span class="q-semantic-pill" style="${isDark ? 'background:#14532d;color:#bbf7d0;' : 'background:#dcfce7;color:#166534;'}">✓ Consensus (${supCnt} Supporting)</span>`
                    : `<span class="q-semantic-pill" style="background:var(--q-light);color:var(--q-muted);">Needs Evidence</span>`;

              return `
                <div style="background:var(--q-surface);border:1px solid var(--q-veryverydark);border-radius:6px;padding:12px 14px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-link);text-transform:uppercase;">${escapeHtml(clm.questionText)}</span>
                    <div style="display:flex;align-items:center;gap:6px;">
                      ${statusBadge}
                      <button aria-label="Delete Claim" class="aug-small-btn" data-dl-del-clm="${escapeHtml(clm.id)}" title="Delete Claim">✕</button>
                    </div>
                  </div>
                  <div style="font-weight:700;font-size:14px;line-height:1.4;margin-bottom:10px;color:var(--q-text);">
                    Claim: ${escapeHtml(clm.claimText)}
                  </div>

                  <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:10px;">
                    ${clm.evidence
                      .map(
                        (ev) => `
                      <div style="padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                        <div style="flex:1;">
                          <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap;">
                            <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;padding:1px 6px;border-radius:999px;border:1px solid;${intentBadgeStyle(ev.intent)}">cito:${escapeHtml(ev.intent)}</span>
                            <button class="q-hyperlink" data-dl-open="${escapeHtml(ev.docId)}" ${ev.sourceLibraryId === opts.libraryId && opts.docs.filter((d) => d.id === ev.docId).length === 1 ? '' : 'disabled title="Open the original library or relink this evidence"'} style="font-weight:700;">@${escapeHtml(ev.citekey)} (${escapeHtml(ev.pageOrLoc)})</button>
                          </div>
                          <div style="font-size:12px;font-style:italic;color:var(--q-text);">"${escapeHtml(ev.quote)}"</div>
                        </div>
                        <button class="aug-small-btn" data-dl-del-ev="${escapeHtml(clm.id)}::${escapeHtml(ev.id)}" aria-label="Remove evidence" title="Remove evidence">✕</button>
                      </div>`
                      )
                      .join('')}
                  </div>

                  <!-- Inline Add Evidence Row -->
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding-top:8px;border-top:1px dashed var(--q-verydark);">
                    <select data-dl-ev-doc="${escapeHtml(clm.id)}" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                      ${opts.docs
                        .map(
                          (d) =>
                            `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 34))}</option>`
                        )
                        .join('')}
                    </select>
                    <select data-dl-ev-intent="${escapeHtml(clm.id)}" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                      ${(['Supports', 'Contrasts', 'Extends', 'UsesMethod', 'UsesData', 'Critiques'] as CitationIntentKind[])
                        .map((k) => `<option value="${k}">${k}</option>`)
                        .join('')}
                    </select>
                    <input data-dl-ev-loc="${escapeHtml(clm.id)}" value="p.1" title="Page or Section Locator" style="width:62px;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                    <input data-dl-ev-quote="${escapeHtml(clm.id)}" placeholder="Grounded verbatim quote or finding..." style="flex:1;min-width:190px;padding:4px 7px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                    <button class="aug-small-btn primary" data-dl-add-ev="${escapeHtml(clm.id)}">+ Link Evidence</button>
                  </div>
                </div>`;
            })
            .join('')}
        </div>
      </div>
    `;

    container.querySelector('#dl-add-claim')?.addEventListener('click', () => {
      const rq = window.prompt('Research question') || '';
      if (!rq.trim()) return;
      const clm = window.prompt('Testable claim or hypothesis') || '';
      if (!clm.trim()) return;
      claims.unshift({
        sourceLibraryId: opts.libraryId,
        id: `clm-${Date.now()}`,
        questionText: rq.trim(),
        claimText: clm.trim(),
        evidence: [],
      });
      saveDiscourseClaims(claims);
      render();
    });

    container.querySelector('#dl-harvest-hl')?.addEventListener('click', () => {
      if (claims.length === 0) return;
      let added = 0;
      const targetId = container.querySelector<HTMLSelectElement>('#dl-harvest-target')?.value;
      const target = claims.find((c) => c.id === targetId) ?? claims[0];
      for (const d of opts.docs) {
        const ex = opts.getExtra(d);
        for (const hl of ex.highlights ?? []) {
          if (!target.evidence.some((e) => e.sourceLibraryId === opts.libraryId && e.docId === d.id && e.quote === hl.text)) {
            target.evidence.push({
              sourceLibraryId: opts.libraryId,
              id: `ev-${Date.now()}-${added}`,
              docId: d.id,
              citekey: d.citekey,
              pageOrLoc: `${isChapterSource(d) ? 'ch.' : 'p.'} ${hl.page}`,
              quote: hl.text,
              intent: hl.semanticLabel?.toLowerCase().includes('critique') ? 'Contrasts' : 'Supports',
            });
            added++;
          }
        }
      }
      saveDiscourseClaims(claims);
      opts.onToast(added > 0 ? `Harvested ${added} highlighted passage(s) into Discourse Ledger` : 'All current highlights are already linked');
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-dl-del-clm]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = claims.findIndex((c) => c.id === b.dataset.dlDelClm);
        if (idx >= 0) claims.splice(idx, 1);
        saveDiscourseClaims(claims);
        render();
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-del-ev]').forEach((b) =>
      b.addEventListener('click', () => {
        const [cid, eid] = b.dataset.dlDelEv!.split('::');
        const clm = claims.find((c) => c.id === cid);
        if (clm) {
          clm.evidence = clm.evidence.filter((e) => e.id !== eid);
          saveDiscourseClaims(claims);
          render();
        }
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-add-ev]').forEach((b) =>
      b.addEventListener('click', () => {
        const cid = b.dataset.dlAddEv!;
        const clm = claims.find((c) => c.id === cid);
        if (!clm) return;
        const docId = (container.querySelector(`[data-dl-ev-doc="${cid}"]`) as HTMLSelectElement).value;
        const intent = (container.querySelector(`[data-dl-ev-intent="${cid}"]`) as HTMLSelectElement)
          .value as CitationIntentKind;
        const locVal =
          (container.querySelector(`[data-dl-ev-loc="${cid}"]`) as HTMLInputElement | null)?.value.trim() || 'p.1';
        const quote = (container.querySelector(`[data-dl-ev-quote="${cid}"]`) as HTMLInputElement).value.trim();
        const doc = opts.docs.find((d) => d.id === docId);
        if (!doc || !quote) return;
        clm.evidence.push({
          sourceLibraryId: opts.libraryId,
          id: `ev-${Date.now()}`,
          docId: doc.id,
          citekey: doc.citekey,
          pageOrLoc: locVal,
          quote,
          intent,
        });
        saveDiscourseClaims(claims);
        render();
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-open]').forEach((b) =>
      b.addEventListener('click', () => opts.onOpenDoc(b.dataset.dlOpen!))
    );

    container.querySelector('#dl-send-word')?.addEventListener('click', () => {
      opts.onSendOutlineToWord(discourseOutline(claims, opts.docs, opts.libraryId));
    });

    container.querySelector('#dl-copy-jsonld')?.addEventListener('click', () => {
      const graph = claims.flatMap((c) =>
        c.evidence.map((e) => ({
          '@type': 'ScholarlyCitation',
          claim: c.claimText,
          citationIntent: CITO_URI_BY_INTENT[e.intent],
          citedWork: `@${e.citekey}`,
          locator: e.pageOrLoc,
          verbatimQuote: e.quote,
        }))
      );
      void copyTextReporting(
        JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2),
        'Copied CiTO-compatible JSON-LD citation intent graph to clipboard',
        opts.onToast
      );
    });
  };

  render();
}

// Questions-Claims-Evidence (QCE) discourse and CiTO citation-intent ledger (discourse tab).

import type { DocRecord, WordBlockDto } from './bridge';
import { isChapterSource } from './source_metadata';
import { activePdfId } from './pdf_file_details';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';
import { isLocalStoreLocked, loadLocalJson, readLocal, saveLocalJson } from './local_store';
import { localRevisionWrite } from './local_revision_lock';
import { stableHash } from './import_merge_core';
import { html, setHtml } from './html_util';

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
  pdfId?: string;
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
  return saveLocalJson(DISCOURSE_STORAGE_KEY, claims, 'the discourse claims');
}

// The same record can acquire a different primary file in another pane.
// Older entries have no file identity and retain their document-level link.
function sourceMatches(item: DiscourseEvidenceItem, doc: DocRecord) {
  return doc.id === item.docId && (!item.pdfId || item.pdfId === activePdfId(doc));
}

function selectionKey(doc: DocRecord) {
  return JSON.stringify([doc.id, doc.citekey, doc.doc_kind, activePdfId(doc) ?? doc.content_blake3, doc.browserPdfRevision]);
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
      const linked = item.sourceLibraryId === libraryId && matching.length === 1 && sourceMatches(item, matching[0]);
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

// Keep unfinished fields with their open tab. Theme changes and switching
// tools replace its DOM. Nothing here is written to disk or copied into a
// named layout, and another library cannot inherit a quotation.
type LedgerWrite = 'changed' | 'saved' | 'failed' | 'source-changed';
interface LedgerDrafts {
  fields: Map<string, { values: string[]; source?: string }>;
  question: string;
  claim: string;
  saving?: Promise<LedgerWrite>;
}

const openDrafts = new WeakMap<object, Map<string, LedgerDrafts>>();

function draftsFor(owner: object, libraryId: string): LedgerDrafts {
  let libraries = openDrafts.get(owner);
  if (!libraries) openDrafts.set(owner, libraries = new Map());
  let drafts = libraries.get(libraryId);
  if (!drafts) {
    drafts = { fields: new Map(), question: '', claim: '' };
    libraries.set(libraryId, drafts);
  }
  return drafts;
}

function draftKey(claim: DiscourseClaimItem) {
  return JSON.stringify([claim.sourceLibraryId, claim.id, claim.questionText, claim.claimText]);
}

export function renderDiscourseLedgerTab(
  container: HTMLElement,
  opts: {
    docs: DocRecord[];
    libraryId: string;
    tab?: object;
    currentDocs?: (libraryId: string) => DocRecord[];
    getExtra: (d: DocRecord) => DocExtraUserMeta;
    onOpenDoc: (docId: string) => void;
    onSendOutlineToWord: (outline: ReturnType<typeof discourseOutline>) => void;
    onToast: (msg: string) => void;
  }
) {
  const drafts = draftsFor(opts.tab ?? container, opts.libraryId);
  const currentDocs = () => opts.currentDocs?.(opts.libraryId) ?? opts.docs;
  const read = () => readLocal(DISCOURSE_STORAGE_KEY, undefined, 'the discourse claims');
  let snapshot = read();
  let claims = loadDiscourseClaims(opts.docs);
  // Do not carry a draft over to a deleted or replaced claim. If it cannot be
  // restored safely, keep the fields in place so the author can copy the draft.
  const canRefresh = (latest: DiscourseClaimItem[]) => {
    for (const group of container.querySelectorAll('.dl-fields')) {
      const paper = group.querySelector<HTMLSelectElement>('[data-dl-ev-doc]')!;
      const intent = group.querySelector<HTMLSelectElement>('[data-dl-ev-intent]')!;
      if (!paper.value && intent.selectedIndex === 0 &&
          !Array.from(group.querySelectorAll('input')).some((el) => el.value)) continue;
      const prior = claims.find((claim) => claim.id === paper.dataset.dlEvDoc);
      const next = latest.find((claim) => claim.id === paper.dataset.dlEvDoc);
      if (!prior || !next || prior.sourceLibraryId !== next.sourceLibraryId ||
          prior.questionText !== next.questionText || prior.claimText !== next.claimText) return false;
    }
    return true;
  };
  // Serialize with other windows and Vault restores. Compare exact bytes under
  // the lock. Never clear a quote unless that version was durably recorded.
  const commit = async (next: DiscourseClaimItem[], linkedClaimId?: string) => {
    const ledger = container.querySelector<HTMLElement>('.dl-ledger');
    if (!ledger || ledger.inert || drafts.saving) return false;
    const focused = document.activeElement;
    ledger.inert = true;
    ledger.setAttribute('aria-busy', 'true');
    drafts.saving = localRevisionWrite<LedgerWrite>({
      name: 'folio-discourse-ledger', subject: 'the evidence ledger',
      currentRevision: () => stableHash(read()),
    }, () => {
      const current = read();
      if (isLocalStoreLocked(DISCOURSE_STORAGE_KEY)) return 'failed';
      if (current !== snapshot) return 'changed';
      if (linkedClaimId) {
        const target = claims.find((claim) => claim.id === linkedClaimId);
        const draft = target && drafts.fields.get(draftKey(target));
        const selected = currentDocs().filter((d) => d.id === draft?.values[0]);
        if (selected.length !== 1 || selectionKey(selected[0]) !== draft?.source) return 'source-changed';
      }
      return saveDiscourseClaims(next) ? 'saved' : 'failed';
    }, 'failed');
    const result = await drafts.saving;
    delete drafts.saving;
    if (result === 'saved') {
      // Clear only the submitted or explicitly deleted card, even if the
      // original pane was detached while this window waited for the lock.
      const remaining = new Set(next.map((claim) => claim.id));
      for (const claim of claims) {
        if (claim.id === linkedClaimId || !remaining.has(claim.id)) drafts.fields.delete(draftKey(claim));
      }
      if (next.length > claims.length) drafts.question = drafts.claim = '';
    }
    ledger.inert = false;
    ledger.removeAttribute('aria-busy');
    // A queued write can finish after the user has switched tools.
    if (!ledger.isConnected || !container.contains(ledger)) return false;
    if (result === 'saved') {
      snapshot = JSON.stringify(next);
      claims = next;
      render(linkedClaimId);
      return true;
    }
    if (focused instanceof HTMLElement && ledger.contains(focused) && document.activeElement === document.body) focused.focus();
    if (result === 'source-changed') {
      renderDiscourseLedgerTab(container, { ...opts, docs: currentDocs() });
      opts.onToast('The source paper changed. Review the passage and choose the paper again.');
      return false;
    }
    if (result === 'changed') {
      const raw = read();
      const latest = loadDiscourseClaims(opts.docs);
      if (!isLocalStoreLocked(DISCOURSE_STORAGE_KEY) && canRefresh(latest)) {
        snapshot = raw;
        claims = latest;
        render(linkedClaimId);
        opts.onToast('Another window changed the ledger. Review the updated claims and try again.');
      } else {
        opts.onToast('A claim changed in another window. Copy your unsaved drafts before reopening this ledger.');
      }
      return false;
    }
    opts.onToast('Could not save the evidence ledger. Your changes are unsaved. Keep this tab open and try again.');
    return false;
  };
  const updateEvidence = (target: DiscourseClaimItem, evidence: DiscourseEvidenceItem[], linkedClaimId?: string) =>
    commit(claims.map((claim) => claim === target ? { ...claim, evidence } : claim), linkedClaimId);

  const counts = new Map<string, number>();
  for (const d of opts.docs) counts.set(d.id, (counts.get(d.id) ?? 0) + 1);
  const papers = opts.docs.filter((d) => counts.get(d.id) === 1);
  const byId = new Map(papers.map((doc) => [doc.id, doc]));
  const intents = Object.keys(CITO_URI_BY_INTENT) as CitationIntentKind[];
  const relationship = (intent: CitationIntentKind) => intent === 'UsesMethod' ? 'Uses method'
    : intent === 'UsesData' ? 'Uses data' : intent;

  const render = (focusClaimId?: string) => {
    const scrollTop = container.querySelector('.dl-claims')?.scrollTop ?? 0;
    const previousTarget = container.querySelector<HTMLSelectElement>('#dl-harvest-target')?.value;
    const keys = new Map(claims.map((claim) => [claim.id, draftKey(claim)]));
    const fields = (clm: DiscourseClaimItem) => html`
      <div class="dl-fields" role="group" aria-label="Link evidence">
        <label>Paper
          <select data-dl-ev-doc="${clm.id}" required>
            <option value="">Choose a paper…</option>
          </select>
        </label>
        <label>Relationship
          <select data-dl-ev-intent="${clm.id}">
            ${intents.map((intent) => html`<option value="${intent}">${relationship(intent)}</option>`)}
          </select>
        </label>
        <label>Page or section
          <input data-dl-ev-loc="${clm.id}" placeholder="e.g. p. 4" />
        </label>
        <label>Quote or finding
          <input data-dl-ev-quote="${clm.id}" placeholder="Add the supporting or contrasting passage" required />
        </label>
        <button class="aug-small-btn primary" data-dl-add-ev="${clm.id}">Link evidence</button>
      </div>`;
    const evidence = (clm: DiscourseClaimItem, ev: DiscourseEvidenceItem) => {
      const doc = byId.get(ev.docId);
      const local = ev.sourceLibraryId === opts.libraryId && doc && sourceMatches(ev, doc);
      return html`
        <div class="dl-evidence">
          <div>
            <div class="dl-group">
              <strong class="dl-intent" data-intent="${ev.intent}">${relationship(ev.intent)}</strong>
              ${local ? html`<button class="q-hyperlink" data-dl-open="${ev.docId}">@${ev.citekey} (${ev.pageOrLoc})</button>`
                : html`<span title="Open the original library or relink this evidence">@${ev.citekey} (${ev.pageOrLoc}) · Unlinked</span>`}
            </div>
            <blockquote>${ev.quote}</blockquote>
          </div>
          <button class="aug-small-btn" data-dl-del-ev="${ev.id}" data-claim="${clm.id}"
            aria-label="Remove evidence from ${ev.citekey}" title="Remove evidence">${icon('close', 13)}</button>
        </div>`;
    };
    setHtml(container, html`
      <section class="dl-ledger" aria-label="Questions, claims and evidence">
        <div class="aug-toolbar-tray">
          <div class="dl-group">
            <strong>${icon('discourse', 17)} Discourse ledger</strong>
            <button class="aug-small-btn primary" id="dl-add-claim">+ New question and claim</button>
          </div>
          ${claims.length > 0 && html`
            <div class="dl-group">
              <select id="dl-harvest-target" aria-label="Claim for harvested highlights">
                ${claims.map((c, i) => html`<option value="${c.id}">${i + 1}. ${c.claimText}</option>`)}
              </select>
              <button class="aug-small-btn" id="dl-harvest-hl">Harvest highlights</button>
            </div>
            <div class="dl-group">
              <button class="aug-small-btn" id="dl-send-word">${icon('word', 13)} Send outline to Word</button>
              <button class="aug-small-btn" id="dl-copy-jsonld">Copy CiTO JSON-LD</button>
            </div>
          `}
        </div>
        <div class="dl-claims">
          ${!claims.length && html`<article class="dl-sheet">
            <h2>What question are you investigating?</h2>
            <p>Start with a question and a claim. Link quotations to their papers, weigh the evidence and send your outline to Word.</p>
          </article>`}
          ${claims.map((clm, i) => {
            const count = clm.evidence.length;
            const supporting = clm.evidence.filter((e) => e.intent === 'Supports').length;
            const critical = clm.evidence.filter((e) => e.intent === 'Contrasts' || e.intent === 'Critiques').length;
            const extensions = clm.evidence.filter((e) => e.intent === 'Extends').length;
            const methods = clm.evidence.filter((e) => e.intent === 'UsesMethod').length;
            const data = clm.evidence.filter((e) => e.intent === 'UsesData').length;
            const summary = [
              count === 1 ? '1 passage' : `${count} passages`,
              supporting && `${supporting} supporting`,
              critical && `${critical} contrasting or critical`,
              extensions && `${extensions} extending the claim`,
              methods && `${methods} on methods`,
              data && `${data} on data`,
            ].filter(Boolean).join(' · ');
            return html`
              <article class="dl-sheet" aria-labelledby="dl-question-${i}">
                <div class="dl-row">
                  <h2 id="dl-question-${i}">${clm.questionText}</h2>
                  <button class="aug-small-btn" data-dl-del-clm="${clm.id}" title="Delete claim"
                    aria-label="Delete claim ${i + 1}">${icon('close', 13)}</button>
                </div>
                <p class="dl-claim">${clm.claimText}</p>
                <div class="dl-count">
                  ${count ? summary : 'No evidence linked yet'}
                </div>
                ${clm.evidence.map((ev) => evidence(clm, ev))}
                ${papers.length || drafts.fields.has(draftKey(clm)) ? fields(clm) : html`<p>Choose a library with papers to link new evidence.</p>`}
              </article>`;
          })}
        </div>
      </section>
    `);

    // Only materialise a full library of options in a picker when it is used.
    container.querySelectorAll<HTMLSelectElement>('[data-dl-ev-doc]').forEach((select) => {
      const populate = () => {
        if (select.options.length > 1) return;
        const options = document.createDocumentFragment();
        for (const paper of papers) options.append(new Option(`@${paper.citekey} — ${paper.title}`, paper.id));
        select.append(options);
      };
      select.addEventListener('pointerdown', populate);
      select.addEventListener('focus', populate);
      const key = keys.get(select.dataset.dlEvDoc!);
      if (!key) return;
      const group = select.closest('.dl-fields')!;
      const controls = Array.from(group.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select, input'));
      const remember = (event: Event) => {
        const values = controls.map((el) => el.value);
        const doc = byId.get(values[0]);
        // A location or quote edit cannot silently confirm a replacement PDF.
        const source = event.target === select ? doc && selectionKey(doc) : drafts.fields.get(key)?.source;
        if (values[0] || values[1] !== intents[0] || values[2] || values[3]) drafts.fields.set(key, { values, source });
        else drafts.fields.delete(key);
      };
      group.addEventListener('input', remember);
      group.addEventListener('change', remember);
      const draft = drafts.fields.get(key);
      if (!draft) return;
      if (draft.values[0]) {
        const doc = byId.get(draft.values[0]);
        if (!doc || selectionKey(doc) !== draft.source) {
          draft.values[0] = '';
          draft.source = undefined;
          select.options[0].text = 'Source changed — choose again';
        } else populate();
      }
      controls.forEach((el, i) => { el.value = draft.values[i]; });
    });
    const harvest = container.querySelector<HTMLSelectElement>('#dl-harvest-target');
    if (harvest && claims.some((claim) => claim.id === previousTarget)) harvest.value = previousTarget!;
    container.querySelector('.dl-claims')!.scrollTop = scrollTop;
    if (focusClaimId) {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[data-dl-add-ev]'))
        .find((btn) => btn.dataset.dlAddEv === focusClaimId)?.focus();
    }

    container.querySelector('#dl-add-claim')?.addEventListener('click', async () => {
      const rq = window.prompt('Research question', drafts.question) || '';
      if (!rq.trim()) return;
      const clm = window.prompt('Testable claim or hypothesis', drafts.claim) || '';
      if (!clm.trim()) return;
      drafts.question = rq;
      drafts.claim = clm;
      if (!await commit([{
        sourceLibraryId: opts.libraryId,
        id: `clm-${Date.now()}`,
        questionText: rq.trim(),
        claimText: clm.trim(),
        evidence: [],
      }, ...claims])) return;
      const target = container.querySelector<HTMLSelectElement>('#dl-harvest-target');
      if (target) target.selectedIndex = 0;
      container.querySelector('.dl-claims')!.scrollTop = 0;
      container.querySelector<HTMLSelectElement>('[data-dl-ev-doc]')?.focus();
    });

    container.querySelector('#dl-harvest-hl')?.addEventListener('click', async () => {
      if (claims.length === 0) return;
      let added = 0;
      const targetId = container.querySelector<HTMLSelectElement>('#dl-harvest-target')?.value;
      const target = claims.find((c) => c.id === targetId) ?? claims[0];
      const collected = target.evidence.slice();
      for (const d of opts.docs) {
        const ex = opts.getExtra(d);
        for (const hl of ex.highlights ?? []) {
          if (!collected.some((e) => e.sourceLibraryId === opts.libraryId && sourceMatches(e, d) && e.quote === hl.text)) {
            collected.push({
              sourceLibraryId: opts.libraryId,
              id: `ev-${Date.now()}-${added}`,
              docId: d.id,
              pdfId: activePdfId(d),
              citekey: d.citekey,
              pageOrLoc: `${isChapterSource(d) ? 'ch.' : 'p.'} ${hl.page}`,
              quote: hl.text,
              intent: hl.semanticLabel?.toLowerCase().includes('critique') ? 'Contrasts' : 'Supports',
            });
            added++;
          }
        }
      }
      if (added && !await updateEvidence(target, collected)) return;
      opts.onToast(added > 0 ? `Harvested ${added} highlighted passage(s) into Discourse Ledger` : 'All current highlights are already linked');
    });

    container.querySelectorAll<HTMLButtonElement>('[data-dl-del-clm]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = claims.findIndex((c) => c.id === b.dataset.dlDelClm);
        if (idx >= 0) void commit(claims.filter((_, i) => i !== idx));
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-del-ev]').forEach((b) =>
      b.addEventListener('click', () => {
        const cid = b.dataset.claim;
        const eid = b.dataset.dlDelEv;
        const clm = claims.find((c) => c.id === cid);
        if (clm) void updateEvidence(clm, clm.evidence.filter((e) => e.id !== eid));
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-add-ev]').forEach((b) =>
      b.addEventListener('click', () => {
        const cid = b.dataset.dlAddEv!;
        const clm = claims.find((c) => c.id === cid);
        if (!clm) return;
        const fields = b.closest('.dl-fields')!;
        const paper = fields.querySelector<HTMLSelectElement>('[data-dl-ev-doc]')!;
        const content = fields.querySelector<HTMLInputElement>('[data-dl-ev-quote]')!;
        const doc = byId.get(paper.value);
        const quote = content.value.trim();
        if (!doc || !quote) {
          (doc ? content : paper).focus();
          opts.onToast(doc ? 'Add a quote or finding first.' : 'Choose the source paper first.');
          return;
        }
        const intent = fields.querySelector<HTMLSelectElement>('[data-dl-ev-intent]')!.value as CitationIntentKind;
        const locVal = fields.querySelector<HTMLInputElement>('[data-dl-ev-loc]')!.value.trim() || 'location not recorded';
        void updateEvidence(clm, [...clm.evidence, {
          sourceLibraryId: opts.libraryId,
          id: `ev-${Date.now()}`,
          docId: doc.id,
          pdfId: activePdfId(doc),
          citekey: doc.citekey,
          pageOrLoc: locVal,
          quote,
          intent,
        }], cid);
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
  // Reopening during a queued save must show its eventual outcome. Do not
  // allow a second submit against the version we are still replacing.
  if (drafts.saving) {
    const waiting = container.querySelector<HTMLElement>('.dl-ledger')!;
    waiting.inert = true;
    waiting.setAttribute('aria-busy', 'true');
    void drafts.saving.then(() => {
      if (waiting.isConnected && container.contains(waiting)) renderDiscourseLedgerTab(container, opts);
    });
  }
}

// Deterministic bibliography integrity linter and one-click fixer.

import type { DocRecord } from './bridge';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { escapeHtml } from './html_util';
import { abbreviateJournal, cleanDoi, normalizePageRange, parseAbbreviationList, splitProtected, toSentenceCaseProtected, toTitleCaseProtected, type JournalAbbreviation } from './bib_lint_fixes_core';
import { resolveCitekeyClashes } from './citekey_pattern';
import { loadJournalAbbrevText } from './csl_style_store';

export type TitleCaseMode = 'none' | 'sentence' | 'title';

export interface BibLintOptions {
  /** Offer converting every title to sentence or title case. */
  caseMode?: TitleCaseMode;
  /** The user's journal abbreviation list. */
  abbreviations?: JournalAbbreviation[];
}

// ============================================================================
// 3. JabRef 6-Style Deterministic Bibliography Integrity Linter Modal
// ============================================================================

export interface DocBibLintFinding {
  docId: string;
  citekey: string;
  docTitle: string;
  code: string;
  message: string;
  canAutoFix: boolean;
  applyFix?: () => void;
}

export function scanLibraryBibtexIssues(
  docs: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta,
  opts: BibLintOptions = {}
): DocBibLintFinding[] {
  const findings: DocBibLintFinding[] = [];
  const keyCounts = new Map<string, number>();
  for (const d of docs) {
    const k = (d.citekey || '').trim().toLowerCase();
    if (k) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
  }
  // Clash fixes keep pinned keys and give the others a, b, c… suffixes unique in the whole list.
  const clashFix = resolveCitekeyClashes(docs.map((d) => ({ id: d.id, citekey: d.citekey || '', pinned: !!getExtra(d).citekeyPinned })));
  const renameFor = new Map(clashFix.renames.map((r) => [r.id, r.to]));

  for (const d of docs) {
    const ex = getExtra(d);
    if (!d.doi || !d.doi.trim()) {
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'missing_doi',
        message: 'Missing canonical DOI — click Sniff to resolve via Crossref.',
        canAutoFix: false,
      });
    } else {
      const raw = d.doi.trim();
      const clean = cleanDoi(raw);
      if (clean === null) {
        findings.push({
          docId: d.id,
          citekey: d.citekey,
          docTitle: d.title,
          code: 'doi_invalid',
          message: `"${raw}" does not look like a DOI (10.xxxx/…) — check it in the Sniffer.`,
          canAutoFix: false,
        });
      } else if (clean !== raw) {
        findings.push({
          docId: d.id,
          citekey: d.citekey,
          docTitle: d.title,
          code: /^https?:\/\//i.test(raw) ? 'doi_url_prefix' : 'doi_unclean',
          message: `DOI "${raw}" → normalize to "${clean}"`,
          canAutoFix: true,
          applyFix: () => {
            d.doi = clean;
          },
        });
      }
    }

    if (ex.pages && normalizePageRange(ex.pages) !== ex.pages.trim()) {
      const fixedPages = normalizePageRange(ex.pages);
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'single_hyphen_pages',
        message: `Page range "${ex.pages}" → "${fixedPages}" (en dash; BibTeX export writes --)`,
        canAutoFix: true,
        applyFix: () => {
          ex.pages = fixedPages;
        },
      });
    }

    const hasBracedOverride = (ex.customBibFields ?? []).some(
      (f) => f.key === 'title_braced' && f.value.includes('{')
    );
    const plainTitle = d.title.replace(/\{[^}]*\}/g, '');
    const allCaps = /\p{Lu}{3}/u.test(plainTitle) && !/\p{Ll}/u.test(plainTitle);
    // A title set entirely in capitals is a casing problem, not a run of acronyms.
    if (!allCaps && !d.title.includes('{') && !hasBracedOverride && /\b[A-Z]{2,}[0-9A-Z]*\b/.test(d.title)) {
      const braced = d.title.replace(/\b([A-Z]{2,}[0-9A-Z]*)\b/g, '{$1}');
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'unprotected_acronyms',
        message: 'Uppercase acronym(s) in title may lowercase in BibTeX without {Braces} protection.',
        canAutoFix: true,
        applyFix: () => {
          ex.rawBibtexOverride = undefined;
          // Store protected title inside customBibFields so UI display stays clean while BibTeX export is protected!
          ex.customBibFields = ex.customBibFields ?? [];
          const existingIdx = ex.customBibFields.findIndex((f) => f.key === 'title_braced');
          if (existingIdx >= 0) ex.customBibFields[existingIdx].value = braced;
          else ex.customBibFields.push({ key: 'title_braced', value: braced });
        },
      });
    }

    const k = (d.citekey || '').trim().toLowerCase();
    if (k && (keyCounts.get(k) ?? 0) > 1) {
      const to = renameFor.get(d.id);
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'duplicate_citekey',
        message: to
          ? `Duplicate BibTeX key "@${d.citekey}" → rename to "@${to}".`
          : `Duplicate BibTeX key "@${d.citekey}" — this paper keeps it${ex.citekeyPinned ? ' (pinned)' : ''}; the others are renamed.`,
        canAutoFix: !!to,
        applyFix: to
          ? () => {
              d.citekey = to;
            }
          : undefined,
      });
    }

    const mode: TitleCaseMode = opts.caseMode && opts.caseMode !== 'none' ? opts.caseMode : allCaps ? 'sentence' : 'none';
    if (mode !== 'none' && d.title.trim()) {
      // Capitals carry no information in an all-caps title, so start from lower case (braced text kept).
      const base = allCaps
        ? splitProtected(d.title).map((r) => (r.protectedRun ? r.text : r.text.toLowerCase())).join('')
        : d.title;
      const next = mode === 'sentence' ? toSentenceCaseProtected(base) : toTitleCaseProtected(base);
      if (next !== d.title) {
        findings.push({
          docId: d.id,
          citekey: d.citekey,
          docTitle: d.title,
          code: allCaps && !opts.caseMode ? 'title_all_caps' : mode === 'sentence' ? 'title_sentence_case' : 'title_title_case',
          message: `${allCaps && !opts.caseMode ? 'Title is in capitals. ' : ''}${mode === 'sentence' ? 'Sentence case' : 'Title case'}: "${next}" ({protected} text and acronyms kept).`,
          canAutoFix: true,
          applyFix: () => {
            d.title = next;
          },
        });
      }
    }

    const abbr = opts.abbreviations?.length && d.venue ? abbreviateJournal(d.venue, opts.abbreviations) : null;
    const hasAbbr = (ex.customBibFields ?? []).some((f) => f.key === 'journal_abbrev' && f.value.trim());
    if (abbr && !hasAbbr && abbr !== d.venue) {
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'journal_abbrev_missing',
        message: `Add the abbreviation "${abbr}" for ${d.venue} (from your list; used by styles with short journal titles).`,
        canAutoFix: true,
        applyFix: () => {
          ex.customBibFields = (ex.customBibFields ?? []).filter((f) => f.key !== 'journal_abbrev');
          ex.customBibFields.push({ key: 'journal_abbrev', value: abbr });
        },
      });
    }

    if (/arxiv|preprint/i.test(d.venue || '')) {
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'preprint_upgrade',
        message: 'Preprint venue detected — check Crossref Sniffer for published journal upgrade.',
        canAutoFix: false,
      });
    }
  }
  return findings;
}

export function openBibtexLinterModal(opts: {
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  isCurrent: () => boolean;
  onMutateAll: () => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}) {
  document.getElementById('qiqqa-bib-linter-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-bib-linter-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const closeModal = () => {
    window.removeEventListener('keydown', onEsc, true);
    wrap.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  const checkCatalog = () => {
    if (opts.isCurrent()) return true;
    closeModal();
    opts.onToast('The library changed. Reopen the bibliography linter to review current records.');
    return false;
  };
  let caseMode: TitleCaseMode = 'none';
  const renderModal = () => {
    const abbreviations = parseAbbreviationList(loadJournalAbbrevText()).entries;
    const findings = scanLibraryBibtexIssues(opts.docs, opts.getExtra, { caseMode, abbreviations });
    const fixable = findings.filter((f) => f.canAutoFix && f.applyFix);

    wrap.innerHTML = `
      <div class="is-a3a662a qiqqa-modal-window">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('lint', 15)} Bibliography Integrity &amp; Consistency Linter (${findings.length} Diagnostic${findings.length === 1 ? '' : 's'})</span>
          <button class="aug-small-btn" id="blm-close" aria-label="Close bibliography linter" title="Close bibliography linter">✕</button>
        </div>
        <div class="is-fba5db4">
          <div class="is-24ce67f">
            <span class="is-5174fec">Audited <strong>${opts.docs.length}</strong> references for DOI hygiene, page ranges, title case, acronym bracing, journal abbreviations, duplicate keys &amp; preprints.</span>
            ${
              fixable.length > 0
                ? `<button class="aug-small-btn primary" id="blm-fix-all">✦ Auto-Fix All ${fixable.length} Deterministic Issue(s)</button>`
                : `<span class="is-c700f4e">✓ Zero auto-fixable defects remaining!</span>`
            }
          </div>

          <div class="lint-case-row">
            <label for="blm-case">Titles</label>
            <select id="blm-case">
              <option value="none" ${caseMode === 'none' ? 'selected' : ''}>Leave as they are (fix all-capital titles only)</option>
              <option value="sentence" ${caseMode === 'sentence' ? 'selected' : ''}>Convert to sentence case</option>
              <option value="title" ${caseMode === 'title' ? 'selected' : ''}>Convert to title case</option>
            </select>
            <span>${abbreviations.length} journal abbreviation${abbreviations.length === 1 ? '' : 's'} in your list (Configuration → Citing and writing).</span>
          </div>
          <div class="is-2bead0e">
            ${
              findings.length === 0
                ? `<div class="is-63bc0f0">All bibliography entries pass JabRef-6 integrity checks!</div>`
                : findings
                    .map(
                      (f, idx) => `
                    <div class="is-ecfbc96">
                      <div class="is-19fb48c">
                        <div class="is-788077c">
                          <code class="is-2c71f71">@${escapeHtml(f.citekey || 'nokey')}</code> · ${escapeHtml(f.docTitle)}
                        </div>
                        <div class="is-7c773f3">${escapeHtml(f.message)}</div>
                      </div>
                      <div class="is-f63e8ab">
                        ${
                          f.canAutoFix
                            ? `<button class="aug-small-btn primary" data-blm-fix="${idx}">Auto-Fix</button>`
                            : `<button class="aug-small-btn" data-blm-sniff="${escapeHtml(f.docId)}">Sniff Crossref</button>`
                        }
                      </div>
                    </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    wrap.querySelector('#blm-close')?.addEventListener('click', closeModal);
    wrap.querySelector<HTMLSelectElement>('#blm-case')?.addEventListener('change', (e) => {
      if (!checkCatalog()) return;
      caseMode = (e.target as HTMLSelectElement).value as TitleCaseMode;
      renderModal();
      wrap.querySelector<HTMLSelectElement>('#blm-case')?.focus();
    });
    wrap.querySelector('#blm-fix-all')?.addEventListener('click', () => {
      if (!checkCatalog()) return;
      for (const f of fixable) f.applyFix?.();
      opts.onMutateAll();
      opts.onToast(`Applied ${fixable.length} deterministic BibTeX fixup(s)`);
      renderModal();
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-blm-fix]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!b.isConnected || !checkCatalog()) return;
        const f = findings[Number(b.dataset.blmFix)];
        f?.applyFix?.();
        opts.onMutateAll();
        renderModal();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-blm-sniff]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!b.isConnected) return;
        const doc = opts.docs.find((d) => d.id === b.dataset.blmSniff);
        closeModal();
        if (doc) opts.onOpenSniffer(doc);
      })
    );
  };

  renderModal();
  wrap.addEventListener('click', (ev) => {
    if (ev.target === wrap) closeModal();
  });
  document.body.appendChild(wrap);
}

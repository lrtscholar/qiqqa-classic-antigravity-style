// Deterministic bibliography integrity linter and one-click fixer.

import type { DocRecord } from './bridge';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { escapeHtml } from './html_util';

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
  getExtra: (d: DocRecord) => DocExtraUserMeta
): DocBibLintFinding[] {
  const findings: DocBibLintFinding[] = [];
  const keyCounts = new Map<string, number>();
  for (const d of docs) {
    const k = (d.citekey || '').trim().toLowerCase();
    if (k) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
  }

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
    } else if (/^https?:\/\//i.test(d.doi.trim())) {
      const clean = d.doi
        .trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'doi_url_prefix',
        message: `DOI contains URL prefix ("${d.doi}") → normalize to "${clean}"`,
        canAutoFix: true,
        applyFix: () => {
          d.doi = clean;
        },
      });
    }

    if (ex.pages && /^\d+\s*[-–]\s*\d+$/.test(ex.pages.trim()) && !ex.pages.includes('--')) {
      const fixedPages = ex.pages.trim().replace(/\s*[-–]\s*/, '--');
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'single_hyphen_pages',
        message: `Page range "${ex.pages}" uses single hyphen → convert to BibTeX "${fixedPages}"`,
        canAutoFix: true,
        applyFix: () => {
          ex.pages = fixedPages;
        },
      });
    }

    const hasBracedOverride = (ex.customBibFields ?? []).some(
      (f) => f.key === 'title_braced' && f.value.includes('{')
    );
    if (!d.title.includes('{') && !hasBracedOverride && /\b[A-Z]{2,}[0-9A-Z]*\b/.test(d.title)) {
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
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'duplicate_citekey',
        message: `Duplicate BibTeX key "@${d.citekey}" — disambiguate suffix.`,
        canAutoFix: true,
        applyFix: () => {
          d.citekey = `${d.citekey}b`;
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

  const renderModal = () => {
    const findings = scanLibraryBibtexIssues(opts.docs, opts.getExtra);
    const fixable = findings.filter((f) => f.canAutoFix && f.applyFix);

    wrap.innerHTML = `
      <div class="qiqqa-modal-window" style="width:720px;max-height:82vh;display:flex;flex-direction:column;">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('lint', 15)} Bibliography Integrity &amp; Consistency Linter (${findings.length} Diagnostic${findings.length === 1 ? '' : 's'})</span>
          <button class="aug-small-btn" id="blm-close" aria-label="Close bibliography linter" title="Close bibliography linter">✕</button>
        </div>
        <div style="padding:12px 14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:10px;min-height:0;flex:1;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--q-muted);">Audited <strong>${opts.docs.length}</strong> references for DOI hygiene, BibTeX page dashes, acronym bracing, duplicate keys &amp; preprints.</span>
            ${
              fixable.length > 0
                ? `<button class="aug-small-btn primary" id="blm-fix-all">✦ Auto-Fix All ${fixable.length} Deterministic Issue(s)</button>`
                : `<span style="color:var(--accent-success, #16a34a);font-weight:700;font-size:12px;">✓ Zero auto-fixable defects remaining!</span>`
            }
          </div>

          <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;">
            ${
              findings.length === 0
                ? `<div style="padding:24px;text-align:center;color:var(--accent-success, #16a34a);font-weight:700;">All bibliography entries pass JabRef-6 integrity checks!</div>`
                : findings
                    .map(
                      (f, idx) => `
                    <div style="padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
                      <div style="min-width:0;flex:1;">
                        <div style="font-weight:700;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          <code style="color:var(--q-link);">@${escapeHtml(f.citekey || 'nokey')}</code> · ${escapeHtml(f.docTitle)}
                        </div>
                        <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${escapeHtml(f.message)}</div>
                      </div>
                      <div style="display:flex;gap:5px;flex-shrink:0;">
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
    wrap.querySelector('#blm-fix-all')?.addEventListener('click', () => {
      for (const f of fixable) f.applyFix?.();
      opts.onMutateAll();
      opts.onToast(`Applied ${fixable.length} deterministic BibTeX fixup(s)`);
      renderModal();
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-blm-fix]').forEach((b) =>
      b.addEventListener('click', () => {
        const f = findings[Number(b.dataset.blmFix)];
        f?.applyFix?.();
        opts.onMutateAll();
        renderModal();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-blm-sniff]').forEach((b) =>
      b.addEventListener('click', () => {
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

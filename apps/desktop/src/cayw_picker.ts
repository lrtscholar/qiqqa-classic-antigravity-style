// Cite-as-you-write picker: opened by GET /folio/cayw (or from the command palette). Search the
// library, pick papers, add locators, prefixes and suffixes, and accept with Ctrl+Enter.

import type { DocRecord } from './bridge';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { formatInTextAuthors, parseAuthors } from './citation_format';
import { CAYW_FORMATS, LOCATOR_LABELS, caywKeyConflict, formatCayw, isRenderedCayw, type CaywFormat, type CaywOptions, type CaywPick } from './cayw_core';
import { citeIdOf } from './csl_items_core';

export interface CaywPickerOpts {
  docs: DocRecord[];
  libraryTitle?: string;
  keyCounts?: ReadonlyMap<string, number>;
  format: CaywFormat;
  options?: CaywOptions;
  /** Called once: the picks, or null when the picker was closed without inserting. */
  onDone: (picks: CaywPick[] | null, text: string) => void;
  /**
   * Closes the picker after this long (the editor stops waiting). `onExpired` then gets the
   * citation built so far (possibly empty) instead of `onDone`.
   */
  expiresInMs?: number;
  onExpired?: (text: string, picks: CaywPick[]) => void;
}

/** A pick for a library paper (also used to answer `selected=1` without the picker). */
export function caywPickFor(d: DocRecord): CaywPick {
  return {
    docId: d.id,
    citekey: citeIdOf(d),
    shortAuthor: formatInTextAuthors(parseAuthors(d.authors_display)) || d.title.split(/\s+/).slice(0, 3).join(' '),
    year: d.year ? String(d.year) : '',
  };
}

export function searchDocsForCayw(docs: DocRecord[], query: string, limit = 40): DocRecord[] {
  const words = query.toLowerCase().split(/\s+/).map((word) => word.replace(/^@/, '')).filter(Boolean);
  if (words.length === 0 || limit <= 0) return docs.slice(0, Math.max(0, limit));
  const hay = (d: DocRecord) => `${d.title} ${d.authors_display} ${d.year ?? ''} ${citeIdOf(d)} ${d.venue} ${d.doi ?? ''}`.toLowerCase();
  const matches: DocRecord[] = [];
  for (const doc of docs) {
    const h = hay(doc);
    if (!words.every((w) => h.includes(w))) continue;
    matches.push(doc);
    if (matches.length >= limit) break;
  }
  return matches;
}

export function openCaywPicker(opts: CaywPickerOpts): void {
  let query = '';
  let active = 0;
  const picks: CaywPick[] = [];
  const byId = new Map(opts.docs.map((doc) => [doc.id, doc]));
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const keyConflict = () => !isRenderedCayw(opts.format) && opts.keyCounts ? caywKeyConflict(picks, opts.keyCounts) : null;
  const finish = (accepted: boolean) => {
    if (finished) return;
    finished = true;
    if (timer !== null) clearTimeout(timer);
    const text = accepted && !keyConflict() ? formatCayw(picks, opts.format, opts.options) : '';
    opts.onDone(accepted && picks.length ? picks : null, text);
  };
  const previewText = () => {
    const conflict = keyConflict();
    if (conflict) return conflict;
    const keys = formatCayw(picks, opts.format, opts.options);
    if (!keys) return 'Pick at least one paper.';
    // Rendered formats are written when you insert (locators are kept; prefixes, suffixes and
    // "Omit author" are not part of a style's output).
    return isRenderedCayw(opts.format) ? `${keys}\n(${CAYW_FORMATS.find((f) => f.id === opts.format)?.label ?? opts.format}, written when you insert)` : keys;
  };
  // Updates the preview and the Insert button without rebuilding the form, so focus stays in
  // the locator, prefix or suffix field the user is editing (or tabbed to).
  const refreshPreview = (body: HTMLElement) => {
    const pre = body.querySelector<HTMLElement>('#cayw-preview');
    if (pre) pre.textContent = previewText();
    const ok = body.querySelector<HTMLButtonElement>('#cayw-ok');
    if (ok) ok.disabled = picks.length === 0;
  };

  const paint = (body: HTMLElement, focus: 'search' | 'none' = 'search') => {
    const results = searchDocsForCayw(opts.docs, query);
    if (active >= results.length) active = Math.max(0, results.length - 1);
    const preview = previewText();
    setHtml(
      body,
      html`
        <p class="cite-note">Format: ${CAYW_FORMATS.find((f) => f.id === opts.format)?.label ?? opts.format}. Type to search, Enter adds the highlighted paper, Ctrl+Enter inserts.</p>
        <input id="cayw-q" type="search" class="cite-wide" placeholder="Author, title, year or citekey" value="${query}"
          role="combobox" aria-expanded="true" aria-controls="cayw-results" aria-activedescendant="${results.length ? `cayw-r${active}` : ''}" aria-label="Search the library" />
        <ul id="cayw-results" class="cite-picker-list" role="listbox" aria-label="Matching papers">
          ${results.map(
            (d, i) => html`<li id="cayw-r${i}" role="option" aria-selected="${String(i === active)}" data-cayw-add="${d.id}">
              <strong>${caywPickFor(d).shortAuthor}</strong> ${d.year ?? 'n.d.'} · ${d.title} <span class="cite-mono">@${citeIdOf(d)}</span>
            </li>`
          )}
          ${results.length === 0 ? html`<li role="presentation">No paper matches.</li>` : ''}
        </ul>
        <div class="cite-section">Citation (${picks.length})</div>
        <div>
          ${picks.map(
            (p, i) => {
              const collides = (opts.keyCounts?.get(p.citekey) ?? 0) > 1;
              const title = collides && p.docId ? byId.get(p.docId)?.title : undefined;
              const label = collides ? `${title || p.citekey}, citation entry ${i + 1}` : p.citekey;
              return html`<span class="cite-chip" role="group" aria-label="${label}">
              <label>Prefix <input data-cayw-prefix="${i}" value="${p.prefix ?? ''}" size="5" /></label>
              <strong>@${p.citekey}</strong>${title ? html` <span>${title}</span>` : ''}
              <select data-cayw-label="${i}" aria-label="Locator type for ${label}">
                ${LOCATOR_LABELS.map((l) => html`<option value="${l.id}" ${(p.label ?? 'page') === l.id ? 'selected' : ''}>${l.short}</option>`)}
              </select>
              <input data-cayw-loc="${i}" value="${p.locator ?? ''}" placeholder="locator" aria-label="Locator for ${label}" />
              <label>Suffix <input data-cayw-suffix="${i}" value="${p.suffix ?? ''}" size="5" /></label>
              <label><input type="checkbox" data-cayw-suppress="${i}" ${p.suppressAuthor ? 'checked' : ''} /> Omit author</label>
              <button class="aug-small-btn" data-cayw-del="${i}" aria-label="Remove ${label}">✕</button>
            </span>`;
            }
          )}
        </div>
        <pre class="cite-mono" id="cayw-preview" aria-live="polite">${preview}</pre>
        <div class="cite-actions">
          <button class="aug-small-btn primary" id="cayw-ok" ${picks.length ? '' : 'disabled'}>Insert citation</button>
          <button class="aug-small-btn" id="cayw-cancel">Cancel</button>
        </div>
      `
    );
    const input = body.querySelector<HTMLInputElement>('#cayw-q')!;
    if (focus === 'search') {
      input.focus();
      input.setSelectionRange(query.length, query.length);
    }
    input.addEventListener('input', () => {
      query = input.value;
      active = 0;
      paint(body);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = Math.min(Math.max(0, active + (e.key === 'ArrowDown' ? 1 : -1)), Math.max(0, results.length - 1));
        paint(body);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (picks.length) {
          finish(true);
          handle.close();
        }
      } else if (e.key === 'Enter' && results[active]) {
        e.preventDefault();
        picks.push(caywPickFor(results[active]));
        query = '';
        paint(body);
      }
    });
    body.querySelectorAll<HTMLElement>('[data-cayw-add]').forEach((li) =>
      li.addEventListener('click', () => {
        const d = byId.get(li.dataset.caywAdd ?? '');
        if (d) picks.push(caywPickFor(d));
        paint(body);
      })
    );
    const bind = (attr: string, apply: (p: CaywPick, el: HTMLInputElement | HTMLSelectElement) => void) =>
      body.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[${attr}]`).forEach((el) =>
        el.addEventListener('change', () => {
          const p = picks[Number(el.getAttribute(attr))];
          if (p) apply(p, el);
          refreshPreview(body);
        })
      );
    bind('data-cayw-prefix', (p, el) => (p.prefix = el.value));
    bind('data-cayw-suffix', (p, el) => (p.suffix = el.value));
    bind('data-cayw-loc', (p, el) => (p.locator = el.value));
    bind('data-cayw-label', (p, el) => (p.label = el.value));
    bind('data-cayw-suppress', (p, el) => (p.suppressAuthor = (el as HTMLInputElement).checked));
    body.querySelectorAll<HTMLButtonElement>('[data-cayw-del]').forEach((b) =>
      b.addEventListener('click', () => {
        picks.splice(Number(b.dataset.caywDel), 1);
        paint(body);
      })
    );
    body.querySelector('#cayw-ok')?.addEventListener('click', () => {
      finish(true);
      handle.close();
    });
    body.querySelector('#cayw-cancel')?.addEventListener('click', () => handle.close());
  };

  const handle = openStudioModal({
    id: 'cite-cayw-picker',
    title: opts.libraryTitle ? `Insert citation from ${opts.libraryTitle}` : 'Insert citation',
    width: '720px',
    render: (body) => paint(body),
    onClose: () => finish(false),
  });
  if (opts.expiresInMs && opts.expiresInMs > 0) {
    timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      timer = null;
      const text = picks.length && !keyConflict() ? formatCayw(picks, opts.format, opts.options) : '';
      handle.close();
      opts.onExpired?.(text, picks);
    }, opts.expiresInMs);
  }
}

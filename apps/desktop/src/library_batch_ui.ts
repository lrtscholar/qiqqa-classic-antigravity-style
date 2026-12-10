// Library batch dialogs: batch edit (Ctrl+E), delete with confirmation (Del), Quick Look (Space),
// and the key-pattern dialog for citekeys and PDF file names. Nothing is saved until Apply.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { QIQQA_READING_STAGES } from './qiqqa_widgets_core';
import {
  assignStableCitekeys,
  expandKeyPattern,
  FILE_NAME_PRESETS,
  KEY_PATTERN_PRESETS,
  KEY_PATTERN_TOKENS,
  uniqueKey,
  unknownPatternTokens,
} from './citekey_pattern';

const splitTags = (s: string) =>
  s
    .split(/[;,]/)
    .map((t) => t.trim())
    .filter(Boolean);

export interface BatchEditSpec {
  stage: string;
  rating: string;
  favourite: '' | 'yes' | 'no';
  addTags: string[];
  removeTags: string[];
  venue: string;
  year: string;
  findField: '' | 'title' | 'venue' | 'authors_display';
  find: string;
  replace: string;
}

/** Applies a batch spec to one record; returns tags added/removed and whether anything changed. */
export function applyBatchEdit(d: DocRecord, spec: BatchEditSpec): { added: string[]; removed: string[]; changed: boolean } {
  const before = JSON.stringify([d.reading_stage, d.rating, d.is_favourite, d.tags, d.venue, d.year, d.title, d.authors_display]);
  if (spec.stage) d.reading_stage = spec.stage;
  if (spec.rating !== '') d.rating = Number(spec.rating);
  if (spec.favourite) d.is_favourite = spec.favourite === 'yes';
  const added = spec.addTags.filter((t) => !d.tags.includes(t));
  const removed = spec.removeTags.filter((t) => d.tags.includes(t));
  d.tags = [...d.tags.filter((t) => !removed.includes(t)), ...added];
  if (spec.venue.trim()) d.venue = spec.venue.trim();
  if (/^\d{4}$/.test(spec.year.trim())) d.year = Number(spec.year.trim());
  if (spec.findField && spec.find) d[spec.findField] = d[spec.findField].split(spec.find).join(spec.replace);
  const after = JSON.stringify([d.reading_stage, d.rating, d.is_favourite, d.tags, d.venue, d.year, d.title, d.authors_display]);
  return { added, removed, changed: before !== after };
}

export function openBatchEditDialog(opts: {
  docs: DocRecord[];
  onApply: (changes: { doc: DocRecord; added: string[]; removed: string[] }[]) => void;
}) {
  const spec: BatchEditSpec = { stage: '', rating: '', favourite: '', addTags: [], removeTags: [], venue: '', year: '', findField: '', find: '', replace: '' };
  const allTags = Array.from(new Set(opts.docs.flatMap((d) => d.tags))).sort();
  openStudioModal({
    id: 'lc-batch-edit',
    title: `Edit ${opts.docs.length} selected paper${opts.docs.length === 1 ? '' : 's'}`,
    width: '620px',
    render: (body, handle) => {
      setHtml(
        body,
        html`
          <p style="margin:0 0 8px;color:var(--q-muted);">Leave a field blank to keep each paper's own value.</p>
          <div class="lc-form-grid">
            <label for="be-stage">Reading stage</label>
            <select id="be-stage"><option value="">(keep)</option>${QIQQA_READING_STAGES.map((s) => html`<option value="${s}">${s}</option>`)}</select>
            <label for="be-rating">Rating</label>
            <select id="be-rating"><option value="">(keep)</option>${[0, 1, 2, 3, 4, 5].map((n) => html`<option value="${n}">${n === 0 ? 'No rating' : '★'.repeat(n)}</option>`)}</select>
            <label for="be-fav">Favourite</label>
            <select id="be-fav"><option value="">(keep)</option><option value="yes">Yes</option><option value="no">No</option></select>
            <label for="be-add">Add tags</label>
            <input id="be-add" placeholder="review; Method::Survey" />
            <label for="be-rm">Remove tags</label>
            <input id="be-rm" list="be-tag-list" placeholder="${allTags.slice(0, 3).join('; ')}" />
            <datalist id="be-tag-list">${allTags.map((t) => html`<option value="${t}"></option>`)}</datalist>
            <label for="be-venue">Set publication</label>
            <input id="be-venue" />
            <label for="be-year">Set year</label>
            <input id="be-year" inputmode="numeric" maxlength="4" />
            <label for="be-ff">Find and replace in</label>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <select id="be-ff" aria-label="Field to search"><option value="">(none)</option><option value="title">Title</option><option value="venue">Publication</option><option value="authors_display">Authors</option></select>
              <input id="be-find" placeholder="find" aria-label="Find" style="flex:1;min-width:90px;" />
              <input id="be-repl" placeholder="replace with" aria-label="Replace with" style="flex:1;min-width:90px;" />
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:12px;">
            <button class="aug-small-btn" id="be-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="be-apply">Apply to ${opts.docs.length} paper${opts.docs.length === 1 ? '' : 's'}</button>
          </div>`
      );
      const val = (id: string) => body.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.value ?? '';
      body.querySelector('#be-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#be-apply')?.addEventListener('click', () => {
        spec.stage = val('be-stage');
        spec.rating = val('be-rating');
        spec.favourite = val('be-fav') as BatchEditSpec['favourite'];
        spec.addTags = splitTags(val('be-add'));
        spec.removeTags = splitTags(val('be-rm'));
        spec.venue = val('be-venue');
        spec.year = val('be-year');
        spec.findField = val('be-ff') as BatchEditSpec['findField'];
        spec.find = val('be-find');
        spec.replace = val('be-repl');
        const changes = opts.docs
          .map((doc) => ({ doc, ...applyBatchEdit(doc, spec) }))
          .filter((c) => c.changed);
        opts.onApply(changes);
        handle.close();
      });
    },
  });
}

export function openDeleteDocsDialog(opts: { docs: DocRecord[]; onConfirm: () => void }) {
  const n = opts.docs.length;
  openStudioModal({
    id: 'lc-delete-confirm',
    title: `Move ${n} paper${n === 1 ? '' : 's'} to the trash?`,
    width: '520px',
    render: (body, handle) => {
      setHtml(
        body,
        html`
          <ul style="margin:0 0 8px;padding-left:18px;max-height:180px;overflow:auto;">
            ${opts.docs.slice(0, 12).map((d) => html`<li>${d.title}</li>`)}
            ${n > 12 ? html`<li>…and ${n - 12} more</li>` : ''}
          </ul>
          <p style="margin:0 0 10px;color:var(--q-muted);">You can restore them from Trash in the collections pane until the trash is emptied. To keep a copy but hide it, set the reading stage to Duplicate or Skip instead.</p>
          <div style="display:flex;justify-content:flex-end;gap:6px;">
            <button class="aug-small-btn" id="del-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="del-ok" style="background:var(--accent-danger, #b91c1c);color:#fff;">Move to trash</button>
          </div>`
      );
      body.querySelector('#del-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector('#del-ok')?.addEventListener('click', () => {
        handle.close();
        opts.onConfirm();
      });
      // Cancel is the safe default focus.
      setTimeout(() => body.querySelector<HTMLElement>('#del-cancel')?.focus(), 0);
    },
  });
}

/** macOS-style Quick Look: Space toggles, ←/→ or J/K step through the visible papers. */
export function openQuickLook(opts: { docs: DocRecord[]; startId: string; onSelect: (id: string) => void; onOpen: (id: string) => void }) {
  let idx = Math.max(0, opts.docs.findIndex((d) => d.id === opts.startId));
  const handle = openStudioModal({
    id: 'lc-quick-look',
    title: 'Quick Look',
    width: '720px',
    render: (body) => {
      const d = opts.docs[idx];
      if (!d) return;
      setHtml(
        body,
        html`
          <div style="font-size:12px;color:var(--q-muted);margin-bottom:4px;">${idx + 1} of ${opts.docs.length} · Space or Esc closes · ←/→ or J/K for the next paper · Enter opens</div>
          <h2 style="margin:0 0 4px;font-size:18px;">${d.title}</h2>
          <div style="margin-bottom:2px;">${d.authors_display || 'Authors not recorded'}</div>
          <div style="color:var(--q-muted);margin-bottom:8px;">${[d.year ? String(d.year) : '', d.venue, d.doi ? `doi:${d.doi}` : '', `@${d.citekey}`].filter(Boolean).join(' · ')}</div>
          ${d.tags.length ? html`<div style="margin-bottom:8px;">${d.tags.map((t) => html`<span class="lc-chip">${t}</span>`)}</div>` : ''}
          <div style="white-space:pre-wrap;line-height:1.5;max-height:45vh;overflow:auto;">${d.abstract_text || 'No abstract recorded.'}</div>`
      );
    },
  });
  const onKey = (e: KeyboardEvent) => {
    if (!handle.root.isConnected) {
      window.removeEventListener('keydown', onKey, true);
      return;
    }
    // Keys typed into a field, or pressed on a focused button or link (including the dialog's
    // own Close), belong to that control.
    const tgt = e.target as HTMLElement | null;
    if (tgt?.closest('input, textarea, select, [contenteditable="true"], button, a[href], [role="button"]')) return;
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
    if (step) {
      e.preventDefault();
      idx = Math.min(opts.docs.length - 1, Math.max(0, idx + step));
      opts.onSelect(opts.docs[idx].id);
      handle.rerender();
    } else if (e.key === ' ') {
      e.preventDefault();
      window.removeEventListener('keydown', onKey, true);
      handle.close();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      window.removeEventListener('keydown', onKey, true);
      handle.close();
      opts.onOpen(opts.docs[idx].id);
    }
  };
  window.addEventListener('keydown', onKey, true);
}

/** Pattern dialog for citekeys ("citekey") or file names used when exporting PDFs ("filename"). */
export function openKeyPatternDialog(opts: {
  mode: 'citekey' | 'filename';
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  /** Keys in use by papers outside `docs` (citekeys must stay unique across the library). */
  otherKeys: string[];
  onApply: (result: { doc: DocRecord; value: string }[], pattern: string, pin?: boolean) => void;
  /** Citekey mode: pins or unpins keys (pinned keys never change). */
  onSetPinned?: (docs: DocRecord[], pinned: boolean) => void;
  initialPattern?: string;
}) {
  const presets = opts.mode === 'citekey' ? KEY_PATTERN_PRESETS : FILE_NAME_PRESETS;
  let pattern = opts.initialPattern ?? presets[0].pattern;
  let onlyMissing = false;
  let pinAfter = false;
  const isPinned = (d: DocRecord) => !!opts.getExtra(d).citekeyPinned;
  const preview = () => {
    if (opts.mode === 'citekey') {
      // Stable keys: pinned keys stay, new keys never take a key in use anywhere in the library.
      const assigned = assignStableCitekeys(
        opts.docs.map((doc) => {
          const ex = opts.getExtra(doc);
          return {
            id: doc.id,
            citekey: doc.citekey || '',
            pinned: !!ex.citekeyPinned,
            fields: { authors: doc.authors_display, year: doc.year, title: doc.title, venue: doc.venue, pages: ex.pages, volume: ex.volume, doi: doc.doi, citekey: doc.citekey },
          };
        }),
        opts.otherKeys,
        pattern,
        { onlyMissing }
      );
      return opts.docs.map((doc, i) => ({ doc, value: assigned[i].to }));
    }
    const used = new Set(opts.otherKeys.map((k) => k.toLowerCase()));
    return opts.docs.map((doc) => {
      const ex = opts.getExtra(doc);
      const raw = expandKeyPattern(
        pattern,
        { authors: doc.authors_display, year: doc.year, title: doc.title, venue: doc.venue, pages: ex.pages, volume: ex.volume, doi: doc.doi, citekey: doc.citekey },
        { forFileName: opts.mode === 'filename' }
      );
      const value = uniqueKey(raw || 'untitled', used);
      return { doc, value };
    });
  };
  openStudioModal({
    id: 'lc-key-pattern',
    title: opts.mode === 'citekey' ? `Citekey pattern for ${opts.docs.length} papers` : `File names for ${opts.docs.length} exported PDFs`,
    width: '760px',
    render: (body, handle) => {
      const rows = preview();
      const bad = unknownPatternTokens(pattern);
      const changed = opts.mode === 'citekey' ? rows.filter((r) => r.value !== r.doc.citekey).length : rows.length;
      setHtml(
        body,
        html`
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
            ${presets.map((p) => html`<button class="aug-small-btn ${p.pattern === pattern ? 'primary' : ''}" data-kp-preset="${p.pattern}" title="${p.label}">${p.pattern}</button>`)}
          </div>
          <label for="kp-pattern" style="font-weight:700;">Pattern</label>
          <input id="kp-pattern" value="${pattern}" style="width:100%;font-family:monospace;padding:4px 6px;" spellcheck="false" aria-describedby="kp-help" />
          <div id="kp-help" style="font-size:11.5px;color:var(--q-muted);margin:3px 0 8px;">
            Tokens: ${KEY_PATTERN_TOKENS.join(' ')} · modifiers :lower :upper :capitalize :abbr (e.g. [auth:upper]) · other text is kept as typed.
            ${bad.length ? html`<strong role="alert" style="color:var(--accent-danger,#b91c1c);"> Unknown: ${bad.join(' ')}</strong>` : ''}
          </div>
          <div style="max-height:300px;overflow:auto;border:1px solid var(--q-verydark);">
            <table style="width:100%;border-collapse:collapse;font-size:12px;">
              <thead><tr style="background:var(--q-light);text-align:left;"><th style="padding:4px 6px;">Paper</th>${opts.mode === 'citekey' ? html`<th style="padding:4px 6px;">Now</th>` : ''}<th style="padding:4px 6px;">${opts.mode === 'citekey' ? 'New key' : 'File name'}</th></tr></thead>
              <tbody>
                ${rows.slice(0, 200).map(
                  (r) => html`<tr style="border-top:1px solid var(--q-verydark);">
                    <td style="padding:3px 6px;max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${r.doc.title}">${r.doc.title}</td>
                    ${opts.mode === 'citekey' ? html`<td style="padding:3px 6px;"><code>${r.doc.citekey}</code>${isPinned(r.doc) ? html`<span class="cite-badge">pinned</span>` : ''}</td>` : ''}
                    <td style="padding:3px 6px;font-weight:700;"><code>${opts.mode === 'filename' ? `${r.value}.${r.doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf'}` : r.value}</code></td>
                  </tr>`
                )}
              </tbody>
            </table>
          </div>
          ${opts.mode === 'citekey'
            ? html`<div class="cite-row cite-note">
                <label><input type="checkbox" id="kp-only-missing" ${onlyMissing ? 'checked' : ''} /> Only papers without a key</label>
                <label><input type="checkbox" id="kp-pin" ${pinAfter ? 'checked' : ''} /> Pin the new keys so they never change</label>
                <span>${opts.docs.filter(isPinned).length} pinned key(s) are kept as they are.</span>
                ${opts.onSetPinned
                  ? html`<button class="aug-small-btn" id="kp-pin-now">Pin current keys</button>
                      <button class="aug-small-btn" id="kp-unpin" ${opts.docs.some(isPinned) ? '' : 'disabled'}>Unpin</button>`
                  : ''}
              </div>`
            : ''}
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:10px;">
            <button class="aug-small-btn" id="kp-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="kp-apply" ${bad.length || changed === 0 ? 'disabled' : ''}>
              ${opts.mode === 'citekey' ? `Apply ${changed} new key${changed === 1 ? '' : 's'}` : `Export ${rows.length} file${rows.length === 1 ? '' : 's'}…`}
            </button>
          </div>`
      );
      body.querySelectorAll<HTMLButtonElement>('[data-kp-preset]').forEach((b) =>
        b.addEventListener('click', () => {
          pattern = b.dataset.kpPreset!;
          handle.rerender();
        })
      );
      const inp = body.querySelector<HTMLInputElement>('#kp-pattern')!;
      inp.addEventListener('change', () => {
        pattern = inp.value;
        handle.rerender();
        body.querySelector<HTMLInputElement>('#kp-pattern')?.focus();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          pattern = inp.value;
          handle.rerender();
          body.querySelector<HTMLInputElement>('#kp-pattern')?.focus();
        }
      });
      body.querySelector('#kp-cancel')?.addEventListener('click', () => handle.close());
      body.querySelector<HTMLInputElement>('#kp-only-missing')?.addEventListener('change', (e) => {
        onlyMissing = (e.target as HTMLInputElement).checked;
        handle.rerender();
      });
      body.querySelector<HTMLInputElement>('#kp-pin')?.addEventListener('change', (e) => {
        pinAfter = (e.target as HTMLInputElement).checked;
      });
      body.querySelector('#kp-pin-now')?.addEventListener('click', () => {
        opts.onSetPinned?.(opts.docs.filter((d) => (d.citekey || '').trim()), true);
        handle.rerender();
      });
      body.querySelector('#kp-unpin')?.addEventListener('click', () => {
        opts.onSetPinned?.(opts.docs.filter(isPinned), false);
        handle.rerender();
      });
      body.querySelector('#kp-apply')?.addEventListener('click', () => {
        const result = preview();
        handle.close();
        opts.onApply(opts.mode === 'citekey' ? result.filter((r) => r.value !== r.doc.citekey) : result, pattern, pinAfter);
      });
    },
  });
}

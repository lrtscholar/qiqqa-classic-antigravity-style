import { html, setHtml } from './html_util';
import { icon } from './icons';
import { BRIEF_PROMPTS } from './research_brief_core';
import { studioForm } from './research_dialogs';
import { STANCES, type BriefField, type Evidence, type ProjectBrief } from './research_project';
import { clipText, formError, paperTitle, plural, type Studio } from './research_shared';
import { writingLocation } from './research_writing_core';

export function pointTrail(studio: Studio, entries: Map<string, Evidence>, memo: ProjectBrief, field: BriefField) {
  const ids = memo.links?.[field] ?? [];
  if (!ids.length && (!entries.size || !memo[field])) return html``;
  const heading = BRIEF_PROMPTS[memo.mode][field][0];
  const missing = ids.filter((id) => !entries.has(id));
  return html`<div class="rs-brief-trail">
    ${ids.filter((id) => entries.has(id)).slice(0, 4).map((id) => {
      const entry = entries.get(id)!;
      const doc = studio.byId.get(entry.docId);
      const title = doc ? paperTitle(doc) : entry.title;
      const name = doc?.authors_display?.split(/[,;]| and /)[0]?.trim();
      const short = clipText(name || title, 22);
      const place = writingLocation(doc, entry.page, entry.locator);
      const label = [STANCES[entry.stance], short, doc?.year, place, !doc ? 'Unavailable' : entry.checked ? '' : 'Unchecked']
        .filter(Boolean).join(' · ');
      return html`<button type="button" class="rs-filter" data-point-entry="${id}" title="${title}"
        aria-label="Review ${label} — ${clipText(entry.text, 90)}">${icon('quote', 13)} ${label}</button>`;
    })}
    ${missing.length > 0 && html`<span class="rs-brief-warning">${plural(missing.length, 'removed entry', 'removed entries')}</span>`}
    <button class="rs-link" data-link-point="${field}" aria-label="Edit evidence links for ${heading}">
      ${icon(ids.length ? 'ink' : 'plus', 13)} ${ids.length ? `Edit links (${ids.length})` : 'Link evidence'}
    </button>
    ${ids.length > 0 && !memo[field] && html`<small>Hidden in exports until you write this section.</small>`}
  </div>`;
}

const PAGE = 7;

export function linkBriefEvidence(studio: Studio, field: BriefField) {
  const { project, byId } = studio;
  const memo = project.brief;
  if (!memo) return;
  const chosen = new Set(memo.links?.[field]);
  const entries = new Map(project.evidence.map((e) => [e.id, e]));
  const absent = [...chosen].filter((id) => !entries.has(id));
  const rows = project.evidence.map((entry) => {
    const doc = byId.get(entry.docId);
    const title = doc ? paperTitle(doc) : entry.title;
    const locator = writingLocation(doc, entry.page, entry.locator);
    const meta = [title, locator, doc ? '' : 'Source unavailable'].filter(Boolean).join(' · ');
    const search = [title, doc?.authors_display, doc?.citekey, entry.claim, entry.text, entry.interpretation, STANCES[entry.stance]]
      .filter(Boolean).join(' ').toLowerCase();
    return { entry, meta, search };
  });
  studioForm(studio, {
    title: `Evidence for ${BRIEF_PROMPTS[memo.mode][field][0]}`, save: 'Save links',
    body: html`<p>${clipText(memo[field], 230) || 'These links are hidden from exports until this section has text.'}</p>
      <label>Find evidence<input type="search" placeholder="Source, claim, passage or role" data-find-entry></label>
      <label class="rs-check"><input type="checkbox" data-only-linked> Show selected entries only</label>
      <p role="status" data-entry-count></p>
      ${absent.length > 0 && html`<label class="rs-check"><input type="checkbox" data-drop-missing>
        Remove links to ${plural(absent.length, 'deleted entry', 'deleted entries')}</label>`}
      <div data-entry-options></div>`,
    render: (form) => {
      const search = form.querySelector<HTMLInputElement>('[data-find-entry]')!;
      const only = form.querySelector<HTMLInputElement>('[data-only-linked]')!;
      const remove = form.querySelector<HTMLInputElement>('[data-drop-missing]');
      const count = form.querySelector<HTMLElement>('[data-entry-count]')!;
      const list = form.querySelector<HTMLElement>('[data-entry-options]')!;
      const draw = (offset = 0) => {
        const query = search.value.trim().toLowerCase();
        const filtered = rows.filter(({ entry, search }) => (!only.checked || chosen.has(entry.id)) && search.includes(query));
        const start = Math.min(offset, Math.max(0, Math.floor((filtered.length - 1) / PAGE)) * PAGE);
        const end = Math.min(start + PAGE, filtered.length);
        const selected = chosen.size - (remove?.checked ? 0 : absent.length);
        count.textContent = `${selected} selected · ${filtered.length ? `${start + 1}–${end} of ${filtered.length}` : 'No matching entries'}`;
        setHtml(list, html`${filtered.slice(start, end).map(({ entry, meta }) => html`<label class="rs-brief-option">
          <input type="checkbox" data-link-entry="${entry.id}" ${chosen.has(entry.id) && html`checked`}>
          <span><strong>${STANCES[entry.stance]} · ${entry.claim || 'No claim'}</strong>
            <span>${clipText(entry.text, 160)}</span>
            <small>${meta} · ${entry.checked ? 'Checked' : 'Needs checking'}</small>
          </span>
        </label>`)}
        ${filtered.length > PAGE && html`<div class="rs-actions">
          <button class="rs-button" type="button" data-before ${!start && html`disabled`}>Previous</button>
          <button class="rs-button" type="button" data-after ${end === filtered.length && html`disabled`}>Next</button>
        </div>`}`);
        const focusAt = (index = 0) => {
          const controls = list.querySelectorAll<HTMLInputElement>('[data-link-entry]');
          (controls[index] ?? controls[controls.length - 1] ?? search).focus();
        };
        list.querySelectorAll<HTMLInputElement>('[data-link-entry]').forEach((box, index) => {
          box.addEventListener('change', () => {
            if (box.checked) chosen.add(box.dataset.linkEntry!);
            else chosen.delete(box.dataset.linkEntry!);
            draw(start);
            focusAt(index);
          });
        });
        list.querySelector('[data-before]')?.addEventListener('click', () => { draw(start - PAGE); focusAt(); });
        list.querySelector('[data-after]')?.addEventListener('click', () => { draw(end); focusAt(); });
      };
      only.addEventListener('change', () => draw());
      search.addEventListener('input', () => draw());
      search.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          list.querySelector<HTMLInputElement>('[data-link-entry]')?.focus();
        }
      });
      remove?.addEventListener('change', () => {
        for (const id of absent) {
          if (remove.checked) chosen.delete(id);
          else chosen.add(id);
        }
      });
      draw();
    },
    submit: async (_data, form) => {
      const brief = { ...memo, links: { ...memo.links, [field]: [...chosen] } };
      const ok = await studio.save({ brief });
      if (!ok) formError(form, 'Could not save links. The brief or a selected entry may have changed in another window. Reopen the picker to review the latest version.');
      return ok;
    },
    afterSave: () => studio.refresh(),
  });
}

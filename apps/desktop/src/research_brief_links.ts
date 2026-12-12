import { html, setHtml } from './html_util';
import { icon } from './icons';
import { BRIEF_PROMPTS } from './research_brief_core';
import { studioForm } from './research_dialogs';
import { STANCES, activeProject, researchLibrary, type BriefField, type Evidence, type ProjectBrief } from './research_project';
import { projectWrite } from './research_store_lock';
import { clipText, formError, paperTitle, plural, type Studio } from './research_shared';
import { writingLocation } from './research_writing_core';
import { pdfPageWarning, pdfSourceAvailable } from './pdf_file_details';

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
      const label = [STANCES[entry.stance], short, doc?.year, place, !doc ? 'Unavailable'
        : pdfPageWarning(doc, entry) ? 'Printed locator' : !pdfSourceAvailable(doc, entry) ? 'Original PDF unavailable' : entry.checked ? '' : 'Unchecked']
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

interface PendingChoice {
  base: Set<string>;
  selected: Set<string>;
  previous: Map<string, Evidence>;
}

export function linkBriefEvidence(studio: Studio, field: BriefField, pending?: PendingChoice) {
  const { project, byId } = studio;
  const memo = project.brief;
  if (!memo) return;
  const base = new Set(memo.links?.[field]);
  const chosen = new Set(base);
  const entries = new Map(project.evidence.map((e) => [e.id, e]));
  const revised = new Set<string>();
  let removed = 0;
  // Preserve only this editor's delta and keep links added in the other
  // window. Never carry an unseen replacement into a brand new link.
  if (pending) {
    for (const id of pending.base) if (!pending.selected.has(id)) chosen.delete(id);
    for (const id of pending.selected) {
      if (!entries.has(id)) { removed++; continue; }
      if (JSON.stringify(pending.previous.get(id)) !== JSON.stringify(entries.get(id))) revised.add(id);
      else if (!pending.base.has(id)) chosen.add(id);
    }
  }
  const focusTarget = `[data-link-point="${field}"]`;
  const absent = [...chosen].filter((id) => !entries.has(id));
  const rows = project.evidence.map((entry) => {
    const doc = byId.get(entry.docId);
    const title = doc ? paperTitle(doc) : entry.title;
    const locator = writingLocation(doc, entry.page, entry.locator);
    const meta = [title, locator, !doc ? 'Source unavailable' : pdfSourceAvailable(doc, entry) ? '' :
      pdfPageWarning(doc, entry) ? 'Printed locator' : 'Original PDF unavailable'].filter(Boolean).join(' · ');
    const search = [title, doc?.authors_display, doc?.citekey, entry.claim, entry.text, entry.interpretation, STANCES[entry.stance]]
      .filter(Boolean).join(' ').toLowerCase();
    return { entry, meta, search };
  });
  if (revised.size) rows.sort((a, b) => Number(revised.has(b.entry.id)) - Number(revised.has(a.entry.id)));
  studioForm(studio, {
    initiallyChanged: pending !== undefined,
    title: `Evidence for ${BRIEF_PROMPTS[memo.mode][field][0]}`, save: 'Save links',
    body: html`<p>${clipText(memo[field], 230) || 'These links are hidden from exports until this section has text.'}</p>
      ${pending && html`<p class="rs-source-strip" role="status" data-links-updated>
        Latest version loaded. ${revised.size ? 'Changed entries appear first. Select any new links again after reviewing the changes.' : 'Review the selected links before saving.'}
        ${removed > 0 ? `${plural(removed, 'entry was', 'entries were')} removed in another window.` : ''}
      </p>`}
      <label>Find evidence<input type="search" placeholder="Source, claim, passage or role" data-find-entry></label>
      <label class="rs-check"><input type="checkbox" data-only-linked> Show selected entries only</label>
      <p role="status" data-entry-count></p>
      ${absent.length > 0 && html`<label class="rs-check"><input type="checkbox" data-drop-missing>
        Remove links to ${plural(absent.length, 'deleted entry', 'deleted entries')}</label>`}
      <div data-entry-options></div>
      <button type="button" class="rs-button" data-reload-entries hidden>Review latest version</button>`,
    render: (form, commit) => {
      form.querySelector('[data-reload-entries]')!.addEventListener('click', () => {
        void commit(async () => {
          const available = await projectWrite(() => {
            const latest = activeProject(researchLibrary(studio.options.libraryId));
            return project.id === latest.id && !!latest.brief && !latest.archived;
          }, false);
          if (!available) formError(form, 'This project is no longer active or could not be read. Reopen it before editing links.');
          return available;
        }, () => {
          const latest = studio.refresh(focusTarget);
          if (!latest || latest.project.id !== project.id || !latest.project.brief) {
            studio.options.onToast('The active project changed. No links were saved.');
            return;
          }
          linkBriefEvidence(latest, field, { base, selected: chosen, previous: entries });
        });
      });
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
            ${revised.has(entry.id) && html`<strong>Changed in another window</strong>`}
            <span>${revised.has(entry.id) ? entry.text : clipText(entry.text, 160)}</span>
            ${revised.has(entry.id) && entry.interpretation && html`<span>${entry.interpretation}</span>`}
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
      if (!ok) {
        formError(form, 'Could not save links. Check storage or review the latest version for changes made in another window.');
        form.querySelector<HTMLButtonElement>('[data-reload-entries]')!.hidden = false;
      }
      return ok;
    },
    afterSave: () => studio.refresh(focusTarget, 'saved'),
  });
}

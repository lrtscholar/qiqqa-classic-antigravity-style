import { html } from './html_util';
import { newId } from './new_id';
import { studioForm } from './research_dialogs';
import { formError, selectionSources, type Studio } from './research_shared';
import { fieldName, fields, kinds, modes, premise, transferNotes, type Card, type Link, type Mode } from './discovery_core';
import type { Fieldbook, Finding, FindingKind, SearchVisit } from './discovery_records';
import { sourceUrl, type Lead, type Results } from './discovery_sources';

export const notebook = (studio: Studio): Fieldbook => studio.project.fieldbook ?? { entries: [], visits: [] };

export function fieldOptions(selected: number) {
  return html`<option value="0">Across fields</option>${fields.map(f =>
    html`<option value="${f.id}" ${f.id === selected && html`selected`}>${f.name}</option>`)}`;
}

export function fromGuide(card: Card, mode: Mode, pair?: Link): Partial<Finding> {
  const note = !pair && transferNotes[card.id];
  const set = pair ? [card, pair.b] : [card];
  const join = (key: 'meaning' | 'distinction' | 'assumption' | 'transfer' | 'limit') =>
    set.map(c => (pair ? c.term + ' — ' : '') + c[key]).join('\n\n');
  const kind = mode === 'assumption' || mode === 'transfer' || mode === 'analogy' ? mode : card.kind;
  return {
    kind, fieldId: pair || card.senses ? 0 : card.fieldId, title: pair?.relation ?? card.term, guideId: card.id,
    tradition: set.map(c => c.tradition).join(' / '),
    reference: set.flatMap(c => c.sources).map(s => [s.title, s.locator, s.url].join('\n')).join('\n\n'),
    url: card.sources[0].url, locator: card.sources[0].locator,
    meaning: join('meaning'), distinction: join('distinction'), assumption: join('assumption'),
    interpretation: pair ? 'Guide comparison — ' + pair.common : mode === 'assumption' ? 'Guide question — ' + premise(card) : '',
    transfer: join('transfer'), limit: pair ? pair.limit : join('limit'),
    precedent: note ? [note.verdict, note.tension, note.judgment, note.source.title, note.source.locator, note.source.url].join('\n') : '',
  };
}

export function fromLead(lead: Lead, fieldId: number, mode: Mode): Partial<Finding> {
  const e = lead.evidence;
  return {
    title: lead.title, fieldId, kind: mode === 'field' ? 'concept' : mode, docId: lead.docId, url: lead.url,
    reference: [lead.title, lead.byline, lead.origin].filter(Boolean).join('\n'),
    locator: e?.page ? `${e.locator || 'page'} ${e.page}` : '',
  };
}

const details = {
  meaning: 'Meaning or procedure in the original field',
  distinction: 'What it distinguishes or reveals',
  assumption: 'Assumptions and conditions',
  interpretation: 'Interpretation or comparison',
  transfer: 'Possible transfer to management',
  limit: 'Where the analogy breaks',
  precedent: 'Existing management uses, other names and sources',
  next: 'What to explore next',
} as const;
type Detail = keyof typeof details;
const detailKeys = Object.keys(details) as Detail[];

export function editFinding(studio: Studio, seed: Partial<Finding>, done: (id: string) => void) {
  const book = notebook(studio);
  const id = seed.id ?? newId('finding');
  const docId = seed.docId || '';
  const linked = docId && studio.byId.has(docId) ? [docId] : [];
  const verify = linked.length ? selectionSources(studio, linked) : undefined;
  const description = (key: Detail) => html`<label>${details[key]}
    <textarea rows="${key === 'meaning' ? 4 : 2}" name="${key}">${seed[key]}</textarea></label>`;
  studioForm(studio, {
    title: seed.id ? 'Edit discovery' : 'Add to notebook', save: 'Save discovery',
    body: html`<label>Term or distinction<input name="title" required value="${seed.title}"></label>
      <div class="rs-form-row">
        <label>Section<select name="kind">${Object.entries(kinds).map(([key, name]) =>
          html`<option value="${key}" ${key === seed.kind && html`selected`}>${name}</option>`)}</select></label>
        <label>Field<select name="field">${fieldOptions(seed.fieldId || 0)}</select></label>
      </div>
      <label>Discipline or tradition<input name="tradition" value="${seed.tradition}"></label>
      <label>Reference or sources<textarea rows="3" name="reference">${seed.reference}</textarea></label>
      <label>Primary URL or DOI<input name="url" value="${seed.url}"></label>
      <label>Page, section or passage<input name="locator" value="${seed.locator}"></label>
      ${docId && html`<p class="rs-muted">${linked.length ? 'Linked to this library’s record.' : 'Library source unavailable. Reference retained.'}</p>`}
      ${description('meaning')}${description('distinction')}${description('assumption')}
      <label class="rs-check"><input name="checked" type="checkbox" ${seed.checked && html`checked`}>
        I checked the original meaning against the source</label>
      <h3>Exploratory notes</h3>
      ${seed.guideId && html`<p class="rs-muted">Adapted from the field guide. Comparisons and transfers are suggestions.</p>`}
      ${description('interpretation')}${description('transfer')}${description('limit')}${description('precedent')}${description('next')}`,
    render: form => {
      const check = form.querySelector<HTMLInputElement>('[name=checked]')!;
      form.addEventListener('input', event => {
        const el = event.target as HTMLInputElement;
        if (['meaning', 'reference', 'locator', 'url'].includes(el.name)) check.checked = false;
      });
    },
    submit: async (data, form) => {
      const text = (key: string) => String(data.get(key) || '').trim();
      const checked = data.has('checked');
      const url = sourceUrl(text('url'));
      if (!text('title')) return fail(form, 'Enter a term or distinction.');
      if (text('url') && !url) return fail(form, 'Enter a DOI or an HTTP or HTTPS link without embedded credentials.');
      if (checked && (!text('meaning') || !text('reference') || !text('locator'))) {
        return fail(form, 'Include a meaning, a reference and a page or section to mark the source as checked.');
      }
      const finding: Finding = {
        id, title: text('title'), kind: text('kind') as FindingKind, fieldId: Number(text('field')),
        date: new Date().toISOString(), docId, guideId: seed.guideId || '', url, checked,
        tradition: text('tradition'), reference: text('reference'), locator: text('locator'),
        meaning: text('meaning'), distinction: text('distinction'), assumption: text('assumption'),
        interpretation: text('interpretation'), transfer: text('transfer'), limit: text('limit'),
        precedent: text('precedent'), next: text('next'),
      };
      const entries = [finding, ...book.entries.filter(e => e.id !== id)];
      return await studio.save({ fieldbook: { ...book, entries } }, linked, undefined, verify)
        || fail(form, 'Could not save. Check the project and linked source. Your edits are still here.');
    },
    afterSave: () => done(id),
  });
}

function fail(form: HTMLFormElement, message: string) {
  formError(form, message);
  return false;
}

export function logSearch(studio: Studio, result: Results, fieldId: number, mode: Mode, done: () => void) {
  const book = notebook(studio);
  studioForm(studio, {
    title: 'Record search', save: 'Save to trail',
    body: html`<strong>${result.query}</strong><p>${result.coverage}</p>
      <label>Field<select name="field">${fieldOptions(fieldId)}</select></label>
      <label>What did you learn or want to check next?<textarea name="next" rows="4"></textarea></label>
      <p class="rs-muted">Only the query, coverage and your note are saved to this project.</p>`,
    submit: async (data, form) => {
      const visit: SearchVisit = {
        id: newId('visit'), date: new Date().toISOString(), fieldId: Number(data.get('field')), mode,
        query: result.query, coverage: result.coverage, next: String(data.get('next') || '').trim(),
      };
      return await studio.save({ fieldbook: { ...book, visits: [visit, ...book.visits] } })
        || fail(form, 'Could not save the search. Check storage and reopen the project.');
    },
    afterSave: done,
  });
}

export function findingDetails(e: Finding) {
  return html`${detailKeys.filter(k => e[k]).map(k => html`<div class="dc-block"><h4>${details[k]}</h4><p>${e[k]}</p></div>`)}
    <div class="dc-block"><h4>Source record</h4><p>${e.reference || 'No source recorded'}${e.locator && '\n' + e.locator}</p></div>`;
}

// Indented Markdown blocks keep all imported and user-authored text literal,
// including embedded image links, backticks and HTML. Never export library IDs.
export function exportBook(book: Fieldbook) {
  const literal = (s: string) => s.replace(/\r\n?/g, '\n').split('\n').map(line => '    ' + line).join('\n');
  const parts = ['# Across disciplines', 'Checked means the reader reviewed the source. Interpretations and transfers are exploratory.'];
  for (const [kind, label] of Object.entries(kinds)) {
    const group = book.entries.filter(e => e.kind === kind);
    if (!group.length) continue;
    parts.push('## ' + label);
    for (const e of group) {
      parts.push(literal([e.title, fieldName(e.fieldId), e.tradition, e.date.slice(0, 10),
        e.checked ? 'Source checked' : 'Unchecked lead', e.guideId && 'Adapted from the field guide'].filter(Boolean).join('\n')));
      for (const k of detailKeys) if (e[k]) parts.push('**' + details[k] + '**', literal(e[k]));
      parts.push('**Sources**', literal([e.reference, e.locator, sourceUrl(e.url)].filter(Boolean).join('\n') || 'No source recorded'), '---');
    }
  }
  parts.push('## Search trail');
  for (const v of book.visits) {
    parts.push(literal([v.date, fieldName(v.fieldId), v.mode === 'comparison' ? 'Shared word' : modes[v.mode][0],
      v.query, v.coverage, v.next].filter(Boolean).join('\n')));
  }
  return parts.join('\n\n') + '\n';
}

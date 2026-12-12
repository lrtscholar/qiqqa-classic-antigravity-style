import { studioForm } from './research_dialogs';
import { isChapterSource } from './source_metadata';
import { pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { latestClipStack } from './clip_stack_store';
import { openStudioModal } from './ui_modal';
import { downloadBlobFile } from './home_pro_util';
import { groupEvidence, sourceLocator, STANCES, uniqueSourceCount, verbatimText, type Evidence, type ResearchProject } from './research_project';
import { clipText, emptyPanel, formError, paperTitle, plural, sourceLink, type Studio } from './research_shared';
import { mountClaimMap, selectMapClaim } from './research_map';
import { mountTimeline } from './research_timeline';
import { safeSpreadsheetText } from './research_map_core';
import { recallAnswer, recallQuestion } from './research_recall';
import type { DocRecord } from './bridge';

export function evidenceRows(entries: Evidence[], byId: Map<string, DocRecord>): string[][] {
  // Text from a paper or a pasted note must never become a spreadsheet formula.
  const safeCell = safeSpreadsheetText;
  return [
    ['Claim', 'Role', 'Paper', 'Citation key', 'Location', 'Source type', 'Source material', 'My interpretation', 'Source checked', 'Document ID'],
    ...entries.map((e) => {
      const doc = byId.get(e.docId);
      const location = sourceLocator(e.page, isChapterSource(doc) || e.locator === 'chapter');
      return [e.claim, STANCES[e.stance], doc ? paperTitle(doc) : e.title, doc?.citekey ?? '',
        doc && !pdfSourceAvailable(doc, e) ? `${location} · original PDF unavailable` : location,
        e.kind, e.text, e.interpretation, e.checked ? 'Yes' : 'No', e.docId].map(safeCell);
    }),
  ];
}

export function evidenceNote(project: ResearchProject, entries: Evidence[], byId: Map<string, DocRecord>, libraryId?: string): string {
  const parts = [`# ${project.title} — Evidence`, project.question];
  for (const [claim, items] of groupEvidence(entries)) {
    parts.push(`## ${claim || 'Unassigned evidence'}`);
    for (const e of items) {
      const doc = byId.get(e.docId);
      const source = doc && pdfSourceAvailable(doc, e) ? sourceLink(doc, e.page, libraryId)
        : `${e.title}${e.page ? `, ${sourceLocator(e.page, e.locator === 'chapter')}` : ''} (${doc ? 'original PDF unavailable' : 'source unavailable'})`;
      parts.push(`**${STANCES[e.stance]}** · ${source} · ${e.kind} · ${e.checked ? 'Checked' : 'Needs checking'}`);
      parts.push(e.text.split('\n').map((line) => `> ${line}`).join('\n'));
      if (e.interpretation) parts.push(`My interpretation — ${e.interpretation}`);
    }
  }
  return parts.filter(Boolean).join('\n\n');
}

export function claimQuestions(entries: Evidence[]): string[] {
  const prompts: string[] = [];
  if (!entries.length) return prompts;
  const supporting = entries.some((e) => e.stance === 'supports');
  const challenges = entries.some((e) => e.stance === 'challenges');
  if (supporting && challenges) prompts.push('What differs across the supporting and challenging studies?');
  else if (supporting) prompts.push('What evidence would overturn this claim?');
  else if (challenges) prompts.push('What would count as supporting evidence?');
  else prompts.push('What result would distinguish between explanations?');
  if (uniqueSourceCount(entries) === 1) prompts.push('Can an independent source test the same claim?');
  return prompts;
}

function chooseClip(studio: Studio): void {
  const clips = latestClipStack().clips.filter((clip) => clip.sourceLibraryId === studio.options.libraryId &&
    clip.sourceDocId && studio.byId.has(clip.sourceDocId) && clip.text.trim());
  const available = (clip: typeof clips[number]) => pdfSourceAvailable(studio.byId.get(clip.sourceDocId!)!,
    { pdfId: clip.sourcePdfId, page: clip.page ?? undefined });
  openStudioModal({
    id: 'rs-clip-picker', title: 'Add from Clipboard Stack', width: '620px',
    render: (body, dialog) => {
      body.classList.add('rs-scope', 'rs-dialog');
      body.dataset.accent = studio.layout.accent;
      setHtml(body, html`<div class="rs-list">
        ${clips.length ? clips.map((clip) => html`<button class="rs-clip" data-clip="${clip.id}" ${!available(clip) && html`disabled`}>
          <strong>${paperTitle(studio.byId.get(clip.sourceDocId!)!)}${clip.page ? ` · ${sourceLocator(clip.page, isChapterSource(studio.byId.get(clip.sourceDocId!)))}` : ''}</strong>
          <span>${clipText(clip.text, 210)}</span>
          ${!available(clip) && html`<span>${UNAVAILABLE_PDF}</span>`}</button>`)
          : emptyPanel('No paper clips here yet', 'Copy a passage from a paper in this library to the Clipboard Stack. Only clips linked to a source appear here.',
            html`<button class="rs-button" data-stack>Open Clipboard Stack</button>`)}
        </div>`);
      body.querySelector('[data-stack]')?.addEventListener('click', () => {
        dialog.close();
        studio.options.onTool('clips');
      });
      body.querySelectorAll<HTMLButtonElement>('[data-clip]').forEach((button) => button.addEventListener('click', () => {
        const clip = clips.find((c) => c.id === button.dataset.clip)!;
        if (!available(clip)) return studio.options.onToast(UNAVAILABLE_PDF);
        const range = clip.page && clip.pageEnd && clip.page !== clip.pageEnd ? ` · ${isChapterSource(studio.byId.get(clip.sourceDocId!)) ? 'ch.' : 'pp.'} ${clip.page}–${clip.pageEnd}` : '';
        dialog.close();
        studio.capture({ docId: clip.sourceDocId!, page: clip.page ?? undefined, pdfId: clip.sourcePdfId,
          kind: `Clipboard clip${range}`, text: clip.text });
      }));
    },
  });
}

function evidenceCard(e: Evidence, studio: Studio): SafeHtml {
  const doc = studio.byId.get(e.docId);
  const available = doc && pdfSourceAvailable(doc, e);
  const title = doc ? paperTitle(doc) : e.title;
  return html`<article class="rs-entry" data-stance="${e.stance}" data-evidence="${e.id}">
    <div class="rs-entry-lead"><span class="rs-role">${STANCES[e.stance]}</span>
      <span>${e.kind}${e.page ? ` · ${sourceLocator(e.page, isChapterSource(doc) || e.locator === 'chapter')}` : ''}</span>
      <span>${e.checked ? 'Source checked' : 'Needs checking'}</span></div>
    <div class="rs-passage">${e.text}</div>
    ${e.interpretation && html`<p class="rs-response"><strong>My interpretation</strong> ${e.interpretation}</p>`}
    <div class="rs-entry-source">${available ? html`<button class="rs-link" data-act="source" title="${title}">${icon('book', 15)}${title}</button>`
      : html`<span>${title} · ${doc ? UNAVAILABLE_PDF : 'Source unavailable in this library'}</span>`}</div>
    <div class="rs-actions">
      <button class="rs-button" data-act="edit">Edit</button>
      ${available && html`<button class="rs-button" data-act="card">${icon('cards', 15)} Make flashcard</button>`}
      <button class="rs-button" data-act="idea">Explore an idea</button>
      <button class="rs-button is-quiet" data-act="remove">Remove</button>
    </div>
  </article>`;
}

function removeEvidence(studio: Studio, entry: Evidence): void {
  studioForm(studio, {
    title: 'Remove evidence from this project?', save: 'Remove evidence',
    body: html`<p>${clipText(entry.text, 180)}</p>
      <p>This removes the project entry, interpretation and its practice result. Your paper and original annotations stay in the library.</p>`,
    submit: async (_data, form) => {
      const ok = await studio.save({
        evidence: studio.project.evidence.filter((e) => e.id !== entry.id),
        reviews: studio.project.reviews.filter((r) => r.evidenceId !== entry.id),
      });
      if (!ok) formError(form, 'Could not remove this evidence. Review the latest version before trying again.');
      return ok;
    },
    afterSave: () => studio.refresh(),
  });
}

function bindEntry(el: HTMLElement, entry: Evidence, studio: Studio): void {
  const { onOpen, onCard } = studio.options;
  el.querySelector('[data-act=source]')?.addEventListener('click', () => onOpen(entry.docId, entry.page, verbatimText(entry), entry.pdfId));
  el.querySelector('[data-act=edit]')?.addEventListener('click', () => studio.capture(undefined, entry));
  el.querySelector('[data-act=remove]')?.addEventListener('click', () => removeEvidence(studio, entry));
  el.querySelector('[data-act=idea]')?.addEventListener('click', () => studio.idea({
    prompt: `How might this observation change the argument? “${clipText(entry.text, 200)}”`, paperIds: [entry.docId],
  }));
  el.querySelector('[data-act=card]')?.addEventListener('click', () => {
    const doc = studio.byId.get(entry.docId);
    if (!doc) return;
    onCard(doc, recallQuestion(entry, paperTitle(doc), isChapterSource(doc)), recallAnswer(entry, isChapterSource(doc)), entry.id);
  });
}

function downloadRows(rows: string[][], filename: string) {
  const csv = rows.map((row) => row.map((v) => `"${v.replaceAll('"', '""')}"`).join(',')).join('\r\n');
  downloadBlobFile(filename, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
}

let timelineProject: string | undefined;
let mappedProject: string | undefined;
type ListStart = 'unchecked' | 'unassigned';
// Keep the exact scope across saves, removals and peer refreshes. A narrower
// selection that stops matching must never expose unrelated rows to export.
let guidedList: { key: string; filter: string; query: string; source: string; title: string } | undefined;

export function openClaimMap(studio: Studio, claim?: string) {
  guidedList = undefined;
  timelineProject = undefined;
  mappedProject = JSON.stringify([studio.options.libraryId, studio.project.id]);
  selectMapClaim(studio, claim);
  studio.navigate('evidence');
}
export function mountEvidence(host: HTMLElement, studio: Studio, initialId?: string, start?: ListStart | 'timeline'): void {
  const { project, byId, options } = studio;
  const entries = project.evidence;
  const counts = groupEvidence(entries);
  const key = JSON.stringify([options.libraryId, project.id]);
  if (initialId || start || guidedList?.key !== key || !entries.length) guidedList = undefined;
  if (initialId || start || !entries.length) mappedProject = timelineProject = undefined;
  if (start === 'timeline' && entries.length) timelineProject = key;
  else if (start && start !== 'timeline' && entries.length) {
    guidedList = { key, filter: start, query: '', source: '', title: '' };
  }
  const time = !!entries.length && timelineProject === key;
  const map = !!entries.length && !initialId && mappedProject === key;
  const sources = Array.from(new Set(entries.map((e) => e.docId)));
  const priorSource = guidedList?.source || initialId;
  const removedSource = priorSource && !sources.includes(priorSource) ? priorSource : undefined;
  const filters: [string, string, number][] = [
    ['all', 'All evidence', entries.length],
    ...Object.entries(STANCES).map(([key, label]): [string, string, number] =>
      [key, label, entries.filter((e) => e.stance === key).length]),
    ['unchecked', 'Needs checking', entries.filter((e) => !e.checked).length],
    ...(counts.has('') || guidedList?.filter === 'unassigned' ? [['unassigned', 'No claim', counts.get('')?.length ?? 0] as [string, string, number]] : []),
  ];
  if (!filters.some(([id]) => id === guidedList?.filter)) guidedList = undefined;
  let filter: string = guidedList?.filter ?? 'all';
  let filtered = entries;
  let limit = 24;
  setHtml(host, html`<div class="rs-evidence">
    <div class="rs-heading-row">
      <div><h2>Evidence by claim</h2>
        <p class="rs-muted">${plural([...counts.keys()].filter(Boolean).length, 'claim')} · ${plural(sources.length, 'source')}</p></div>
      <div class="rs-actions">
        ${entries.length > 0 && html`<div class="rs-view-pick" role="group" aria-label="Evidence view">
          <button class="rs-button" data-view="list" aria-pressed="${String(!map && !time)}">${icon('quote', 15)} Entries</button>
          <button class="rs-button" data-view="map" aria-pressed="${String(map)}">${icon('chart', 15)} Claim map</button>
          <button class="rs-button" data-view="timeline" aria-pressed="${String(time)}">${icon('calendar', 15)} Timeline</button>
        </div>`}
        <button class="rs-button" data-clip-import>${icon('copy', 15)} From clips</button>
        <button class="rs-button is-primary" data-add-evidence>${icon('plus', 16)} Add evidence</button>
      </div>
    </div>
    ${time ? html`<div data-timeline></div>` : map ? html`<div data-claim-map></div>` : entries.length ? html`<div class="rs-filter-row" role="group" aria-label="Evidence filters">
      ${filters.map(([value, label, count]) => html`<button class="rs-filter" data-filter="${value}" aria-pressed="${String(value === filter)}">${label} <span>${count}</span></button>`)}
    </div>
    <div class="rs-evidence-tools">
      <input type="search" data-query aria-label="Search evidence" placeholder="Search claims, sources or notes">
      <select aria-label="Evidence source" data-source><option value="">All sources</option>
        ${removedSource && html`<option value="${removedSource}">${guidedList?.title || byId.get(removedSource)?.title || 'Selected source'} (no entries)</option>`}
        ${sources.map((id) => html`<option value="${id}">${byId.get(id)?.title || entries.find((e) => e.docId === id)?.title}</option>`)}
      </select>
      <div class="rs-actions">
        <button class="rs-button" data-to-note>Save to Notes</button>
        <button class="rs-button" data-to-calc>Open in Calc</button>
        <button class="rs-button" data-csv>Download CSV</button>
      </div>
    </div>
    <div class="rs-summary" data-matches role="status"></div><div data-results></div>`
      : emptyPanel('Build your first argument', 'Start with a passage, an annotation or a reading note. Add your interpretation and check how each source bears on a claim.',
        html`<button class="rs-button is-primary" data-papers>Browse papers</button>`)}
  </div>`);
  host.querySelector('[data-add-evidence]')!.addEventListener('click', () => studio.capture());
  host.querySelector('[data-clip-import]')!.addEventListener('click', () => chooseClip(studio));
  host.querySelector('[data-papers]')?.addEventListener('click', () => studio.navigate('papers'));
  if (!entries.length) return;
  const show = (view: string) => {
    guidedList = undefined;
    timelineProject = view === 'timeline' ? key : undefined;
    mappedProject = view === 'map' ? key : undefined;
    mountEvidence(host, studio);
    host.querySelector<HTMLButtonElement>('[data-view][aria-pressed=true]')?.focus({ preventScroll: true });
  };
  host.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) =>
    button.addEventListener('click', () => show(button.dataset.view!)));
  if (time) {
    mountTimeline(host.querySelector<HTMLElement>('[data-timeline]')!, studio, {
      card: (entry) => evidenceCard(entry, studio), bind: (node, entry) => bindEntry(node, entry, studio),
      rows: (items) => evidenceRows(items, byId),
      note: (items) => evidenceNote(project, items, byId, options.libraryId),
      csv: (rows) => downloadRows(rows, 'research-timeline.csv'),
    });
    return;
  }
  if (map) {
    mountClaimMap(host.querySelector<HTMLElement>('[data-claim-map]')!, studio, {
      card: (entry) => evidenceCard(entry, studio), bind: (node, entry) => bindEntry(node, entry, studio),
      unassigned: () => {
        show('list');
        const button = host.querySelector<HTMLButtonElement>('[data-filter=unassigned]');
        button?.click();
        button?.focus();
      },
    });
    return;
  }
  const search = host.querySelector<HTMLInputElement>('[data-query]')!;
  const source = host.querySelector<HTMLSelectElement>('[data-source]')!;
  if (priorSource) source.value = priorSource;
  if (guidedList) search.value = guidedList.query;
  const render = () => {
    guidedList = {
      key, filter, query: search.value, source: source.value,
      title: removedSource && source.value === removedSource ? guidedList?.title ?? '' : source.selectedOptions[0]?.text ?? '',
    };
    const query = search.value.trim().toLocaleLowerCase();
    filtered = entries.filter((e) => (!source.value || source.value === e.docId)
      && (filter === 'all' || filter === e.stance || (filter === 'unchecked' && !e.checked)
        || (filter === 'unassigned' && !e.claim.trim()))
      && (!query || [e.title, byId.get(e.docId)?.title, e.claim, e.text, e.interpretation].join(' ').toLocaleLowerCase().includes(query)));
    const results = host.querySelector<HTMLElement>('[data-results]')!;
    const groups = groupEvidence(filtered.slice(0, limit));
    host.querySelector('[data-matches]')!.textContent = `${plural(filtered.length, 'entry', 'entries')} in this view · ${plural(uniqueSourceCount(filtered), 'source')}`;
    host.querySelectorAll<HTMLButtonElement>('[data-to-note],[data-to-calc],[data-csv]').forEach((b) => b.disabled = !filtered.length);
    setHtml(results, html`${filtered.length ? [...groups.entries()].map(([claim, items], index) => {
      const question = claim ? claimQuestions(counts.get(claim)!)[0] : '';
      return html`<section class="rs-claim" data-group="${index}">
        <div class="rs-heading-row"><h3>${claim || 'Unassigned evidence'}</h3>
          ${claim && html`<button class="rs-button" data-more-evidence>${icon('plus', 14)} Add source</button>`}</div>
        ${question && html`<button class="rs-link rs-question" data-prompt>${icon('sparkles', 15)} ${question}</button>`}
        <div class="rs-entries">${items.map((e) => evidenceCard(e, studio))}</div>
      </section>`;
    }) : html`<p class="rs-muted" role="status">${filter === 'unassigned' && !counts.has('')
      ? 'Every entry now has a claim. Choose All evidence to review the full list.'
      : filter === 'unchecked' && !entries.some((entry) => !entry.checked)
        ? 'All entries are checked. Choose All evidence to review the full list.'
        : 'No evidence matches these filters.'}</p>
      <button class="rs-button" data-clear-filters>Clear all filters</button>`}
    ${filtered.length > limit && html`<button class="rs-button" data-load>Show more evidence</button>`}`);
    results.querySelector('[data-clear-filters]')?.addEventListener('click', () => {
      search.value = source.value = '';
      const all = host.querySelector<HTMLButtonElement>('[data-filter=all]')!;
      all.click();
      all.focus();
    });
    const keys = [...groups.keys()];
    results.querySelectorAll<HTMLElement>('[data-group]').forEach((section, i) => {
      const claim = keys[i];
      const items = groups.get(claim)!;
      section.querySelector('[data-more-evidence]')?.addEventListener('click', () => studio.capture(undefined, undefined, claim));
      section.querySelector('[data-prompt]')?.addEventListener('click', () => studio.idea({
        prompt: `${claimQuestions(counts.get(claim)!)[0]} Claim — ${claim}`,
        paperIds: Array.from(new Set(counts.get(claim)!.map((e) => e.docId))),
      }));
      section.querySelectorAll<HTMLElement>('[data-evidence]').forEach((el, j) => bindEntry(el, items[j], studio));
    });
    results.querySelector('[data-load]')?.addEventListener('click', () => {
      limit += 24;
      render();
      results.querySelector<HTMLButtonElement>('[data-load]')?.focus();
    });
  };
  const reset = () => { limit = 24; render(); };
  search.addEventListener('input', reset);
  source.addEventListener('change', reset);
  host.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.filter!;
    host.querySelectorAll('[data-filter]').forEach((el) => el.setAttribute('aria-pressed', String(el === b)));
    reset();
  }));
  host.querySelector('[data-to-note]')!.addEventListener('click', () =>
    options.onNote(`${project.title} — Evidence`, evidenceNote(project, filtered, byId, options.libraryId)));
  host.querySelector('[data-to-calc]')!.addEventListener('click', () =>
    options.onTable(`${project.title} evidence`, evidenceRows(filtered, byId)));
  host.querySelector('[data-csv]')!.addEventListener('click', () => {
    downloadRows(evidenceRows(filtered, byId), 'research-evidence.csv');
  });
  render();
}

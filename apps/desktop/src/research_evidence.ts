import { studioForm } from './research_dialogs';
import { literalNoteText as literal } from './literature_source';
import { isChapterSource } from './source_metadata';
import { locatorIssue, pdfPageWarning, pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { latestClipStack } from './clip_stack_store';
import { openStudioModal } from './ui_modal';
import { downloadBlobFile } from './home_pro_util';
import { groupEvidence, sourceLocator, STANCES, uniqueSourceCount, verbatimText, type Evidence, type ResearchProject } from './research_project';
import {
  canFollowStep, clipText, deliverSelection, emptyPanel, formError, paperTitle, plural, selectionSources, sourceLink, themeStudioModal,
  type SelectionHandoff, type Studio, type VerifyDraft,
} from './research_shared';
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
      const issue = doc && locatorIssue(doc, e);
      return [e.claim, STANCES[e.stance], doc ? paperTitle(doc) : e.title, doc?.citekey ?? '',
        issue ? `${location} · ${issue.label.toLowerCase()}` :
          doc && !pdfSourceAvailable(doc, e) ? `${location} · original PDF unavailable` : location,
        e.kind, e.text, e.interpretation, e.checked ? 'Yes' : 'No', e.docId].map(safeCell);
    }),
  ];
}

export function evidenceNote(project: ResearchProject, entries: Evidence[], byId: Map<string, DocRecord>, libraryId?: string): string {
  const parts = [`# ${literal(project.title)} — Evidence`, literal(project.question)];
  for (const [claim, items] of groupEvidence(entries)) {
    parts.push(`## ${literal(claim || 'Unassigned evidence')}`);
    for (const e of items) {
      const doc = byId.get(e.docId);
      const issue = doc ? locatorIssue(doc, e)?.label.toLowerCase() ?? 'original PDF unavailable' : 'source unavailable';
      const source = doc && pdfSourceAvailable(doc, e) ? sourceLink(doc, e.page, libraryId)
        : `${literal(e.title)}${e.page ? `, ${sourceLocator(e.page, e.locator === 'chapter' || isChapterSource(doc))}` : ''} (${issue})`;
      parts.push(`**${STANCES[e.stance]}** · ${source} · ${literal(e.kind)} · ${e.checked ? 'Checked' : 'Needs checking'}`);
      parts.push(e.text.split(/\r\n?|\n/).map((line) => `> ${literal(line)}`).join('\n'));
      if (e.interpretation) parts.push(`My interpretation — ${literal(e.interpretation)}`);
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
      body.classList.add('rs-dialog');
      themeStudioModal(body, studio.layout);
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
      : html`<span>${title} · ${doc ? pdfPageWarning(doc, e) ?? UNAVAILABLE_PDF : 'Source unavailable in this library'}</span>`}</div>
    <div class="rs-actions">
      <button class="rs-button" data-act="edit">Edit</button>
      ${available && html`<button class="rs-button" data-act="card">${icon('cards', 15)} Make flashcard</button>`}
      <button class="rs-button" data-act="idea">${doc ? 'Explore an idea' : 'Explore an unlinked idea'}</button>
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
    afterSave: () => studio.refresh(undefined, 'saved'),
  });
}

function bindEntry(el: HTMLElement, entry: Evidence, studio: Studio): void {
  const { onOpen, onCard } = studio.options;
  const ready = () => el.isConnected && canFollowStep(studio, studio.project, '[data-view][aria-pressed=true]');
  el.querySelector('[data-act=source]')?.addEventListener('click', () => {
    if (ready()) onOpen(entry.docId, entry.page, verbatimText(entry), entry.pdfId);
  });
  el.querySelector('[data-act=edit]')?.addEventListener('click', () => studio.capture(undefined, entry));
  el.querySelector('[data-act=remove]')?.addEventListener('click', () => { if (ready()) removeEvidence(studio, entry); });
  const doc = studio.byId.get(entry.docId);
  const source = selectionSources(studio, [entry.docId]);
  const bind = (selector: string, send: SelectionHandoff) => {
    const button = el.querySelector<HTMLButtonElement>(selector);
    button?.addEventListener('click', () => void deliverSelection(studio, source, button,
      '[data-view][aria-pressed=true]', () => el.isConnected, send));
  };
  bind('[data-act=idea]', (verify) => studio.idea({
    prompt: `${doc ? '' : 'Source unavailable. This idea will be saved without a paper link.\n'}How might this observation change the argument? “${clipText(entry.text, 200)}”`,
    paperIds: doc ? [entry.docId] : [], verify,
  }));
  if (doc) bind('[data-act=card]', (verify) =>
    onCard(doc, recallQuestion(entry, paperTitle(doc), isChapterSource(doc)), recallAnswer(entry, isChapterSource(doc)), entry.id, verify));
}

function downloadRows(rows: string[][], filename: string) {
  const csv = rows.map((row) => row.map((v) => `"${v.replaceAll('"', '""')}"`).join(',')).join('\r\n');
  downloadBlobFile(filename, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
}

type ListStart = 'unchecked' | 'unassigned';
interface EntryFilters { filter: string; query: string; source: string }
interface EvidenceView {
  view: 'list' | 'map' | 'timeline';
  list: EntryFilters & { title: string; limit: number };
}
// Window-only coordinates. Each project's Entries filters are independent of
// Claim map and Timeline, even if a selected paper loses its last entry.
const views = new Map<string, EvidenceView>();
const freshList = (filter = 'all', source = '') => ({ filter, source, query: '', title: '', limit: 24 });
function evidenceView(studio: Studio): EvidenceView {
  const key = JSON.stringify([studio.options.libraryId, studio.project.id]);
  let state = views.get(key);
  if (!state) {
    state = { view: 'list', list: freshList() };
    views.set(key, state);
  }
  return state;
}

export function filterEvidence(entries: Evidence[], byId: Map<string, DocRecord>, scope: EntryFilters): Evidence[] {
  const { source, filter } = scope;
  const query = scope.query.trim().toLocaleLowerCase();
  return entries.filter((e) => (!source || source === e.docId)
    && (filter === 'all' || filter === e.stance || (filter === 'unchecked' && !e.checked)
      || (filter === 'unassigned' && !e.claim.trim()))
    && (!query || [e.title, byId.get(e.docId)?.title, e.claim, e.text, e.interpretation].join(' ').toLocaleLowerCase().includes(query)));
}

export function openClaimMap(studio: Studio, claim?: string) {
  if (!canFollowStep(studio, studio.project, '[data-check-map]')) return;
  evidenceView(studio).view = 'map';
  selectMapClaim(studio, claim);
  studio.navigate('evidence');
}
export function mountEvidence(host: HTMLElement, studio: Studio, initialId?: string, start?: ListStart | 'timeline'): void {
  const { project, byId, options } = studio;
  const entries = project.evidence;
  const counts = groupEvidence(entries);
  const state = evidenceView(studio);
  if (start === 'timeline') state.view = 'timeline';
  else if (initialId || start) {
    state.view = 'list';
    state.list = freshList(start, initialId);
  }
  if (!entries.length) state.view = 'list';
  const time = state.view === 'timeline';
  const map = state.view === 'map';
  const list = state.list;
  const showList = !!entries.length || list.filter !== 'all' || !!list.source || !!list.query;
  const sources = Array.from(new Set(entries.map((e) => e.docId)));
  const priorSource = list.source;
  const removedSource = priorSource && !sources.includes(priorSource) ? priorSource : undefined;
  const removedTitle = removedSource ? list.title || byId.get(removedSource)?.title || 'Selected source' : '';
  const filters: [string, string, number][] = [
    ['all', 'All evidence', entries.length],
    ...Object.entries(STANCES).map(([key, label]): [string, string, number] =>
      [key, label, entries.filter((e) => e.stance === key).length]),
    ['unchecked', 'Needs checking', entries.filter((e) => !e.checked).length],
    ...(counts.has('') || list.filter === 'unassigned' ? [['unassigned', 'No claim', counts.get('')?.length ?? 0] as [string, string, number]] : []),
  ];
  let filtered = entries;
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
    ${time ? html`<div data-timeline></div>` : map ? html`<div data-claim-map></div>` : showList ? html`<div class="rs-filter-row" role="group" aria-label="Evidence filters">
      ${filters.map(([value, label, count]) => html`<button class="rs-filter" data-filter="${value}" aria-pressed="${String(value === list.filter)}">${label} <span>${count}</span></button>`)}
      <button class="rs-link" data-clear-filters hidden>Clear all filters</button>
    </div>
    <div class="rs-evidence-tools">
      <input type="search" data-query aria-label="Search evidence" placeholder="Search claims, sources or notes">
      <select aria-label="Evidence source" data-source><option value="">All sources</option>
        ${removedSource && html`<option value="${removedSource}">${removedTitle} (no entries)</option>`}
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
  host.querySelector('[data-clip-import]')!.addEventListener('click', () => {
    if (canFollowStep(studio, project, '[data-clip-import]')) chooseClip(studio);
  });
  host.querySelector('[data-papers]')?.addEventListener('click', () => studio.navigate('papers', undefined, 'choose'));
  if (!showList) return;
  const show = (view: EvidenceView['view'], drill?: ListStart) => {
    if (view === state.view || !canFollowStep(studio, project, '[data-view][aria-pressed=true]')) return;
    state.view = view;
    mountEvidence(host, studio, undefined, drill);
    host.querySelector<HTMLButtonElement>('[data-view][aria-pressed=true]')?.focus({ preventScroll: true });
  };
  host.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) =>
    button.addEventListener('click', () => show(button.dataset.view as EvidenceView['view'])));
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
        show('list', 'unassigned');
        host.querySelector<HTMLButtonElement>('[data-filter=unassigned]')?.focus();
      },
    });
    return;
  }
  const search = host.querySelector<HTMLInputElement>('[data-query]')!;
  const source = host.querySelector<HTMLSelectElement>('[data-source]')!;
  const clear = host.querySelector<HTMLButtonElement>('[data-clear-filters]')!;
  if (priorSource) source.value = priorSource;
  search.value = list.query;
  const render = () => {
    list.query = search.value;
    if (source.selectedIndex >= 0) list.source = source.value;
    list.title = list.source === removedSource ? removedTitle : source.selectedOptions[0]?.text ?? '';
    filtered = filterEvidence(entries, byId, list);
    const { filter, limit } = list;
    clear.hidden = filter === 'all' && !list.source && !list.query;
    const results = host.querySelector<HTMLElement>('[data-results]')!;
    const groups = groupEvidence(filtered.slice(0, limit));
    const matches = filtered.length > limit ? groupEvidence(filtered) : groups;
    host.querySelector('[data-matches]')!.textContent = `${plural(filtered.length, 'entry', 'entries')} in this view · ${plural(uniqueSourceCount(filtered), 'source')}`;
    host.querySelectorAll<HTMLButtonElement>('[data-to-note],[data-to-calc],[data-csv]').forEach((b) => b.disabled = !filtered.length);
    setHtml(results, html`${filtered.length ? [...groups.entries()].map(([claim, items], index) => {
      const matched = matches.get(claim)!;
      const question = claim ? claimQuestions(matched)[0] : '';
      return html`<section class="rs-claim" data-group="${index}">
        <div class="rs-heading-row"><h3>${claim || 'Unassigned evidence'}</h3>
          ${claim && html`<button class="rs-button" data-more-evidence>${icon('plus', 14)} Add source</button>`}</div>
        ${question && html`<button class="rs-link rs-question" data-prompt>${icon('sparkles', 15)} ${question}</button>`}
        ${question && matched.length > items.length && html`<small>Uses all ${matched.length} matching entries for this claim.</small>`}
        <div class="rs-entries">${items.map((e) => evidenceCard(e, studio))}</div>
      </section>`;
    }) : html`<p class="rs-muted" role="status">${!entries.length ? 'There are no evidence entries in this project.'
      : filter === 'unassigned' && !counts.has('')
      ? 'Every entry now has a claim. Clear all filters to review the full list.'
      : filter === 'unchecked' && !entries.some((entry) => !entry.checked)
        ? 'All entries are checked. Clear all filters to review the full list.'
        : 'No evidence matches these filters.'}</p>`}
    ${filtered.length > limit && html`<button class="rs-button" data-load>Show more evidence</button>`}`);
    const keys = [...groups.keys()];
    results.querySelectorAll<HTMLElement>('[data-group]').forEach((section, i) => {
      const claim = keys[i];
      const items = groups.get(claim)!;
      const matched = matches.get(claim)!;
      section.querySelector('[data-more-evidence]')?.addEventListener('click', () => studio.capture(undefined, undefined, claim));
      section.querySelector('[data-prompt]')?.addEventListener('click', () => studio.idea({
        prompt: `${claimQuestions(matched)[0]} Claim — ${claim}`,
        paperIds: [...new Set(matched.map((e) => e.docId))].filter((id) => byId.has(id)),
      }));
      section.querySelectorAll<HTMLElement>('[data-evidence]').forEach((el, j) => bindEntry(el, items[j], studio));
    });
    results.querySelector('[data-load]')?.addEventListener('click', () => {
      list.limit += 24;
      render();
      results.querySelectorAll<HTMLButtonElement>('[data-act=edit]')[limit]?.focus();
    });
  };
  const reset = () => { list.limit = 24; render(); };
  clear.addEventListener('click', () => {
    search.value = source.value = '';
    const all = host.querySelector<HTMLButtonElement>('[data-filter=all]')!;
    all.click();
    all.focus();
  });
  search.addEventListener('input', reset);
  source.addEventListener('change', reset);
  host.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    list.filter = b.dataset.filter!;
    host.querySelectorAll('[data-filter]').forEach((el) => el.setAttribute('aria-pressed', String(el === b)));
    reset();
  }));
  const bindExport = (selector: string, send: (items: Evidence[], verify: VerifyDraft) => void | Promise<void>) => {
    const button = host.querySelector<HTMLButtonElement>(selector)!;
    button.addEventListener('click', () => {
      const items = filtered;
      if (!items.length) return;
      void deliverSelection(studio, items.map((e) => e.docId), button, '[data-query]', () => filtered === items,
        (verify) => send(items, verify));
    });
  };
  bindExport('[data-to-note]', (items, verify) =>
    options.onNote(`${project.title} — Evidence`, evidenceNote(project, items, byId, options.libraryId), undefined, undefined, undefined, verify));
  bindExport('[data-to-calc]', (items) => options.onTable(`${project.title} evidence`, evidenceRows(items, byId)));
  bindExport('[data-csv]', (items) => downloadRows(evidenceRows(items, byId), 'research-evidence.csv'));
  render();
}

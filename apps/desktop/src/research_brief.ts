import type { DocRecord } from './bridge';
import { pdfPageWarning, pdfSourceAvailable } from './pdf_file_details';
import { copyTextReporting } from './copy_text';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon, type IconName } from './icons';
import { downloadBlobFile } from './home_pro_util';
import {
  BRIEF_PROMPTS, DEFAULT_BRIEF_EXPORT, projectMarkdown, referenceItems, reviewProject, type BriefExport, type ProjectReview,
} from './research_brief_core';
import { linkBriefEvidence, pointTrail } from './research_brief_links';
import { openClaimMap } from './research_evidence';
import { field, studioForm } from './research_dialogs';
import { mapQuestion, type ClaimRow } from './research_map_core';
import {
  BRIEF_FIELDS, emptyBrief, PROJECTS_KEY, verifiedProject, STANCES, type BriefField, type Evidence, type ProjectBrief, type ResearchProject,
} from './research_project';
import { canFollowStep, clipText, formError, paperButton, plural, sampleTag, wirePaperButtons, type Studio, type VerifyDraft } from './research_shared';
import { projectWrite } from './research_store_lock';
import { writingLocation } from './research_writing_core';

type Lens = 'unchecked' | 'empty' | 'single' | 'opposing' | 'unassigned' | 'missing';
type BriefMode = ProjectBrief['mode'];
interface PanelState {
  key: string;
  selected: Lens;
  page: number;
}
let last: PanelState | undefined;

function editBrief(studio: Studio, target?: BriefField, mode?: BriefMode) {
  const current = studio.project.brief ?? emptyBrief();
  // Previewing decision prompts must leave saved text, links and mode untouched.
  const memo = mode ? { ...current, mode } : current;
  const prompts = BRIEF_PROMPTS[memo.mode];
  studioForm(studio, {
    title: 'Edit project brief', save: 'Save brief',
    body: html`<label>Use prompts for<select name="mode">
      <option value="research" ${memo.mode === 'research' && html`selected`}>Research brief</option>
      <option value="decision" ${memo.mode === 'decision' && html`selected`}>Decision brief</option>
    </select></label>
    <small>Switching prompts preserves your answers. Leave any section blank to omit it.</small>
    ${BRIEF_FIELDS.map((key) => html`<label><span data-heading="${key}">${prompts[key][0]}</span>
      <textarea name="${key}" rows="3" placeholder="${prompts[key][1]}">${memo[key]}</textarea></label>`)}`,
    render: (form) => {
      const mode = form.querySelector<HTMLSelectElement>('[name=mode]')!;
      mode.addEventListener('change', () => {
        const newPrompts = BRIEF_PROMPTS[mode.value as BriefMode];
        for (const key of BRIEF_FIELDS) {
          form.querySelector(`[data-heading="${key}"]`)!.textContent = newPrompts[key][0];
          form.querySelector<HTMLTextAreaElement>(`[name="${key}"]`)!.placeholder = newPrompts[key][1];
        }
      });
      if (target) queueMicrotask(() => form.querySelector<HTMLTextAreaElement>(`[name="${target}"]`)?.focus());
    },
    submit: async (data, form) => {
      const brief = emptyBrief();
      if (memo.links) brief.links = memo.links;
      brief.mode = field(data, 'mode') === 'decision' ? 'decision' : 'research';
      for (const key of BRIEF_FIELDS) brief[key] = field(data, key);
      const ok = await studio.save({ brief });
      if (!ok) formError(form, 'The brief could not be saved. Check storage and other windows. Copy your edits before closing.');
      return ok;
    },
    afterSave: () => {
      studio.options.onToast(`Saved the brief for “${studio.project.title}”.`);
      studio.refresh(target ? `[data-edit-point="${target}"]` : '[data-edit-brief]', 'saved');
    },
  });
}

function summary(studio: Studio) {
  const { project } = studio;
  const memo = project.brief ?? emptyBrief();
  const prompts = BRIEF_PROMPTS[memo.mode];
  const completed = BRIEF_FIELDS.filter((key) => memo[key]).length;
  const entries = new Map(project.evidence.map((e) => [e.id, e]));
  return html`<article class="rs-panel rs-brief-page">
    <header>
      <div class="rs-heading-row"><span class="rs-kicker">${memo.mode === 'decision' ? 'Decision brief' : 'Research brief'}</span>
        <button class="rs-button" data-edit-brief>${icon('ink', 15)} Edit brief</button></div>
      <h3>${project.title}</h3>
      ${project.question ? html`<p>${project.question}</p>` : html`<button class="rs-link" data-question>${icon('plus', 15)} Set the research question</button>`}
    </header>
    <div class="rs-brief-progress">
      <span class="rs-muted">${completed} of ${BRIEF_FIELDS.length} sections written</span>
      <div aria-hidden="true">${BRIEF_FIELDS.map((key) => html`<span data-filled="${String(!!memo[key])}"></span>`)}</div>
    </div>
    ${BRIEF_FIELDS.map((key, i) => html`<div class="rs-brief-point">
      <span aria-hidden="true">0${i + 1}</span>
      <div>
        <button class="rs-link" data-edit-point="${key}" aria-label="Edit ${prompts[key][0]}">
          ${prompts[key][0]} ${icon(memo[key] ? 'ink' : 'plus', 14)}
        </button>
        <p class="${memo[key] ? 'rs-brief-answer' : 'rs-muted'}">${memo[key] || prompts[key][1]}</p>
        ${pointTrail(studio, entries, memo, key)}
      </div>
    </div>`)}
    ${memo.nextStep && html`<div class="rs-actions">
      <button class="rs-button" data-test-task>${icon('plus', 15)} Add next step to Home</button>
      <button class="rs-link" data-test-idea>Explore as an idea</button>
    </div>`}
  </article>`;
}

function metric(label: string, count: number, total: number, command: string, glyph: IconName, detail: string) {
  return html`<button class="rs-brief-metric" data-metric="${command}">
    <span>${icon(glyph, 16)} ${label}</span><strong>${count.toLocaleString()}<small> / ${total.toLocaleString()}</small></strong>
    <svg viewBox="0 0 100 5" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect x="0" y="0" width="100" height="5"></rect>
      <rect x="0" y="0" width="${total ? Math.min(100, count / total * 100) : 0}" height="5"></rect>
    </svg>
    <small>${detail}</small>
  </button>`;
}

function diagnostics(view: ProjectReview) {
  const { project, pending, covered, available, recalled, attempted, draft } = view;
  const entries = project.evidence.length;
  return html`<section class="rs-panel rs-brief-check">
    <div class="rs-heading-row"><h3>Review the project</h3>
      <button class="rs-link" data-check-map>${entries ? 'Claim map' : 'Add evidence'} ${icon('arrow_right', 15)}</button></div>
    <div class="rs-brief-metrics">
      ${metric('Source checks', entries - pending.length, entries, 'unchecked', 'review', 'Entries marked checked')}
      ${metric('Paper coverage', covered, available, 'empty', 'book', 'Available project papers with evidence')}
      ${metric('Recall', recalled, entries, 'practice', 'cards', `${attempted} attempted · self-rated`)}
      ${metric('Draft words', draft.words, project.wordTarget, 'writing', 'ink',
        draft.issues.length ? `${plural(draft.issues.length, 'citation')} to check` : 'Words toward your target')}
    </div>
    <small>These counts describe your work. Study quality and relevance require your judgment.</small>
    ${view.samples > 0 && html`<p class="rs-brief-warning">${plural(view.samples, 'sample paper')} linked to this project.</p>`}
    ${view.missing.length > 0 && html`<button class="rs-link" data-metric="missing">Review ${plural(view.missing.length, 'unavailable source')}</button>`}
  </section>`;
}

const PAGE_SIZE = 5;
function mountChecks(host: HTMLElement, studio: Studio, view: ProjectReview, state: PanelState) {
  const { pending, uncovered, unassigned, single, contested, missing } = view;
  const lenses: Record<Lens, [string, number, string]> = {
    unchecked: ['Needs checking', pending.length, 'Compare each entry with its source. Mark it checked only after you have verified it.'],
    empty: ['No evidence yet', uncovered.length, 'These project papers have no saved entries. Add a reading note or inspect their annotations.'],
    single: ['One source', single.length, 'Each claim below currently draws on one paper. A second setting or method may help you test it.'],
    opposing: ['Both sides', contested.length, 'Your entries include support and challenge. One paper can contribute both.'],
    unassigned: ['No claim', unassigned.length, 'These entries are not connected to a claim yet.'],
    missing: ['Unavailable', missing.length, 'These records are unavailable in this library. Restore the original record to follow its links.'],
  };
  const picker = host.querySelector<HTMLSelectElement>('[data-lens]')!;
  setHtml(picker, html`${Object.entries(lenses).map(([key, [name, n]]) =>
    html`<option value="${key}">${name} (${n})</option>`)}`);
  const list = host.querySelector<HTMLElement>('[data-check-list]')!;
  const inspect = (entry: Evidence, i: number) => {
    const doc = studio.byId.get(entry.docId);
    const available = doc && pdfSourceAvailable(doc, entry);
    const label = [STANCES[entry.stance], entry.kind, writingLocation(doc, entry.page, entry.locator)].filter(Boolean).join(' · ');
    return html`<article>
      <small>${label}</small><h4>${clipText(entry.claim || entry.text, 140)}</h4>
      ${entry.claim && html`<p>${clipText(entry.text, 240)}</p>`}
      ${available ? html`<div>${paperButton(doc, entry.page)} ${sampleTag(doc.id)}</div>`
        : html`<small>${entry.title} · ${doc ? pdfPageWarning(doc, entry) ?? 'Original PDF unavailable' : 'Unavailable source'}</small>`}
      <button class="rs-button" data-entry="${i}">${entry.claim ? 'Review entry' : 'Assign a claim'}</button>
    </article>`;
  };
  const paper = (doc: DocRecord, i: number) => html`<article>
    <div>${paperButton(doc)} ${sampleTag(doc.id)}</div>
    <div class="rs-actions"><button class="rs-button" data-open-paper="${i}">Inspect paper</button>
      <button class="rs-link" data-new-entry="${i}">Add reading note</button></div>
  </article>`;
  const claim = (row: ClaimRow, i: number) => html`<article>
    <small>${plural(row.byPaper.size, 'paper')} · ${plural(row.entries.length, 'entry', 'entries')}</small>
    <h4>${row.claim}</h4>
    <p>${mapQuestion(row)}</p>
    <div class="rs-actions"><button class="rs-button" data-test="${i}">Explore a test</button>
      <button class="rs-link" data-claim-map="${i}">Inspect claim</button></div>
  </article>`;
  function render(lens: Lens, offset: number, focus = false) {
    state.selected = lens;
    picker.value = lens;
    const [, n, hint] = lenses[lens];
    state.page = Math.max(0, Math.min(offset, Math.ceil(n / PAGE_SIZE) - 1));
    const start = state.page * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, n);
    const entries = lens === 'unchecked' ? pending : unassigned;
    const claims = lens === 'single' ? single : contested;
    const cards: SafeHtml[] = [];
    for (let i = start; i < end; i++) {
      switch (lens) {
        case 'unchecked': case 'unassigned': cards.push(inspect(entries[i], i)); break;
        case 'empty': cards.push(paper(studio.byId.get(uncovered[i])!, i)); break;
        case 'single': case 'opposing': cards.push(claim(claims[i], i)); break;
        case 'missing': cards.push(html`<article>
          <h4>${view.recordedTitles.get(missing[i]) || 'Unavailable record'}</h4>
          <small>Library record ID · ${missing[i]}</small>
        </article>`); break;
      }
    }
    const hasProject = !!(view.project.paperIds.length || view.project.evidence.length);
    setHtml(list, html`<p role="status">${n ? hint : 'No items in this view.'}</p>
      ${cards}
      ${!n && html`<div class="rs-actions">
        <button class="rs-link" data-browse>${hasProject ? 'Browse papers' : 'Choose your first paper'} ${icon('arrow_right', 14)}</button>
        ${hasProject && html`<button class="rs-link" data-evidence>View evidence</button>`}
      </div>`}
      ${n > PAGE_SIZE && html`<div class="rs-actions">
        <button class="rs-button" data-previous ${!start && html`disabled`}>Previous</button>
        <span>${start + 1}–${end} of ${n}</span>
        <button class="rs-button" data-next ${end >= n && html`disabled`}>Next</button>
      </div>`}`);
    wirePaperButtons(list, studio);
    list.onclick = handle;
    function handle(event: Event) {
      const button = (event.target as Element).closest('button');
      if (!button || button.hasAttribute('data-rs-open') || !canFollowStep(studio, view.project, '[data-lens]')) return;
      const data = button.dataset;
      if (data.previous !== undefined) render(lens, state.page - 1, true);
      else if (data.next !== undefined) render(lens, state.page + 1, true);
      else if (data.browse !== undefined) studio.navigate('papers', undefined, 'choose');
      else if (data.evidence !== undefined) studio.navigate('evidence');
      else if (data.entry) studio.capture(undefined, entries[Number(data.entry)]);
      else if (data.openPaper) studio.navigate('papers', uncovered[Number(data.openPaper)], 'project');
      else if (data.newEntry) studio.capture({ docId: uncovered[Number(data.newEntry)], text: '', kind: 'Reading note' });
      else if (data.test) {
        const row = claims[Number(data.test)];
        studio.idea({ prompt: `${row.claim}\n\n${mapQuestion(row)}`, paperIds: [...row.byPaper.keys()].filter((id) => studio.byId.has(id)) });
      } else if (data.claimMap) openClaimMap(studio, claims[Number(data.claimMap)].claim);
    }
    if (focus) {
      picker.focus({ preventScroll: true });
      picker.scrollIntoView({ block: 'start' });
    }
  }
  picker.addEventListener('change', () => render(picker.value as Lens, 0));
  render(state.selected, state.page);
  return (lens: Lens) => render(lens, 0, true);
}

// One listener for the window. Detached previews and their private contents
// are collectible as soon as the user leaves this section.
const exportChecks = new WeakMap<Element, () => void>();
let watching = false;

function watchExport(panel: Element, check: () => void) {
  exportChecks.set(panel, check);
  if (watching) return;
  watching = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== PROJECTS_KEY && event.key !== null) return;
    document.querySelectorAll('.rs-brief-export').forEach((el) => exportChecks.get(el)?.());
  });
}

/** A Notes insert can wait behind other vault writes. Keep the exact preview
 * and frozen source versions through the final synchronous insertion. */
export function verifyBriefPreview(sources: VerifyDraft, visible: () => boolean, current: () => boolean,
  invalidate: () => void): VerifyDraft {
  return async (commit) => {
    if (!visible()) return false;
    let accepted = false;
    const ok = await sources(() => {
      if (!visible() || !current()) return false;
      accepted = true;
      return commit();
    });
    // A failed insert can be retried. Never clear a newer selection.
    if (!accepted && visible()) invalidate();
    return ok;
  };
}

function mountExport(host: HTMLElement, studio: Studio, verified: ResearchProject | null) {
  const { options } = studio;
  const latest = () => verifiedProject(options.libraryId, studio.project);
  // An export is a new read, even when the Review pane has been open for hours.
  const project = verified ?? studio.project;
  const review = reviewProject(project, options.docs, options.libraryId);
  const verify = options.sourceVerifier(new Map([...review.linked].map((id) => [id, review.byId.get(id)])));
  const withDraft = project.draft.trim() && !studio.hasPendingDraft();
  setHtml(host, html`<div class="rs-brief-export">
    <section class="rs-panel rs-brief-controls">
      <h3>Choose what to share</h3>
      <p>The title, research question and written sections are included. Check the preview for personal or sensitive details.</p>
      <label>Evidence
        <select data-depth>
          <option value="summary">Claims and source locations</option>
          <option value="linked">Only linked entries with interpretations</option>
          <option value="checked">Checked entries with interpretations</option>
          <option value="all">All entries with interpretations</option>
          <option value="none">Omit evidence</option>
        </select>
      </label>
      <label>Source list
        <select data-refs>
          <option value="included">Only sources linked from included sections</option>
          <option value="project">Linked sources and all project papers</option>
          <option value="none">Omit source list</option>
        </select>
      </label>
      <label class="rs-check"><input type="checkbox" data-include="ideas" ${!project.ideas.length && html`disabled`}> Ideas and tests, including parked ideas</label>
      <label class="rs-check"><input type="checkbox" data-include="practice" ${!project.evidence.length && html`disabled`}> Practice totals without personal answers</label>
      <label class="rs-check"><input type="checkbox" data-include="draft" ${!withDraft && html`disabled`}> Saved draft as plain text</label>
      ${studio.hasPendingDraft() && html`<small>Save or recover the draft in Writing before including it.</small>`}
      <label class="rs-check"><input type="checkbox" data-include="links"> Local Folio links with library and paper IDs</label>
      <small>Turn on links for your own Notes vault. Other readers need the same library to use them.</small>
    </section>
    <section class="rs-panel rs-brief-preview">
      <div class="rs-heading-row"><h3>Export preview</h3>
        <div class="rs-view-pick" role="group" aria-label="Preview format">
          <button class="rs-button" data-format="markdown" aria-pressed="true">Markdown</button>
          <button class="rs-button" data-format="refs" aria-pressed="false">CSL-JSON</button>
        </div>
      </div>
      <div data-show-urls hidden>
        <label class="rs-check"><input type="checkbox" data-include-urls> Include article URLs without queries or fragments</label>
      </div>
      <p data-export-status role="status"></p>
      <textarea aria-label="Export preview" data-output readonly spellcheck="false"></textarea>
      <p class="rs-muted" data-privacy></p>
      <div class="rs-actions">
        <button class="rs-button is-primary" data-download>${icon('export', 15)} <span>Save Markdown</span></button>
        <button class="rs-button" data-copy>${icon('copy', 15)} Copy</button>
        <button class="rs-button" data-note>${icon('notes', 15)} Save to Notes</button>
      </div>
      <div role="alert" data-rs-error class="rs-error" hidden></div>
      <button type="button" class="rs-button" data-reload-brief hidden>Review latest version</button>
    </section>
  </div>`);
  const settings = { ...DEFAULT_BRIEF_EXPORT };
  const status = host.querySelector<HTMLElement>('[data-export-status]')!;
  const privacy = host.querySelector<HTMLElement>('[data-privacy]')!;
  const output = host.querySelector<HTMLTextAreaElement>('[data-output]')!;
  const save = host.querySelector<HTMLButtonElement>('[data-download]')!;
  const copy = host.querySelector<HTMLButtonElement>('[data-copy]')!;
  const note = host.querySelector<HTMLButtonElement>('[data-note]')!;
  const depth = host.querySelector<HTMLSelectElement>('[data-depth]')!;
  const refs = host.querySelector<HTMLSelectElement>('[data-refs]')!;
  const formats = host.querySelectorAll<HTMLButtonElement>('[data-format]');
  const urls = host.querySelector<HTMLInputElement>('[data-include-urls]')!;
  const urlField = host.querySelector<HTMLElement>('[data-show-urls]')!;
  let csl = false;
  const filename = project.title.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 90).trim() || 'Project';
  const panel = host.querySelector<HTMLElement>('.rs-brief-export')!;
  const reload = host.querySelector<HTMLButtonElement>('[data-reload-brief]')!;
  const snapshot = JSON.stringify(project);
  const current = () => !!verified && panel.isConnected && options.isCurrent() && project.id === studio.project.id
    && snapshot === JSON.stringify(latest());
  let stale = false;
  let generation = 0;
  const invalidate = () => {
    if (!panel.isConnected || stale) return;
    stale = true;
    generation++;
    output.value = status.textContent = privacy.textContent = '';
    for (const control of panel.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('button, select, input')) control.disabled = true;
    reload.disabled = reload.hidden = false;
    formError(host, verified
      ? 'This project or one of its sources changed or could not be verified. Review the latest version before exporting.'
      : 'Could not read the saved project. Check your library and reopen Folio before exporting.');
  };
  reload.addEventListener('click', async () => {
    if (!options.isCurrent()) return options.onRefresh();
    reload.disabled = true;
    await options.refreshSources();
    if (panel.isConnected && options.isCurrent()) studio.refresh('[data-brief-view=review]');
    else if (panel.isConnected) options.onRefresh();
    else if (document.activeElement === document.body) {
      document.querySelector<HTMLButtonElement>('.rs-root [data-brief-view=review]')?.focus();
    }
  });
  watchExport(panel, () => { if (!current()) invalidate(); });
  let prepared = false;
  const update = () => {
    if (stale || !current()) return invalidate();
    if (!prepared) return;
    generation++;
    settings.evidence = depth.value as BriefExport['evidence'];
    settings.references = refs.value as BriefExport['references'];
    for (const box of host.querySelectorAll<HTMLInputElement>('[data-include]')) {
      settings[box.dataset.include as 'links' | 'draft' | 'ideas' | 'practice'] = box.checked && !box.disabled;
    }
    formats.forEach((button) => button.setAttribute('aria-pressed', String(csl === (button.dataset.format === 'refs'))));
    note.hidden = csl;
    urlField.hidden = !csl;
    save.querySelector('span')!.textContent = csl ? 'Save CSL-JSON' : 'Save Markdown';
    host.querySelector<HTMLElement>('[data-rs-error]')!.hidden = true;
    output.value = '';
    privacy.textContent = '';
    status.textContent = '';
    save.disabled = copy.disabled = note.disabled = true;
    try {
      const result = projectMarkdown(review, settings, options.libraryId);
      if (csl) {
        const items = referenceItems(result.refs, urls.checked, options.getExtra);
        const omitted = result.refs.length - items.length;
        status.textContent = `${plural(items.length, 'reference')}${omitted ? ` · ${omitted} omitted` : ''}`;
        privacy.textContent = items.length || result.refs.length
          ? 'IDs match the source numbers in your brief. Sample and unavailable records are excluded.'
            + (urls.checked ? ' Check the URLs for private library or proxy information before sharing.' : ' Article URLs are excluded.')
          : 'Include evidence or choose all project papers to export a source list.';
        if (items.length) output.value = JSON.stringify(items, null, 2);
      } else {
        status.textContent = `${plural(result.entries, 'evidence entry', 'evidence entries')} · ${plural(result.refs.length, 'listed source')}`;
        privacy.textContent = settings.links ? 'Includes private links to this library.' : 'Folio adds no local library links. Check any links in your own text.';
        output.value = result.markdown;
      }
      save.disabled = copy.disabled = note.disabled = !output.value;
    } catch {
      formError(host, 'Could not prepare this export. Check the selected source metadata and try again.');
    }
  };
  host.querySelector('.rs-brief-controls')!.addEventListener('change', update);
  urls.addEventListener('change', update);
  for (const button of formats) button.addEventListener('click', () => {
    csl = button.dataset.format === 'refs';
    update();
  });
  // Recheck inside the project writer's exclusive transaction. A storage
  // event can arrive after the click in another window. A changed selection
  // or a detached preview must never deliver the old (or new) text by mistake.
  let delivering = false;
  const deliver = async (button: HTMLButtonElement, action: (guard: VerifyDraft) => void | Promise<void>) => {
    if (!output.value || stale || delivering) return;
    const version = generation;
    const visible = () => panel.isConnected && version === generation && !stale;
    const guard = verifyBriefPreview(verify, visible, current, invalidate);
    delivering = true;
    button.setAttribute('aria-busy', 'true');
    try {
      if (!await projectWrite(current, false)) {
        if (visible()) invalidate();
        return;
      }
      // Never hold the catalog read transaction while waiting for Notes.
      let pending: void | Promise<void> = undefined;
      await guard(() => {
        pending = action(guard);
        return true;
      });
      await pending;
    } finally {
      delivering = false;
      button.removeAttribute('aria-busy');
    }
  };
  save.addEventListener('click', () => void deliver(save, () => {
    try {
      downloadBlobFile(`${filename}-brief.${csl ? 'csl.json' : 'md'}`, output.value, csl ? 'application/json' : 'text/markdown;charset=utf-8');
    } catch {
      formError(host, 'The file could not be saved. Copy the preview instead.');
    }
  }));
  copy.addEventListener('click', () => void deliver(copy, async () => {
    await copyTextReporting(output.value, csl ? 'Copied the references.' : 'Copied the brief.', options.onToast);
  }));
  note.addEventListener('click', () => void deliver(note, (guard) => {
    if (!csl) return options.onNote(`${project.title} — Brief`, output.value, undefined, undefined, undefined, guard);
  }));
  save.disabled = copy.disabled = note.disabled = true;
  if (!current()) return invalidate();
  status.textContent = 'Checking sources…';
  void verify(() => {
    if (!current() || stale) return false;
    prepared = true;
    update();
    return true;
  }).then((valid) => { if (!valid) invalidate(); });
}

export function mountBrief(host: HTMLElement, studio: Studio, start?: 'export' | 'decision' | 'missing') {
  const review = reviewProject(studio.project, studio.options.docs, studio.options.libraryId);
  const key = JSON.stringify([studio.options.libraryId, studio.project.id]);
  const selected = review.pending.length ? 'unchecked' : review.uncovered.length ? 'empty'
    : review.unassigned.length ? 'unassigned' : review.single.length ? 'single' : review.contested.length ? 'opposing'
      : review.missing.length ? 'missing' : 'unchecked';
  const state: PanelState = start === 'missing' ? { key, page: 0, selected: 'missing' }
    : last?.key === key ? last : { key, page: 0, selected };
  last = state;
  setHtml(host, html`<div class="rs-brief">
    <header class="rs-heading-row"><h2>Project brief</h2>
      <div class="rs-view-pick" role="group" aria-label="Brief view">
        <button class="rs-button" data-brief-view="review" aria-pressed="true">${icon('review', 16)} Review</button>
        <button class="rs-button" data-brief-view="export" aria-pressed="false">${icon('export', 16)} Export</button>
      </div>
    </header>
    <div data-brief-body></div>
  </div>`);
  const body = host.querySelector<HTMLElement>('[data-brief-body]')!;
  function renderReview() {
    setHtml(body, html`<div class="rs-brief-workspace">
      ${summary(studio)}
      <div class="rs-brief-side">
        ${diagnostics(review)}
        <section class="rs-panel rs-brief-follow">
          <div class="rs-heading-row"><h3>Follow up</h3><select data-lens aria-label="Review filter"></select></div>
          <div data-check-list></div>
        </section>
      </div>
    </div>`);
    const select = mountChecks(body, studio, review, state);
    body.querySelectorAll<HTMLButtonElement>('[data-link-point]').forEach((button) =>
      button.addEventListener('click', () => {
        if (canFollowStep(studio, review.project, '[data-edit-brief]')) linkBriefEvidence(studio, button.dataset.linkPoint as BriefField);
      }));
    body.querySelectorAll<HTMLButtonElement>('[data-point-entry]').forEach((button) =>
      button.addEventListener('click', () => {
        const entry = studio.project.evidence.find((e) => e.id === button.dataset.pointEntry);
        if (entry) studio.capture(undefined, entry);
      }));
    const edit = (field?: BriefField) => {
      if (canFollowStep(studio, review.project, '[data-edit-brief]')) editBrief(studio, field);
    };
    body.querySelector('[data-edit-brief]')!.addEventListener('click', () => edit());
    body.querySelector('[data-question]')?.addEventListener('click', studio.editProject);
    body.querySelectorAll<HTMLButtonElement>('[data-edit-point]').forEach((button) => button.addEventListener('click',
      () => edit(button.dataset.editPoint as BriefField)));
    body.querySelector('[data-test-task]')?.addEventListener('click', () => studio.addTask(studio.project.brief!.nextStep));
    body.querySelector('[data-test-idea]')?.addEventListener('click', () =>
      studio.idea({ prompt: studio.project.question, text: studio.project.brief!.nextStep }));
    body.querySelector('[data-check-map]')!.addEventListener('click', () => openClaimMap(studio));
    body.querySelectorAll<HTMLButtonElement>('[data-metric]').forEach((button) => button.addEventListener('click', () => {
      if (!canFollowStep(studio, review.project, '[data-lens]')) return;
      const metric = button.dataset.metric;
      if (metric === 'practice' || metric === 'writing') studio.navigate(metric);
      else select(metric as Lens);
    }));
    return select;
  }
  const modes = host.querySelectorAll<HTMLButtonElement>('[data-brief-view]');
  for (const button of modes) button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    // Export reads the latest version of this project, including fresh checks.
    // A different project must never supply its preview to this brief.
    const live = verifiedProject(studio.options.libraryId, studio.project);
    if (live && live.id !== studio.project.id) {
      studio.refresh('[data-brief-view=review]');
      return;
    }
    for (const b of modes) b.setAttribute('aria-pressed', String(button === b));
    if (button.dataset.briefView === 'export') mountExport(body, studio, live);
    else renderReview();
  });
  if (start === 'export') {
    const button = host.querySelector<HTMLButtonElement>('[data-brief-view="export"]')!;
    button.click();
  } else {
    const select = renderReview();
    if (start === 'missing') select('missing');
    if (start === 'decision') {
      body.querySelector<HTMLButtonElement>('[data-edit-brief]')?.focus({ preventScroll: true });
      editBrief(studio, 'context', 'decision');
    }
  }
}

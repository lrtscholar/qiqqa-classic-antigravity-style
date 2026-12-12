import { isChapterSource } from './source_metadata';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { newId } from './new_id';
import { openStudioModal } from './ui_modal';
import { localYmd } from './date_local';
import { loadHomeHubState, persistHomeChanges } from './qiqqa_start_hub_state';
import { scheduleTodoSync } from './home_todo_sync_wiring';
import { isSampleDoc } from './sample_library';
import {
  STANCES, addProject, createResearchProject, researchLibrary, saveEvidencePatch, saveResearchLayout,
  selectProject, type Evidence, type ResearchLayout, type Source, type Stance,
} from './research_project';
import { projectWrite } from './research_store_lock';
import { clipText, formError, paperTitle, type Studio } from './research_shared';

interface FormOptions {
  title: string;
  body: SafeHtml;
  save: string;
  render?: (form: HTMLFormElement, close: () => void) => void;
  submit: (data: FormData, form: HTMLFormElement) => boolean | Promise<boolean>;
  afterSave?: () => void;
  onClose?: () => void;
}

export function studioForm(studio: Studio, opts: FormOptions): void {
  openStudioModal({
    id: 'rs-editor', title: opts.title, width: '570px', onClose: opts.onClose,
    render: (body, modal) => {
      body.classList.add('rs-scope', 'rs-dialog');
      body.dataset.accent = studio.layout.accent;
      body.dataset.typeSize = studio.layout.typeSize;
      setHtml(body, html`<form class="rs-form">
        ${opts.body}
        <p data-rs-error role="alert" class="rs-error" hidden></p>
        <div class="rs-actions rs-form-actions">
          <button type="button" class="rs-button" data-cancel>Cancel</button>
          <button type="submit" class="rs-button is-primary">${opts.save}</button>
        </div>
      </form>`);
      const form = body.querySelector('form')!;
      form.querySelector('[data-cancel]')!.addEventListener('click', modal.close);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!studio.options.isCurrent()) return formError(form, 'The library changed. Close this form and reopen it in the correct library.');
        if (form.getAttribute('aria-busy') === 'true') return;
        form.setAttribute('aria-busy', 'true');
        const saved = await opts.submit(new FormData(form), form);
        form.removeAttribute('aria-busy');
        if (!saved || !form.isConnected) return;
        modal.close();
        opts.afterSave?.();
      });
      opts.render?.(form, modal.close);
    },
  });
}

export function field(data: FormData, name: string): string {
  return String(data.get(name) ?? '').trim();
}

export function projectEditor(studio: Studio, create = false, suggestion = ''): void {
  const { project, options } = studio;
  const lib = researchLibrary(options.libraryId);
  const archived = lib.projects.filter((p) => p.archived);
  const mayArchive = lib.projects.length - archived.length > 1;
  const title = create ? '' : project.title;
  const question = create ? suggestion : project.question;
  studioForm(studio, {
    title: create ? 'New research project' : 'Project details', save: create ? 'Create project' : 'Save project',
    body: html`
      <label>Project name<input name="title" required maxlength="120" value="${title}" placeholder="A short working title"></label>
      <label>Research question<textarea name="question" rows="3" maxlength="2000" placeholder="What do you want to explain?">${question}</textarea></label>
      <label>Draft word target<input type="number" min="1" max="1000000" step="1" name="target" required value="${create ? 1500 : project.wordTarget}"></label>
      ${!create && mayArchive && html`<div class="rs-form-row"><span>Keep all project work in the archive.</span>
        <button type="button" data-archive class="rs-button">Archive project</button></div>`}
      ${!create && archived.length > 0 && html`<details><summary>Archived projects (${archived.length})</summary>
        ${archived.map((p) => html`<div class="rs-form-row"><span>${p.title}</span>
          <button type="button" class="rs-button" data-restore="${p.id}">Restore and open</button></div>`)}</details>`}
    `,
    render: (form, close) => {
      const change = async (id: string, archive: boolean) => {
        if (!options.isCurrent()) return formError(form, 'The library changed. Reopen Research Studio.');
        if (archive && studio.hasPendingDraft()) return formError(form, 'Save the pending draft in Writing before archiving this project.');
        if (!await projectWrite(() => selectProject(options.libraryId, id, archive), false)) return formError(form, 'Could not update the project archive.');
        close();
        studio.navigate('overview');
      };
      form.querySelector('[data-archive]')?.addEventListener('click', () => change(project.id, true));
      form.querySelectorAll<HTMLButtonElement>('[data-restore]').forEach((b) =>
        b.addEventListener('click', () => change(b.dataset.restore!, false)));
    },
    submit: async (data, form) => {
      const nextTitle = field(data, 'title');
      if (!nextTitle) {
        formError(form, 'Give the project a name.');
        return false;
      }
      const nextQuestion = field(data, 'question');
      const wordTarget = Number(field(data, 'target'));
      const ok = create
        ? await projectWrite(() => addProject(options.libraryId, { ...createResearchProject(nextTitle, nextQuestion), wordTarget }), false)
        : await studio.save({ title: nextTitle, question: nextQuestion, wordTarget });
      if (!ok) formError(form, 'Could not save these details. Your edits are still here.');
      return ok;
    },
    afterSave: () => create ? studio.navigate('overview') : studio.refresh(),
  });
}

export function layoutEditor(studio: Studio, root: HTMLElement): void {
  const { layout } = studio;
  const original = { ...layout };
  const preferences = (data: FormData): ResearchLayout => ({
    home: data.has('home'), showTasks: data.has('showTasks'), showChart: data.has('showChart'), compact: data.has('compact'),
    navigation: field(data, 'navigation') as ResearchLayout['navigation'], typeSize: field(data, 'typeSize') as ResearchLayout['typeSize'],
    accent: field(data, 'accent') as ResearchLayout['accent'], layout: field(data, 'layout') as ResearchLayout['layout'],
  });
  const preview = (next: ResearchLayout) => {
    root.dataset.accent = next.accent;
    root.dataset.navigation = next.navigation;
    root.dataset.typeSize = next.typeSize;
    root.dataset.compact = String(next.compact);
    const dashboard = root.querySelector<HTMLElement>('[data-arrangement]');
    if (dashboard) dashboard.dataset.arrangement = next.layout;
  };
  const choice = (name: 'layout' | 'accent' | 'navigation' | 'typeSize', key: string, label: string) => html`
    <label class="rs-choice" data-tone="${key}">
      <input type="radio" name="${name}" value="${key}" ${layout[name] === key ? 'checked' : ''}>
      ${name === 'accent' && html`<span class="rs-swatch" aria-hidden="true"></span>`}
      ${name === 'navigation' && html`<span aria-hidden="true" class="rs-nav-sample"></span>`}${label}
    </label>`;
  studioForm(studio, {
    title: 'Customize Research Studio', save: 'Apply layout',
    body: html`<fieldset><legend>Navigation</legend><div class="rs-choice-row">
      ${choice('navigation', 'tabs', 'Top tabs')}${choice('navigation', 'sidebar', 'Left sidebar')}
    </div><small>The sidebar switches to tabs in narrow windows.</small></fieldset>
    <fieldset><legend>Dashboard layout</legend><div class="rs-choice-row">
      ${choice('layout', 'balanced', 'Balanced')}${choice('layout', 'reading', 'Library first')}${choice('layout', 'focus', 'Focus first')}
    </div></fieldset>
    <fieldset><legend>Studio color</legend><div class="rs-choice-row">
      ${choice('accent', 'spruce', 'Spruce')}${choice('accent', 'blue', 'Ink blue')}
      ${choice('accent', 'plum', 'Mulberry')}${choice('accent', 'clay', 'Clay')}
      ${choice('accent', 'ocean', 'Deep ocean')}
    </div></fieldset>
    <fieldset><legend>Text size</legend><div class="rs-choice-row">
      ${choice('typeSize', 'standard', 'Standard')}${choice('typeSize', 'large', 'Large')}
    </div></fieldset>
    <label class="rs-check"><input name="compact" type="checkbox" ${layout.compact ? 'checked' : ''}> Use compact spacing</label>
    <label class="rs-check"><input name="showChart" type="checkbox" ${layout.showChart ? 'checked' : ''}> Show the library chart</label>
    <label class="rs-check"><input name="showTasks" type="checkbox" ${layout.showTasks ? 'checked' : ''}> Show Home tasks</label>
    <label class="rs-check"><input name="home" type="checkbox" ${layout.home ? 'checked' : ''}> Open Research Studio when Folio starts</label>`,
    render: (form) => {
      form.addEventListener('change', () => {
        const next = preferences(new FormData(form));
        const dialog = form.closest<HTMLElement>('.rs-dialog');
        if (dialog) dialog.dataset.accent = next.accent;
        preview(next);
      });
    },
    submit: (data, form) => {
      const next = preferences(data);
      if (!saveResearchLayout(next)) {
        formError(form, 'Could not save the layout.');
        return false;
      }
      Object.assign(layout, next);
      return true;
    },
    onClose: () => preview(layout),
    // Preserve the current passage, draft selection, filters and practice response.
    afterSave: () => {
      if (root.dataset.section === 'overview' && (original.showChart !== layout.showChart || original.showTasks !== layout.showTasks)) {
        studio.refresh();
        document.querySelector<HTMLButtonElement>('.rs-root [data-customize]')?.focus({ preventScroll: true });
      }
    },
  });
}

export function evidenceEditor(studio: Studio, source?: Source, existing?: Evidence, claim?: string): void {
  const { project, byId } = studio;
  const input = existing ?? source;
  const knownDoc = input ? byId.get(input.docId) : undefined;
  if (!existing && !knownDoc && !byId.size) {
    studio.options.onToast('Open a library with papers to add evidence.');
    studio.navigate('papers');
    return;
  }
  const claims = [...new Set(project.evidence.map((e) => e.claim).filter(Boolean))];
  const fixedText = !!input?.text && !/^(sample · )?reading note$/i.test(input.kind);
  const fixedPage = fixedText && !!input?.page;
  const choices = studio.paperDocs.length ? studio.paperDocs : studio.options.docs;
  const title = knownDoc ? paperTitle(knownDoc) : existing?.title;
  const kind = input?.kind || 'Reading note';
  studioForm(studio, {
    title: existing ? 'Edit evidence' : 'Add evidence', save: existing ? 'Save changes' : 'Save evidence',
    body: html`
      ${title ? html`<div class="rs-source-strip">${icon('book', 18)}<div><strong>${title}</strong><small>${kind}</small></div></div>`
        : html`<label>Find a paper<input type="search" id="rs-evidence-search" placeholder="Search by title, author or citation key"></label>
          <label>Source paper<select required name="paper"></select></label>
          <small data-source-count></small>`}
      <label>${fixedText ? 'Source material' : 'Reading note'}<textarea name="text" rows="4" required ${fixedText ? 'readonly' : ''}
        placeholder="What did you find in this paper?">${input?.text ?? ''}</textarea></label>
      <div class="rs-form-grid">
        <label><span data-locator>${isChapterSource(knownDoc) || existing?.locator === 'chapter' ? 'Chapter' : 'Page'} (optional)</span><input type="number" name="page" min="1" max="10000000" step="1" ${fixedPage ? 'readonly' : ''} value="${input?.page}"></label>
        <label>Role in argument<select name="stance">
          ${Object.entries(STANCES).map(([key, label]) => html`<option value="${key}" ${(existing?.stance ?? 'context') === key ? 'selected' : ''}>${label}</option>`)}
        </select></label>
      </div>
      <label>Claim to examine<input name="claim" list="rs-claim-options" value="${existing?.claim ?? claim ?? ''}" placeholder="Choose an existing claim or write a new one"></label>
      <datalist id="rs-claim-options">${claims.map((c) => html`<option value="${c}"></option>`)}</datalist>
      <label>My interpretation<textarea name="interpretation" rows="3" placeholder="Why does this matter? What limits the finding?">${existing?.interpretation ?? ''}</textarea></label>
      <label class="rs-check"><input type="checkbox" name="checked" ${existing?.checked ? 'checked' : ''}> I checked this against the source</label>`,
    render: (form) => {
      if (title) return;
      const select = form.querySelector<HTMLSelectElement>('[name=paper]')!;
      const search = form.querySelector<HTMLInputElement>('#rs-evidence-search')!;
      const updateLocator = () => {
        form.querySelector('[data-locator]')!.textContent = isChapterSource(byId.get(select.value)) ? 'Chapter (optional)' : 'Page (optional)';
      };
      select.addEventListener('change', updateLocator);
      const filter = () => {
        const term = search.value.trim().toLocaleLowerCase();
        const results = term ? studio.options.docs.filter((doc) =>
          `${doc.title} ${doc.authors_display} @${doc.citekey}`.toLocaleLowerCase().includes(term)) : choices;
        setHtml(select, html`<option value="">Choose a paper</option>${results.slice(0, 80).map((doc) =>
          html`<option value="${doc.id}">${paperTitle(doc)}${doc.year ? ` (${doc.year})` : ''}${isSampleDoc(doc.id) ? ' · Sample' : ''}</option>`)}`);
        updateLocator();
        form.querySelector('[data-source-count]')!.textContent = !results.length ? 'No matching papers.'
          : results.length > 80 ? `Showing 80 of ${results.length}. Refine your search to find more.`
            : !term && studio.paperDocs.length ? 'Project papers. Search to include the whole library.' : '';
      };
      search.addEventListener('input', filter);
      filter();
    },
    submit: async (data, form) => {
      const docId = input?.docId ?? field(data, 'paper');
      const doc = byId.get(docId);
      const text = fixedText ? input!.text : field(data, 'text');
      if (!text.trim() || (!doc && !existing)) {
        formError(form, 'Choose a paper and add a reading note.');
        return false;
      }
      const page = Number(field(data, 'page')) || undefined;
      const cleanKind = doc && isSampleDoc(doc.id) && !/^sample\b/i.test(kind) ? `Sample · ${kind}` : kind;
      const entry: Evidence = {
        id: existing?.id ?? newId('evidence'), docId, title: doc ? paperTitle(doc) : existing!.title, text,
        kind: cleanKind, page, locator: doc ? (isChapterSource(doc) ? 'chapter' : 'page') : existing?.locator,
        claim: field(data, 'claim'), interpretation: field(data, 'interpretation'),
        stance: field(data, 'stance') as Stance, checked: data.has('checked'),
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      if (!await studio.save(saveEvidencePatch(project, entry))) {
        formError(form, 'Could not save this evidence. Your changes are still here.');
        return false;
      }
      return true;
    },
    afterSave: () => {
      studio.options.onToast(existing ? 'Updated the evidence.' : 'Saved the evidence with its source.');
      studio.refresh();
    },
  });
}

export function taskEditor(studio: Studio, text: string, docIds: string[] = []): void {
  const docs = docIds.map((id) => studio.byId.get(id)).filter((d) => !!d);
  const keys = [...new Set(docs.map((d) => d.citekey).filter(Boolean))].filter((key) =>
    studio.options.docs.filter((doc) => doc.citekey.toLowerCase() === key.toLowerCase()).length === 1);
  const titles = docs.map((doc) => clipText(paperTitle(doc), 75));
  studioForm(studio, {
    title: 'Add to Home tasks', save: 'Add task',
    body: html`<label>Next step<textarea required rows="3" name="task" placeholder="What will you do next?">${text}</textarea></label>
      ${titles.length > 0 && html`<small>${titles.join(' · ')}${keys.length < docs.length ? ' · Only unique citation keys can be linked.' : ''}</small>`}
      <div class="rs-form-grid">
        <label>Priority<select name="priority"><option value="medium">Medium</option><option value="high">High</option><option value="low">Low</option></select></label>
        <label>Due date (optional)<input name="due" type="date"></label>
      </div>`,
    submit: async (data, form) => {
      const entry = field(data, 'task');
      if (!entry) {
        formError(form, 'Enter a next step.');
        return false;
      }
      const hub = loadHomeHubState();
      const suffix = keys.filter((key) => !entry.includes(`@${key}`)).map((key) => `@${key}`).join(' ');
      hub.todos.unshift({
        id: newId('td'), text: [entry, suffix].filter(Boolean).join(' '), done: false,
        priority: field(data, 'priority') as 'high' | 'medium' | 'low', dueDate: field(data, 'due'),
        createdAt: localYmd(), milestone: projectMilestone(studio.project.title),
        linkedCitekeys: [...new Set([...keys, ...Array.from(entry.matchAll(/@([a-zA-Z0-9_-]+)/g), (m) => m[1])])],
      });
      const ok = await persistHomeChanges(hub);
      if (!ok) formError(form, 'Could not save this task.');
      return ok;
    },
    afterSave: () => {
      scheduleTodoSync();
      studio.options.onToast('Added to Home tasks.');
      studio.refresh();
    },
  });
}

function projectMilestone(title: string): string {
  return title === 'My research' ? 'Literature Review' : title;
}

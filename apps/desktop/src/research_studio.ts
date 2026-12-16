import { html, setHtml } from './html_util';
import { icon, type IconName } from './icons';
import { mountAtlas } from './research_atlas';
import type { AtlasFilter } from './research_atlas_core';
import { mountBrief } from './research_brief';
import { mountDashboard } from './research_dashboard';
import { evidenceEditor, layoutEditor, projectEditor, studioForm, taskEditor } from './research_dialogs';
import { mountEvidence } from './research_evidence';
import { openProjectGuide } from './research_guide';
import { ideaEditor, mountIdeas } from './research_ideas';
import { mountResearchPapers } from './research_papers';
import { mountPractice } from './research_practice';
import {
  activeProject, addProject, createResearchProject, loadResearchLayout, patchProject, projectPapers, researchLibrary, savedProjectMatches,
  sameProjectVersion, selectProject, verifiedLibrary, type ResearchLibrary, type ResearchSection,
} from './research_project';
import { canFollowStep, formError, paperTitle, plural, type ResearchStudioOptions, type ResearchTool, type Studio, type StudioStart } from './research_shared';
import { projectWrite } from './research_store_lock';
import { clearDraft, keepDraft, openDraftRecovery, pendingCount, pendingDraft } from './research_recovery';
import { bindCitations, citationScope } from './writing_bindings';
import { mountResearchWriting } from './research_writing';

const SECTIONS: [ResearchSection, IconName, string][] = [
  ['overview', 'home', 'Overview'], ['papers', 'book', 'Papers'], ['atlas', 'chart', 'Atlas'],
  ['across', 'expedition', 'Across disciplines'],
  ['evidence', 'quote', 'Evidence'], ['ideas', 'sparkles', 'Ideas'], ['writing', 'ink', 'Writing'], ['practice', 'cards', 'Practice'],
  ['brief', 'review', 'Brief'],
];

const SHORTCUTS: [ResearchTool, IconName, string][] = [
  ['commands', 'search', 'Find anything'], ['quick', 'plus', 'Quick capture'],
  ['library', 'library', 'Full library'], ['notes', 'notes', 'Notes vault'], ['journals', 'journal', 'Journal Radar'],
];

let lastAtlas: { key: string; filter: AtlasFilter } | undefined;

function refreshDraftNotice(host: HTMLElement) {
  const notice = host.closest('.rs-root')?.querySelector<HTMLButtonElement>('[data-unsaved]');
  if (!notice) return;
  const count = pendingCount();
  notice.hidden = !count;
  notice.textContent = `${plural(count, 'unsaved draft')}`;
}

function mountWriter(host: HTMLElement, studio: Studio, key: string) {
  const { project, options } = studio;
  const saved = pendingDraft(key);
  setHtml(host, html`<aside class="rs-pending" data-recovery hidden>
      <span>Unsaved draft in this window. Retry in the editor or preserve this version separately.</span>
      <button class="rs-button" data-clone>Save as a new project</button>
    </aside><div data-workspace></div>`);
  const recovery = host.querySelector<HTMLElement>('[data-recovery]')!;
  recovery.hidden = !saved;
  recovery.querySelector('[data-clone]')!.addEventListener('click', async () => {
    const entry = pendingDraft(key);
    if (!entry || !options.isCurrent()) return;
    const copy = createResearchProject(`${project.title.slice(0, 108)} (recovery)`);
    const ok = await projectWrite(() => pendingDraft(key) === entry && addProject(options.libraryId,
      { ...entry.base, ...entry.patch, id: copy.id, title: copy.title, archived: false }), false);
    if (!ok || pendingDraft(key) !== entry) {
      options.onToast('Could not create a recovery project. Download your draft before closing this window.');
      return;
    }
    clearDraft(key);
    studio.openProject(copy.id, 'writing');
  });
  let saving = Promise.resolve(true);
  async function withDraft(send: (verify: import('./research_shared').VerifyDraft) => void) {
    const pending = saving;
    if (!await pending || pending !== saving || pendingDraft(key) || !options.isCurrent()) {
      options.onToast('Save the latest draft before sending it.');
      return;
    }
    const expected = studio.project;
    const ids = new Set<string>();
    if (Array.isArray(expected.draftCaptured)) for (const span of expected.draftCaptured) {
      if (span?.source?.libraryId === options.libraryId) ids.add(span.source.docId);
    }
    // Older projects may not have stored citation IDs yet.
    for (const b of bindCitations(expected.draft, expected.draftCaptured, expected.draftBindings,
      citationScope(options.docs, options.libraryId)) ?? []) if (b.docId) ids.add(b.docId);
    const verify = options.sourceVerifier(new Map([...ids].map((id) => [id, studio.byId.get(id)])));
    send((commit) => verify(() => !pendingDraft(key) && options.isCurrent() &&
      savedProjectMatches(options.libraryId, expected) && commit()));
  }
  mountResearchWriting(host.querySelector<HTMLElement>('[data-workspace]')!, {
    libraryId: options.libraryId, projectId: key, title: project.title, question: project.question,
    draft: saved?.patch.draft ?? project.draft, wordTarget: saved?.patch.wordTarget ?? project.wordTarget,
    captured: saved ? saved.patch.draftCaptured : project.draftCaptured,
    bindings: saved ? saved.patch.draftBindings : project.draftBindings,
    docs: options.docs, paperIds: project.paperIds, evidence: project.evidence, savePending: !!saved,
    onSave: (draft, wordTarget, draftCaptured, draftBindings) => saving = (async () => {
      const patch = { draft, wordTarget, draftCaptured, draftBindings };
      const base = pendingDraft(key)?.base ?? studio.project;
      const current = options.isCurrent();
      keepDraft(key, base, patch);
      const saved = current && await projectWrite(() => {
        // Rapid typing can outrun a busy writer in another tab. Only the latest
        // edit gets to compare and write. The original conflict base is retained.
        if (pendingDraft(key)?.patch !== patch) return false;
        const result = patchProject(options.libraryId, base, patch);
        if (!result.ok) return false;
        clearDraft(key);
        studio.project = { ...studio.project, ...patch, updatedAt: result.project.updatedAt };
        return true;
      }, false);
      recovery.hidden = !pendingDraft(key);
      refreshDraftNotice(host);
      if (!saved && pendingDraft(key)?.patch === patch && !host.isConnected) {
        options.onToast('Your draft is unsaved. Reopen Writing to recover it.');
        options.onRefresh();
      }
      return saved;
    })(),
    onWriter: (text, spans, bindings) => void withDraft((verify) => options.onWriter(text, spans, bindings, verify)),
    onNote: (md, spans, bindings) => void withDraft((verify) =>
      options.onNote(`${project.title} — Draft`, md, 'draft', spans, bindings, verify)),
    onOpen: (id, page, quote, pdfId) => {
      if (!page) return options.onOpen(id);
      const verify = options.sourceVerifier(new Map([[id, studio.byId.get(id)]]));
      void verify(() => {
        if (!options.isCurrent()) return false;
        options.onOpen(id, page, quote, pdfId);
        return true;
      }).then((ok) => {
        if (!ok) options.onToast('The paper changed. Reopen Writing to check the original file before opening this page.');
      });
    },
    onEvidence: () => studio.navigate('evidence'),
    onIdeas: () => studio.navigate('ideas'), onToast: options.onToast,
  });
}

function confirmPapers(studio: Studio, incoming: string[]): void {
  const { project, byId } = studio;
  const present = new Set(project.paperIds);
  const ids = [...new Set(incoming)].filter((id) => byId.has(id) && !present.has(id));
  if (!ids.length) {
    studio.options.onToast(incoming.some((id) => byId.has(id)) ? 'These papers are already in this project.' : 'No matching papers in this library.');
    return;
  }
  studioForm(studio, {
    title: 'Add selected papers', save: 'Add to project',
    body: html`<p>Add ${plural(ids.length, 'paper')} to <strong>${project.title}</strong>?</p>
      <ul>${ids.slice(0, 5).map((id) => html`<li>${paperTitle(byId.get(id)!)}</li>`)}</ul>
      ${ids.length > 5 && html`<p>Plus ${plural(ids.length - 5, 'other paper')}.</p>`}
      <small>Your library and collections stay as they are.</small>`,
    submit: async (_data, form) => {
      const ok = await studio.save({ paperIds: projectPapers(project.paperIds, ids, true) });
      if (!ok) formError(form, 'Could not add these papers to the project.');
      return ok;
    },
    afterSave: () => {
      studio.options.onToast(`Added ${plural(ids.length, 'paper')} to ${project.title}.`);
      studio.refresh(undefined, 'saved')?.navigate('papers', ids[0], 'project');
    },
  });
}

export function showFocusPanel(host: HTMLElement) {
  const target = host.querySelector<HTMLElement>('[data-ff-goal]');
  if (target) {
    target.scrollIntoView({ block: 'nearest' });
    target.focus({ preventScroll: true });
  }
}

// A peer import can redraw the entire workspace without a navigation click,
// including just after a dialog closes. Keep only this window's project identity
// and any interrupted-save notice across that redraw.
type DisplayedProject = { libraryId: string; projectId: string; message?: string };
let displayed: DisplayedProject | undefined;
const PROJECT_CHANGED = 'The active project changed. Choose a project to continue.';

export function mountResearchStudio(container: HTMLElement, options: ResearchStudioOptions): void {
  const byId = new Map(options.docs.map((d) => [d.id, d]));
  const { libraryId } = options;
  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((d) => !!d);
  let section = options.section;
  let focusOnOpen = false;
  // Window-only. Closing the Studio always restores the previous dock layout.
  let expanded = false;
  function setSection(next: ResearchSection) {
    section = next;
    options.onNavigate(section);
  }
  function showChoice(lib: ResearchLibrary, choice: DisplayedProject, resume?: (next: ResearchLibrary) => void) {
    const message = choice.message ?? PROJECT_CHANGED;
    displayed = { ...choice, message };
    focusOnOpen = false;
    setSection('overview');
    const layout = loadResearchLayout();
    const visible = lib.projects.filter((p) => !p.archived);
    const selected = visible.find((p) => p.id === choice.projectId) ?? activeProject(lib);
    setHtml(container, html`<div class="rs-scope rs-root" data-accent="${layout.accent}" data-type-size="${layout.typeSize}">
      <div class="rs-scroll"><div class="rs-content">
        <form class="rs-empty rs-project-choice">
          <h2>Choose a project</h2>
          <p id="rs-project-change" role="status">${message}</p>
          <p class="rs-muted">Current project in ${options.libraryTitle} · ${activeProject(lib).title}</p>
          <label>Project to open
            <select data-project aria-describedby="rs-project-change">
              ${visible.map((p) => html`<option value="${p.id}" ${p.id === selected.id && html`selected`}>${p.title}</option>`)}
            </select>
          </label>
          <p role="alert" class="rs-error" data-rs-error hidden></p>
          <button class="rs-button is-primary" type="submit">Open project</button>
        </form>
      </div></div>
    </div>`);
    options.onToast(message);
    const form = container.querySelector<HTMLFormElement>('.rs-project-choice')!;
    const chooser = form.querySelector<HTMLSelectElement>('[data-project]')!;
    const open = form.querySelector<HTMLButtonElement>('button')!;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (open.disabled) return;
      const id = chooser.value;
      open.disabled = chooser.disabled = true;
      const next = await choose(id, form, lib);
      if (!form.isConnected) return;
      if (next?.activeId === id) {
        if (resume) resume(next);
        else render(next, undefined, true);
      } else {
        open.disabled = chooser.disabled = false;
        formError(form, 'Could not open this project. Check storage and the current project list.');
        chooser.focus();
      }
    });
    if (!document.getElementById('rs-guide')) chooser.focus();
  }
  async function choose(id: string, host: HTMLElement, shown: ResearchLibrary) {
    const current = () => options.isCurrent() && host.isConnected;
    const latest = () => verifiedLibrary(libraryId, activeProject(shown));
    const ok = await projectWrite(() => {
      if (!current()) return false;
      // A peer can archive a listed project while the chooser is open.
      const lib = latest();
      if (!lib?.projects.some((p) => p.id === id && !p.archived)) return false;
      return lib.activeId === id || selectProject(libraryId, id);
    }, false);
    return ok && current() ? latest() : undefined;
  }
  const render = (lib: ResearchLibrary, docId?: string, focus = false, start?: StudioStart): Studio => {
    const project = activeProject(lib);
    displayed = { libraryId, projectId: project.id };
    const key = JSON.stringify([libraryId, project.id]);
    const layout = loadResearchLayout();
    const papers = resolve(project.paperIds);
    const visible = lib.projects.filter((p) => !p.archived);
    let savedTitle = project.title;
    const ready = () => body.isConnected && canFollowStep(studio, studio.project, '[data-project]');
    const updated = (restore?: string, saved = false) => {
      if (!body.isConnected) return;
      const latest = verifiedLibrary(libraryId, studio.project);
      if (!latest) {
        options.onToast('Could not read the saved project. Check storage and reopen Research Studio.');
        chooser.focus();
        return;
      }
      if (latest.activeId !== project.id) {
        // A stale overview shortcut can safely return to the latest overview.
        // Never reuse an editor, paper, claim or export in a different project.
        if (!saved && section === 'overview' && (restore === '[data-next-step]' || restore === '[data-guide]')) return latest;
        const message = saved ? `Saved your changes to “${savedTitle}”. ${PROJECT_CHANGED}` : PROJECT_CHANGED;
        showChoice(latest, { libraryId, projectId: project.id, message });
        return;
      }
      if (options.isCurrent()) return latest;
      // Catalog refreshes deferred by a live form redraw the Studio on close.
      options.onRefresh();
    };
    const studio: Studio = {
      options, project, layout, byId, paperDocs: papers,
      hasPendingDraft: () => !!pendingDraft(key),
      save: async (patch, sources = [], preflight, verify) => {
        if (!options.isCurrent()) {
          options.onToast('The library changed. Reopen Research Studio to continue.');
          return false;
        }
        if (pendingDraft(key) && ('draft' in patch || 'wordTarget' in patch)) {
          options.onToast('Open Writing and save the pending draft before appending to it.');
          return false;
        }
        const base = studio.project;
        const known = new Set(base.paperIds);
        const ids = [...new Set([...sources, ...(patch.paperIds?.filter((id) => !known.has(id)) ?? [])])];
        const failure = { ok: false, conflict: false } as const;
        const result = await projectWrite(() => options.isCurrent(ids)
          ? patchProject(libraryId, base, patch) : failure, failure,
        preflight ?? (ids.length ? () => options.checkSources(ids) : undefined), verify);
        if (!result.ok) return false;
        savedTitle = result.project.title;
        // Retain the rendered version of other fields for optimistic concurrency checks.
        studio.project = { ...studio.project, ...patch, updatedAt: result.project.updatedAt };
        if (patch.paperIds) {
          studio.project.paperIds = result.project.paperIds;
          studio.paperDocs = resolve(result.project.paperIds);
        }
        return true;
      },
      refresh: (selector, afterSave) => {
        const latest = updated(selector, afterSave === 'saved');
        if (!latest) return;
        const current = render(latest);
        const restore = selector ? container.querySelector<HTMLElement>(selector) : null;
        if (restore) restore.focus();
        else if (document.activeElement === document.body) {
          container.querySelector<HTMLElement>('.rs-nav [aria-current=page]')?.focus({ preventScroll: true });
        }
        return current;
      },
      openProject: (id, next = 'overview') => {
        if (!body.isConnected) return;
        const latest = verifiedLibrary(libraryId, studio.project);
        if (!latest) {
          options.onToast('Could not read the saved project. Check storage and reopen Research Studio.');
          return;
        }
        if (latest.activeId !== id) {
          showChoice(latest, { libraryId, projectId: id });
          return;
        }
        setSection(next);
        if (!options.isCurrent()) {
          displayed = { libraryId, projectId: id };
          options.onRefresh();
          return;
        }
        render(latest, undefined, true);
      },
      navigate: (next, initialId, start) => {
        const latest = updated();
        if (!latest) return;
        if (!sameProjectVersion(activeProject(latest), studio.project)) {
          options.onToast('The project changed. Review the latest steps before continuing.');
          studio.refresh('[data-project]');
          return;
        }
        setSection(next);
        render(latest, initialId, true, start);
      },
      atlas: (filter) => {
        if (!ready()) return;
        lastAtlas = { key, filter };
        studio.navigate('atlas');
      },
      capture: (source, existing, claim) => { if (ready()) evidenceEditor(studio, source, existing, claim); },
      idea: (input, existing) => { if (ready()) ideaEditor(studio, input, existing); },
      addTask: (text, ids, verify) => { if (ready()) taskEditor(studio, text, ids, verify); },
      focus: async (goal, stillOpen) => {
        if (!ready() || !await options.onFocus(goal, stillOpen) || !ready()) return;
        focusOnOpen = true;
        studio.navigate('overview');
      },
      editProject: () => { if (ready()) projectEditor(studio); },
    };
    const nav = section;
    setHtml(container, html`<div class="rs-scope rs-root" data-accent="${layout.accent}" data-section="${section}"
      data-navigation="${layout.navigation}" data-expanded="${String(expanded)}" data-type-size="${layout.typeSize}" data-compact="${String(layout.compact)}">
      <div class="rs-toolbar">
        <div class="rs-identity">
          <span class="rs-symbol">${icon('expedition', 21)}</span><h1>Research Studio</h1>
        </div>
        <div class="rs-project-switch">
          <select aria-label="Current research project" title="${options.libraryTitle} · ${project.title}" data-project>
            ${visible.map((p) => html`<option value="${p.id}" ${p.id === project.id ? 'selected' : ''}>${p.title}</option>`)}
          </select>
          <button class="rs-button" data-new-project aria-label="New project" title="New project">${icon('plus', 17)}</button>
        </div>
        <div class="rs-actions">
          <button class="rs-button rs-unsaved" data-unsaved hidden>Review unsaved drafts</button>
          <button class="rs-button is-quiet" data-guide title="Project guide" aria-label="Project guide">${icon('help', 16)} <span>Guide</span></button>
          <button class="rs-button is-quiet" data-customize title="Customize Research Studio" aria-label="Customize Research Studio">${icon('settings', 16)} <span>Customize</span></button>
          <button class="rs-button" data-expand-studio>${icon('fullscreen', 16)} <span></span></button>
          <button class="rs-button" data-classic>${icon('arrow_left', 15)} Classic Home</button>
        </div>
      </div>
      <div class="rs-frame">
        <nav aria-label="Research Studio" class="rs-nav">
          <span class="rs-rail-heading">Workspace</span>
          ${SECTIONS.map(([id, glyph, label]) => html`<button data-section-nav="${id}" aria-current="${nav === id ? 'page' : 'false'}">
            ${icon(glyph, 17)}${label}
          </button>`)}
          <div class="rs-rail-tools">
            <span class="rs-rail-heading">Shortcuts</span>
            ${SHORTCUTS.map(([tool, glyph, label]) => html`<button data-rail-tool="${tool}">${icon(glyph, 16)}${label}</button>`)}
          </div>
        </nav>
        <div class="rs-scroll">
        <div class="rs-content"><div data-section-body></div>
          <footer class="rs-footer"><span>${icon('library', 15)} ${options.libraryTitle}</span>
            <button class="rs-link" data-theme>${icon('palette', 15)} Theme gallery</button>
          </footer>
        </div>
        </div>
      </div>
    </div>`);
    const root = container.querySelector<HTMLElement>('.rs-root')!;
    const expand = root.querySelector<HTMLButtonElement>('[data-expand-studio]')!;
    const updateExpand = () => {
      root.dataset.expanded = String(expanded);
      const label = expanded ? 'Restore tabs' : 'Expand studio';
      expand.setAttribute('aria-label', label);
      expand.title = expanded ? 'Restore tabs (Esc)' : 'Expand Research Studio and hide the dock';
      expand.querySelector('span')!.textContent = label;
    };
    expand.addEventListener('click', () => {
      expanded = !expanded;
      updateExpand();
    });
    updateExpand();
    root.querySelectorAll<HTMLButtonElement>('[data-rail-tool]').forEach((btn) =>
      btn.addEventListener('click', () => options.onTool(btn.dataset.railTool as ResearchTool)));
    const body = container.querySelector<HTMLElement>('[data-section-body]')!;
    refreshDraftNotice(body);
    container.querySelector('[data-unsaved]')!.addEventListener('click', openDraftRecovery);
    const chooser = container.querySelector<HTMLSelectElement>('[data-project]')!;
    chooser.addEventListener('change', async () => {
      const id = chooser.value;
      root.inert = true;
      const latest = await choose(id, chooser, lib);
      if (!chooser.isConnected) return;
      root.inert = false;
      if (latest?.activeId === id) {
        setSection('overview');
        render(latest, undefined, true);
      } else {
        chooser.value = project.id;
        options.onToast('Could not open the selected project. Review the latest projects and try again.');
        studio.refresh('[data-project]');
      }
    });
    container.querySelector('[data-new-project]')!.addEventListener('click', () => projectEditor(studio, true));
    container.querySelector('[data-guide]')!.addEventListener('click', () => openProjectGuide(studio));
    let previewDashboard: ReturnType<typeof mountDashboard> | undefined;
    container.querySelector('[data-customize]')!.addEventListener('click', () => layoutEditor(studio, root, previewDashboard));
    container.querySelector('[data-classic]')!.addEventListener('click', options.onClassic);
    container.querySelector('[data-theme]')!.addEventListener('click', () => options.onTool('themes'));
    container.querySelectorAll<HTMLButtonElement>('[data-section-nav]').forEach((button) =>
      button.addEventListener('click', () => studio.navigate(button.dataset.sectionNav as ResearchSection)));
    switch (section) {
      case 'overview':
        previewDashboard = mountDashboard(body, studio);
        break;
      case 'atlas':
        if (!lastAtlas || lastAtlas.key !== key) lastAtlas = { key, filter: {
          scope: papers.length ? 'project' : 'library', left: 'year', right: 'stage',
        } };
        mountAtlas(body, studio, lastAtlas.filter);
        break;
      case 'papers':
        mountResearchPapers(body, {
          libraryId: options.libraryId, projectId: key, docs: options.docs, getExtra: options.getExtra,
          readAnnotations: options.readAnnotations,
          paperIds: [...project.paperIds], question: project.question, initialDocId: docId,
          initialScope: start === 'project' ? 'project' : start === 'choose' ? 'library' : undefined,
          onOpen: (...args) => { if (ready()) options.onOpen(...args); },
          onCapture: (source, verify) => {
            if (ready()) evidenceEditor(studio, source, undefined, undefined, verify);
          },
          onToast: options.onToast,
          onCompareMatrix: () => options.onTool('matrix'), onOpenLibrary: () => options.onTool('library'),
          onTogglePaper: async (id, include) => byId.has(id) && ready() && studio.save({
            paperIds: projectPapers(studio.project.paperIds, [id], include),
          }),
          onFocus: (id) => {
            const doc = byId.get(id);
            if (doc) studio.focus(`Read ${paperTitle(doc)}`);
          },
        });
        break;
      case 'evidence':
        mountEvidence(body, studio, docId, start === 'unchecked' || start === 'unassigned' || start === 'timeline' ? start : undefined);
        break;
      case 'ideas': mountIdeas(body, studio); break;
      case 'across':
        setHtml(body, html`<p role="status">Opening the field guide…</p>`);
        void import('./research_discovery').then(({ mountDiscovery }) => {
          if (body.isConnected) mountDiscovery(body, studio);
        }).catch(() => {
          if (body.isConnected) setHtml(body, html`<p role="alert">The field guide could not load. Reopen Across disciplines to try again.</p>`);
        });
        break;
      case 'writing': mountWriter(body, studio, key); break;
      case 'practice': mountPractice(body, studio); break;
      case 'brief':
        mountBrief(body, studio, start === 'export' || start === 'decision' || start === 'missing' ? start : undefined);
        break;
    }
    const active = root.querySelector<HTMLButtonElement>('.rs-nav [aria-current="page"]')!;
    const navigation = root.querySelector<HTMLElement>('.rs-nav')!;
    if (navigation.scrollWidth > navigation.clientWidth) {
      const button = active.getBoundingClientRect();
      const area = navigation.getBoundingClientRect();
      if (button.right > area.right || button.left < area.left) {
        navigation.scrollLeft += button.left - area.left - (area.width - button.width) / 2;
      }
    }
    if (focusOnOpen) {
      focusOnOpen = false;
      showFocusPanel(body);
    } else if (focus && start !== 'decision' && start !== 'missing') active.focus({ preventScroll: true });
    return studio;
  };
  function launch(lib: ResearchLibrary, focus = false) {
    const current = render(lib, options.initialDocId, focus);
    if (options.initialSource) {
      if (byId.has(options.initialSource.docId)) current.capture(options.initialSource);
      else options.onToast('The selected paper is no longer in this library.');
    } else if (options.incomingPapers?.length) confirmPapers(current, options.incomingPapers);
    else if (options.initialGuide) {
      container.querySelector<HTMLButtonElement>('[data-guide]')?.focus({ preventScroll: true });
      openProjectGuide(current);
    }
  }
  const lib = researchLibrary(libraryId);
  if (displayed?.libraryId === libraryId && (displayed.message || displayed.projectId !== lib.activeId)) {
    showChoice(lib, displayed, (next) => {
      if (options.initialDocId || options.initialSource || options.incomingPapers?.length || options.initialGuide) setSection(options.section);
      launch(next, true);
    });
  } else launch(lib, options.focusOnLaunch);
}

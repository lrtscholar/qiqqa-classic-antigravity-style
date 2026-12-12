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
  selectProject, type ResearchSection,
} from './research_project';
import { formError, paperTitle, plural, type ResearchStudioOptions, type ResearchTool, type Studio, type StudioStart } from './research_shared';
import { projectWrite } from './research_store_lock';
import { clearDraft, keepDraft, openDraftRecovery, pendingCount, pendingDraft } from './research_recovery';
import { bindCitations, citationScope } from './writing_bindings';
import { mountResearchWriting } from './research_writing';

const SECTIONS: [ResearchSection, IconName, string][] = [
  ['overview', 'home', 'Overview'], ['papers', 'book', 'Papers'], ['atlas', 'chart', 'Atlas'],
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
    studio.navigate('writing');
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
      studio.navigate('papers', ids[0]);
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

export function mountResearchStudio(container: HTMLElement, options: ResearchStudioOptions): void {
  const byId = new Map(options.docs.map((d) => [d.id, d]));
  const { libraryId } = options;
  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((d) => !!d);
  let section = options.section;
  let focusOnOpen = false;
  // Window-only. Closing the Studio always restores the previous dock layout.
  let expanded = false;
  const render = (docId?: string, focus = false, start?: StudioStart): Studio => {
    const lib = researchLibrary(libraryId);
    const project = activeProject(lib);
    const key = JSON.stringify([libraryId, project.id]);
    const layout = loadResearchLayout();
    const papers = resolve(project.paperIds);
    const visible = lib.projects.filter((p) => !p.archived);
    const studio: Studio = {
      options, project, layout, byId, paperDocs: papers,
      hasPendingDraft: () => !!pendingDraft(key),
      save: async (patch, sources = [], verify) => {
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
        verify ?? (ids.length ? () => options.checkSources(ids) : undefined));
        if (!result.ok) return false;
        // Retain the rendered version of other fields for optimistic concurrency checks.
        studio.project = { ...studio.project, ...patch, updatedAt: result.project.updatedAt };
        if (patch.paperIds) {
          studio.project.paperIds = result.project.paperIds;
          studio.paperDocs = resolve(result.project.paperIds);
        }
        return true;
      },
      refresh: (selector) => {
        const current = render();
        const restore = selector ? container.querySelector<HTMLElement>(selector) : null;
        if (restore) restore.focus();
        else if (document.activeElement === document.body) {
          container.querySelector<HTMLElement>('.rs-nav [aria-current=page]')?.focus({ preventScroll: true });
        }
        return current;
      },
      navigate: (next, initialId, start) => {
        section = next;
        options.onNavigate(section);
        render(initialId, true, start);
      },
      atlas: (filter) => {
        lastAtlas = { key, filter };
        studio.navigate('atlas');
      },
      capture: (source, existing, claim) => evidenceEditor(studio, source, existing, claim),
      idea: (input, existing) => ideaEditor(studio, input, existing),
      addTask: (text, ids) => taskEditor(studio, text, ids),
      focus: async (goal) => {
        if (!options.isCurrent() || !await options.onFocus(goal) || !body.isConnected || !options.isCurrent()) return;
        focusOnOpen = true;
        studio.navigate('overview');
      },
      editProject: () => projectEditor(studio),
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
      if (options.isCurrent() && await projectWrite(() => options.isCurrent() && selectProject(libraryId, id), false)) studio.navigate('overview');
      else chooser.value = project.id;
    });
    container.querySelector('[data-new-project]')!.addEventListener('click', () => projectEditor(studio, true));
    container.querySelector('[data-guide]')!.addEventListener('click', () => openProjectGuide(studio));
    container.querySelector('[data-customize]')!.addEventListener('click', () => layoutEditor(studio, root));
    container.querySelector('[data-classic]')!.addEventListener('click', options.onClassic);
    container.querySelector('[data-theme]')!.addEventListener('click', () => options.onTool('themes'));
    container.querySelectorAll<HTMLButtonElement>('[data-section-nav]').forEach((button) =>
      button.addEventListener('click', () => studio.navigate(button.dataset.sectionNav as ResearchSection)));
    switch (section) {
      case 'overview':
        mountDashboard(body, studio);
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
          paperIds: [...project.paperIds], question: project.question, initialDocId: docId, choosePaper: start === 'choose',
          onOpen: options.onOpen, onCapture: studio.capture, onToast: options.onToast,
          onCompareMatrix: () => options.onTool('matrix'), onOpenLibrary: () => options.onTool('library'),
          onTogglePaper: async (id, include) => byId.has(id) && studio.save({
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
  const current = render(options.initialDocId);
  if (options.initialSource) {
    if (byId.has(options.initialSource.docId)) current.capture(options.initialSource);
    else options.onToast('The selected paper is no longer in this library.');
  } else if (options.incomingPapers?.length) confirmPapers(current, options.incomingPapers);
  else if (options.initialGuide) {
    container.querySelector<HTMLButtonElement>('[data-guide]')?.focus({ preventScroll: true });
    openProjectGuide(current);
  }
}

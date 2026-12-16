import { html, setHtml } from './html_util';
import { icon } from './icons';
import { reviewProject, type ProjectReview } from './research_brief_core';
import { openClaimMap } from './research_evidence';
import { GOALS, projectSteps, type GuideDestination, type GuideGoal } from './research_guide_core';
import { canFollowStep, clipText, plural, themeStudioModal, type Studio } from './research_shared';
import { openStudioModal } from './ui_modal';

// Remember the last explicit choice in this window alone. Opening the guide
// must neither save a project nor change its question, brief or task list.
let previous: { library: string; project: string; goal: GuideGoal } | undefined;

function follow(studio: Studio, view: ProjectReview, to: GuideDestination) {
  const { options, paperDocs } = studio;
  if (!canFollowStep(studio, view.project, '[data-guide]')) return;
  switch (to) {
    case 'question': return studio.editProject();
    case 'library': return options.onTool('library');
    case 'read': return studio.navigate('papers', view.uncovered[0] ?? paperDocs[0]?.id ?? options.docs[0]?.id,
      paperDocs.length ? 'project' : 'choose');
    case 'record': return studio.capture();
    case 'map': return openClaimMap(studio, view.contested[0]?.claim ?? view.rows[0]?.claim);
    case 'topics':
      return studio.atlas({ scope: view.available ? 'project' : 'library', left: 'year', right: 'stage', view: 'topics' });
    case 'unchecked':
    case 'unassigned': return studio.navigate('evidence', undefined, to);
    case 'idea': return studio.idea();
    case 'review': return studio.navigate('brief');
    case 'missing':
    case 'decision':
    case 'export': return studio.navigate('brief', undefined, to);
    case 'papers': return studio.navigate(to, undefined, 'choose');
    case 'ideas':
    case 'writing':
    case 'practice': return studio.navigate(to);
  }
}

export function openProjectGuide(studio: Studio) {
  if (document.getElementById('rs-guide')) return;
  const { project, options } = studio;
  if (!canFollowStep(studio, project, '[data-guide]')) return;
  const view = reviewProject(project, options.docs, options.libraryId);
  const goal = previous?.library === options.libraryId && previous.project === project.id ? previous.goal : 'read';
  const guide = openStudioModal({
    id: 'rs-guide', title: 'Project guide', width: '748px',
    onClose: () => {
      if (!options.isCurrent()) document.querySelector<HTMLElement>('.rs-root [data-guide], .rs-project-choice [data-project]')?.focus();
    },
    render: (body, modal) => {
      body.classList.add('rs-guide');
      themeStudioModal(body, studio.layout);
      setHtml(body, html`<div class="rs-guide-sheet">
        <div class="rs-guide-heading">
          <span class="rs-kicker">${clipText(project.title, 90)}</span>
          <h2>What would you like to do?</h2>
        </div>
        <div class="rs-goals" role="group" aria-label="Project goal">
          ${GOALS.map(([key, label, glyph]) => html`<button data-goal="${key}" type="button"
            aria-pressed="${String(goal === key)}" aria-controls="rs-steps">${icon(glyph, 18)} ${label}</button>`)}
        </div>
        ${(view.samples > 0 || view.missing.length > 0) && html`<div class="rs-guide-caution">
          ${view.samples > 0 && html`<span>${plural(view.samples, 'sample source')} linked for practice.</span>`}
          ${view.missing.length > 0 && html`<button class="rs-link" type="button" data-guide-missing>Review ${plural(view.missing.length, 'unavailable source')} ${icon('arrow_right', 14)}</button>`}
        </div>`}
        <div class="rs-guide-caption">
          <h3 aria-live="polite" aria-atomic="true" data-goal-caption></h3>
          <span class="rs-muted">Start at any step</span>
        </div>
        <ol class="rs-steps" id="rs-steps" aria-label="Suggested steps"></ol>
      </div>`);
      const choose = (to: GuideDestination) => {
        modal.close();
        follow(studio, view, to);
      };
      body.querySelector('[data-guide-missing]')?.addEventListener('click', () => choose('missing'));
      const buttons = body.querySelectorAll<HTMLButtonElement>('[data-goal]');
      const list = body.querySelector<HTMLOListElement>('#rs-steps')!;
      function display(choice: GuideGoal) {
        const steps = projectSteps(view, choice);
        const label = GOALS.find(([key]) => key === choice)![1];
        body.querySelector('[data-goal-caption]')!.textContent = label;
        buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.goal === choice)));
        setHtml(list, html`${steps.map((step, index) => html`<li>
          <button data-guide-step="${step.to}" type="button">
            <span class="rs-step-number" aria-hidden="true">${index + 1}</span>
            <span class="rs-step-copy"><strong>${step.label}</strong><span>${step.detail}</span></span>
            ${step.metric && html`<span class="rs-step-metric">${step.metric}</span>`}
            ${icon('arrow_right', 17)}
          </button>
        </li>`)}`);
        list.querySelectorAll<HTMLButtonElement>('[data-guide-step]').forEach((button, index) =>
          button.addEventListener('click', () => choose(steps[index].to)));
      }
      buttons.forEach((button, index) => button.addEventListener('click', () => {
        const goal = GOALS[index][0];
        previous = { library: options.libraryId, project: project.id, goal };
        display(goal);
      }));
      display(goal);
    },
  });
  const goalButton = guide.body.querySelector<HTMLButtonElement>('[data-goal][aria-pressed=true]');
  goalButton?.focus();
  goalButton?.scrollIntoView({ block: 'nearest' });
}

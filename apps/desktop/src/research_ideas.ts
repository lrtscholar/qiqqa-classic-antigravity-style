import type { DocRecord } from './bridge';
import { literalNoteText as literal } from './literature_source';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import { newId } from './new_id';
import { field, studioForm } from './research_dialogs';
import { type Idea, type Evidence, type ResearchProject } from './research_project';
import {
  canFollowStep, clipText, deliverSelection, emptyPanel, formError, paperButton, paperTitle, sampleTag, sourceLink, wirePaperButtons, type IdeaInput, type Studio,
} from './research_shared';

const LENSES = {
  assumptions: 'Challenge assumptions',
  mechanism: 'Find a mechanism',
  boundary: 'Test a boundary',
  rival: 'Rival explanation',
  design: 'Design a test',
  synthesis: 'Connect two papers',
};
type Lens = keyof typeof LENSES;
const STAGES: Record<Idea['stage'], string> = { open: 'Exploring', testing: 'Testing', parked: 'Parked' };

function material(doc: DocRecord, evidence: Evidence[]): string {
  const entry = evidence.find((e) => e.docId === doc.id && e.interpretation.trim())
    ?? evidence.find((e) => e.docId === doc.id);
  const label = entry?.interpretation || entry?.claim || entry?.text || paperTitle(doc);
  return `“${clipText(label, 135)}”`;
}

/** These questions come from the selected material. They make no inference about a paper's findings. */
export function ideaPrompt(lens: Lens, project: ResearchProject, first?: DocRecord, second?: DocRecord): string {
  const a = first ? material(first, project.evidence) : project.question ? `“${clipText(project.question, 160)}”` : 'your research question';
  const b = second && second.id !== first?.id ? material(second, project.evidence) : '';
  switch (lens) {
    case 'assumptions':
      return `What must be true for ${a} to make sense? Reverse one assumption. What would you expect to see instead?`;
    case 'mechanism':
      return `Consider ${a}. Which actor would have to change their behavior, through what process, and over what time horizon?`;
    case 'boundary':
      return `Where might an explanation suggested by ${a} break down? ${b ? `Use ${b} to propose a contrasting setting.` : 'Change the setting, level of analysis or time period.'}`;
    case 'rival':
      return `What alternative explanation could account for ${a}? Name an observation the two explanations predict differently.`;
    case 'design':
      return `How would you investigate ${a}? Identify the unit of analysis, a comparison, a measurable outcome and a threat to inference.`;
    case 'synthesis':
      return b ? `What question becomes possible if you read ${a} alongside ${b}? Identify one transferable concept and one meaningful difference.`
        : `Which other literature treats a similar problem to ${a} in a different way? Name a concept that could travel between them.`;
  }
}

export function ideaEditor(studio: Studio, input: IdeaInput = {}, existing?: Idea): void {
  const prompt = existing?.prompt ?? input.prompt ?? '';
  const paperIds = existing?.paperIds ?? input.paperIds ?? [];
  const sourceTitles = paperIds.map((id) => {
    const doc = studio.byId.get(id);
    return doc ? paperTitle(doc) : 'Source unavailable';
  });
  studioForm(studio, {
    title: existing ? 'Edit idea' : 'Capture an idea', save: 'Save idea',
    body: html`
      ${prompt && html`<p class="rs-prompt-copy">${prompt}</p>`}
      ${sourceTitles.length > 0 && html`<small>${sourceTitles.join(' · ')}</small>`}
      <label>Idea or hypothesis<textarea name="idea" rows="5" required placeholder="What might be happening, and why?">${existing?.text ?? input.text ?? ''}</textarea></label>
      <label>Next test<textarea name="next" rows="2" placeholder="What observation would change your mind?">${existing?.nextStep ?? ''}</textarea></label>
      <label>Stage<select name="stage">
        ${Object.entries(STAGES).map(([value, label]) => html`<option value="${value}" ${existing?.stage === value ? 'selected' : ''}>${label}</option>`)}
      </select></label>`,
    submit: async (data, form) => {
      const text = field(data, 'idea');
      if (!text) {
        formError(form, 'Write your idea before saving.');
        return false;
      }
      const idea: Idea = {
        id: existing?.id ?? newId('idea'), text, prompt, paperIds: [...new Set(paperIds)],
        createdAt: existing?.createdAt ?? new Date().toISOString(), nextStep: field(data, 'next'),
        stage: field(data, 'stage') as Idea['stage'],
      };
      const ideas = existing ? studio.project.ideas.map((i) => i.id === idea.id ? idea : i) : [idea, ...studio.project.ideas];
      const ok = await studio.save({ ideas }, existing ? [] : idea.paperIds, undefined, input.verify);
      if (!ok) formError(form, input.verify
        ? 'Could not save this idea. Check the latest project, evidence and sources. Your text is still here.'
        : 'Could not save this idea. Your text is still here.');
      return ok;
    },
    afterSave: () => {
      studio.options.onToast('Saved to project ideas.');
      studio.refresh(undefined, 'saved');
    },
  });
}

export function ideaNote(idea: Idea, studio: Studio): string {
  const sources = idea.paperIds.map((id) => {
    const doc = studio.byId.get(id);
    return doc ? `- ${sourceLink(doc, undefined, studio.options.libraryId)}` : '- Source unavailable';
  });
  return [
    `# ${literal(studio.project.title)} — Idea`, literal(studio.project.question), idea.prompt ? `Prompt — ${literal(idea.prompt)}` : '',
    literal(idea.text), idea.nextStep ? `## Next test\n\n${literal(idea.nextStep)}` : '', sources.length ? `## Sources\n\n${sources.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

function mountIdeaList(host: HTMLElement, studio: Studio): void {
  const { project, byId } = studio;
  let filter = 'current';
  const filters = [['current', 'Active'], ['open', 'Exploring'], ['testing', 'Testing'], ['parked', 'Parked']];
  const render = () => {
    const filtered = project.ideas.filter((i) => filter === 'current' ? i.stage !== 'parked' : i.stage === filter);
    setHtml(host, html`<div class="rs-heading-row"><h2>Idea notebook</h2><button class="rs-button" data-blank>${icon('plus', 15)} New idea</button></div>
      ${project.ideas.length > 0 && html`<div class="rs-filter-row" role="group" aria-label="Idea stage">${filters.map(([key, label]) =>
        html`<button class="rs-filter" data-stage="${key}" aria-pressed="${String(filter === key)}">${label}</button>`)}</div>`}
      ${filtered.length ? html`<div class="rs-idea-list">${filtered.map((idea) => html`
        <article class="rs-idea" data-idea="${idea.id}">
          <div class="rs-entry-lead"><strong>${STAGES[idea.stage]}</strong>
            ${idea.prompt && html`<details><summary>Starting question</summary><p>${idea.prompt}</p></details>`}</div>
          <p class="rs-idea-text">${idea.text}</p>
          ${idea.paperIds.map((id) => {
            const doc = byId.get(id);
            return doc ? html`<div>${paperButton(doc)} ${sampleTag(id)}</div>` : html`<small>Source unavailable</small>`;
          })}
          ${idea.nextStep && html`<p class="rs-response"><strong>Next test</strong> ${idea.nextStep}</p>`}
          <div class="rs-actions">
            <button class="rs-button" data-act="edit">Edit</button>
            <button class="rs-button" data-act="task">Make task</button>
            <button class="rs-button" data-act="draft">Add to draft</button>
            <button class="rs-button" data-act="note">Save to Notes</button>
            <button class="rs-button is-quiet" data-act="park">${idea.stage === 'parked' ? 'Reopen' : 'Park'}</button>
          </div>
        </article>`)}</div>` : emptyPanel(project.ideas.length ? 'No ideas at this stage' : 'Keep an idea connected to its sources',
          project.ideas.length ? 'Choose a different stage or start a new idea.' : 'Explore a prompt above, or capture your own hypothesis and decide how to test it.', html``)}
    `);
    wirePaperButtons(host, studio);
    host.querySelector('[data-blank]')!.addEventListener('click', () => studio.idea());
    host.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((button) => button.addEventListener('click', () => {
      filter = button.dataset.stage!;
      render();
      host.querySelector<HTMLButtonElement>(`[data-stage="${filter}"]`)?.focus();
    }));
    host.querySelectorAll<HTMLElement>('[data-idea]').forEach((el, index) => {
      const idea = filtered[index];
      el.querySelector('[data-act=edit]')!.addEventListener('click', () => studio.idea({}, idea));
      el.querySelector('[data-act=task]')!.addEventListener('click', () => studio.addTask(idea.nextStep || idea.text, idea.paperIds));
      const note = el.querySelector<HTMLButtonElement>('[data-act=note]')!;
      note.addEventListener('click', () => void deliverSelection(studio, idea.paperIds, note, '[data-blank]', () => el.isConnected,
        (verify) => studio.options.onNote(clipText(idea.text, 85), ideaNote(idea, studio), undefined, undefined, undefined, verify)));
      el.querySelector('[data-act=draft]')!.addEventListener('click', async () => {
        if (!canFollowStep(studio, project, '[data-blank]')) return;
        const draft = [studio.project.draft, idea.text].filter(Boolean).join('\n\n');
        if (await studio.save({ draft })) studio.refresh(undefined, 'saved')?.navigate('writing');
      });
      el.querySelector('[data-act=park]')!.addEventListener('click', async () => {
        if (!canFollowStep(studio, project, '[data-blank]')) return;
        const stage = idea.stage === 'parked' ? 'open' : 'parked';
        if (await studio.save({ ideas: studio.project.ideas.map((i) => i.id === idea.id ? { ...i, stage } : i) })) studio.refresh(undefined, 'saved');
      });
    });
  };
  render();
}

export function mountIdeas(host: HTMLElement, studio: Studio): void {
  const { project, paperDocs, byId } = studio;
  const options = paperDocs.map((doc) => html`<option value="${doc.id}">${paperTitle(doc)}</option>`);
  setHtml(host, html`<div class="rs-idea-workshop">
    <section class="rs-panel rs-prompt">
      <div class="rs-heading-row"><h2>Explore a question</h2>
        <button class="rs-button" data-papers>Choose project papers</button></div>
      <div class="rs-lens-row">
        <label>Approach<select data-lens>${Object.entries(LENSES).map(([key, label]) => html`<option value="${key}">${label}</option>`)}</select></label>
        ${paperDocs.length > 0 && html`<label>Starting point<select data-first><option value="">Project question</option>${options}</select></label>`}
        ${paperDocs.length > 1 && html`<label data-second-label>Compare with<select data-second>${options}</select></label>`}
      </div>
      <div data-prompt-view></div>
    </section>
    <section data-notebook></section>
  </div>`);
  const lens = host.querySelector<HTMLSelectElement>('[data-lens]')!;
  const first = host.querySelector<HTMLSelectElement>('[data-first]');
  const second = host.querySelector<HTMLSelectElement>('[data-second]');
  if (first && !project.question) first.value = paperDocs[0].id;
  const render = () => {
    const mode = lens.value as Lens;
    const needsPair = mode === 'synthesis' || mode === 'boundary';
    if (mode === 'synthesis' && first && !first.value) first.value = paperDocs[0].id;
    const a = byId.get(first?.value ?? '');
    if (second) {
      const label = host.querySelector<HTMLElement>('[data-second-label]')!;
      label.hidden = !needsPair || !a;
      for (const option of second.options) option.disabled = option.value === a?.id;
      if (second.value === a?.id) second.value = paperDocs.find((doc) => doc.id !== a?.id)!.id;
    }
    const b = second && needsPair && a ? byId.get(second.value) : undefined;
    const prompt = ideaPrompt(mode, project, a, b);
    const docs = [a, b].filter((doc) => !!doc);
    const panel = host.querySelector<HTMLElement>('[data-prompt-view]')!;
    setHtml(panel, html`<p class="rs-prompt-text">${prompt}</p>
      ${docs.length > 0 && html`<div class="rs-prompt-sources">${docs.map((d) =>
        html`<div>${paperButton(d)} ${sampleTag(d.id)}</div>`)}</div>`}
      <div class="rs-actions">
        <button class="rs-button is-primary" data-respond>${icon('ink', 16)} Write an idea</button>
        <button class="rs-button" data-next>Next prompt</button>
        <button class="rs-button is-quiet" data-focus>Set as focus goal</button>
      </div>`);
    wirePaperButtons(panel, studio);
    panel.querySelector('[data-respond]')!.addEventListener('click', () => studio.idea({ prompt, paperIds: docs.map((d) => d.id) }));
    panel.querySelector('[data-next]')!.addEventListener('click', () => {
      lens.selectedIndex = (lens.selectedIndex + 1) % lens.options.length;
      render();
      panel.querySelector<HTMLButtonElement>('[data-next]')?.focus();
    });
    panel.querySelector('[data-focus]')!.addEventListener('click', () => studio.focus(prompt));
  };
  host.querySelector('[data-papers]')!.addEventListener('click', () => studio.navigate('papers', undefined, 'choose'));
  host.querySelectorAll('select').forEach((select) => select.addEventListener('change', render));
  render();
  mountIdeaList(host.querySelector<HTMLElement>('[data-notebook]')!, studio);
}

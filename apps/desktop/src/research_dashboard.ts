import { localYmd } from './date_local';
import { mountFocusPanel } from './focus_panel';
import { bindTodoSyncHooks, scheduleTodoSync } from './home_todo_sync_wiring';
import { html, setHtml } from './html_util';
import { icon, type IconName } from './icons';
import { HOME_HUB_STORAGE_KEY, loadHomeHubState, setHomeTaskDone, TASK_ACTIVITY_RETRY, type ResearchTodoItem } from './qiqqa_start_hub_state';
import { computeSmartReadingQueue } from './reading_queue';
import { mountLibraryChart } from './research_charts';
import { canFollowStep, clipText, paperButton, plural, sampleTag, wirePaperButtons, type ResearchTool, type Studio } from './research_shared';
import type { ResearchLayout, ResearchSection } from './research_project';
import { countWords } from './submission_desk_core';

const TOOLS: [ResearchTool, IconName, string][] = [
  ['discovery', 'globe', 'Open Discovery'], ['journals', 'journal', 'Journal Radar'],
  ['matrix', 'matrix', 'Synthesis matrix'], ['discourse', 'discourse', 'Discourse ledger'],
  ['copilot', 'sparkles', 'Research copilot'], ['review', 'review', 'Review lab'],
  ['brainstorm', 'brainstorm', 'Brainstorm'], ['clips', 'copy', 'Clipboard Stack'],
  ['notes', 'notes', 'Notes vault'], ['anki', 'cards', 'Flashcards'],
  ['writer', 'word', 'Writer'], ['submission', 'lint', 'Submission Desk'],
];

function projectNextStep(studio: Studio): [ResearchSection, string, IconName] {
  const { project } = studio;
  if (project.evidence.some((e) => !e.checked)) return ['evidence', 'Check evidence', 'review'];
  if (!studio.options.docs.length) return ['papers', 'Open library', 'library'];
  if (!studio.paperDocs.length) return ['papers', 'Choose papers', 'book'];
  if (!project.evidence.length) return ['papers', 'Collect evidence', 'quote'];
  if (!project.ideas.length && !project.draft.trim()) return ['ideas', 'Explore ideas', 'sparkles'];
  if (!project.draft.trim()) return ['writing', 'Start writing', 'ink'];
  return ['writing', 'Continue drafting', 'ink'];
}

/** Decorative field lines in the project header, separate from the quantitative chart. */
function contours() {
  return html`<svg class="rs-contours" viewBox="0 0 300 180" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
    ${Array.from({ length: 25 }, (_, i) => html`<path d="M ${32 + i * 6} 212 C ${112 + i * 3} ${128 + i * 4}, ${80 + i * 5} ${50 + i * 3}, ${174 + i * 5} ${74 + i * 2} S ${270 + i * 4} ${-10 + i * 7}, 340 ${i * 4 - 56}"></path>`)}
  </svg>`;
}

function projectCard(studio: Studio) {
  const { project } = studio;
  const [dest, action, glyph] = projectNextStep(studio);
  const words = countWords(project.draft);
  const checked = project.evidence.filter((e) => e.checked).length;
  const active = project.ideas.filter((i) => i.stage !== 'parked').length;
  const stats: [ResearchSection, string, IconName][] = [
    ['papers', plural(studio.paperDocs.length, 'paper'), 'book'],
    ['evidence', `${checked}/${project.evidence.length} checked`, 'quote'],
    ['ideas', plural(active, 'active idea'), 'sparkles'],
    ['writing', plural(words, 'word'), 'ink'],
  ];
  const started = project.paperIds.length + project.evidence.length + project.ideas.length + words > 0;
  return html`<section class="rs-panel rs-project-card">
    ${contours()}
    <div class="rs-heading-row">
      <span class="rs-kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
      <button class="rs-link" data-project-editor>${icon('ink', 14)} Edit project</button>
    </div>
    <h2>${project.title}</h2>
    ${project.question ? html`<p class="rs-current-question">${project.question}</p>` : html`<button class="rs-link rs-question-link" data-project-editor>
      ${icon('plus', 15)} Set a research question</button>`}
    <div class="rs-actions">
      <button class="rs-button is-primary" data-next-step data-go="${dest}">${icon(glyph, 16)} ${action}</button>
      <button class="rs-button" data-capture-idea>${icon('sparkles', 16)} Capture idea</button>
      <button class="rs-button" data-go="brief">${icon('review', 16)} Project brief</button>
      ${started && html`<button class="rs-button is-quiet" data-go="practice">${icon('cards', 16)} Practice</button>`}
    </div>
    ${started && html`<div class="rs-milestones">
      ${stats.map(([section, detail, name]) => html`<button class="rs-link" data-go="${section}">${icon(name, 15)} ${detail}</button>`)}
    </div>`}
  </section>`;
}

export function orderTasks(items: ResearchTodoItem[], done: boolean): ResearchTodoItem[] {
  const rank = { high: 0, medium: 1, low: 2 };
  return items.filter((t) => t.done === done).sort((a, b) =>
    (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') || rank[a.priority] - rank[b.priority]);
}

function mountTasks(host: HTMLElement, studio: Studio, updateQueue: (todos: ResearchTodoItem[]) => void, preview = false) {
  let done = false;
  let limit = 4;
  const render = () => {
    const hub = loadHomeHubState();
    updateQueue(hub.todos);
    const tasks = orderTasks(hub.todos, done);
    const today = localYmd();
    const finished = hub.todos.filter((t) => t.done).length;
    setHtml(host, html`<div class="rs-heading-row">
      <h2>Home tasks</h2><button class="rs-button" data-add-task>${icon('plus', 15)} Add task</button>
    </div>
    ${hub.todos.length ? html`<div class="rs-heading-row">
      <span class="rs-muted">${finished} of ${hub.todos.length} complete</span>
      <button class="rs-link" data-flip>${done ? 'Show open' : 'Show completed'}</button></div>
      <progress class="rs-progress" aria-label="Completed Home tasks" value="${finished}" max="${hub.todos.length}"></progress>
      <div class="rs-list">${tasks.slice(0, limit).map((task) => html`<div class="rs-task">
        <label><input type="checkbox" data-task="${task.id}" ${task.done ? 'checked' : ''}>
          <span>${task.text}
          <small class="${!task.done && task.dueDate && task.dueDate < today ? 'rs-overdue' : ''}">
            ${[task.dueDate && (task.dueDate === today ? 'Today' : task.dueDate), task.priority, task.milestone].filter(Boolean).join(' · ')}
          </small></span></label>
        ${!task.done && html`<button class="rs-button" data-time-task="${task.id}" title="Set as session goal"
          aria-label="Set focus goal for ${clipText(task.text, 60)}">${icon('timer', 17)}</button>`}
      </div>`)}</div>
      ${tasks.length > limit && html`<button class="rs-link" data-expand>Show more tasks</button>`}
      ${!tasks.length && html`<p class="rs-muted">${done ? 'No completed tasks yet.' : 'All tasks complete.'}</p>`}` :
      html`<p class="rs-muted">Choose a next step. Add a task here or turn an idea into a test from your notebook.</p>`}`);
    host.querySelector('[data-add-task]')!.addEventListener('click', () => studio.addTask(''));
    host.querySelector('[data-flip]')?.addEventListener('click', () => {
      done = !done;
      limit = 4;
      render();
      host.querySelector<HTMLButtonElement>('[data-flip]')?.focus();
    });
    host.querySelector('[data-expand]')?.addEventListener('click', () => {
      const previous = limit;
      limit += 8;
      render();
      host.querySelectorAll<HTMLInputElement>('[data-task]')[previous]?.focus();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-time-task]').forEach((button) => button.addEventListener('click', () => {
      const task = tasks.find((t) => t.id === button.dataset.timeTask);
      // The task may be completed or edited while this window waits for the
      // goal lock. Verify the displayed text and identity inside that write.
      if (task) studio.focus(task.text, () => {
        if (!host.isConnected || !studio.options.isCurrent()) return false;
        const valid = loadHomeHubState().todos.some((t) => t.id === task.id && !t.done && t.text === task.text);
        if (!valid) queueMicrotask(refresh);
        return valid;
      });
    }));
    host.querySelectorAll<HTMLInputElement>('[data-task]').forEach((input, i) => input.addEventListener('change', async () => {
      if (input.disabled) return;
      input.disabled = true;
      const done = input.checked;
      const result = await setHomeTaskDone(tasks[i], done);
      if (result === 'conflict') studio.options.onToast('The task changed in another window. The list has been refreshed.');
      if (result === 'failed') studio.options.onToast('Could not save the task status.');
      if (result === 'changed' || result === 'activity-failed') scheduleTodoSync();
      if (result === 'activity-failed') studio.options.onToast(TASK_ACTIVITY_RETRY);
      // The user may have changed filters or reopened Overview while the
      // writer was waiting. Reconcile the live view without moving focus.
      if (!input.isConnected) return reconcileTasks();
      const moved = document.activeElement !== document.body && document.activeElement !== input;
      refresh();
      if (moved) return;
      const next = host.querySelectorAll<HTMLInputElement>('[data-task]')[i] ?? host.querySelector<HTMLButtonElement>('[data-flip]');
      next?.focus({ preventScroll: true });
    }));
  };
  // Keep the filter and page size. Restore the same control if it survives,
  // including when a peer added a higher-priority task above this one.
  const refresh = () => {
    if (!host.isConnected) return;
    const current = document.activeElement;
    const here = current instanceof HTMLElement && host.contains(current);
    const key = here && ['task', 'timeTask', 'flip', 'expand', 'addTask'].find((k) => k in current.dataset);
    render();
    if (!key) return;
    const same = [...host.querySelectorAll<HTMLElement>('button,input')].find((el) => el.dataset[key] === current.dataset[key]);
    (same ?? host.querySelector<HTMLElement>('[data-flip]') ?? host.querySelector<HTMLElement>('[data-add-task]'))?.focus({ preventScroll: true });
  };
  if (!preview) {
    bindTodoSyncHooks({ rerender: refresh, isShown: () => host.isConnected && !host.hidden, toast: studio.options.onToast });
    scheduleTodoSync();
  }
  render();
  return refresh;
}

// A single listener set for the window. Removed dashboards can be collected.
const taskChecks = new WeakMap<Element, () => void>();
let watchingTasks = false;

function reconcileTasks() {
  document.querySelectorAll('[data-home-tasks]').forEach((el) => taskChecks.get(el)?.());
}

function watchTasks(host: Element, check: () => void) {
  taskChecks.set(host, check);
  if (watchingTasks) return;
  watchingTasks = true;
  window.addEventListener('storage', ({ key }) => {
    if (key === HOME_HUB_STORAGE_KEY || key === null) reconcileTasks();
  });
  window.addEventListener('focus', reconcileTasks);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reconcileTasks(); });
}

function sameTasks(before: ResearchTodoItem[], after: ResearchTodoItem[]) {
  return before.length === after.length && after.every((t, i) => {
    const old = before[i];
    return t.id === old.id && t.done === old.done && t.text === old.text && t.dueDate === old.dueDate &&
      t.priority === old.priority && t.milestone === old.milestone && t.linkedCitekeys.length === old.linkedCitekeys.length &&
      t.linkedCitekeys.every((key, j) => key === old.linkedCitekeys[j]);
  });
}

function mountQueue(host: HTMLElement, studio: Studio, linked: Set<string>) {
  const project = !!studio.paperDocs.length;
  const queue = computeSmartReadingQueue(project ? studio.paperDocs : studio.options.docs, linked).slice(0, 4);
  setHtml(host, html`<div class="rs-heading-row"><h2>Read next</h2>
    <button class="rs-link" data-papers>${project ? 'Project papers' : 'Browse papers'} ${icon('arrow_right', 15)}</button></div>
    <div class="rs-list">
    ${queue.map(({ doc, reasons }, i) => html`<div class="rs-result">
      <span class="rs-position" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
      <div>${paperButton(doc)} ${sampleTag(doc.id)}
        <p class="rs-muted">${reasons.join(' · ')}</p>
      </div>
      <button class="rs-button" data-inspect="${i}" aria-label="Inspect ${doc.title || doc.citekey || 'untitled paper'}">Inspect</button>
    </div>`)}
    ${!queue.length && html`<p class="rs-muted">Import a paper or find sources through Open Discovery to start a reading queue.</p>
      <div class="rs-actions"><button class="rs-button" data-tool="library">Open library</button>
      <button class="rs-button" data-tool="discovery">Open Discovery</button></div>`}
    </div>`);
  wirePaperButtons(host, studio);
  const inspect = (id?: string) => {
    if (canFollowStep(studio, studio.project, '[data-queue] [data-papers]')) {
      studio.navigate('papers', id, project ? 'project' : 'choose');
    }
  };
  host.querySelector('[data-papers]')!.addEventListener('click', () => inspect());
  host.querySelectorAll('[data-inspect]').forEach((button, i) =>
    button.addEventListener('click', () => inspect(queue[i].doc.id)));
}

/** Keep visual order and keyboard traversal together. Reuse each card so
 * changing the layout never recreates the timer, task filters or chart. */
function dashboardOrder(host: HTMLElement) {
  const grid = host.querySelector<HTMLElement>('[data-arrangement]')!;
  const main = grid.querySelector<HTMLElement>('.rs-dash-main')!;
  const side = grid.querySelector<HTMLElement>('.rs-dash-side')!;
  const card = (name: string) => grid.querySelector<HTMLElement>(name)!;
  const project = card('.rs-project-card'), reading = card('[data-queue]'), chart = card('[data-library-chart]');
  const focus = card('[data-focus-panel]'), tasks = card('[data-home-tasks]'), tools = card('.rs-tools');
  let last: string;
  function place(parent: HTMLElement, nodes: HTMLElement[]) {
    nodes.forEach((node, i) => {
      const before = parent.children.item(i);
      if (before === node) return;
      if ('moveBefore' in parent && typeof parent.moveBefore === 'function') parent.moveBefore(node, before);
      else parent.insertBefore(node, before);
    });
  }
  const arrange = () => {
    const narrow = getComputedStyle(grid).getPropertyValue('--rs-stacked').trim() === '1';
    const layout = grid.dataset.arrangement;
    const key = String(layout) + String(narrow);
    if (last === key) return;
    last = key;
    const active = document.activeElement;
    const restore = active instanceof HTMLElement && grid.contains(active);
    const book = layout === 'reading', clock = layout === 'focus';
    place(grid, !narrow && clock ? [side, main] : [main, side]);
    if (narrow) {
      place(main, book ? [reading, project, chart, focus, tasks, tools] :
        clock ? [focus, project, reading, tasks, chart, tools] : [project, focus, chart, reading, tasks, tools]);
    } else {
      place(main, book ? [reading, chart, project, tools] :
        clock ? [project, reading, tools, chart] : [project, chart, reading, tools]);
      place(side, [focus, tasks]);
    }
    if (restore && document.activeElement !== active) active.focus({ preventScroll: true });
  };
  const resize = new ResizeObserver(() => {
    if (!grid.isConnected) resize.disconnect();
    else arrange();
  });
  resize.observe(host);
  return arrange;
}

export function mountDashboard(host: HTMLElement, studio: Studio) {
  const { layout } = studio;
  setHtml(host, html`<div class="rs-dashboard" data-arrangement="${layout.layout}">
    <div class="rs-dash-main">
      ${projectCard(studio)}
      <section class="rs-panel rs-chart" data-library-chart hidden></section>
      <section class="rs-panel rs-queue" data-queue></section>
      <section class="rs-panel rs-tools">
        <h2>Research tools</h2>
        <div class="rs-tool-grid">${TOOLS.map(([tool, glyph, name]) => html`<button data-tool="${tool}">${icon(glyph, 18)} ${name}</button>`)}</div>
      </section>
    </div>
    <div class="rs-dash-side">
      <div class="rs-panel rs-focus" data-focus-panel></div>
      <section class="rs-panel" data-home-tasks hidden></section>
    </div>
  </div>`);
  const arrange = dashboardOrder(host);
  const chart = host.querySelector<HTMLElement>('[data-library-chart]')!;
  const tasks = host.querySelector<HTMLElement>('[data-home-tasks]')!;
  mountFocusPanel(host.querySelector<HTMLElement>('[data-focus-panel]')!, studio.options.onToast);
  // Rank from the same Home snapshot as the visible checkboxes, including
  // updates from the task sync callback. Flipping the task filter is cheap.
  const queue = host.querySelector<HTMLElement>('[data-queue]')!;
  let active: Set<string> | undefined;
  let displayed: ResearchTodoItem[] = [];
  let refreshTasks: (() => void) | undefined;
  const refreshQueue = (todos: ResearchTodoItem[]) => {
    displayed = todos;
    const linked = new Set(todos.filter((t) => !t.done).flatMap((t) => t.linkedCitekeys.map((k) => k.toLowerCase())));
    if (active && (!studio.options.docs.length || (linked.size === active.size && [...linked].every((k) => active?.has(k))))) return;
    const hadFocus = queue.contains(document.activeElement);
    active = linked;
    mountQueue(queue, studio, linked);
    if (hadFocus) queue.querySelector<HTMLElement>('[data-papers]')?.focus({ preventScroll: true });
  };
  const preview = (next: ResearchLayout) => {
    chart.hidden = !next.showChart;
    tasks.hidden = !next.showTasks;
    arrange();
    if (!chart.hidden && !chart.childElementCount) mountLibraryChart(chart, studio);
    if (!tasks.hidden && !refreshTasks) refreshTasks = mountTasks(tasks, studio, refreshQueue, !layout.showTasks);
  };
  preview(layout);
  if (!layout.showTasks) refreshQueue(loadHomeHubState().todos);
  watchTasks(tasks, () => {
    const { todos } = loadHomeHubState();
    if (sameTasks(displayed, todos)) return;
    if (refreshTasks) refreshTasks();
    else refreshQueue(todos);
  });
  host.querySelectorAll('[data-project-editor]').forEach((button) => button.addEventListener('click', studio.editProject));
  host.querySelector('[data-capture-idea]')!.addEventListener('click', () => studio.idea());
  host.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((button) =>
    button.addEventListener('click', () => {
      if (!canFollowStep(studio, studio.project, '[data-next-step]')) return;
      const dest = button.dataset.go as ResearchSection;
      if (button.hasAttribute('data-next-step')) {
        if (dest === 'evidence') return studio.navigate(dest, undefined, 'unchecked');
        if (dest === 'papers' && !studio.options.docs.length) return studio.options.onTool('library');
        if (dest === 'papers') return studio.navigate(dest, studio.paperDocs[0]?.id, studio.paperDocs.length ? 'project' : 'choose');
      }
      if (dest === 'papers') return studio.navigate(dest, undefined, studio.paperDocs.length ? 'project' : 'choose');
      studio.navigate(dest);
    }));
  host.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) =>
    button.addEventListener('click', () => studio.options.onTool(button.dataset.tool as ResearchTool)));
  return preview;
}

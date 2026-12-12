import type { IconName } from './icons';
import type { ProjectReview } from './research_brief_core';
import { BRIEF_FIELDS } from './research_project';

export const GOALS = [
  ['read', 'Find & read', 'book'],
  ['compare', 'Compare sources', 'chart'],
  ['idea', 'Develop an idea', 'sparkles'],
  ['write', 'Draft a paper', 'ink'],
  ['decide', 'Make a decision', 'review'],
  ['recall', 'Prepare to discuss', 'cards'],
] as const satisfies readonly (readonly [string, string, IconName])[];

export type GuideGoal = typeof GOALS[number][0];
export type GuideDestination = 'question' | 'library' | 'papers' | 'read' | 'record' | 'map' | 'topics'
  | 'unchecked' | 'unassigned' | 'idea' | 'ideas' | 'writing' | 'review' | 'decision' | 'export' | 'practice' | 'missing';
export interface GuideStep {
  to: GuideDestination;
  label: string;
  detail: string;
  metric?: string;
}

/** Entries describe the user's own work. A count is never a grade or a claim of validity. */
export function projectSteps(view: ProjectReview, goal: GuideGoal): GuideStep[] {
  const { project, available, byId, rows, pending, contested, unassigned, recalled } = view;
  const hasPapers = byId.size > 0;
  const entries = project.evidence.length;
  const { brief } = project;
  const filled = BRIEF_FIELDS.filter((key) => brief?.[key].trim()).length;
  const n = (count: number, one: string, many = one + 's') => `${count.toLocaleString()} ${count === 1 ? one : many}`;
  const task = (to: GuideDestination, label: string, detail: string, metric?: string): GuideStep =>
    ({ to, label, detail, metric });

  const question = task('question', project.question.trim() ? 'Refine your question' : 'Set a research question',
    'Name the outcome, who it affects and the setting you want to understand.');
  const choose = hasPapers
    ? task('papers', available ? 'Choose another paper' : 'Choose a paper', 'Browse your library and add relevant papers to this project.',
      `${n(available, 'paper')} in project`)
    : task('library', 'Add a source to your library', 'Import a PDF or a list of references, then return to Research Studio.');
  const inspect = hasPapers
    ? task('read', 'Inspect a paper', 'Read the abstract, open the source or compare it with a second paper.',
      available ? `${view.covered} of ${available} with evidence` : undefined)
    : choose;
  const note = task('record', 'Record evidence', 'Choose a source, add a passage or note, then say what it means for your claim.',
    n(entries, 'entry', 'entries'));
  const organize = unassigned.length
    ? task('unassigned', 'Connect notes to a claim', 'Edit each entry to name the claim it speaks to.', `${unassigned.length} without claims`)
    : task('map', 'Compare claims across papers', 'Select a claim to see where papers support, challenge or qualify it.', n(rows.length, 'claim'));
  const contrast = task('map', 'Look for disagreement',
    'Compare opposing evidence and ask which settings, measures or methods differ.',
    n(contested.length, 'contested claim'));
  const verify = pending.length
    ? task('unchecked', 'Check evidence against the source', 'Read the original passage and its context before marking it checked.',
      `${pending.length} to check`)
    : task('review', 'Review the evidence trail', 'Check for missing papers, one-source claims and notes without a claim.',
      `${entries} marked checked`);
  const topics = task('topics', 'Explore topic connections', 'Choose two terms in the Atlas to see which papers connect them.',
    available ? `${n(available, 'paper')} in project` : n(byId.size, 'library paper'));
  const plan = task('ideas', 'Test an idea', 'Try another explanation and write down what would change your mind.',
    n(project.ideas.length, 'idea'));
  const jot = task('idea', 'Capture an idea', 'Sketch a question or explanation while it is fresh.');
  const draft = task('writing', project.draft.trim() ? 'Continue drafting' : 'Start a draft',
    'Build an argument from your notes. Check citations before handing off to Writer.', n(view.draft.words, 'word'));
  const decide = task('decision', 'Open decision prompts',
    'Weigh options, state the limits and propose a next step. Saving updates this project’s brief.',
    `${filled} of ${BRIEF_FIELDS.length} answered`);
  const review = task('review', 'Review your brief', 'Link your conclusions to the evidence and turn your next step into a Home task.',
    `${filled} of ${BRIEF_FIELDS.length} answered`);
  const practice = task('practice', 'Recall without looking', 'Explain a passage in your own words. Reveal the source and rate your recall.',
    `${recalled} of ${entries} recalled`);
  const pack = task('export', 'Prepare a copy', 'Preview your brief, choose which details to include and save it with its references.');

  // Avoid unreachable steps in an empty library. Guide actions never import a
  // source, mark it checked or change a prompt mode without an explicit save.
  const gather = !hasPapers || !available ? choose : inspect;
  const ideas = project.ideas.length ? plan : jot;
  const evidence = entries ? verify : hasPapers ? note : undefined;
  const comparison = rows.length && !unassigned.length ? contrast : organize;
  // Writing, decisions and recall already end in Brief review. If every
  // source has been checked, describe that follow-up at the same stop.
  const beforeReview = evidence?.to === 'review' ? undefined : evidence ?? choose;
  const steps: Record<GuideGoal, (GuideStep | undefined)[]> = {
    read: [question, choose, hasPapers ? inspect : undefined, hasPapers ? note : undefined],
    compare: [!hasPapers && !entries ? question : undefined, gather, evidence, entries ? organize : undefined, rows.length && unassigned.length ? contrast : undefined],
    idea: [hasPapers ? topics : question, entries ? comparison : choose, ideas, project.ideas.length ? jot : plan],
    write: [project.question.trim() ? undefined : question, beforeReview, draft, review],
    decide: [decide, beforeReview, entries ? comparison : undefined, review, pack],
    recall: [gather, evidence?.to === 'review' ? undefined : evidence, entries ? practice : undefined, review],
  };
  return steps[goal].filter((step): step is GuideStep => !!step);
}

// Prompt templates for the copilot's multi-paper Q&A: built-in ones plus the user's own.
// A template fills the question box and adds its instructions to what the local model is told.

export interface PromptTemplate {
  id: string;
  name: string;
  /** Question placed in the Q&A box. */
  question: string;
  /** Extra instructions for the local model (the grounding rules always apply). */
  instructions: string;
  builtIn: boolean;
}

export const GROUNDING_RULES =
  'Answer only from the provided passages. End every sentence with the citation [@citekey, p.X] of the passage it comes from. If the passages do not answer the question, say so.';

export const BUILT_IN_PROMPT_TEMPLATES: readonly PromptTemplate[] = [
  {
    id: 'bi-methods',
    name: 'Compare research designs',
    question: 'How do these papers differ in research design, data, sample and measures?',
    instructions: 'Organise the answer paper by paper, then name the main design differences.',
    builtIn: true,
  },
  {
    id: 'bi-findings',
    name: 'Main findings and effect sizes',
    question: 'What are the main findings, with effect sizes or statistics where reported?',
    instructions: 'Quote numbers exactly as the passages give them; never estimate a number that is not stated.',
    builtIn: true,
  },
  {
    id: 'bi-mechanism',
    name: 'Theoretical mechanism',
    question: 'What theoretical mechanisms do these papers propose to explain their results?',
    instructions: 'Name each mechanism, the theory it draws on, and the causal chain the authors describe.',
    builtIn: true,
  },
  {
    id: 'bi-limitations',
    name: 'Limitations and boundary conditions',
    question: 'What limitations and boundary conditions do the authors report?',
    instructions: 'Separate limitations the authors state from conditions under which the findings may not hold.',
    builtIn: true,
  },
  {
    id: 'bi-disagree',
    name: 'Where the papers disagree',
    question: 'Where do these papers disagree or report conflicting results?',
    instructions: 'Pair each conflicting claim with its counter-claim. If the passages show no disagreement, say so plainly.',
    builtIn: true,
  },
  {
    id: 'bi-context',
    name: 'Samples and settings',
    question: 'Which samples, countries, industries and time periods do these papers study?',
    instructions: 'Give one line per paper; write "not stated" when a passage does not say.',
    builtIn: true,
  },
];

/** Reads saved user templates, dropping anything malformed. */
export function sanitizeUserTemplates(raw: unknown): PromptTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: PromptTemplate[] = [];
  for (const t of raw) {
    if (!t || typeof t !== 'object') continue;
    const r = t as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.question !== 'string') continue;
    if (!r.name.trim() || !r.question.trim()) continue;
    out.push({
      id: r.id,
      name: r.name.slice(0, 80),
      question: r.question.slice(0, 600),
      instructions: typeof r.instructions === 'string' ? r.instructions.slice(0, 1200) : '',
      builtIn: false,
    });
  }
  return out;
}

export function allPromptTemplates(user: readonly PromptTemplate[]): PromptTemplate[] {
  return [...BUILT_IN_PROMPT_TEMPLATES, ...user];
}

export function findPromptTemplate(user: readonly PromptTemplate[], id: string): PromptTemplate | undefined {
  return allPromptTemplates(user).find((t) => t.id === id);
}

/** System prompt for the local model: the grounding rules plus the chosen template's instructions. */
export function buildQaSystemPrompt(template: PromptTemplate | undefined): string {
  const extra = template?.instructions.trim();
  return extra ? `${GROUNDING_RULES} ${extra}` : GROUNDING_RULES;
}

/** Adds or replaces (same name, case-insensitive) a user template. Returns the new list and the saved id. */
export function upsertUserTemplate(
  user: readonly PromptTemplate[],
  name: string,
  question: string,
  instructions: string,
  makeId: () => string
): { list: PromptTemplate[]; id: string } | { error: string } {
  const n = name.trim();
  const q = question.trim();
  if (!n) return { error: 'Give the template a name.' };
  if (!q) return { error: 'Type a question first; the template saves it.' };
  if (BUILT_IN_PROMPT_TEMPLATES.some((t) => t.name.toLowerCase() === n.toLowerCase())) {
    return { error: `"${n}" is a built-in template name; choose another.` };
  }
  const existing = user.find((t) => t.name.toLowerCase() === n.toLowerCase());
  const id = existing?.id ?? makeId();
  const entry: PromptTemplate = { id, name: n.slice(0, 80), question: q.slice(0, 600), instructions: instructions.trim().slice(0, 1200), builtIn: false };
  const list = existing ? user.map((t) => (t.id === id ? entry : t)) : [...user, entry];
  return { list, id };
}

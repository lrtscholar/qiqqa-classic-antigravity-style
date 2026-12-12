import type { WordBlockDto } from './bridge';
import { html } from './html_util';
import { icon, type IconName } from './icons';

interface Outline {
  label: string;
  hint: string;
  glyph: IconName;
  sections: [string, string][];
}

const outlines: Outline[] = [
  {
    label: 'Literature synthesis', hint: 'Compare findings across papers.', glyph: 'book',
    sections: [
      ['Scope and question', 'Name the phenomenon, context and time period you are reviewing.'],
      ['Where studies agree', 'Group the strongest findings by claim. Cite each source next to its contribution.'],
      ['Contradictions', 'Which settings, measures or samples could explain the disagreement?'],
      ['Limits of the evidence', 'Identify what remains unobserved or poorly measured.'],
      ['Implications', 'What can a reader conclude, and what should they investigate next?'],
    ],
  },
  {
    label: 'Research idea', hint: 'Turn a puzzle into a test.', glyph: 'sparkles',
    sections: [
      ['The puzzle', 'Describe an observation that the current account cannot explain.'],
      ['Competing explanations', 'Which assumptions separate the alternatives?'],
      ['Distinct predictions', 'Give one prediction per explanation for the same setting.'],
      ['Research design', 'Specify units, measures, comparison and sources of bias.'],
      ['What would change my mind?', 'Which result would weaken your preferred explanation?'],
    ],
  },
  {
    label: 'Decision memo', hint: 'Weigh options and trade-offs.', glyph: 'review',
    sections: [
      ['Decision and audience', 'Who must decide what, and by when?'],
      ['Options and criteria', 'Include the current course of action and name the trade-offs.'],
      ['Evidence for and against', 'Cite the most relevant findings and examine their fit to this context.'],
      ['Recommendation and risks', 'State your choice, uncertainty and any conditions that would reverse it.'],
      ['Next action', 'Name an owner, a timeline and the outcome that would trigger a review.'],
    ],
  },
];

export function canStartOutline(blocks: WordBlockDto[]) {
  return !blocks.length || (blocks.length === 1 && blocks[0].kind === 'paragraph'
    && !blocks[0].text && !blocks[0].generatedList && !blocks[0].bold && !blocks[0].italic);
}

/** Prompts are placeholders. They never become manuscript text or citations. */
export function outlineBlocks(index: number) {
  const blocks: WordBlockDto[] = [];
  for (const [text, prompt] of outlines[index]?.sections ?? []) {
    blocks.push({ kind: 'heading', level: 1, text }, { kind: 'paragraph', text: '', prompt });
  }
  return blocks;
}

export function outlineChoices() {
  return html`<section class="ww-starters" data-ww-starters aria-label="Writing outlines">
    <div class="ww-idea-line"><strong>Start with an outline</strong><span class="rs-muted">Optional · Editable headings and prompts</span></div>
    <div class="ww-choices">
      ${outlines.map(({ glyph, label, hint, sections }, i) => html`<button data-ww-outline="${i}" type="button">
        <span class="ww-outline-icon">${icon(glyph, 20)}</span>
        <strong>${label}</strong><span class="rs-muted">${hint}</span>
        <span class="ww-sections">${sections.length} sections ${icon('arrow_right', 14)}</span>
      </button>`)}
    </div>
  </section>`;
}

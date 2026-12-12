import { isChapterSource } from './source_metadata';
import { pdfPageWarning, pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import {
  sameProjectVersion, sourceLocator, STANCES, verbatimText, verifiedProject, type Evidence, type RecallRating, type RecallReview,
} from './research_project';
import { rateRecall, recallAnswer, recallQuestion, recallQueue, RATING_LABELS } from './research_recall';
import {
  emptyPanel, formError, paperTitle, plural, sampleTag, selectionSources, type SelectionHandoff, type Studio, type VerifyDraft,
} from './research_shared';

const ratings = Object.keys(RATING_LABELS) as RecallRating[];
const attempts = new Map<string, { entry: Evidence; answer: string }>();

function progress(reviews: RecallReview[], total: number) {
  const counts = ratings.map((key) => reviews.filter((r) => r.rating === key).length);
  return html`<aside class="rs-panel rs-recall-summary">
    <h3>Latest self-ratings</h3>
    <div class="rs-stat"><strong>${reviews.length}</strong> of ${total} practiced</div>
    ${ratings.map((rating, i) => html`<div class="rs-recall-count" data-rating="${rating}">
      <span>${RATING_LABELS[rating]}</span><b>${counts[i]}</b>
      <progress aria-label="${RATING_LABELS[rating]}" value="${counts[i]}" max="${total}"></progress>
    </div>`)}
    <small>Start with the hardest items. Give yourself credit when you can explain the evidence and how it bears on the question.</small>
    <button class="rs-button" data-decks>${icon('cards', 17)} Open flashcard studio</button>
  </aside>`;
}

/** Immediate, self-rated retrieval practice. Only the latest saved response is kept per
 * entry. Scheduled reviews stay in the existing FSRS flashcard studio. */
export function mountPractice(host: HTMLElement, studio: Studio): void {
  const { options, project } = studio;
  if (!project.evidence.length) {
    setHtml(host, emptyPanel('Practice with your own evidence',
      'Save a passage or a reading note. Test what you remember, then check it against the source.',
      html`<button class="rs-button is-primary" data-evidence>${icon('quote', 17)} Go to Evidence</button>`));
    host.querySelector('[data-evidence]')!.addEventListener('click', () => studio.navigate('evidence'));
    return;
  }
  let queue = recallQueue(project.evidence, project.reviews);
  let index = 0;
  const render = (moveFocus = false) => {
    const shown = studio.project;
    const { reviews, evidence } = shown;
    const missed = recallQueue(evidence, reviews, true);
    const e = queue[index];
    const summary = progress(reviews, evidence.length);
    setHtml(host, html`<div class="rs-practice">
      <div class="rs-heading-row"><h2>Recall practice</h2>
        <button class="rs-button" data-evidence>Review evidence</button></div>
      <div class="rs-practice-columns"><section class="rs-panel rs-recall" data-assess></section>${summary}</div>
    </div>`);
    host.querySelector('[data-evidence]')!.addEventListener('click', () => studio.navigate('evidence'));
    host.querySelector('[data-decks]')!.addEventListener('click', () => options.onTool('anki'));
    const panel = host.querySelector<HTMLElement>('[data-assess]')!;
    if (!e) {
      setHtml(panel, html`<div class="rs-complete">
        <span class="rs-kicker">Session complete</span><h3 tabindex="-1">${plural(index, 'passage')} practiced</h3>
        <p>${missed.length ? `${plural(missed.length, 'item')} rated Again or Partial in this project.`
          : 'Every passage now has a Recalled rating. Try again later to check what stuck.'}</p>
        <div class="rs-actions">
          ${missed.length > 0 && html`<button class="rs-button is-primary" data-missed>Practice missed items</button>`}
          <button class="rs-button" data-all>Practice all</button></div>
      </div>`);
      const restart = (onlyMissed: boolean) => {
        queue = recallQueue(evidence, reviews, onlyMissed);
        index = 0;
        render(true);
      };
      panel.querySelector('[data-missed]')?.addEventListener('click', () => restart(true));
      panel.querySelector('[data-all]')!.addEventListener('click', () => restart(false));
      panel.querySelector('h3')?.focus();
      return;
    }
    const doc = studio.byId.get(e.docId);
    const title = doc ? paperTitle(doc) : e.title;
    const prompt = recallQuestion(e, title, isChapterSource(doc) || e.locator === 'chapter');
    const prior = reviews.find((r) => r.evidenceId === e.id);
    const key = JSON.stringify([options.libraryId, project.id, e.id]);
    // A corrected passage can keep the same ID. Never offer the earlier
    // answer as an attempt at the replacement.
    const attempt = attempts.get(key);
    const earlier = attempt && JSON.stringify(attempt.entry) !== JSON.stringify(e) ? attempt : undefined;
    const text = earlier ? '' : attempt?.answer ?? '';
    const verifySource = selectionSources(studio, [e.docId]);
    setHtml(panel, html`<div class="rs-heading-row">
      <span class="rs-kicker">Passage ${index + 1} of ${queue.length}</span>
      <span class="rs-muted">${sampleTag(e.docId)} ${prior ? `${plural(prior.attempts, 'attempt')} · ${RATING_LABELS[prior.rating]}` : 'First attempt'}</span></div>
      <progress class="rs-progress" value="${index}" max="${queue.length}" aria-label="Passages practiced in this session"></progress>
      <h3 class="rs-prompt-text" tabindex="-1">${prompt}</h3>
      <label>Your answer (optional)<textarea rows="4" data-answer placeholder="Recall the finding and one limitation, or answer aloud.">${text}</textarea></label>
      ${earlier && html`<details><summary>Unsaved answer to the earlier passage</summary>
        <label>Earlier answer<textarea rows="3" data-earlier-answer readonly>${earlier.answer}</textarea></label>
        <small>Copy this answer before starting a new attempt or closing this window.</small>
      </details>`}
      <button class="rs-button is-primary" data-show>Reveal evidence ${icon('arrow_right', 16)}</button>
      <div data-solution hidden></div>`);
    const answer = panel.querySelector<HTMLTextAreaElement>('[data-answer]')!;
    answer.addEventListener('input', () => {
      if (answer.value) attempts.set(key, { entry: e, answer: answer.value });
      else attempts.delete(key);
    });
    const reveal = panel.querySelector<HTMLButtonElement>('[data-show]')!;
    reveal.addEventListener('click', () => {
      reveal.hidden = true;
      answer.readOnly = true;
      const solution = panel.querySelector<HTMLElement>('[data-solution]')!;
      solution.hidden = false;
      setHtml(solution, html`<article class="rs-entry" data-stance="${e.stance}">
        <h4 tabindex="-1">${STANCES[e.stance]} · ${e.kind} · ${e.checked ? 'Source checked' : 'Source unchecked'}</h4>
        <p class="rs-passage">${e.text}</p>
        ${e.interpretation && html`<p class="rs-response"><strong>My interpretation</strong> ${e.interpretation}</p>`}
        ${prior?.answer && html`<details><summary>Previous answer</summary><p>${prior.answer}</p></details>`}
        ${doc && pdfSourceAvailable(doc, e) ? html`<div class="rs-actions"><button class="rs-link" data-source>${icon('book', 15)} ${title}${e.page ? ` · ${sourceLocator(e.page, isChapterSource(doc))}` : ''}</button>
          <button class="rs-button" data-card>Make flashcard</button></div>` : html`<small>${doc ? pdfPageWarning(doc, e) ?? UNAVAILABLE_PDF : 'Source no longer in this library'}</small>`}
      </article>
      <p>How much did you remember? Your rating saves this answer.</p>
      <p id="rs-practice-error" data-rs-error hidden role="alert" class="rs-error"></p>
      <div class="rs-actions" data-recovery-actions hidden>
        <button class="rs-button" data-select-answer>Select answer</button>
        <button class="rs-button" data-review-latest aria-describedby="rs-practice-error">Review latest evidence</button>
      </div>
      <div class="rs-actions">${ratings.map((r) => html`<button class="rs-button" data-rating="${r}">${RATING_LABELS[r]}</button>`)}</div>`);
      solution.querySelector('h4')?.focus();
      // A stale step normally refreshes Studio. Here the revealed answer
      // must stay selectable until the learner explicitly chooses to review.
      const current = (expected = shown) => {
        if (!solution.isConnected || !options.isCurrent()) return false;
        const live = verifiedProject(options.libraryId, expected);
        return !!live && sameProjectVersion(live, expected);
      };
      const verify: VerifyDraft = (commit) => verifySource(() => current() && commit());
      const recovery = solution.querySelector<HTMLElement>('[data-recovery-actions]')!;
      const select = solution.querySelector<HTMLButtonElement>('[data-select-answer]')!;
      const latest = solution.querySelector<HTMLButtonElement>('[data-review-latest]')!;
      select.addEventListener('click', () => {
        answer.focus();
        answer.select();
      });
      latest.addEventListener('click', async () => {
        if (!options.isCurrent()) return options.onRefresh();
        latest.disabled = true;
        // A source revision can be visible on disk before a catalog event.
        await options.refreshSources();
        latest.disabled = false;
        if (solution.isConnected) studio.refresh('[data-answer]');
        else if (document.activeElement === document.body) {
          document.querySelector<HTMLTextAreaElement>('.rs-practice [data-answer]')?.focus();
        }
      });
      const recover = (message: string) => {
        if (!solution.isConnected) return;
        formError(solution, message + (answer.value
          ? ' Your answer is still here. Select and copy it before reviewing the latest evidence.'
          : ' Review the latest evidence before trying again.'));
        select.hidden = !answer.value;
        recovery.hidden = false;
        latest.focus();
      };
      const handoff = (selector: string, message: string, send: SelectionHandoff) => {
        const button = solution.querySelector<HTMLButtonElement>(selector);
        button?.addEventListener('click', async () => {
          if (solution.getAttribute('aria-busy') === 'true') return;
          if (!current()) return recover(message);
          solution.setAttribute('aria-busy', 'true');
          button.setAttribute('aria-busy', 'true');
          const guard: VerifyDraft = async (commit) => {
            const ok = await verify(commit);
            if (!ok) recover(message);
            return ok;
          };
          try {
            // The Knowledge writer runs this same check again immediately
            // before insertion. Wait outside the catalog's read transaction.
            let pending: void | Promise<void> = undefined;
            await guard(() => {
              pending = send(guard);
              return true;
            });
            await pending;
          } finally {
            button.removeAttribute('aria-busy');
            solution.removeAttribute('aria-busy');
          }
        });
      };
      handoff('[data-source]', 'Could not verify this source.', () => options.onOpen(e.docId, e.page, verbatimText(e), e.pdfId));
      if (doc) handoff('[data-card]', 'Could not create a flashcard from this version of the passage.',
        (guard) => options.onCard(doc, prompt, recallAnswer(e, isChapterSource(doc)), e.id, guard));
      solution.querySelectorAll<HTMLButtonElement>('button[data-rating]').forEach((button) =>
        button.addEventListener('click', async () => {
          if (solution.getAttribute('aria-busy') === 'true') return;
          const failure = 'Could not save this rating.';
          if (!current()) return recover(failure + ' The project changed or could not be verified.');
          solution.setAttribute('aria-busy', 'true');
          const updated = rateRecall(reviews, e.id, button.dataset.rating as RecallRating, answer.value);
          const saved = await studio.save({ reviews: updated }, [], undefined, verify);
          solution.removeAttribute('aria-busy');
          if (!saved) return recover(failure);
          if (!current(studio.project)) return recover('The project changed after this rating was saved.');
          attempts.delete(key);
          index++;
          render(true);
        }));
    });
    if (moveFocus) panel.querySelector('h3')?.focus();
  };
  render();
}

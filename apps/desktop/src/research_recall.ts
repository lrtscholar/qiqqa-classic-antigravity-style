import { sourceLocator, STANCES, type Evidence, type RecallRating, type RecallReview } from './research_project';

export const RATING_LABELS: Record<RecallRating, string> = {
  again: 'Again', partial: 'Partial', recalled: 'Recalled',
};

export function recallQuestion(e: Evidence, title: string, chapter = e.locator === 'chapter'): string {
  const location = e.page ? ` ${chapter ? 'in chapter' : 'on page'} ${e.page}` : '';
  return e.claim ? `How does “${title}” bear on this claim? ${e.claim}`
    : `What did you record from “${title}”${location}?`;
}

export function recallAnswer(e: Evidence, chapter = e.locator === 'chapter'): string {
  const label = [STANCES[e.stance], e.kind, sourceLocator(e.page, chapter), e.checked ? '' : 'Source unchecked']
    .filter(Boolean).join(' · ');
  return [label, e.text, e.interpretation ? `My interpretation — ${e.interpretation}` : ''].filter(Boolean).join('\n\n');
}

/** Review the weakest items first, with older attempts first at the same rating.
 * Untested evidence sits between partial recall and previously successful recall. */
export function recallQueue(evidence: Evidence[], reviews: RecallReview[], missedOnly = false): Evidence[] {
  const byId = new Map(reviews.map((r) => [r.evidenceId, r]));
  const rank = { again: 0, partial: 1, new: 2, recalled: 3 };
  const order = (r?: RecallReview) => rank[r?.rating ?? 'new'];
  return evidence.filter((e) => !missedOnly || order(byId.get(e.id)) < rank.new)
    .sort((a, b) => {
      const before = byId.get(a.id);
      const after = byId.get(b.id);
      return order(before) - order(after) || (before?.reviewedAt ?? '').localeCompare(after?.reviewedAt ?? '');
    });
}

export function rateRecall(reviews: RecallReview[], evidenceId: string, rating: RecallRating, answer: string, now = new Date()): RecallReview[] {
  const previous = reviews.find((r) => r.evidenceId === evidenceId);
  return [
    { evidenceId, answer: answer.trim(), rating, reviewedAt: now.toISOString(), attempts: (previous?.attempts ?? 0) + 1 },
    ...reviews.filter((r) => r.evidenceId !== evidenceId),
  ];
}

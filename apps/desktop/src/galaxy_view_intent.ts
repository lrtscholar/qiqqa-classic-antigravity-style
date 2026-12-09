// "Suggest from PDF" in the galaxy's citation-link editor: reads the citing paper's PDF text on
// this device and suggests supporting / contrasting / mentioning from the sentences that cite the
// other paper (citation_intent.ts). The suggestion only pre-selects the link type; the user sees
// the sentence it came from and can pick another type before linking, or change it later.

import type { DocRecord } from './bridge';
import { describeSuggestion, relationForIntent, suggestCitationIntent, type IntentSuggestion } from './citation_intent';
import { html, setHtml } from './html_util';

/** Pages of the citing PDF read for citing sentences. The reference list, when it is among them, is cut off by its heading and by the look of its entries (citation_intent.ts). */
const PAGES_READ = 60;

export interface PendingSuggestion {
  srcDocId: string;
  dstDocId: string;
  relation: 'supports' | 'contrasts' | 'cites';
  suggestion: IntentSuggestion;
}

/**
 * Wires the suggest button. Returns the current suggestion (if it still matches the chosen
 * papers), so the link can be stored as "suggested" when the user keeps the suggested type.
 */
export function wireIntentSuggestion(card: HTMLElement, docs: DocRecord[], onToast: (m: string) => void): () => PendingSuggestion | null {
  let pending: PendingSuggestion | null = null;
  const out = card.querySelector<HTMLElement>('#s3g-edge-suggestion');
  const srcSel = card.querySelector<HTMLSelectElement>('#s3g-edge-src');
  const dstSel = card.querySelector<HTMLSelectElement>('#s3g-edge-dst');
  const relSel = card.querySelector<HTMLSelectElement>('#s3g-edge-rel');
  const btn = card.querySelector<HTMLButtonElement>('#s3g-edge-suggest');
  const show = (body: ReturnType<typeof html>) => {
    if (out) setHtml(out, body);
  };
  const clear = () => {
    pending = null;
    if (out) out.replaceChildren();
  };
  srcSel?.addEventListener('change', clear);
  dstSel?.addEventListener('change', clear);
  btn?.addEventListener('click', async () => {
    const src = docs.find((d) => d.id === srcSel?.value);
    const dst = docs.find((d) => d.id === dstSel?.value);
    if (!src || !dst || src.id === dst.id) {
      onToast('Pick the citing paper (first) and the cited paper (second).');
      return;
    }
    if (src.doc_kind !== 'pdf') {
      show(html`<span class="lc-intent-note">"${src.title.slice(0, 60)}" has no PDF to read, so there is no suggestion. Choose the link type yourself.</span>`);
      return;
    }
    btn.disabled = true;
    const relAtStart = relSel?.value;
    const stale = () => srcSel?.value !== src.id || dstSel?.value !== dst.id;
    show(html`<span class="lc-intent-note">Reading the PDF of "${src.title.slice(0, 60)}"…</span>`);
    try {
      const { probePdf } = await import('./pdf_text_probe');
      const probe = await probePdf(src, PAGES_READ);
      // The user may have picked other papers while the PDF was read: drop this result then.
      if (stale()) return;
      if (!probe) {
        show(html`<span class="lc-intent-note">The PDF could not be read, so there is no suggestion. Choose the link type yourself.</span>`);
        return;
      }
      const s = suggestCitationIntent(probe.text, { authors: dst.authors_display, year: dst.year });
      if (!s) {
        show(html`<span class="lc-intent-note">No sentence in this PDF cites ${dst.authors_display.split(/[;,]/)[0] || 'the paper'} (${String(dst.year ?? 'n.d.')}) by author and year (numbered citations cannot be matched). Choose the link type yourself.</span>`);
        return;
      }
      const relation = relationForIntent(s.intent);
      pending = { srcDocId: src.id, dstDocId: dst.id, relation, suggestion: s };
      // Pre-select only if the user has not picked a type themselves while the PDF was read.
      if (relSel && relSel.value === relAtStart) relSel.value = relation;
      show(html`<div class="lc-intent-box">
        <div><strong class="lc-intent-badge lc-intent-${s.intent}">${s.intent}</strong> ${describeSuggestion(s).replace(/^Suggested: \w+ /, '')}</div>
        <blockquote class="lc-intent-quote" tabindex="0">${s.evidence}</blockquote>
      </div>`);
    } catch (err) {
      pending = null;
      if (stale()) return;
      const why = err instanceof Error ? err.message : String(err);
      show(html`<span class="lc-intent-note">The suggestion failed (${why}). Choose the link type yourself.</span>`);
      onToast(`Could not suggest a link type: ${why}`);
    } finally {
      btn.disabled = false;
    }
  });
  return () => (pending && pending.srcDocId === srcSel?.value && pending.dstDocId === dstSel?.value ? pending : null);
}

/**
 * The intent fields stored on a new link. 'suggested' only when the user kept the suggested type
 * for the same two papers; a type they picked instead is 'user'. No suggestion: no fields.
 */
export function edgeIntentFields(
  pending: PendingSuggestion | null,
  srcDocId: string,
  dstDocId: string,
  chosen: string
): { intentSource?: 'suggested' | 'user'; evidence?: string } {
  if (!pending || pending.srcDocId !== srcDocId || pending.dstDocId !== dstDocId) return {};
  return { intentSource: pending.relation === chosen ? 'suggested' : 'user', evidence: pending.suggestion.evidence };
}

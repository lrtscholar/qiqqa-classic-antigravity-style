import type { DocRecord, WordDocumentModelDto } from './bridge';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { CSL_LOCATOR_TYPES } from './qiqqa_incite_state';
import { wordCitationPlan, wordOccurrence, wordSourceIndex, type WordSite } from './word_citation_plan';
import { projectWordEdits, reformatWordReferences } from './word_citations';
import { compactCaptures, overlaps, verifiedCaptures, type WordCluster } from './writing_ranges';
import { citationLocator, WRITER_KEY } from './writing_citations';

export type ReviewSite = WordSite & { block: number };
type Choice = 'original' | 'current' | 'literal';

function owners(site: ReviewSite, docs: DocRecord[]) {
  const byKey = wordSourceIndex(docs);
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  return site.keys.map((key, i) => {
    const id = site.docIds?.[i] ?? site.owners?.[i];
    const current = byKey.get(key.toLowerCase());
    const known = id === undefined ? current : byId.get(id);
    const original = known && WRITER_KEY.test(known.citekey) && byKey.get(known.citekey.toLowerCase())?.id === known.id
      ? known : undefined;
    return { key, original, current, conflict: id !== undefined && current?.id !== id };
  });
}

/** A review changes only the selected keys. Retain authored delimiters,
 * including a bare @key. When converting a placeholder just before an
 * independent "(p. 7)", a spaced group keeps that prose outside the marker. */
function reviewedMarker(site: ReviewSite, keys: string[], following: string) {
  if (site.kind === 'author' && !site.cluster) {
    let i = 0;
    return site.text.replace(/@[A-Za-z0-9_:-]+/g, () => '@' + keys[i++]);
  }
  const group = keys.map((k) => '@' + k).join('; ');
  return keys.length === 1 && citationLocator(']' + following) ? '[ ' + group + ' ]' : '[' + group + ']';
}

/** Build the exact replacement on a copy. A failed review must leave both
 * the author's text and all other citation origins intact. */
export function reviewedWord(
  model: WordDocumentModelDto, site: ReviewSite, docs: DocRecord[], choice: Choice, numeric: boolean, cluster?: WordCluster,
  selection?: { start: number; end: number },
) {
  const draft = structuredClone(model);
  const block = draft.blocks[site.block];
  let start = site.start, end = start + site.text.length;
  if (!block || block.kind === 'table' || block.kind === 'quote' || block.generatedList ||
      start < 0 || !site.text || !block.text.startsWith(site.text, start)) return;
  const captured = verifiedCaptures(block.text, block.captured);
  const existing = block.formatted ?? [];
  if (choice !== 'literal' && site.checkExtent) {
    if (!selection || !Number.isSafeInteger(selection.start) || !Number.isSafeInteger(selection.end) ||
        selection.start < 0 || selection.start > start || selection.end < end || selection.end > block.text.length) return;
    const plan = wordCitationPlan(draft, docs, true);
    const others = [...plan.unresolved, ...plan.spans].filter((s) => s.block === site.block && (s.start !== start || s.text !== site.text));
    if (overlaps(others, selection.start, selection.end) || existing.some((r) => !overlaps([r], start, end) &&
        overlaps([r], selection.start, selection.end))) return;
    start = selection.start;
    end = selection.end;
  }
  const active = existing.filter((r) => overlaps([r], start, end));
  if (active.some((r) => r.start < start || r.start + r.text.length > end)) return;
  block.formatted = existing.filter((r) => !active.includes(r));
  if (choice === 'literal') {
    // Keep any evidence already pasted into a damaged label independently.
    const literal = [...captured];
    let cursor = start;
    for (const range of captured) {
      if (range.start >= end) break;
      if (range.start > cursor) literal.push({ start: cursor, text: block.text.slice(cursor, range.start) });
      cursor = Math.max(cursor, range.start + range.text.length);
    }
    if (cursor < end) literal.push({ start: cursor, text: block.text.slice(cursor, end) });
    block.captured = compactCaptures(block.text, literal.sort((a, b) => a.start - b.start));
    return draft;
  }
  if (overlaps(captured, start, end)) return;
  const sources = owners(site, docs).map((c) => c[choice]);
  if (!sources.every((d): d is DocRecord => !!d && WRITER_KEY.test(d.citekey))) return;
  const keys = sources.map((d) => d.citekey);
  const docIds = sources.map((d) => d.id);
  if (cluster && (cluster.items.length !== keys.length || cluster.items.some((item) =>
    [item.prefix, item.suffix, item.locatorValue].some((value) => /\[@|[\r\n]/.test(value))))) return;
  const generated = !!cluster || site.kind === 'generated';
  const replacement = generated ? keys.map((k) => '[@' + k + ']').join(' ')
    : reviewedMarker(site, keys, block.text.slice(end, end + 48));
  if (!projectWordEdits(block, [{ start, end, replacement }])) return;
  const priorSource = site.source ?? (active.length === 1 ? active[0].source : undefined);
  const source = priorSource?.docId === docIds[0] ? { ...priorSource } : undefined;
  if (source && (cluster || site.cluster)) {
    const item = cluster?.items[0];
    const page = item && /^(?:page|chapter)$/.test(item.locatorType) && /^([1-9]\d*)(?:[–-]\d+)?$/.exec(item.locatorValue);
    if (page && Number.isSafeInteger(Number(page[1]))) source.page = Number(page[1]);
    else delete source.page;
  }
  (block.formatted ??= []).push({ start, text: replacement, keys, docIds, ...(source && { source }),
    ...((site.possibleQuote || active.some((ref) => ref.quoteApproved)) && { quoteApproved: true }),
    ...(!generated && { markerOnly: true }), ...(cluster && { keepLabel: true, cluster }) });
  block.formatted.sort((a, b) => a.start - b.start);
  const matched = (offset: number, value: string) => wordCitationPlan(draft, docs).spans.find((s) =>
    s.block === site.block && s.start === offset && s.text === value && s.docIds.length === docIds.length &&
    s.docIds.every((id, i) => docIds[i] === id) && s.keys.every((key, i) => keys[i] === key));
  if (!matched(start, replacement)) return;
  let offset = start, value = replacement;
  reformatWordReferences(draft, docs, numeric ? 'ieee' : 'apa', true, (index, edits) => {
    if (index !== site.block) return;
    for (const edit of edits) {
      if (edit.end <= start) offset += edit.replacement.length - (edit.end - edit.start);
      if (edit.start === start) value = edit.replacement;
    }
  });
  // Validate the displayed label as well as the intermediate raw marker.
  // An affix must never turn a successful review into an inactive citation.
  const final = matched(offset, value);
  if (!final || cluster && (!final.keepLabel || JSON.stringify(final.cluster) !== JSON.stringify(cluster))) return;
  return draft;
}

export function wordReviewContext(model: WordDocumentModelDto, site: ReviewSite) {
  const block = model.blocks[site.block];
  const occurrence = wordOccurrence(block, site);
  const prose = (site.damaged || site.possibleQuote || occurrence) && block.kind !== 'table' ? block.text : '';
  const end = site.start + site.text.length;
  return { occurrence, before: prose.slice(Math.max(0, site.start - 80), site.start), after: prose.slice(end, end + 80) };
}

export function reviewWordCitation(
  model: WordDocumentModelDto, site: ReviewSite, docs: DocRecord[], numeric: boolean,
  current: () => boolean, apply: (draft: WordDocumentModelDto) => void,
) {
  const rows = owners(site, docs);
  const signature = JSON.stringify(rows.map((r) => [r.original?.id, r.original?.citekey, r.current?.id]));
  const changed = rows.some((r) => r.conflict);
  const conflict = changed || !!site.possibleQuote;
  const restore = (!site.possibleQuote || changed) && rows.every((r) => !!r.original);
  const reassign = conflict && rows.every((r) => !!r.current);
  const editable = restore || reassign;
  const unresolved = site.owners?.includes('') || site.docIds?.includes('');
  const { occurrence, before, after } = wordReviewContext(model, site);
  const warning = site.possibleQuote && reassign
    ? 'This marker may belong to a quotation. Check the passage before linking the source, or keep the text literal.'
    : !unresolved ? 'A key changed or belongs to another paper. Check each title before choosing a source.'
    : reassign ? 'A key had no unique saved source. Check the current owner before accepting it.'
    : 'A key has no unique source. Make it unique in the library, then review it here, or keep the text literal.';
  openStudioModal({
    id: 'ww-review', title: conflict || site.damaged ? 'Review citation' : 'Edit citation', width: '580px',
    render: (body, modal) => {
      body.classList.add('rs-scope', 'ww-review');
      setHtml(body, html`
        <p>Block ${site.block + 1}${occurrence && ' · ' + occurrence} · Current text</p>
        <blockquote>${before}<mark>${site.text}</mark>${after}</blockquote>
        ${site.damaged && html`<p role="alert">The label was edited by hand. Check the saved details below before replacing the text shown above.</p>`}
        ${site.checkExtent && editable && html`<label>We could not identify the full label. Select the marker and any old display text to replace.
          <textarea data-ww-range readonly rows="4" aria-label="Citation text to replace"></textarea>
        </label>
        <label><input type="checkbox" data-ww-confirm> Replace exactly the selection shown above</label>`}
        ${site.keepLabel && !site.cluster && html`<p role="alert">This custom label has no saved locator fields. Enter its details below or keep the text literal.</p>`}
        ${conflict && html`<p role="alert">${warning}</p>`}
        ${rows.map((row, i) => {
          const item = site.cluster?.items?.[i];
          return html`<fieldset data-ww-item="${i}">
            <legend>@${row.key}</legend>
            <strong>${row.original ? row.original.title : 'No unique saved source'}</strong>
            ${row.conflict && html`<p>Current key owner · ${row.current?.title || 'Missing or ambiguous'}</p>`}
            ${editable && html`<div class="ww-review-row">
              <label>Locator type<select data-ww-type>${CSL_LOCATOR_TYPES.map((type) => html`
                <option value="${type}" ${type === item?.locatorType && html`selected`}>${type}</option>`)}</select></label>
              <label>Locator<input data-ww-locator value="${item?.locatorValue ?? ''}"></label>
              <label>Prefix<input data-ww-prefix value="${item?.prefix ?? ''}"></label>
              <label>Suffix<input data-ww-suffix value="${item?.suffix ?? ''}"></label>
            </div>
            <label><input type="checkbox" data-ww-omit ${item?.suppressAuthor && html`checked`}> Omit author in parentheses</label>`}
          </fieldset>`;
        })}
        ${editable && rows.length === 1 && html`<label><input type="checkbox" data-ww-narrative ${site.cluster?.narrative && html`checked`}> Narrative citation in author–year style</label>`}
        <p role="status"></p>
        <div class="rs-actions">
          <button class="rs-button" data-ww-cancel>Cancel</button>
          <button class="rs-button" data-ww-choice="literal">Keep as literal text</button>
          ${reassign && html`<button class="rs-button" data-ww-choice="current">Use current key owner</button>`}
          ${restore && html`<button class="rs-button is-primary" data-ww-choice="original">${conflict ? 'Restore saved source' : 'Apply citation'}</button>`}
        </div>`);
      body.querySelector('[data-ww-cancel]')!.addEventListener('click', modal.close);
      const status = body.querySelector('[role=status]')!;
      const range = body.querySelector<HTMLTextAreaElement>('[data-ww-range]');
      const confirm = body.querySelector<HTMLInputElement>('[data-ww-confirm]');
      const block = model.blocks[site.block];
      let selection = { start: site.start, end: site.start + site.text.length };
      if (range && confirm && block.kind !== 'table') {
        range.value = block.text;
        range.setSelectionRange(selection.start, selection.end);
        range.addEventListener('select', () => {
          // Chrome also dispatches select on blur of an unchanged range.
          if (range.selectionStart === selection.start && range.selectionEnd === selection.end) return;
          selection = { start: range.selectionStart, end: range.selectionEnd };
          confirm.checked = false;
          body.querySelector('blockquote')!.textContent = range.value.slice(selection.start, selection.end);
        });
      }
      body.querySelectorAll<HTMLButtonElement>('[data-ww-choice]').forEach((button) => {
        button.addEventListener('click', () => {
          if (!current() || signature !== JSON.stringify(owners(site, docs).map((r) => [r.original?.id, r.original?.citekey, r.current?.id]))) {
            status.textContent = 'The draft or library changed. Close this dialog and review the citation again.';
            return;
          }
          const choice = button.dataset.wwChoice as Choice;
          let cluster: WordCluster | undefined;
          if (choice !== 'literal') {
            const items = Array.from(body.querySelectorAll('[data-ww-item]'), (field) => ({
              locatorType: field.querySelector<HTMLSelectElement>('[data-ww-type]')!.value,
              locatorValue: field.querySelector<HTMLInputElement>('[data-ww-locator]')!.value.trim(),
              prefix: field.querySelector<HTMLInputElement>('[data-ww-prefix]')!.value,
              suffix: field.querySelector<HTMLInputElement>('[data-ww-suffix]')!.value,
              suppressAuthor: field.querySelector<HTMLInputElement>('[data-ww-omit]')!.checked,
            }));
            if (items.some((it) => [it.locatorValue, it.prefix, it.suffix].some((s) => s.includes('[@')))) {
              status.textContent = 'Remove nested citation markers from the locator, prefix and suffix.';
              return;
            }
            const narrative = !!body.querySelector<HTMLInputElement>('[data-ww-narrative]')?.checked;
            if (site.kind === 'generated' || narrative || items.some((it) => it.locatorValue || it.prefix || it.suffix || it.suppressAuthor)) {
              cluster = { narrative, items };
            }
          }
          if (range && choice !== 'literal' && (!confirm?.checked || block.kind === 'table' || range.value !== block.text ||
              range.selectionStart !== selection.start || range.selectionEnd !== selection.end)) {
            status.textContent = 'Select the complete citation and confirm which text to replace.';
            return;
          }
          const next = reviewedWord(model, site, docs, choice, numeric, cluster, range ? selection : undefined);
          if (!next) {
            status.textContent = 'Check the source and surrounding text, or keep this passage literal.';
            return;
          }
          modal.close();
          apply(next);
        });
      });
    },
  });
}

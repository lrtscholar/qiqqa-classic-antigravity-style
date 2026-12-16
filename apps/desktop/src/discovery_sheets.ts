import { html } from './html_util';
import { icon, type IconName } from './icons';
import { type Card, type Citation, type Link, type Mode, fieldName, fields, kinds, premise, topics, transferNotes } from './discovery_core';
import { sourceUrl } from './discovery_sources';

export function button(action: string, title: string, glyph?: IconName, primary = false) {
  return html`<button type="button" class="rs-button ${primary ? 'is-primary' : ''}" data-dc="${action}">
    ${glyph && icon(glyph, 16)}${title}</button>`;
}

export function external(url: string, title: string) {
  const safe = sourceUrl(url);
  return safe ? html`<button type="button" class="rs-link" data-public="${safe}">${title} ${icon('popout', 14)}</button>`
    : html`<span>${title}</span>`;
}

function citation(s: Citation) {
  return html`<div class="dc-cite">${external(s.url, s.title)}<small>${s.locator}</small></div>`;
}

// The compass is decorative. Field bars below encode actual catalogue counts.
export function compass() {
  return html`<svg class="dc-compass" viewBox="-32 -32 64 64" aria-hidden="true" fill="none" stroke="currentColor">
    <circle r="28"/><circle r="23" stroke-dasharray="1.3 3.215" stroke-width="4"/>
    <path d="M-31 0H31M0 -31V31M-14 -14L14 14M-14 14L14 -14" opacity=".45"/>
    <g transform="rotate(31)"><path d="M0 -22L6 0L0 22L-6 0Z" fill="var(--rs-surface)"/>
    <path d="M0 -22L6 0H-6Z" fill="currentColor"/><circle r="2.6" fill="var(--rs-surface)"/></g>
  </svg>`;
}

function pairMeaning(item: Card, pair: Link) {
  if (!item.senses) return html`<p>${item.meaning}</p>`;
  const index = item.id === 'word-attention' ? 0 : item.id === 'word-control' || pair.a.id === 'lens-sediment-hysteresis' ? 2 : 1;
  const sense = item.senses[index];
  return html`<h4>${sense.tradition}</h4><p>${sense.meaning}</p>`;
}

function meaning(c: Card) {
  if (c.senses) return html`<div class="dc-columns">${c.senses.map((s, i) => html`<section>
    <div class="dc-label">${i === 0 ? 'Management' : 'Perspective ' + (i + 1)}</div>
    <h4>${s.tradition}</h4><p>${s.meaning}</p>
    <div class="dc-label">Unit</div><p>${s.unit}</p>
    <div class="dc-label">Evidence</div><p>${s.evidence}</p>
    <div class="dc-label">Premise</div><p>${s.assumption}</p>${citation(s.source)}
  </section>`)}</div><div class="dc-example"><strong>Try the distinction</strong><p>${c.example}</p></div>`;
  return html`<p class="dc-lede">${c.meaning}</p>
    <div class="dc-example"><strong>${c.kind === 'procedure' ? 'In practice' : 'An illustration'}</strong><p>${c.example}</p></div>
    <div class="dc-block"><h4>${c.kind === 'procedure' ? 'Why it works' : 'What becomes visible'}</h4><p>${c.distinction}</p></div>
    <div class="dc-sources"><div class="dc-label">Check the original</div>${c.sources.map(citation)}</div>`;
}

function interpretation(c: Card) {
  const note = transferNotes[c.id];
  return html`<div class="dc-block"><div class="dc-label">Question to reconsider</div><h3>${premise(c)}</h3>
    ${!c.senses && html`<p><b>Working premise</b> · ${c.assumption}</p>`}</div>
    <div class="dc-block"><div class="dc-label">Possible management transfer</div><p>${c.transfer}</p></div>
    <div class="dc-block"><h4>Where it breaks</h4><p>${c.limit}</p></div>
    ${note ? html`<div class="dc-example"><div class="dc-label">Guide assessment · ${note.rank} of 5</div>
      <h4>${note.verdict}</h4><p>${note.tension}</p><p>${note.judgment}</p>
      ${citation(note.source)}
      <button class="rs-link" data-query="${note.query}">Follow up on ${note.query} ${icon('search')}</button></div>` :
      html`<p class="rs-muted">Adoption in management is an open question. Look for different names for the same mechanism.</p>`}
    <div class="rs-actions">${button('prior:' + c.id, 'Check prior work', 'search')}
      ${c.keywords.slice(0, 3).map(t => html`<button class="rs-link" data-query="${t} management">${t}</button>`)}</div>`;
}

export function guideSheet(c: Card, mode: Mode, pair?: Link) {
  const open = mode === 'assumption' || mode === 'transfer';
  return html`<article class="dc-paper dc-sheet" tabindex="-1" data-sheet>
    <div class="rs-heading-row"><span class="dc-label">${pair ? 'Two fields · One relation' :
      c.senses ? 'One word · Three traditions' : c.tradition + '  /  ' + kinds[c.kind]}</span>
      ${button('keep', 'Add to notebook', 'bookmark')}</div>
    <h2>${pair?.relation || c.term}</h2>
    ${pair ? html`<div class="dc-columns">${[pair.a, pair.b].map(item => html`<section>
      <div class="dc-label">${item.tradition}</div><h3>${item.term}</h3>
      ${pairMeaning(item, pair)}
      ${button('read:' + item.id, 'Read entry', 'book')}</section>`)}</div>
      <div class="dc-example"><strong>Suggested connection</strong><p>${pair.common}</p></div>
      <div class="dc-block"><h4>Where the comparison ends</h4><p>${pair.limit}</p></div>
      <p class="rs-muted">This is an analogy. Open either entry for its underlying evidence and references.</p>`
    : html`${meaning(c)}
      <details class="dc-transfer" ${open && html`open`}><summary>Explore the interpretation and its limits</summary>
      ${interpretation(c)}</details>`}
    <div class="rs-actions">${button('sources:' + c.id, 'Research ' + c.term, 'search')}
      ${pair ? button('sources:' + pair.b.id, 'Research ' + pair.b.term, 'search')
        : button('connect:' + c.id, 'See the analogy', 'swap_h')}
    </div>
  </article>`;
}

const counts = new Map(fields.map(f => [f.id, topics.filter(t => t.fieldId === f.id).length]));
const maxCount = Math.max(...counts.values());

export function fieldMap(selected: number, explored: Set<number>) {
  return html`<div class="dc-map">${[...new Set(fields.map(f => f.domain))].map(d => html`<section>
    <h3>${d}</h3>${fields.filter(f => f.domain === d).map(f => {
      const n = counts.get(f.id)!;
      return html`<button data-field="${f.id}" aria-pressed="${String(f.id === selected)}">
        <span>${explored.has(f.id) ? '✓ ' : ''}${f.name}</span><b>${n}</b>
        <svg aria-hidden="true" width="100%" height="4" viewBox="0 0 100 4" preserveAspectRatio="none">
          <rect width="100" height="4" fill="var(--rs-line)"/><rect width="${100 * n / maxCount}" height="4" fill="currentColor"/>
        </svg></button>`;
    })}</section>`)}</div>`;
}

export function coverageLine(explored: Set<number>) {
  return html`<div class="dc-progress" aria-label="Fields with entries or recorded searches" role="group">
    ${fields.map(f => html`<button title="${f.name}" aria-label="${fieldName(f.id)} · ${explored.has(f.id) ? 'recorded' : 'unexplored'}"
      data-index-field="${f.id}" class="${explored.has(f.id) ? 'is-done' : ''}">${explored.has(f.id) ? '✓' : f.id}</button>`)}
  </div>`;
}

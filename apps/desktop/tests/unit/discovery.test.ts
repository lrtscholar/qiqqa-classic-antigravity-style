import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cards, coverage, fields, guideItems, links, premise, subfields, suggestions, surprise, topics } from '../../src/discovery_core.ts';
import { abstractClue, librarySearch, publicSearch, sourceUrl } from '../../src/discovery_sources.ts';
import { exportBook, fromGuide, fromLead } from '../../src/discovery_notebook.ts';
import { createResearchProject, parseResearchData } from '../../src/research_project.ts';

test('the offline OpenAlex index includes both subfields without topics and preserves stable topic IDs', () => {
  assert.deepEqual([fields.length, subfields.length, topics.length], [26, 252, 4516]);
  assert.equal(new Set(topics.map(t => t.id)).size, topics.length);
  assert.deepEqual(subfields.filter(s => !s.topics.length).map(s => s.id), ['1502', '3614']);
  assert.equal(suggestions(11, '1100', 'agri t10367')[0].name, 'Agricultural Innovations and Practices');
  assert.equal(suggestions(19, '', 'T10367').length, 0);
  assert.equal(suggestions(0, '', '').length, 4516);
});

test('every guide item has native references, a distinct premise, and a two-sided connection', () => {
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
  assert.equal(new Set(cards.map(premise)).size, cards.length);
  for (const c of cards) {
    assert.ok(fields.some(f => f.id === c.fieldId));
    assert.ok(c.sources.length && c.meaning && c.distinction && c.assumption && c.transfer && c.limit);
    if (c.senses) {
      assert.equal(c.senses.length, 3);
      assert.equal(c.senses[0].fieldId, 14);
      for (const s of c.senses) assert.ok(s.meaning && s.unit && s.evidence && s.assumption);
    }
    for (const s of c.sources) {
      assert.ok(s.title && s.locator);
      assert.ok(sourceUrl(s.url).startsWith('https://'));
    }
    assert.ok(links.some(l => l.a === c || l.b === c), c.term);
  }
  for (const l of links) assert.ok(l.a && l.b && l.a.id !== l.b.id && l.common && l.limit);
});

test('separate modes match different meanings, premises and underlying relationships', () => {
  assert.equal(guideItems('concept', 'tidal oceanography', 14)[0].card.term, 'Slack');
  assert.ok(guideItems('procedure', '').every(i => i.card.kind === 'procedure'));
  assert.equal(guideItems('analogy', 'missing data')[0].pair.b.term, 'Parallel segmentation');
  assert.equal(guideItems('assumption', 'continuous activity')[0].card.term, 'Disconformity');
  assert.ok(guideItems('transfer', '').length >= 20);
  const seen = new Set([cards[0].id]);
  for (let n = 1; n < cards.length; n++) {
    const c = surprise({ entries: [], visits: [] }, seen, cards[0].id, () => 0);
    assert.ok(!seen.has(c.id));
    seen.add(c.id);
  }
  assert.notEqual(surprise({ entries: [], visits: [] }, seen, cards[0].id).id, cards[0].id);
});

test('project data is backwards compatible, rejects corrupt notebook rows and escapes exported content', () => {
  const project = createResearchProject('Example', '', 'p');
  const input = { version: 1, libraries: [{ libraryId: 'l', activeId: 'p', projects: [project] }] };
  assert.ok(parseResearchData(input));
  const pair = links[0];
  const entry = { ...fromGuide(pair.a, 'analogy', pair), id: 'f', date: '2026-12-16', docId: 'PRIVATE-ID', checked: false,
    precedent: '', next: 'next\n![remote](https://example.org/tracker)' };
  const covered = coverage({ entries: [entry, fromGuide(cards.find(c => c.term === 'Slack'), 'concept')], visits: [] });
  assert.deepEqual(covered.fields, new Set([19, 12, 14, 26]));
  assert.ok(covered.saved.has(pair.b.id));
  assert.ok(entry.reference.includes(pair.a.sources[0].url) && entry.reference.includes(pair.b.sources[0].url));
  project.fieldbook = { entries: [entry], visits: [] };
  assert.ok(parseResearchData(input));
  const md = exportBook(project.fieldbook);
  assert.ok(md.includes('\n    ![remote]'));
  assert.ok(!md.includes('PRIVATE-ID'));
  project.fieldbook.entries.push(entry);
  assert.equal(parseResearchData(input), null);
  project.fieldbook.entries = [{ ...entry, checked: 'true' }];
  assert.equal(parseResearchData(input), null);
});

test('local discovery can find project passages and preserves locators without claiming verification', () => {
  const d = { title: 'Catalog', id: 'local-01', tags: [], auto_tags: [], abstract_text: 'general' };
  const e = { docId: d.id, text: 'an unusual observation', page: 20, checked: true };
  const result = librarySearch('unusual', [d], [e], 'Library');
  assert.equal(result.leads.length, 1);
  const note = fromLead(result.leads[0], 0, 'concept');
  assert.equal(note.locator, 'page 20');
  assert.equal(note.docId, d.id);
  assert.ok(!note.checked && !note.meaning);
  assert.equal(librarySearch('other', [d], [e], 'Project').leads.length, 0);
  assert.equal(abstractClue('A. This distinguishes slack from flow. B.', 'slack'), 'This distinguishes slack from flow.');
});

test('public search sends only the query, deduplicates exact DOI matches and handles partial failure', async () => {
  const local = [{ id: 'secret-library-id', doi: '10.1234/A', title: 'secret manuscript' }];
  const alex = { results: [{ title: 'first', doi: '10.1234/a' }, { title: 'second', primary_location: { landing_page_url: 'file:///no' } }] };
  const urls = [];
  const result = await publicSearch('timing & delay', local, async url => {
    urls.push(url);
    return url.includes('openalex') ? alex :
      { message: { items: [{ title: ['first'], DOI: '10.1234/A', author: [{ family: 'Field' }], issued: { 'date-parts': [[2024]] }, 'container-title': ['Journal'] }] } };
  });
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.ok(url.includes('timing%20%26%20delay'));
    assert.ok(!url.includes('secret'));
  }
  assert.equal(result.leads.length, 2);
  assert.equal(result.leads[0].origin, 'OpenAlex + Crossref');
  assert.match(result.leads[0].byline, /Field.*2024.*Journal/);
  assert.ok(fromLead(result.leads[0], 0, 'concept').reference.includes('Field'));
  assert.equal(result.leads[0].docId, local[0].id);
  assert.equal(result.leads[1].url, '');
  const partial = await publicSearch('test', [], async url => url.includes('openalex') ? alex : {});
  assert.match(partial.coverage, /Crossref unavailable/);
  assert.equal(partial.leads.length, 2);
  assert.equal(sourceUrl('https://name:password@example.org'), '');
  assert.equal(sourceUrl('javascript:alert(1)'), '');
});

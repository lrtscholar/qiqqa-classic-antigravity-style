import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { createResearchNote, vaultNoteRecords } from '../../src/knowledge_legacy_bridge.ts';
import { invalidateKnowledgeSuiteCache, loadSuiteState } from '../../src/knowledge_state.ts';
import { buildVaultGraphModel } from '../../src/knowledge_graph_model.ts';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown.ts';
import { computeUnlinkedMentions, linkUnlinkedMentionInNote } from '../../src/knowledge_mentions.ts';
import { listAnchoredBlocks, notesReferencingBlocksOf } from '../../src/knowledge_block_refs.ts';
import { notesLinkedTo } from '../../src/local_api_core.ts';
import { linkedNotePapers, noteBody, notePaperIndex, vaultRecord, wikiTargets } from '../../src/note_sources.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { DEFAULT_BRIEF_EXPORT, projectMarkdown, reviewProject } from '../../src/research_brief_core.ts';
import { evidenceNote } from '../../src/research_evidence.ts';
import { ideaNote } from '../../src/research_ideas.ts';
import { createResearchProject, type Evidence, type Idea } from '../../src/research_project.ts';
import { type Studio } from '../../src/research_shared.ts';
import { draftForNotes, evidenceFragment, writingCatalog } from '../../src/research_writing_core.ts';
import { MemoryKeyValueStore } from '../../src/studio_vault_core.ts';
import { bindDraftCitations } from '../../src/writing_bindings.ts';

const library = 'library+one';
const source = { ...SEED_DOCUMENTS[0], id: 'A(1)', citekey: 'Alpha', title: 'Data [T] and [[@Beta]] > 1' };
const other = { ...source, id: 'B', title: 'Unrelated source', citekey: 'Beta' };
const docs = [other, source];
const byId = new Map(docs.map((doc) => [doc.id, doc]));
const phrase = 'a * b * c, where x == y and p == q. See [[@Beta]].';
const fake = '[wrong](folio://doc/B?library=library%2Bone)';
const item: Evidence = {
  id: 'e', docId: source.id, page: 2, title: source.title, kind: 'Direct quote', text: phrase, checked: true,
  stance: 'supports', interpretation: fake, claim: 'Check [[@Beta]]', createdAt: '',
};
const project = { ...createResearchProject('Project [[@Beta]]'), question: fake, paperIds: [source.id], evidence: [item] };
const idea: Idea = { id: 'i', paperIds: [source.id], text: phrase, prompt: '[[Other note]]', nextStep: fake, stage: 'open', createdAt: '' };
const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryKeyValueStore() });
  invalidateKnowledgeSuiteCache();
});
afterEach(() => {
  resetLocalStoreForTests();
  invalidateKnowledgeSuiteCache();
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

function checkSavedSnapshot(linked: boolean) {
  invalidateKnowledgeSuiteCache();
  const obs = loadSuiteState().obsidian;
  const n = obs.notes.find((note) => note.id === obs.activeNoteId)!;
  const record = vaultNoteRecords().find((note) => note.id === n.id)!;
  assert.deepEqual(vaultRecord(n), record);
  const rendered = renderObsidianMarkdownToHtml(n.body, obs.notes, docs, 0, library, { libraryId: library, note: n });
  assert.ok(rendered.includes(phrase), rendered);
  assert.doesNotMatch(rendered, /data-fks-open-doc="B"|data-fks-create-note=|data-folio-prov="folio:\/\/doc\/B/);
  if (linked) assert.match(rendered, /data-folio-prov="folio:\/\/doc\/A%281%29\?/);
  else assert.doesNotMatch(rendered, /data-folio-prov=/);
  const mentions = computeUnlinkedMentions(n, [n], docs, library);
  assert.ok(!mentions.some((hit) => hit.matchedTerm === 'Beta'));
  assert.ok(!linkUnlinkedMentionInNote(n, 'Beta', '[[@Beta]]'));
  const renamed = { ...source, citekey: 'Renamed' };
  const many = [...Array.from({ length: 32 }, (_, i) => ({ ...other, id: 'f' + i, citekey: 'F' + i })), other, renamed];
  const expected = linked ? [source.id] : [];
  assert.deepEqual([...linkedNotePapers(record, notePaperIndex(many, library), library)], expected);
  assert.equal(notesLinkedTo([record], renamed, many, library).length, expected.length);
  assert.deepEqual(notesLinkedTo([record], other, many, library), []);
  assert.deepEqual(notesLinkedTo([record], renamed, many, 'other'), []);
  assert.deepEqual(notesLinkedTo([record], renamed, [...many, source], library), []);
  const graph = buildVaultGraphModel({ ...obs, graphShowPapers: true }, many, library);
  const targets = graph.edges.filter((e) => e.source === 'note:' + n.id && e.kind === 'cite').map((e) => e.target);
  assert.deepEqual(targets, expected.map((id) => 'paper:' + id));
  return n;
}

test('saved Evidence and Ideas keep scientific notation, wiki examples and the selected paper through reload', () => {
  for (const body of [evidenceNote(project, [item], byId, library),
    ideaNote(idea, { project, byId, options: { libraryId: library } } as Studio)]) {
    assert.ok(createResearchNote('From the project', body, library));
    checkSavedSnapshot(true);
  }
});

test('only explicit local links in a saved Brief associate papers with its note', () => {
  for (const links of [false, true]) {
    const view = reviewProject(project, docs, library);
    const settings = { ...DEFAULT_BRIEF_EXPORT, links, evidence: 'checked' as const, references: 'none' as const };
    assert.ok(createResearchNote('Brief', projectMarkdown(view, settings, library).markdown, library));
    checkSavedSnapshot(links);
  }
});

test('Writing to Notes shares one real paper across Preview, graph, linked notes and the API, preserving handwritten links', () => {
  const catalog = writingCatalog(docs, library);
  const fragment = evidenceFragment({ ...item, text: phrase + ' [[Hidden link]] ((secret)) ^bogus' }, catalog);
  const markers = bindDraftCitations(fragment.text, fragment.captured, undefined, catalog, true);
  const note = draftForNotes(fragment.text, catalog, library, fragment.captured, markers);
  assert.ok(createResearchNote('Writing', note.text, library, 'draft', note.captures, note.bindings));
  const n = checkSavedSnapshot(true);
  const neighbor = { ...n, id: 'second', title: 'Hidden link', body: 'Authored ^secret', captured: undefined, bindings: undefined };
  const obs = loadSuiteState().obsidian;
  assert.deepEqual(wikiTargets(noteBody(n)), []);
  assert.ok(!computeUnlinkedMentions(n, [n, neighbor], docs, library).some((hit) => hit.matchedTerm === 'Hidden link'));
  assert.ok(!linkUnlinkedMentionInNote(n, 'Hidden link', '[[Hidden link]]'));
  assert.deepEqual(notesReferencingBlocksOf(neighbor, [n, neighbor]), []);
  assert.ok(!listAnchoredBlocks([n, neighbor]).some((b) => b.id === 'bogus'));
  const notes = [n, neighbor];
  const edges = () => buildVaultGraphModel({ ...obs, notes, graphShowPapers: true }, docs, library).edges
    .filter((edge) => edge.kind === 'wikilink' && edge.source === 'note:' + n.id);
  assert.equal(edges().length, 0);
  n.body += ' My own [[Hidden link]] and [[@Beta]].';
  assert.equal(edges().length, 1);
  assert.equal(notesLinkedTo([vaultRecord(n)], other, docs, library).length, 1);
  n.body = n.body.replace(' My own', '\n    My own');
  assert.equal(edges().length, 0);
  assert.equal(notesLinkedTo([vaultRecord(n)], other, docs, library).length, 0);
});

test('mention suggestions skip citation tokens, generated source text and bound ranges in either direction', () => {
  const citation = '[@Alpha.2026] @Alpha-Alpha [@Alpha]';
  assert.ok(createResearchNote('Project', citation, library, 'draft'));
  const obs = loadSuiteState().obsidian;
  const n = obs.notes.find((note) => note.id === obs.activeNoteId)!;
  const alias = { ...n, id: 'neighbor', title: 'Literature', body: '',
    frontmatter: { ...n.frontmatter, aliases: ['Alpha'] } };
  const suggestions = () => [n, alias].flatMap(active => computeUnlinkedMentions(active, [n, alias], docs, library));
  assert.deepEqual(suggestions(), []);
  assert.ok(!linkUnlinkedMentionInNote(n, 'Alpha', '[[Literature|Alpha]]'));
  assert.equal(n.body, citation);
  n.body += ' This Alpha matters.';
  const hit = suggestions().find((hit) => hit.kind === 'outgoing_note')!;
  assert.ok(hit.snippet.includes('This Alpha matters.'));
  assert.ok(linkUnlinkedMentionInNote(n, hit.matchedTerm, hit.replacementLink));
  assert.equal(n.body, citation + ' This [[Literature|Alpha]] matters.');
  assert.deepEqual(suggestions(), []);

  const prefix = { beforeKey: 'Alpha\r\n@', citekey: 'Beta', afterKey: '\n', aliases: [], tags: [], title: 'Record' };
  const body = 'Alpha\r\n@Beta\nAlpha';
  const generated = { ...n, body, literatureSource: prefix, citationSource: 'literature' as const };
  assert.ok(linkUnlinkedMentionInNote(generated, 'Alpha', '[[Literature|Alpha]]'));
  assert.equal(generated.body, 'Alpha\r\n@Beta\n[[Literature|Alpha]]');
  const bound = { ...n, body: 'Alpha + Alpha', bindings: [{ text: 'Alpha', start: 0, libraryId: library, docId: source.id }] };
  assert.ok(linkUnlinkedMentionInNote(bound, 'Alpha', '[[@Alpha]]'));
  assert.equal(bound.body, 'Alpha + [[@Alpha]]');
  assert.equal(bound.bindings?.[0]?.start, 0);
});

test('Link never rewrites TeX keys, cite clusters, locators or InCite syntax before a plain mention', () => {
  const protectedText = 'See \\cite{Alpha}, \\citep[pp. 2–4]{Beta, Alpha}, \\textcite[Alpha]{Beta},\r\n' +
    '\\parencite{Alpha,\r\nBeta}, {Alpha}, {@Alpha}, [@Alpha, p. 3], @prefix.Alpha and [@Beta; @Alpha]. ' +
    '\\citep*{Alpha, Beta}, \\citep {Alpha, Beta}, \\footcite{Alpha,Beta}, ((Alpha)), $Alpha$ and $$\nAlpha\n$$.';
  assert.ok(createResearchNote('Reading log', protectedText, library, 'draft'));
  const obs = loadSuiteState().obsidian;
  const n = obs.notes.find((row) => row.id === obs.activeNoteId)!;
  const target = { ...n, id: 'reading', body: '', title: 'Key source',
    frontmatter: { ...n.frontmatter, aliases: ['Alpha'] } };
  const notes = [n, target];
  assert.deepEqual(computeUnlinkedMentions(n, notes, docs, library), []);
  assert.deepEqual(computeUnlinkedMentions(target, notes, docs, library), []);
  assert.ok(!linkUnlinkedMentionInNote(n, 'Alpha', '[[Key source|Alpha]]'));
  n.body += ' Alpha matters.';
  const suggestion = computeUnlinkedMentions(n, notes, docs, library)[0];
  assert.equal(suggestion.matchedTerm, 'Alpha');
  assert.ok(linkUnlinkedMentionInNote(n, suggestion.matchedTerm, suggestion.replacementLink));
  assert.equal(n.body, protectedText + ' [[Key source|Alpha]] matters.');
});

test('unlinked mentions use an exact note ID when a title is ambiguous or contains link syntax', () => {
  assert.ok(createResearchNote('Project', 'Compare research design.', library));
  const obs = loadSuiteState().obsidian;
  const n = obs.notes.find((row) => row.id === obs.activeNoteId)!;
  const other = { ...n, id: 'unrelated', title: 'Protocols', body: '' };
  for (const title of ['Protocols #2', 'Protocols|design', 'Protocols] 2', 'Protocols', '@Alpha',
    'Measuring $R^2$ in trials', 'A &amp; B', 'A ((Table1)) reference']) {
    const dst = { ...n, id: 'chosen', title, body: '', frontmatter: { ...n.frontmatter, aliases: ['research design'] } };
    const source = { ...n };
    const notes = [source, other, dst];
    const outgoing = computeUnlinkedMentions(source, notes, docs, library)[0];
    const incoming = computeUnlinkedMentions(dst, notes, docs, library)[0];
    assert.equal(incoming.sourceNoteId, source.id);
    assert.equal(outgoing.replacementLink, '[[chosen|research design]]');
    assert.equal(incoming.replacementLink, outgoing.replacementLink);
    assert.ok(linkUnlinkedMentionInNote(source, outgoing.matchedTerm, outgoing.replacementLink));
    const rendered = renderObsidianMarkdownToHtml(source.body, notes, docs, 0, library, { libraryId: library, note: source });
    assert.match(rendered, /data-fks-open-note="chosen"/);
    assert.doesNotMatch(rendered, /data-fks-open-note="unrelated"|data-fks-open-doc=/);
    const graph = buildVaultGraphModel({ ...obs, graphHops: 'all', notes }, docs, library);
    const edges = graph.edges.filter((e) => e.source === 'note:' + source.id && e.kind === 'wikilink');
    assert.deepEqual(edges.map((e) => e.target), ['note:chosen']);
  }
});

test('link suggestions cannot rewrite a quote or dislodge its protected ranges', () => {
  const quote = { ...item, text: 'UniqueTerm — ' + phrase };
  assert.ok(createResearchNote('Evidence', evidenceNote(project, [quote], byId, library), library));
  const saved = checkSavedSnapshot(true);
  assert.ok(!linkUnlinkedMentionInNote(saved, 'UniqueTerm', '[[UniqueTerm]]'));
  const ideaBody = ideaNote(idea, { project, byId, options: { libraryId: library } } as Studio);
  const edited = { ...saved, body: ideaBody + '\n\nMy notes on Beta.' };
  assert.ok(linkUnlinkedMentionInNote(edited, 'Beta', '[[@Beta]]'));
  assert.equal(edited.body, ideaBody + '\n\nMy notes on [[@Beta]].');
  const raw = 'AuthoredTerm\n\n' + phrase;
  const n = { ...saved, citationSource: 'draft' as const, body: raw,
    captured: [{ start: raw.indexOf(phrase), text: phrase }] };
  assert.ok(linkUnlinkedMentionInNote(n, 'AuthoredTerm', '[[AuthoredTerm]]'));
  assert.equal(n.captured?.[0].start, n.body.indexOf(phrase));
  assert.deepEqual(wikiTargets(noteBody(n)), ['AuthoredTerm']);
});

test('Writing protects every nested source delimiter and literal entity through a Notes reload', () => {
  const catalog = writingCatalog(docs, library);
  const text = phrase + ' [[[@Beta]]] (((secret))) &lt; &gt; &amp; <x> & y';
  const fragment = evidenceFragment({ ...item, text }, catalog);
  const bindings = bindDraftCitations(fragment.text, fragment.captured, undefined, catalog, true);
  const result = draftForNotes(fragment.text, catalog, library, fragment.captured, bindings);
  assert.ok(createResearchNote('Nested', result.text, library, 'draft', result.captures, result.bindings));
  const n = checkSavedSnapshot(true);
  const rendered = renderObsidianMarkdownToHtml(n.body, [n], docs, 0, library, { libraryId: library, note: n });
  assert.ok(rendered.includes('[[[@Beta]]] (((secret))) &amp;lt; &amp;gt; &amp;amp; &lt;x&gt; &amp; y'), rendered);
});

test('typed source links require an unambiguous identity, matching owner and actual prose', () => {
  const link = '[A \\[sample\\]](folio://doc/A%281%29?page=2&library=library%2Bone)';
  const index = notePaperIndex(docs, library);
  for (const markdown_cache of [link, '\\' + link, '`' + link + '`', '~~~\n' + link + '\n~~~',
    '    ' + link, link.replace('library=', 'library=bad&library='), link.replace('library%2Bone', 'foreign'),
    link.replace('&library=library%2Bone', '')]) {
    const rec = { id: 'n', title: 'Test', markdown_cache, source_library_id: library };
    assert.deepEqual([...linkedNotePapers(rec, index, library)], markdown_cache === link ? [source.id] : [], markdown_cache);
    assert.deepEqual([...linkedNotePapers({ ...rec, source_library_id: undefined }, index, library)], []);
  }
});

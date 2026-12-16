import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { appendToWriterProManuscript, appendWriterMarkdown } from '../../src/office_clip_target.ts';
import { buildWriterDocx, citationClustersOf } from '../../src/office_docx.ts';
import { createDefaultState, loadState, saveState } from '../../src/office_state.ts';
import { buildWriterLatex, buildWriterTypst, extractCitedKeysInOrder, renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import {
  analyzeDraft, argumentFragment, argumentPlan, evidenceFragment, evidenceMarkdown, markdownForNotes,
  sourceInsertionPoint, writingCatalog, writingCitation,
} from '../../src/research_writing_core.ts';
import { pinWordReferences, wordCitationPlan } from '../../src/word_citation_plan.ts';
import { reformatWordReferences } from '../../src/word_citations.ts';
import { writerToWord } from '../../src/word_transfer.ts';
import { bindDraftCitations } from '../../src/writing_bindings.ts';
import { writingCitations } from '../../src/writing_citations.ts';
import { portableMarkdown } from '../../src/writing_ranges.ts';
import { countWords } from '../../src/submission_desk_core.ts';

function paper(id: string, citekey: string, title: string, authors: string): DocRecord {
  return { ...SEED_DOCUMENTS[0], id, citekey, title, authors_display: authors, doi: null, venue: '', year: 2020 };
}
const docs = [paper('first-record', 'SourceA', 'First article', 'First, J.'),
  paper('second-record', 'SourceB', 'Second article', 'Second, S.')];
const sourceLines = [
  'First [@SourceA] [@sourceb]. Again [@SourceA,@SourceB] and [@SOURCEB; @sourceb].',
  'Contact team@SourceA.org or read \\@SourceA and \\[@SourceA] literally.',
  '`@example` and [link](https://example.test/@SourceA) and $x @formula$.',
  '```ts', 'const text = "[@example]";', '```',
  '    @indented', '~~~', '[@fenced]', '~~~', 'Then **[@SourceA]**.',
];

test('Writing, Writer, and the Word export share offsets and source identities for real citation tokens only', async () => {
  const md = sourceLines.join('\r\n');
  const cites = writingCitations(md);
  assert.deepEqual(cites.map((c) => md.slice(c.start, c.end)), [
    '@SourceA', '@sourceb', '@SourceA', '@SourceB', '@SOURCEB', '@sourceb', '@SourceA',
  ]);
  const review = analyzeDraft(md, writingCatalog(docs));
  assert.deepEqual(review.issues, []);
  assert.deepEqual([...review.citedIds], docs.map((d) => d.id));
  assert.equal(review.mentions.get(docs[1].id)?.length, 4);
  assert.deepEqual(extractCitedKeysInOrder(md), ['SourceA', 'sourceb', 'SourceB', 'SOURCEB']);
  assert.deepEqual(citationClustersOf(md), [['SourceA'], ['sourceb'], ['SourceA', 'SourceB'], ['SOURCEB', 'sourceb'], ['SourceA']]);
  const rendered = renderRichScholarlyMarkdown(md, 'ieee', docs, []);
  assert.match(rendered.bodyHtml, /First \[1\] \[2\]\. Again \[1, 2\] and \[2\]\./);
  assert.match(rendered.bodyHtml, /team@SourceA\.org or read @SourceA and \[@SourceA\] literally/);
  assert.match(rendered.bodyHtml, /<code>@example<\/code>/);
  assert.match(rendered.bodyHtml, /const text = &quot;\[@example\]&quot;/);
  assert.match(rendered.bodyHtml, /<strong>\[1\]<\/strong>/);
  assert.deepEqual(rendered.orderedEntries.map((e) => e.docId), docs.map((d) => d.id));
  assert.match(rendered.referencesHtml, /\[1\].*First article.*\[2\].*Second article/);
  assert.doesNotMatch(rendered.referencesHtml, /example|formula|indented|fenced|@SourceA\.org/);

  const writer = { ...createDefaultState([]).writer, bodyMarkdown: md, abstractText: '', citationStyle: 'ieee' as const,
    marginComments: [], trackedChanges: [] };
  const zip = await readZip(buildWriterDocx(writer, docs).bytes);
  const document = new TextDecoder().decode(zip.get('word/document.xml'));
  assert.match(document, /\[1, 2\]/);
  assert.match(document, /team@SourceA\.org/);
  assert.match(document, /@indented/);
  assert.equal(document.match(/First article/g)?.length, 1);
  assert.equal(document.match(/Second article/g)?.length, 1);
  assert.doesNotMatch(document, /Reference not found/);
  const latex = buildWriterLatex(writer, docs);
  assert.match(latex, /\\cite\{SourceA,SourceB\}/);
  assert.equal(latex.match(/\\bibitem\{SourceB\}/g)?.length, 1);
  assert.ok(latex.includes('team@SourceA.org'));
  assert.ok(!latex.includes('\\cite{example}') && !latex.includes('\\cite{indented}'));
});

test('unsupported suffixes stay literal in the destination and never resolve to a valid prefix', () => {
  const md = 'Checking [@SourceA.v2] and [@SourceB+edition].';
  const review = analyzeDraft(md, writingCatalog(docs));
  assert.equal(review.issues.length, 2);
  assert.equal(review.citedIds.size, 0);
  assert.deepEqual(extractCitedKeysInOrder(md), []);
  const destination = renderRichScholarlyMarkdown(md, 'ieee', docs, []);
  assert.ok(destination.bodyHtml.includes(md));
  assert.equal(destination.orderedEntries.length, 0);
});

test('EPUB evidence labels the chapter, retains its reader position, and recognizes existing page-style locators', () => {
  const book = { ...docs[0], doc_kind: 'epub_reflow' as const };
  const catalog = writingCatalog([book, docs[1]]);
  const capture = {
    id: 'e', docId: book.id, kind: 'Reading note', text: 'Check this chapter.', page: 3,
    stance: 'context' as const, claim: 'Notes', interpretation: '',
  };
  const chapter = '[@SourceA] (ch. 3)';
  assert.equal(writingCitation(book, catalog, 3), chapter);
  assert.equal(writingCitation({ ...book, doc_kind: 'epub_fixed' }, catalog, 3), chapter);
  assert.ok(evidenceMarkdown(capture, catalog).endsWith(chapter));
  assert.ok(argumentPlan('', [capture], catalog).includes(chapter));
  const missing = { ...capture, title: 'Missing book', locator: 'chapter' as const, page: 7 };
  const removed = writingCatalog([docs[1]]);
  for (const text of [evidenceMarkdown(missing, removed), argumentPlan('', [missing], removed)]) {
    assert.match(text, /Check source · Missing book · ch\. 7/);
    assert.doesNotMatch(text, /p\. 7/);
  }
  assert.equal(sourceInsertionPoint(chapter, chapter.indexOf(']')), chapter.length);
  for (const text of [chapter, '[@SourceA] (p. 3)']) {
    const rendered = renderWritingPreview(text, catalog).toString();
    assert.ok(rendered.includes(chapter));
    assert.ok(rendered.includes('data-rw-page="3"'));
    assert.equal(markdownForNotes(text, catalog), '[@SourceA] [ch. 3](folio://doc/first-record?page=3)');
    assert.equal(analyzeDraft(`${text}. Next thought.`, catalog).paragraphs[0].lead, `${text}.`);
  }
  const pdfChapter = '[@SourceB] (ch. 3)';
  assert.equal(markdownForNotes(pdfChapter, catalog), pdfChapter);
  assert.equal(writingCitation(docs[1], catalog, 3), '[@SourceB] (p. 3)');
});

test('unique legacy aliases and document IDs match the same page and reference number in both editors', () => {
  const record = { ...docs[0], legacyNativeCitekey: 'old-key' };
  const catalog = writingCatalog([record]);
  const md = '[@old-key] (p. 45), [@first-record] (p. 1), [@SourceA].';
  assert.equal(analyzeDraft(md, catalog).citedIds.size, 1);
  assert.ok(markdownForNotes(md, catalog).includes('folio://doc/first-record?page=45'));
  assert.match(renderWritingPreview(md, catalog).toString(), /data-rw-page="45"/);
  const writer = renderRichScholarlyMarkdown(md, 'ieee', [record], []);
  assert.equal(writer.orderedEntries.length, 1);
  assert.equal(writer.bodyHtml.match(/\[1\]/g)?.length, 3);
});

test('metadata, names, title fallbacks and literal spans are escaped exactly once and never reparsed', () => {
  const records = [
    paper('one', 'FirstKey', 'Title & <i>subtitle</i>', 'A<img>@SourceB, Jo'),
    paper('two', 'Other', 'Study<img> & @SourceB', ''),
    ...docs,
  ];
  const md = 'A [@FirstKey] compared with [@Other]. Literal @@MATH_0@@.';
  for (const style of ['apa7', 'harvard', 'amj', 'chicago', 'ieee', 'nature', 'biblatex'] as const) {
    const output = renderRichScholarlyMarkdown(md, style, records, []);
    assert.doesNotMatch(output.bodyHtml + output.referencesHtml, /<img|<i>|&amp;lt;|Second article/);
    assert.match(output.referencesHtml, /&lt;img&gt;/i);
    assert.ok(output.bodyHtml.includes('@@MATH_0@@'));
    assert.equal(output.orderedEntries.length, 2);
    if (style === 'apa7' || style === 'harvard') {
      assert.match(output.bodyHtml, /A&lt;img&gt;@SourceB/);
      assert.match(output.bodyHtml, /Study&lt;img&gt; &amp; @SourceB/);
    }
  }
  const missing = renderRichScholarlyMarkdown('[@constructor] and [@__proto__]', 'apa7', [], []);
  assert.ok(missing.orderedEntries.every((e) => e.missing));
});

test('appending preserves both original manuscripts and supplies only the absent line breaks', () => {
  for (const nl of ['\n', '\r\n']) {
    const first = 'Prior text  ';
    const second = '    indented code' + nl + 'New text  ';
    for (let before = 0; before <= 3; before++) for (let after = 0; after <= 3; after++) {
      const left = first + nl.repeat(before);
      const right = nl.repeat(after) + second;
      const separator = before || after || second.includes('\r\n') ? nl : '\n';
      assert.equal(appendWriterMarkdown(left, right), left + separator.repeat(Math.max(0, 2 - before - after)) + right);
    }
    assert.equal(appendWriterMarkdown('', second), second);
    assert.equal(appendWriterMarkdown(first, ''), first);
  }
});

test('Writer saves the exact previous ending, incoming indentation and hard break, even on reload', async (t) => {
  const values = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  t.after(() => {
    resetLocalStoreForTests();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const state = loadState(docs, 'default');
  const before = 'Prior text  \n\n\n';
  const draft = '    indented code\n\nNew text  ';
  state.writer.bodyMarkdown = before;
  assert.equal(await saveState(state), true);
  await appendToWriterProManuscript(docs, draft, 'default');
  const saved = loadState(docs, 'default');
  assert.equal(saved.activeSubSuite, 'writer');
  assert.equal(saved.writer.bodyMarkdown, before + draft);
});

test('generated evidence and argument plans preserve literal examples through Writer, Word and InCite', async () => {
  const articles = [...docs, paper('author-record', 'Authored', 'Authored paper', 'Third, R.')];
  const catalog = writingCatalog(articles, 'lib');
  const phrase = 'Literal {SourceB} {@SourceB} [@SourceA] [@SourceB] {unknown} x@@SourceB';
  const kinds = ['Clipboard clip', 'Box excerpt', 'Reading note', 'Highlight comment', 'Direct quote'];
  const evidence = kinds.map((kind, i) => ({
    id: String(i), docId: docs[0].id, kind, text: phrase, page: i + 1, stance: 'context' as const,
    claim: 'A heading {SourceB}', interpretation: 'Interpreting {SourceB} and @SourceB',
  }));
  const question = 'What does {SourceB} imply?';
  const plan = argumentFragment(question, evidence, catalog);
  const drafts = [...evidence.map((item) => evidenceFragment(item, catalog)), plan];
  for (const fragment of drafts) {
    const count = fragment === plan ? kinds.length : 1;
    const portable = portableMarkdown(fragment.text, fragment.captured);
    for (const [text, captured] of [[fragment.text, fragment.captured], [portable, undefined]] as const) {
      const bindings = bindDraftCitations(text, captured, undefined, catalog, true);
      assert.deepEqual(bindings?.map((b) => b.docId), Array(count).fill(docs[0].id));
      const preview = renderWritingPreview(text, catalog, captured, bindings).toString();
      assert.ok(preview.includes(phrase));
      assert.equal(preview.match(/data-rw-open=/g)?.length, count);
      const writer = { ...createDefaultState([]).writer, title: '', authors: '', affiliation: '', abstractText: '',
        bodyMarkdown: text + '\n\nAuthor {Authored}', captured, bindings, trackedChanges: [], marginComments: [] };
      const model = { title: '', blocks: writerToWord(writer) };
      pinWordReferences(model, articles);
      const checked = wordCitationPlan(model, articles, true);
      assert.deepEqual(checked.issues, []);
      assert.deepEqual(checked.cited.map((paper) => paper.citekey), ['SourceA', 'Authored']);
      assert.equal(checked.spans.length, count + 1);
      const before = structuredClone(model.blocks.slice(0, -1));
      assert.equal(reformatWordReferences(model, articles, 'ieee'), 1);
      assert.deepEqual(model.blocks.slice(0, -1), before);
      assert.equal(model.blocks.at(-1)?.text, 'Author [2] [@Authored]');
      assert.equal(reformatWordReferences(model, articles, 'ieee'), 0);
    }
  }
  const writer = { ...createDefaultState([]).writer, title: '', abstractText: '', bodyMarkdown: plan.text,
    captured: plan.captured, citationStyle: 'ieee' as const, trackedChanges: [], marginComments: [] };
  const zip = await readZip(buildWriterDocx(writer, articles).bytes);
  const xml = new TextDecoder().decode(zip.get('word/document.xml')).replace(/<[^>]+>/g, '');
  assert.ok(xml.includes(phrase));
  assert.ok(xml.includes('First article'));
  assert.ok(!xml.includes('Second article'));
});

test('portable quotation marks cannot join two clips across a real attribution', () => {
  const catalog = writingCatalog(docs, 'lib');
  const writer = { ...createDefaultState([]).writer, title: '', authors: '', affiliation: '', abstractText: '' };
  for (const kind of ['Clipboard clip', 'Direct quote']) {
    for (const [open, close] of ['“”', '""', "''", '‘’', '«»', '「」', '『』']) {
      const items = docs.map((doc, i) => ({
        id: String(i), docId: doc.id, kind, page: i + 1, claim: 'Shared', interpretation: '', stance: 'context' as const,
        text: i ? 'Closing (@SourceA)' + close : open + 'Opening {SourceB}',
      }));
      const [first, second] = items.map((item) => evidenceFragment(item, catalog));
      const prefix = first.text + ' ';
      const inserted = portableMarkdown(prefix + second.text, [
        ...first.captured, ...second.captured.map((s) => ({ ...s, start: prefix.length + s.start })),
      ]);
      const plan = argumentPlan('', items, catalog);
      const typedClose = portableMarkdown(first.text + ' closing' + close, first.captured);
      for (const text of [inserted, plan, typedClose]) {
        const expected = text === typedClose ? docs.slice(0, 1) : docs;
        const bindings = bindDraftCitations(text, undefined, undefined, catalog, true);
        assert.deepEqual(bindings?.map((b) => b.docId), expected.map((doc) => doc.id), text);
        const preview = renderWritingPreview(text, catalog, undefined, bindings).toString();
        assert.equal(preview.match(/data-rw-open=/g)?.length, expected.length);
        assert.ok(!preview.includes('&amp;#'));
        const blocks = writerToWord({ ...writer, bodyMarkdown: text, captured: undefined, bindings });
        const plain = blocks.map((b) => b.kind === 'table' ? '' : b.text).join('\n');
        for (const item of items.slice(0, expected.length)) assert.ok(plain.includes(item.text), plain);
        const model = { title: '', blocks };
        pinWordReferences(model, docs);
        const checked = wordCitationPlan(model, docs, true);
        assert.deepEqual(checked.issues, []);
        assert.deepEqual(checked.cited.map((d) => d.id), expected.map((d) => d.id));
        assert.equal(checked.spans.length, expected.length);
        assert.equal(reformatWordReferences(model, docs, 'ieee'), 0);
      }
    }
  }
});

test('portable punctuation renders once, preserving literal links, authored quotes, code and later pins', async () => {
  const catalog = writingCatalog(docs, 'lib');
  const example = '“Don’t decode &#8220; and https://example.org/arg{SourceB} mailto:a@example.net';
  const first = evidenceMarkdown({ id: 'a', docId: docs[0].id, kind: 'Direct quote', text: example,
    page: 1, claim: '', interpretation: '', stance: 'context' }, catalog);
  const code = '`&#8220; \\{SourceA\\}`';
  const command = '\\texttt{\\{SourceA\\}}';
  const authored = '“Quoted [@SourceB]”';
  const bodyMarkdown = [first, code, command, authored, 'Captured &#8220;', 'Author [@SourceB] (p. 2)'].join('\r\n');
  const captured = [{ start: bodyMarkdown.indexOf('Captured'), text: 'Captured &#8220;' }];
  const bindings = bindDraftCitations(bodyMarkdown, captured, undefined, catalog, true);
  assert.deepEqual(bindings?.map((b) => b.docId), docs.map((d) => d.id));
  const writer = { ...createDefaultState([]).writer, title: '', authors: '', affiliation: '', abstractText: first,
    abstractBindings: bindDraftCitations(first, undefined, undefined, catalog, true), bodyMarkdown, captured, bindings,
    citationStyle: 'ieee' as const, trackedChanges: [], marginComments: [] };
  const model = { title: '', blocks: writerToWord(writer) };
  const text = model.blocks.map((b) => b.kind === 'table' ? '' : b.text).join('\n');
  assert.equal(text.split(example).length, 3);
  for (const line of [code, command, authored, captured[0].text]) assert.ok(text.includes(line), text);
  assert.deepEqual(model.blocks.flatMap((b) => b.formatted?.map((r) => r.source?.docId) ?? []),
    [docs[0].id, docs[0].id, docs[1].id]);
  pinWordReferences(model, docs);
  assert.deepEqual(wordCitationPlan(model, docs, true).issues, []);
  assert.equal(reformatWordReferences(model, docs, 'ieee'), 0);
  const zip = await readZip(buildWriterDocx(writer, docs).bytes);
  const xml = new TextDecoder().decode(zip.get('word/document.xml')).replace(/<[^>]+>/g, '').replaceAll('&amp;', '&');
  assert.equal(xml.split(example).length, 3);
});

test('a missing source title, hostile kind, and repeated at signs cannot create or suppress a link', () => {
  const catalog = writingCatalog(docs);
  const item = { id: 'item', docId: docs[0].id, stance: 'context' as const, claim: '', interpretation: '',
    title: 'Cited {SourceB}', kind: 'Note {SourceB}', text: 'Contact team@example.com. Literal x@@SourceB' };
  const detached = { ...item, docId: 'missing' };
  for (const text of [evidenceMarkdown(item, catalog), argumentPlan('', [item, detached], catalog)]) {
    assert.ok(text.includes('team@example.com'));
    const model = { title: '', blocks: writerToWord({ ...createDefaultState([]).writer, title: '',
      abstractText: '', bodyMarkdown: text, bindings: undefined, captured: undefined }) };
    pinWordReferences(model, docs);
    assert.deepEqual(wordCitationPlan(model, docs, true).cited.map((doc) => doc.id), [docs[0].id]);
    assert.equal(reformatWordReferences(model, docs, 'ieee'), 0);
  }
});

test('captured and typed prices preserve both citations, bibliography entries and literal currency in Word', async () => {
  const catalog = writingCatalog(docs);
  const typed = '“Price $10.” [@SourceA] (p. 1) “Price $20.” [@SourceB] (p. 2)';
  const generated = docs.map((doc, i) => evidenceMarkdown({
    id: 'e' + i, docId: doc.id, text: 'Price $' + (i + 1) + '0.', page: i + 1, kind: 'Direct quote',
    stance: 'context', claim: '', interpretation: '',
  }, catalog)).join(' ');
  assert.equal(generated, typed.replaceAll('$', '\\$'));
  assert.equal(countWords('Price $10. [@SourceA] Price $20. [@SourceB]'), 4);
  assert.equal(countWords('Price \\$10. [@SourceA] Price \\$20. [@SourceB]'), 4);
  for (const prices of [typed, generated]) {
    const md = prices + ' Compare $x + @formula$ and $$y + @display$$.';
    assert.deepEqual(writingCitations(md).map((token) => token.key), ['SourceA', 'SourceB']);
    assert.deepEqual([...analyzeDraft(md, catalog).citedIds], docs.map((doc) => doc.id));
    const notes = markdownForNotes(md, catalog);
    assert.match(notes, /folio:\/\/doc\/first-record\?page=1/);
    assert.match(notes, /folio:\/\/doc\/second-record\?page=2/);
    const preview = renderRichScholarlyMarkdown(md, 'ieee', docs, []);
    const writer = { ...createDefaultState([]).writer, bodyMarkdown: md, abstractText: '',
      citationStyle: 'ieee' as const, marginComments: [], trackedChanges: [] };
    const zip = await readZip(buildWriterDocx(writer, docs).bytes);
    const xml = new TextDecoder().decode(zip.get('word/document.xml'));
    for (const output of [preview.bodyHtml, xml]) {
      const text = output.replace(/<[^>]+>/g, '');
      assert.match(text, /Price \$10\..*?\[1\].*?Price \$20\..*?\[2\]/s);
      assert.doesNotMatch(text, /\\\$/);
    }
    assert.match(xml, /First article.*Second article/s);
  }
});

test('IEEE preview and Word show the same ordered abstract and body, even with a trailing open fence', async () => {
  const abstractText = 'Abstract <check> [@sourceB].\n```\n[@literal]';
  const bodyMarkdown = 'Body [@SourceA] then [@SourceB].';
  const view = renderRichScholarlyMarkdown(bodyMarkdown, 'ieee', docs, [], abstractText);
  assert.match(view.abstractHtml.toString(), /Abstract &lt;check&gt; \[1\]\./);
  assert.match(view.bodyHtml, /Body \[2\] then \[1\]\./);
  assert.deepEqual(view.orderedEntries.map((e) => e.docId), ['second-record', 'first-record']);
  assert.match(view.referencesHtml, /\[1\].*Second article.*\[2\].*First article/s);
  const writer = { ...createDefaultState([]).writer, bodyMarkdown, abstractText,
    citationStyle: 'ieee' as const, marginComments: [], trackedChanges: [] };
  const zip = await readZip(buildWriterDocx(writer, docs).bytes);
  const xml = new TextDecoder().decode(zip.get('word/document.xml')).replace(/<[^>]+>/g, '');
  assert.match(xml, /Abstract &lt;check&gt; \[1\]\..*Body \[2\] then \[1\]\..*Second article.*First article/s);
  const latex = buildWriterLatex(writer, docs);
  assert.match(latex, /Abstract <check> \\cite\{SourceB\}\./);
  assert.match(latex, /\\bibitem\{SourceB\}.*\\bibitem\{SourceA\}/s);
  assert.match(buildWriterTypst(writer, docs), /Second article.*First article/s);
});

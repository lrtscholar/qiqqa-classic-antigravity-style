import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord, WordDocumentModelDto } from '../../src/bridge.ts';
import { buildZip, readZip } from '../../src/ooxml_zip.ts';
import { buildQuickWordFile, plainReferences } from '../../src/word_browser.ts';
import { wordCitationPlan } from '../../src/word_citation_plan.ts';
import { findWordSources, wordDistribution } from '../../src/word_sources.ts';
import { buildWriterDocx, readDocxFile } from '../../src/office_docx.ts';
import { createDefaultState } from '../../src/office_state.ts';
import { writerToWord } from '../../src/word_transfer.ts';

const doc = (id: string) => ({
  id, citekey: id, authors_display: 'Pérez, L.', title: 'Paper ' + id, venue: 'Review',
  year: 2024, tags: ['Governance'], doi: '',
}) as DocRecord;
const docs = [doc('Context'), doc('Support'), doc('Other')];
const model: WordDocumentModelDto = {
  title: 'Trust & "measurement"',
  blocks: [
    { kind: 'heading', level: 2, text: 'A method' },
    { kind: 'paragraph', text: 'One [@Support] then a pair [@Context; @Support].\nAnother 🌳 [@Support].', italic: true },
    { kind: 'bullet', text: 'Literal [@Other] here.', captured: [{ start: 8, text: '[@Other]' }] },
    { kind: 'table', rows: [['X < Y', '[@Other]'], ['1', '2']] },
    { kind: 'quote', text: '“Read [@Other]”' },
  ],
};
const part = 'word/document.xml';

test('find sources across diacritics, tags, author names and years, then jump to physical text', () => {
  assert.equal(findWordSources(docs, 'perez 2024 govern Support')[0].id, 'Support');
  assert.equal(findWordSources(docs, 'perez 2023').length, 0);
  const plan = wordCitationPlan(model, docs);
  const bins = wordDistribution(5, plan);
  assert.deepEqual(bins.map((b) => b.total), [0, 4, 0, 0, 0]);
  assert.equal(bins[1].first?.text, '[@Support]');
  const grouped = wordDistribution(18, plan);
  assert.equal(grouped.length, 6);
  assert.equal(grouped[0].total, 4);
  assert.equal(grouped[5].end, 17);
  assert.equal(grouped[5].first, undefined);
});

test('Word file contains the same references as preview, escaping markup and preserving literal content', async () => {
  const before = structuredClone(model);
  const plan = wordCitationPlan(model, docs);
  const bytes = buildQuickWordFile(model, plan, true);
  const zip = await readZip(bytes, new Map([[part, 100000]]));
  assert.equal(zip.size, 1);
  const xml = new TextDecoder().decode(zip.get(part));
  assert.match(xml, /Trust &amp; /);
  assert.match(xml, /One \[1\] then a pair \[2, 1\]\./);
  assert.match(xml, /<w:br\/>/);
  assert.match(xml, /Another 🌳 \[1\]\./);
  assert.match(xml, /X &lt; Y/);
  assert.match(xml, /<w:tbl>/);
  assert.equal(xml.match(/\[@Other\]/g)?.length, 3);
  const [a, b] = plainReferences(plan.cited, true);
  assert.ok(xml.indexOf(a) > 0 && xml.indexOf(b) > xml.indexOf(a));
  const unformatted = new TextDecoder().decode((await readZip(buildQuickWordFile(model))).get(part));
  assert.match(unformatted, /One \[@Support\]/);
  assert.doesNotMatch(unformatted, /References/);
  assert.deepEqual(model, before);
});

test('reading selected Office text has size and integrity checks and ignores unrelated parts', async () => {
  const short = new Map([[part, 4]]);
  const bytes = buildZip([{ name: 'word/media/file.bin', data: 'Not used' }, { name: part, data: 'word' }]);
  assert.deepEqual([...(await readZip(bytes, short)).keys()], [part]);
  await assert.rejects(readZip(bytes, new Map([[part, 3]])), /too large/);
  const broken = buildZip([{ name: part, data: 'word' }]);
  broken[30 + part.length] ^= 1;
  await assert.rejects(readZip(broken, short), /damaged/);
  const duplicate = buildZip([{ name: part, data: 'one' }, { name: part, data: 'two' }]);
  await assert.rejects(readZip(duplicate, short), /duplicate/);
});

test('all nine heading styles are defined, keep their outline depth and survive the Writer exchange', async () => {
  const headings = Array.from({ length: 9 }, (_, i) => ({ kind: 'heading' as const, level: i + 1, text: 'Section ' + (i + 1) }));
  const bytes = buildQuickWordFile({ title: '', blocks: headings });
  const incoming = await readDocxFile(bytes);
  const w = { ...createDefaultState([]).writer, title: '', authors: '', affiliation: '', abstractText: '',
    bodyMarkdown: incoming.markdown, captured: incoming.captured, trackedChanges: [], marginComments: [] };
  assert.deepEqual(writerToWord(w).map((b) => b.kind === 'heading' && b.level), headings.map((h) => h.level));
  for (const data of [bytes, buildWriterDocx(w, []).bytes]) {
    const files = await readZip(data);
    const styles = new TextDecoder().decode(files.get('word/styles.xml'));
    const xml = new TextDecoder().decode(files.get(part));
    for (const { level } of headings) {
      const style = styles.split('<w:style ').filter((s) => s.includes('w:styleId="Heading' + level + '"'));
      assert.equal(style.length, 1);
      assert.ok(style[0].includes('<w:outlineLvl w:val="' + (level - 1) + '"/>'));
      assert.ok(xml.includes('<w:pStyle w:val="Heading' + level + '"/>'));
    }
  }
});

test('Writer reads inline hyphens and real tabs without tab settings and deleted text', async () => {
  const data = '<w:p><w:pPr><w:tabs><w:tab w:pos="700"/></w:tabs></w:pPr><w:r><w:t>10</w:t><w:noBreakHyphen/></w:r>' +
    '<w:del><w:r><w:t>11</w:t></w:r></w:del><w:r><w:t>12</w:t><w:tab/><w:t>out</w:t><w:softHyphen/><w:t>come</w:t></w:r></w:p>';
  const incoming = await readDocxFile(buildZip([{ name: part, data }]));
  assert.equal(incoming.markdown, '10\u201112\tout\u00adcome');
});

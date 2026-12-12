import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocRecord } from '../../src/bridge.ts';
import {
  DEFAULT_BRIEF_EXPORT, projectMarkdown, referenceItems, reviewProject, type BriefExport,
} from '../../src/research_brief_core.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown.ts';
import { createResearchProject, emptyBrief, parseResearchData, saveEvidencePatch, type Evidence } from '../../src/research_project.ts';

function paper(id: string, title: string, key: string): DocRecord {
  return { id, title, citekey: key, tags: ['reviewer-only'], authors_display: 'Researcher, A', year: 2020,
    venue: 'Test outlet', doc_kind: 'pdf', reading_stage: 'Read', doi: null, csl: {
      type: 'article-journal', title, abstract: 'abstract-private', keyword: 'keyword-private',
      note: 'note-private', attachment: 'file-private', URL: 'https://user:private@example.org/article',
    },
  } as unknown as DocRecord;
}
function observation(id: string, docId: string, claim: string, checked: boolean, role: Evidence['stance']): Evidence {
  return { id, docId, claim, checked, title: 'Saved title ' + docId, text: 'passage ' + id, kind: 'Highlight',
    interpretation: 'my interpretation ' + id, createdAt: '', page: 5, stance: role };
}
function fixture() {
  const docs = [paper('a', 'Source Alpha', 'OneA'), paper('b', 'Source Beta', 'OneB'),
    paper('d', 'Source Delta', 'OneD'), paper('z', 'Outside project', 'DraftOnly')];
  docs[0].doc_kind = 'epub_reflow';
  const project = createResearchProject('A brief', 'What is the evidence?', 'test');
  project.paperIds = ['a', 'b', 'd', 'missing'];
  project.evidence = [
    observation('e1', 'a', 'Scope', true, 'supports'),
    observation('e2', 'a', 'Scope', false, 'challenges'),
    observation('e3', 'b', 'Transfer', false, 'context'),
    { ...observation('e4', 'missing', '', false, 'method'), locator: 'chapter' },
  ];
  project.ideas = [{ id: 'idea', text: 'private hypothesis', nextStep: 'private test', stage: 'parked', paperIds: ['b'], prompt: '', createdAt: '' }];
  project.reviews = [{ evidenceId: 'e2', rating: 'recalled', answer: 'private answer', attempts: 3, reviewedAt: '' }];
  project.draft = 'private draft [@DraftOnly] [@NoSuchSource].';
  return { docs, project };
}
function render(settings: Partial<BriefExport> = {}) {
  const { project, docs } = fixture();
  return projectMarkdown(reviewProject(project, docs, 'lib + 1'), { ...DEFAULT_BRIEF_EXPORT, ...settings }, 'lib + 1');
}

test('Guide and Brief use the draft binding’s library even when paper id and key are reused', () => {
  const { docs } = fixture();
  const project = createResearchProject('Recovered draft', '', 'p');
  project.draft = 'A claim [@DraftOnly].';
  const key = '@DraftOnly';
  project.draftBindings = [{ libraryId: 'other', docId: 'z', text: key, start: project.draft.indexOf(key) }];
  const saved = parseResearchData({ version: 1, libraries: [{ libraryId: 'lib', activeId: project.id, projects: [project] }] });
  assert.ok(saved);
  const library = saved.libraries[0];
  const review = reviewProject(library.projects[0], docs, library.libraryId);
  assert.deepEqual(review.draft.issues.map((issue) => issue.issue), ['Source changed']);
  assert.equal(review.linked.size, 0);
  const report = projectMarkdown(review, { ...DEFAULT_BRIEF_EXPORT, draft: true, links: true }, library.libraryId);
  assert.deepEqual(report.refs, []);
  assert.match(report.markdown, /1 citation to check in Writing/);
  assert.doesNotMatch(report.markdown, /Outside project|folio:\/\/doc/);
  assert.deepEqual([...reviewProject(project, docs, 'other').draft.citedIds], ['z']);
});

test('a historical PDF locator remains legible without linking a different primary or a missing file', () => {
  const { project, docs } = fixture();
  const pdf = docs[1];
  pdf.browserStoredPdf = true;
  pdf.browserPdfId = 'supplement';
  project.evidence[2].pdfId = 'original';
  const report = () => projectMarkdown(reviewProject(project, docs, 'library'), { ...DEFAULT_BRIEF_EXPORT, links: true }, 'library').markdown;
  assert.match(report(), /p\. 5 · original PDF unavailable/);
  assert.doesNotMatch(report(), /folio:\/\/doc\/b\?page=5/);
  pdf.browserPdfId = 'original';
  assert.match(report(), /folio:\/\/doc\/b\?page=5/);
  pdf.browserStoredPdf = false;
  assert.doesNotMatch(report(), /folio:\/\/doc\/b\?page=5/);
});

test('brief counts preserve units, holes, disagreement within one source, and separate draft errors from recall', () => {
  const { docs, project } = fixture();
  const review = reviewProject(project, docs, 'lib');
  assert.equal(review.covered, 2);
  assert.equal(review.available, 3);
  assert.deepEqual(review.uncovered, ['d']);
  assert.deepEqual(review.missing, ['missing']);
  assert.equal(review.unassigned.length, 1);
  assert.equal(review.pending.length, 3);
  assert.equal(review.single.length, 2);
  assert.equal(review.contested.length, 1);
  assert.equal(review.contested[0].byPaper.size, 1);
  assert.equal(review.recalled, 1);
  assert.equal(review.attempted, 1);
  assert.equal(review.draft.issues.length, 1);
  assert.ok(review.draft.citedIds.has('z'));
});

test('a summary provides a source trail but omits passages, interpretations, personal data and local links', () => {
  const { markdown, refs, entries } = render();
  assert.equal(entries, 4);
  assert.deepEqual(refs.map((ref) => ref.id), ['a', 'b', 'missing']);
  assert.match(markdown, /\*\*Supports\*\* — S1 · ch\. 5/);
  assert.match(markdown, /\*\*Challenges\*\* — S1 · ch\. 5 · unchecked/);
  assert.match(markdown, /S3 · ch\. 5 · unavailable/);
  assert.match(markdown, /Record unavailable/);
  assert.doesNotMatch(markdown, /passage|my interpretation|private|folio:|Source Delta|Outside project|lib \+ 1/);
});

test('changing the evidence and reference scope only includes the requested sections', () => {
  const checked = render({ evidence: 'checked', links: true });
  assert.match(checked.markdown, /passage e1/);
  assert.match(checked.markdown, /my interpretation e1/);
  assert.match(checked.markdown, /folio:\/\/doc\/a\?page=5&library=lib\+%2B\+1/);
  assert.doesNotMatch(checked.markdown, /passage e2|Source Beta|Scope · unchecked|Transfer/);
  assert.equal(checked.refs.length, 1);
  const all = render({ evidence: 'all', ideas: true, practice: true, draft: true, references: 'project' });
  assert.match(all.markdown, /private hypothesis/);
  assert.match(all.markdown, /private test/);
  assert.match(all.markdown, /private draft/);
  assert.match(all.markdown, /1 of 4 entries attempted/);
  assert.match(all.markdown, /passage e4/);
  assert.doesNotMatch(all.markdown, /private answer/);
  assert.deepEqual(all.refs.map((ref) => ref.id), ['a', 'b', 'missing', 'z', 'd']);
  const noSources = render({ references: 'none' });
  assert.deepEqual(noSources.refs, []);
  assert.match(noSources.markdown, /Source Alpha · ch\. 5/);
  assert.doesNotMatch(noSources.markdown, /## Sources/);
  const memo = render({ evidence: 'none' });
  assert.equal(memo.entries, 0);
  assert.deepEqual(memo.refs, []);
  assert.doesNotMatch(memo.markdown, /## Evidence|Scope|Transfer|## Sources/);
});

test('CSL sidecar has matching labels, no missing or demo papers and no private metadata or credentialed URLs', () => {
  const { refs } = render({ references: 'project' });
  refs.push({ id: 'doc-fsrs', code: 'S5', doc: paper('doc-fsrs', 'Sample', 'sample') });
  const json = referenceItems(refs);
  const first = refs[0].doc!;
  for (const url of ['https://user:private@example.org/report', 'https://example.org/paper?token=private', 'https://example.org/paper#private']) {
    first.csl!.URL = url;
    assert.equal(referenceItems(refs, true)[0].URL, undefined);
  }
  first.csl!.URL = 'https://example.org/report';
  assert.equal(referenceItems(refs)[0].URL, undefined);
  assert.equal(referenceItems(refs, true)[0].URL, 'https://example.org/report');
  assert.deepEqual(json.map((item) => item.id), ['S1', 'S2', 'S4']);
  assert.deepEqual(json.map((item) => item.title), ['Source Alpha', 'Source Beta', 'Source Delta']);
  assert.doesNotMatch(JSON.stringify(json), /private|reviewer-only|Sample|file:|folio:|attachment|keyword|abstract|example\.org/);
});

test('Markdown renders imported text as literal content, keeping only deliberate local links', () => {
  const { project, docs } = fixture();
  docs[0].title = '![load](https://example.org/image) <img src=x> [bad](file:///q)';
  project.title = 'A\n## accidental heading';
  project.brief = { ...emptyBrief(), mode: 'decision', limits: '![data](https://example.org/i)\n# unsafe <b>bold</b>\n\n---' };
  const { markdown } = projectMarkdown(reviewProject(project, docs, 'A)& B'), { ...DEFAULT_BRIEF_EXPORT, links: true }, 'A)& B');
  assert.match(markdown, /Decision brief/);
  assert.match(markdown, /## Limits and uncertainty/);
  assert.doesNotMatch(markdown, /!\[data\]|\]\(file:|<img|<b>|\n# unsafe|\n---|\n## accidental/);
  assert.match(markdown, /library=A%29%26\+B/);
});

test('existing projects load without invented findings and malformed assessments fail closed', () => {
  const { project } = fixture();
  const record = { version: 1, libraries: [{ libraryId: 'lib', activeId: project.id, projects: [project] }] };
  assert.equal(parseResearchData(record)?.libraries[0].projects[0].brief, undefined);
  project.brief = { ...emptyBrief(), synthesis: 'My view' };
  assert.equal(parseResearchData(record)?.libraries[0].projects[0].brief?.synthesis, 'My view');
  Object.assign(project.brief, { limits: { nested: true } });
  assert.equal(parseResearchData(record), null);
});

test('a brief section links only to the identified entries and respects omission of unchecked material', () => {
  const { project, docs } = fixture();
  project.brief = { ...emptyBrief(), synthesis: 'Compare the two decisions', limits: 'Bounded',
    links: { synthesis: ['e3', 'e1'], limits: ['gone'], context: ['e2'] } };
  const review = reviewProject(project, docs, 'lib');
  const report = (evidence: BriefExport['evidence']) => projectMarkdown(review, { ...DEFAULT_BRIEF_EXPORT, evidence }, 'lib');
  const linked = report('linked');
  assert.deepEqual(linked.refs.map((row) => row.id), ['b', 'a']);
  assert.match(linked.markdown, /Linked evidence\*\* — Context · S1 · p\. 5 · unchecked \/ Supports · S2 · ch\. 5/);
  assert.match(linked.markdown, /Linked entry no longer available/);
  assert.match(linked.markdown, /passage e3/);
  assert.match(linked.markdown, /passage e1/);
  assert.doesNotMatch(linked.markdown, /passage e2|passage e4/);
  assert.doesNotMatch(report('checked').markdown, /Context ·|unchecked|Source Beta/);
  assert.doesNotMatch(report('none').markdown, /Linked entry|Linked evidence|Source Alpha/);
  const record = { version: 1, libraries: [{ libraryId: 'lib', activeId: project.id, projects: [project] }] };
  assert.ok(parseResearchData(record));
  project.brief.links = { synthesis: ['e1', 'e1'] };
  assert.equal(parseResearchData(record), null);
});

test('a source revision cannot inherit verification or an old recall rating without a new check', () => {
  const { project } = fixture();
  const entry = project.evidence.find((e) => e.checked)!;
  project.reviews = [{ evidenceId: entry.id, reviewedAt: '', rating: 'recalled', attempts: 1, answer: 'Recorded' }];
  for (const change of [{ text: 'Different passage' }, { docId: 'b' + entry.id },
    { page: (entry.page ?? 0) + 1 }, { locator: 'chapter' as const }]) {
    const next = { ...entry, ...change };
    const patch = saveEvidencePatch(project, next);
    assert.equal(patch.evidence?.find((e) => e.id === entry.id)?.checked, false);
    assert.deepEqual(patch.reviews, []);
    assert.equal(saveEvidencePatch(project, next, true).evidence?.find((e) => e.id === entry.id)?.checked, true);
  }
  assert.equal(entry.checked, true);
  assert.equal(saveEvidencePatch(project, { ...entry, claim: 'Assess secondary outcomes' })
    .evidence?.find((e) => e.id === entry.id)?.checked, true);
});

test('CSL exports include the same legacy book fields used in the library without private extra metadata', () => {
  const book = paper('book', 'A book', 'BookKey');
  const native = paper('article', 'An article', 'ArticleKey');
  delete book.csl;
  book.venue = '';
  const metadata = { bibType: 'book', volume: 'V', number: '4', pages: '1–62', publisher: 'Press',
    comments: 'private-comment', pdfPassword: 'private-password', rawBibtexOverride: 'private-bib' } as DocExtraUserMeta;
  const refs = [book, native].map((doc, i) => ({ doc, id: doc.id, code: 'S' + (i + 1) }));
  const rows = referenceItems(refs, false, () => metadata);
  assert.deepEqual(rows.map((x) => x.type), ['book', 'article-journal']);
  assert.deepEqual([rows[0].volume, rows[0].issue, rows[0].page, rows[0].publisher], ['V', '4', '1–62', 'Press']);
  assert.doesNotMatch(JSON.stringify(rows), /private-|BookKey|ArticleKey/);
  book.venue = 'Edited imprint';
  assert.equal(referenceItems(refs, false, () => metadata)[0].publisher, 'Edited imprint');
});

test('Notes renders Markdown literals once without interpreting imported markup or creating a tag or citation', () => {
  const { project, docs } = fixture();
  project.question = 'A & B (p < 0.05) #1 and <img src=x> &lt;b&gt; *literal* [@bogus]';
  docs[0].title = 'A & B (early) #2';
  const { markdown } = projectMarkdown(reviewProject(project, docs, 'default'), { ...DEFAULT_BRIEF_EXPORT, links: true }, 'default');
  const rendered = renderObsidianMarkdownToHtml(markdown, [], docs);
  assert.match(rendered, /A &amp; B \(p &lt; 0\.05\) #1 and &lt;img src=x&gt; &amp;lt;b&amp;gt; \*literal\* \[@bogus\]/);
  assert.match(rendered, /A &amp; B \(early\) #2<\/a>/);
  assert.doesNotMatch(rendered, /<img|data-fks-tag-chip|data-fks-open-doc|&amp;amp;/);
});

test('brief text and reference titles preserve paired equality tests when opened in Notes', () => {
  const { project, docs } = fixture();
  const expression = 'arm == 1 and visit == 2';
  project.question = 'p = .05, ' + expression;
  for (const doc of docs) doc.title = 'Rule === exact and a == b';
  for (const links of [true, false]) {
    const { markdown } = projectMarkdown(reviewProject(project, docs, 'default'), { ...DEFAULT_BRIEF_EXPORT, links }, 'default');
    assert.match(markdown, /p = \.05/);
    const rendered = renderObsidianMarkdownToHtml(markdown, [], docs);
    assert.ok(rendered.includes(expression));
    assert.ok(rendered.includes('Rule === exact and a == b'));
    assert.doesNotMatch(rendered, /<mark\b/);
  }
});

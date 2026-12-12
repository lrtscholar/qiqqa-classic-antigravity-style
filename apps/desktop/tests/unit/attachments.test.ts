import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { Creator } from '../../src/csl_item';
import { DEFAULT_RENAME_TEMPLATE, cleanFileStem, parseRenameTemplate, renameFieldsOf, renderRenameTemplate, withExtension, type RenameFields } from '../../src/rename_template';
import { planRenames } from '../../src/file_rename_plan';
import {
  arxivIdFrom,
  cleanDoi,
  describeOutcome,
  findFullText,
  fullTextSteps,
  looksLikePdfUrl,
  openAlexPdfUrls,
  pmcidFrom,
  unpaywallPdfUrls,
  type FullTextDeps,
  type FullTextStep,
} from '../../src/fulltext_core';
import { SNAPSHOT_CSP, locateQuote, quoteFromOffsets, segmentsFor, snapshotSrcdoc } from '../../src/snapshot_anchor';
import { attachmentBytes, attachmentCount, attachmentsOf, formatBytes, isViewable, kindLabel, setAttachmentIndexForTests, trashedAttachmentsOf, type AttachmentRecord } from '../../src/attachments_core';
import { validateFileRenamePrefs, validateFullTextPrefs, validateResolverUrl } from '../../src/attachment_prefs';
import { itemColumnSortKey, itemColumnText } from '../../src/library_columns';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';

const author = (family: string, given = ''): Creator => ({ family, given, role: 'author' });

function fields(over: Partial<RenameFields> = {}): RenameFields {
  return {
    creators: [author('Smith', 'Jane Ann'), author('Jones', 'Bob')],
    year: '2020',
    title: 'Learning to rank: with partial labels and noisy clicks in the wild',
    shortTitle: '',
    journal: 'Journal of Testing',
    journalAbbr: 'J. Test.',
    publisher: '',
    volume: '12',
    issue: '3',
    pages: '1-20',
    citekey: 'smith2020learning',
    itemType: 'Journal article',
    doi: '10.1000_xyz',
    ...over,
  };
}

const render = (tpl: string, f = fields()) => {
  const t = parseRenameTemplate(tpl);
  assert.ok(t.ok, tpl + (t.ok ? '' : ` → ${t.error}`));
  return renderRenameTemplate(t, f);
};

// ------------------------------------------------------------------ rename template

test('the default template names files "Author - Year - Title"', () => {
  assert.equal(render(DEFAULT_RENAME_TEMPLATE), 'Smith and Jones - 2020 - Learning to rank with partial labels and noisy clicks in the wild');
  assert.equal(render(DEFAULT_RENAME_TEMPLATE, fields({ creators: [author('Smith'), author('Jones'), author('Lee')] })).startsWith('Smith et al. - 2020 - '), true);
  assert.equal(render(DEFAULT_RENAME_TEMPLATE, fields({ creators: [author('Smith')], year: '' })), 'Smith - Learning to rank with partial labels and noisy clicks in the wild');
  // No authors: prefix/suffix vanish with the value.
  assert.equal(render(DEFAULT_RENAME_TEMPLATE, fields({ creators: [], year: '' })).startsWith('Learning'), true);
});

test('name options: max, etal, join, and, form', () => {
  const f = fields({ creators: [author('Smith', 'Jane Ann'), author('Jones', 'Bob'), author('Lee', 'Kim')] });
  assert.equal(render('{authors}', f), 'Smith, Jones, Lee');
  assert.equal(render('{authors|max=2}', f), 'Smith, Jones et al');  // a trailing dot is dropped: Windows refuses it
  assert.equal(render('{authors|max=2|etal=}', f), 'Smith, Jones');
  assert.equal(render('{authors|join=_|and=_}', f), 'Smith_Jones_Lee');
  assert.equal(render('{authors|form=initials|join=}', f), 'SJL');
  assert.equal(render('{author|form=full}', fields({ creators: [author('Smith', 'Jane Ann')] })), 'Jane Ann Smith');
  assert.equal(render('{authors|form=family-initials|max=1}', f), 'Smith JA et al');
  assert.equal(render('{authorcount}', f), '3');
  // Editors stand in for a missing author in {author}; {authors} stays authors only.
  const eds = fields({ creators: [{ family: 'Editor', given: 'E', role: 'editor' }] });
  assert.equal(render('{author}', eds), 'Editor');
  assert.equal(render('{authors}', eds), '');
  assert.equal(render('{editors}', eds), 'Editor');
  assert.equal(render('{creators}', eds), 'Editor');
});

test('truncation, case, separators, groups and escapes', () => {
  assert.equal(render('{title|words=3}'), 'Learning to rank');
  assert.equal(render('{title|chars=20}'), 'Learning to rank');
  assert.equal(render('{title|words=4|case=snake}'), 'learning_to_rank_with');
  assert.equal(render('{title|words=3|case=kebab}'), 'learning-to-rank');
  assert.equal(render('{title|words=3|case=camel}'), 'learningToRank');
  assert.equal(render('{title|words=3|case=upper}'), 'LEARNING TO RANK');
  assert.equal(render('{title|words=3|case=title}'), 'Learning To Rank');
  assert.equal(render('{title|words=3|sep=.}'), 'Learning.to.rank');
  assert.equal(render('{shorttitle}'), 'Learning to rank');
  assert.equal(render('[{journalabbr} ]{year}'), 'J. Test. 2020');
  assert.equal(render('[{publisher} ]{year}'), '2020');
  assert.equal(render('{citekey}\\[v2\\]'), 'smith2020learning[v2]');
  assert.equal(render('{itemtype} {volume}({issue}) {pages}'), 'Journal article 12(3) 1-20');
  // Reserved characters from the data never reach the file name.
  assert.equal(render('{title}', fields({ title: 'A/B: what? <yes> | no*' })), 'A B what yes no');
});

test('template errors are explained', () => {
  const err = (t: string) => {
    const p = parseRenameTemplate(t);
    assert.equal(p.ok, false, t);
    return p.ok ? '' : p.error;
  };
  assert.match(err('{nope}'), /unknown variable "nope"/);
  assert.match(err('{title|max=2}'), /"max" is not an option of \{title\}/);
  assert.match(err('{title|words=x}'), /whole number/);
  assert.match(err('{title|case=shout}'), /case= must be/);
  assert.match(err('{title'), /not closed/);
  assert.match(err('title}'), /closes no variable/);
  assert.match(err('[{title}'), /not closed/);
  assert.match(err('{title}]'), /closes no group/);
  assert.match(err('{}'), /empty variable/);
});

test('file stems are safe on every system', () => {
  assert.equal(cleanFileStem('..hidden. '), 'hidden');
  assert.equal(cleanFileStem('a'.repeat(400)).length, 150);
  assert.equal(withExtension('', 'PDF'), 'attachment.pdf');
  assert.equal(withExtension('Smith 2020', '.pdf'), 'Smith 2020.pdf');
});

test('renameFieldsOf reads the item data of a record (display fields win, as elsewhere)', () => {
  const doc = {
    id: 'd1',
    doc_kind: 'pdf',
    title: 'Shared title',
    authors_display: 'Smith, Jo',
    year: 2021,
    venue: 'Venue',
    citekey: 'smith2019',
    doi: '10.1/abc',
    csl: { type: 'article-journal', title: 'Shared title', author: [{ family: 'Smith', given: 'Jo' }], issued: { 'date-parts': [[2021]] }, 'container-title-short': 'JT' },
  } as unknown as DocRecord;
  const f = renameFieldsOf(doc, null);
  assert.equal(f.title, 'Shared title');
  assert.equal(f.year, '2021');
  assert.equal(f.journalAbbr, 'JT');
  assert.equal(f.doi, '10.1_abc');
  assert.equal(f.creators[0].family, 'Smith');
});

// ------------------------------------------------------------------ rename plan

function att(over: Partial<AttachmentRecord>): AttachmentRecord {
  return {
    id: 'a1',
    library_id: 'lib',
    doc_id: 'd1',
    kind: 'stored',
    title: 'Supplement',
    file_name: 'supp.pdf',
    content_blake3: 'ab',
    ext: 'pdf',
    link_path: null,
    link_relative: false,
    mime: 'application/pdf',
    size_bytes: 100,
    source_url: '',
    highlights: [],
    added_at_ms: 1,
    modified_at_ms: 1,
    deleted_hlc: null,
    ...over,
  };
}

test('the rename plan names primary and other files uniquely and marks linked files', () => {
  const items = [
    {
      docId: 'd1',
      title: 'Paper',
      primaryName: 'old.pdf',
      primaryExt: 'pdf',
      extras: [att({ id: 'a1' }), att({ id: 'a2', kind: 'linked', file_name: 'x.pdf' }), att({ id: 'a3', kind: 'snapshot', ext: 'html' }), att({ id: 'a4', ext: 'xlsx', file_name: 'Smith 2020.xlsx' })],
      stem: 'Smith 2020',
    },
    { docId: 'd2', title: 'Empty', primaryName: 'keep.pdf', primaryExt: 'pdf', extras: [], stem: '' },
    { docId: 'd3', title: 'Same', primaryName: 'Same 2020.pdf', primaryExt: 'pdf', extras: [], stem: 'Same 2020' },
  ];
  const only = planRenames(items, false);
  assert.deepEqual(
    only.map((r) => [r.from, r.to, r.unchanged]),
    [
      ['old.pdf', 'Smith 2020.pdf', false],
      ['Same 2020.pdf', 'Same 2020.pdf', true],
    ]
  );
  const all = planRenames(items, true);
  assert.deepEqual(
    all.filter((r) => r.target.docId === 'd1').map((r) => [r.to, r.onDisk, r.unchanged]),
    [
      ['Smith 2020.pdf', false, false],
      ['Smith 2020 (2).pdf', false, false],
      ['Smith 2020 (3).pdf', true, false],
      ['Smith 2020.xlsx', false, true],
    ]
  );
});

// ------------------------------------------------------------------ find full text

function deps(over: Partial<FullTextDeps> & { answers?: Record<string, unknown> } = {}): FullTextDeps & { asked: string[] } {
  const asked: string[] = [];
  const answers = over.answers ?? {};
  return {
    asked,
    contactEmail: 'me@example.org',
    resolvers: [],
    proxy: null,
    fetchJson: async (url: string) => {
      asked.push(url);
      const hit = Object.entries(answers).find(([k]) => url.includes(k));
      if (!hit) throw new Error('not found (HTTP 404)');
      return hit[1];
    },
    ...over,
  };
}

async function collect(gen: AsyncGenerator<FullTextStep>): Promise<FullTextStep[]> {
  const out: FullTextStep[] = [];
  for await (const s of gen) out.push(s);
  return out;
}

test('identifier helpers', () => {
  assert.equal(cleanDoi('https://doi.org/10.1000/ABC'), '10.1000/ABC');
  assert.equal(cleanDoi('doi:10.1000/x'), '10.1000/x');
  assert.equal(cleanDoi('not a doi'), null);
  assert.equal(arxivIdFrom('10.48550/arXiv.2101.00001', null, ''), '2101.00001');
  assert.equal(arxivIdFrom(null, 'https://arxiv.org/abs/2101.00001v2', ''), '2101.00001v2');
  assert.equal(arxivIdFrom(null, null, 'Preprint arXiv: 1905.12345v3'), '1905.12345v3');
  assert.equal(arxivIdFrom(null, null, 'nothing'), null);
  assert.equal(pmcidFrom('', 'PMCID: PMC1234567'), 'PMC1234567');
  assert.equal(pmcidFrom('PMC7654321'), 'PMC7654321');
  assert.equal(pmcidFrom('none'), null);
  assert.ok(looksLikePdfUrl('https://x.org/paper.pdf'));
  assert.ok(looksLikePdfUrl('https://x.org/doi/pdf/10.1/x'));
  assert.ok(!looksLikePdfUrl('https://x.org/article/123'));
  assert.ok(!looksLikePdfUrl('javascript:alert(1).pdf'));
});

test('OpenAlex and Unpaywall answers give PDF addresses, best first', () => {
  assert.deepEqual(
    openAlexPdfUrls({
      best_oa_location: { pdf_url: 'https://a.org/best.pdf' },
      locations: [{ is_oa: true, pdf_url: 'https://a.org/best.pdf' }, { is_oa: false, pdf_url: 'https://closed.org/x.pdf' }, { is_oa: true, pdf_url: 'https://repo.org/y.pdf' }],
      open_access: { oa_url: 'https://landing.org/article' },
    }),
    ['https://a.org/best.pdf', 'https://repo.org/y.pdf']
  );
  assert.deepEqual(unpaywallPdfUrls({ best_oa_location: { url_for_pdf: null }, oa_locations: [{ url_for_pdf: 'https://u.org/1.pdf' }, { url_for_pdf: 'ftp://bad' }] }), ['https://u.org/1.pdf']);
  assert.deepEqual(openAlexPdfUrls(null), []);
});

test('sources are asked in order: OpenAlex, Unpaywall, arXiv/PMC, URL, custom, proxy', async () => {
  const d = deps({
    answers: {
      'api.openalex.org': { best_oa_location: { pdf_url: 'https://oa.org/1.pdf' } },
      'api.unpaywall.org': { best_oa_location: { url_for_pdf: 'https://up.org/2.pdf' } },
    },
    resolvers: [{ name: 'Mine', url: 'https://r.example/pdf?doi={doi}' }],
    proxy: { kind: 'ezproxy', proxyHost: 'ezproxy.univ.edu', hyphens: true, loginPrefix: 'https://ezproxy.univ.edu/login?url=', hosts: [], learnedAtMs: 0 },
  });
  const steps = await collect(fullTextSteps({ doi: '10.1000/x', arxivId: '2101.00001', pmcid: 'PMC123', url: 'https://pub.org/paper.pdf' }, d));
  const cands = steps.filter((s) => s.kind === 'candidate').map((s) => (s.kind === 'candidate' ? [s.candidate.source, s.candidate.url, s.candidate.fetchable] : []));
  assert.deepEqual(cands, [
    ['openalex', 'https://oa.org/1.pdf', true],
    ['unpaywall', 'https://up.org/2.pdf', true],
    ['arxiv', 'https://arxiv.org/pdf/2101.00001', true],
    ['pmc', 'https://europepmc.org/articles/PMC123?pdf=render', true],
    ['url', 'https://pub.org/paper.pdf', true],
    ['custom', 'https://r.example/pdf?doi=10.1000%2Fx', true],
    ['proxy', 'https://ezproxy.univ.edu/login?url=https://doi.org/10.1000/x', false],
  ]);
  assert.ok(d.asked[1].includes('email=me%40example.org'));
});

test('find full text stops at the first PDF that attaches and never asks later services', async () => {
  const d = deps({ answers: { 'api.openalex.org': { best_oa_location: { pdf_url: 'https://oa.org/1.pdf' } } } });
  const tried: string[] = [];
  const out = await findFullText({ doi: '10.1000/x', arxivId: null, pmcid: null, url: null }, d, async (c) => {
    tried.push(c.url);
    return { ok: true };
  });
  assert.equal(out.status, 'attached');
  assert.deepEqual(tried, ['https://oa.org/1.pdf']);
  assert.equal(d.asked.length, 1, 'Unpaywall was not asked');
});

test('a download that is not a PDF is reported and the next source is tried', async () => {
  const d = deps({ answers: { 'api.openalex.org': { best_oa_location: { pdf_url: 'https://oa.org/landing.pdf' } } }, contactEmail: '' });
  const out = await findFullText({ doi: '10.1000/x', arxivId: '2101.00001', pmcid: null, url: null }, d, async (c) =>
    c.source === 'openalex' ? { ok: false, reason: 'the link gave a web page, not a PDF' } : { ok: true }
  );
  assert.equal(out.status, 'attached');
  assert.equal(out.status === 'attached' && out.source, 'arxiv');
  assert.ok(out.tried.some((t) => t.source === 'unpaywall' && /contact email/.test(t.reason)));
  assert.ok(out.tried.some((t) => t.source === 'openalex' && /not a PDF/.test(t.reason)));
});

test('nothing public: the proxy is offered to open in the browser; nothing at all: not found with reasons', async () => {
  const proxy = { kind: 'ezproxy', proxyHost: 'ez.u.edu', hyphens: false, loginPrefix: 'https://ez.u.edu/login?url=', hosts: [], learnedAtMs: 0 };
  const viaProxy = await findFullText({ doi: '10.1000/x', arxivId: null, pmcid: null, url: null }, deps({ proxy }), async () => ({ ok: false, reason: 'x' }));
  assert.equal(viaProxy.status, 'open-in-browser');
  assert.match(describeOutcome(viaProxy), /Open it through Library proxy \(ez\.u\.edu\)/);
  const none = await findFullText({ doi: '10.1000/x', arxivId: null, pmcid: null, url: 'https://pub.org/article' }, deps(), async () => ({ ok: false, reason: 'x' }));
  assert.equal(none.status, 'not-found');
  assert.match(describeOutcome(none), /OpenAlex: the work is not in this index/);
  const noIds = await findFullText({ doi: null, arxivId: null, pmcid: null, url: null }, deps(), async () => ({ ok: true }));
  assert.equal(noIds.status, 'not-found');
  assert.match(describeOutcome(noIds), /no identifiers/);
});

test('custom resolver addresses are validated', () => {
  assert.equal(validateResolverUrl('https://r.example/?doi={doi}'), null);
  assert.match(validateResolverUrl('http://r.example/?doi={doi}') ?? '', /https/);
  assert.match(validateResolverUrl('https://r.example/') ?? '', /\{doi\}/);
  const p = validateFullTextPrefs({ resolvers: [{ name: 'A', url: 'https://a/{doi}' }, { url: 'javascript:{doi}' }, 'junk'] });
  assert.deepEqual(p?.resolvers, [{ name: 'A', url: 'https://a/{doi}' }]);
  assert.deepEqual(validateFileRenamePrefs({ template: '{bad}', renameNewFiles: false }), { template: DEFAULT_RENAME_TEMPLATE, renameNewFiles: false, renameOnEdit: true });
  assert.deepEqual(validateFileRenamePrefs({}), { template: DEFAULT_RENAME_TEMPLATE, renameNewFiles: true, renameOnEdit: true });
});

// ------------------------------------------------------------------ snapshots

test('text-quote anchors find the right occurrence again', () => {
  const text = 'The cat sat. The cat ran away. The cat slept.';
  const second = text.indexOf('cat ran') ;
  const q = quoteFromOffsets(text, second, second + 3, 8);
  assert.deepEqual(q, { exact: 'cat', prefix: 'at. The ', suffix: ' ran awa' });
  assert.deepEqual(locateQuote(text, q), { start: second, end: second + 3 });
  // After an edit before it, the context still finds it.
  const edited = 'Intro. ' + text;
  assert.deepEqual(locateQuote(edited, q), { start: second + 7, end: second + 10 });
  assert.equal(locateQuote(text, { exact: 'dog', prefix: '', suffix: '' }), null);
  assert.deepEqual(segmentsFor([5, 5, 5], 3, 12), [
    { node: 0, from: 3, to: 5 },
    { node: 1, from: 0, to: 5 },
    { node: 2, from: 0, to: 2 },
  ]);
});

test('snapshots get a no-script content policy at the top of head', () => {
  assert.match(SNAPSHOT_CSP, /default-src 'none'/);
  assert.doesNotMatch(SNAPSHOT_CSP, /script-src/);
  const a = snapshotSrcdoc('<!DOCTYPE html><html lang="en"><head><title>T</title></head><body>x</body></html>');
  assert.ok(a.startsWith('<!DOCTYPE html><html lang="en"><head><meta http-equiv="Content-Security-Policy"'));
  const b = snapshotSrcdoc('<html><body>x</body></html>');
  assert.ok(b.startsWith('<html><head><meta http-equiv="Content-Security-Policy"'));
  const c = snapshotSrcdoc('<p>fragment</p>');
  assert.ok(c.startsWith('<!DOCTYPE html><html><head><meta http-equiv'));
  assert.ok(c.includes('<body><p>fragment</p></body>'));
});

// ------------------------------------------------------------------ index and columns

test('attachment counts and sizes feed the Files columns', () => {
  setAttachmentIndexForTests(
    [att({ id: 'a1', doc_id: 'd1', size_bytes: 2048 }), att({ id: 'a2', doc_id: 'd1', size_bytes: 1024, deleted_hlc: 'x' }), att({ id: 'a3', doc_id: 'd2', kind: 'snapshot', ext: 'html', size_bytes: 10 })],
    { d1: 1024 * 1024 }
  );
  const d1 = { id: 'd1', doc_kind: 'pdf', title: 'T', authors_display: 'A' } as DocRecord;
  const d2 = { id: 'd2', doc_kind: 'vanilla', title: 'U', authors_display: 'B' } as DocRecord;
  assert.equal(attachmentsOf('d1').length, 1);
  assert.equal(trashedAttachmentsOf('d1').length, 1);
  assert.equal(attachmentCount(d1), 2);
  assert.equal(attachmentBytes(d1), 1024 * 1024 + 2048);
  assert.equal(attachmentCount(d2), 1);
  const ex = {} as DocExtraUserMeta;
  assert.equal(itemColumnText('attcount', d1, ex), '2');
  assert.equal(itemColumnText('attsize', d1, ex), '1.0 MB');
  assert.equal(itemColumnSortKey('attsize', d1, ex), 1024 * 1024 + 2048);
  assert.equal(formatBytes(0), '');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(15 * 1024), '15 KB');
  assert.equal(kindLabel({ kind: 'linked', ext: 'pdf' }), 'PDF (linked)');
  assert.equal(kindLabel({ kind: 'snapshot', ext: 'html' }), 'Web snapshot');
  assert.ok(isViewable({ kind: 'stored', ext: 'epub' }));
  assert.ok(!isViewable({ kind: 'stored', ext: 'xlsx' }));
  setAttachmentIndexForTests([]);
});

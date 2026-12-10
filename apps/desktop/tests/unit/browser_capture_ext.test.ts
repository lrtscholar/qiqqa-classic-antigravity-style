// Browser extension (extensions/browser-capture): shared helpers, record clean-ups, proxy
// learning, the batch job state machine and the generic page reader. Pages are synthetic.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXT_DIR, EXT_LIBS, fakeFetch, loadExtension, makeEnv, parseHtml } from './ext_harness';

const FC = await loadExtension();

test('the manifest loads every library and adapter before content.js, and no file runs remote code', () => {
  const manifest = JSON.parse(readFileSync(join(EXT_DIR, 'manifest.json'), 'utf8'));
  const scripts: string[] = manifest.content_scripts[0].js;
  assert.deepEqual(scripts, [...EXT_LIBS.filter((f) => f !== 'lib/job.js'), 'content.js']);
  assert.ok(manifest.permissions.includes('alarms'));
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1:23119/*']);
  const files = ['background.js', 'content.js', 'popup.js', ...readdirSync(join(EXT_DIR, 'lib')).map((f) => `lib/${f}`), ...readdirSync(join(EXT_DIR, 'adapters')).map((f) => `adapters/${f}`)];
  for (const f of files) {
    const src = readFileSync(join(EXT_DIR, f), 'utf8');
    assert.doesNotMatch(src, /\beval\s*\(|new Function\s*\(|\.innerHTML\s*=|import\s*\(\s*['"]https?:/, f);
  }
  const html = readFileSync(join(EXT_DIR, 'popup.html'), 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src=["']https?:/);
});

test('adapters are registered with the generic reader last', () => {
  const ids = FC.adapters.map((a: { id: string }) => a.id);
  assert.equal(ids[ids.length - 1], 'generic');
  for (const id of ['ebscohost', 'ebsco-research', 'pubmed', 'arxiv', 'jstor', 'proquest', 'wos', 'scopus', 'scholar', 'sciencedirect', 'atypon', 'springer', 'ssrn']) {
    const a = FC.adapterById(id);
    assert.ok(a, id);
    for (const fn of ['detect', 'listItems', 'fetchRecord', 'findPdf']) assert.equal(typeof a[fn], 'function', `${id}.${fn}`);
  }
});

test('DOIs, titles and years are cleaned the same way everywhere', () => {
  assert.equal(FC.cleanDoi('https://doi.org/10.1002/smj.4250171110.'), '10.1002/smj.4250171110');
  assert.equal(FC.cleanDoi('doi: 10.5465/amr.2020.0001)'), '10.5465/amr.2020.0001');
  assert.equal(FC.cleanDoi('no doi here'), '');
  assert.equal(FC.normTitle('  Théorie: the (Firm)! '), 'theorie the firm');
  assert.equal(FC.yearOf('Spring 1993'), 1993);
  assert.equal(FC.yearOf('n.d.'), null);
  assert.equal(FC.base64Url('ab?__x'), 'YWI_X194');
  assert.equal(FC.jitter(1000, 2000, 0), 1000);
  assert.equal(FC.jitter(1000, 2000, 1), 2000);
});

test('robot checks are recognised, ordinary pages with a comment captcha are not', () => {
  assert.equal(FC.isChallenge({ status: 429, url: 'https://x/', text: '' }), false, 'a bare 429 is throttling, not a robot check');
  assert.ok(FC.isChallenge({ status: 429, url: 'https://x/', text: '<p>Please verify you are a human</p>' }));
  assert.ok(FC.isChallenge({ status: 200, url: 'https://scholar.google.com/sorry/index?continue=x', text: '' }));
  assert.ok(FC.isChallenge({ status: 200, url: 'https://scholar.google.com/scholar', text: '<div id="gs_captcha_ccl">' }));
  assert.ok(FC.isChallenge({ status: 403, url: 'https://x/', text: '<div class="g-recaptcha"></div>' }));
  assert.ok(FC.isChallenge({ status: 503, url: 'https://x/', text: '<script src="/cdn-cgi/challenge-platform/h/b"></script>' }));
  const longPage = `<article>${'text '.repeat(10000)}</article><div class="g-recaptcha"></div>`;
  assert.equal(FC.isChallenge({ status: 200, url: 'https://x/', text: longPage }), false);
  assert.equal(FC.isChallenge({ status: 200, url: 'https://x/', text: 'TY  - JOUR\nER  - ' }), false);
});

test('RIS clean-ups: DOI under DI or L3, capitals, boilerplate and dropped tags', () => {
  const raw = '﻿TY  - JOUR\r\nTI  - THE KNOWLEDGE-BASED VIEW OF THE FIRM\r\nAU  - GRANT, ROBERT M.\r\nL3  - 10.1002/smj.4250171110\r\nAB  - Firms exist to integrate knowledge. [ABSTRACT FROM AUTHOR] Copyright of Strategic Management Journal is the property of Wiley.\r\nM3  - Article\r\nN1  - Accession Number: 123\r\nER  - \r\n';
  const out = FC.fixRis(raw, { fixCaps: true, stripBoilerplate: true, dropTags: ['M3', 'N1'] });
  assert.match(out, /^TY {2}- JOUR$/m);
  assert.match(out, /^TI {2}- The Knowledge-Based View of the Firm$/m);
  assert.match(out, /^AU {2}- Grant, Robert M\.$/m);
  assert.match(out, /^DO {2}- 10\.1002\/smj\.4250171110$/m);
  assert.match(out, /^AB {2}- Firms exist to integrate knowledge\.$/m);
  assert.doesNotMatch(out, /M3|N1|L3|\r/);
  // An existing DO is kept and DI is not duplicated.
  const both = FC.fixRis('TY  - JOUR\nDO  - 10.1/a\nDI  - 10.1/b\nER  - ', {});
  assert.equal((both.match(/^DO/gm) || []).length, 1);
  assert.match(both, /DI {2}- 10\.1\/b/);
});

test('Web of Science tagged export becomes RIS', () => {
  const tagged = ['FN Clarivate Analytics Web of Science', 'VR 1.0', 'PT J', 'AU Grant, RM', 'AF Grant, Robert M.', 'TI Toward a knowledge-based theory', '   of the firm', 'SO STRATEGIC MANAGEMENT JOURNAL', 'DE knowledge; firm theory', 'PY 1996', 'VL 17', 'BP 109', 'EP 122', 'DI 10.1002/smj.4250171110', 'UT WOS:A1996WB82400008', 'ER', '', 'EF'].join('\n');
  const ris = FC.wosTaggedToRis(tagged);
  assert.ok(FC.looksLikeRis(ris));
  assert.match(ris, /^TI {2}- Toward a knowledge-based theory of the firm$/m);
  assert.match(ris, /^AU {2}- Grant, Robert M\.$/m);
  assert.match(ris, /^JO {2}- STRATEGIC MANAGEMENT JOURNAL$/m);
  assert.match(ris, /^SP {2}- 109$/m);
  assert.match(ris, /^DO {2}- 10\.1002\/smj\.4250171110$/m);
  assert.match(ris, /^KW {2}- firm theory$/m);
  assert.match(ris, /^AN {2}- WOS:A1996WB82400008$/m);
});

test('COinS and unAPI are read', () => {
  const kev = 'ctx_ver=Z39.88-2004&amp;rft_val_fmt=info%3Aofi%2Ffmt%3Akev%3Amtx%3Ajournal&amp;rft.atitle=Absorptive+capacity&amp;rft.jtitle=Administrative+Science+Quarterly&amp;rft.au=Cohen%2C+Wesley&amp;rft.au=Levinthal%2C+Daniel&amp;rft.date=1990&amp;rft.volume=35&amp;rft.spage=128&amp;rft.epage=152&amp;rft_id=info%3Adoi%2F10.2307%2F2393553';
  const csl = FC.parseCoins(kev);
  assert.equal(csl.title, 'Absorptive capacity');
  assert.equal(csl['container-title'], 'Administrative Science Quarterly');
  assert.deepEqual(csl.author, [{ family: 'Cohen', given: 'Wesley' }, { family: 'Levinthal', given: 'Daniel' }]);
  assert.deepEqual(csl.issued, { 'date-parts': [[1990]] });
  assert.equal(csl.page, '128-152');
  assert.equal(csl.DOI, '10.2307/2393553');
  assert.equal(FC.parseCoins('rft.genre=article'), null);
  const formats = FC.parseUnapiFormats('<formats id="x"><format name="mods" type="application/xml"/><format name="bibtex" type="text/x-bibtex"/><format name="ris" type="application/x-research-info-systems"/></formats>');
  assert.deepEqual(FC.bestUnapiFormat(formats), { name: 'ris', kind: 'ris' });
  assert.equal(FC.bestUnapiFormat([{ name: 'marc', type: 'application/marc' }]), null);
});

test('library proxies are recognised from addresses and undone on saved links', () => {
  const login = FC.detectProxy('https://ezproxy.univ.edu/login?url=https://www.jstor.org/stable/123');
  assert.deepEqual(login, { kind: 'ezproxy', proxyHost: 'ezproxy.univ.edu', hyphens: false, loginPrefix: 'https://ezproxy.univ.edu/login?url=', hosts: ['www.jstor.org'] });
  const hy = FC.detectProxy('https://www-jstor-org.ezproxy.univ.edu/stable/123');
  assert.equal(hy.proxyHost, 'ezproxy.univ.edu');
  assert.equal(hy.hyphens, true);
  assert.deepEqual(hy.hosts, ['www.jstor.org']);
  const dotted = FC.detectProxy('https://onlinelibrary.wiley.com.libproxy.example.ac.uk/doi/10.1/x');
  assert.equal(dotted.proxyHost, 'libproxy.example.ac.uk');
  assert.deepEqual(dotted.hosts, ['onlinelibrary.wiley.com']);
  const real = FC.detectProxy('https://search-ebscohost--com.ezproxy.univ.edu/');
  assert.deepEqual(real.hosts, ['search.ebscohost-com']);
  const oa = FC.detectProxy('https://go.openathens.net/redirector/univ.edu?url=https%3A%2F%2Fwww.nature.com%2Farticles%2Fx');
  assert.equal(oa.kind, 'openathens');
  assert.equal(oa.loginPrefix, 'https://go.openathens.net/redirector/univ.edu?url=');
  assert.deepEqual(oa.hosts, ['www.nature.com']);
  // Ordinary sign-in pages and hosts are not proxies.
  assert.equal(FC.detectProxy('https://accounts.example.com/login?url=https://x.org/'), null);
  assert.equal(FC.detectProxy('https://www.jstor.org/stable/123'), null);
  assert.equal(FC.detectProxy('https://mail.proxy.example.com/'), null);

  let rules = FC.mergeProxyRule([], hy, 5).rules;
  const again = FC.mergeProxyRule(rules, FC.detectProxy('https://www-sciencedirect-com.ezproxy.univ.edu/x'), 6);
  assert.ok(again.changed);
  rules = again.rules;
  assert.deepEqual(rules[0].hosts, ['www.jstor.org', 'www.sciencedirect.com']);
  assert.equal(FC.mergeProxyRule(rules, hy, 7).changed, false);
  assert.equal(FC.unproxyUrl('https://www-jstor-org.ezproxy.univ.edu/stable/123?x=1', rules), 'https://www.jstor.org/stable/123?x=1');
  assert.equal(FC.unproxyUrl('https://www.jstor.org/stable/1', rules), 'https://www.jstor.org/stable/1');
  assert.equal(FC.proxiedUrl('https://doi.org/10.1/x', rules[0]), 'https://ezproxy.univ.edu/login?url=https://doi.org/10.1/x');
  assert.equal(FC.proxiedUrl('https://doi.org/10.1/x', oa), 'https://go.openathens.net/redirector/univ.edu?url=https%3A%2F%2Fdoi.org%2F10.1%2Fx');
});

test('a batch job saves records, then PDFs, and survives failures, pauses and retries', () => {
  const J = FC.Job;
  const items = Array.from({ length: 5 }, (_, i) => ({ key: `k${i}`, title: `T${i}`, meta: {}, wantPdf: i < 3 }));
  const job = J.create({ id: 'j', tabId: 7, adapterId: 'ebscohost', items, cap: 4, target: { tags: ['a'] }, now: 1 });
  assert.equal(job.items.length, 4);
  assert.ok(job.truncated);
  assert.deepEqual(J.nextAction(job), { type: 'record', index: 0 });
  J.recordSaved(job, 0, { status: 'pending' });
  assert.equal(job.items[0].state, 'saved');
  J.recordSaved(job, 1, { status: 'duplicate', docId: 'd1' });
  assert.equal(job.items[1].pdf, 'skipped');
  J.recordFailed(job, 2, 'HTTP 500');
  assert.equal(job.items[2].state, 'queued', 'one retry');
  J.recordFailed(job, 2, 'HTTP 500');
  assert.equal(job.items[2].state, 'failed');
  assert.deepEqual(J.nextAction(job), { type: 'record', index: 3 });
  J.pause(job, 'robot check');
  assert.equal(J.nextAction(job), null);
  J.resume(job);
  J.recordSaved(job, 3, { status: 'saved', docId: 'd3' });
  assert.equal(job.items[3].state, 'done', 'no PDF wanted');
  assert.deepEqual(J.nextAction(job), { type: 'pdf', index: 0 });
  J.pdfResult(job, 0, 'needs-click', { url: 'https://x/pdf' });
  assert.deepEqual(J.nextAction(job), { type: 'finish' });
  J.finish(job);
  assert.equal(job.status, 'done');
  assert.equal(J.summaryText(job), 'Saved 2 of 4 · 1 already in your library · 1 failed · 1 PDF needs your click');
  assert.equal(J.retryFailed(job), 1);
  assert.equal(job.status, 'running');
  assert.deepEqual(J.nextAction(job), { type: 'record', index: 2 });
  // The desktop later reports the pending record bound and a waiting PDF attached.
  job.items[3].pdf = 'waiting';
  J.applyProgress(job, { items: [{ key: 'k0', status: 'saved', docId: 'd0' }, { key: 'k3', status: 'saved', pdf: 'attached' }] });
  assert.equal(job.items[0].docStatus, 'saved');
  assert.equal(job.items[3].pdf, 'attached');
  J.cancel(job);
  assert.equal(job.items[2].state, 'skipped');
  // Pacing waits only for what is left of the jittered gap.
  const paced = J.create({ id: 'p', items: [], pacing: { minMs: 1000, maxMs: 2000 } });
  paced.lastStepAt = 10_000;
  assert.equal(J.delayFor(paced, 10_500, 0), 500);
  assert.equal(J.delayFor(paced, 20_000, 1), 0);
  assert.equal(J.create({ id: 'c', items, cap: 9999 }).items.length, 5);
});

const ARTICLE = `<!doctype html><html><head><title>Ignored tab title</title>
<meta name="citation_title" content="Dynamic Capabilities and Strategic Management">
<meta name="citation_author" content="Teece, David J."><meta name="citation_author" content="Pisano, Gary">
<meta name="citation_publication_date" content="1997/08/01"><meta name="citation_journal_title" content="Strategic Management Journal">
<meta name="citation_volume" content="18"><meta name="citation_issue" content="7"><meta name="citation_firstpage" content="509"><meta name="citation_lastpage" content="533">
<meta name="citation_pdf_url" content="/pdf/smj.pdf">
<link rel="cite-as" href="https://doi.org/10.1002/(SICI)1097-0266(199708)18:7&lt;509::AID-SMJ882&gt;3.0.CO;2-Z">
<link rel="describedby" type="application/x-research-info-systems" href="/export/ris/882">
</head><body><p>See also 10.1000/other.1 and 10.1000/other.2.</p><a href="/cite.bib">Export BibTeX</a></body></html>`;

test('the generic reader combines Highwire tags, Signposting and export links', async () => {
  const doc = parseHtml(ARTICLE);
  const url = 'https://journals.example.org/article/882';
  const f = FC.extractEmbedded(doc, url);
  assert.equal(f.title, 'Dynamic Capabilities and Strategic Management');
  assert.deepEqual(f.authors, ['Teece, David J.', 'Pisano, Gary']);
  assert.equal(f.pages, '509-533');
  assert.equal(f.pdfUrl, 'https://journals.example.org/pdf/smj.pdf');
  assert.ok(f.doi.startsWith('10.1002/(SICI)'), 'DOI from cite-as, not from the page text');
  const generic = FC.adapterById('generic');
  assert.equal(generic.detect(doc, url), 'single');
  const [item] = generic.listItems(doc, url);
  assert.equal(item.meta.describedby[0].href, 'https://journals.example.org/export/ris/882');
  assert.deepEqual(item.meta.exportLinks, [{ href: 'https://journals.example.org/cite.bib', kind: 'bibtex' }]);
  // The Signposting RIS is used first.
  const ok = fakeFetch({ 'https://journals.example.org/export/ris/882': 'TY  - JOUR\nTI  - From RIS\nER  - ' });
  assert.deepEqual(await generic.fetchRecord(item.key, item.meta, makeEnv(FC, ok.fn, doc, url)), { ris: 'TY  - JOUR\nTI  - From RIS\nER  - ' });
  // When it fails, the BibTeX link; when everything fails, the page's own tags as CSL-JSON.
  const bib = fakeFetch({ 'https://journals.example.org/cite.bib': '@article{x, title={From Bib}}' });
  assert.ok((await generic.fetchRecord(item.key, item.meta, makeEnv(FC, bib.fn, doc, url))).bibtex);
  const none = fakeFetch({});
  const rec = await generic.fetchRecord(item.key, item.meta, makeEnv(FC, none.fn, doc, url));
  assert.equal(rec.csl.title, 'Dynamic Capabilities and Strategic Management');
  assert.deepEqual(rec.csl.issued, { 'date-parts': [[1997, 8, 1]] });
  assert.deepEqual(rec.csl.author[0], { family: 'Teece', given: 'David J.' });
  assert.equal(await generic.findPdf(item.key, item.meta), 'https://journals.example.org/pdf/smj.pdf');
  assert.deepEqual(FC.recordToRaw(rec), { format: 'csl-json', text: JSON.stringify([rec.csl]) });
});

test('the generic reader uses JSON-LD, a single DOI in the text, COinS lists and unAPI', async () => {
  const ld = parseHtml(`<html><head><script type="application/ld+json">{"@type":"ScholarlyArticle","headline":"Data paper","author":[{"name":"Ada Lovelace"}],"datePublished":"2020-02-03"}</script></head><body>Published as 10.5281/zenodo.123.</body></html>`);
  const f = FC.extractEmbedded(ld, 'https://repo.example/rec/1');
  assert.equal(f.title, 'Data paper');
  assert.deepEqual(f.authors, ['Ada Lovelace']);
  assert.equal(f.doi, '10.5281/zenodo.123');
  const many = parseHtml(`<body>${[1, 2, 3].map((i) => `<span class="Z3988" title="rft.atitle=Paper+${i}&amp;rft.date=200${i}&amp;rft_id=info:doi/10.1000/p${i}"></span>`).join('')}</body>`);
  const generic = FC.adapterById('generic');
  assert.equal(generic.detect(many, 'https://catalog.example/search?q=x'), 'multiple');
  const list = generic.listItems(many, 'https://catalog.example/search?q=x');
  assert.deepEqual(list.map((i: { title: string }) => i.title), ['Paper 1', 'Paper 2', 'Paper 3']);
  assert.equal(list[1].meta.doi, '10.1000/p2');
  assert.equal((await generic.fetchRecord(list[0].key, list[0].meta, makeEnv(FC, fakeFetch({}).fn, many, ''))).csl.title, 'Paper 1');
  const un = parseHtml(`<html><head><link rel="unapi-server" type="application/xml" href="https://opac.example/unapi"></head><body><h1>Book</h1><abbr class="unapi-id" title="bib:77"></abbr></body></html>`);
  const [u] = generic.listItems(un, 'https://opac.example/record/77');
  assert.deepEqual(u.meta.unapi, { server: 'https://opac.example/unapi', id: 'bib:77' });
  const ff = fakeFetch({
    'https://opac.example/unapi?id=bib%3A77': '<formats><format name="bibtex" type="text/x-bibtex"/></formats>',
    'https://opac.example/unapi?id=bib%3A77&format=bibtex': '@book{b77, title={Book}}',
  });
  assert.equal((await generic.fetchRecord(u.key, u.meta, makeEnv(FC, ff.fn, un, ''))).bibtex, '@book{b77, title={Book}}');
  // Two different DOIs in the text: none is taken.
  assert.equal(FC.extractEmbedded(parseHtml('<body>10.1000/a and 10.1000/b</body>'), 'https://x.example/').doi, '');
});

test('a robot check stops the fetch with a ChallengeError', async () => {
  const env = makeEnv(FC, fakeFetch({ 'https://x.example/a': { status: 200, text: '<p>Our systems have detected unusual traffic from your computer network.</p>' } }).fn, null, 'https://x.example/');
  await assert.rejects(env.fetchText('https://x.example/a'), (e: { code: string }) => e.code === 'challenge');
});

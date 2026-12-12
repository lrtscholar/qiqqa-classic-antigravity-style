// Site adapters of the browser extension against small synthetic pages written for these
// tests (not copies of real pages). Each test checks detection, the item list, the exact
// export request the adapter makes, and where it looks for the PDF. Several pages sit behind
// EZproxy-style host names to show that adapters match paths, not hosts.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFetch, loadExtension, makeEnv, parseHtml } from './ext_harness';

const FC = await loadExtension();
const RIS = 'TY  - JOUR\nTI  - A record\nER  - \n';

function pick(url: string, html: string) {
  const doc = parseHtml(html);
  const hit = FC.pickAdapter(doc, url);
  return { doc, hit, id: hit?.adapter.id, mode: hit?.mode, items: hit ? hit.adapter.listItems(doc, url) : [] };
}

test('EBSCOhost classic: result rows, RIS export in the session, PDF from the right record', async () => {
  const url = 'https://web-p-ebscohost-com.ezproxy.univ.edu/ehost/results?vid=2&sid=abc-123&bquery=firm';
  const html = `<html><body><form action="/ehost/results?vid=2&amp;sid=abc-123&amp;bdata=JnNpdGU9ZWhvc3Q%3d"></form>
    <ol id="resultlist">
      <li class="result-list-li pt-academicJournal" data-folder='{"Db":"bth","Term":"12345678","Tag":"AN"}'>
        <a class="title-link" href="/ehost/detail/detail?vid=3&amp;sid=abc-123&amp;db=bth&amp;AN=12345678">THE RESOURCE-BASED VIEW</a>
        <a class="record-type pdf-ft" href="/ehost/pdfviewer/pdfviewer?vid=4&amp;sid=abc-123">PDF Full Text</a>
      </li>
      <li class="result-list-li pt-newspaperArticle"><span data-rec='{"db":"nfh","an":"99"}'></span>
        <a class="title-link" href="/ehost/detail/detail?vid=5&amp;sid=abc-123">Second hit</a>
      </li>
    </ol></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'ebscohost');
  assert.equal(mode, 'multiple');
  assert.deepEqual(items.map((i: { key: string }) => i.key), ['bth:12345678', 'nfh:99']);
  assert.equal(items[0].meta.sid, 'abc-123');
  assert.equal(items[0].meta.hasPdf, true);
  assert.equal(items[1].meta.hasPdf, false);
  assert.equal(items[0].meta.publicationType, 'academicJournal');

  const exportUrl = `https://web-p-ebscohost-com.ezproxy.univ.edu/ehost/delivery/ExportPanelSave/${FC.base64Url('bth__12345678__AN')}?sid=abc-123&vid=2&theExportFormat=1`;
  const viewer = 'https://web-p-ebscohost-com.ezproxy.univ.edu/ehost/pdfviewer/pdfviewer?vid=4&sid=abc-123';
  const detail = 'https://web-p-ebscohost-com.ezproxy.univ.edu/ehost/detail/detail?vid=3&sid=abc-123&db=bth&AN=12345678';
  const ff = fakeFetch({
    [exportUrl]: 'TY  - JOUR\nTI  - THE RESOURCE-BASED VIEW OF THE FIRM\nDI  - 10.1002/smj.4250050207\nAB  - Text. [ABSTRACT FROM AUTHOR]\nN1  - Accession Number: 12345678\nER  - \n',
    [detail]: '<html><body><h1 class="title">THE RESOURCE-BASED VIEW</h1></body></html>',
    [viewer]: '<html><body><input type="hidden" data-an="12345678"><iframe id="pdfIframe" src="https://content.ebscohost.com/cds/retrieve?content=signed&amp;sig=1"></iframe></body></html>',
  });
  const waits: number[] = [];
  const env = makeEnv(FC, ff.fn, null, url, waits);
  const rec = await hit.adapter.fetchRecord(items[0].key, items[0].meta, env);
  assert.equal(ff.calls[0].url, exportUrl);
  assert.match(rec.ris, /^TI {2}- The Resource-Based View of the Firm$/m);
  assert.match(rec.ris, /^DO {2}- 10\.1002\/smj\.4250050207$/m);
  assert.match(rec.ris, /^AN {2}- 12345678$/m);
  assert.doesNotMatch(rec.ris, /N1|ABSTRACT FROM/);
  assert.equal(await hit.adapter.findPdf(items[0].key, items[0].meta, env), 'https://content.ebscohost.com/cds/retrieve?content=signed&sig=1');
  // The record's page is opened first (the viewer serves the session's current record), with
  // a paced wait before the viewer.
  assert.deepEqual(ff.calls.slice(1).map((c) => c.url), [detail, viewer]);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 1000 && waits[0] <= 2000, String(waits[0]));
  // A detail page whose own "PDF Full Text" link differs: that link is the one followed.
  const fresh = 'https://web-p-ebscohost-com.ezproxy.univ.edu/ehost/pdfviewer/pdfviewer?vid=9&sid=abc-123';
  const ff2 = fakeFetch({
    [detail]: '<html><body><a class="pdf-ft" href="/ehost/pdfviewer/pdfviewer?vid=9&amp;sid=abc-123">PDF Full Text</a></body></html>',
    [fresh]: '<html><body><input type="hidden" data-an="12345678"><embed id="pdfEmbed" src="https://content.ebscohost.com/fresh.pdf"></body></html>',
  });
  assert.equal(await hit.adapter.findPdf(items[0].key, items[0].meta, makeEnv(FC, ff2.fn, null, url)), 'https://content.ebscohost.com/fresh.pdf');

  // The viewer still showing another record's PDF is refused.
  const wrong = fakeFetch({ [detail]: '<html></html>', [viewer]: '<html><body><input data-an="777"><iframe id="pdfIframe" src="https://content.ebscohost.com/x.pdf"></iframe></body></html>' });
  await assert.rejects(hit.adapter.findPdf(items[0].key, items[0].meta, makeEnv(FC, wrong.fn, null, url)), /different record/);
});

test('EBSCOhost classic: a detail page without row data reads the record from its script', async () => {
  const url = 'https://search.ebscohost.com/ehost/detail/detail?vid=1&sid=s1&bdata=Yg%3d%3d';
  const html = `<html><head><title>Record</title><script>var ep = {clientData: {"currentRecord":{"Db":"buh","Term":"555","Tag":"AN"}}};</script></head><body><dl id="citationFields"></dl><h1 class="title">Detail title</h1></body></html>`;
  const { id, mode, items, hit, doc } = pick(url, html);
  assert.equal(id, 'ebscohost');
  assert.equal(mode, 'single');
  assert.equal(items[0].key, 'buh:555');
  assert.equal(items[0].title, 'Detail title');
  const exportUrl = `https://search.ebscohost.com/ehost/delivery/ExportPanelSave/${FC.base64Url('buh__555__AN')}?sid=s1&vid=1&bdata=Yg%3D%3D&theExportFormat=1`;
  const ff = fakeFetch({ [exportUrl]: RIS });
  const rec = await hit.adapter.fetchRecord(items[0].key, items[0].meta, makeEnv(FC, ff.fn, doc, url));
  assert.ok(FC.looksLikeRis(rec.ris));
  // Not a RIS answer (a sign-in page): a clear error.
  const bad = fakeFetch({ [exportUrl]: '<html>Sign in</html>' });
  await assert.rejects(hit.adapter.fetchRecord(items[0].key, items[0].meta, makeEnv(FC, bad.fn, doc, url)), /RIS/);
  // No PDF link on the record page: no PDF is offered.
  assert.equal(items[0].meta.hasPdf, false);
});

test('EBSCOhost classic: saving from a detail page with PDF full text gets the PDF', async () => {
  const url = 'https://search.ebscohost.com/ehost/detail/detail?vid=1&sid=s1&bdata=Yg%3d%3d';
  const html = `<html><head><script>var ep = {clientData: {"currentRecord":{"Db":"buh","Term":"555","Tag":"AN"}}};</script></head><body><h1 class="title">Detail title</h1>
    <a class="record-type pdf-ft" href="/ehost/pdfviewer/pdfviewer?vid=2&amp;sid=s1">PDF Full Text</a></body></html>`;
  const { items, hit, doc } = pick(url, html);
  const viewer = 'https://search.ebscohost.com/ehost/pdfviewer/pdfviewer?vid=2&sid=s1';
  assert.equal(items[0].meta.hasPdf, true);
  assert.equal(items[0].meta.pdfViewerUrl, viewer);
  const ff = fakeFetch({ [viewer]: '<html><body><input data-an="555"><iframe id="pdfIframe" src="https://content.ebscohost.com/555.pdf"></iframe></body></html>' });
  const waits: number[] = [];
  assert.equal(await hit.adapter.findPdf(items[0].key, items[0].meta, makeEnv(FC, ff.fn, doc, url, waits)), 'https://content.ebscohost.com/555.pdf');
  // The record page is the open page itself: nothing is fetched or awaited before the viewer.
  assert.deepEqual(ff.calls.map((c) => c.url), [viewer]);
  assert.equal(waits.length, 0);
});

test('EBSCO research interface: results list, link-processor RIS and the viewer PDF link', async () => {
  const url = 'https://research.ebsco.com/c/abc123/search/results?q=knowledge';
  const html = `<html><body><div id="page-container"><div class="results">
    <h2 class="result-item-title"><a href="/c/abc123/search/details/rec%2D1?q=knowledge">Knowledge and the firm</a></h2>
    <h2 class="result-item-title"><a href="/c/abc123/search/details/rec-2">Routines</a></h2></div></div></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'ebsco-research');
  assert.equal(mode, 'multiple');
  assert.deepEqual(items.map((i: { key: string }) => i.key), ['rec-1', 'rec-2']);
  const ff = fakeFetch({
    'https://research.ebsco.com/linkprocessor/v2-ris?recordId=rec-1&opid=abc123&lang=en': 'TY  - JOUR\nTI  - Knowledge and the firm\nN1  - Subject taxonomy\nER  - ',
    'https://research.ebsco.com/api/viewer/v6/details/rec-1?opid=abc123&includeHbrRestrictedLinks=true': JSON.stringify({ result: { links: { 'v2-downloadLinks': [{ type: 'html', url: '/x' }, { type: 'pdf', url: '/api/viewer/v6/download/rec-1' }] } } }),
    'https://research.ebsco.com/api/viewer/v6/download/rec-1': JSON.stringify({ url: 'https://pdf.ebsco.com/signed.pdf?t=1' }),
  });
  const env = makeEnv(FC, ff.fn, null, url);
  const rec = await hit.adapter.fetchRecord('rec-1', items[0].meta, env);
  assert.doesNotMatch(rec.ris, /N1/);
  assert.equal(await hit.adapter.findPdf('rec-1', items[0].meta, env), 'https://pdf.ebsco.com/signed.pdf?t=1');
  // No viewer details and nothing saying the record has a PDF: no PDF link (shown as
  // "without a PDF link", not as a failed download or a click).
  const none = fakeFetch({});
  assert.equal(await hit.adapter.findPdf('rec-2', items[1].meta, makeEnv(FC, none.fn, null, url)), null);
  assert.equal(none.calls.length, 1);
  // Details that list PDF full text without a download link: the download link processor.
  const listed = fakeFetch({ 'https://research.ebsco.com/api/viewer/v6/details/rec-2?opid=abc123&includeHbrRestrictedLinks=true': JSON.stringify({ result: { record: { fullTextFormats: [{ type: 'PDF Full Text' }] } } }) });
  const processor = 'https://research.ebsco.com/linkprocessor/v2-pdf?recordId=rec-2&sourceRecordId=rec-2&profileIdentifier=abc123&intent=download&lang=en';
  assert.equal(await hit.adapter.findPdf('rec-2', items[1].meta, makeEnv(FC, listed.fn, null, url)), processor);
  const htmlOnly = fakeFetch({ 'https://research.ebsco.com/api/viewer/v6/details/rec-2?opid=abc123&includeHbrRestrictedLinks=true': JSON.stringify({ result: { links: { downloadLinks: [{ type: 'html', url: '/h' }] }, hasPdf: false } }) });
  assert.equal(await hit.adapter.findPdf('rec-2', items[1].meta, makeEnv(FC, htmlOnly.fn, null, url)), null);
  // A detail page is one item.
  const single = pick('https://research.ebsco.com/c/abc123/search/details/rec-9?db=x', '<html><head><title>One record - EBSCO</title></head><body><h1>One record</h1></body></html>');
  assert.equal(single.mode, 'single');
  assert.equal(single.items[0].key, 'rec-9');
  assert.equal(single.items[0].meta.hasPdf, false);
  // Saved from the PDF viewer: the record has a PDF even when the details cannot be read.
  const fromViewer = pick('https://research.ebsco.com/c/abc123/viewer/pdf/rec-9', '<html><body><div id="page-container"><h1>One record</h1></div></body></html>');
  assert.equal(fromViewer.items[0].meta.hasPdf, true);
  assert.equal(await fromViewer.hit.adapter.findPdf('rec-9', fromViewer.items[0].meta, makeEnv(FC, fakeFetch({}).fn, null, url)), processor.replace(/rec-2/g, 'rec-9'));
});

test('EBSCO research needs EBSCO page markup, not only an EBSCO-like path', () => {
  const other = pick('https://shop.example.com/c/shoes/details/boot-42', '<html><head><title>Boots</title></head><body><h1>Boot</h1><meta name="citation_title" content="Boot"></body></html>');
  assert.notEqual(other.id, 'ebsco-research');
  const list = pick('https://blog.example.org/c/news/search/results', '<html><body><h2 class="result-item-title"><a href="/c/news/search/details/p1">A post</a></h2><h2 class="result-item-title"><a href="/c/news/search/details/p2">Another post</a></h2></body></html>');
  assert.notEqual(list.id, 'ebsco-research');
  const viaAsset = pick('https://research-ebsco-com.ezproxy.univ.edu/c/abc/search/details/r1', '<html><head><script src="https://assets.ebsco.io/app.js"></script></head><body><h1>R</h1></body></html>');
  assert.equal(viaAsset.id, 'ebsco-research');
});

test('PubMed: search results and MEDLINE export of each record', async () => {
  const url = 'https://pubmed-ncbi-nlm-nih-gov.proxy.lib.example.edu/?term=sepsis';
  const html = `<html><body><article class="full-docsum"><a class="docsum-title" href="/31234567/" data-article-id="31234567">Sepsis care bundles</a></article>
    <article class="full-docsum"><a class="docsum-title" href="/30111111/" data-article-id="30111111">Lactate in sepsis</a></article></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'pubmed');
  assert.equal(mode, 'multiple');
  assert.deepEqual(items.map((i: { key: string }) => i.key), ['31234567', '30111111']);
  const ff = fakeFetch({ 'https://pubmed-ncbi-nlm-nih-gov.proxy.lib.example.edu/31234567/?format=pubmed': '<html><body><pre id="article-details" class="article-details">PMID- 31234567\nTI  - Sepsis care bundles.\nDP  - 2019\n</pre></body></html>' });
  const rec = await hit.adapter.fetchRecord('31234567', items[0].meta, makeEnv(FC, ff.fn, null, url));
  assert.match(rec.nbib, /^PMID- 31234567/);
  assert.deepEqual(FC.recordToRaw(rec).format, 'nbib');
  assert.equal(await hit.adapter.findPdf('31234567', items[0].meta, makeEnv(FC, ff.fn, null, url)), null);
});

test('arXiv: listing and search pages, BibTeX export and the PDF address, slow pacing', async () => {
  const list = pick('https://arxiv.org/list/cs.AI/recent', `<html><body><dl>
    <dt><a href="/abs/2401.01234" title="Abstract">arXiv:2401.01234</a></dt><dd><div class="meta"><div class="list-title mathjax">Title: Agents that plan</div></div></dd>
    <dt><a href="/abs/2401.05678" title="Abstract">arXiv:2401.05678</a></dt><dd><div class="meta"><div class="list-title">Title: Small models</div></div></dd></dl></body></html>`);
  assert.equal(list.id, 'arxiv');
  assert.equal(list.mode, 'multiple');
  assert.deepEqual(list.items.map((i: { key: string; title: string }) => [i.key, i.title]), [['2401.01234', 'Agents that plan'], ['2401.05678', 'Small models']]);
  const search = pick('https://arxiv.org/search/?query=llm', `<ol><li class="arxiv-result"><p class="list-title"><a href="https://arxiv.org/abs/2312.00001v2">arXiv:2312.00001</a></p><p class="title is-5">Long context</p></li></ol>`);
  assert.deepEqual(search.items.map((i: { key: string }) => i.key), ['2312.00001v2']);
  const ff = fakeFetch({ 'https://arxiv.org/bibtex/2401.01234': '@misc{x2401, title={Agents that plan}}' });
  const a = list.hit.adapter;
  assert.ok((await a.fetchRecord('2401.01234', list.items[0].meta, makeEnv(FC, ff.fn, null, ''))).bibtex);
  assert.equal(await a.findPdf('2401.01234', list.items[0].meta, makeEnv(FC, ff.fn, null, '')), 'https://arxiv.org/pdf/2401.01234');
  assert.ok(a.pacing.minMs >= 3000);
});

test('JSTOR: search results, RIS by stable id, PDF without accepting terms for the user', async () => {
  const url = 'https://www-jstor-org.ezproxy.univ.edu/action/doBasicSearch?Query=firm';
  const html = `<html><body><ul><li><a href="/stable/2393553">Absorptive Capacity</a> <a href="/stable/pdf/2393553.pdf">Download</a></li>
    <li><a href="/stable/10.2307/258557?seq=1">The Theory of the Firm</a></li><li><a href="/stable/i123">Issue table of contents</a></li></ul></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'jstor');
  assert.equal(mode, 'multiple');
  assert.deepEqual(items.map((i: { key: string }) => i.key), ['2393553', '10.2307/258557']);
  const ff = fakeFetch({ 'https://www-jstor-org.ezproxy.univ.edu/citation/ris/10.2307/258557': `${RIS}` });
  assert.ok((await hit.adapter.fetchRecord('10.2307/258557', items[1].meta, makeEnv(FC, ff.fn, null, url))).ris);
  const pdf = await hit.adapter.findPdf('2393553', items[0].meta, makeEnv(FC, ff.fn, null, url));
  assert.equal(pdf, 'https://www-jstor-org.ezproxy.univ.edu/stable/pdf/2393553.pdf');
  assert.doesNotMatch(pdf, /acceptTC/);
});

test('ProQuest: results list and the record details scraped into CSL-JSON', async () => {
  const url = 'https://www.proquest.com/results/ABC123/1?accountid=1';
  const html = `<html><body><ul class="resultItems"><li><a href="/docview/1234567/abstract/X?accountid=1">Innovation in teams</a><a href="/docview/1234567/fulltextPDF/X?accountid=1">Full Text - PDF</a></li></ul></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'proquest');
  assert.equal(mode, 'multiple');
  assert.equal(items[0].key, '1234567');
  assert.equal(items[0].title, 'Innovation in teams');
  const detail = `<html><body><div class="details">
    <div><span>Title</span><div>Innovation in teams</div></div>
    <div><span>Author</span><div><a>Smith, Jane</a>; <a>Doe, John</a></div></div>
    <div><span>Publication title</span><div>Journal of Teams</div></div>
    <div><span>Volume</span><div>12</div></div><div><span>Issue</span><div>3</div></div>
    <div><span>Publication year</span><div>2018</div></div><div><span>DOI</span><div>10.1000/jt.2018.3</div></div>
    <div><span>Abstract</span><div>We study teams.</div></div><div><span>Document type</span><div>Journal Article</div></div>
    <a id="downloadPDFLink-1" href="/docview/1234567/fulltextPDF/X">Download PDF</a></div></body></html>`;
  const ff = fakeFetch({ 'https://www.proquest.com/docview/1234567/abstract/X?accountid=1': detail });
  const env = makeEnv(FC, ff.fn, null, url);
  const { csl } = await hit.adapter.fetchRecord('1234567', items[0].meta, env);
  assert.equal(csl.title, 'Innovation in teams');
  assert.deepEqual(csl.author, [{ family: 'Smith', given: 'Jane' }, { family: 'Doe', given: 'John' }]);
  assert.equal(csl['container-title'], 'Journal of Teams');
  assert.equal(csl.DOI, '10.1000/jt.2018.3');
  assert.equal(csl.URL, 'https://www.proquest.com/docview/1234567');
  assert.equal(await hit.adapter.findPdf('1234567', items[0].meta, env), 'https://www.proquest.com/docview/1234567/fulltextPDF/X');
  assert.ok(hit.adapter.pacing.minMs >= 2000);
});

test('Web of Science: summary list, session id and the tagged export converted to RIS', async () => {
  const url = 'https://www.webofscience.com/wos/woscc/summary/qid-1/relevance/1';
  const html = `<html><head><script>window.sessionData = {"SID":"USW2EC0AB1cdEFgh"};</script></head><body>
    <app-record><a href="/wos/woscc/full-record/WOS:000123456700001">Knowledge integration</a></app-record>
    <app-record><a href="/wos/woscc/full-record/WOS:000999">Second</a></app-record></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'wos');
  assert.equal(mode, 'multiple');
  assert.equal(items[0].key, 'WOS:000123456700001');
  assert.equal(items[0].meta.sid, 'USW2EC0AB1cdEFgh');
  const ff = fakeFetch({ 'https://www.webofscience.com/api/wosnx/indic/export/saveToFile': 'PT J\nAU Smith, J\nTI Knowledge integration\nPY 2001\nER\n' });
  const rec = await hit.adapter.fetchRecord(items[0].key, items[0].meta, makeEnv(FC, ff.fn, null, url));
  assert.match(rec.ris, /^TI {2}- Knowledge integration$/m);
  const call = ff.calls[0];
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['X-1P-WOS-SID'], 'USW2EC0AB1cdEFgh');
  assert.deepEqual(JSON.parse(call.body).ids, ['WOS:000123456700001']);
  await assert.rejects(hit.adapter.fetchRecord('x', { base: url, sid: '' }, makeEnv(FC, ff.fn, null, url)), /session/);
});

test('Scopus: result links give EIDs and the export service sends RIS', async () => {
  const url = 'https://www-scopus-com.ezproxy.univ.edu/results/results.uri?src=s&sid=1';
  const html = `<html><body><table><tr><td><a href="/record/display.uri?eid=2-s2.0-85000000001&amp;origin=resultslist">Paper one</a></td></tr>
    <tr><td><a href="/pages/publications/85000000002">Paper two</a></td></tr></table></body></html>`;
  const { id, items, hit } = pick(url, html);
  assert.equal(id, 'scopus');
  assert.deepEqual(items.map((i: { key: string }) => i.key), ['2-s2.0-85000000001', '2-s2.0-85000000002']);
  const ff = fakeFetch({ 'https://www-scopus-com.ezproxy.univ.edu/gateway/export-service/export': RIS });
  await hit.adapter.fetchRecord(items[1].key, items[1].meta, makeEnv(FC, ff.fn, null, url));
  assert.deepEqual(JSON.parse(ff.calls[0].body), { eids: ['2-s2.0-85000000002'], fileType: 'RIS' });
});

test('Google Scholar: rows with PDF links, BibTeX through the cite dialog, slow pacing, stop on a robot check', async () => {
  const url = 'https://scholar.google.com/scholar?hl=en&q=absorptive+capacity';
  const html = `<html><body>
    <div class="gs_r gs_or gs_scl" data-cid="AbCdEf12"><div class="gs_ggs gs_fl"><div class="gs_or_ggsm"><a href="https://repo.example.edu/cohen.pdf">[PDF] repo.example.edu</a></div></div>
      <div class="gs_ri"><h3 class="gs_rt"><span>[PDF]</span> <a href="https://doi.org/10.2307/2393553">Absorptive capacity: A new perspective</a></h3><div class="gs_a">WM Cohen, DA Levinthal - Administrative science quarterly, 1990</div></div></div>
    <div class="gs_r gs_or gs_scl" data-cid="ZzYy99"><div class="gs_ri"><h3 class="gs_rt">[CITATION] Book without link</h3></div></div></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'scholar');
  assert.equal(mode, 'multiple');
  assert.equal(items[0].title, 'Absorptive capacity: A new perspective');
  assert.equal(items[0].meta.doi, '10.2307/2393553');
  assert.equal(items[0].meta.year, 1990);
  assert.equal(items[0].meta.pdfUrl, 'https://repo.example.edu/cohen.pdf');
  assert.equal(items[1].title, 'Book without link');
  assert.equal(items[1].meta.hasPdf, false);
  const citeUrl = 'https://scholar.google.com/scholar?q=info:AbCdEf12:scholar.google.com/&output=cite&scirp=0&hl=en';
  const bibUrl = 'https://scholar.googleusercontent.com/scholar.bib?q=info:AbCdEf12&output=citation';
  const ff = fakeFetch({ [citeUrl]: `<div id="gs_citi"><a class="gs_citi" href="${bibUrl.replace(/&/g, '&amp;')}">BibTeX</a><a class="gs_citi" href="/x.ris">RefMan</a></div>`, [bibUrl]: '@article{cohen1990, title={Absorptive capacity}}' });
  const rec = await hit.adapter.fetchRecord('AbCdEf12', items[0].meta, makeEnv(FC, ff.fn, null, url));
  assert.match(rec.bibtex, /cohen1990/);
  assert.equal(ff.calls[1].viaWorker, true, 'the BibTeX host is fetched by the extension, not the page');
  assert.deepEqual(hit.adapter.extraOrigins, ['https://scholar.googleusercontent.com/*']);
  assert.ok(hit.adapter.pacing.minMs >= 4000);
  const blocked = fakeFetch({ [citeUrl]: { status: 302, url: 'https://www.google.com/sorry/index?continue=x', text: '' } });
  await assert.rejects(hit.adapter.fetchRecord('AbCdEf12', items[0].meta, makeEnv(FC, blocked.fn, null, url)), (e: { code: string }) => e.code === 'challenge');
});

test('ScienceDirect: PII from results, RIS from the cite service, PDF address', async () => {
  const url = 'https://www.sciencedirect.com/search?qs=routines';
  const html = `<html><body><ol><li class="ResultItem"><a href="/science/article/pii/S0048733317301234">Routines and capabilities</a><a href="/science/article/pii/S0048733317301234/pdfft?md5=x">Download PDF</a></li></ol></body></html>`;
  const { id, items, hit } = pick(url, html);
  assert.equal(id, 'sciencedirect');
  assert.equal(items[0].key, 'S0048733317301234');
  const ff = fakeFetch({ 'https://www.sciencedirect.com/sdfe/arp/cite?pii=S0048733317301234&format=application%2Fx-research-info-systems&withabstract=true': RIS });
  assert.ok((await hit.adapter.fetchRecord(items[0].key, items[0].meta, makeEnv(FC, ff.fn, null, url))).ris);
  assert.equal(await hit.adapter.findPdf(items[0].key, items[0].meta, makeEnv(FC, ff.fn, null, url)), 'https://www.sciencedirect.com/science/article/pii/S0048733317301234/pdfft?download=true');
});

test('Atypon family: Wiley search results, downloadCitation RIS, pdfdirect; generic Atypon host by its tools', async () => {
  const url = 'https://onlinelibrary.wiley.com/action/doSearch?AllField=strategy';
  const html = `<html><body><ul><li><a href="/doi/10.1002/smj.3000">Strategy paper</a> <a href="/doi/epdf/10.1002/smj.3000">PDF</a></li><li><a href="/doi/full/10.1002/smj.3001">Second paper</a></li></ul></body></html>`;
  const { id, mode, items, hit } = pick(url, html);
  assert.equal(id, 'atypon');
  assert.equal(mode, 'multiple');
  assert.deepEqual(items.map((i: { key: string }) => i.key), ['10.1002/smj.3000', '10.1002/smj.3001']);
  const ff = fakeFetch({ 'https://onlinelibrary.wiley.com/action/downloadCitation': 'TY  - JOUR\nTI  - Strategy paper\nER  - ' });
  const rec = await hit.adapter.fetchRecord(items[0].key, items[0].meta, makeEnv(FC, ff.fn, null, url));
  assert.match(rec.ris, /^DO {2}- 10\.1002\/smj\.3000$/m, 'the DOI is added when the export lacks it');
  const form = new URLSearchParams(ff.calls[0].body);
  assert.equal(form.get('doi'), '10.1002/smj.3000');
  assert.equal(form.get('format'), 'ris');
  assert.equal(await hit.adapter.findPdf(items[0].key, items[0].meta, makeEnv(FC, ff.fn, null, url)), 'https://onlinelibrary.wiley.com/doi/pdfdirect/10.1002/smj.3000');
  // An unlisted publisher on the same platform, recognised by its citation tool link.
  const other = pick('https://journals.someassoc.org/doi/abs/10.5555/abc.1', '<html><head><meta name="citation_title" content="Assoc paper"></head><body><a href="/action/showCitFormats?doi=10.5555%2Fabc.1">Cite</a></body></html>');
  assert.equal(other.id, 'atypon');
  assert.equal(other.items[0].key, '10.5555/abc.1');
  assert.equal(await other.hit.adapter.findPdf(other.items[0].key, other.items[0].meta, makeEnv(FC, ff.fn, null, '')), 'https://journals.someassoc.org/doi/pdf/10.5555/abc.1');
});

test('SpringerLink and SSRN read the record page and find the PDF', async () => {
  const sUrl = 'https://link.springer.com/search?query=routines';
  const s = pick(sUrl, '<html><body><ol><li><a href="/article/10.1007/s11573-020-01000-1">Routines in firms</a></li><li><a href="/chapter/10.1007/978-3-030-00000-0_2">A chapter</a></li></ol></body></html>');
  assert.equal(s.id, 'springer');
  assert.deepEqual(s.items.map((i: { key: string }) => i.key), ['10.1007/s11573-020-01000-1', '10.1007/978-3-030-00000-0_2']);
  const page = '<html><head><meta name="citation_title" content="Routines in firms"><meta name="citation_author" content="Feldman, Martha"><meta name="citation_publication_date" content="2020/05/01"><meta name="citation_journal_title" content="Journal of Business Economics"></head></html>';
  const ff = fakeFetch({ 'https://link.springer.com/article/10.1007/s11573-020-01000-1': page });
  const { csl } = await s.hit.adapter.fetchRecord(s.items[0].key, s.items[0].meta, makeEnv(FC, ff.fn, null, sUrl));
  assert.equal(csl.title, 'Routines in firms');
  assert.equal(csl.DOI, '10.1007/s11573-020-01000-1');
  assert.equal(await s.hit.adapter.findPdf(s.items[0].key, s.items[0].meta, makeEnv(FC, ff.fn, null, sUrl)), 'https://link.springer.com/content/pdf/10.1007/s11573-020-01000-1.pdf');

  const pUrl = 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1234567';
  const p = pick(pUrl, '<html><head><meta name="citation_title" content="Working paper"><meta name="citation_author" content="Roe, Ann"><meta name="citation_online_date" content="2021/01/02"></head><body><a class="button-link primary" data-abstract-id="1234567" href="Delivery.cfm/SSRN_ID1234567_code1.pdf?abstractid=1234567&amp;mirid=1">Download This Paper</a></body></html>');
  assert.equal(p.id, 'ssrn');
  assert.equal(p.mode, 'single');
  const env = makeEnv(FC, fakeFetch({}).fn, p.doc, pUrl);
  const rec = await p.hit.adapter.fetchRecord(p.items[0].key, p.items[0].meta, env);
  assert.equal(rec.csl.title, 'Working paper');
  assert.equal(rec.csl.type, 'article');
  assert.equal(await p.hit.adapter.findPdf(p.items[0].key, p.items[0].meta, env), 'https://papers.ssrn.com/sol3/Delivery.cfm/SSRN_ID1234567_code1.pdf?abstractid=1234567&mirid=1');
});

test('pages no site adapter knows fall back to the generic reader', () => {
  const r = pick('https://blog.example.com/post', '<html><head><title>A blog post</title></head><body>Hello</body></html>');
  assert.equal(r.id, 'generic');
  assert.equal(r.items[0].title, 'A blog post');
  // A site adapter whose host words match but whose path does not leaves the page to generic.
  assert.equal(pick('https://www.jstor.org/about', '<html><body>About</body></html>').id, 'generic');
  assert.equal(FC.pickAdapter(parseHtml('<html></html>'), 'chrome://extensions'), null);
});

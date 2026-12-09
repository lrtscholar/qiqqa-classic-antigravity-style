import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadOaPdfInBrowser, isLocalNetworkUrl, looksLikePdf, MAX_OA_PDF_BYTES, oaPdfFileName } from '../../src/oa_pdf';

const enc = (s: string) => new TextEncoder().encode(s);
const respond = (body: BodyInit | null, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch;

test('only bytes with a PDF header count as a PDF', () => {
  assert.ok(looksLikePdf(enc('%PDF-1.7\n1 0 obj')));
  assert.ok(looksLikePdf(enc('\r\n %PDF-1.4')));
  assert.ok(!looksLikePdf(enc('<!DOCTYPE html><title>Sign in</title>')));
  assert.ok(!looksLikePdf(new Uint8Array(0)));
  assert.equal(oaPdfFileName('kim2009'), 'kim2009.pdf');
  assert.equal(oaPdfFileName('../../etc'), '....etc.pdf');
  assert.equal(oaPdfFileName(''), 'open-access.pdf');
});

test('a real PDF from an open host is returned as bytes', async () => {
  const r = await downloadOaPdfInBrowser('https://arxiv.org/pdf/2101.00001', respond(enc('%PDF-1.5\n...%%EOF'), { status: 200 }));
  assert.ok(r.ok);
  assert.ok(r.ok && looksLikePdf(r.bytes));
});

test('failures come back as plain reasons, never as a PDF', async () => {
  const cors = (async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;
  const cases: [string, typeof fetch, RegExp][] = [
    ['https://publisher.example.com/a.pdf', cors, /does not let other web pages download/],
    ['https://publisher.example.com/a.pdf', respond(enc('<html>Access denied</html>'), { status: 200 }), /web page, not a PDF/],
    ['https://publisher.example.com/a.pdf', respond('missing', { status: 404 }), /HTTP 404/],
    ['https://publisher.example.com/a.pdf', respond(enc('%PDF-1.7'), { status: 200, headers: { 'content-length': String(MAX_OA_PDF_BYTES + 1) } }), /larger than 36 MB/],
  ];
  for (const [url, f, why] of cases) {
    const r = await downloadOaPdfInBrowser(url, f);
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.reason : '', why);
  }
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', '']) {
    const r = await downloadOaPdfInBrowser(bad, respond(enc('%PDF-1.7')));
    assert.equal(r.ok, false, bad);
  }
});

test('a body larger than the cap is cut off while streaming, even without a length header', async () => {
  let sent = 0;
  const chunk = new Uint8Array(4 * 1024 * 1024);
  chunk.set(enc('%PDF-1.7'));
  const stream = new ReadableStream<Uint8Array>({
    pull(ctl) {
      if (sent > MAX_OA_PDF_BYTES * 2) return ctl.close();
      sent += chunk.length;
      ctl.enqueue(chunk);
    },
  });
  const r = await downloadOaPdfInBrowser('https://cdn.example.org/huge.pdf', respond(stream, { status: 200 }));
  assert.equal(r.ok, false);
  assert.ok(sent <= MAX_OA_PDF_BYTES + 2 * chunk.length, `stopped reading after ${sent} bytes`);
});

test('a slow host times out with a reason', async () => {
  const hang = ((_u: string, init?: RequestInit) =>
    new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))) as unknown as typeof fetch;
  const r = await downloadOaPdfInBrowser('https://slow.example.org/a.pdf', hang, 30);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.reason : '', /longer than/);
});

test('the browser never fetches links on this computer or the local network', async () => {
  for (const url of ['http://localhost/a.pdf', 'http://printer.local/a.pdf', 'http://10.0.0.5/a.pdf', 'http://192.168.1.1/a.pdf', 'http://127.0.0.1:8080/a.pdf', 'http://[::1]/a.pdf', 'http://[fd00::1]/a.pdf', 'http://intranet/a.pdf', 'http://169.254.169.254/latest']) {
    assert.ok(isLocalNetworkUrl(url), url);
    let called = false;
    const r = await downloadOaPdfInBrowser(url, (async () => {
      called = true;
      throw new Error('should not fetch');
    }) as unknown as typeof fetch);
    assert.equal(called, false, url);
    assert.ok(!r.ok && /local network/.test(r.reason), url);
  }
  for (const url of ['https://arxiv.org/pdf/2101.00001', 'https://8.8.8.8/x.pdf', 'https://[2606:4700::1111]/x.pdf']) assert.ok(!isLocalNetworkUrl(url), url);
});

test('outside a browser, every visible redirect hop is checked, and the reserved addresses match desktop', async () => {
  for (const url of ['http://[::127.0.0.1]/a.pdf', 'http://[fec0::1]/a.pdf', 'http://[64:ff9b::a00:1]/a.pdf', 'http://[2002:c0a8:101::1]/a.pdf', 'http://[2001:0:4136:e378::1]/a.pdf', 'http://[::ffff:10.0.0.1]/a.pdf', 'http://192.0.0.8/a.pdf', 'http://198.18.0.1/a.pdf', 'http://198.19.255.1/a.pdf', 'http://192.88.99.1/a.pdf'])
    assert.ok(isLocalNetworkUrl(url), url);
  assert.ok(!isLocalNetworkUrl('http://[::ffff:8.8.8.8]/a.pdf'));

  const hops: string[] = [];
  const site = (map: Record<string, Response | (() => Response)>) =>
    (async (input: RequestInfo | URL) => {
      const u = String(input);
      hops.push(u);
      const r = map[u];
      return typeof r === 'function' ? r() : (r ?? new Response('', { status: 404 }));
    }) as unknown as typeof fetch;
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
  const pdf = () => new Response(enc('%PDF-1.7\n%%EOF'), { status: 200 });

  const ok = await downloadOaPdfInBrowser('https://a.example.org/p', site({ 'https://a.example.org/p': redirect('/q?x=1'), 'https://a.example.org/q?x=1': redirect('https://cdn.example.net/p.pdf'), 'https://cdn.example.net/p.pdf': pdf }));
  assert.ok(ok.ok);
  assert.deepEqual(hops, ['https://a.example.org/p', 'https://a.example.org/q?x=1', 'https://cdn.example.net/p.pdf']);

  hops.length = 0;
  const local = await downloadOaPdfInBrowser('https://a.example.org/p', site({ 'https://a.example.org/p': redirect('http://192.168.1.1/admin') }));
  assert.ok(!local.ok && /redirected to this computer or the local network/.test(local.reason));
  assert.deepEqual(hops, ['https://a.example.org/p'], 'outside a browser (visible Location), the local address is never requested');

  const down = await downloadOaPdfInBrowser('https://a.example.org/p', site({ 'https://a.example.org/p': redirect('http://a.example.org/p.pdf') }));
  assert.ok(!down.ok && /https to plain http/.test(down.reason));

  const loop = await downloadOaPdfInBrowser('https://a.example.org/p', site({ 'https://a.example.org/p': () => redirect('/p') }));
  assert.ok(!loop.ok && /more than 8 times/.test(loop.reason));
});

test('a cross-site redirect the browser hides is checked where it ended', async () => {
  const opaque = () => Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' });
  const landed = (url: string, body: Uint8Array) => Object.defineProperty(new Response(body, { status: 200 }), 'url', { value: url });
  const fetchVia = (endUrl: string) =>
    (async (_u: RequestInfo | URL, init?: RequestInit) => (init?.redirect === 'manual' ? opaque() : landed(endUrl, enc('%PDF-1.7\n%%EOF')))) as unknown as typeof fetch;
  assert.ok((await downloadOaPdfInBrowser('https://a.example.org/p', fetchVia('https://cdn.example.net/p.pdf'))).ok);
  const local = await downloadOaPdfInBrowser('https://a.example.org/p', fetchVia('http://10.0.0.7/p.pdf'));
  // The browser already followed this one, so the reason must not claim it was never fetched.
  assert.ok(!local.ok && /local network, so the download was stopped and nothing from it was used/.test(local.reason), !local.ok ? local.reason : '');
  const down = await downloadOaPdfInBrowser('https://a.example.org/p', fetchVia('http://cdn.example.net/p.pdf'));
  assert.ok(!down.ok && /plain http, so the download was stopped/.test(down.reason));
  const unknown = await downloadOaPdfInBrowser('https://a.example.org/p', fetchVia(''));
  assert.ok(!unknown.ok && /did not say where the link redirected/.test(unknown.reason));
});

test('browser behaviour: every redirect is opaque, so only the landing address can be checked', async () => {
  // A stand-in for a real browser: with redirect 'manual' any 3xx comes back as an opaque redirect (no
  // Location); with 'follow' the browser walks the chain itself and reports where it ended.
  const chain: Record<string, string> = { 'https://a.example.org/p': 'https://b.example.net/q', 'https://b.example.net/q': 'https://cdn.example.net/p.pdf' };
  const requested: string[] = [];
  const browserFetch = (endBody: Uint8Array, chainMap: Record<string, string>) =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      let u = String(input);
      requested.push(`${init?.redirect}:${u}`);
      if (chainMap[u] && init?.redirect === 'manual') return Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' });
      while (chainMap[u]) u = chainMap[u];
      return Object.defineProperty(new Response(endBody, { status: 200 }), 'url', { value: u });
    }) as unknown as typeof fetch;
  const ok = await downloadOaPdfInBrowser('https://a.example.org/p', browserFetch(enc('%PDF-1.7\n%%EOF'), chain));
  assert.ok(ok.ok);
  assert.deepEqual(requested, ['manual:https://a.example.org/p', 'follow:https://a.example.org/p']);
  const toPrivate = { 'https://a.example.org/p': 'https://b.example.net/q', 'https://b.example.net/q': 'http://192.168.1.10/p.pdf' };
  const r = await downloadOaPdfInBrowser('https://a.example.org/p', browserFetch(enc('%PDF-1.7\n%%EOF'), toPrivate));
  assert.ok(!r.ok && /stopped and nothing from it was used/.test(r.reason) && !/not fetched/.test(r.reason));
});

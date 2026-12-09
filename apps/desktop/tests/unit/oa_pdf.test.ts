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

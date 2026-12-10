// Folio Studio capture: EBSCOhost (classic ehost/eds/bsi interface) and the newer EBSCO
// research/discovery interface. Metadata comes from EBSCO's own RIS export, fetched in the
// user's session; PDFs from EBSCO's viewer, checked to be the record the user picked.
// Written from scratch for Folio Studio (MIT OR Apache-2.0) from the behaviour described in
// docs/zotero/research_connector.md; it matches paths, not host names, so proxied hosts work.

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  // ---------------------------------------------------------------- EBSCOhost classic

  const CLASSIC_PATH = /\/(ehost|eds|bsi)\/(results|resultsadvanced|detail|folder|pdfviewer|search\/[a-z]+)/i;

  function classicApp(url) {
    const m = /\/(ehost|eds|bsi)\//i.exec(FC.pathOf(url));
    return m ? m[1].toLowerCase() : 'ehost';
  }

  /** sid, vid and bdata session parameters, from the address or any link or form on the page. */
  FC.ebscoSessionParams = function (doc, url) {
    const pick = (u) => ({ sid: FC.param(u, 'sid'), vid: FC.param(u, 'vid'), bdata: FC.param(u, 'bdata') });
    let p = pick(url);
    if (p.sid) return p;
    const candidates = [];
    for (const f of doc.querySelectorAll('form')) candidates.push(f.getAttribute('action') || '');
    for (const a of doc.querySelectorAll('a')) candidates.push(a.getAttribute('href') || '');
    for (const c of candidates) {
      if (!/[?&]sid=/.test(c)) continue;
      p = pick(FC.absUrl(c, url));
      if (p.sid) return p;
    }
    return { sid: '', vid: '', bdata: '' };
  };

  /** Reads {db, an, tag} from an object whose keys name them (any letter case). */
  function descriptorFrom(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const get = (re) => {
      const k = Object.keys(obj).find((x) => re.test(x));
      return k && obj[k] != null ? String(obj[k]) : '';
    };
    const db = get(/^(db|database|dbcode)$/i);
    const an = get(/^(an|term|accessionnumber|accession)$/i);
    const tag = get(/^(tag)$/i) || 'AN';
    return db && an ? { db, an, tag } : null;
  }

  /**
   * The record descriptor (database code, accession number, tag) stored in a result row: any
   * attribute of the row or its children holding a JSON object that names them.
   */
  FC.ebscoRowDescriptor = function (row) {
    const els = [row].concat(Array.from(row.querySelectorAll('*')));
    for (const el of els) {
      for (const name of el.getAttributeNames()) {
        const v = el.getAttribute(name) || '';
        if (!/^\s*\{/.test(v)) continue;
        try {
          const d = descriptorFrom(JSON.parse(v));
          if (d) return d;
        } catch (_) {
          // Not JSON: keep looking.
        }
      }
    }
    return null;
  };

  /** The record descriptor of a detail page, from the record JSON in its scripts. */
  FC.ebscoPageDescriptor = function (doc) {
    for (const s of doc.querySelectorAll('script')) {
      const t = s.textContent || '';
      const m = /["']?currentRecord["']?\s*:\s*(\{[^{}]*\})/.exec(t);
      if (!m) continue;
      try {
        const d = descriptorFrom(JSON.parse(m[1]));
        if (d) return d;
      } catch (_) {
        // Not strict JSON: keep looking.
      }
    }
    return null;
  };

  function classicRows(doc) {
    const rows = Array.from(doc.querySelectorAll('li.result-list-li, li.resultlist-record, .result-list-record'));
    // A row nested in another matching row is the same record.
    return rows.filter((r, i) => !rows.some((o, j) => j !== i && o !== r && o.contains(r)));
  }

  /** A record page's link to its PDF full text in EBSCO's viewer, or ''. */
  function detailPdfLink(doc, base) {
    const a = doc.querySelector('a.pdf-ft, a[href*="/pdfviewer/"]');
    return a ? FC.absUrl(a.getAttribute('href'), base) : '';
  }

  function viewerPdfUrl(doc, base) {
    const sel = ['a#downloadLink', 'a.download-link', 'input#pdfUrl', 'iframe#pdfIframe', 'embed#pdfEmbed', 'object[type="application/pdf"]', 'iframe[src*=".pdf"]', 'embed[src*=".pdf"]'];
    for (const s of sel) {
      const el = doc.querySelector(s);
      if (!el) continue;
      const v = el.getAttribute('href') || el.getAttribute('value') || el.getAttribute('src') || el.getAttribute('data') || '';
      const abs = FC.absUrl(v, base);
      if (abs) return abs;
    }
    return '';
  }

  FC.registerAdapter({
    id: 'ebscohost',
    label: 'EBSCOhost',
    detect(doc, url) {
      if (!CLASSIC_PATH.test(FC.pathOf(url))) return null;
      if (classicRows(doc).length) return 'multiple';
      if (/\/(detail|pdfviewer)/i.test(FC.pathOf(url)) && (FC.ebscoPageDescriptor(doc) || doc.querySelector('#citationFields, .citation-title, h1.title, dl.citation-fields'))) return 'single';
      return null;
    },
    listItems(doc, url) {
      const session = FC.ebscoSessionParams(doc, url);
      const app = classicApp(url);
      if (this.detect(doc, url) === 'single') {
        const d = FC.ebscoPageDescriptor(doc);
        const title = FC.text(doc.querySelector('.citation-title, h1.title, dt + dd')) || FC.text(doc.querySelector('title'));
        // On the viewer itself the PDF is right here; on a record page it is behind its
        // "PDF Full Text" link.
        const viewer = /\/pdfviewer/i.test(FC.pathOf(url)) ? url : detailPdfLink(doc, url);
        return [{ key: d ? `${d.db}:${d.an}` : url, title, meta: Object.assign({ app, url, base: url, hasPdf: !!viewer, pdfViewerUrl: viewer }, session, d || {}) }];
      }
      const out = [];
      for (const row of classicRows(doc)) {
        const link = row.querySelector('a.title-link, .record-title a, h2 a, h3 a');
        if (!link) continue;
        const d = FC.ebscoRowDescriptor(row);
        const detailUrl = FC.absUrl(link.getAttribute('href'), url);
        const pdfLink = Array.from(row.querySelectorAll('a')).find((a) => /\/pdfviewer\//i.test(a.getAttribute('href') || '') || /(^|\s)pdf-ft(\s|$)/.test(a.getAttribute('class') || ''));
        const cls = row.getAttribute('class') || '';
        const key = d ? `${d.db}:${d.an}` : detailUrl;
        if (!key) continue;
        out.push({
          key,
          title: FC.text(link),
          meta: Object.assign({ app, url: detailUrl, base: url, hasPdf: !!pdfLink, pdfViewerUrl: pdfLink ? FC.absUrl(pdfLink.getAttribute('href'), url) : '', publicationType: (/\bpt-([A-Za-z]+)/.exec(cls) || [])[1] || '' }, session, d || {}),
        });
      }
      return out;
    },
    async fetchRecord(_key, meta, env) {
      let m = Object.assign({}, meta);
      if (!m.db || !m.an || !m.sid) {
        const page = await FC.docFor(env, m.url);
        const d = FC.ebscoPageDescriptor(page);
        if (!d) throw new Error('EBSCOhost did not show the record details');
        const s = m.sid ? m : FC.ebscoSessionParams(page, m.url);
        m = Object.assign(m, d, { sid: s.sid, vid: s.vid, bdata: s.bdata });
      }
      if (!m.sid) throw new Error('EBSCOhost session not found; reload the results page');
      const origin = FC.originOf(m.base || m.url || env.url);
      const id = FC.base64Url(`${m.db}__${m.an}__${m.tag || 'AN'}`);
      const q = new URLSearchParams({ sid: m.sid, vid: m.vid || '0' });
      if (m.bdata) q.set('bdata', m.bdata);
      q.set('theExportFormat', '1');
      const text = await env.fetchOk(`${origin}/${m.app || 'ehost'}/delivery/ExportPanelSave/${id}?${q.toString()}`);
      if (!FC.looksLikeRis(text)) throw new Error('EBSCOhost did not send a RIS export');
      let ris = FC.fixRis(text, { fixCaps: true, stripBoilerplate: true, dropTags: ['M3', 'N1', 'DP', 'DB'] });
      if (m.an && !/^AN {2}- /m.test(ris)) ris = ris.replace(/\nER {2}-/, `\nAN  - ${m.an}\nER  -`);
      return { ris };
    },
    async findPdf(_key, meta, env) {
      if (!meta.pdfViewerUrl) return null;
      let viewerUrl = meta.pdfViewerUrl;
      // EBSCO's viewer serves the session's current (last viewed) record, so the record's own
      // page is loaded first, as a person would open it, with the job's pause in between. Its
      // PDF link (fresher session parameters) is preferred when it has one.
      const onViewer = /\/pdfviewer/i.test(FC.pathOf(env.url || ''));
      if (meta.url && !/\/pdfviewer/i.test(FC.pathOf(meta.url)) && !(onViewer && env.url.split('#')[0] === viewerUrl.split('#')[0])) {
        const fetched = meta.url.split('#')[0] !== String(env.url || '').split('#')[0];
        const detail = await FC.docFor(env, meta.url);
        viewerUrl = detailPdfLink(detail, meta.url) || viewerUrl;
        if (fetched && env.wait) await env.wait(FC.jitter(env.pacing.minMs, env.pacing.maxMs));
      }
      const viewer = await FC.docFor(env, viewerUrl);
      const pdf = viewerPdfUrl(viewer, viewerUrl);
      if (!pdf) return null;
      // EBSCO's viewer can still be showing the previously opened article. Only accept it when
      // the viewer names the record the user selected.
      if (meta.an) {
        const html = String((viewer.documentElement || viewer).textContent || '') + Array.from(viewer.querySelectorAll('[data-an], input, a')).map((e) => `${e.getAttribute('data-an') || ''} ${e.getAttribute('value') || ''} ${e.getAttribute('href') || ''}`).join(' ');
        if (!html.includes(meta.an)) throw new Error('EBSCO showed the PDF of a different record, so it was not saved');
      }
      return pdf;
    },
  });

  // ---------------------------------------------------------------- EBSCO research / discovery

  /**
   * True when EBSCO's viewer details say the record has PDF full text: a link or format entry
   * of type "pdf", or a flag such as `hasPdf` / `pdfFullText` set, anywhere in the answer.
   */
  FC.ebscoDetailsListPdf = function (details) {
    const seen = new Set();
    const walk = (v, depth) => {
      if (!v || typeof v !== 'object' || depth > 6 || seen.has(v)) return false;
      seen.add(v);
      if (Array.isArray(v)) return v.some((x) => walk(x, depth + 1));
      for (const [k, x] of Object.entries(v)) {
        if (/^(type|format|fulltexttype|kind)$/i.test(k) && typeof x === 'string' && /^pdf(fulltext|link)?$/i.test(x.replace(/[\s_-]/g, ''))) return true;
        if (/^(haspdf|pdffulltext|pdfavailable|ispdf|pdflink)$/i.test(k) && (x === true || (typeof x === 'string' && /^(true|y|yes)$/i.test(x)))) return true;
        if (typeof x === 'object' && walk(x, depth + 1)) return true;
      }
      return false;
    };
    return walk(details, 0);
  };

  const RESEARCH_DETAIL = /\/c\/([^/]+)\/(?:search\/)?details\/([^/?#]+)/i;
  const RESEARCH_VIEWER = /\/c\/([^/]+)\/viewer\/pdf\/([^/?#]+)/i;
  const RESEARCH_ANY = /\/c\/([^/]+)\//i;

  /**
   * True when the page is built by EBSCO's research interface (its page container, its
   * data-auto test hooks, or EBSCO assets), not just any site with a `/c/…/details/…` path.
   */
  FC.looksLikeEbscoResearch = function (doc) {
    if (doc.querySelector('#page-container, [data-auto="result-item-title"], [data-auto^="result-list"], [data-auto^="detail-"]')) return true;
    if (/\bEBSCO\b/i.test(FC.text(doc.querySelector('title')))) return true;
    for (const el of doc.querySelectorAll('script[src], link[href], meta[name="application-name"], meta[property="og:site_name"]')) {
      const v = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('content') || '';
      if (/ebsco/i.test(v)) return true;
    }
    return false;
  };

  function researchItems(doc, url) {
    const opid = (RESEARCH_ANY.exec(FC.pathOf(url)) || [])[1] || '';
    return FC.linkItems(
      doc,
      url,
      '.result-item-title a, h2.result-item-title a, [data-auto="result-item-title"] a, a[href*="/details/"]',
      (href) => {
        const m = RESEARCH_DETAIL.exec(FC.pathOf(href));
        return m ? FC.safeDecode(m[2]) : null;
      },
      () => ({ opid, base: url })
    );
  }

  FC.registerAdapter({
    id: 'ebsco-research',
    label: 'EBSCO research',
    detect(doc, url) {
      const path = FC.pathOf(url);
      if (!RESEARCH_ANY.test(path) || CLASSIC_PATH.test(path)) return null;
      if (!FC.looksLikeEbscoResearch(doc)) return null;
      if (RESEARCH_DETAIL.test(path) || RESEARCH_VIEWER.test(path)) return 'single';
      if (/\/search\/results|\/results/i.test(path) && researchItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const path = FC.pathOf(url);
      const m = RESEARCH_DETAIL.exec(path) || RESEARCH_VIEWER.exec(path);
      if (m) {
        const title = FC.text(doc.querySelector('h1')) || FC.text(doc.querySelector('title'));
        const fromViewer = RESEARCH_VIEWER.test(path);
        return [{ key: FC.safeDecode(m[2]), title, meta: { opid: m[1], base: url, url, hasPdf: fromViewer, fromViewer } }];
      }
      // Whether a PDF exists is known only from the record's viewer details.
      return researchItems(doc, url).map((i) => Object.assign(i, { meta: Object.assign(i.meta, { hasPdf: null }) }));
    },
    async fetchRecord(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const q = new URLSearchParams({ recordId: key, opid: meta.opid || '', lang: 'en' });
      const text = await env.fetchOk(`${origin}/linkprocessor/v2-ris?${q.toString()}`);
      if (!FC.looksLikeRis(text)) throw new Error('EBSCO did not send a RIS record');
      return { ris: FC.fixRis(text, { fixCaps: true, stripBoilerplate: true, dropTags: ['N1', 'DP', 'DB'] }) };
    },
    async findPdf(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const opid = encodeURIComponent(meta.opid || '');
      let listsPdf = !!meta.fromViewer;
      try {
        const details = await env.fetchJson(`${origin}/api/viewer/v6/details/${encodeURIComponent(key)}?opid=${opid}&includeHbrRestrictedLinks=true`);
        const links = (details && details.result && details.result.links) || (details && details.links) || {};
        const downloads = [].concat(links['v2-downloadLinks'] || [], links.downloadLinks || []);
        const pdf = downloads.find((l) => l && String(l.type || '').toLowerCase() === 'pdf' && l.url);
        if (pdf) {
          const u = FC.absUrl(pdf.url, origin);
          // A link into EBSCO's own API answers with JSON holding the real (signed) address.
          if (/\/api\//.test(new URL(u).pathname)) {
            const inner = await env.fetchJson(u);
            if (inner && inner.url) return FC.absUrl(inner.url, origin);
          } else return u;
        }
        listsPdf = listsPdf || FC.ebscoDetailsListPdf(details);
      } catch (err) {
        if (err && (err.code === 'challenge' || err.code === 'throttle')) throw err;
        // No viewer details for this record: only a record known to have a PDF goes on below.
      }
      // The download link processor answers for any record, with a web page when there is no
      // PDF; ask it only when EBSCO said this record has PDF full text.
      if (!listsPdf) return null;
      const q = new URLSearchParams({ recordId: key, sourceRecordId: key, profileIdentifier: meta.opid || '', intent: 'download', lang: 'en' });
      return `${origin}/linkprocessor/v2-pdf?${q.toString()}`;
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);

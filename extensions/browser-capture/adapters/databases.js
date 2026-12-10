// Folio Studio capture: adapters for PubMed, arXiv, JSTOR, ProQuest, Web of Science, Scopus
// and Google Scholar. Each one uses the database's own citation export where it has one, in
// the user's own session, and matches page paths plus words in the host name (which survive
// EZproxy host rewriting, e.g. www-jstor-org.ezproxy.example.edu).
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  // ---------------------------------------------------------------- PubMed

  FC.registerAdapter({
    id: 'pubmed',
    label: 'PubMed',
    // The pager is a button carrying the next page's address, not a link.
    nextPage(doc) {
      const b = doc.querySelector('[data-next-page-url]');
      return b ? b.getAttribute('data-next-page-url') : '';
    },
    detect(doc, url) {
      if (!FC.hostMatches(url, /pubmed/i)) return null;
      if (doc.querySelector('a.docsum-title')) return 'multiple';
      if (/^\/\d+\/?$/.test(FC.pathOf(url)) || doc.querySelector('meta[name="citation_pmid"]')) return 'single';
      return null;
    },
    listItems(doc, url) {
      const m = /^\/(\d+)\/?$/.exec(FC.pathOf(url));
      const metaPmid = doc.querySelector('meta[name="citation_pmid"]');
      if (!doc.querySelector('a.docsum-title')) {
        const pmid = (metaPmid && metaPmid.getAttribute('content')) || (m && m[1]);
        const f = FC.extractEmbedded(doc, url);
        return pmid ? [{ key: pmid, title: f.title, meta: { base: url, doi: f.doi, year: FC.yearOf(f.date), hasPdf: false } }] : [];
      }
      return FC.linkItems(doc, url, 'a.docsum-title', (href, a) => a.getAttribute('data-article-id') || (/\/(\d+)\/?(?:[?#]|$)/.exec(href) || [])[1] || null, () => ({ base: url, hasPdf: false }));
    },
    async fetchRecord(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const page = await env.fetchDoc(`${origin}/${encodeURIComponent(key)}/?format=pubmed`);
      const pre = page.querySelector('#article-details') || page.querySelector('pre');
      const text = pre ? String(pre.textContent || '').trim() : '';
      if (!/^PMID-\s*\d+/m.test(text)) throw new Error('PubMed did not show the record in MEDLINE format');
      return { nbib: text };
    },
    async findPdf() {
      // PubMed hosts no PDFs; the publisher or PubMed Central page has them.
      return null;
    },
  });

  // ---------------------------------------------------------------- arXiv

  const ARXIV_ID = /\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)/i;

  FC.registerAdapter({
    id: 'arxiv',
    label: 'arXiv',
    // arXiv asks API and export clients to wait a few seconds between requests.
    pacing: { minMs: 3000, maxMs: 4500 },
    detect(doc, url) {
      if (!FC.hostMatches(url, /arxiv/i)) return null;
      const path = FC.pathOf(url);
      if (/^\/(abs|pdf)\//.test(path)) return 'single';
      if (/^\/(list|search|catchup)/.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const path = FC.pathOf(url);
      const single = /^\/(abs|pdf)\//.test(path) ? ARXIV_ID.exec(path) : null;
      if (single) {
        const f = FC.extractEmbedded(doc, url);
        return [{ key: single[1], title: f.title, meta: { base: url, doi: f.doi, year: FC.yearOf(f.date), hasPdf: true } }];
      }
      const out = [];
      // Search results: one list entry per paper with its title in p.title.
      for (const li of doc.querySelectorAll('li.arxiv-result')) {
        const a = li.querySelector('p.list-title a');
        const m = a && ARXIV_ID.exec(FC.pathOf(FC.absUrl(a.getAttribute('href'), url)));
        if (m) out.push({ key: m[1], title: FC.text(li.querySelector('p.title')), meta: { base: url, hasPdf: true } });
      }
      if (out.length) return out;
      // Listing pages: dt (identifier links) and dd (title) alternate.
      const dts = Array.from(doc.querySelectorAll('dl dt'));
      const dds = Array.from(doc.querySelectorAll('dl dd'));
      dts.forEach((dt, i) => {
        const a = dt.querySelector('a[href*="/abs/"]');
        const m = a && ARXIV_ID.exec(FC.pathOf(FC.absUrl(a.getAttribute('href'), url)));
        const t = dds[i] && dds[i].querySelector('.list-title');
        if (m && t) out.push({ key: m[1], title: FC.text(t).replace(/^Title:\s*/i, ''), meta: { base: url, hasPdf: true } });
      });
      return out;
    },
    async fetchRecord(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const text = await env.fetchOk(`${origin}/bibtex/${key}`);
      if (!FC.looksLikeBibtex(text)) throw new Error('arXiv did not send BibTeX');
      return { bibtex: text };
    },
    async findPdf(key, meta, env) {
      return `${FC.originOf(meta.base || env.url)}/pdf/${key}`;
    },
  });

  // ---------------------------------------------------------------- JSTOR

  const JSTOR_STABLE = /\/stable\/(?:pdf\/)?((?:10\.\d{4,9}\/)?[A-Za-z0-9.]+?)(?:\.pdf)?(?:[?#/]|$)/;

  FC.registerAdapter({
    id: 'jstor',
    label: 'JSTOR',
    detect(doc, url) {
      if (!FC.hostMatches(url, /jstor/i)) return null;
      const path = FC.pathOf(url);
      const m = JSTOR_STABLE.exec(path);
      // Issue tables of contents have ids that start with "i".
      if (m && !/(^|\/)i\d/.test(m[1])) return 'single';
      if (/\/action\/do(Basic|Advanced)Search|\/search|\/stable\/(10\.\d+\/)?i\d|\/toc\//.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const path = FC.pathOf(url);
      const m = JSTOR_STABLE.exec(path);
      if (m && !/(^|\/)i\d/.test(m[1])) {
        const f = FC.extractEmbedded(doc, url);
        return [{ key: m[1], title: f.title, meta: { base: url, doi: f.doi, year: FC.yearOf(f.date), hasPdf: null } }];
      }
      return FC.linkItems(doc, url, 'a[href*="/stable/"]', (href) => {
        const x = JSTOR_STABLE.exec(FC.pathOf(href));
        return x && !/(^|\/)i\d/.test(x[1]) && !/\/stable\/pdf\//.test(href) ? x[1] : null;
      }, () => ({ base: url, hasPdf: null }));
    },
    async fetchRecord(key, meta, env) {
      const text = await env.fetchOk(`${FC.originOf(meta.base || env.url)}/citation/ris/${key}`);
      if (!FC.looksLikeRis(text)) throw new Error('JSTOR did not send a RIS record');
      return { ris: FC.fixRis(text, { dropTags: ['DB', 'DP'] }) };
    },
    async findPdf(key, meta, env) {
      // JSTOR shows its terms before the first PDF of a session. Folio does not accept them
      // for the user: if JSTOR answers with that page, the PDF goes to "needs your click".
      return `${FC.originOf(meta.base || env.url)}/stable/pdf/${key}.pdf`;
    },
  });

  // ---------------------------------------------------------------- ProQuest

  const PQ_DOC = /\/docview\/(\d+)/;
  const PQ_LABELS = {
    title: /^(title|document title)$/i,
    author: /^(author|authors)$/i,
    venue: /^(publication title|source|journal title)$/i,
    volume: /^volume$/i,
    issue: /^issue$/i,
    pages: /^(pages|first page)$/i,
    date: /^(publication date|publication year|year)$/i,
    issn: /^issn$/i,
    isbn: /^isbn$/i,
    doi: /^doi$/i,
    publisher: /^publisher$/i,
    abstract: /^abstract$/i,
    subjects: /^(subject|subjects|identifier \/ keyword|keywords)$/i,
    doctype: /^(document type|source type)$/i,
  };

  /** Label/value pairs from a record's "Details" table, whatever elements hold them. */
  FC.proquestDetails = function (doc) {
    const out = {};
    for (const el of doc.querySelectorAll('dt, th, td, div, span, strong, b, label')) {
      if (el.children.length) continue;
      const label = FC.text(el).replace(/:$/, '');
      if (!label || label.length > 40) continue;
      const field = Object.keys(PQ_LABELS).find((k) => PQ_LABELS[k].test(label));
      if (!field || out[field]) continue;
      const next = el.nextElementSibling || (el.parentElement && el.parentElement.nextElementSibling);
      const value = next ? FC.text(next) : '';
      if (!value || value.length >= 20000) continue;
      if (field === 'author') {
        const linked = Array.from(next.querySelectorAll('a')).map(FC.text).filter(Boolean);
        out.author = linked.length ? linked : value.split(/;\s*/).filter(Boolean);
      } else out[field] = value;
    }
    return out;
  };

  FC.registerAdapter({
    id: 'proquest',
    label: 'ProQuest',
    // ProQuest locks accounts out for fast automated access: keep well apart.
    pacing: { minMs: 2000, maxMs: 3500 },
    detect(doc, url) {
      if (!FC.hostMatches(url, /proquest/i)) return null;
      const path = FC.pathOf(url);
      if (PQ_DOC.test(path)) return 'single';
      if (/\/(results|publicationissue|myresearch|browse)/i.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const m = PQ_DOC.exec(FC.pathOf(url));
      if (m) {
        const title = FC.text(doc.querySelector('h1, .documentTitle, #documentTitle')) || FC.text(doc.querySelector('title'));
        return [{ key: m[1], title, meta: { base: url, url, hasPdf: null } }];
      }
      return FC.linkItems(doc, url, 'a[href*="/docview/"]', (href) => {
        const x = PQ_DOC.exec(FC.pathOf(href));
        return x ? x[1] : null;
      }, () => ({ base: url, hasPdf: null }));
    },
    async fetchRecord(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const page = await FC.docFor(env, meta.url && PQ_DOC.test(meta.url) ? meta.url : `${origin}/docview/${key}/abstract`);
      const d = FC.proquestDetails(page);
      const f = FC.extractEmbedded(page, `${origin}/docview/${key}`);
      const authors = Array.isArray(d.author) && d.author.length ? d.author : f.authors;
      const title = d.title || f.title;
      if (!title) throw new Error('ProQuest did not show the record details');
      const csl = FC.buildCsl({
        type: /book/i.test(d.doctype || '') ? 'book' : /dissertation|thesis/i.test(d.doctype || '') ? 'thesis' : /newspaper/i.test(d.doctype || '') ? 'article-newspaper' : 'article-journal',
        title,
        authors,
        date: d.date || f.date,
        venue: d.venue || f.venue,
        volume: d.volume || f.volume,
        issue: d.issue || f.issue,
        pages: d.pages || f.pages,
        doi: d.doi || f.doi,
        issn: d.issn || f.issn,
        isbn: d.isbn || f.isbn,
        publisher: d.publisher || f.publisher,
        abstract: d.abstract || f.abstract,
        keywords: d.subjects ? String(d.subjects).split(/;\s*/) : [],
        // Without the session parameters, so the address works later.
        url: `${FC.originOf(meta.base || env.url)}/docview/${key}`,
      });
      return { csl };
    },
    async findPdf(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const page = await FC.docFor(env, meta.url && PQ_DOC.test(meta.url) ? meta.url : `${origin}/docview/${key}/abstract`);
      const a = page.querySelector('a[id^="downloadPDFLink"]') || page.querySelector('a[href*="/fulltextPDF/"]');
      return a ? FC.absUrl(a.getAttribute('href'), origin) : null;
    },
  });

  // ---------------------------------------------------------------- Web of Science

  const WOS_RECORD = /\/full-record\/([A-Za-z]+:[A-Za-z0-9]+|[A-Za-z0-9]+)/;

  /** The Web of Science session id, from the address or the page's scripts. */
  FC.wosSid = function (doc, url) {
    const fromUrl = FC.param(url, 'SID');
    if (fromUrl) return fromUrl;
    for (const s of doc.querySelectorAll('script')) {
      const m = /["']?SID["']?\s*[:=]\s*["']([A-Za-z0-9]{8,})["']/.exec(s.textContent || '');
      if (m) return m[1];
    }
    return '';
  };

  FC.registerAdapter({
    id: 'wos',
    label: 'Web of Science',
    pacing: { minMs: 1500, maxMs: 2500 },
    detect(doc, url) {
      if (!FC.hostMatches(url, /webofscience|webofknowledge/i)) return null;
      const path = FC.pathOf(url);
      if (WOS_RECORD.test(path)) return 'single';
      if (/\/summary\//.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const sid = FC.wosSid(doc, url);
      const m = WOS_RECORD.exec(FC.pathOf(url));
      if (m) {
        const title = FC.text(doc.querySelector('h2.title, #FullRTa-fullRecordtitle-0, h1')) || FC.text(doc.querySelector('title'));
        return [{ key: m[1], title, meta: { base: url, sid, hasPdf: false } }];
      }
      return FC.linkItems(doc, url, 'a[href*="/full-record/"]', (href) => (WOS_RECORD.exec(FC.pathOf(href)) || [])[1] || null, () => ({ base: url, sid, hasPdf: false }));
    },
    async fetchRecord(key, meta, env) {
      if (!meta.sid) throw new Error('No Web of Science session found on the page; reload it and try again');
      const body = {
        action: 'saveToFieldTagged',
        ids: [key],
        displayTimesCited: 'true',
        displayCitedRefs: 'false',
        product: 'UA',
        colName: 'WOS',
        displayUsageInfo: 'false',
        fileOpt: 'othersoftware',
        filters: 'fullRecord',
        view: 'fullrec',
        locale: 'en_US',
        isRefQuery: 'false',
      };
      const text = await env.fetchOk(`${FC.originOf(meta.base || env.url)}/api/wosnx/indic/export/saveToFile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-1P-WOS-SID': meta.sid },
        body: JSON.stringify(body),
      });
      const ris = FC.wosTaggedToRis(text);
      if (!FC.looksLikeRis(ris)) throw new Error('Web of Science did not send the record');
      return { ris };
    },
    async findPdf() {
      // Web of Science holds no full text; it links to the publisher.
      return null;
    },
  });

  // ---------------------------------------------------------------- Scopus

  function scopusEid(href) {
    const eid = FC.param(href, 'eid');
    if (eid) return eid;
    const m = /\/pages\/publications\/(\d+)/.exec(FC.pathOf(href));
    return m ? `2-s2.0-${m[1]}` : null;
  }

  FC.registerAdapter({
    id: 'scopus',
    label: 'Scopus',
    detect(doc, url) {
      if (!FC.hostMatches(url, /scopus/i)) return null;
      const path = FC.pathOf(url);
      if (/\/record\/display\.uri|\/pages\/publications\/\d+/.test(path) && scopusEid(url)) return 'single';
      if (/\/results\/|\/pages\/search|\/search\/form/.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      if (/\/record\/display\.uri|\/pages\/publications\/\d+/.test(FC.pathOf(url))) {
        const title = FC.text(doc.querySelector('h2, h1')) || FC.text(doc.querySelector('title'));
        return [{ key: scopusEid(url), title, meta: { base: url, hasPdf: false } }];
      }
      return FC.linkItems(doc, url, 'a[href*="eid="], a[href*="/pages/publications/"]', (href) => scopusEid(href), () => ({ base: url, hasPdf: false }));
    },
    async fetchRecord(key, meta, env) {
      const text = await env.fetchOk(`${FC.originOf(meta.base || env.url)}/gateway/export-service/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/x-research-info-systems, text/plain, */*' },
        body: JSON.stringify({ eids: [key], fileType: 'RIS' }),
      });
      if (!FC.looksLikeRis(text)) throw new Error('Scopus did not send a RIS record');
      return { ris: FC.fixRis(text, { dropTags: ['DB', 'M3'] }) };
    },
    async findPdf() {
      // Scopus holds no full text.
      return null;
    },
  });

  // ---------------------------------------------------------------- Google Scholar

  FC.registerAdapter({
    id: 'scholar',
    label: 'Google Scholar',
    // Scholar blocks bursts with a robot check: go slowly and stop at the first one.
    pacing: { minMs: 4000, maxMs: 7000 },
    // The BibTeX link points at this host, which a page script cannot read; the extension
    // fetches it itself after the user allows it once.
    extraOrigins: ['https://scholar.googleusercontent.com/*'],
    detect(doc, url) {
      if (!FC.hostMatches(url, /scholar[.-]google/i)) return null;
      return /^\/scholar/.test(FC.pathOf(url)) && this.listItems(doc, url).length ? 'multiple' : null;
    },
    listItems(doc, url) {
      const out = [];
      for (const row of doc.querySelectorAll('div.gs_r[data-cid], div.gs_or[data-cid]')) {
        const cid = row.getAttribute('data-cid');
        const h3 = row.querySelector('h3.gs_rt');
        if (!cid || !h3) continue;
        const title = FC.text(h3).replace(/^(\[[A-Z]+\]\s*)+/, '');
        const link = h3.querySelector('a');
        const href = link ? FC.absUrl(link.getAttribute('href'), url) : '';
        const pdfA = row.querySelector('.gs_or_ggsm a, .gs_ggs a');
        const pdfUrl = pdfA ? FC.absUrl(pdfA.getAttribute('href'), url) : '';
        const yearM = /\b(1[89]\d\d|20\d\d)\b/.exec(FC.text(row.querySelector('.gs_a')));
        out.push({ key: cid, title, meta: { base: url, url: href, doi: FC.cleanDoi(FC.safeDecode(href)), year: yearM ? Number(yearM[1]) : null, pdfUrl, hasPdf: !!pdfUrl } });
      }
      return out;
    },
    async fetchRecord(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const cite = await env.fetchDoc(`${origin}/scholar?q=info:${encodeURIComponent(key)}:scholar.google.com/&output=cite&scirp=0&hl=en`);
      const bib = Array.from(cite.querySelectorAll('a')).find((a) => /^bibtex$/i.test(FC.text(a)));
      if (!bib) throw new Error('Google Scholar offered no BibTeX for this result');
      const href = FC.absUrl(bib.getAttribute('href'), origin);
      const res = await env.fetchText(href, { viaWorker: !href.startsWith(origin) });
      if (!res.ok || !FC.looksLikeBibtex(res.text)) throw new Error('Google Scholar did not send BibTeX');
      return { bibtex: res.text };
    },
    async findPdf(_key, meta) {
      return meta.pdfUrl || null;
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);

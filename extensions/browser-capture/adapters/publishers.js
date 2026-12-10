// Folio Studio capture: adapters for ScienceDirect, the Atypon platform family (Wiley, Taylor
// & Francis, SAGE and other publishers on it), SpringerLink and SSRN. Citation exports come
// from each site's own endpoint in the user's session; PDFs from the site's own PDF address.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  // ---------------------------------------------------------------- ScienceDirect

  const SD_PII = /\/science\/article\/(?:abs\/)?pii\/([A-Z0-9]+)/i;

  FC.registerAdapter({
    id: 'sciencedirect',
    label: 'ScienceDirect',
    pacing: { minMs: 1500, maxMs: 2500 },
    detect(doc, url) {
      if (!FC.hostMatches(url, /sciencedirect/i)) return null;
      const path = FC.pathOf(url);
      if (SD_PII.test(path)) return 'single';
      if (/\/search|\/journal\/|\/bookseries\/|\/book\//.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const m = SD_PII.exec(FC.pathOf(url));
      if (m) {
        const f = FC.extractEmbedded(doc, url);
        return [{ key: m[1], title: f.title, meta: { base: url, doi: f.doi, year: FC.yearOf(f.date), pdfUrl: f.pdfUrl, hasPdf: null } }];
      }
      return FC.linkItems(doc, url, 'a[href*="/science/article/"]', (href) => {
        if (/\/pdfft|\/pdf\b/.test(href)) return null;
        const x = SD_PII.exec(FC.pathOf(href));
        return x ? x[1] : null;
      }, () => ({ base: url, hasPdf: null }));
    },
    async fetchRecord(key, meta, env) {
      const q = new URLSearchParams({ pii: key, format: 'application/x-research-info-systems', withabstract: 'true' });
      const text = await env.fetchOk(`${FC.originOf(meta.base || env.url)}/sdfe/arp/cite?${q.toString()}`);
      if (!FC.looksLikeRis(text)) throw new Error('ScienceDirect did not send a RIS record');
      return { ris: FC.fixRis(text, {}) };
    },
    async findPdf(key, meta, env) {
      if (meta.pdfUrl) return meta.pdfUrl;
      return `${FC.originOf(meta.base || env.url)}/science/article/pii/${key}/pdfft?download=true`;
    },
  });

  // ---------------------------------------------------------------- Atypon family

  const ATYPON_DOI = /\/doi\/(?:(?:abs|full|epdf|pdf|pdfdirect|book|reader|epub|figure|ref|suppl)\/)?(10\.\d{4,9}\/[^?#\s]+)/i;
  const ATYPON_HOSTS = /wiley|tandfonline|sagepub|atypon|ascelibrary|asmedigitalcollection|journals\.uchicago|pubs\.acs|ajph|aeaweb|liebertpub|futuremedicine|annualreviews|pubsonline\.informs|epubs\.siam|nejm|healthaffairs|science\.org|royalsocietypublishing|journals\.aom/i;

  /** True for pages served by the Atypon platform (by host words or its citation tools). */
  FC.isAtypon = function (doc, url) {
    if (FC.hostMatches(url, ATYPON_HOSTS)) return true;
    return !!doc.querySelector('a[href*="/action/showCitFormats"], form[action*="/action/downloadCitation"], a[href*="/action/downloadCitation"]');
  };

  function atyponDoi(href) {
    const m = ATYPON_DOI.exec(FC.pathOf(href));
    return m ? m[1].replace(/\/$/, '') : null;
  }

  FC.registerAdapter({
    id: 'atypon',
    label: 'Publisher (Atypon)',
    detect(doc, url) {
      const path = FC.pathOf(url);
      if (!/\/doi\/|\/action\/doSearch|\/toc\//.test(path) || !FC.isAtypon(doc, url)) return null;
      if (atyponDoi(url) && !/\/toc\//.test(path)) return 'single';
      return this.listItems(doc, url).length ? 'multiple' : null;
    },
    listItems(doc, url) {
      const path = FC.pathOf(url);
      const own = /\/toc\//.test(path) ? null : atyponDoi(url);
      if (own) {
        const f = FC.extractEmbedded(doc, url);
        return [{ key: own, title: f.title, meta: { base: url, doi: own, year: FC.yearOf(f.date), hasPdf: null } }];
      }
      return FC.linkItems(doc, url, 'a[href*="/doi/"]', (href) => {
        if (/\/doi\/(pdf|epdf|pdfdirect|suppl|figure|ref)\//.test(FC.pathOf(href))) return null;
        return atyponDoi(href);
      }, (_a, _h, id) => ({ base: url, doi: id, hasPdf: null }));
    },
    async fetchRecord(key, meta, env) {
      const origin = FC.originOf(meta.base || env.url);
      const form = new URLSearchParams({ doi: key, downloadFileName: 'folio', include: 'abs', format: 'ris', direct: 'true', submit: 'Download' });
      let text = '';
      try {
        text = await env.fetchOk(`${origin}/action/downloadCitation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
      } catch (err) {
        if (FC.isPushBack(err)) throw err;
        // Refused (403) or failed: the GET form of the same export below.
        text = '';
      }
      if (!FC.looksLikeRis(text)) text = await env.fetchOk(`${origin}/action/downloadCitation?${form.toString()}`);
      if (!FC.looksLikeRis(text)) throw new Error('The publisher did not send a RIS record');
      let ris = FC.fixRis(text, {});
      if (!/^DO {2}- /m.test(ris)) ris = ris.replace(/\nER {2}-/, `\nDO  - ${key}\nER  -`);
      return { ris };
    },
    async findPdf(key, meta, env) {
      const base = meta.base || env.url;
      // Wiley's /doi/pdf/ is a reader page; /doi/pdfdirect/ is the file itself.
      const kind = FC.hostMatches(base, /wiley/i) ? 'pdfdirect' : 'pdf';
      return `${FC.originOf(base)}/doi/${kind}/${key}`;
    },
  });

  // ---------------------------------------------------------------- SpringerLink

  const SPRINGER_ITEM = /\/(article|chapter|book|referenceworkentry|protocol)\/(10\.\d{4,9}\/[^?#\s]+)/i;

  FC.registerAdapter({
    id: 'springer',
    label: 'SpringerLink',
    detect(doc, url) {
      if (!FC.hostMatches(url, /springer/i)) return null;
      const path = FC.pathOf(url);
      if (SPRINGER_ITEM.test(path)) return 'single';
      if (/\/search|\/journal\/\d+\/volumes/.test(path) && this.listItems(doc, url).length) return 'multiple';
      return null;
    },
    listItems(doc, url) {
      const m = SPRINGER_ITEM.exec(FC.pathOf(url));
      if (m) {
        const f = FC.extractEmbedded(doc, url);
        return [{ key: m[2], title: f.title, meta: { base: url, url, kind: m[1].toLowerCase(), doi: m[2], year: FC.yearOf(f.date), pdfUrl: f.pdfUrl, hasPdf: null } }];
      }
      return FC.linkItems(doc, url, 'a[href*="/article/"], a[href*="/chapter/"], a[href*="/book/"], a[href*="/referenceworkentry/"], a[href*="/protocol/"]', (href) => {
        const x = SPRINGER_ITEM.exec(FC.pathOf(href));
        return x ? x[2] : null;
      }, (_a, href, id) => ({ base: url, url: href, doi: id, hasPdf: null }));
    },
    async fetchRecord(key, meta, env) {
      const page = await FC.docFor(env, meta.url);
      const f = FC.extractEmbedded(page, meta.url);
      if (!f.title) throw new Error('SpringerLink did not show the record details');
      f.doi = f.doi || key;
      f.type = meta.kind === 'book' ? 'book' : meta.kind === 'chapter' || meta.kind === 'referenceworkentry' ? 'chapter' : f.type;
      f.url = meta.url;
      return { csl: FC.buildCsl(f) };
    },
    async findPdf(key, meta, env) {
      return meta.pdfUrl || `${FC.originOf(meta.base || env.url)}/content/pdf/${key}.pdf`;
    },
  });

  // ---------------------------------------------------------------- SSRN

  function ssrnId(href) {
    return FC.param(href, 'abstract_id') || FC.param(href, 'abstractId') || (/\/abstract=(\d+)/.exec(href) || [])[1] || null;
  }

  FC.registerAdapter({
    id: 'ssrn',
    label: 'SSRN',
    detect(doc, url) {
      if (!FC.hostMatches(url, /ssrn/i)) return null;
      if (ssrnId(url) && doc.querySelector('meta[name="citation_title"]')) return 'single';
      return this.listItems(doc, url).length ? 'multiple' : null;
    },
    listItems(doc, url) {
      const own = ssrnId(url);
      if (own && doc.querySelector('meta[name="citation_title"]')) {
        const f = FC.extractEmbedded(doc, url);
        return [{ key: own, title: f.title, meta: { base: url, url, doi: f.doi, year: FC.yearOf(f.date), hasPdf: null } }];
      }
      return FC.linkItems(doc, url, 'a[href*="abstract_id="], a[href*="abstract="]', (href) => (/Delivery\.cfm/i.test(href) ? null : ssrnId(href)), (_a, href) => ({ base: url, url: href, hasPdf: null }));
    },
    async fetchRecord(key, meta, env) {
      const page = await FC.docFor(env, meta.url);
      const f = FC.extractEmbedded(page, meta.url);
      if (!f.title) throw new Error('SSRN did not show the paper details');
      f.type = f.venue ? f.type : 'article';
      return { csl: FC.buildCsl(f) };
    },
    async findPdf(key, meta, env) {
      // The "Download This Paper" button carries the real address (it needs the SSRN session).
      const page = await FC.docFor(env, meta.url);
      const a = page.querySelector('a[data-abstract-id][href*="Delivery.cfm"]') || page.querySelector('a[href*="Delivery.cfm"]');
      return a ? FC.absUrl(a.getAttribute('href'), meta.url) : null;
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);

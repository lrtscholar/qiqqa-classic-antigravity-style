// Folio Studio capture: metadata any scholarly page may carry, and the fallback adapter used
// when no site adapter matches. Reads Highwire Press citation_* and bepress tags, Dublin Core,
// PRISM, JSON-LD (schema.org), OpenGraph, COinS, unAPI, FAIR Signposting links, DOIs in the
// page text, and links to the page's own RIS/BibTeX export.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  const ARXIV_URL_RE = /arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/[0-9]{7})/i;

  function metaReader(doc) {
    const metas = Array.from(doc.querySelectorAll('meta')).map((el) => ({
      key: (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase(),
      value: FC.squash(el.getAttribute('content') || ''),
    }));
    const one = (names) => {
      for (const n of names) {
        const m = metas.find((x) => x.key === n && x.value);
        if (m) return m.value;
      }
      return '';
    };
    const all = (names) => metas.filter((x) => names.includes(x.key) && x.value).map((x) => x.value);
    return { one, all };
  }

  /** schema.org objects of scholarly types found in JSON-LD scripts. */
  FC.jsonLdWorks = function (doc) {
    const out = [];
    for (const el of doc.querySelectorAll('script')) {
      if ((el.getAttribute('type') || '').toLowerCase() !== 'application/ld+json') continue;
      let data;
      try {
        data = JSON.parse(el.textContent || 'null');
      } catch (_) {
        continue; // Malformed JSON-LD on the page: skip it.
      }
      const nodes = Array.isArray(data) ? data : data && data['@graph'] ? data['@graph'] : [data];
      for (const n of nodes) {
        const type = [].concat((n && n['@type']) || []).join(' ');
        if (/ScholarlyArticle|Article|Chapter|Book|Report|Thesis|Dataset/.test(type)) out.push(n);
      }
    }
    return out;
  };

  /** Every distinct DOI in the page's text and doi.org links (at most `limit`). */
  FC.doisInPage = function (doc, limit) {
    const found = new Set();
    const add = (s) => {
      const d = FC.cleanDoi(s);
      if (d) found.add(d.toLowerCase());
    };
    for (const a of doc.querySelectorAll('a')) {
      const h = a.getAttribute('href') || '';
      if (/doi\.org\/10\./i.test(h)) add(FC.safeDecode(h));
    }
    const body = doc.querySelector('body');
    const text = String((body || doc.documentElement || {}).textContent || '').slice(0, 300000);
    const re = /\b10\.\d{4,9}\/[^\s"'<>]+/g;
    let m;
    while ((m = re.exec(text)) && found.size < (limit || 50)) add(m[0]);
    return Array.from(found);
  };

  /** FAIR Signposting links: cite-as (the persistent id), describedby (metadata), item (files). */
  FC.signposting = function (doc, base) {
    const out = { citeAs: '', describedby: [], pdf: '' };
    for (const l of doc.querySelectorAll('link')) {
      const rel = ` ${(l.getAttribute('rel') || '').toLowerCase()} `;
      const href = FC.absUrl(l.getAttribute('href'), base);
      const type = (l.getAttribute('type') || '').toLowerCase();
      if (!href) continue;
      if (rel.includes(' cite-as ') && !out.citeAs) out.citeAs = href;
      if (rel.includes(' describedby ')) {
        const kind = /research-info-systems/.test(type) ? 'ris' : /bibtex/.test(type) ? 'bibtex' : /citationstyles|vnd\.citationstyles/.test(type) ? 'csl' : '';
        if (kind) out.describedby.push({ href, kind });
      }
      if (rel.includes(' item ') && type === 'application/pdf' && !out.pdf) out.pdf = href;
    }
    return out;
  };

  /** unAPI server and the record ids the page offers through it. */
  FC.unapi = function (doc, base) {
    const link = Array.from(doc.querySelectorAll('link')).find((l) => (l.getAttribute('rel') || '').toLowerCase() === 'unapi-server');
    if (!link) return null;
    const server = FC.absUrl(link.getAttribute('href'), base);
    const ids = Array.from(doc.querySelectorAll('abbr'))
      .filter((a) => /(^|\s)unapi-id(\s|$)/.test(a.getAttribute('class') || ''))
      .map((a) => a.getAttribute('title') || '')
      .filter(Boolean);
    return server && ids.length ? { server, ids } : null;
  };

  /** COinS spans on the page, read into CSL items. */
  FC.coinsItems = function (doc) {
    const out = [];
    for (const s of doc.querySelectorAll('span')) {
      if (!/(^|\s)Z3988(\s|$)/.test(s.getAttribute('class') || '')) continue;
      const csl = FC.parseCoins(s.getAttribute('title') || '');
      if (csl) out.push(csl);
    }
    return out;
  };

  /**
   * Links to the page's own citation export in a format Folio reads (RIS or BibTeX), judged
   * by the link address, its type attribute or its text.
   */
  FC.exportLinks = function (doc, base) {
    const out = [];
    const seen = new Set();
    for (const a of doc.querySelectorAll('a')) {
      const href = FC.absUrl(a.getAttribute('href'), base);
      if (!href || seen.has(href)) continue;
      const type = (a.getAttribute('type') || '').toLowerCase();
      const label = FC.text(a).toLowerCase();
      let kind = '';
      if (/research-info-systems/.test(type) || /\.ris(\?|#|$)|[?&](format|type|citation[_-]?format|exportformat)=(ris|refman)\b/i.test(href) || /^(download |export )?(ris|refman|reference manager)\b/.test(label)) kind = 'ris';
      else if (/bibtex/.test(type) || /\.bib(\?|#|$)|[?&](format|type|citation[_-]?format|exportformat)=bib(tex)?\b/i.test(href) || /^(download |export )?bib ?tex\b/.test(label)) kind = 'bibtex';
      if (kind) {
        seen.add(href);
        out.push({ href, kind });
      }
    }
    return out;
  };

  /**
   * Bibliographic fields embedded in a page. Highwire/bepress first, then Dublin Core and
   * PRISM, then JSON-LD, then COinS and OpenGraph; the DOI also from Signposting, the address,
   * or the page text when exactly one DOI appears there.
   */
  FC.extractEmbedded = function (doc, url) {
    const { one, all } = metaReader(doc);
    const hw = (n) => [`citation_${n}`, `bepress_citation_${n}`];
    const ld = FC.jsonLdWorks(doc)[0] || null;
    const coins = FC.coinsItems(doc);
    const c0 = coins.length === 1 ? coins[0] : null;
    const ldAuthors = ld ? [].concat(ld.author || []).map((a) => (typeof a === 'string' ? a : a && a.name) || '').filter(Boolean) : [];
    const ldVenue = ld && ld.isPartOf ? [].concat(ld.isPartOf)[0] : null;
    const titleEl = doc.querySelector('title');
    const sp = FC.signposting(doc, url);

    let authors = all([...hw('author'), 'dc.creator', 'dcterms.creator', 'dc.contributor']);
    if (!authors.length) {
      const joined = one(hw('authors'));
      if (joined) authors = joined.split(/;\s*/).filter(Boolean);
    }
    if (!authors.length) authors = ldAuthors;
    if (!authors.length && c0 && c0.author) authors = c0.author.map((a) => (a.literal ? a.literal : `${a.family}, ${a.given}`));

    let doi =
      FC.cleanDoi(one([...hw('doi'), 'prism.doi', 'dc.identifier', 'dcterms.identifier'])) ||
      FC.cleanDoi(ld && (ld.doi || (typeof ld.identifier === 'string' ? ld.identifier : '') || ld.sameAs || ld['@id'])) ||
      FC.cleanDoi(sp.citeAs) ||
      (c0 && c0.DOI) ||
      FC.cleanDoi(FC.safeDecode(String(url || '').replace(/^https?:\/\/[^/]+/, '')));
    if (!doi) {
      const inText = FC.doisInPage(doc, 3);
      if (inText.length === 1) doi = inText[0];
    }
    const arxivFromUrl = ARXIV_URL_RE.exec(String(url || ''));
    const arxivId = one(['citation_arxiv_id']) || (arxivFromUrl ? arxivFromUrl[1] : '');
    let pdfUrl = FC.absUrl(one(hw('pdf_url')), url) || sp.pdf;
    if (!pdfUrl && arxivId) pdfUrl = `https://arxiv.org/pdf/${arxivId}`;
    const firstPage = one(hw('firstpage').concat(['prism.startingpage']));
    const lastPage = one(hw('lastpage').concat(['prism.endingpage']));
    const fields = {
      title: one([...hw('title'), 'dc.title', 'dcterms.title', 'prism.title']) || (ld && (ld.headline || ld.name)) || (c0 && c0.title) || one(['og:title']) || FC.text(titleEl),
      authors,
      date: one([...hw('publication_date'), ...hw('date'), ...hw('online_date'), ...hw('cover_date'), ...hw('year'), 'dc.date', 'dcterms.issued', 'dcterms.date', 'prism.publicationdate', 'prism.coverdate']) || (ld && ld.datePublished) || (c0 && c0.issued ? String(c0.issued['date-parts'][0][0]) : '') || one(['article:published_time']),
      venue: one([...hw('journal_title'), ...hw('conference_title'), ...hw('book_title'), 'prism.publicationname', 'dc.source']) || (ldVenue && ldVenue.name) || (c0 && c0['container-title']) || '',
      volume: one(hw('volume').concat(['prism.volume'])),
      issue: one(hw('issue').concat(['prism.number', 'prism.issueidentifier'])),
      pages: firstPage ? (lastPage && lastPage !== firstPage ? `${firstPage}-${lastPage}` : firstPage) : '',
      doi,
      issn: one(hw('issn').concat(['prism.issn', 'prism.eissn'])),
      isbn: one(hw('isbn')),
      pmid: one(['citation_pmid']),
      publisher: one([...hw('publisher'), 'dc.publisher', 'dcterms.publisher']),
      abstract: one([...hw('abstract'), 'dc.description', 'dcterms.abstract', 'description', 'og:description']) || (ld && ld.description) || '',
      keywords: all(hw('keywords')).flatMap((k) => k.split(/;\s*/)),
      arxivId,
      pdfUrl,
      url: String(url || ''),
    };
    const type = one(['citation_conference_title']) ? 'paper-conference' : one(['citation_book_title', 'citation_inbook_title']) ? 'chapter' : one(['citation_dissertation_institution']) ? 'thesis' : one(['citation_technical_report_institution']) ? 'report' : fields.venue ? 'article-journal' : ld && /Book/.test([].concat(ld['@type']).join(' ')) ? 'book' : 'article-journal';
    fields.type = type;
    return fields;
  };

  /** A single CSL item from the page's embedded fields. */
  FC.embeddedCsl = function (fields) {
    return FC.buildCsl(fields);
  };

  /** Tries an export address and returns a record when it answers with RIS/BibTeX/CSL. */
  async function tryExport(env, href, kind) {
    try {
      const res = await env.fetchText(href, { headers: { Accept: kind === 'ris' ? 'application/x-research-info-systems, text/plain' : kind === 'bibtex' ? 'application/x-bibtex, text/plain' : 'application/vnd.citationstyles.csl+json, application/json' } });
      if (!res.ok) return null;
      return FC.sniffRecord(res.text, kind);
    } catch (err) {
      if (err && (err.code === 'challenge' || err.code === 'throttle')) throw err;
      return null; // Cross-origin or offline export link: fall back to the page's own tags.
    }
  }

  FC.registerAdapter({
    id: 'generic',
    label: 'Page metadata',
    detect(doc, url) {
      if (!/^https?:/i.test(String(url || ''))) return null;
      return FC.coinsItems(doc).length >= 2 ? 'multiple' : 'single';
    },
    listItems(doc, url) {
      const coins = FC.coinsItems(doc);
      if (coins.length >= 2) {
        return coins.map((csl, i) => ({
          key: `coins:${i}`,
          title: csl.title,
          meta: { csl, doi: csl.DOI || '', year: csl.issued ? csl.issued['date-parts'][0][0] : null, hasPdf: false },
        }));
      }
      const f = FC.extractEmbedded(doc, url);
      const sp = FC.signposting(doc, url);
      const ua = FC.unapi(doc, url);
      const links = FC.exportLinks(doc, url);
      return [
        {
          key: String(url),
          title: f.title,
          meta: {
            csl: FC.embeddedCsl(f),
            doi: f.doi,
            year: FC.yearOf(f.date),
            authors: f.authors.slice(0, 3),
            pdfUrl: f.pdfUrl,
            hasPdf: !!f.pdfUrl,
            describedby: sp.describedby,
            unapi: ua && ua.ids.length === 1 ? { server: ua.server, id: ua.ids[0] } : null,
            exportLinks: links.slice(0, 3),
          },
        },
      ];
    },
    async fetchRecord(_key, meta, env) {
      const m = meta || {};
      for (const d of m.describedby || []) {
        const rec = await tryExport(env, d.href, d.kind);
        if (rec) return rec;
      }
      if (m.unapi) {
        try {
          const sep = m.unapi.server.includes('?') ? '&' : '?';
          const list = await env.fetchOk(`${m.unapi.server}${sep}id=${encodeURIComponent(m.unapi.id)}`);
          const best = FC.bestUnapiFormat(FC.parseUnapiFormats(list));
          if (best) {
            const rec = await tryExport(env, `${m.unapi.server}${sep}id=${encodeURIComponent(m.unapi.id)}&format=${encodeURIComponent(best.name)}`, best.kind);
            if (rec) return rec;
          }
        } catch (err) {
          if (err && (err.code === 'challenge' || err.code === 'throttle')) throw err;
          // The unAPI server did not answer: fall back to the next source.
        }
      }
      for (const l of m.exportLinks || []) {
        const rec = await tryExport(env, l.href, l.kind);
        if (rec) return rec;
      }
      if (m.csl && m.csl.title) return { csl: m.csl };
      throw new Error('the page has no title or citation data to save');
    },
    async findPdf(_key, meta) {
      return (meta && meta.pdfUrl) || null;
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);

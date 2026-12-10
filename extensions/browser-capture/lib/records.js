// Folio Studio capture: small text-level clean-ups of exported records, a Web of Science
// tagged-to-RIS converter, COinS (OpenURL) reading and CSL-JSON building. Parsing RIS and
// BibTeX into library records happens in the desktop app (one mapping for file import and
// capture); this file only repairs what specific databases are known to send.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into', 'nor', 'of', 'on', 'or', 'over', 'the', 'to', 'upon', 'via', 'with', 'vs']);

  /** "THE KNOWLEDGE-BASED VIEW OF THE FIRM" -> "The Knowledge-Based View of the Firm". */
  FC.titleCase = function (s) {
    const words = String(s).toLowerCase().split(/(\s+)/);
    let first = true;
    return words
      .map((w) => {
        if (/^\s+$/.test(w) || !w) return w;
        const out = !first && SMALL_WORDS.has(w) ? w : w.replace(/(^|[-/(“"'])([a-zà-ɏ])/g, (_m, p, c) => p + c.toUpperCase());
        first = /[:.?!]$/.test(w);
        return out;
      })
      .join('');
  };

  /** True for text whose letters are all capitals (and that has enough of them to tell). */
  FC.isAllCaps = function (s) {
    const letters = String(s).replace(/[^A-Za-zÀ-ɏ]/g, '');
    return letters.length >= 6 && letters === letters.toUpperCase();
  };

  /**
   * Repairs a RIS export: BOM and line endings, DOIs sent under DI or L3 copied to DO,
   * optional tags dropped, all-capitals titles and authors re-cased, and database
   * boilerplate (bracketed "[ABSTRACT FROM ...]" notes, "Copyright of ..." lines) removed
   * from abstracts.
   */
  FC.fixRis = function (text, opts) {
    const o = opts || {};
    const drop = new Set(o.dropTags || []);
    const lines = String(text || '')
      .replace(/^﻿/, '')
      .replace(/\r\n?/g, '\n')
      .split('\n');
    const out = [];
    let hasDo = lines.some((l) => /^DO {2}- ?\S/.test(l));
    for (const line of lines) {
      const m = /^([A-Z][A-Z0-9]) {2}- ?(.*)$/.exec(line);
      if (!m) {
        out.push(line);
        continue;
      }
      let [, tag, val] = m;
      if (drop.has(tag)) continue;
      if ((tag === 'DI' || tag === 'L3') && !hasDo) {
        const doi = FC.cleanDoi(val);
        if (doi) {
          out.push(`DO  - ${doi}`);
          hasDo = true;
          continue;
        }
      }
      if ((tag === 'AB' || tag === 'N2') && o.stripBoilerplate) {
        val = val
          .replace(/\s*\[[A-Z][A-Za-z ]* FROM [A-Z][A-Za-z ]*\]\s*/g, ' ')
          .replace(/\s*Copyright of .*$/i, '')
          .trim();
      }
      if (o.fixCaps && (tag === 'TI' || tag === 'T1' || tag === 'T2' || tag === 'JO' || tag === 'JF') && FC.isAllCaps(val)) {
        val = FC.titleCase(val);
      }
      if (o.fixCaps && (tag === 'AU' || tag === 'A1') && FC.isAllCaps(val)) {
        val = FC.titleCase(val);
      }
      out.push(`${tag}  - ${val}`);
    }
    return out.join('\n').trim() + '\n';
  };

  // Web of Science "field tagged" two-letter codes mapped to RIS tags.
  const WOS_TO_RIS = {
    TI: 'TI',
    SO: 'JO',
    PY: 'PY',
    VL: 'VL',
    IS: 'IS',
    BP: 'SP',
    EP: 'EP',
    DI: 'DO',
    AB: 'AB',
    SN: 'SN',
    EI: 'SN',
    BN: 'SN',
    PU: 'PB',
    LA: 'LA',
    UT: 'AN',
    PM: 'C2',
  };
  const WOS_TYPES = { J: 'JOUR', B: 'BOOK', S: 'CHAP', P: 'PAT', C: 'CONF' };

  /** Converts Web of Science tagged export text (PT/AU/TI/SO … ER) to RIS. */
  FC.wosTaggedToRis = function (text) {
    const records = [];
    let cur = null;
    let tag = '';
    for (const raw of String(text || '').replace(/^﻿/, '').split(/\r?\n/)) {
      const m = /^([A-Z][A-Z0-9]) (.*)$/.exec(raw);
      if (m) tag = m[1];
      const val = (m ? m[2] : raw.replace(/^ {3}/, '')).trim();
      if (m && tag === 'PT') {
        cur = { PT: [val] };
        continue;
      }
      if (/^ER\s*$/.test(raw)) {
        if (cur) records.push(cur);
        cur = null;
        continue;
      }
      if (!cur || !tag || (!m && !/^ {3}/.test(raw)) || !val) continue;
      (cur[tag] = cur[tag] || []).push(val);
    }
    return records
      .map((r) => {
        const lines = [`TY  - ${WOS_TYPES[(r.PT || [''])[0]] || 'JOUR'}`];
        const authors = r.AF || r.AU || [];
        for (const a of authors) lines.push(`AU  - ${a}`);
        for (const [w, ris] of Object.entries(WOS_TO_RIS)) {
          if (!r[w]) continue;
          // Titles, abstracts and sources wrap over several lines: join them.
          const joined = ['TI', 'SO', 'AB', 'PU'].includes(w) ? [r[w].join(' ')] : r[w];
          for (const v of joined) lines.push(`${ris}  - ${v}`);
        }
        for (const kw of (r.DE || []).join('; ').split(/;\s*/).filter(Boolean)) lines.push(`KW  - ${kw}`);
        lines.push('ER  - ');
        return lines.join('\n');
      })
      .join('\n\n');
  };

  /** Splits "Family, Given" or "Given Family" into a CSL name. */
  FC.cslName = function (raw) {
    const s = FC.squash(raw);
    if (!s) return null;
    if (s.includes(',')) {
      const [family, ...rest] = s.split(',');
      return { family: family.trim(), given: rest.join(',').trim() };
    }
    const parts = s.split(' ');
    if (parts.length === 1) return { literal: s };
    return { family: parts.pop(), given: parts.join(' ') };
  };

  /** CSL "issued" from a date string ("2021-03-04", "2021/3", "March 2021", "2021"). */
  FC.cslIssued = function (raw) {
    const s = String(raw || '');
    const iso = /(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(s);
    if (!iso) return undefined;
    const parts = [Number(iso[1])];
    if (iso[2]) parts.push(Number(iso[2]));
    if (iso[2] && iso[3]) parts.push(Number(iso[3]));
    if (parts[0] < 1000 || parts[0] > 2999) return undefined;
    return { 'date-parts': [parts] };
  };

  /**
   * Builds one CSL-JSON item from loose fields. Only fields with a value are set; nothing
   * is guessed.
   */
  FC.buildCsl = function (f) {
    const csl = { type: f.type || 'article-journal' };
    const set = (k, v) => {
      const t = typeof v === 'string' ? FC.squash(v) : v;
      if (t !== undefined && t !== null && t !== '' && !(Array.isArray(t) && !t.length)) csl[k] = t;
    };
    set('title', f.title);
    set('author', (f.authors || []).map(FC.cslName).filter(Boolean));
    set('issued', FC.cslIssued(f.date));
    set('container-title', f.venue);
    set('volume', f.volume);
    set('issue', f.issue);
    set('page', f.pages);
    set('DOI', f.doi ? FC.cleanDoi(f.doi) : '');
    set('ISSN', f.issn);
    set('ISBN', f.isbn);
    set('PMID', f.pmid);
    set('publisher', f.publisher);
    set('abstract', f.abstract ? String(f.abstract).slice(0, 8000) : '');
    set('URL', f.url);
    set('keyword', (f.keywords || []).filter(Boolean).join(', '));
    return csl;
  };

  /**
   * Reads one COinS span's OpenURL ContextObject (the `title` attribute, KEV-encoded) into
   * CSL fields. Returns null when it names no title.
   */
  FC.parseCoins = function (kev) {
    const fields = {};
    for (const pair of String(kev || '').replace(/&amp;/g, '&').split('&')) {
      const i = pair.indexOf('=');
      if (i < 0) continue;
      const k = FC.safeDecode(pair.slice(0, i).replace(/\+/g, ' '));
      const v = FC.safeDecode(pair.slice(i + 1).replace(/\+/g, ' ')).trim();
      if (!v) continue;
      (fields[k] = fields[k] || []).push(v);
    }
    const one = (...keys) => {
      for (const k of keys) if (fields[k] && fields[k][0]) return fields[k][0];
      return '';
    };
    const title = one('rft.atitle', 'rft.btitle', 'rft.title', 'rft.jtitle');
    if (!title) return null;
    const authors = (fields['rft.au'] || []).slice();
    if (!authors.length && one('rft.aulast')) authors.push([one('rft.aulast'), one('rft.aufirst', 'rft.auinit')].filter(Boolean).join(', '));
    const ids = fields.rft_id || [];
    const doiId = ids.find((v) => /^info:doi\/|doi\.org\//i.test(v)) || '';
    const urlId = ids.find((v) => /^https?:\/\//i.test(v) && !/doi\.org\//i.test(v)) || '';
    const pmidId = ids.find((v) => /^info:pmid\//i.test(v)) || '';
    const genre = one('rft.genre');
    const spage = one('rft.spage');
    const epage = one('rft.epage');
    const isArticle = !!one('rft.atitle');
    return FC.buildCsl({
      type: genre === 'book' ? 'book' : genre === 'bookitem' ? 'chapter' : genre === 'proceeding' || genre === 'conference' ? 'paper-conference' : isArticle ? 'article-journal' : 'document',
      title,
      authors,
      date: one('rft.date'),
      venue: isArticle ? one('rft.jtitle', 'rft.title', 'rft.btitle') : '',
      volume: one('rft.volume'),
      issue: one('rft.issue'),
      pages: one('rft.pages') || (spage ? (epage ? `${spage}-${epage}` : spage) : ''),
      doi: doiId.replace(/^info:doi\//i, ''),
      issn: one('rft.issn', 'rft.eissn'),
      isbn: one('rft.isbn'),
      pmid: pmidId.replace(/^info:pmid\//i, ''),
      publisher: one('rft.pub'),
      url: urlId,
    });
  };

  /** Formats an unAPI server lists, as [{name, type}], read from its XML answer. */
  FC.parseUnapiFormats = function (xml) {
    const out = [];
    for (const m of String(xml || '').matchAll(/<format\b([^>]*)\/?>/gi)) {
      const attrs = {};
      for (const a of m[1].matchAll(/([a-z_:-]+)\s*=\s*"([^"]*)"/gi)) attrs[a[1].toLowerCase()] = a[2];
      if (attrs.name) out.push({ name: attrs.name, type: (attrs.type || '').toLowerCase() });
    }
    return out;
  };

  /** Picks the unAPI format Folio reads best: RIS, then BibTeX, then CSL-JSON. */
  FC.bestUnapiFormat = function (formats) {
    const rank = (f) => {
      const n = f.name.toLowerCase();
      if (n === 'ris' || f.type === 'application/x-research-info-systems') return 1;
      if (n === 'bibtex' || /bibtex/.test(f.type)) return 2;
      if (/csl/.test(n) || /citationstyles/.test(f.type)) return 3;
      return 0;
    };
    const ok = formats.filter((f) => rank(f) > 0).sort((a, b) => rank(a) - rank(b));
    return ok[0] ? { name: ok[0].name, kind: ['', 'ris', 'bibtex', 'csl'][rank(ok[0])] } : null;
  };

  /** Turns fetched export text into an adapter record by sniffing what it is. */
  FC.sniffRecord = function (text, hint) {
    const t = String(text || '');
    if (hint === 'csl' || /^\s*[[{]/.test(t)) {
      try {
        const v = JSON.parse(t);
        return { csl: v };
      } catch (_) {
        // Not JSON after all.
      }
    }
    if (FC.looksLikeRis(t)) return { ris: t };
    if (FC.looksLikeBibtex(t)) return { bibtex: t };
    return null;
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);

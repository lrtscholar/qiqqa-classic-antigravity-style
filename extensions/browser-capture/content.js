// Extracts Highwire Press (`citation_*`), Dublin Core (`DC.*`), PRISM, JSON-LD ScholarlyArticle,
// DOI, arXiv ID and PDF links from an academic publisher page, and downloads the article PDF with
// the reader's own session when asked. Nothing is sent anywhere except the local Folio Studio app.

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;
const ARXIV_URL_RE = /arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/[0-9]{7})/i;

/** decodeURIComponent that keeps the raw text when an address holds a stray "%" (it would throw). */
function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch (_) {
    return s;
  }
}

function cleanDoi(raw) {
  const m = DOI_RE.exec(String(raw || '').replace(/^(doi:|https?:\/\/(dx\.)?doi\.org\/)/i, ''));
  return m ? m[1].replace(/[.,;)\]]+$/, '') : '';
}

function jsonLdArticles() {
  const out = [];
  for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(el.textContent || 'null');
      const nodes = Array.isArray(data) ? data : data && data['@graph'] ? data['@graph'] : [data];
      for (const n of nodes) {
        const type = [].concat(n && n['@type'] ? n['@type'] : []).join(' ');
        if (/ScholarlyArticle|Article|Chapter|Book|Report|Thesis/.test(type)) out.push(n);
      }
    } catch {
      // Malformed JSON-LD on the page: skip it.
    }
  }
  return out;
}

function extractScholarlyMetadata() {
  const metas = Array.from(document.querySelectorAll('meta[name], meta[property]'));
  const key = (el) => (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase();
  const getOne = (names) => {
    for (const n of names) {
      const m = metas.find((el) => key(el) === n);
      if (m && m.getAttribute('content')?.trim()) return m.getAttribute('content').trim();
    }
    return '';
  };
  const getAll = (names) =>
    metas
      .filter((el) => names.includes(key(el)))
      .map((el) => (el.getAttribute('content') || '').trim())
      .filter(Boolean);

  const ld = jsonLdArticles()[0] || null;
  const ldAuthors = ld
    ? [].concat(ld.author || []).map((a) => (typeof a === 'string' ? a : a && a.name) || '').filter(Boolean)
    : [];
  const ldVenue = ld && ld.isPartOf ? [].concat(ld.isPartOf)[0] : null;

  const title = getOne(['citation_title', 'dc.title', 'prism.title']) || (ld && (ld.headline || ld.name)) || getOne(['og:title']) || document.title;
  const authors = getAll(['citation_author', 'dc.creator', 'dc.contributor']);
  const date = getOne(['citation_publication_date', 'citation_online_date', 'citation_date', 'dc.date', 'prism.publicationdate']) || (ld && ld.datePublished) || '';
  const venue = getOne(['citation_journal_title', 'citation_conference_title', 'citation_book_title', 'prism.publicationname']) || (ldVenue && (ldVenue.name || '')) || '';
  // DOI: explicit tags first, then JSON-LD, then a doi.org link or the address itself.
  const doiLink = document.querySelector('a[href*="doi.org/10."]');
  const doi =
    cleanDoi(getOne(['citation_doi', 'prism.doi', 'dc.identifier', 'bepress_citation_doi'])) ||
    cleanDoi(ld && (ld.doi || ld.identifier || ld.sameAs)) ||
    cleanDoi(doiLink && doiLink.getAttribute('href')) ||
    cleanDoi(safeDecode(location.pathname));
  const arxivFromUrl = ARXIV_URL_RE.exec(location.href);
  const arxivId = getOne(['citation_arxiv_id']) || (arxivFromUrl ? arxivFromUrl[1] : '');
  let pdfUrl = getOne(['citation_pdf_url']);
  if (!pdfUrl && arxivId) pdfUrl = `https://arxiv.org/pdf/${arxivId}`;
  const abstractNote = getOne(['citation_abstract', 'dc.description', 'description', 'og:description']) || (ld && ld.description) || '';

  return {
    items: [
      {
        itemType: 'journalArticle',
        title: String(title).trim(),
        authors: authors.length ? authors : ldAuthors,
        date: String(date),
        publicationTitle: venue || undefined,
        DOI: doi || undefined,
        arxivId: arxivId || undefined,
        pdfUrl: pdfUrl || undefined,
        url: window.location.href,
        abstractNote: abstractNote ? String(abstractNote).slice(0, 6000) : undefined,
      },
    ],
  };
}

/** Downloads the PDF in the page's own context, so the reader's publisher or library login applies. */
async function fetchPdfAsBase64(url, maxBytes) {
  const resp = await fetch(url, { credentials: 'include' });
  if (!resp.ok) return { error: `the publisher answered HTTP ${resp.status}` };
  const blob = await resp.blob();
  if (blob.size > maxBytes) return { error: `the PDF is larger than ${Math.round(maxBytes / 1048576)} MB` };
  const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (!text.includes('%PDF-')) return { error: 'the link returned a web page, not a PDF (sign in or open the PDF first)' };
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), bytes: blob.size };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'EXTRACT_FOLIO_META') {
    sendResponse(extractScholarlyMetadata());
    return false;
  }
  if (msg?.type === 'FETCH_FOLIO_PDF' && typeof msg.url === 'string') {
    fetchPdfAsBase64(msg.url, msg.maxBytes || 36 * 1048576)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: `the PDF could not be downloaded (${err && err.message ? err.message : err})` }));
    return true;
  }
  return false;
});

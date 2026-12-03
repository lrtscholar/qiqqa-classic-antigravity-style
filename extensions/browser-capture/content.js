// Extracts Highwire Press (`citation_*`), Dublin Core (`DC.*`), PRISM, JSON-LD,
// COinS, DOI, arXiv ID, and PDF links from any academic publisher webpage.

function extractScholarlyMetadata() {
  const metas = Array.from(document.querySelectorAll('meta[name], meta[property]'));
  const getOne = (names) => {
    for (const n of names) {
      const m = metas.find((el) => (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase() === n);
      if (m && m.getAttribute('content')?.trim()) return m.getAttribute('content').trim();
    }
    return '';
  };
  const getAll = (names) =>
    metas
      .filter((el) => names.includes((el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase()))
      .map((el) => (el.getAttribute('content') || '').trim())
      .filter(Boolean);

  const title = getOne(['citation_title', 'dc.title', 'og:title']) || document.title;
  const authors = getAll(['citation_author', 'dc.creator']);
  const date = getOne(['citation_publication_date', 'citation_date', 'dc.date', 'prism.publicationdate']);
  const venue = getOne(['citation_journal_title', 'citation_conference_title', 'prism.publicationname']);
  const rawDoi = getOne(['citation_doi', 'dc.identifier', 'prism.doi']);
  const doi = rawDoi.replace(/^(doi:|https?:\/\/doi\.org\/)/i, '');
  const arxivId = getOne(['citation_arxiv_id']);
  const pdfUrl = getOne(['citation_pdf_url']);
  const abstractNote = getOne(['citation_abstract', 'dc.description', 'description']);

  return {
    items: [
      {
        itemType: 'journalArticle',
        title,
        authors,
        date,
        publicationTitle: venue,
        DOI: doi || undefined,
        arxivId: arxivId || undefined,
        pdfUrl: pdfUrl || undefined,
        url: window.location.href,
        abstractNote: abstractNote || undefined,
      },
    ],
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'EXTRACT_FOLIO_META') {
    sendResponse(extractScholarlyMetadata());
  }
});

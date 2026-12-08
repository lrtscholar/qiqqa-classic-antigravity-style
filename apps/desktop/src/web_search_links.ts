// Search links for sites without an open API (Google Scholar has none, and its terms forbid
// scraping). They open in the system browser with the query filled in; nothing is fetched here.

import { openExternal } from './open_external';

export interface WebSearchSite {
  id: string;
  label: string;
  /** Builds the search URL; `q` is the raw query. */
  url: (q: string) => string;
  hint: string;
}

export const WEB_SEARCH_SITES: WebSearchSite[] = [
  { id: 'scholar', label: 'Google Scholar', url: (q) => `https://scholar.google.com/scholar?q=${encodeURIComponent(q)}`, hint: 'Opens Google Scholar in your browser' },
  { id: 'google', label: 'Web (Google)', url: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`, hint: 'Opens a web search in your browser' },
  { id: 'pdf', label: 'Web: PDFs only', url: (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} filetype:pdf`)}`, hint: 'Web search restricted to PDF files' },
  { id: 'semanticscholar', label: 'Semantic Scholar', url: (q) => `https://www.semanticscholar.org/search?q=${encodeURIComponent(q)}`, hint: 'Opens Semantic Scholar in your browser' },
  { id: 'base', label: 'BASE', url: (q) => `https://www.base-search.net/Search/Results?lookfor=${encodeURIComponent(q)}`, hint: 'Bielefeld Academic Search Engine (open repositories)' },
  { id: 'core', label: 'CORE', url: (q) => `https://core.ac.uk/search?q=${encodeURIComponent(q)}`, hint: 'Open-access full texts from repositories' },
];

/** A query for one record: quoted title plus first author's family name, when there is a title. */
export function recordSearchQuery(title: string, authors: string): string {
  const t = title.replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const fam = authors.split(/;|\band\b/)[0]?.split(',')[0]?.trim() ?? '';
  return `"${t.replace(/"/g, '')}"${fam ? ` ${fam}` : ''}`;
}

/** Opens a site in the system browser (desktop) or a new tab (browser build). */
export function openWebSearch(siteId: string, q: string): boolean {
  const site = WEB_SEARCH_SITES.find((s) => s.id === siteId);
  const query = q.trim();
  if (!site || !query) return false;
  // openExternal reports its own failures (it uses the system browser on desktop).
  void openExternal(site.url(query));
  return true;
}

// InCite state, CSL locator types, author short forms and citation cluster previews.

import type { DocRecord } from './bridge';
import type { WordCluster } from './writing_ranges';
import type { DocumentMetadataPanelState } from './qiqqa_widgets';

// ============================================================================
// 1. QIQQA INCITE (`InCiteControl.xaml` + `PopupInCite` + `ClusterEditor` + `CSLEditor`)
// ============================================================================

export const CSL_LOCATOR_TYPES = [
  'page',
  'section',
  'chapter',
  'column',
  'figure',
  'folio',
  'issue',
  'line',
  'note',
  'opus',
  'paragraph',
  'part',
  'sub verbo',
  'verse',
  'volume',
] as const;

export interface CitationClusterItem {
  docId: string;
  citekey: string;
  locatorType: string;
  locatorValue: string;
  prefix: string;
  suffix: string;
  suppressAuthor: boolean;
}

export interface QiqqaInCiteState {
  subTab: 'library' | 'recommended' | 'cluster' | 'csl_editor';
  searchQuery: string;
  selectedDocId: string;
  checkedDocIds: Set<string>;
  useAbbreviations: boolean;
  usedCitationsOnly: boolean;
  separateAuthorDate: boolean;
  clusterItems: CitationClusterItem[];
  activeClusterIdx: number;
  customCslName: string | null;
  customCslXml: string;
  rightCollapsed: boolean;
  metaPanel: DocumentMetadataPanelState;
}

const DEFAULT_CSL_SAMPLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0.2">
  <info>
    <title>Qiqqa Clean-Sheet Academic Author-Date (CSL 1.0.2)</title>
    <id>http://www.zotero.org/styles/apa</id>
    <category citation-format="author-date"/>
  </info>
  <citation et-al-min="3" et-al-use-first="1" disambiguate-add-year-suffix="true">
    <layout prefix="(" suffix=")" delimiter="; ">
      <names variable="author"><name form="short" and="symbol"/></names>
      <date variable="issued" prefix=", "><date-part name="year"/></date>
      <text variable="locator" prefix=", p. "/>
    </layout>
  </citation>
</style>`;

export function createDefaultInCiteState(firstDocId: string): QiqqaInCiteState {
  return {
    subTab: 'library',
    searchQuery: '',
    selectedDocId: firstDocId,
    checkedDocIds: new Set<string>(),
    useAbbreviations: false,
    usedCitationsOnly: false,
    separateAuthorDate: false,
    clusterItems: [],
    activeClusterIdx: 0,
    customCslName: null,
    customCslXml: DEFAULT_CSL_SAMPLE_XML,
    rightCollapsed: false,
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export function formatSingleAuthorShort(authorsDisplay: string): string {
  const parts = authorsDisplay
    .split(/;| and /i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return 'Anon.';
  const first = parts[0];
  const surname = first.includes(',') ? first.split(',')[0].trim() : first.split(/\s+/).pop() || first;
  if (parts.length === 1) return surname;
  if (parts.length === 2) {
    const sec = parts[1];
    const surname2 = sec.includes(',') ? sec.split(',')[0].trim() : sec.split(/\s+/).pop() || sec;
    return `${surname} & ${surname2}`;
  }
  return `${surname} et al.`;
}

export function keepClusterLabel(items: CitationClusterItem[], narrative: boolean): WordCluster | false {
  if (!narrative && !items.some((item) => item.locatorValue || item.prefix || item.suffix || item.suppressAuthor)) return false;
  return { narrative, items: items.map(({ locatorType, locatorValue, prefix, suffix, suppressAuthor }) =>
    ({ locatorType, locatorValue, prefix, suffix, suppressAuthor })) };
}

export function formatClusterPreview(
  items: CitationClusterItem[],
  docs: DocRecord[],
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature',
  separateAuthorDate: boolean,
  preceding: readonly string[] = [],
): string {
  if (items.length === 0) return '(Select one or more papers to build a citation cluster)';
  if (cslStyle === 'ieee' || cslStyle === 'nature') {
    const numbers = new Map(preceding.map((id, index) => [id, index + 1]));
    const nums = items.map((it) => {
      if (!numbers.has(it.docId)) numbers.set(it.docId, numbers.size + 1);
      const idx = numbers.get(it.docId)!;
      const loc = it.locatorValue ? `, ${it.locatorType} ${it.locatorValue}` : '';
      return `${it.prefix ? `${it.prefix} ` : ''}[${idx}${loc}]${it.suffix || ''}`;
    });
    return nums.join(', ');
  }
  if (separateAuthorDate && items.length === 1) {
    const it = items[0];
    const d = docs.find((x) => x.id === it.docId);
    const auth = d ? formatSingleAuthorShort(d.authors_display) : it.citekey;
    const yr = d?.year ?? 'n.d.';
    const loc = it.locatorValue ? `, ${it.locatorType} ${it.locatorValue}` : '';
    return `${auth} (${it.prefix ? `${it.prefix} ` : ''}${yr}${loc}${it.suffix || ''})`;
  }
  const inner = items
    .map((it) => {
      const d = docs.find((x) => x.id === it.docId);
      const auth = d ? formatSingleAuthorShort(d.authors_display) : it.citekey;
      const yr = d?.year ?? 'n.d.';
      const loc = it.locatorValue ? `, ${it.locatorType === 'page' ? 'p.' : it.locatorType} ${it.locatorValue}` : '';
      const core = it.suppressAuthor ? `${yr}${loc}` : `${auth}, ${yr}${loc}`;
      return `${it.prefix ? `${it.prefix} ` : ''}${core}${it.suffix || ''}`;
    })
    .join('; ');
  return `(${inner})`;
}

export function abbreviateVenue(venue: string): string {
  return venue
    .replace(/\bJournal of\b/gi, 'J.')
    .replace(/\bProceedings of the\b/gi, 'Proc.')
    .replace(/\bInternational\b/gi, 'Int.')
    .replace(/\bConference\b/gi, 'Conf.')
    .replace(/\bTransactions on\b/gi, 'Trans.')
    .replace(/\bAssociation\b/gi, 'Assoc.');
}

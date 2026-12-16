// A link is a set of distinct papers with both labels. Never infer a citation,
// influence, similar findings, or a shared identity from a matching name.
import type { DocRecord } from './bridge';
import { creatorName, creatorsOf } from './csl_item';
import type { Evidence } from './research_project';

export const TOPIC_FIELDS = {
  tags: 'Tags', titles: 'Title words', authors: 'Authors', claims: 'Project claims',
};
export type TopicField = keyof typeof TOPIC_FIELDS;
export interface TopicView {
  field: TopicField;
  centre?: string;
  other?: string;
  minimum?: number;
  offset?: number;
}

export interface TopicNode {
  key: string;
  label: string;
  papers: string[];
  withOther: number;
}

export interface TopicIndex {
  nodes: Map<string, TopicNode>;
  sorted: TopicNode[];
  byPaper: Map<string, string[]>;
  represented: number;
}
export interface SharedTopic {
  node: TopicNode;
  shared: number;
}

const OMIT = new Set(('a an and are as at be been being by can did do does for from had has have how if in into is it its may of on or our ' +
  'over that the their them these this those through to under use using was we were what when where which who why with without via ' +
  'study studies research evidence analysis approach results based paper papers case effect effects review reviews').split(' '));

function clean(text: string): string {
  return text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

export function topicKey(value: string): string {
  return clean(value).toLowerCase();
}

function labelsFor(doc: DocRecord, field: TopicField, claims?: string[]): string[] {
  switch (field) {
    case 'tags':
      return doc.tags.filter((tag) => typeof tag === 'string');
    case 'claims':
      return claims ?? [];
    case 'titles':
      return (doc.title.match(/\p{L}[\p{L}\p{M}\p{N}]*/gu) ?? []).filter((word) => {
        const counted = word.length >= 3 || /^[A-Z]{2}$/.test(word) || /\p{Script=Han}/u.test(word);
        return counted && !OMIT.has(topicKey(word));
      });
    case 'authors': {
      const creators = creatorsOf(doc.csl);
      const structured = creators.filter(({ role }) => role === 'author').map(creatorName);
      // The display field on edited books may list the editors instead.
      const names = structured.length || creators.some(({ role }) => role === 'editor')
        ? structured : (doc.authors_display || '').split(';');
      return names.filter((s) => !/^(unknown( author)?|anonymous|et al\.?|n\/a)$/i.test(s.trim()));
    }
  }
}

function inputs(evidence: Evidence[], field: TopicField) {
  const claims = new Map<string, string[]>();
  if (field === 'claims') {
    for (const e of evidence) {
      if (!e.claim.trim()) continue;
      const rows = claims.get(e.docId) ?? [];
      rows.push(e.claim);
      claims.set(e.docId, rows);
    }
  }
  return claims;
}

function add(index: TopicIndex, doc: DocRecord, field: TopicField, claims?: string[]) {
  if (index.byPaper.has(doc.id)) return;
  const paper = new Set<string>();
  for (const value of labelsFor(doc, field, claims)) {
    const label = clean(value);
    const key = label.toLowerCase();
    if (!key || paper.has(key)) continue;
    paper.add(key);
    const node: TopicNode = index.nodes.get(key) ?? { key, label, papers: [], withOther: 0 };
    node.papers.push(doc.id);
    index.nodes.set(key, node);
  }
  if (paper.size) index.represented++;
  if (paper.size > 1) for (const key of paper) index.nodes.get(key)!.withOther++;
  index.byPaper.set(doc.id, [...paper]);
}

const byKey = (a: TopicNode, b: TopicNode) => a.key < b.key ? -1 : a.key === b.key ? 0 : 1;

/** Index individual occurrences. Never build a square matrix for all terms.
 * Let the UI yield on large collections and stop if the user changed views. */
export async function indexTopics(
  docs: readonly DocRecord[], field: TopicField, evidence: Evidence[],
  keepGoing: () => Promise<boolean> = async () => true,
): Promise<TopicIndex | null> {
  const index: TopicIndex = { nodes: new Map(), sorted: [], byPaper: new Map(), represented: 0 };
  const byPaper = inputs(evidence, field);
  for (let i = 0; i < docs.length; i++) {
    if (i && i % 2000 === 0 && !await keepGoing()) return null;
    add(index, docs[i], field, byPaper.get(docs[i].id));
  }
  index.sorted = [...index.nodes.values()].sort((a, b) =>
    b.papers.length - a.papers.length || b.withOther - a.withOther || byKey(a, b));
  return index;
}

export function neighbourhood(index: TopicIndex, centre: TopicNode, minimum = 1): SharedTopic[] {
  const counts = new Map<string, number>();
  for (const id of centre.papers) {
    for (const key of index.byPaper.get(id) ?? []) {
      if (key !== centre.key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const related = [...counts].filter(([, count]) => count >= minimum)
    .map(([key, shared]) => ({ node: index.nodes.get(key)!, shared }));
  return related.sort((a, b) => b.shared - a.shared
    || b.node.papers.length - a.node.papers.length || byKey(a.node, b.node));
}

export function overlappingIds(index: TopicIndex, centre: TopicNode, other?: TopicNode): string[] {
  return other ? centre.papers.filter((id) => index.byPaper.get(id)?.includes(other.key)) : centre.papers;
}

/** Suitable for ranking by the size of the intersection relative to the union. */
export function overlapPercent(centre: TopicNode, neighbour: SharedTopic): string {
  const union = centre.papers.length + neighbour.node.papers.length - neighbour.shared;
  if (!union || neighbour.shared < 1) return '0%';
  const pct = (100 * neighbour.shared) / union;
  if (pct < 0.1) return '<0.1%';
  if (pct > 99.9 && pct < 100) return '>99.9%';
  return `${Number(pct.toFixed(1))}%`;
}

// Neutralise formulas even if the data is pasted into an external spreadsheet.
function safe(value: string) {
  return /^[\s\uFEFF]*[=+\-@]/u.test(value) ? "'" + value : value;
}

export function topicTable(centre: TopicNode, neighbours: SharedTopic[]): string[][] {
  return [
    ['Starting label', 'Related label', 'Starting papers', 'Related papers', 'Shared papers', 'Shared / union'],
    ...neighbours.map((n) => [safe(centre.label), safe(n.node.label), String(centre.papers.length),
      String(n.node.papers.length), String(n.shared), overlapPercent(centre, n)]),
  ];
}

// Expedition uses the last desktop run. Catalog rows can be reordered or removed
// while a run is in flight, so only the run's doc_order can identify its members.
import type { DocRecord, ExpeditionDto } from './bridge';
import type { AutoTagRuleState } from './settings';
import type { DocumentMetadataPanelState } from './qiqqa_widgets';

export interface QiqqaExpeditionState {
  numThemes: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  collapsedTopics: Record<number, boolean>;
  expandedMoreTopics: Record<number, boolean>;
  selectedDocId: string;
  metaPanel: DocumentMetadataPanelState;
  request: number;
  busy?: 'preview' | 'update';
}

export function createDefaultQiqqaExpeditionState(firstDocId: string): QiqqaExpeditionState {
  return {
    numThemes: 6,
    leftCollapsed: false,
    rightCollapsed: false,
    collapsedTopics: {},
    expandedMoreTopics: {},
    selectedDocId: firstDocId,
    request: 0,
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

/** A new request or a library switch (including A → B → A) invalidates previous callbacks. */
export function beginExpedition(owner: { activeLibraryId: string; expeditionState: QiqqaExpeditionState }) {
  const { activeLibraryId, expeditionState } = owner;
  const request = ++expeditionState.request;
  return () => owner.activeLibraryId === activeLibraryId && owner.expeditionState === expeditionState &&
    expeditionState.request === request;
}

/** Adapt the snapshot to consumers that take positions in today's catalog. */
export function catalogThemes(run: ExpeditionDto | null, docs: readonly Pick<DocRecord, 'id'>[]) {
  if (!run) return undefined;
  const byId = new Map<string, number>();
  docs.forEach(({ id }, index) => byId.set(id, byId.has(id) ? -1 : index));
  return run.themes.map(theme => {
    const indices = new Set<number>();
    for (const ordinal of theme.doc_indices) {
      const id = run.doc_order[ordinal];
      const current = id ? byId.get(id) : undefined;
      if (current !== undefined && current >= 0) indices.add(current);
    }
    return { ...theme, doc_indices: [...indices] };
  });
}

/** Reader, the theme index and Brainstorm must name the same group alike. */
export function expeditionTitle(theme: ExpeditionDto['themes'][number], index: number): string {
  return theme.label.trim() || theme.top_terms.slice(0, 5).map(([term]) => term).join(', ') || `Theme ${index + 1}`;
}

export function expeditionLinks(themes: ExpeditionDto['themes'], selected: number) {
  const memberships: number[] = [];
  const shared = new Map<number, number[]>();
  themes.forEach((theme, index) => {
    if (!theme.doc_indices.includes(selected)) return;
    memberships.push(index);
    for (const other of theme.doc_indices) {
      if (other === selected) continue;
      const indices = shared.get(other) ?? [];
      indices.push(index);
      shared.set(other, indices);
    }
  });
  return { memberships, related: [...shared].sort(([, a], [, b]) => b.length - a.length) };
}

/** Rust compares ignored terms to lowercased candidates, then gives preferred
 * matches priority. Resolve conflicts before sending so ignore always wins. */
export function normalizeAutoTagRules(rules: AutoTagRuleState): AutoTagRuleState {
  const blocked = new Set(rules.blacklist.map(term => term.trim().toLowerCase()).filter(Boolean));
  const preferred = new Map<string, string>();
  for (const raw of rules.whitelist) {
    const term = raw.trim();
    const key = term.toLowerCase();
    // Preserve the entered capitalization of preferred tags such as "ESG".
    if (key && !blocked.has(key) && !preferred.has(key)) preferred.set(key, term);
  }
  return { whitelist: [...preferred.values()], blacklist: [...blocked] };
}

/** The desktop command also accepts rules set earlier in this session. */
export function expeditionPayload(libraryId: string, numThemes: number, rules: AutoTagRuleState, persistTags: boolean) {
  return { libraryId, numThemes, ...normalizeAutoTagRules(rules), persistTags };
}

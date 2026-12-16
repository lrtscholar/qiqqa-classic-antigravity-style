// A research project belongs to one library. A source reference is always a document id,
// never a mutable citekey. Save a small title snapshot so removed sources stay legible.
import { asRecord, isLocalStoreLocked, loadLocalJson, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { isFieldbook, type Fieldbook } from './discovery_records';
import { newId } from './new_id';
import { moveBindings, moveCaptures } from './writing_ranges';

export type ResearchSection = 'overview' | 'papers' | 'across' | 'atlas' | 'evidence' | 'ideas' | 'writing' | 'practice' | 'brief';
export type Stance = 'supports' | 'challenges' | 'context' | 'method';
export const STANCES: Record<Stance, string> = {
  supports: 'Supports', challenges: 'Challenges', context: 'Context', method: 'Method',
};
export type Source = { docId: string; text: string; page?: number; pdfId?: string; kind: string };
export interface Evidence extends Source {
  /** Keep the locator meaningful even when a linked book is unavailable. */
  locator?: 'page' | 'chapter';
  /** A printed page beyond this file's measured length stays text after reload. */
  pdfPageCount?: number;
  /** Likewise for a chapter outside the loaded EPUB spine. */
  epubChapterCount?: number;
  id: string;
  title: string;
  claim: string;
  interpretation: string;
  stance: Stance;
  checked: boolean;
  createdAt: string;
}

export interface Idea {
  id: string;
  text: string;
  prompt: string;
  paperIds: string[];
  nextStep: string;
  stage: 'open' | 'testing' | 'parked';
  createdAt: string;
}

export type RecallRating = 'again' | 'partial' | 'recalled';
export interface RecallReview {
  evidenceId: string;
  answer: string;
  rating: RecallRating;
  reviewedAt: string;
  attempts: number;
}

export const BRIEF_FIELDS = ['context', 'comparison', 'synthesis', 'limits', 'nextStep'] as const;
export type BriefField = typeof BRIEF_FIELDS[number];
export type ProjectBrief = Record<BriefField, string> & {
  mode: 'research' | 'decision';
  /** Evidence identities, never mutable source titles, array positions or citation keys. */
  links?: Partial<Record<BriefField, string[]>>;
};

/** Older projects have no brief. Reading them should never invent an assessment. */
export function emptyBrief(): ProjectBrief {
  return { mode: 'research', context: '', comparison: '', synthesis: '', limits: '', nextStep: '' };
}

export interface ResearchProject {
  id: string;
  title: string;
  question: string;
  archived: boolean;
  paperIds: string[];
  evidence: Evidence[];
  ideas: Idea[];
  reviews: RecallReview[];
  brief?: ProjectBrief;
  fieldbook?: Fieldbook;
  draft: string;
  /** Literal passages travel with the text in the same project revision. */
  draftBindings?: import('./writing_ranges').CitationBinding[];
  draftCaptured?: import('./writing_ranges').TextRange[];
  wordTarget: number;
  updatedAt: string;
}

export interface ResearchLibrary {
  libraryId: string;
  activeId: string;
  projects: ResearchProject[];
}

export interface ResearchData {
  version: 1;
  revision?: string;
  libraries: ResearchLibrary[];
}

export interface ResearchLayout {
  home: boolean;
  accent: 'spruce' | 'blue' | 'plum' | 'clay' | 'ocean';
  navigation: 'tabs' | 'sidebar';
  typeSize: 'standard' | 'large';
  compact: boolean;
  layout: 'balanced' | 'reading' | 'focus';
  showTasks: boolean;
  showChart: boolean;
}

export const PROJECTS_KEY = 'folio_research_projects_v1';
const LAYOUT_KEY = 'folio_research_layout_v1';
export const DEFAULT_RESEARCH_LAYOUT: ResearchLayout = {
  home: false, accent: 'spruce', layout: 'balanced', navigation: 'tabs', typeSize: 'standard', compact: false,
  showTasks: true, showChart: true,
};

export function loadResearchLayout(): ResearchLayout {
  return loadLocalJson(LAYOUT_KEY, 'the Research Studio layout', (value) => {
    const obj = asRecord(value);
    if (!obj) return null;
    const { accent, layout } = obj;
    return {
      home: obj.home === true,
      accent: accent === 'blue' || accent === 'plum' || accent === 'clay' || accent === 'ocean' ? accent : 'spruce',
      navigation: obj.navigation === 'sidebar' ? 'sidebar' : 'tabs',
      typeSize: obj.typeSize === 'large' ? 'large' : 'standard',
      compact: obj.compact === true,
      layout: layout === 'reading' || layout === 'focus' ? layout : 'balanced',
      showTasks: obj.showTasks !== false,
      showChart: obj.showChart !== false,
    };
  }, () => ({ ...DEFAULT_RESEARCH_LAYOUT }));
}

export function saveResearchLayout(layout: ResearchLayout): boolean {
  return saveLocalJson(LAYOUT_KEY, layout, 'the Research Studio layout');
}

export function createResearchProject(title: string, question = '', id = newId('project')): ResearchProject {
  return {
    id, title: title.trim(), question: question.trim(), archived: false, paperIds: [],
    evidence: [], ideas: [], reviews: [], draft: '', wordTarget: 1500, updatedAt: '',
  };
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function isId(value: unknown): value is string {
  return isText(value) && !!value.trim();
}

function uniqueIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isId) && new Set(value).size === value.length;
}

function isEvidence(input: unknown): input is Evidence {
  const e = asRecord(input);
  return !!e && isId(e.id) && isId(e.docId) && isText(e.title) && isId(e.kind) && isId(e.text)
    && isText(e.claim) && isText(e.interpretation) && isText(e.createdAt)
    && (e.locator === undefined || e.locator === 'page' || e.locator === 'chapter')
    && (e.pdfId === undefined || isId(e.pdfId))
    && (e.pdfPageCount === undefined || (typeof e.pdfPageCount === 'number' && Number.isSafeInteger(e.pdfPageCount) && e.pdfPageCount > 0))
    && (e.epubChapterCount === undefined || (typeof e.epubChapterCount === 'number' && Number.isSafeInteger(e.epubChapterCount) && e.epubChapterCount > 0))
    && isText(e.stance) && Object.hasOwn(STANCES, e.stance) && typeof e.checked === 'boolean'
    && (e.page === undefined || (typeof e.page === 'number' && Number.isSafeInteger(e.page) && e.page > 0));
}

function isIdea(input: unknown): input is Idea {
  const i = asRecord(input);
  return !!i && isId(i.id) && isId(i.text) && isText(i.prompt) && isText(i.nextStep) && isText(i.createdAt)
    && uniqueIds(i.paperIds) && (i.stage === 'open' || i.stage === 'testing' || i.stage === 'parked');
}

function isReview(input: unknown): input is RecallReview {
  const r = asRecord(input);
  return !!r && isId(r.evidenceId) && isText(r.answer) && isText(r.reviewedAt)
    && (r.rating === 'again' || r.rating === 'partial' || r.rating === 'recalled')
    && typeof r.attempts === 'number' && Number.isSafeInteger(r.attempts) && r.attempts > 0;
}

function isProject(input: unknown): input is ResearchProject {
  const p = asRecord(input);
  if (p && p.fieldbook !== undefined && !isFieldbook(p.fieldbook)) return false;
  if (p && p.brief !== undefined) {
    const b = asRecord(p.brief);
    if (!b || (b.mode !== 'research' && b.mode !== 'decision') || !BRIEF_FIELDS.every((k) => isText(b[k]))) return false;
    if (b.links !== undefined) {
      const links = asRecord(b.links);
      if (!links || !Object.entries(links).every(([key, ids]) => BRIEF_FIELDS.some((field) => field === key) && uniqueIds(ids))) return false;
    }
  }
  if (!p || !isId(p.id) || !isId(p.title) || !isText(p.question) || !isText(p.updatedAt)
    || !isText(p.draft) || typeof p.archived !== 'boolean' || !uniqueIds(p.paperIds)
    || typeof p.wordTarget !== 'number' || !Number.isInteger(p.wordTarget) || p.wordTarget < 1 || p.wordTarget > 1_000_000
    || !Array.isArray(p.evidence) || !p.evidence.every(isEvidence)
    || !Array.isArray(p.ideas) || !p.ideas.every(isIdea)
    || !Array.isArray(p.reviews) || !p.reviews.every(isReview)) return false;
  return uniqueIds(p.evidence.map((e) => e.id)) && uniqueIds(p.ideas.map((i) => i.id))
    && uniqueIds(p.reviews.map((r) => r.evidenceId));
}

function isLibrary(input: unknown): input is ResearchLibrary {
  const lib = asRecord(input);
  return !!lib && isId(lib.libraryId) && isId(lib.activeId) && Array.isArray(lib.projects)
    && lib.projects.every(isProject) && uniqueIds(lib.projects.map((p) => p.id))
    && lib.projects.some((p) => p.id === lib.activeId && !p.archived);
}

export function parseResearchData(input: unknown): ResearchData | null {
  const data = asRecord(input);
  if (data?.version !== 1 || !Array.isArray(data.libraries) || !data.libraries.every(isLibrary)
    || !uniqueIds(data.libraries.map((lib) => lib.libraryId))) return null;
  return { version: 1, libraries: data.libraries };
}

// A new, unsaved inbox is usable. A failed read must never authorize a write
// or a handoff of the default inbox in place of someone's saved project.
function loadProjects(): ResearchData | null {
  const what = 'Research Studio projects';
  const raw = readLocal(PROJECTS_KEY, undefined, what);
  if (raw === null) return isLocalStoreLocked(PROJECTS_KEY) ? null : { version: 1, libraries: [] };
  try {
    const data = parseResearchData(JSON.parse(raw));
    if (data) return data;
  } catch { /* Save a recovery copy of unreadable JSON below. */ }
  preserveUnreadable(PROJECTS_KEY, what);
  return null;
}

export function researchLibrary(libraryId: string, data = loadProjects()): ResearchLibrary {
  return data?.libraries.find((lib) => lib.libraryId === libraryId) ?? {
    libraryId, activeId: 'inbox', projects: [createResearchProject('My research', '', 'inbox')],
  };
}

export function activeProject(library: ResearchLibrary): ResearchProject {
  return library.projects.find((p) => p.id === library.activeId)!;
}

/** Review may be open while someone edits the project elsewhere. A new
 * snapshot may include those edits, but removing a saved library must never
 * substitute the default project, even though both can have the id 'inbox'. */
export function verifiedLibrary(libraryId: string, shown: ResearchProject): ResearchLibrary | null {
  const data = loadProjects();
  if (!data) return null;
  const stored = data.libraries.find((lib) => lib.libraryId === libraryId);
  if (stored) return stored;
  const fresh = researchLibrary(libraryId, data);
  return sameProjectVersion(activeProject(fresh), shown) ? fresh : null;
}

export function verifiedProject(libraryId: string, shown: ResearchProject): ResearchProject | null {
  const lib = verifiedLibrary(libraryId, shown);
  return lib && activeProject(lib);
}

export function sameProjectVersion(saved: ResearchProject, expected: ResearchProject): boolean {
  if (saved.id !== expected.id || saved.updatedAt !== expected.updatedAt) return false;
  // Saving an empty optional field removes it from JSON. Adding the same
  // field back can change property order without changing the project.
  const keys = Object.keys({ ...saved, ...expected }) as (keyof ResearchProject)[];
  return keys.every((key) => JSON.stringify(saved[key]) === JSON.stringify(expected[key]));
}

/** A different tab can choose another active project without changing
 * this draft. Require the exact saved project version, even when inactive. */
export function savedProjectMatches(libraryId: string, expected: ResearchProject): boolean {
  const saved = loadProjects()?.libraries.find((l) => l.libraryId === libraryId)?.projects.find((p) => p.id === expected.id);
  return !!saved && !saved.archived && sameProjectVersion(saved, expected);
}

function saveLibrary(data: ResearchData, library: ResearchLibrary): boolean {
  const libraries = data.libraries.filter((l) => l.libraryId !== library.libraryId);
  libraries.push(library);
  if (!isLibrary(library)) {
    reportLocalStoreProblem('Could not save this research project. Check the project title, sources and word target.');
    return false;
  }
  return saveLocalJson(PROJECTS_KEY, { version: 1, revision: newId('rev'), libraries }, 'your Research Studio projects');
}

export function addProject(libraryId: string, project: ResearchProject): boolean {
  const data = loadProjects();
  if (!data) return false;
  const lib = researchLibrary(libraryId, data);
  lib.projects.push({ ...project, updatedAt: new Date().toISOString() });
  lib.activeId = project.id;
  return saveLibrary(data, lib);
}

/** Archive only changes visibility. Selecting a project also restores it from the archive. */
export function selectProject(libraryId: string, projectId: string, archive = false): boolean {
  const data = loadProjects();
  if (!data) return false;
  const lib = researchLibrary(libraryId, data);
  const target = lib.projects.find((p) => p.id === projectId);
  if (!target) return false;
  target.archived = archive;
  const active = archive ? lib.projects.find((p) => !p.archived) : target;
  if (!active) {
    reportLocalStoreProblem('Keep one active project. Create another before archiving this one.');
    return false;
  }
  lib.activeId = active.id;
  return saveLibrary(data, lib);
}

export type ProjectPatch = Partial<Omit<ResearchProject, 'id' | 'updatedAt' | 'archived'>>;
export type ProjectResult = { ok: true; project: ResearchProject } | { ok: false; conflict: boolean };

/** Re-read before changing fields. A stale evidence pane can coexist with a newer draft,
 * but two edits to the same draft must never silently replace one another. */
export function patchProject(libraryId: string, base: ResearchProject, patch: ProjectPatch): ProjectResult {
  const data = loadProjects();
  if (!data) return { ok: false, conflict: false };
  const lib = researchLibrary(libraryId, data);
  if (!data.libraries.includes(lib) && JSON.stringify(base) !== JSON.stringify(activeProject(lib))) {
    return { ok: false, conflict: true };
  }
  const current = lib.projects.find((p) => p.id === base.id);
  if (typeof patch.draft === 'string' && !('draftCaptured' in patch) && base.draftCaptured) {
    patch = { ...patch, draftCaptured: moveCaptures(base.draft, patch.draft, base.draftCaptured) };
  }
  if (typeof patch.draft === 'string' && !('draftBindings' in patch) && base.draftBindings) {
    patch = { ...patch, draftBindings: moveBindings(base.draft, patch.draft, base.draftBindings) };
  }
  if (current && 'draft' in patch && JSON.stringify(current.draftCaptured) !== JSON.stringify(base.draftCaptured) &&
      JSON.stringify(current.draftCaptured) !== JSON.stringify(patch.draftCaptured)) {
    reportLocalStoreProblem('Draft source information changed in another window. Reopen Writing to review it.');
    return { ok: false, conflict: true };
  }
  // Paper membership is a set of independent choices. Apply only the
  // additions and removals this editor made to the newest saved set.
  if (current && patch.paperIds && uniqueIds(patch.paperIds)) {
    const before = new Set(base.paperIds);
    const wanted = new Set(patch.paperIds);
    const next = new Set(current.paperIds);
    for (const id of before) if (!wanted.has(id)) next.delete(id);
    for (const id of wanted) if (!before.has(id)) next.add(id);
    patch = { ...patch, paperIds: [...next] };
  }
  const fields = Object.keys(patch) as (keyof ProjectPatch)[];
  if (!current || current.archived || linksChanged(base, current, patch.brief) ||
    (patch.reviews && !patch.evidence && (lib.activeId !== base.id || ratedPassageChanged(base, current, patch.reviews))) ||
    fields.some((key) => key !== 'paperIds' &&
    JSON.stringify(current[key]) !== JSON.stringify(base[key]) && JSON.stringify(current[key]) !== JSON.stringify(patch[key]))) {
    reportLocalStoreProblem('This project changed in another window. Reopen the project to see the saved version.');
    return { ok: false, conflict: true };
  }
  Object.assign(current, patch, { updatedAt: new Date().toISOString() });
  if (!saveLibrary(data, lib)) return { ok: false, conflict: false };
  return { ok: true, project: current };
}

// Editing a previously unpracticed passage leaves both review arrays empty.
// Check each new or changed rating against the entry shown before the lock.
function ratedPassageChanged(base: ResearchProject, current: ResearchProject, reviews: RecallReview[]) {
  const previous = new Map(base.reviews.map((r) => [r.evidenceId, r]));
  const rated = new Set<string>();
  for (const review of reviews) {
    if (JSON.stringify(previous.get(review.evidenceId)) !== JSON.stringify(review)) rated.add(review.evidenceId);
  }
  return entriesChanged(base, current, rated);
}

/** A new link attaches the exact entry a researcher inspected. Another
 * window may have replaced or removed that entry while the picker was open. */
function linksChanged(base: ResearchProject, current: ResearchProject, brief?: ProjectBrief) {
  if (!brief?.links) return false;
  const added = new Set<string>();
  for (const key of BRIEF_FIELDS) {
    const before = new Set(base.brief?.links?.[key]);
    for (const id of brief.links[key] ?? []) if (!before.has(id)) added.add(id);
  }
  return entriesChanged(base, current, added);
}

function entriesChanged(base: ResearchProject, current: ResearchProject, ids: Set<string>) {
  if (!ids.size) return false;
  const saved = new Map(current.evidence.map((entry) => [entry.id, entry]));
  for (const entry of base.evidence) {
    if (!ids.delete(entry.id)) continue;
    if (JSON.stringify(entry) !== JSON.stringify(saved.get(entry.id))) return true;
  }
  return ids.size !== 0;
}

export function projectPapers(paperIds: string[], ids: string[], include: boolean): string[] {
  const next = new Set(paperIds);
  for (const id of ids) {
    if (include) next.add(id);
    else next.delete(id);
  }
  return [...next];
}

export function saveEvidencePatch(project: ResearchProject, entry: Evidence, rechecked = false): ProjectPatch {
  const existing = project.evidence.find((e) => e.id === entry.id);
  const revised = existing && (existing.docId !== entry.docId || existing.text !== entry.text ||
    existing.page !== entry.page || existing.pdfId !== entry.pdfId || (entry.page && (existing.locator ?? 'page') !== (entry.locator ?? 'page')));
  if (revised && !rechecked && entry.checked) entry = { ...entry, checked: false };
  const evidence = existing ? project.evidence.map((e) => e.id === entry.id ? entry : e) : [entry, ...project.evidence];
  const patch: ProjectPatch = { evidence };
  if (!existing) patch.paperIds = projectPapers(project.paperIds, [entry.docId], true);
  if (existing && (revised || existing.claim !== entry.claim || existing.interpretation !== entry.interpretation
    || existing.stance !== entry.stance)) {
    patch.reviews = project.reviews.filter((r) => r.evidenceId !== entry.id);
  }
  return patch;
}

export function sourceLocator(page?: number, chapter = false): string {
  return page ? `${chapter ? 'ch.' : 'p.'} ${page}` : '';
}

/** Only send verbatim text to the reader's exact-match highlighter. */
export function verbatimText(source: Source): string | undefined {
  return /^(?:sample · )?(?:direct quote|highlight|box excerpt)$/i.test(source.kind) ? source.text : undefined;
}

export function groupEvidence(evidence: Evidence[]): Map<string, Evidence[]> {
  const groups = new Map<string, Evidence[]>();
  for (const entry of evidence) {
    const key = entry.claim.trim();
    const items = groups.get(key) ?? [];
    items.push(entry);
    groups.set(key, items);
  }
  return groups;
}

export function uniqueSourceCount(evidence: Evidence[]): number {
  return new Set(evidence.map((e) => e.docId)).size;
}

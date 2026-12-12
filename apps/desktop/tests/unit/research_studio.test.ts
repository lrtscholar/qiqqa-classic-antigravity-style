import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import {
  activeProject, addProject, createResearchProject, DEFAULT_RESEARCH_LAYOUT, groupEvidence, loadResearchLayout,
  parseResearchData, patchProject, projectPapers, PROJECTS_KEY, researchLibrary, saveEvidencePatch,
  sameProjectVersion, saveResearchLayout, selectProject, uniqueSourceCount, verifiedLibrary, verifiedProject, verbatimText, type Evidence,
} from '../../src/research_project.ts';
import { recallAnswer, recallQuestion, recallQueue, rateRecall } from '../../src/research_recall.ts';
import { deliverSelection, selectionSources, sourceLink, type Studio, type VerifyDraft } from '../../src/research_shared.ts';
import { verifyBriefPreview } from '../../src/research_brief.ts';
import { claimQuestions, evidenceNote, evidenceRows, filterEvidence } from '../../src/research_evidence.ts';
import { ideaPrompt } from '../../src/research_ideas.ts';
import { renameProjectCitations, unambiguousChanges, updateDraftKeys } from '../../src/research_renames.ts';
import { rewriteCitekeyAcrossPayloads } from '../../src/research_bus_core.ts';
import { clearDraft, keepDraft, pendingCount, pendingDraft } from '../../src/research_recovery.ts';
import {
  BROWSER_CATALOG_KEY, browserCatalogUrl, browserDirectory, catalogKey, changeBrowserDirectory, parseBrowserDirectory, selectBrowserCatalog,
} from '../../src/browser_catalog.ts';

const first = 'lib-a';
const second = 'lib-b';
const current = (library = first) => activeProject(researchLibrary(library));
const memory = new Map<string, string>();
let failWrite = false;
let failRead = false;

beforeEach(() => {
  memory.clear();
  resetLocalStoreForTests();
  failRead = failWrite = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(key: string) {
      if (failRead) throw new Error('Denied');
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (failWrite) throw new Error('Full');
      memory.set(key, value);
    },
    removeItem(key: string) { memory.delete(key); },
  } });
});

const doc = { id: 'source(1)', doc_kind: 'epub_reflow', citekey: 'Keys2019', title: 'A [book]' } as DocRecord;
const evidence: Evidence = {
  id: 'e1', text: 'Line 1\nLine 2', docId: doc.id, title: doc.title, page: 3, locator: 'chapter',
  kind: 'Highlight', checked: false, stance: 'supports', claim: 'A claim', interpretation: 'A limitation', createdAt: '',
};

test('a new studio is empty, library-local and never writes on initial render', () => {
  assert.equal(current().title, 'My research');
  assert.deepEqual(current().paperIds, []);
  assert.equal(memory.size, 0);
  const clean = createResearchProject('  Working paper  ', '  How?  ');
  assert.equal(addProject(first, clean), true);
  assert.equal(current().title, 'Working paper');
  assert.equal(current(second).id, 'inbox');
  assert.equal(selectProject(first, clean.id, true), true);
  assert.equal(current().id, 'inbox');
  assert.equal(selectProject(first, 'inbox', true), false);
  assert.equal(selectProject(second, clean.id), false);
  assert.equal(selectProject(first, clean.id), true);
  assert.equal(current().question, 'How?');
  assert.equal(addProject(first, clean), false);
  assert.equal(researchLibrary(first).projects.length, 2);
  assert.equal(selectProject(first, 'unknown'), false);
});

test('a stale form may change separate fields, but two windows cannot silently replace the same draft', () => {
  const base = current();
  assert.equal(patchProject(first, base, { draft: 'A', wordTarget: 50 }).ok, true);
  assert.equal(patchProject(first, base, { paperIds: [doc.id] }).ok, true);
  assert.deepEqual(patchProject(first, base, { draft: 'B' }), { ok: false, conflict: true });
  assert.equal(patchProject(first, base, { draft: 'A' }).ok, true);
  assert.deepEqual(current().paperIds, [doc.id]);
  assert.equal(current().wordTarget, 50);
  assert.equal(current().draft, 'A');
  assert.equal(current(second).draft, '');
  assert.equal(patchProject(first, current(), { wordTarget: 0 }).ok, false);
  assert.equal(patchProject(first, current(), { wordTarget: 1_000_001 }).ok, false);
  assert.equal(patchProject(first, current(), { paperIds: ['x', 'x'] }).ok, false);
  assert.equal(current().draft, 'A');
  assert.deepEqual(projectPapers(['x', 'y'], ['y', 'z', 'z'], true), ['x', 'y', 'z']);
  assert.deepEqual(projectPapers(['x', 'y'], ['y', 'z'], false), ['x']);
});

test('a peer switch keeps a form write in its own project and the active choice in the peer project', () => {
  const blank = current();
  assert.equal(verifiedLibrary(first, blank)?.activeId, 'inbox');
  assert.equal(patchProject(first, blank, { evidence: [evidence], title: 'Alpha' }).ok, true);
  const shown = current();
  const beta = createResearchProject('Beta', '', 'other');
  assert.ok(addProject(first, beta));
  const active = current();
  const result = patchProject(first, shown, { evidence: [{ ...evidence, checked: true }] });
  assert.ok(result.ok);
  assert.equal(result.project.title, 'Alpha');
  assert.equal(result.project.evidence[0].checked, true);
  const latest = verifiedLibrary(first, result.project)!;
  assert.equal(latest.activeId, active.id);
  assert.deepEqual(activeProject(latest), active);
  assert.equal(sameProjectVersion(active, result.project), false);
  assert.deepEqual(verifiedProject(first, shown), active);
  memory.delete(PROJECTS_KEY);
  assert.equal(verifiedLibrary(first, result.project), null);
  failRead = true;
  assert.equal(verifiedLibrary(first, blank), null);
});

test('project checks distinguish edits at the same timestamp, allowing reordered optional fields', () => {
  const shown = { ...current(), evidence: [evidence] };
  const { title, ...rest } = structuredClone(shown);
  assert.ok(sameProjectVersion(shown, { ...rest, title, brief: undefined }));
  assert.equal(sameProjectVersion(shown, { ...shown, evidence: [{ ...evidence, checked: true }] }), false);
  assert.equal(sameProjectVersion(shown, { ...shown, id: second }), false);
  assert.equal(sameProjectVersion(shown, { ...shown, updatedAt: 'later' }), false);
});

test('a queued rating cannot follow a revised, removed or reassigned passage with an unchanged review list', () => {
  const checked = { ...evidence, checked: true };
  assert.ok(patchProject(first, current(), { evidence: [checked] }).ok);
  const shown = current();
  const reviews = rateRecall(shown.reviews, checked.id, 'recalled', 'Answer to the original');
  for (const entries of [
    [{ ...checked, text: 'Corrected passage' }], [{ ...checked, page: 4 }], [{ ...checked, docId: 'another' }],
    [{ ...checked, checked: false }], [{ ...checked, interpretation: 'Corrected response' }], [],
  ]) {
    assert.ok(patchProject(first, current(), { evidence: entries }).ok);
    const before = memory.get(PROJECTS_KEY);
    assert.deepEqual(patchProject(first, shown, { reviews }), { ok: false, conflict: true });
    assert.equal(memory.get(PROJECTS_KEY), before);
    assert.deepEqual(current().reviews, []);
  }
});

test('a rating saved first survives a stale editor, then a fresh correction clears only its own rating', () => {
  const other = { ...evidence, id: 'other' };
  assert.ok(patchProject(first, current(), {
    evidence: [evidence, other], reviews: rateRecall([], other.id, 'partial', 'Unrelated answer'),
  }).ok);
  const shown = current();
  const corrected = { ...evidence, text: 'Replacement passage' };
  const reviews = rateRecall(shown.reviews, evidence.id, 'recalled', 'Original answer');
  assert.ok(patchProject(first, shown, { reviews }).ok);
  assert.deepEqual(patchProject(first, shown, saveEvidencePatch(shown, corrected)), { ok: false, conflict: true });
  assert.deepEqual(current().reviews, reviews);
  assert.deepEqual(current().evidence[0], evidence);
  const latest = current();
  assert.ok(patchProject(first, latest, saveEvidencePatch(latest, corrected)).ok);
  assert.deepEqual(current().reviews, shown.reviews);
  assert.deepEqual(current().evidence[0], corrected);
});

test('a queued brief checks the displayed version, selection and frozen sources at the receiving writer', async () => {
  assert.ok(patchProject(first, current(), { evidence: [{ ...evidence, checked: true }] }).ok);
  const shown = current();
  let visible = true, source = true, invalidations = 0, writes = 0;
  const guard = verifyBriefPreview(async (commit) => {
    await Promise.resolve();
    return source && commit();
  }, () => visible, () => sameProjectVersion(shown, current()), () => { invalidations++; });
  const save = () => guard(() => { writes++; return true; });
  assert.ok(await save());
  const delayed = save();
  visible = false;
  assert.equal(await delayed, false);
  assert.equal(invalidations, 0, 'a new selection keeps its own preview');
  visible = true;
  assert.equal(await guard(() => false), false);
  assert.equal(invalidations, 0, 'a failed destination write can be retried');
  source = false;
  assert.equal(await save(), false);
  assert.equal(invalidations, 1);
  source = true;
  assert.ok(patchProject(first, shown, { evidence: [evidence] }).ok);
  assert.equal(await save(), false);
  assert.equal(invalidations, 2);
  assert.equal(writes, 1);
});

test('malformed projects, broken source locators and duplicate identities are never silently accepted', () => {
  const base = current();
  const data = { version: 1, libraries: [researchLibrary(first)] };
  assert.deepEqual(parseResearchData(data), data);
  for (const change of [
    { title: '' }, { draft: [] }, { wordTarget: Number.NaN }, { archived: true },
    { evidence: [{ ...evidence, stance: '__proto__' }] }, { evidence: [{ ...evidence, locator: 'para' }] },
    { evidence: [{ ...evidence, page: -1 }] }, { evidence: [evidence, evidence] },
    { ideas: [null] }, { reviews: [{ attempts: 0 }] },
  ]) {
    const lib = { ...researchLibrary(first), projects: [{ ...base, ...change }] };
    assert.equal(parseResearchData({ ...data, libraries: [lib] }), null);
  }
  assert.equal(parseResearchData({ ...data, libraries: [...data.libraries, ...data.libraries] }), null);
  const saved = '{bad-json';
  memory.set(PROJECTS_KEY, saved);
  current();
  assert.ok([...memory].some(([k, v]) => k.includes('__unreadable_') && v === saved));
});

test('a quota failure or failed read leaves the saved project intact even if the next write could succeed', () => {
  assert.ok(patchProject(first, current(), { draft: 'Only copy' }).ok);
  const before = memory.get(PROJECTS_KEY);
  failWrite = true;
  assert.deepEqual(patchProject(first, current(), { draft: 'Local changes' }), { ok: false, conflict: false });
  failWrite = false;
  failRead = true;
  assert.equal(addProject(second, createResearchProject('Two')), false);
  failRead = false;
  assert.equal(memory.get(PROJECTS_KEY), before);
  assert.equal(current().draft, 'Only copy');
});

test('the close guard is active only with pending drafts and preserves the original conflict base on retry', () => {
  const win = new EventTarget();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  const close = () => win.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  try {
    const base = current();
    assert.ok(close());
    keepDraft(first, base, { draft: 'A', wordTarget: 100 });
    keepDraft(second, current(second), { draft: 'B', wordTarget: 200 });
    keepDraft(first, { ...base, draft: 'changed elsewhere' }, { draft: 'C', wordTarget: 300 });
    assert.equal(pendingDraft(first)?.base, base);
    assert.equal(pendingDraft(first)?.patch.draft, 'C');
    assert.equal(pendingCount(), 2);
    assert.equal(close(), false);
    clearDraft(first);
    assert.equal(close(), false);
    clearDraft(second);
    assert.ok(close());
  } finally {
    clearDraft(first);
    clearDraft(second);
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('evidence links add a paper once, retain notes after unpinning, and invalidate practice only when content changes', () => {
  const project = current();
  const patch = saveEvidencePatch(project, evidence);
  Object.assign(project, patch);
  assert.deepEqual(project.paperIds, [doc.id]);
  Object.assign(project, saveEvidencePatch(project, { ...evidence, id: 'e2', stance: 'challenges' }));
  assert.deepEqual(project.paperIds, [doc.id]);
  project.paperIds = [];
  project.reviews = rateRecall([], evidence.id, 'partial', ' My answer ');
  const check = saveEvidencePatch(project, { ...evidence, checked: true });
  assert.equal(check.reviews, undefined);
  assert.equal(check.paperIds, undefined);
  for (const change of [{ text: 'Corrected' }, { claim: 'New claim' }, { page: 4 }, { interpretation: '' }]) {
    assert.deepEqual(saveEvidencePatch(project, { ...evidence, ...change }).reviews, []);
  }
  assert.equal(groupEvidence(project.evidence).size, 1);
  assert.equal(uniqueSourceCount(project.evidence), 1);
  assert.equal(verbatimText({ ...evidence, kind: 'Sample · Direct quote' }), evidence.text);
  for (const kind of ['Reading note', 'Highlight comment', 'Matrix answer', 'Box note']) {
    assert.equal(verbatimText({ ...evidence, kind }), undefined);
  }
});

test('retrieval practice puts missed entries first and never invents performance for untested evidence', () => {
  const entries = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ ...evidence, id }));
  let reviews = rateRecall([], 'a', 'recalled', ' Great ', new Date(100));
  reviews = rateRecall(reviews, 'b', 'partial', 'Nearly', new Date(120));
  reviews = rateRecall(reviews, 'c', 'again', 'No', new Date(90));
  reviews = rateRecall(reviews, 'd', 'again', '', new Date(80));
  assert.deepEqual(recallQueue(entries, reviews).map((e) => e.id), ['d', 'c', 'b', 'e', 'a']);
  assert.deepEqual(recallQueue(entries, reviews, true).map((e) => e.id), ['d', 'c', 'b']);
  reviews = rateRecall(reviews, 'd', 'recalled', ' Now ', new Date(140));
  assert.equal(reviews.length, 4);
  assert.equal(reviews[0].answer, 'Now');
  assert.equal(reviews[0].attempts, 2);
  assert.match(recallAnswer(evidence), /ch\. 3 · Source unchecked/);
  assert.match(recallQuestion({ ...evidence, claim: '' }, 'Book'), /in chapter 3/);
});

test('evidence export keeps the original passage separate and spreadsheet input inert', () => {
  const byId = new Map([[doc.id, doc]]);
  const entry = { ...evidence, claim: ' =SUM(1)', interpretation: '\t@value', text: '+Example' };
  const row = evidenceRows([entry], byId)[1];
  assert.deepEqual([row[0], row[4], row[6], row[7], row[8]], ["' =SUM(1)", 'ch. 3', "'+Example", "'\t@value", 'No']);
  const md = evidenceNote(current(), [evidence], byId);
  assert.ok(md.includes(sourceLink(doc, 3)));
  assert.ok(md.includes('A \\[book\\], ch. 3](folio://doc/source%281%29?page=3)'));
  assert.ok(md.includes('> Line 1\n> Line 2\n\nMy interpretation'));
  const missing = evidenceNote(current(), [evidence], new Map());
  assert.match(missing, /ch\. 3 \(source unavailable\)/);
  assert.doesNotMatch(missing, /folio:\/\//);
});

test('partial checks, query text and source intersect before grouping questions or preparing exports', () => {
  const byId = new Map([[doc.id, doc]]);
  const entries: Evidence[] = [
    evidence, { ...evidence, id: 'e2', docId: 'hidden', stance: 'challenges' },
    { ...evidence, id: 'e3', text: 'Unrelated' }, { ...evidence, id: 'e4', checked: true, stance: 'challenges' },
  ];
  const scope = { source: doc.id, query: ' LINE 1 ', filter: 'unchecked' };
  const filtered = filterEvidence(entries, byId, scope);
  assert.deepEqual(filtered, [evidence]);
  assert.match(claimQuestions(groupEvidence(filtered).get('A claim')!)[0], /overturn/);
  assert.equal(evidenceRows(filtered, byId).length, 2);
  assert.doesNotMatch(evidenceNote(current(), filtered, byId), /Unrelated|Challenges/);
  assert.deepEqual(filterEvidence(entries.slice(1), byId, scope), []);
  assert.deepEqual(filterEvidence(entries, byId, { ...scope, source: 'removed' }), []);
  assert.deepEqual(filterEvidence(entries, byId, { ...scope, filter: 'unassigned' }), []);
  assert.deepEqual(filterEvidence(entries, byId, { ...scope, filter: 'invalid' }), []);
});

test('a pending export checks selection identity again after verification and at the receiving lock', async () => {
  const project = current();
  let changed = false;
  let refreshes = 0;
  let releases = 0;
  let downstream: VerifyDraft | undefined;
  const linked: string[][] = [];
  const studio = {
    project, byId: new Map([[doc.id, doc]]),
    options: {
      libraryId: first, isCurrent: () => true, onToast: () => {},
      sourceVerifier: (docs: Map<string, DocRecord | undefined>) => {
        linked.push([...docs.keys()]);
        return async (commit: () => boolean) => { await Promise.resolve(); return commit(); };
      },
    },
    refresh: () => { refreshes++; },
  } as unknown as Studio;
  const target = { isConnected: true, disabled: false, getAttribute: () => null,
    setAttribute: () => {}, removeAttribute: () => {} } as unknown as HTMLButtonElement;
  const submit = () => deliverSelection(studio, [doc.id, doc.id], target, '[data-query]', () => !changed, (verify) => {
    releases++;
    downstream = verify;
  });
  const pending = submit();
  changed = true;
  await pending;
  assert.equal(releases, 0);
  changed = false;
  await submit();
  assert.deepEqual(linked, [[doc.id], [doc.id]]);
  assert.equal(releases, 1);
  assert.ok(addProject(first, createResearchProject('Beta', '', 'beta')));
  assert.equal(await downstream!(() => { releases++; return true; }), false);
  assert.equal(refreshes, 1);
  await submit();
  assert.equal(refreshes, 2);
  assert.equal(releases, 1);
});

test('a timeline selection freezes its displayed sources and stays busy until the destination settles', async () => {
  const live = { ...doc, year: 2021 };
  const byId = new Map([[doc.id, live]]);
  const studio = {
    project: current(), byId,
    options: {
      libraryId: first, isCurrent: () => true, onToast: () => {},
      sourceVerifier: (shown: Map<string, DocRecord | undefined>) => {
        assert.deepEqual([...shown.keys()], [doc.id, 'missing']);
        const versions = [...shown].map(([id, record]) => [id, record?.year] as const);
        return async (commit: () => boolean) => versions.every(([id, year]) => byId.get(id)?.year === year) && commit();
      },
    },
  } as unknown as Studio;
  const frozen = selectionSources(studio, [doc.id, doc.id, 'missing']);
  const attrs = new Map<string, string>();
  const button = {
    isConnected: true, disabled: false, getAttribute: (key: string) => attrs.get(key),
    setAttribute: (key: string, value: string) => attrs.set(key, value), removeAttribute: (key: string) => attrs.delete(key),
  } as unknown as HTMLButtonElement;
  let release!: () => void;
  const lock = new Promise<void>((resolve) => { release = resolve; });
  let queued = 0, writes = 0;
  const submit = () => deliverSelection(studio, frozen, button, '[data-view=timeline]', () => true, async (verify) => {
    queued++;
    await lock;
    await verify(() => { writes++; return true; });
  });
  const firstClick = submit();
  await Promise.resolve();
  await submit();
  assert.equal(queued, 1);
  assert.equal(attrs.get('aria-busy'), 'true');
  live.year = 2022;
  release();
  await firstClick;
  assert.equal(writes, 0);
  assert.equal(attrs.has('aria-busy'), false);
  await submit();
  assert.equal(queued, 1, 'an in-place edit before a new click still requires a chart refresh');
  live.year = 2021;
  byId.set('missing', { ...live, id: 'missing' });
  await submit();
  assert.equal(queued, 1, 'a restored paper invalidates an unavailable-source snapshot');
  byId.delete('missing');
  await submit();
  assert.equal(writes, 1);
});

test('claim and research question prompts reflect selection, including disagreement and missing independent sources', () => {
  assert.deepEqual(claimQuestions([]), []);
  assert.match(claimQuestions([evidence])[0], /overturn/);
  assert.match(claimQuestions([evidence])[1], /independent/);
  const challenge: Evidence = { ...evidence, id: 'c', docId: 'other', stance: 'challenges' };
  const questions = claimQuestions([evidence, challenge]);
  assert.equal(questions.length, 1);
  assert.match(questions[0], /supporting and challenging/);
  const secondDoc = { ...doc, id: 'next', title: 'Another source' };
  const question = ideaPrompt('synthesis', current(), doc, secondDoc);
  assert.ok(question.includes(doc.title) && question.includes(secondDoc.title));
  assert.doesNotMatch(ideaPrompt('synthesis', current(), doc, doc), /alongside/);
});

test('rename only unambiguous project citations in the same library, never quoted text, links or recovery data', () => {
  const changes = [{ docId: 'x', from: 'Old', to: 'New' }];
  const source = '[@old; @Other] and @Old. a@Old \\@Old `@Old`\n> @Old\n```\n@Old\n```\n[@Old](https://example.org/@Old)';
  const next = updateDraftKeys(source, new Map([['old', 'New']]));
  assert.ok(next.startsWith('[@New; @Other] and @New. a@Old \\@Old `@Old`'));
  assert.ok(next.includes('\n> @Old\n```\n@Old\n```'));
  assert.ok(next.endsWith('(https://example.org/@Old)'));
  const patch = { draft: source, evidence: [{ ...evidence, text: '@Old' }], question: '@Old?' };
  for (const lib of [first, second]) assert.ok(patchProject(lib, current(lib), patch).ok);
  assert.equal(renameProjectCitations(first, changes), 1);
  assert.equal(current().draft, next);
  assert.equal(current(second).draft, source);
  assert.equal(current().evidence[0].text, '@Old');
  assert.equal(current().question, '@Old?');
  const keys = [PROJECTS_KEY, PROJECTS_KEY + '__unreadable_100', 'folio_clip_stack_v1',
    'folio_qiqqa_doc_extra_v5:lib-a', 'folio_synthesis_matrix_v7:lib-b', 'folio_synthesis_matrix_v7'];
  const raw = Object.fromEntries(keys.map((key) => [key, '{"text":"@Old"}']));
  raw['folio_synthesis_matrix_v7:lib-b'] = JSON.stringify({ cells: { article: { claim: {
    value: 'One conclusion [@Old].', autoExtracted: false, citationLibraryId: second,
  } } } });
  assert.equal(rewriteCitekeyAcrossPayloads(raw, 'Old', 'New', first).total, 0);
  assert.equal(rewriteCitekeyAcrossPayloads(raw, 'Old', 'New', second).total, 1);
});

test('duplicate keys, swaps, chains and an ambiguous replacement cannot silently retarget an existing citation', () => {
  const change = { docId: 'x', from: 'Old', to: 'New' };
  const x = { id: 'x', citekey: 'Old' };
  const y = { id: 'y', citekey: 'New' };
  const next = { ...x, citekey: 'New' };
  assert.deepEqual(unambiguousChanges([x], [next], [change]), [change]);
  assert.deepEqual(unambiguousChanges([x, { ...y, citekey: 'old' }], [next], [change]), []);
  assert.deepEqual(unambiguousChanges([x], [next, y], [change]), []);
  assert.deepEqual(unambiguousChanges([x, y], [next, { ...y, citekey: 'Old' }], [change]), []);
  assert.deepEqual(unambiguousChanges([x, y], [next, { ...y, citekey: 'Third' }], [change]), []);
});

test('browser catalogs keep the original default keys and use validated IDs for named libraries', () => {
  const original = browserDirectory().libraries[0];
  const other = { ...original, id: first, title: 'Separate' };
  assert.ok(changeBrowserDirectory((dir) => { dir.libraries.push(other); return true; }));
  const dir = browserDirectory();
  assert.equal(selectBrowserCatalog('?folioLibrary=lib-a', dir.libraries), first);
  assert.equal(selectBrowserCatalog('?folioLibrary=unknown', dir.libraries), 'default');
  assert.equal(parseBrowserDirectory({ ...dir, hidden: ['default'] }), null);
  assert.equal(parseBrowserDirectory({ ...dir, libraries: [original, original] }), null);
  assert.equal(parseBrowserDirectory({ ...dir, libraries: [original, { ...other, id: '../x' }] }), null);
  assert.equal(catalogKey('data', original.id), 'data');
  assert.equal(catalogKey('data', first), 'data:lib-a');
  const url = browserCatalogUrl('https://example.org/app?mode=compact#reader', first);
  assert.equal(url, 'https://example.org/app?mode=compact&folioLibrary=lib-a&openCatalog=1');
  assert.equal(browserCatalogUrl(url, 'default'), 'https://example.org/app?mode=compact&openCatalog=1');
  const saved = memory.get(BROWSER_CATALOG_KEY);
  failWrite = true;
  assert.equal(changeBrowserDirectory((draft) => { draft.hidden = [first]; return true; }), false);
  assert.equal(memory.get(BROWSER_CATALOG_KEY), saved);
});

test('Classic Home stays the default, and invalid visual preferences fall back safely', () => {
  assert.deepEqual(loadResearchLayout(), DEFAULT_RESEARCH_LAYOUT);
  assert.equal(loadResearchLayout().home, false);
  assert.ok(saveResearchLayout({ ...DEFAULT_RESEARCH_LAYOUT, accent: 'plum', layout: 'reading', home: true }));
  assert.equal(loadResearchLayout().layout, 'reading');
  memory.set('folio_research_layout_v1', '{"accent":"url(test)","layout":"unknown","home":"yes"}');
  assert.deepEqual(loadResearchLayout(), DEFAULT_RESEARCH_LAYOUT);
});

test('membership saves preserve independent additions and deliberate removals from the rendered snapshot', () => {
  const initial = current();
  assert.ok(patchProject(first, initial, { paperIds: ['a'] }).ok);
  assert.ok(patchProject(first, initial, { paperIds: ['b'] }).ok);
  assert.deepEqual(current().paperIds, ['a', 'b']);
  const both = current();
  assert.ok(patchProject(first, both, { paperIds: ['b'] }).ok);
  assert.ok(patchProject(first, both, saveEvidencePatch(both, evidence)).ok);
  assert.deepEqual(current().paperIds, ['b', doc.id]);
  assert.equal(current().evidence[0].docId, doc.id);
  assert.ok(patchProject(first, both, { paperIds: ['a'] }).ok);
  assert.deepEqual(current().paperIds, [doc.id]);
});

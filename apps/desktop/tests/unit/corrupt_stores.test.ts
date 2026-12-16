import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { resetLocalStoreForTests, loadLocalJson, onLocalStoreProblem } from '../../src/local_store';
import { loadDiscourseClaims } from '../../src/discourse_ledger';
import { loadSynthesisMatrixState } from '../../src/synthesis_matrix';
import { loadSmartCollections } from '../../src/library_pro';
import { getResearchSyncRules } from '../../src/research_bus';
import { loadJournalAlertsState } from '../../src/journal_pool_state';
import { getSidebarLayouts } from '../../src/sidebar_layouts';
import { getSearchHistory, loadIntranetConfigs } from '../../src/synthetic_pdf';
import { loadDesk } from '../../src/submission_desk';
import { loadFocusProductivityState } from '../../src/focus_productivity';
import { loadHomeHubState } from '../../src/qiqqa_start_hub_state';
import { loadAppearanceSettings } from '../../src/theme_appearance';
import { loadDeepOcrSettings } from '../../src/deep_ocr';
import { loadOpenDiscoveryCache } from '../../src/open_discovery';
import { previousOfficeFile } from '../../src/office_state';
import { loadLabState } from '../../src/cpu_lab_state';
import { loadState as loadShelfState } from '../../src/shelf3d_state';
import { loadSuiteState } from '../../src/knowledge_state';
import { loadSplitLayouts } from '../../src/split_presets_core';
import { reloadClipStack } from '../../src/clip_stack_store';
import { loadWorkflow } from '../../src/review_workflow';

class MemoryStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

let store: MemoryStorage;
let messages: string[];
beforeEach(() => {
  resetLocalStoreForTests();
  store = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = store;
  messages = [];
  onLocalStoreProblem((m) => messages.push(m));
});

const CORRUPT = '{"truncated": [1, 2';

/** Each store: its key and a call that loads it. Corrupt text must be kept and the user told. */
const STORES: [string, string, () => unknown][] = [
  ['discourse claims', 'folio_discourse_qce_v7', () => loadDiscourseClaims([])],
  ['synthesis matrix', 'folio_synthesis_matrix_v7', () => loadSynthesisMatrixState()],
  ['smart collections', 'folio_smart_collections_v10', () => loadSmartCollections()],
  ['research bus', 'folio_research_bus_v1', () => getResearchSyncRules()],
  ['journal alerts', 'folio_journal_alerts_v10', () => loadJournalAlertsState()],
  ['sidebar layouts', 'folio_sidebar_layouts_v7', () => getSidebarLayouts()],
  ['search history', 'folio_qiqqa_search_history_v6', () => getSearchHistory()],
  ['intranet configs', 'folio_qiqqa_intranet_cfg_v6', () => loadIntranetConfigs()],
  ['submission desk', 'folio_submission_desk_v1', () => loadDesk()],
  ['focus productivity', 'folio_focus_productivity_v10', () => loadFocusProductivityState()],
  ['home hub', 'folio_home_hub_v10', () => loadHomeHubState()],
  ['appearance', 'folio_appearance_v7', () => loadAppearanceSettings()],
  ['deep ocr', 'folio_deep_ocr_v1', () => loadDeepOcrSettings()],
  ['open discovery', 'folio_open_discovery_v1', () => loadOpenDiscoveryCache()],
  ['legacy office suite', 'folio_office_stats_lab_v1', () => previousOfficeFile('default')],
  ['cpu lab', 'folio_cpu_ai_lab_v1', () => loadLabState()],
  ['3d shelf', 'folio_shelf3d_galaxy_v1', () => loadShelfState()],
  ['knowledge suites', 'folio_knowledge_suites_v1', () => loadSuiteState()],
  ['split studio layouts', 'folio_split_layouts_v1', () => loadSplitLayouts()],
  ['clipboard stack', 'folio_clip_stack_v1', () => reloadClipStack()],
  ['review workflow', 'folio_review_workflow_v1', () => loadWorkflow('review-lib1')],
];

for (const [name, key, load] of STORES) {
  test(`${name}: unreadable saved data is kept aside and the user is told`, () => {
    store.setItem(key, CORRUPT);
    assert.doesNotThrow(load);
    const copies = [...store.data.entries()].filter(([k]) => k.startsWith(`${key}__unreadable_`));
    assert.equal(copies.length, 1, `no recovery copy for ${key}`);
    assert.equal(copies[0][1], CORRUPT);
    assert.ok(messages.some((m) => m.includes(copies[0][0])), `no message naming the copy: ${messages.join(' | ')}`);
  });
}

test('an emptied list stays empty instead of bringing the samples back', () => {
  store.setItem('folio_discourse_qce_v7', '[]');
  store.setItem('folio_smart_collections_v10', '[]');
  assert.deepEqual(loadDiscourseClaims([]), []);
  assert.deepEqual(loadSmartCollections(), []);
  assert.deepEqual(messages, []);
});

test('loading the same corrupt data twice copies it and warns only once', () => {
  store.setItem('k', '{bad');
  const load = () => loadLocalJson('k', 'thing', (v) => v as object, () => ({}));
  load();
  load();
  assert.equal([...store.data.keys()].filter((k) => k.startsWith('k__unreadable_')).length, 1);
  assert.equal(messages.length, 1);
});

test('a value of the wrong shape counts as unreadable', () => {
  store.setItem('k', '"just a string"');
  const v = loadLocalJson('k', 'thing', (x) => (Array.isArray(x) ? x : null), () => ['fallback']);
  assert.deepEqual(v, ['fallback']);
  assert.equal(store.data.get([...store.data.keys()].find((k) => k.startsWith('k__unreadable_'))!), '"just a string"');
});

test('corrupt saved Split Studio layouts fall back to none and keep a copy', () => {
  store.setItem('folio_split_layouts_v1', '[{"name":"x","preset":"nope","panes":[]}]');
  assert.deepEqual(loadSplitLayouts(), []);
  assert.ok([...store.data.keys()].some((k) => k.startsWith('folio_split_layouts_v1__unreadable_')));
  assert.equal(messages.length, 1);
});

test('review workflow is kept per review project', async () => {
  const { emptyWorkflow, saveWorkflow } = await import('../../src/review_workflow');
  const a = emptyWorkflow();
  a.dual.on = true;
  a.votes.d1 = [{ decision: 1, reason: '', at: 1 }, null];
  assert.ok(saveWorkflow('review-libA', a));
  assert.equal(loadWorkflow('review-libA').dual.on, true);
  assert.deepEqual(loadWorkflow('review-libB').votes, {});
  assert.equal(loadWorkflow('review-libB').dual.on, false);
});

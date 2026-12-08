// Judge round 2: embedding cache keyed on the model the server reports, one-cell matrix writes that
// never overwrite a checked cell, and clips the Clipboard Stack only partly accepts.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { clipsAsPlainText, dispatchLabClips } from '../../src/cpu_lab_clip';
import { buildLiveVectorSet, clearLiveEmbeddingCache, embedServerKey } from '../../src/cpu_lab_live_embed';
import type { LocalConnectorState } from '../../src/cpu_lab_state';
import { resetLocalStoreForTests } from '../../src/local_store';
import { loadSynthesisMatrixState, saveSynthesisMatrixState, writeMatrixCell } from '../../src/synthesis_matrix';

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

beforeEach(() => {
  resetLocalStoreForTests();
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  clearLiveEmbeddingCache();
});

const conn = (over: Partial<LocalConnectorState> = {}): LocalConnectorState => ({
  enabled: true,
  provider: 'openai_compat',
  endpointUrl: 'http://127.0.0.1:8080/v1',
  chatModel: 'm',
  embedModel: 'nomic-embed-text',
  useLiveEmbeddings: true,
  cpuThreads: 2,
  contextLength: 2048,
  temperature: 0,
  discoveredModels: [],
  lastPingMs: null,
  lastStatus: 'untested',
  lastStatusMsg: '',
  showConnectorDrawer: false,
  ...over,
});

/** An OpenAI-style /embeddings server that reports `models[call]` (last one repeats). */
function embedServer(models: string[]): { calls: number[]; restore: () => void } {
  const calls: number[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { input: string[] };
    const model = models[Math.min(calls.length, models.length - 1)];
    calls.push(body.input.length);
    const data = body.input.map((_t, index) => ({ index, embedding: [1, index + 1, model.length] }));
    return new Response(JSON.stringify({ data, model }), { status: 200 });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

const passages = [
  { id: 'p1', title: 'A', text: 'trust repair after violations' },
  { id: 'p2', title: 'B', text: 'apology and denial strategies' },
];

test('the embedding cache key includes the model the server reports', () => {
  const c = conn();
  assert.notEqual(embedServerKey(c, 'nomic-embed-text-v1.5.Q8_0.gguf'), embedServerKey(c, 'bge-m3.gguf'));
  assert.notEqual(embedServerKey(c, 'm'), embedServerKey(conn({ embedModel: 'mxbai-embed-large' }), 'm'));
});

test('passages are re-embedded when the server reports a different model', async () => {
  const srv = embedServer(['model-a', 'model-a', 'model-a', 'model-b', 'model-b']);
  try {
    const first = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(first.ok, true);
    assert.deepEqual(srv.calls, [1, 2], 'query, then both passages');
    const again = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(again.ok, true);
    assert.deepEqual(srv.calls, [1, 2, 1], 'same model: passages come from the cache');
    const swapped = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(swapped.ok, true);
    assert.deepEqual(srv.calls, [1, 2, 1, 1, 2], 'new model: passages are embedded again');
  } finally {
    srv.restore();
  }
});

test('a model switch in the middle of a search fails and empties the cache', async () => {
  const srv = embedServer(['model-a', 'model-b', 'model-b', 'model-b']);
  try {
    const r = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, /switched from model-a to model-b/);
    const next = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(next.ok, true);
    assert.deepEqual(srv.calls, [1, 2, 1, 2], 'nothing from the failed search was reused');
  } finally {
    srv.restore();
  }
});

test('a fill writes one cell into fresh state and never overwrites a checked cell', () => {
  const st = loadSynthesisMatrixState();
  st.columns.push({ id: 'c-x', label: 'Moderators', builtIn: false });
  st.cells = { d1: { 'c-x': { value: 'mine', verified: true, autoExtracted: false } } };
  saveSynthesisMatrixState(st);

  // Meanwhile the user typed into another cell: the write must keep it.
  const edited = loadSynthesisMatrixState();
  edited.cells.d2 = { objective: { value: 'typed by hand', verified: false, autoExtracted: false } };
  saveSynthesisMatrixState(edited);

  const cell = { value: 'filled', verified: false, autoExtracted: true, fillMethod: 'sentence-match' as const };
  assert.equal(writeMatrixCell('d1', 'c-x', cell), 'checked');
  assert.equal(writeMatrixCell('d2', 'c-x', cell), 'saved');
  assert.equal(writeMatrixCell('d2', 'gone', cell), 'column-gone');

  const after = loadSynthesisMatrixState();
  assert.equal(after.cells.d1['c-x'].value, 'mine');
  assert.equal(after.cells.d2['c-x'].value, 'filled');
  assert.equal(after.cells.d2.objective.value, 'typed by hand');
  assert.equal(after.cells.d2.gone, undefined);
});

test('when the stack refuses a clip, the count says how many landed and the rest can be copied', () => {
  const target = new EventTarget();
  let seen = 0;
  target.addEventListener('folio:clip', (e) => {
    seen++;
    if (seen === 1) e.preventDefault();
  });
  const clips = ['A', 'B', 'C'].map((text, i) => ({
    text,
    contentType: 'quote' as const,
    sourceDocId: null,
    citekey: 'kim2009',
    page: i + 1,
    authors: '',
    year: null,
  }));
  const n = dispatchLabClips(clips, target);
  assert.equal(n, 1);
  assert.equal(seen, 2, 'stops at the first refusal instead of sending the rest');
  assert.equal(clipsAsPlainText(clips.slice(n)), 'B [@kim2009, p. 2]\n\nC [@kim2009, p. 3]');
});

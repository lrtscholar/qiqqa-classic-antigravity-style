// Judge round 2: embedding cache keyed on the model the server reports, one-cell matrix writes that
// never overwrite a checked cell, and clips the Clipboard Stack only partly accepts.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { clipsAsPlainText, dispatchLabClips } from '../../src/cpu_lab_clip';
import { buildLiveVectorSet, clearLiveEmbeddingCache, embedServerKey, MAX_PROBE_REFS_PER_SERVER, probeCosine, probeReferenceCount, probeReferenceId, PROBE_SAME_MODEL_COSINE } from '../../src/cpu_lab_live_embed';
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
    const data = body.input.map((_t, index) => ({ index, embedding: [model.endsWith('a') ? 1 : -1, index + 1, 3] }));
    // Like llama.cpp: the reply echoes the requested name, whatever model is loaded.
    return new Response(JSON.stringify({ data, model: 'nomic-embed-text' }), { status: 200 });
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

test('probe vectors match by cosine, so batch-to-batch noise is the same model', () => {
  assert.ok(probeCosine([0.1, 0.2, 0.3], [1, 2, 3]) > 0.9999);
  assert.ok(probeCosine([0.1, 0.2, 0.3], [0.3, 0.2, 0.1]) < PROBE_SAME_MODEL_COSINE);
  const base = Array.from({ length: 768 }, (_v, i) => Math.sin(i * 1.7) * 0.05);
  const first = probeReferenceId('srv', base);
  for (let k = 0; k < 20; k++) {
    const noisy = base.map((v) => v + (Math.random() - 0.5) * 2e-4);
    assert.equal(probeReferenceId('srv', noisy).id, first.id, 'GPU noise of ±1e-4 keeps the same reference');
  }
  const other = Array.from({ length: 768 }, (_v, i) => Math.cos(i * 0.9) * 0.05);
  assert.notEqual(probeReferenceId('srv', other).id, first.id);
});

/** Like `embedServer`, but every number carries up to ±1e-4 of noise, as GPU batches do. */
function noisyEmbedServer(): { calls: number[]; restore: () => void } {
  const calls: number[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { input: string[] };
    calls.push(body.input.length);
    const data = body.input.map((text, index) => ({
      index,
      embedding: Array.from({ length: 64 }, (_v, i) => Math.sin((text.length + 1) * (i + 1) * 0.37) + (Math.random() - 0.5) * 2e-4),
    }));
    return new Response(JSON.stringify({ data, model: 'nomic-embed-text' }), { status: 200 });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

test('noisy vectors across many batches still use the cache and never report a model change', async () => {
  const srv = noisyEmbedServer();
  const many = Array.from({ length: 70 }, (_v, i) => ({ id: `p${i}`, title: `T${i}`, text: `passage ${'x'.repeat(i)}` }));
  try {
    const first = await buildLiveVectorSet(conn(), 'trust', many, 256);
    assert.equal(first.ok, true, first.ok ? '' : first.error);
    assert.deepEqual(srv.calls, [2, 33, 33, 7], 'probe + query, then three passage batches');
    const again = await buildLiveVectorSet(conn(), 'trust', many, 256);
    assert.equal(again.ok, true);
    assert.deepEqual(srv.calls, [2, 33, 33, 7, 2], 'second search: only probe + query');
  } finally {
    srv.restore();
  }
});

test('passages are re-embedded when the probe vector shows a different model, even under the same name', async () => {
  const srv = embedServer(['model-a', 'model-a', 'model-a', 'model-b', 'model-b']);
  try {
    const first = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(first.ok, true);
    assert.deepEqual(srv.calls, [2, 3], 'probe + query, then probe + both passages');
    const again = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(again.ok, true);
    assert.deepEqual(srv.calls, [2, 3, 2], 'same model: passages come from the cache');
    const swapped = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(swapped.ok, true);
    assert.deepEqual(srv.calls, [2, 3, 2, 2, 3], 'new model: passages are embedded again');
  } finally {
    srv.restore();
  }
});

test('a model switch in the middle of a search fails and empties the cache', async () => {
  const srv = embedServer(['model-a', 'model-b', 'model-b', 'model-b']);
  try {
    const r = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, /changed its embedding model/);
    const next = await buildLiveVectorSet(conn(), 'trust', passages, 256);
    assert.equal(next.ok, true);
    assert.deepEqual(srv.calls, [2, 3, 2, 3], 'nothing from the failed search was reused');
  } finally {
    srv.restore();
  }
});

test('a fill writes one cell into fresh state and never overwrites a checked cell', async () => {
  const st = loadSynthesisMatrixState();
  st.columns.push({ id: 'c-x', label: 'Moderators', builtIn: false });
  st.cells = { d1: { 'c-x': { value: 'mine', verified: true, autoExtracted: false } } };
  await saveSynthesisMatrixState(st);

  // Meanwhile the user typed into another cell: the write must keep it.
  const edited = loadSynthesisMatrixState();
  edited.cells.d2 = { objective: { value: 'typed by hand', verified: false, autoExtracted: false } };
  await saveSynthesisMatrixState(edited);

  const cell = { value: 'filled', verified: false, autoExtracted: true, fillMethod: 'sentence-match' as const };
  assert.equal(await writeMatrixCell('d1', 'c-x', cell), 'checked');
  assert.equal(await writeMatrixCell('d2', 'c-x', cell), 'saved');
  assert.equal(await writeMatrixCell('d2', 'gone', cell), 'column-gone');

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

/** Deterministic pseudo-random numbers (mulberry32) so the 768-d test is repeatable. */
function seeded(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

test('a random 768-d probe from another model never matches the reference', () => {
  const rnd = seeded(42);
  const ref = Array.from({ length: 768 }, () => rnd() - 0.5);
  const first = probeReferenceId('srv-768', ref);
  for (let k = 0; k < 50; k++) {
    const other = Array.from({ length: 768 }, () => rnd() - 0.5);
    assert.ok(probeCosine(ref, other) < PROBE_SAME_MODEL_COSINE);
  }
  assert.notEqual(probeReferenceId('srv-768', Array.from({ length: 768 }, () => rnd() - 0.5)).id, first.id);
});

test('references are capped per server, oldest first', () => {
  const rnd = seeded(7);
  const ids: number[] = [];
  for (let k = 0; k < MAX_PROBE_REFS_PER_SERVER + 4; k++) ids.push(probeReferenceId('srv-cap', Array.from({ length: 32 }, () => rnd() - 0.5)).id);
  assert.equal(probeReferenceCount('srv-cap'), MAX_PROBE_REFS_PER_SERVER);
  assert.equal(new Set(ids).size, ids.length);
});

test('a model switch on one server keeps the other server\'s cached vectors', async () => {
  const srvA = embedServer(['model-a']);
  try {
    assert.equal((await buildLiveVectorSet(conn({ endpointUrl: 'http://127.0.0.1:11434/v1' }), 'trust', passages, 256)).ok, true);
  } finally {
    srvA.restore();
  }
  const swap = embedServer(['model-a', 'model-b']);
  try {
    assert.equal((await buildLiveVectorSet(conn(), 'trust', passages, 256)).ok, false, 'server on 8080 swapped mid-search');
  } finally {
    swap.restore();
  }
  const again = embedServer(['model-a']);
  try {
    assert.equal((await buildLiveVectorSet(conn({ endpointUrl: 'http://127.0.0.1:11434/v1' }), 'trust', passages, 256)).ok, true);
    assert.deepEqual(again.calls, [2], 'the 11434 server still has its passages cached');
  } finally {
    again.restore();
  }
});

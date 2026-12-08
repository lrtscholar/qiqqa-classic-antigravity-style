// Real neural embeddings from the user's local model (Ollama / llama.cpp / LM Studio), used in place of
// the built-in hashed word vectors when "Use local embedding model" is on. Query and passages are
// always embedded by the same model, so their similarity is meaningful; if any passage cannot be
// embedded the search falls back to hashed vectors for everything and says why.
import { fetchLocalEmbeddingBatch } from './cpu_lab_model';
import type { LocalConnectorState } from './cpu_lab_state';
import type { MatryoshkaDim } from './cpu_lab_types';

/**
 * Embedding models trained with Matryoshka Representation Learning, whose leading dimensions form a
 * usable smaller embedding. Vectors from any other model are used at full length, never cut.
 */
const MATRYOSHKA_MODEL_PATTERNS: readonly RegExp[] = [
  /embeddinggemma/i,
  /nomic-embed-text/i,
  /mxbai-embed-large/i,
  /snowflake-arctic-embed2|arctic-embed-l-v2|arctic-embed-m-v2/i,
  /qwen3-embedding/i,
  /jina-embeddings-v3/i,
  /text-embedding-3/i,
];

export function isMatryoshkaModel(model: string): boolean {
  return MATRYOSHKA_MODEL_PATTERNS.some((rx) => rx.test(model));
}

/** The task prompts each model family was trained with (EmbeddingGemma and Nomic publish theirs). */
export function formatForModel(model: string, kind: 'query' | 'document', text: string, title = ''): string {
  if (/embeddinggemma/i.test(model)) {
    return kind === 'query' ? `task: search result | query: ${text}` : `title: ${title.trim() || 'none'} | text: ${text}`;
  }
  if (/nomic-embed/i.test(model)) return `${kind === 'query' ? 'search_query' : 'search_document'}: ${text}`;
  if (/mxbai-embed-large/i.test(model) && kind === 'query') {
    return `Represent this sentence for searching relevant passages: ${text}`;
  }
  if (/qwen3-embedding/i.test(model) && kind === 'query') {
    return `Instruct: Given a research question, retrieve passages that answer it\nQuery: ${text}`;
  }
  return text;
}

/** Cuts a Matryoshka vector to `dim` leading numbers (when it is longer) and L2-normalises it. */
export function shapeVector(raw: readonly number[], dim: number | null): Float32Array {
  const n = dim !== null && dim < raw.length ? dim : raw.length;
  const out = new Float32Array(n);
  let sq = 0;
  for (let i = 0; i < n; i++) {
    out[i] = raw[i];
    sq += raw[i] * raw[i];
  }
  if (sq > 1e-12) {
    const inv = 1 / Math.sqrt(sq);
    for (let i = 0; i < n; i++) out[i] *= inv;
  }
  return out;
}

export interface LiveVectorSet {
  model: string;
  /** Length of each vector actually compared. */
  dims: number;
  /** Full length the model returns. */
  nativeDims: number;
  /** True when the vectors were cut to the chosen size (Matryoshka models only). */
  truncated: boolean;
  query: string;
  queryVec: Float32Array;
  byPassageId: Map<string, Float32Array>;
}

export interface LivePassage {
  id: string;
  title: string;
  text: string;
}

/** Raw model vectors, keyed by model + exact input, kept for the session so re-searching is instant. */
const RAW_CACHE = new Map<string, number[]>();
const RAW_CACHE_MAX = 20000;

/**
 * Server identity for cache keys: provider, endpoint, model tag and the probe reference (vector length
 * and id, see `probeReferenceId`). llama.cpp echoes the requested model name whatever it has loaded,
 * so only the probe vector tells two models behind one port apart.
 */
export function embedServerKey(conn: Pick<LocalConnectorState, 'provider' | 'endpointUrl' | 'embedModel'>, probeRef = ''): string {
  return [conn.provider, conn.endpointUrl.trim().replace(/\/+$/, '').toLowerCase(), conn.embedModel.trim(), probeRef].join('\u0001');
}

/** Fixed text embedded with every batch; its vector identifies the model that is really loaded. */
export const EMBED_PROBE_TEXT = 'Folio Studio embedding probe: trust repair after an apology.';

/**
 * Probes this close (cosine) to a reference come from the same model; batch noise stays far above.
 * A lighter quantisation of the same model (say Q4 instead of Q8) usually stays above it too, so it
 * counts as the same model and reuses the cached passage vectors; they are close enough for ranking.
 */
export const PROBE_SAME_MODEL_COSINE = 0.999;

export function probeCosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Reference probe vectors seen per server, each with a stable id. GPU servers return slightly
 * different numbers for the same text in different batches, so a new probe matches a reference by
 * cosine, never by exact value.
 */
const PROBE_REFS = new Map<string, { id: number; vec: number[] }[]>();
let nextProbeId = 1;
/** Most references kept per server; the oldest is dropped (with its cached vectors) past this. */
export const MAX_PROBE_REFS_PER_SERVER = 16;

/** Drops cached passage vectors stored under keys that start with `prefix`. */
function dropCacheWithPrefix(prefix: string): void {
  for (const k of [...RAW_CACHE.keys()]) if (k.startsWith(prefix)) RAW_CACHE.delete(k);
}

/** Forgets one server's references and cached vectors, leaving other servers' caches alone. */
export function clearServerEmbeddings(conn: Pick<LocalConnectorState, 'provider' | 'endpointUrl' | 'embedModel'>): void {
  const base = embedServerKey(conn);
  PROBE_REFS.delete(base);
  dropCacheWithPrefix(base);
}

/** Number of references held for a server (for tests). */
export function probeReferenceCount(server: string): number {
  return PROBE_REFS.get(server)?.length ?? 0;
}

/**
 * Returns the reference this probe matches for `server` (the key from `embedServerKey(conn)` with no
 * probe part), adding a new reference if none does.
 */
export function probeReferenceId(server: string, probe: readonly number[]): { id: number; vec: number[] } {
  const refs = PROBE_REFS.get(server) ?? [];
  const hit = refs.find((r) => probeCosine(r.vec, probe) >= PROBE_SAME_MODEL_COSINE);
  if (hit) return hit;
  const ref = { id: nextProbeId++, vec: [...probe] };
  refs.push(ref);
  while (refs.length > MAX_PROBE_REFS_PER_SERVER) {
    const old = refs.shift();
    if (old) dropCacheWithPrefix(`${server}${old.vec.length}:${old.id}\u0000`);
  }
  PROBE_REFS.set(server, refs);
  return ref;
}

function cacheKey(server: string, input: string): string {
  return `${server}\u0000${input}`;
}

export function clearLiveEmbeddingCache(): void {
  RAW_CACHE.clear();
  PROBE_REFS.clear();
}

/**
 * Embeds the query and every passage (passages are cached between searches) and returns vectors
 * ready for cosine ranking. `onProgress` reports passages done / total while new ones are embedded.
 * Every request also embeds `EMBED_PROBE_TEXT`. The cache is keyed on the reference probe it matches
 * (cosine ≥ 0.999), and a batch whose probe does not match (the server swapped models mid-search)
 * fails the search and clears the cache.
 */
export async function buildLiveVectorSet(
  conn: LocalConnectorState,
  query: string,
  passages: LivePassage[],
  dim: MatryoshkaDim,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<{ ok: true; set: LiveVectorSet } | { ok: false; error: string }> {
  const model = conn.embedModel.trim() || 'nomic-embed-text';
  const probe = formatForModel(model, 'document', EMBED_PROBE_TEXT);
  const qInput = formatForModel(model, 'query', query);
  const qRes = await fetchLocalEmbeddingBatch(conn, [probe, qInput], signal);
  if (!qRes.ok) return { ok: false, error: qRes.error };
  const ref = probeReferenceId(embedServerKey(conn), qRes.vectors[0]);
  const server = embedServerKey(conn, `${ref.vec.length}:${ref.id}`);
  const docInputs = passages.map((p) => formatForModel(model, 'document', p.text, p.title));
  const missing: number[] = [];
  docInputs.forEach((inp, i) => {
    if (!RAW_CACHE.has(cacheKey(server, inp))) missing.push(i);
  });
  const BATCH = 32;
  let done = passages.length - missing.length;
  onProgress?.(done, passages.length);
  for (let b = 0; b < missing.length; b += BATCH) {
    const idxs = missing.slice(b, b + BATCH);
    const res = await fetchLocalEmbeddingBatch(conn, [probe, ...idxs.map((i) => docInputs[i])], signal);
    if (!res.ok) return { ok: false, error: res.error };
    if (probeCosine(res.vectors[0], ref.vec) < PROBE_SAME_MODEL_COSINE) {
      clearServerEmbeddings(conn);
      return { ok: false, error: 'the server changed its embedding model during the search; search again' };
    }
    if (RAW_CACHE.size + idxs.length > RAW_CACHE_MAX) RAW_CACHE.clear();
    idxs.forEach((i, k) => RAW_CACHE.set(cacheKey(server, docInputs[i]), res.vectors[k + 1]));
    done += idxs.length;
    onProgress?.(done, passages.length);
  }
  const qRaw = qRes.vectors[1];
  const nativeDims = qRaw.length;
  const cut = isMatryoshkaModel(model) && dim < nativeDims ? dim : null;
  const byPassageId = new Map<string, Float32Array>();
  for (let i = 0; i < passages.length; i++) {
    const raw = RAW_CACHE.get(cacheKey(server, docInputs[i]));
    if (!raw) return { ok: false, error: 'A passage vector went missing from the cache; search again.' };
    if (raw.length !== nativeDims) {
      return { ok: false, error: `${model} returned vectors of different lengths (${raw.length} and ${nativeDims}).` };
    }
    byPassageId.set(passages[i].id, shapeVector(raw, cut));
  }
  const queryVec = shapeVector(qRaw, cut);
  return {
    ok: true,
    set: { model, dims: queryVec.length, nativeDims, truncated: cut !== null, query, queryVec, byPassageId },
  };
}

/** One plain sentence describing which vectors ranked the results. */
export function describeVectorSource(set: LiveVectorSet | undefined, hashedDim: number): string {
  if (!set) {
    return `Hashed word vectors (${hashedDim} numbers, built in, no neural model): they measure shared words and word pieces, not meaning.`;
  }
  const size = set.truncated
    ? `first ${set.dims} of ${set.nativeDims} numbers (Matryoshka cut)`
    : `${set.dims} numbers${isMatryoshkaModel(set.model) ? '' : ', full length (this model is not Matryoshka-trained, so it is not cut)'}`;
  return `Neural embeddings from your local model ${set.model} (${size}).`;
}

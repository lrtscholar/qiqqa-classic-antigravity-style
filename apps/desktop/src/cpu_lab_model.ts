// Optional local model connector (Ollama / OpenAI-compatible servers the user configures).
import type { LocalConnectorState } from './cpu_lab_state';

// ============================================================================
// Optional Live Local CPU Model Connector (Ollama & OpenAI-Compat)
// ============================================================================

interface EndpointPingResult {
  online: boolean;
  latencyMs: number;
  models: string[];
  message: string;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);
/** Ports the app's content-security policy lets it reach on this computer. */
const LOCAL_MODEL_PORTS = new Set(['11434', '8080']);

/**
 * Accepts only a plain-http server on this computer on an allowed port, so prompts and library text
 * never leave the machine. Returns the base URL without a trailing slash (path such as /v1 kept).
 */
export function checkLocalModelEndpoint(url: string): { ok: true; base: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { ok: false, error: `"${url}" is not a valid address. Use e.g. http://127.0.0.1:11434.` };
  }
  if (parsed.protocol !== 'http:') return { ok: false, error: 'Use a plain http:// address for a model server on this computer.' };
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    return { ok: false, error: 'The copilot only talks to a model server on this computer (127.0.0.1 or localhost), so your library text never leaves it.' };
  }
  const port = parsed.port || '80';
  if (!LOCAL_MODEL_PORTS.has(port)) {
    return {
      ok: false,
      error: `Port ${port} is not allowed. The app may only reach 11434 (Ollama) and 8080 (llama-server) on this computer; in LM Studio set the server port to 8080.`,
    };
  }
  return { ok: true, base: `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '') };
}

function isJsonRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export async function pingLocalCpuEndpoint(conn: LocalConnectorState): Promise<EndpointPingResult> {
  const checked = checkLocalModelEndpoint(conn.endpointUrl);
  if (!checked.ok) return { online: false, latencyMs: 0, models: [], message: checked.error };
  const baseUrl = checked.base;
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3600);

  try {
    const url = conn.provider === 'ollama' ? `${baseUrl}/api/tags` : `${baseUrl}/models`;
    const resp = await fetch(url, { method: 'GET', signal: ctrl.signal });
    clearTimeout(timer);
    const latencyMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    if (!resp.ok) {
      return {
        online: false,
        latencyMs,
        models: [],
        message: `HTTP ${resp.status} from ${url}. Built-in search still works without a model.`,
      };
    }
    const data: unknown = await resp.json();
    const models: string[] = [];
    if (isJsonRecord(data)) {
      if (Array.isArray(data.models)) {
        for (const item of data.models) {
          if (isJsonRecord(item) && typeof item.name === 'string') models.push(item.name);
        }
      } else if (Array.isArray(data.data)) {
        for (const item of data.data) {
          if (isJsonRecord(item) && typeof item.id === 'string') models.push(item.id);
        }
      }
    }
    return {
      online: true,
      latencyMs,
      models,
      message: `Connected in ${latencyMs}ms (${models.length} local model${models.length === 1 ? '' : 's'} discovered).`,
    };
  } catch {
    clearTimeout(timer);
    const latencyMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return {
      online: false,
      latencyMs,
      models: [],
      message: `Nothing answered at ${baseUrl}. Start Ollama or llama.cpp, or keep using built-in search.`,
    };
  }
}

export interface LocalLlmTextResult {
  ok: boolean;
  text: string;
  error?: string;
  /** True when the user pressed Stop; `text` holds what arrived before that. */
  stopped?: boolean;
}

export interface LocalLlmStreamOpts {
  /** Called with the whole answer so far each time new tokens arrive. Turns streaming on. */
  onToken?: (soFar: string) => void;
  /** Aborts the request (Stop button). */
  signal?: AbortSignal;
  /** Gives up after this long without new data (default 60 s streaming, 28 s otherwise). */
  idleMs?: number;
}

/** Pulls the token text out of one streamed line from Ollama (NDJSON) or an OpenAI-compatible server (SSE). */
export function parseStreamLine(provider: LocalConnectorState['provider'], line: string): { token: string; done: boolean } {
  const trimmed = line.trim();
  if (!trimmed) return { token: '', done: false };
  if (provider === 'ollama') {
    try {
      const j: unknown = JSON.parse(trimmed);
      if (!isJsonRecord(j)) return { token: '', done: false };
      if (typeof j.error === 'string') throw new Error(j.error);
      const msg = isJsonRecord(j.message) && typeof j.message.content === 'string' ? j.message.content : '';
      return { token: msg, done: j.done === true };
    } catch (err) {
      if (err instanceof SyntaxError) return { token: '', done: false };
      throw err;
    }
  }
  if (!trimmed.startsWith('data:')) return { token: '', done: false };
  const payload = trimmed.slice(5).trim();
  if (payload === '[DONE]') return { token: '', done: true };
  try {
    const j: unknown = JSON.parse(payload);
    if (!isJsonRecord(j) || !Array.isArray(j.choices) || j.choices.length === 0) return { token: '', done: false };
    const first = j.choices[0];
    if (!isJsonRecord(first)) return { token: '', done: false };
    const delta = isJsonRecord(first.delta) && typeof first.delta.content === 'string' ? first.delta.content : '';
    const full = isJsonRecord(first.message) && typeof first.message.content === 'string' ? first.message.content : '';
    return { token: delta || full, done: first.finish_reason != null && first.finish_reason !== '' };
  } catch {
    return { token: '', done: false };
  }
}

function chatRequest(conn: LocalConnectorState, systemPrompt: string, userPrompt: string, stream: boolean, baseUrl: string): { url: string; body: string } {
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
  if (conn.provider === 'ollama') {
    return {
      url: `${baseUrl}/api/chat`,
      body: JSON.stringify({
        model: conn.chatModel || 'qwen3:0.6b',
        stream,
        options: { num_thread: conn.cpuThreads, num_ctx: conn.contextLength, temperature: conn.temperature },
        messages,
      }),
    };
  }
  return {
    url: `${baseUrl}/chat/completions`,
    body: JSON.stringify({
      model: conn.chatModel || 'local-model',
      temperature: conn.temperature,
      max_tokens: 900,
      stream,
      messages,
    }),
  };
}

/**
 * Asks the local chat model. With `opts.onToken` the answer streams token by token (Ollama NDJSON,
 * llama.cpp / LM Studio SSE); the request then only times out after 60 s with no new tokens, so a slow
 * CPU model can still finish a long answer.
 */
export async function generateLocalCpuLlmText(
  conn: LocalConnectorState,
  systemPrompt: string,
  userPrompt: string,
  opts?: LocalLlmStreamOpts
): Promise<LocalLlmTextResult> {
  const checked = checkLocalModelEndpoint(conn.endpointUrl);
  if (!checked.ok) return { ok: false, text: '', error: checked.error };
  const stream = Boolean(opts?.onToken);
  const ctrl = new AbortController();
  const idleMs = opts?.idleMs ?? (stream ? 60000 : 28000);
  let timedOut = false;
  let timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, idleMs);
  const bump = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, idleMs);
  };
  const onOuterAbort = (): void => ctrl.abort();
  opts?.signal?.addEventListener('abort', onOuterAbort);
  const label = conn.provider === 'ollama' ? 'Ollama' : 'OpenAI-compatible server';
  let soFar = '';
  try {
    const req = chatRequest(conn, systemPrompt, userPrompt, stream, checked.base);
    const resp = await fetch(req.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: req.body,
    });
    if (!resp.ok) return { ok: false, text: '', error: `${label} HTTP ${resp.status}` };

    if (!stream) {
      const json: unknown = await resp.json();
      if (conn.provider === 'ollama') {
        if (isJsonRecord(json) && isJsonRecord(json.message) && typeof json.message.content === 'string') {
          return { ok: true, text: json.message.content.trim() };
        }
        return { ok: false, text: '', error: 'Unexpected Ollama response payload' };
      }
      if (isJsonRecord(json) && Array.isArray(json.choices) && json.choices.length > 0) {
        const first = json.choices[0];
        if (isJsonRecord(first) && isJsonRecord(first.message) && typeof first.message.content === 'string') {
          return { ok: true, text: first.message.content.trim() };
        }
      }
      return { ok: false, text: '', error: 'Unexpected OpenAI-compatible payload' };
    }

    const handleLine = (line: string): boolean => {
      const { token, done } = parseStreamLine(conn.provider, line);
      if (token) {
        soFar += token;
        opts?.onToken?.(soFar);
      }
      return done;
    };
    const reader = resp.body?.getReader();
    if (!reader) {
      // No streaming body in this web view: read it whole and parse the lines.
      for (const line of (await resp.text()).split('\n')) if (handleLine(line)) break;
      return soFar.trim() ? { ok: true, text: soFar.trim() } : { ok: false, text: '', error: `${label} sent an empty answer` };
    }
    const decoder = new TextDecoder();
    let buf = '';
    let finished = false;
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      bump();
      buf += decoder.decode(value, { stream: true });
      let nl = buf.indexOf('\n');
      while (nl >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (handleLine(line)) {
          finished = true;
          break;
        }
        nl = buf.indexOf('\n');
      }
    }
    if (!finished && buf.trim()) handleLine(buf);
    // The answer is already complete; a failed cancel of the finished stream has nothing to report.
    if (finished) void reader.cancel().catch(() => undefined);
    return soFar.trim() ? { ok: true, text: soFar.trim() } : { ok: false, text: '', error: `${label} sent an empty answer` };
  } catch (err) {
    if (opts?.signal?.aborted) return { ok: soFar.trim().length > 0, text: soFar.trim(), stopped: true, error: 'Stopped' };
    if (timedOut) {
      return {
        ok: false,
        text: soFar.trim(),
        error: stream ? `${label} sent nothing for ${Math.round(idleMs / 100) / 10} s` : `${label} did not answer within ${Math.round(idleMs / 100) / 10} s`,
      };
    }
    return { ok: false, text: soFar.trim(), error: err instanceof Error ? err.message : 'Local model request failed' };
  } finally {
    clearTimeout(timer);
    opts?.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Embeds several texts with the user's local embedding model in one request. Returns the model's
 * full-length vectors (not cut, not normalised), or an error that says what went wrong.
 */
export async function fetchLocalEmbeddingBatch(
  conn: LocalConnectorState,
  inputs: string[],
  signal?: AbortSignal
): Promise<{ ok: true; vectors: number[][]; serverModel: string } | { ok: false; error: string }> {
  if (inputs.length === 0) return { ok: true, vectors: [], serverModel: '' };
  const checked = checkLocalModelEndpoint(conn.endpointUrl);
  if (!checked.ok) return { ok: false, error: checked.error };
  const baseUrl = checked.base;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  const onOuterAbort = (): void => ctrl.abort();
  signal?.addEventListener('abort', onOuterAbort);
  const model = conn.embedModel.trim() || 'nomic-embed-text';
  const url = conn.provider === 'ollama' ? `${baseUrl}/api/embed` : `${baseUrl}/embeddings`;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({ model, input: inputs }),
    });
    if (!resp.ok) {
      let detail = '';
      try {
        const j: unknown = await resp.json();
        if (isJsonRecord(j) && typeof j.error === 'string') detail = `: ${j.error}`;
        else if (isJsonRecord(j) && isJsonRecord(j.error) && typeof j.error.message === 'string') detail = `: ${j.error.message}`;
      } catch {
        // body was not JSON
      }
      return { ok: false, error: `HTTP ${resp.status} from ${url}${detail}` };
    }
    const json: unknown = await resp.json();
    const vectors = parseEmbeddingPayload(json);
    if (!vectors || vectors.length !== inputs.length) {
      return { ok: false, error: `${url} returned ${vectors?.length ?? 0} vectors for ${inputs.length} texts` };
    }
    // The model the server says produced these vectors (llama.cpp ignores the requested name).
    const serverModel = isJsonRecord(json) && typeof json.model === 'string' ? json.model : '';
    return { ok: true, vectors, serverModel };
  } catch (err) {
    if (signal?.aborted) return { ok: false, error: 'Stopped' };
    return { ok: false, error: err instanceof Error && err.name !== 'AbortError' ? err.message : `No answer from ${url}` };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** Reads Ollama `/api/embed` ({embeddings}) and OpenAI-style `/embeddings` ({data:[{index,embedding}]}) replies. */
export function parseEmbeddingPayload(json: unknown): number[][] | null {
  if (!isJsonRecord(json)) return null;
  const asNums = (v: unknown): number[] | null =>
    Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as number[]) : null;
  if (Array.isArray(json.embeddings)) {
    const out = json.embeddings.map(asNums);
    return out.every((v): v is number[] => v !== null) ? out : null;
  }
  if (Array.isArray(json.embedding)) {
    const one = asNums(json.embedding);
    return one ? [one] : null;
  }
  if (Array.isArray(json.data)) {
    const rows = json.data
      .filter(isJsonRecord)
      .map((r, i) => ({ index: typeof r.index === 'number' ? r.index : i, vec: asNums(r.embedding) }));
    if (rows.length !== json.data.length || rows.some((r) => r.vec === null)) return null;
    rows.sort((a, b) => a.index - b.index);
    return rows.map((r) => r.vec as number[]);
  }
  return null;
}

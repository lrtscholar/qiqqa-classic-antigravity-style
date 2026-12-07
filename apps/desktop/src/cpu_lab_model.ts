// Optional local model connector (Ollama / OpenAI-compatible servers the user configures).
import type { LocalConnectorState } from './cpu_lab_state';
import type { MatryoshkaDim } from './cpu_lab_types';

// ============================================================================
// Optional Live Local CPU Model Connector (Ollama & OpenAI-Compat)
// ============================================================================

interface EndpointPingResult {
  online: boolean;
  latencyMs: number;
  models: string[];
  message: string;
}

function isJsonRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export async function pingLocalCpuEndpoint(conn: LocalConnectorState): Promise<EndpointPingResult> {
  const baseUrl = conn.endpointUrl.trim().replace(/\/+$/, '');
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
        message: `HTTP ${resp.status} from ${url} — using built-in 0ms CPU NLP engine.`,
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
      message: `Local endpoint unreachable at ${baseUrl} — 0ms deterministic CPU NLP fallback active.`,
    };
  }
}

export async function generateLocalCpuLlmText(
  conn: LocalConnectorState,
  systemPrompt: string,
  userPrompt: string
): Promise<{ ok: boolean; text: string; error?: string }> {
  const baseUrl = conn.endpointUrl.trim().replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 28000);
  try {
    if (conn.provider === 'ollama') {
      const resp = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          model: conn.chatModel || 'qwen3:0.6b',
          stream: false,
          options: {
            num_thread: conn.cpuThreads,
            num_ctx: conn.contextLength,
            temperature: conn.temperature,
          },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      clearTimeout(timer);
      if (!resp.ok) return { ok: false, text: '', error: `Ollama HTTP ${resp.status}` };
      const json: unknown = await resp.json();
      if (isJsonRecord(json) && isJsonRecord(json.message) && typeof json.message.content === 'string') {
        return { ok: true, text: json.message.content.trim() };
      }
      return { ok: false, text: '', error: 'Unexpected Ollama response payload' };
    } else {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          model: conn.chatModel || 'local-model',
          temperature: conn.temperature,
          max_tokens: 900,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      clearTimeout(timer);
      if (!resp.ok) return { ok: false, text: '', error: `OpenAI-compat HTTP ${resp.status}` };
      const json: unknown = await resp.json();
      if (isJsonRecord(json) && Array.isArray(json.choices) && json.choices.length > 0) {
        const first = json.choices[0];
        if (isJsonRecord(first) && isJsonRecord(first.message) && typeof first.message.content === 'string') {
          return { ok: true, text: first.message.content.trim() };
        }
      }
      return { ok: false, text: '', error: 'Unexpected OpenAI-compatible payload' };
    }
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, text: '', error: err instanceof Error ? err.message : 'Local CPU request failed' };
  }
}

export async function fetchLiveLocalEmbeddingVec(
  conn: LocalConnectorState,
  inputText: string,
  targetDim: MatryoshkaDim
): Promise<Float32Array | null> {
  if (!conn.enabled || !conn.useLiveEmbeddings) return null;
  const baseUrl = conn.endpointUrl.trim().replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const url = conn.provider === 'ollama' ? `${baseUrl}/api/embed` : `${baseUrl}/embeddings`;
    const body =
      conn.provider === 'ollama'
        ? { model: conn.embedModel || 'embeddinggemma2', input: inputText }
        : { model: conn.embedModel || 'embeddinggemma2', input: inputText };
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify(body),
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const json: unknown = await resp.json();
    let rawArr: unknown[] | null = null;
    if (isJsonRecord(json)) {
      if (Array.isArray(json.embeddings) && Array.isArray(json.embeddings[0])) {
        rawArr = json.embeddings[0] as unknown[];
      } else if (Array.isArray(json.embedding)) {
        rawArr = json.embedding;
      } else if (Array.isArray(json.data) && isJsonRecord(json.data[0]) && Array.isArray(json.data[0].embedding)) {
        rawArr = json.data[0].embedding as unknown[];
      }
    }
    if (!rawArr || rawArr.length === 0) return null;
    const out = new Float32Array(targetDim);
    let normSq = 0;
    for (let i = 0; i < targetDim; i++) {
      const val = typeof rawArr[i] === 'number' ? (rawArr[i] as number) : 0;
      out[i] = val;
      normSq += val * val;
    }
    if (normSq > 1e-12) {
      const inv = 1 / Math.sqrt(normSq);
      for (let i = 0; i < targetDim; i++) out[i] *= inv;
    }
    return out;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

// Streaming from local model servers: split chunks, Stop, idle timeout, and the loopback-only rule.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLocalModelEndpoint, generateLocalCpuLlmText } from '../../src/cpu_lab_model';
import type { LocalConnectorState } from '../../src/cpu_lab_state';

const conn = (over: Partial<LocalConnectorState> = {}): LocalConnectorState => ({
  enabled: true,
  provider: 'openai_compat',
  endpointUrl: 'http://127.0.0.1:8080/v1',
  chatModel: 'm',
  embedModel: 'e',
  useLiveEmbeddings: false,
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

/** A fetch that streams `chunks`, waiting `gapMs` between them; honours the abort signal. */
function streamingFetch(chunks: string[], gapMs = 0): typeof fetch {
  return (async (_url: unknown, init?: RequestInit) => {
    const enc = new TextEncoder();
    const signal = init?.signal;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const c of chunks) {
          if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
          if (signal?.aborted) {
            controller.error(new DOMException('aborted', 'AbortError'));
            return;
          }
          controller.enqueue(enc.encode(c));
        }
        controller.close();
      },
    });
    signal?.addEventListener('abort', () => undefined);
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

async function withFetch<T>(f: typeof fetch, run: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = f;
  try {
    return await run();
  } finally {
    globalThis.fetch = orig;
  }
}

test('SSE lines split across network chunks are joined before parsing', async () => {
  const seen: string[] = [];
  const out = await withFetch(
    streamingFetch(['data: {"choices":[{"delta":{"content":"Hel', 'lo"}}]}\n\ndata: {"choices":[{"delta":{"content":" world"}}]}\n', 'data: [DONE]\n']),
    () => generateLocalCpuLlmText(conn(), 's', 'u', { onToken: (t) => seen.push(t) })
  );
  assert.deepEqual(out, { ok: true, text: 'Hello world' });
  assert.deepEqual(seen, ['Hello', 'Hello world']);
});

test('Ollama NDJSON streams token by token and stops at done', async () => {
  const out = await withFetch(
    streamingFetch(['{"message":{"content":"A"},"done":false}\n{"message":{"content":"B"},"done":false}\n', '{"message":{"content":""},"done":true}\n']),
    () => generateLocalCpuLlmText(conn({ provider: 'ollama', endpointUrl: 'http://127.0.0.1:11434' }), 's', 'u', { onToken: () => undefined })
  );
  assert.equal(out.text, 'AB');
  assert.equal(out.ok, true);
});

test('Stop keeps what arrived and reports stopped', async () => {
  const ctrl = new AbortController();
  const out = await withFetch(
    streamingFetch(['{"message":{"content":"first "},"done":false}\n', '{"message":{"content":"second"},"done":false}\n'], 40),
    () =>
      generateLocalCpuLlmText(conn({ provider: 'ollama', endpointUrl: 'http://127.0.0.1:11434' }), 's', 'u', {
        onToken: (t) => {
          if (t.includes('first')) ctrl.abort();
        },
        signal: ctrl.signal,
      })
  );
  assert.equal(out.stopped, true);
  assert.equal(out.text, 'first');
});

test('a silent server times out with a plain message instead of hanging', async () => {
  const out = await withFetch(
    streamingFetch(['{"message":{"content":"x"},"done":false}\n', '{"message":{"content":"y"},"done":false}\n'], 200),
    () => generateLocalCpuLlmText(conn({ provider: 'ollama', endpointUrl: 'http://127.0.0.1:11434' }), 's', 'u', { onToken: () => undefined, idleMs: 60 })
  );
  assert.equal(out.ok, false);
  assert.match(out.error ?? '', /sent nothing for 0\.1 s/);
});

test('only plain-http loopback servers on allowed ports are reachable', async () => {
  assert.deepEqual(checkLocalModelEndpoint('http://127.0.0.1:8080/v1/'), { ok: true, base: 'http://127.0.0.1:8080/v1' });
  assert.equal(checkLocalModelEndpoint('http://localhost:11434').ok, true);
  assert.equal(checkLocalModelEndpoint('http://example.com:11434').ok, false);
  assert.equal(checkLocalModelEndpoint('https://127.0.0.1:8080').ok, false);
  const lm = checkLocalModelEndpoint('http://127.0.0.1:1234/v1');
  assert.equal(lm.ok, false);
  if (!lm.ok) assert.match(lm.error, /LM Studio set the server port to 8080/);
  let called = false;
  const out = await withFetch((async () => {
    called = true;
    return new Response('{}');
  }) as typeof fetch, () => generateLocalCpuLlmText(conn({ endpointUrl: 'http://10.0.0.5:8080/v1' }), 's', 'u'));
  assert.equal(called, false, 'no request leaves for a non-loopback address');
  assert.equal(out.ok, false);
});

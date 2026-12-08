// Deep OCR (optional): pure request/response logic for a PaddleOCR-VL model that the user runs
// themselves in llama.cpp (`llama-server`, OpenAI-compatible) or Ollama. Nothing is bundled and
// nothing is downloaded by Folio; Tesseract stays the built-in OCR. Kept free of DOM and fetch so
// it can be unit tested with `node --test`.

export type DeepOcrProvider = 'llamacpp' | 'ollama';

/** PaddleOCR-VL element prompts, as documented on the model card. */
export type DeepOcrTask = 'ocr' | 'table' | 'formula' | 'chart';

export const DEEP_OCR_PROMPTS: Record<DeepOcrTask, string> = {
  ocr: 'OCR:',
  table: 'Table Recognition:',
  formula: 'Formula Recognition:',
  chart: 'Chart Recognition:',
};

export const DEEP_OCR_TASK_LABELS: Record<DeepOcrTask, string> = {
  ocr: 'Text',
  table: 'Table',
  formula: 'Formula',
  chart: 'Chart',
};

export interface DeepOcrSettings {
  /** Off by default: Deep OCR runs only after the user turns it on in Configuration. */
  enabled: boolean;
  provider: DeepOcrProvider;
  endpointUrl: string;
  /** Model name as the local server knows it (Ollama tag, or llama-server alias). */
  model: string;
  /** Seconds to wait for one page. A ~1B model on CPU can need a minute or more. */
  timeoutSec: number;
}

export const DEEP_OCR_DEFAULT_ENDPOINTS: Record<DeepOcrProvider, string> = {
  llamacpp: 'http://127.0.0.1:8080',
  ollama: 'http://127.0.0.1:11434',
};

export const DEFAULT_DEEP_OCR_SETTINGS: DeepOcrSettings = {
  enabled: false,
  provider: 'llamacpp',
  endpointUrl: DEEP_OCR_DEFAULT_ENDPOINTS.llamacpp,
  model: 'PaddleOCR-VL',
  timeoutSec: 180,
};

/**
 * Ports the desktop app's content-security policy lets the reader reach (connect-src in
 * tauri.conf.json). Keeping the list fixed means the webview can never be pointed at another
 * local service; a configurable port would need a native, validated proxy command instead.
 */
const ALLOWED_PORTS = new Set(['8080', '11434']);
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost']);

export function normalizeDeepOcrSettings(raw: unknown): DeepOcrSettings {
  const d = DEFAULT_DEEP_OCR_SETTINGS;
  if (typeof raw !== 'object' || raw === null) return { ...d };
  const r = raw as Record<string, unknown>;
  const provider: DeepOcrProvider = r.provider === 'ollama' ? 'ollama' : 'llamacpp';
  const endpointUrl =
    typeof r.endpointUrl === 'string' && r.endpointUrl.trim()
      ? r.endpointUrl.trim()
      : DEEP_OCR_DEFAULT_ENDPOINTS[provider];
  const model = typeof r.model === 'string' && r.model.trim() ? r.model.trim() : d.model;
  const t = typeof r.timeoutSec === 'number' && Number.isFinite(r.timeoutSec) ? r.timeoutSec : d.timeoutSec;
  return {
    enabled: r.enabled === true,
    provider,
    endpointUrl,
    model,
    timeoutSec: Math.min(900, Math.max(15, Math.round(t))),
  };
}

/**
 * Checks that the endpoint is a loopback server on a port the app may reach. Returns the
 * normalized origin (no trailing slash, no `/v1`) or an error message for the user.
 */
export function validateDeepOcrEndpoint(url: string): { ok: true; base: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { ok: false, error: `"${url}" is not a valid address. Use e.g. http://127.0.0.1:8080.` };
  }
  if (parsed.protocol !== 'http:') {
    return { ok: false, error: 'Use a plain http:// address for a server on this computer.' };
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname)) {
    return {
      ok: false,
      error: 'Deep OCR only talks to a server on this computer (127.0.0.1 or localhost), so page images never leave it.',
    };
  }
  const port = parsed.port || '80';
  if (!ALLOWED_PORTS.has(port)) {
    return {
      ok: false,
      error: `Port ${port} is not allowed. Folio's security policy only lets the app reach ports 8080 (llama-server) and 11434 (Ollama) on this computer, so start your server on one of those (llama-server --port 8080, or Ollama's default).`,
    };
  }
  return { ok: true, base: `${parsed.protocol}//${parsed.hostname}:${port}` };
}

export interface DeepOcrHttpRequest {
  url: string;
  body: Record<string, unknown>;
}

/** Strips an optional `data:image/png;base64,` prefix. */
export function bareBase64(pngBase64OrDataUrl: string): string {
  const i = pngBase64OrDataUrl.indexOf('base64,');
  return i >= 0 ? pngBase64OrDataUrl.slice(i + 'base64,'.length) : pngBase64OrDataUrl;
}

export function buildDeepOcrModelsUrl(settings: DeepOcrSettings, base: string): string {
  return settings.provider === 'ollama' ? `${base}/api/tags` : `${base}/v1/models`;
}

export function buildDeepOcrRequest(
  settings: DeepOcrSettings,
  base: string,
  pngBase64: string,
  task: DeepOcrTask
): DeepOcrHttpRequest {
  const b64 = bareBase64(pngBase64);
  const prompt = DEEP_OCR_PROMPTS[task];
  if (settings.provider === 'ollama') {
    return {
      url: `${base}/api/chat`,
      body: {
        model: settings.model,
        stream: false,
        options: { temperature: 0 },
        messages: [{ role: 'user', content: prompt, images: [b64] }],
      },
    };
  }
  return {
    url: `${base}/v1/chat/completions`,
    body: {
      model: settings.model,
      temperature: 0,
      max_tokens: 4096,
      stream: false,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
            { type: 'text', text: prompt },
          ],
        },
      ],
    },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Pulls the model's text out of an Ollama or OpenAI-style reply; null if the shape is unknown. */
export function parseDeepOcrResponse(provider: DeepOcrProvider, json: unknown): string | null {
  if (!isRecord(json)) return null;
  if (provider === 'ollama') {
    if (isRecord(json.message) && typeof json.message.content === 'string') return json.message.content;
    return null;
  }
  if (Array.isArray(json.choices) && json.choices.length > 0) {
    const first = json.choices[0];
    if (isRecord(first) && isRecord(first.message) && typeof first.message.content === 'string') {
      return first.message.content;
    }
  }
  return null;
}

/** Model names from `/api/tags` (Ollama) or `/v1/models` (llama-server). */
export function parseDeepOcrModelList(json: unknown): string[] {
  const out: string[] = [];
  if (!isRecord(json)) return out;
  if (Array.isArray(json.models)) {
    for (const m of json.models) {
      if (isRecord(m) && typeof m.name === 'string') out.push(m.name);
      else if (isRecord(m) && typeof m.model === 'string') out.push(m.model);
    }
  }
  if (Array.isArray(json.data)) {
    for (const m of json.data) if (isRecord(m) && typeof m.id === 'string') out.push(m.id);
  }
  return Array.from(new Set(out));
}

/**
 * Ollama answers 404 for a model it has not pulled, so the name must match a listed tag
 * (`name` or `name:latest`). llama-server serves whatever model it was started with and
 * ignores the name, so any loaded model counts.
 */
export function deepOcrModelAvailable(settings: DeepOcrSettings, models: string[]): boolean {
  if (settings.provider === 'llamacpp') return models.length > 0;
  const want = settings.model.toLowerCase();
  return models.some((m) => {
    const have = m.toLowerCase();
    return have === want || have === `${want}:latest`;
  });
}

export function looksLikePaddleOcrVl(name: string): boolean {
  return /paddle.?ocr.?vl/i.test(name);
}

/**
 * Page render scale so the image stays near PaddleOCR-VL's default pixel budget (about one
 * megapixel); larger images are only downscaled by the server and cost upload time.
 */
export function deepOcrRenderScale(pageWidthPt: number, pageHeightPt: number, maxPixels = 1_000_000): number {
  const area = Math.max(1, pageWidthPt) * Math.max(1, pageHeightPt);
  const s = Math.sqrt(maxPixels / area);
  return Math.min(2, Math.max(0.75, Math.round(s * 100) / 100));
}

/** Removes wrapping code fences and trims, keeping the Markdown the model wrote. */
export function cleanDeepOcrMarkdown(text: string): string {
  let t = text.replace(/\r\n/g, '\n').trim();
  const fenced = /^```[a-zA-Z]*\n([\s\S]*?)\n```$/.exec(t);
  if (fenced) t = fenced[1].trim();
  return t;
}

/** Turns an HTTP failure into a message that says what the user can do about it. */
export function describeDeepOcrHttpError(settings: DeepOcrSettings, status: number, bodyText: string): string {
  const server = settings.provider === 'ollama' ? 'Ollama' : 'llama-server';
  const detail = bodyText.trim().slice(0, 200);
  if (settings.provider === 'ollama' && status === 404) {
    return `Ollama has no model named "${settings.model}". Pull a PaddleOCR-VL model and enter its exact name in Configuration.`;
  }
  if (status === 400 || status === 500 || status === 501) {
    if (/image|mmproj|multimodal|vision/i.test(detail)) {
      return `${server} could not read the page image (HTTP ${status}). Start it with the PaddleOCR-VL vision projector (--mmproj). ${detail}`;
    }
  }
  return `${server} returned HTTP ${status}${detail ? `: ${detail}` : ''}`;
}

export interface PersistedDeepOcrPage {
  markdown: string;
  task: DeepOcrTask;
  model: string;
  createdAt: string;
}

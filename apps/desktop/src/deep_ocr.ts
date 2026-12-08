// Deep OCR (optional): settings storage and HTTP calls to the user's own llama.cpp or Ollama
// server running a PaddleOCR-VL model. Every failure is reported; there is no silent fallback.
import {
  buildDeepOcrModelsUrl,
  buildDeepOcrRequest,
  cleanDeepOcrMarkdown,
  deepOcrModelAvailable,
  describeDeepOcrHttpError,
  looksLikePaddleOcrVl,
  normalizeDeepOcrSettings,
  parseDeepOcrModelList,
  parseDeepOcrResponse,
  validateDeepOcrEndpoint,
  type DeepOcrSettings,
  type DeepOcrTask,
} from './deep_ocr_core';
import { saveLocalJson } from './local_store';

const STORAGE_KEY = 'folio_deep_ocr_v1';

export function loadDeepOcrSettings(): DeepOcrSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizeDeepOcrSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeDeepOcrSettings(null);
  }
}

export function saveDeepOcrSettings(s: DeepOcrSettings): void {
  // On failure the settings still apply for this session, and the user is told.
  saveLocalJson(STORAGE_KEY, normalizeDeepOcrSettings(s), 'the Deep OCR settings');
}

function networkErrorMessage(settings: DeepOcrSettings, base: string): string {
  return settings.provider === 'ollama'
    ? `Could not reach Ollama at ${base}. Start Ollama, and if it is running, allow only this app by setting OLLAMA_ORIGINS="tauri://localhost,http://tauri.localhost" and restarting Ollama. Do not use "*": it lets any website you visit use your Ollama.`
    : `Could not reach llama-server at ${base}. Start it with a PaddleOCR-VL model, e.g. llama-server -m PaddleOCR-VL.gguf --mmproj PaddleOCR-VL-mmproj.gguf --port 8080 --temp 0.`;
}

export interface DeepOcrCheckResult {
  ok: boolean;
  models: string[];
  message: string;
}

/** Confirms the server answers and the configured model is there. Sends no image. */
export async function checkDeepOcrServer(settings: DeepOcrSettings): Promise<DeepOcrCheckResult> {
  const v = validateDeepOcrEndpoint(settings.endpointUrl);
  if (!v.ok) return { ok: false, models: [], message: v.error };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const resp = await fetch(buildDeepOcrModelsUrl(settings, v.base), { signal: ctrl.signal });
    if (!resp.ok) {
      return { ok: false, models: [], message: describeDeepOcrHttpError(settings, resp.status, await resp.text()) };
    }
    const models = parseDeepOcrModelList(await resp.json());
    if (!deepOcrModelAvailable(settings, models)) {
      return {
        ok: false,
        models,
        message:
          settings.provider === 'ollama'
            ? `Ollama is running but has no model named "${settings.model}". Installed: ${models.join(', ') || 'none'}.`
            : 'llama-server is running but reports no loaded model.',
      };
    }
    const named = settings.provider === 'ollama' ? settings.model : models[0];
    const warn = looksLikePaddleOcrVl(named)
      ? ''
      : ` "${named}" does not look like a PaddleOCR-VL model; Deep OCR prompts are written for PaddleOCR-VL.`;
    return { ok: true, models, message: `Connected. Model: ${named}.${warn}` };
  } catch {
    return { ok: false, models: [], message: networkErrorMessage(settings, v.base) };
  } finally {
    clearTimeout(timer);
  }
}

export type DeepOcrRunResult = { ok: true; markdown: string } | { ok: false; error: string; cancelled?: boolean };

/** Sends one page image to the local model and returns its Markdown, or an honest error. */
export async function runDeepOcrOnImage(
  settings: DeepOcrSettings,
  pngBase64: string,
  task: DeepOcrTask,
  signal?: AbortSignal
): Promise<DeepOcrRunResult> {
  if (!settings.enabled) return { ok: false, error: 'Deep OCR is off. Turn it on in Configuration (Shift+F1).' };
  const v = validateDeepOcrEndpoint(settings.endpointUrl);
  if (!v.ok) return { ok: false, error: v.error };
  const req = buildDeepOcrRequest(settings, v.base, pngBase64, task);
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, settings.timeoutSec * 1000);
  const onOuterAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onOuterAbort);
  try {
    const resp = await fetch(req.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      return { ok: false, error: describeDeepOcrHttpError(settings, resp.status, await resp.text()) };
    }
    const text = parseDeepOcrResponse(settings.provider, await resp.json());
    if (text === null) return { ok: false, error: 'The local server replied in an unexpected format.' };
    const markdown = cleanDeepOcrMarkdown(text);
    if (!markdown) return { ok: false, error: 'The model returned no text for this page.' };
    return { ok: true, markdown };
  } catch {
    if (signal?.aborted) return { ok: false, error: 'Deep OCR cancelled.', cancelled: true };
    if (timedOut) {
      return {
        ok: false,
        error: `No answer after ${settings.timeoutSec} s. CPU runs can be slow; raise the time limit in Configuration or use a GPU build.`,
      };
    }
    return { ok: false, error: networkErrorMessage(settings, v.base) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

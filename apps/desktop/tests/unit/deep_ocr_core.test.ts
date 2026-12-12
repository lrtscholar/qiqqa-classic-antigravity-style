import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDeepOcrModelsUrl,
  buildDeepOcrRequest,
  cleanDeepOcrMarkdown,
  deepOcrModelAvailable,
  deepOcrRenderScale,
  describeDeepOcrHttpError,
  normalizeDeepOcrSettings,
  parseDeepOcrModelList,
  parseDeepOcrResponse,
  validateDeepOcrEndpoint,
  type DeepOcrSettings,
} from '../../src/deep_ocr_core.ts';

const llama: DeepOcrSettings = {
  enabled: true,
  provider: 'llamacpp',
  endpointUrl: 'http://127.0.0.1:8080',
  model: 'PaddleOCR-VL',
  timeoutSec: 180,
};
const ollama: DeepOcrSettings = { ...llama, provider: 'ollama', endpointUrl: 'http://localhost:11434', model: 'paddleocr-vl:0.9b' };

test('Deep OCR is off by default and settings are clamped', () => {
  const d = normalizeDeepOcrSettings(null);
  assert.equal(d.enabled, false);
  assert.equal(d.provider, 'llamacpp');
  assert.equal(d.endpointUrl, 'http://127.0.0.1:8080');
  const o = normalizeDeepOcrSettings({ enabled: 'yes', provider: 'ollama', timeoutSec: 5 });
  assert.equal(o.enabled, false, 'only a real true turns it on');
  assert.equal(o.endpointUrl, 'http://127.0.0.1:11434');
  assert.equal(o.timeoutSec, 15);
  assert.equal(normalizeDeepOcrSettings({ timeoutSec: 99999 }).timeoutSec, 900);
});

test('only loopback servers on the CSP ports are allowed', () => {
  assert.deepEqual(validateDeepOcrEndpoint('http://127.0.0.1:8080/v1/'), { ok: true, base: 'http://127.0.0.1:8080' });
  assert.deepEqual(validateDeepOcrEndpoint('http://localhost:11434'), { ok: true, base: 'http://localhost:11434' });
  assert.equal(validateDeepOcrEndpoint('http://192.168.1.5:8080').ok, false);
  assert.equal(validateDeepOcrEndpoint('https://127.0.0.1:8080').ok, false);
  assert.equal(validateDeepOcrEndpoint('http://127.0.0.1:9000').ok, false);
  assert.equal(validateDeepOcrEndpoint('http://127.0.0.1').ok, false);
  assert.equal(validateDeepOcrEndpoint('not a url').ok, false);
});

test('llama-server request is an OpenAI chat call with the image and the PaddleOCR-VL prompt', () => {
  const r = buildDeepOcrRequest(llama, 'http://127.0.0.1:8080', 'data:image/png;base64,QUJD', 'table');
  assert.equal(r.url, 'http://127.0.0.1:8080/v1/chat/completions');
  assert.equal(r.body.temperature, 0);
  const msg = (r.body.messages as { content: { type: string; text?: string; image_url?: { url: string } }[] }[])[0];
  assert.equal(msg.content[0].image_url?.url, 'data:image/png;base64,QUJD');
  assert.equal(msg.content[1].text, 'Table Recognition:');
  assert.equal(buildDeepOcrModelsUrl(llama, 'http://127.0.0.1:8080'), 'http://127.0.0.1:8080/v1/models');
});

test('Ollama request uses /api/chat with a bare base64 image', () => {
  const r = buildDeepOcrRequest(ollama, 'http://localhost:11434', 'data:image/png;base64,QUJD', 'ocr');
  assert.equal(r.url, 'http://localhost:11434/api/chat');
  assert.equal(r.body.stream, false);
  assert.deepEqual(r.body.messages, [{ role: 'user', content: 'OCR:', images: ['QUJD'] }]);
  assert.equal(buildDeepOcrModelsUrl(ollama, 'http://localhost:11434'), 'http://localhost:11434/api/tags');
});

test('responses are parsed per provider and unknown shapes are rejected', () => {
  assert.equal(parseDeepOcrResponse('ollama', { message: { content: '| a |' } }), '| a |');
  assert.equal(parseDeepOcrResponse('llamacpp', { choices: [{ message: { content: '$x^2$' } }] }), '$x^2$');
  assert.equal(parseDeepOcrResponse('llamacpp', { message: { content: 'x' } }), null);
  assert.equal(parseDeepOcrResponse('ollama', 'oops'), null);
});

test('model availability: Ollama needs the exact tag, llama-server needs any loaded model', () => {
  const tags = parseDeepOcrModelList({ models: [{ name: 'paddleocr-vl:0.9b' }, { name: 'qwen3:0.6b' }] });
  assert.deepEqual(tags, ['paddleocr-vl:0.9b', 'qwen3:0.6b']);
  assert.equal(deepOcrModelAvailable(ollama, tags), true);
  assert.equal(deepOcrModelAvailable({ ...ollama, model: 'paddleocr-vl' }, tags), false);
  assert.equal(deepOcrModelAvailable({ ...ollama, model: 'qwen3' }, ['qwen3:latest']), true);
  assert.equal(deepOcrModelAvailable(llama, parseDeepOcrModelList({ data: [{ id: 'PaddleOCR-VL-1.6.gguf' }] })), true);
  assert.equal(deepOcrModelAvailable(llama, []), false);
});

test('render scale keeps a page near one megapixel', () => {
  const s = deepOcrRenderScale(612, 792);
  assert.ok(612 * s * 792 * s <= 1_010_000);
  assert.ok(612 * s * 792 * s > 800_000);
  assert.equal(deepOcrRenderScale(100, 100), 2);
  assert.equal(deepOcrRenderScale(5000, 5000), 0.75);
});

test('markdown cleanup strips a wrapping fence only', () => {
  assert.equal(cleanDeepOcrMarkdown('```markdown\n| a | b |\n```'), '| a | b |');
  assert.equal(cleanDeepOcrMarkdown('  text with ``` inside  '), 'text with ``` inside');
});

test('HTTP errors say what to do', () => {
  assert.match(describeDeepOcrHttpError(ollama, 404, 'not found'), /no model named "paddleocr-vl:0.9b"/);
  assert.match(describeDeepOcrHttpError(llama, 500, 'image input is not supported'), /--mmproj/);
  assert.equal(describeDeepOcrHttpError(llama, 503, ''), 'llama-server returned HTTP 503');
});

test('a blocked port explains the security policy', () => {
  const r = validateDeepOcrEndpoint('http://127.0.0.1:9000');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /security policy only lets the app reach ports 8080 .* and 11434/);
});

test('an unreachable Ollama suggests only the app origins, never "*"', async (t) => {
  const { checkDeepOcrServer } = await import('../../src/deep_ocr.ts');
  // A developer may have a running server with unrelated models installed.
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Connection refused'); });
  const r = await checkDeepOcrServer({ ...ollama, endpointUrl: 'http://127.0.0.1:11434' });
  assert.equal(r.ok, false);
  assert.match(r.message, /OLLAMA_ORIGINS="tauri:\/\/localhost,http:\/\/tauri\.localhost"/);
  assert.doesNotMatch(r.message, /OLLAMA_ORIGINS="\*"/);
});

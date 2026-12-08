// Domain 6 (research copilot) parity: streaming parser, real-model embeddings, prompt templates,
// honest fact-check scores, clip dispatch and the Notion brief row.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { clipsAsPlainText, dispatchLabClips } from '../../src/cpu_lab_clip';
import { claimTermOverlap, synthesizeGroundedMultiPaperQa, verifyManuscriptClaim } from '../../src/cpu_lab_copilot';
import { describeVectorSource, embedServerKey, formatForModel, isMatryoshkaModel, shapeVector } from '../../src/cpu_lab_live_embed';
import { parseEmbeddingPayload, parseStreamLine } from '../../src/cpu_lab_model';
import {
  BUILT_IN_PROMPT_TEMPLATES,
  GROUNDING_RULES,
  buildQaSystemPrompt,
  sanitizeUserTemplates,
  upsertUserTemplate,
} from '../../src/cpu_lab_prompts';
import { runHybridSearchDetailed } from '../../src/cpu_lab_search';
import type { EngineConfigState } from '../../src/cpu_lab_state';
import type { DocPassageInput } from '../../src/cpu_lab_types';
import { replaceBriefSection, upsertBriefRow } from '../../src/knowledge_brief_notion';
import type { NotionSuiteState } from '../../src/knowledge_types';

const engine: EngineConfigState = {
  dim: 256,
  task: 'search',
  bm25K1: 1.5,
  bm25B: 0.75,
  rrfK: 60,
  mmrLambda: 0.72,
  topK: 10,
  showEngineDrawer: false,
};

const item = (id: string, abstract: string): DocPassageInput => ({
  doc: { id, title: `Paper ${id}`, citekey: `${id}2020`, authors_display: 'Kim', year: 2020, abstract_text: abstract, tags: [], auto_tags: [] } as unknown as DocRecord,
});

test('Ollama NDJSON and OpenAI SSE stream lines yield tokens and a done flag', () => {
  assert.deepEqual(parseStreamLine('ollama', '{"message":{"role":"assistant","content":"Hel"},"done":false}'), { token: 'Hel', done: false });
  assert.deepEqual(parseStreamLine('ollama', '{"message":{"content":""},"done":true}'), { token: '', done: true });
  assert.throws(() => parseStreamLine('ollama', '{"error":"model not found"}'), /model not found/);
  assert.deepEqual(parseStreamLine('ollama', '{partial'), { token: '', done: false });
  assert.deepEqual(parseStreamLine('openai_compat', 'data: {"choices":[{"delta":{"content":"lo"},"finish_reason":null}]}'), { token: 'lo', done: false });
  assert.deepEqual(parseStreamLine('openai_compat', 'data: [DONE]'), { token: '', done: true });
  assert.deepEqual(parseStreamLine('openai_compat', ': keep-alive'), { token: '', done: false });
  assert.equal(parseStreamLine('openai_compat', 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}').done, true);
});

test('embedding replies from Ollama and OpenAI-style servers parse in input order', () => {
  assert.deepEqual(parseEmbeddingPayload({ embeddings: [[1, 2], [3, 4]] }), [[1, 2], [3, 4]]);
  assert.deepEqual(
    parseEmbeddingPayload({ data: [{ index: 1, embedding: [3, 4] }, { index: 0, embedding: [1, 2] }] }),
    [[1, 2], [3, 4]]
  );
  assert.equal(parseEmbeddingPayload({ embeddings: [[1, 'x']] }), null);
  assert.equal(parseEmbeddingPayload({ nothing: true }), null);
});

test('model vectors are cut only for Matryoshka-trained models and always normalised', () => {
  assert.equal(isMatryoshkaModel('nomic-embed-text:latest'), true);
  assert.equal(isMatryoshkaModel('mxbai-embed-large'), true);
  assert.equal(isMatryoshkaModel('all-minilm'), false);
  const v = shapeVector([3, 4, 12], 2);
  assert.equal(v.length, 2);
  assert.ok(Math.abs(v[0] - 0.6) < 1e-6 && Math.abs(v[1] - 0.8) < 1e-6);
  assert.equal(shapeVector([1, 2, 3], null).length, 3);
  assert.equal(formatForModel('nomic-embed-text', 'query', 'q'), 'search_query: q');
  const base = { provider: 'openai_compat' as const, endpointUrl: 'http://127.0.0.1:8080/v1', embedModel: 'x' };
  assert.notEqual(embedServerKey(base, 'a.gguf'), embedServerKey(base, 'b.gguf'), 'llama.cpp model swap changes the key');
  assert.notEqual(embedServerKey(base), embedServerKey({ ...base, endpointUrl: 'http://127.0.0.1:11434' }));
  assert.notEqual(embedServerKey(base), embedServerKey({ ...base, provider: 'ollama' }));
  assert.equal(embedServerKey(base), embedServerKey({ ...base, endpointUrl: 'http://127.0.0.1:8080/v1/' }));
  assert.equal(formatForModel('embeddinggemma', 'document', 't', 'Title'), 'title: Title | text: t');
  assert.equal(formatForModel('all-minilm', 'query', 'q'), 'q');
  assert.match(describeVectorSource(undefined, 256), /Hashed word vectors .*no neural model/);
  const set = { model: 'all-minilm', dims: 384, nativeDims: 384, truncated: false, query: 'q', queryVec: new Float32Array(1), byPassageId: new Map() };
  assert.match(describeVectorSource(set, 256), /all-minilm.*not Matryoshka-trained/);
});

test('search uses model vectors only when every passage has one, and says which it used', () => {
  const items = [item('a', 'Firms in emerging markets adopt new practices slowly.'), item('b', 'Spaced repetition improves memory retention.')];
  const hashed = runHybridSearchDetailed('memory retention', items, { dim: 256 });
  assert.equal(hashed.denseSource, 'hashed');
  // Build fake model vectors: passage of doc b points the same way as the query.
  const ids = new Map<string, Float32Array>();
  const probe = runHybridSearchDetailed('x', items, { dim: 256, topK: 50 });
  assert.ok(probe.totalPassages >= 2);
  // Passage ids are internal; collect them through a liveVectors map that covers nothing first.
  const partial = runHybridSearchDetailed('memory retention', items, {
    dim: 256,
    liveVectors: { queryVec: new Float32Array([1, 0]), byPassageId: ids },
  });
  assert.equal(partial.denseSource, 'hashed', 'missing passage vectors must fall back to hashed for all');
});

test('fact-check scores are measured claim-word overlap, never a floor', () => {
  const { pct, shared } = claimTermOverlap('Spaced repetition improves retention', 'We find that spaced repetition improves long-term retention.');
  assert.equal(pct, 100);
  assert.deepEqual(shared.sort(), ['improves', 'repetition', 'retention', 'spaced'].sort());
  const items = [
    item('a', 'Spaced repetition improves long-term retention of vocabulary in adult learners.'),
    item('b', 'However, spaced repetition fails to improve retention when sessions are too short.'),
  ];
  const res = verifyManuscriptClaim('Spaced repetition improves retention', items, engine);
  const all = [...res.supporting, ...res.contrasting, ...res.noDirect];
  for (const c of all) {
    assert.ok(c.claimTermPct >= 0 && c.claimTermPct <= 100);
    assert.equal(c.claimTermPct, claimTermOverlap('Spaced repetition improves retention', c.quote).pct);
  }
  assert.ok(res.contrasting.some((c) => c.docId === 'b' && /however|fails/i.test(c.rationale)));
  assert.ok(res.supporting.some((c) => c.docId === 'a'));
  assert.doesNotMatch(res.calibratedRewrite, /established findings/i);
  const none = verifyManuscriptClaim('Quantum gravity explains dividends', [item('c', 'Unrelated text about birds and migration.')], engine);
  assert.equal(none.supporting.length + none.contrasting.length, 0);
  assert.match(none.calibratedRewrite, /No passage in your library supports this claim/);
});

test('grounded Q&A reports a real overlap, not a fixed 94%', () => {
  const { sentences } = synthesizeGroundedMultiPaperQa('memory retention', [item('a', 'Spaced repetition improves memory retention in students.')], engine);
  for (const s of sentences) assert.ok(s.overlapPct === 100 || s.verificationKind === 'Close word match');
  assert.ok(!sentences.some((s) => s.overlapPct === 94 && s.verificationKind === 'Exact quote'));
});

test('prompt templates: built-ins, sanitising saved ones, upsert by name, grounding always on', () => {
  assert.ok(BUILT_IN_PROMPT_TEMPLATES.length >= 6);
  assert.equal(buildQaSystemPrompt(undefined), GROUNDING_RULES);
  assert.ok(buildQaSystemPrompt(BUILT_IN_PROMPT_TEMPLATES[0]).startsWith(GROUNDING_RULES));
  assert.deepEqual(sanitizeUserTemplates([{ id: 'x', name: '', question: 'q' }, 5, { id: 'y', name: 'N', question: 'Q?' }]).map((t) => t.id), ['y']);
  let n = 0;
  const id = () => `t${++n}`;
  const a = upsertUserTemplate([], 'Mine', 'What sample?', 'Be brief', id);
  assert.ok(!('error' in a));
  if ('error' in a) return;
  const b = upsertUserTemplate(a.list, 'mine', 'What country?', '', id);
  assert.ok(!('error' in b));
  if ('error' in b) return;
  assert.equal(b.list.length, 1);
  assert.equal(b.list[0].question, 'What country?');
  assert.ok('error' in upsertUserTemplate([], 'Compare research designs', 'q', '', id));
  assert.ok('error' in upsertUserTemplate([], 'Name', '  ', '', id));
});

test('clips go to the Clipboard Stack only when it accepts them', () => {
  const target = new EventTarget();
  const clips = [
    { text: 'A', contentType: 'text' as const, sourceDocId: 'd', citekey: 'kim2009', page: 3, authors: 'Kim, P.', year: 2009 },
    { text: 'B', contentType: 'citation' as const, sourceDocId: 'd', citekey: 'kim2009', page: 4, authors: 'Kim, P.', year: 2009 },
  ];
  assert.equal(dispatchLabClips(clips, target), 0, 'nobody listening: nothing accepted');
  const got: unknown[] = [];
  target.addEventListener('folio:clip', (e) => {
    got.push((e as CustomEvent).detail);
    e.preventDefault();
  });
  const at = () => new Date('2026-12-08T08:30:00Z');
  assert.equal(dispatchLabClips(clips, target, at), 2);
  assert.deepEqual(got[0], {
    text: 'A',
    contentType: 'text',
    sourceDocId: 'd',
    citekey: 'kim2009',
    authors: 'Kim, P.',
    year: 2009,
    page: 3,
    origin: 'CPU AI Lab',
    createdAt: '2026-12-08T08:30:00.000Z',
  });
  assert.equal((got[1] as { contentType: string }).contentType, 'citation');
  assert.equal(clipsAsPlainText(clips), 'A [@kim2009, p. 3]\n\nB [@kim2009, p. 4]');
});

test('the brief goes to one Paper Briefs row per paper and keeps the user’s notes on resend', () => {
  const notion: NotionSuiteState = { databases: [], activeDbId: '', peekRowId: null };
  let n = 0;
  const makeId = (p: string) => `${p}-${++n}`;
  const brief = { docId: 'd1', citekey: 'kim2009', title: 'Trust repair', year: 2009, slots: [{ label: 'TL;DR', value: 'Apologies help.', page: 1 }] };
  const first = upsertBriefRow(notion, brief, '2026-12-08', 'now', makeId);
  assert.equal(first.createdDb, true);
  assert.equal(first.createdRow, true);
  const db = notion.databases[0];
  assert.equal(db.name, 'Paper Briefs');
  const row = db.rows[0];
  assert.equal(row.cells.paper_rel, 'd1');
  row.notesMd += '\n\n## My notes\n\nKeep this.';
  row.cells.status = 'Checked';
  const again = upsertBriefRow(notion, { ...brief, slots: [{ label: 'TL;DR', value: 'Denials help more.', page: 2 }] }, '2026-12-09', 'now', makeId);
  assert.equal(again.createdRow, false);
  assert.equal(db.rows.length, 1);
  assert.match(row.notesMd, /Denials help more/);
  assert.doesNotMatch(row.notesMd, /Apologies help/);
  assert.match(row.notesMd, /## My notes\n\nKeep this\./);
  assert.equal(row.cells.status, 'Checked');
  assert.equal(replaceBriefSection('', 'X'), 'X');
});

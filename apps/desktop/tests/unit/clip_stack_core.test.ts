import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipTableText } from '../../src/clip_stack_capture';
import {
  MAX_CLIPS,
  addClip,
  clearUnpinned,
  diffClipChange,
  revertClipChange,
  clipCaptures,
  clipsToRows,
  collectionClips,
  createClipStackState,
  filterClips,
  formatClips,
  mergeClips,
  moveClip,
  moveClipsTo,
  normalizeClipText,
  paperGroups,
  parseClipStackState,
  queueCurrent,
  rangeIds,
  removeClips,
  setCollectionMode,
  startQueue,
  stepQueue,
  updateClip,
  type ClipInput,
  type ClipStackState,
} from '../../src/clip_stack_core';
import { makeReaderClip } from '../../src/reader_copy';
import { parseProvenanceUrl } from '../../src/research_bus_core';
import { moveCaptures } from '../../src/writing_ranges';
import type { DocRecord } from '../../src/bridge';

const smith: Partial<ClipInput> = {
  sourceDocId: 'doc-1',
  citekey: 'smith2020',
  authors: 'Smith, Jane; Jones, Alan',
  year: 2020,
  title: 'Absorptive Capacity in Practice: A Review',
  venue: 'Academy of Management Review',
};
const lee: Partial<ClipInput> = {
  sourceDocId: 'doc-2',
  citekey: 'lee2019',
  authors: 'Lee, Kim',
  year: 2019,
  title: 'Routines and Search',
  venue: 'Strategic Management Journal',
};

function build(inputs: ClipInput[]): ClipStackState {
  let s = createClipStackState();
  inputs.forEach((inp, i) => {
    s = addClip(s, inp, 1000 + i, `c${i + 1}`).state;
  });
  return s;
}

test('a Reader clip preserves the file as well as the paper and page through storage, merge and writing', () => {
  const paper = { id: 'paper', browserStoredPdf: true, browserPdfId: 'file-a' } as DocRecord;
  const clip = makeReaderClip(paper, false, 'same passage', 3, 'quote');
  assert.equal(clip.sourcePdfId, 'file-a');
  assert.equal(parseProvenanceUrl(clip.provenanceUrl)?.pdfId, 'file-a');
  const source = { sourceDocId: clip.sourceDocId, sourceLibraryId: 'default', page: clip.page, text: clip.text };
  const state = build([{ ...source, sourcePdfId: 'file-a' }, { ...source, sourcePdfId: 'file-b' },
    { ...source, sourcePdfId: 'file-a', text: 'other passage' }]);
  const restored = parseClipStackState(JSON.parse(JSON.stringify(state)))!;
  assert.deepEqual(restored.clips.map((c) => c.sourcePdfId), ['file-a', 'file-b', 'file-a']);
  assert.equal(addClip(restored, { ...source, sourcePdfId: 'file-b' }, 9000, 'other').duplicate, true);
  const mixed = mergeClips(restored, ['c1', 'c2'], 9100, 'mixed').clips[0];
  assert.equal(mixed.sourceDocId, null);
  assert.equal(mixed.sourcePdfId, undefined);
  assert.equal(mixed.page, null);
  assert.equal(mergeClips(restored, ['c1', 'c3'], 9100, 'single').clips[0].sourcePdfId, 'file-a');
  const pair = restored.clips.slice(0, 2);
  const body = formatClips(pair, 'plain', '');
  const ranges = clipCaptures(pair, 'plain', body, '');
  assert.deepEqual(ranges.map((r) => r.source?.pdfId), ['file-a', 'file-b']);
  assert.deepEqual(moveCaptures(body, 'x' + body, ranges)?.map((r) => r.source?.pdfId), ['file-a', 'file-b']);
  const damaged = parseClipStackState({ clips: [{ ...pair[0], sourcePdfId: '__proto__' }] })!.clips[0];
  assert.equal(damaged.text, source.text);
  assert.equal(damaged.sourceLibraryId, undefined);
});

test('PDF text is tidied: hyphenated line breaks joined, single breaks become spaces, paragraphs kept', () => {
  assert.equal(normalizeClipText('absorp-\ntive capacity\nmatters.\n\nSecond para.'), 'absorptive capacity matters.\n\nSecond para.');
  assert.equal(normalizeClipText('a\tb\n1\t2\n', 'table'), 'a\tb\n1\t2');
  assert.equal(normalizeClipText('   \n  '), '');
});

test('clips keep collection order; copies of the same passage from the same paper are moved, not duplicated', () => {
  let s = build([
    { ...smith, text: 'First passage', page: 3 },
    { ...lee, text: 'Second passage', page: 9 },
  ]);
  const again = addClip(s, { ...smith, text: 'First  passage', highlightColor: '#ffeb3b' }, 2000, 'x');
  assert.equal(again.duplicate, true);
  s = again.state;
  assert.deepEqual(
    s.clips.map((c) => c.text),
    ['Second passage', 'First passage']
  );
  assert.equal(s.clips[1].highlightColor, '#ffeb3b', 'a richer second copy fills in missing provenance');
  const off = addClip({ ...s, dedupe: false }, { ...smith, text: 'First passage' }, 3000, 'y');
  assert.equal(off.duplicate, false);
  assert.equal(off.state.clips.length, 3);
  assert.equal(addClip(s, { text: '  ' }, 1, 'z').clip, null, 'empty copies are ignored');
});

test('deduplication keeps case-sensitive units in quotations and plain text', () => {
  const quotes = ['5 mW', '5 MW', '5 mM', '5 mm', 'g', 'G', 'p', 'P'];
  const stack = build(quotes.map((text) => ({ ...smith, page: 3, text, contentType: 'quote' as const })));
  assert.deepEqual(stack.clips.map((clip) => clip.text), quotes);
  const repeated = addClip(stack, { ...smith, page: 3, text: '5   mW', contentType: 'text' }, 3000, 'again');
  assert.equal(repeated.duplicate, true);
  assert.equal(repeated.state.clips.length, quotes.length);
  assert.equal(repeated.state.clips.at(-1)?.text, '5 mW');
});

test('the stack is capped, dropping the oldest unpinned clips first', () => {
  let s = createClipStackState();
  s = addClip(s, { text: 'keep me', pinned: true }, 0, 'pin').state;
  for (let i = 0; i < MAX_CLIPS; i++) s = addClip(s, { text: `clip ${i}` }, i + 1, `c${i}`).state;
  assert.equal(s.clips.length, MAX_CLIPS);
  assert.ok(s.clips.some((c) => c.id === 'pin'));
  assert.ok(!s.clips.some((c) => c.id === 'c0'));
});

test('remove, clear (keeps pinned), update, move and reorder', () => {
  let s = build([{ text: 'a' }, { text: 'b', pinned: true }, { text: 'c' }, { text: 'd' }]);
  assert.deepEqual(clearUnpinned(s).clips.map((c) => c.id), ['c2']);
  assert.deepEqual(removeClips(s, ['c1', 'c3']).clips.map((c) => c.id), ['c2', 'c4']);
  s = updateClip(s, 'c1', { note: 'why', tags: [' method ', 'method', ''] });
  assert.equal(s.clips[0].note, 'why');
  assert.deepEqual(s.clips[0].tags, ['method']);
  assert.deepEqual(moveClip(s, 'c4', 0).clips.map((c) => c.id), ['c4', 'c1', 'c2', 'c3']);
  assert.deepEqual(moveClipsTo(s, ['c1', 'c3'], 2).clips.map((c) => c.id), ['c2', 'c4', 'c1', 'c3']);
});

test('merging clips from one paper keeps provenance and turns pages into a range', () => {
  let s = build([
    { ...smith, text: 'Part one.', page: 4 },
    { ...lee, text: 'Other paper.', page: 2 },
    { ...smith, text: 'Part two.', page: 6 },
  ]);
  const merged = mergeClips(s, ['c1', 'c3'], 5000, 'm');
  assert.deepEqual(merged.clips.map((c) => c.id), ['m', 'c2']);
  assert.equal(merged.clips[0].text, 'Part one.\n\nPart two.');
  assert.equal(merged.clips[0].citekey, 'smith2020');
  assert.equal(merged.clips[0].page, 4);
  assert.equal(merged.clips[0].pageEnd, 6);
  s = mergeClips(s, ['c1', 'c2'], 5000, 'mix');
  assert.equal(s.clips[0].citekey, '', 'clips from different papers lose single-paper provenance');
});

test('filters, Shift+Click ranges and paper groups', () => {
  const s = build([
    { ...smith, text: 'Learning by doing', tags: ['mechanism'] },
    { ...lee, text: 'Search routines', contentType: 'quote' },
    { text: 'E = mc^2', contentType: 'equation', pinned: true },
  ]);
  assert.deepEqual(filterClips(s.clips, { query: 'smith2020' }).map((c) => c.id), ['c1']);
  assert.deepEqual(filterClips(s.clips, { type: 'equation' }).map((c) => c.id), ['c3']);
  assert.deepEqual(filterClips(s.clips, { tag: 'mechanism' }).map((c) => c.id), ['c1']);
  assert.deepEqual(filterClips(s.clips, { pinnedOnly: true }).map((c) => c.id), ['c3']);
  assert.deepEqual(rangeIds(['a', 'b', 'c', 'd'], 'c', 'a'), ['a', 'b', 'c']);
  assert.deepEqual(
    paperGroups(s.clips).map((g) => g.label),
    ['Smith & Jones (2020)', 'Lee (2019)', 'No source paper']
  );
});

test('paste formats', () => {
  const s = build([
    { ...smith, text: 'Absorptive capacity grows with prior knowledge.', page: 4, note: 'core claim' },
    { ...lee, text: 'Routines encode search.', page: 12 },
    { ...smith, text: 'It is path dependent.', page: 5 },
  ]);
  const clips = s.clips;
  assert.equal(
    formatClips(clips, 'bulleted'),
    [
      '- “Absorptive capacity grows with prior knowledge.” [@smith2020, p. 4]',
      '- “Routines encode search.” [@lee2019, p. 12]',
      '- “It is path dependent.” [@smith2020, p. 5]',
    ].join('\n')
  );
  assert.equal(
    formatClips(clips.slice(0, 1), 'obsidian'),
    '> “Absorptive capacity grows with prior knowledge.”\n> — [[@smith2020]] (p. 4)\n> *core claim*'
  );
  assert.equal(formatClips(clips.slice(0, 2), 'plain', ' | '), 'Absorptive capacity grows with prior knowledge. | Routines encode search.');
  const outline = formatClips(clips, 'outline');
  assert.match(outline, /^1\. Smith & Jones \(2020\) — Absorptive Capacity in Practice: A Review \[@smith2020\]\n {3}1\.1 “Absorptive/);
  assert.match(outline, /\n {3}1\.2 “It is path dependent\.” \(p\. 5\)\n2\. Lee \(2019\)/);
  assert.equal(
    formatClips(clips.slice(0, 1), 'tsv'),
    'Paper\tPage\tExcerpt\tNote\nSmith & Jones (2020)\t4\tAbsorptive capacity grows with prior knowledge.\tcore claim'
  );
  assert.match(formatClips(clips.slice(1, 2), 'mdtable'), /\| Lee \(2019\) \[@lee2019\] \| 12 \| Routines encode search\. \|  \|$/);

  const apa = formatClips(clips, 'apa');
  assert.match(apa, /“Absorptive capacity grows with prior knowledge\.” \(Smith & Jones, 2020, p\. 4\)/);
  assert.match(apa, /References\n\nLee, K\. \(2019\)\. Routines and search\. \*Strategic Management Journal\*\.\n\nSmith, J\., & Jones, A\. \(2020\)\. Absorptive capacity in practice: A review\. \*Academy of Management Review\*\./);

  const ieee = formatClips(clips, 'ieee');
  assert.match(ieee, /“Routines encode search\.” \[2, p\. 12\]/);
  assert.match(ieee, /“It is path dependent\.” \[1, p\. 5\]/);
  assert.match(ieee, /\[1\] J\. Smith and A\. Jones, “Absorptive Capacity in Practice: A Review,” \*Academy of Management Review\*, 2020\./);

  const chicago = formatClips(clips, 'chicago');
  assert.match(chicago, /\[\^1\]: Jane Smith and Alan Jones, “Absorptive Capacity in Practice: A Review,” \*Academy of Management Review\* \(2020\): 4\./);
  assert.match(chicago, /\[\^3\]: Smith and Jones, “Absorptive Capacity in Practice”, 5\./, 'repeat sources get a short note');
});

test('clips without a source paper still format cleanly', () => {
  const s = build([{ text: 'A loose thought' }, { text: '\\beta_1 > 0', contentType: 'equation' }]);
  assert.equal(formatClips(s.clips, 'apa'), '“A loose thought”\n\n\\beta_1 > 0');
  assert.equal(formatClips(s.clips, 'bulleted'), '- “A loose thought”\n- $\\beta_1 > 0$');
  assert.equal(formatClips(s.clips.slice(1), 'obsidian'), '> $$\n> \\beta_1 > 0\n> $$');
  assert.equal(formatClips(s.clips, 'outline'), '1. A loose thought\n2. \\beta_1 > 0');
  assert.equal(formatClips([], 'plain'), '');
});

test('spreadsheet rows', () => {
  const s = build([{ ...smith, text: 'x\ty', page: 2, tags: ['a', 'b'] }]);
  assert.deepEqual(clipsToRows(s.clips), [
    ['Paper', 'Citekey', 'Page', 'Excerpt', 'Note', 'Type', 'Tags'],
    ['Smith & Jones (2020)', 'smith2020', '2', 'x\ty', '', 'text', 'a, b'],
  ]);
});

test('Collection Mode collects clips copied after it was turned on', () => {
  let s = build([{ text: 'before' }]);
  s = setCollectionMode(s, true, 1500);
  s = addClip(s, { text: 'one' }, 1600, 'n1').state;
  s = addClip(s, { text: 'two' }, 1700, 'n2').state;
  s = addClip(s, { text: 'before' }, 1800, 'dup').state;
  assert.deepEqual(collectionClips(s).map((c) => c.text), ['one', 'two', 'before']);
  assert.deepEqual(collectionClips(setCollectionMode(s, false, 2000)), []);
});

test('FIFO paste queue walks the clips in order and survives deletions', () => {
  let s = build([{ text: 'a' }, { text: 'b' }, { text: 'c' }]);
  s = startQueue(s, ['c1', 'c2', 'c3', 'ghost']);
  assert.equal(queueCurrent(s)?.text, 'a');
  s = stepQueue(s);
  assert.equal(queueCurrent(s)?.text, 'b');
  s = removeClips(s, ['c2']);
  assert.equal(queueCurrent(s)?.text, 'c', 'deleting the current clip moves to the next one');
  assert.equal(stepQueue(s, -1).queue?.index, 0);
  assert.equal(stepQueue(s).queue, null, 'stepping past the last clip ends the queue');
});

test('stored data is validated; unknown shapes are rejected so the loader can keep them safe', () => {
  assert.equal(parseClipStackState(null), null);
  assert.equal(parseClipStackState({ clips: 'nope' }), null);
  const s = build([{ ...smith, text: 'kept', page: 2 }]);
  const round = parseClipStackState(JSON.parse(JSON.stringify({ ...s, format: 'bogus', queue: { ids: ['c1', 'x'], index: 0 } })));
  assert.ok(round);
  assert.equal(round.format, 'bulleted');
  assert.deepEqual(round.queue, { ids: ['c1'], index: 0 });
  assert.equal(round.clips[0].page, 2);
  const bad = parseClipStackState({ clips: [{ id: 'a', text: 't', imageDataUrl: 'javascript:alert(1)', contentType: 'weird' }] });
  assert.equal(bad?.clips[0].imageDataUrl, null);
  assert.equal(bad?.clips[0].contentType, 'text');
});

test('equations and tables keep case, tabs, exact layout and type across duplicate detection and undo', () => {
  const items: ClipInput[] = [
    ...['x_i', 'X_i', 'a  b', 'a b'].map((text) => ({ text, contentType: 'equation' as const })),
    ...['x_i', 'a\tb c', 'a b\tc', 'a\tb c\t', 'a\nb c', 'a b c'].map((text) => ({ text, contentType: 'table' as const })),
    { text: 'x_i' },
  ];
  const state = build(items);
  assert.deepEqual(state.clips.map((c) => c.text), items.map((c) => c.text));
  const repeat = addClip(state, items[1], 2000, 'repeat');
  assert.equal(repeat.duplicate, true);
  assert.equal(repeat.clip?.text, 'X_i');
  const later = removeClips(state, ['c2', 'c7']);
  const undone = revertClipChange(later, diffClipChange(state, later));
  assert.equal(undone.folded, 0);
  assert.equal(undone.restored, 2);
  assert.deepEqual(undone.state.clips, state.clips);
  assert.equal(clipTableText([['x', 'y', ''], ['a\nb', '"c"', 'd\te']]), 'x\ty\t\n"a\nb"\t"""c"""\t"d\te"');
  assert.notEqual(clipTableText([['a', 'b']]), clipTableText([['a\tb']]));
  assert.equal(clipTableText([['hello'], null]), undefined);
});

test('joining rich clips keeps all originals, even through reload, and cannot evict a third clip', () => {
  const a = build([
    { text: 'A', contentType: 'equation', pinned: true, note: 'Paper A' },
    { text: 'B', contentType: 'table', pinned: true, note: 'Paper B' },
  ]);
  const joined = mergeClips(a, ['c1', 'c2'], 9000, 'j');
  assert.equal(joined.clips.length, 3);
  assert.equal(joined.clips[0].contentType, 'text');
  assert.equal(joined.clips[0].text, 'A\n\nB');
  assert.equal(joined.clips[0].pinned, false);
  assert.deepEqual(parseClipStackState(JSON.parse(JSON.stringify(joined)))?.clips.slice(1), a.clips);
  assert.deepEqual(revertClipChange(joined, diffClipChange(a, joined)).state.clips, a.clips);
  const all = { ...a, clips: [...a.clips, ...Array.from({ length: MAX_CLIPS - 2 }, (_, i) => ({ ...a.clips[1], id: 'k' + i }))] };
  assert.equal(mergeClips(all, ['c1', 'c2'], 9000, 'j'), all);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addClip, createClipStackState, formatClips, PASTE_FORMATS, type Clip, type PasteFormatId,
} from '../../src/clip_stack_core';
import { canPasteInNote, selectedOutput, stackOutput } from '../../src/clip_stack_output';

const quote = addClip(createClipStackState(), {
  text: 'A systematic review', sourceDocId: 'doc-asreview', sourceLibraryId: 'default',
  citekey: 'vandeschoot2021open', page: 3, contentType: 'quote', note: 'Read again',
}, 1, 'a').clip!;
const owns = (c: Clip) => c.sourceLibraryId === 'default' && c.sourceDocId === quote.sourceDocId &&
  c.citekey === quote.citekey;
const unrelated = '[@ye2022stochastic]';
const allowed = (clips: Clip[], format: PasteFormatId, text = formatClips(clips, format)) =>
  canPasteInNote(text, clips, format, owns);

for (const { id } of PASTE_FORMATS) {
  test(id + ' keeps generated labels and never promotes literal citations in a local quote', () => {
    // No author name exercises the @key fallback in tables, APA and outlines.
    assert.equal(allowed([quote], id), true);
    const body = { ...quote, id: 'b', text: 'This token is cited literally: ' + unrelated };
    assert.ok(formatClips([body], id).includes(unrelated));
    assert.equal(allowed([body], id), false);
    assert.equal(allowed([quote, body], id), false, 'second excerpt, even when grouped by paper');
    assert.equal(allowed([{ ...body, text: '[[@' + quote.citekey + ']]' }], id), false,
      'a quotation that exactly repeats a generated label remains a quotation');
    for (const field of ['note', 'title', 'venue', 'authors']) {
      const clip = { ...quote, [field]: unrelated };
      const rendered = formatClips([clip], id);
      assert.equal(allowed([clip], id), !rendered.includes('@ye2022stochastic'), field);
    }
  });
}

test('ordinary editors require the exact rendering and verified local owners for all generated tags', () => {
  for (const id of ['bulleted', 'obsidian', 'mdtable', 'outline'] as const) {
    const text = formatClips([quote], id);
    assert.equal(allowed([quote], id, text.replace(/\n/g, '\r\n')), true);
    assert.equal(allowed([quote], id, text + unrelated), false);
    assert.equal(allowed([quote], id, text.replace(quote.text, 'Changed')), false);
    assert.equal(allowed([quote, { ...quote, sourceLibraryId: 'foreign' }], id), false);
    assert.equal(allowed([{ ...quote, sourceDocId: null }], id), false);
    assert.equal(allowed([], id, text), false);
  }
  for (const citekey of ['known] [@other', 'known@other', 'known.', 'known:']) {
    const clips = [{ ...quote, citekey }];
    assert.equal(canPasteInNote(formatClips(clips, 'obsidian'), clips, 'obsidian', () => true), false);
  }
});

test('a partial selection cannot complete a citation across the caret or borrow its preview owner', () => {
  const preview = stackOutput([quote], { ...createClipStackState(), format: 'obsidian' });
  const key = quote.citekey;
  const part = selectedOutput(key, preview);
  assert.equal(part.text, key);
  assert.deepEqual(part.clips, []);
  assert.equal(part.format, 'plain');
  assert.equal(canPasteInNote(part.text, [], 'plain', owns, 'Draft [@', ']'), false);
  assert.equal(canPasteInNote('@', [], 'plain', owns, 'Draft [', key + ']'), false);
  assert.equal(canPasteInNote('2021', [], 'plain', owns, 'Draft @vandeschoot', 'open'), false);
  assert.equal(canPasteInNote('[title]]', [], 'plain', owns, 'Draft ['), false);
  assert.equal(canPasteInNote('Ordinary prose', [], 'plain', owns, unrelated + ' ', ' [@authored]'), true);
  assert.equal(canPasteInNote(preview.text, preview.clips, preview.format, owns, unrelated + '\n', ' [@authored]'), true);
});

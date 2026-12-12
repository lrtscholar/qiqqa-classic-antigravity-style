import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addClip, CLIP_DRAG_MIME, createClipStackState, formatClips, PASTE_FORMATS, type Clip, type PasteFormatId,
} from '../../src/clip_stack_core';
import { clipDropCaret, setClipDragData } from '../../src/clip_stack_list';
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

test('a card handle cannot send loose text if the transfer drops or refuses the source type', () => {
  const clips = [quote, { ...quote, id: 'peer', sourceLibraryId: 'peer-B' }];
  for (const failure of ['none', 'silent', 'throws', 'plain refused', 'source lost']) {
    const payload = new Map<string, string>();
    const data = {
      get types() { return Array.from(payload.keys()); },
      setData(type: string, value: string) {
        if (type === CLIP_DRAG_MIME && failure === 'throws') throw new DOMException('Unavailable');
        if (type === CLIP_DRAG_MIME && failure === 'silent') return;
        if (type === 'text/plain' && failure === 'plain refused') return;
        if (type === 'text/plain' && failure === 'source lost') payload.clear();
        payload.set(type, value);
      },
      clearData() { payload.clear(); },
    };
    assert.equal(setClipDragData(data, clips, 'obsidian', '\n'), failure === 'none', failure);
    if (failure === 'none') {
      assert.equal(payload.get('text/plain'), formatClips(clips, 'obsidian'));
      assert.deepEqual(JSON.parse(payload.get(CLIP_DRAG_MIME)!).map((c: Clip) => c.sourceLibraryId), ['default', 'peer-B']);
    } else assert.equal(payload.size, 0, failure);
  }
});

const pointer = { clientX: 93, clientY: 121 };
function dropTarget(control: boolean) {
  const doc: {
    caretPositionFromPoint?: (x: number, y: number) => Pick<CaretPosition, 'offsetNode' | 'offset'> | null;
    caretRangeFromPoint?: () => Pick<Range, 'startContainer' | 'startOffset'>;
  } = {};
  const text = { nodeType: 3, textContent: 'abcdef' } as Text;
  const field = {
    matches: () => control, ownerDocument: doc, value: text.textContent, selectionStart: 0, selectionEnd: 5,
    childNodes: [text], contains: (node: Node) => node === text || node === field,
  } as unknown as HTMLElement;
  return { doc, field, text };
}

test('a control drop uses the pointer offset, including zero, regardless of its remembered selection', () => {
  const { doc, field } = dropTarget(true);
  for (const offset of [0, 2, 6]) {
    doc.caretPositionFromPoint = (x, y) => x === pointer.clientX && y === pointer.clientY ? { offsetNode: field, offset } : null;
    assert.deepEqual(clipDropCaret(field, pointer), { node: field, offset, fallback: false });
  }
});

test('missing, stale, out-of-bounds or structural control positions append to the entire value', () => {
  const { doc, field, text } = dropTarget(true);
  const fallback = { node: field, offset: 6, fallback: true };
  doc.caretRangeFromPoint = () => ({ startContainer: field, startOffset: 0 });
  assert.deepEqual(clipDropCaret(field, pointer), fallback);
  doc.caretPositionFromPoint = () => ({ offsetNode: text, offset: 1 });
  assert.deepEqual(clipDropCaret(field, pointer), fallback);
  for (const offset of [-1, 1.5, 7, NaN]) {
    doc.caretPositionFromPoint = () => ({ offsetNode: field, offset });
    assert.deepEqual(clipDropCaret(field, pointer), fallback);
  }
  doc.caretPositionFromPoint = () => { throw new Error('Lookup refused'); };
  assert.deepEqual(clipDropCaret(field, pointer), fallback);
});

test('a rich editor accepts only its own DOM positions and otherwise appends after the last child', () => {
  const { doc, field, text } = dropTarget(false);
  const foreign = dropTarget(false).text;
  assert.deepEqual(clipDropCaret(field, pointer), { node: field, offset: 1, fallback: true });
  doc.caretRangeFromPoint = () => ({ startContainer: text, startOffset: 4 });
  assert.deepEqual(clipDropCaret(field, pointer), { node: text, offset: 4, fallback: false });
  doc.caretPositionFromPoint = () => ({ offsetNode: text, offset: 2 });
  assert.deepEqual(clipDropCaret(field, pointer), { node: text, offset: 2, fallback: false });
  doc.caretPositionFromPoint = () => ({ offsetNode: foreign, offset: 2 });
  assert.deepEqual(clipDropCaret(field, pointer), { node: field, offset: 1, fallback: true });
});

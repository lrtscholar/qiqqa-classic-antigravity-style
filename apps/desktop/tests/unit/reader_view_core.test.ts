import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildSpeechMap,
  cropScaleMultipliers,
  cueIndexAt,
  detectContentMargins,
  pagePositionAt,
  partIndexAt,
  rotateCrop,
  samplePages,
  scrollTopForPosition,
  unionMarginCrop,
  viewCrop,
  widenCropToFit,
  wordRangeAt,
} from '../../src/reader_view_core';
import {
  applyLayout,
  propagatePageDelta,
  removeLayout,
  snapshotLayout,
  upsertLayout,
  validateLayouts,
} from '../../src/split_presets_core';
import type { SplitPaneConfig, SplitWorkspaceState } from '../../src/split_workspace_state';

function page(w: number, h: number, ink: [number, number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  const [x0, y0, x1, y1] = ink;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const o = (y * w + x) * 4;
      px[o] = px[o + 1] = px[o + 2] = 20;
    }
  return px;
}

test('detectContentMargins finds the printed box and ignores specks', () => {
  const px = page(100, 200, [10, 20, 89, 179]);
  // A lone speck in the margin must not count as content.
  const o = (5 * 100 + 3) * 4;
  px[o] = px[o + 1] = px[o + 2] = 0;
  const m = detectContentMargins(px, 100, 200)!;
  assert.deepEqual(m, { l: 0.1, t: 0.1, r: 0.1, b: 0.1 });
  assert.equal(detectContentMargins(new Uint8ClampedArray(100 * 200 * 4).fill(255), 100, 200), null);
});

test('unionMarginCrop keeps the smallest margin per side, pads and refuses over-cropping', () => {
  const c = unionMarginCrop([{ l: 0.1, t: 0.08, r: 0.12, b: 0.1 }, { l: 0.14, t: 0.05, r: 0.1, b: 0.2 }, null])!;
  assert.deepEqual(c, { l: 0.085, t: 0.035, r: 0.085, b: 0.085 });
  assert.deepEqual(unionMarginCrop([{ l: 0.35, t: 0.1, r: 0.32, b: 0.1 }], 0), { l: 0.3, t: 0.1, r: 0.3, b: 0.1 });
  assert.equal(unionMarginCrop([{ l: 0.005, t: 0.005, r: 0.005, b: 0.005 }]), null);
  assert.equal(unionMarginCrop([null]), null);
  assert.deepEqual(cropScaleMultipliers({ l: 0.1, r: 0.1, t: 0, b: 0.5 }), { w: 1.25, h: 2 });
  assert.deepEqual(cropScaleMultipliers(null), { w: 1, h: 1 });
});

test('buildSpeechMap and partIndexAt map utterance offsets back to text-layer parts', () => {
  const m = buildSpeechMap(['Hello', '', 'brave  new', 'world-', 'wide']);
  assert.equal(m.text, 'Hello brave new world-wide ');
  assert.equal(partIndexAt(m, 0), 0);
  assert.equal(partIndexAt(m, 6), 2);
  assert.equal(partIndexAt(m, m.text.indexOf('world')), 3);
  assert.equal(partIndexAt(m, m.text.indexOf('wide')), 4);
  assert.deepEqual(wordRangeAt(m.text, 8), [6, 11]);
});

test('cueIndexAt follows timed word cues', () => {
  const cues = [
    { start_ms: 0, end_ms: 200 },
    { start_ms: 250, end_ms: 500 },
  ];
  assert.equal(cueIndexAt(cues, 100), 0);
  assert.equal(cueIndexAt(cues, 300), 1);
  assert.equal(cueIndexAt(cues, 2000), -1);
});

test('pagePositionAt and scrollTopForPosition round-trip a reading position', () => {
  const a = [
    { page: 1, top: 0, height: 1000 },
    { page: 2, top: 1020, height: 1000 },
  ];
  const b = [
    { page: 1, top: 0, height: 500 },
    { page: 2, top: 510, height: 500 },
  ];
  const pos = pagePositionAt(a, 1520)!;
  assert.deepEqual(pos, { page: 2, frac: 0.5 });
  assert.equal(scrollTopForPosition(b, pos.page, pos.frac, 100), 660);
  assert.equal(scrollTopForPosition(b, 9, 0, 0), null);
});

function pane(id: string, extra: Partial<SplitPaneConfig> = {}): SplitPaneConfig {
  return { id, kind: 'doc', docId: 'd1', page: 1, zoom: 1, noteId: 'n1', notebookId: 'nb1', inkPage: 0, penOnly: false, citEdgeFilter: 'all', ...extra };
}

test('named layouts snapshot, upsert by name, remove and validate', () => {
  const ws: SplitWorkspaceState = { preset: 'triple', splitX: 40, splitYLeft: 50, splitYRight: 60, panes: [pane('p0'), pane('p1', { kind: 'note' })] };
  const snap = snapshotLayout(ws, '  Lit review  ', new Date('2026-01-01T00:00:00Z'));
  assert.equal(snap.name, 'Lit review');
  let list = upsertLayout([], snap);
  list = upsertLayout(list, { ...snap, name: 'LIT REVIEW', splitX: 30 });
  assert.equal(list.length, 1);
  assert.equal(list[0].splitX, 30);
  assert.deepEqual(removeLayout(list, 'lit review'), []);
  assert.equal(validateLayouts({}), null);
  assert.equal(validateLayouts([{ name: 'x', preset: 'bogus', panes: [] }]), null);
  assert.equal(validateLayouts([{ ...snap, splitX: 500 }])![0].splitX, 82);
});

test('applyLayout keeps current records when the saved ones are gone', () => {
  const ws: SplitWorkspaceState = { preset: 'single', splitX: 50, splitYLeft: 50, splitYRight: 50, panes: [pane('p0', { docId: 'cur', page: 3 }), pane('p1')] };
  const saved = snapshotLayout({ ...ws, preset: 'split-v', panes: [pane('x0', { docId: 'gone', page: 9 }), pane('x1', { kind: 'ink', notebookId: 'nb1' })] }, 'A');
  const replaced = applyLayout(ws, saved, { doc: (id) => id !== 'gone', note: () => true, notebook: () => true });
  assert.equal(replaced, 1);
  assert.equal(ws.preset, 'split-v');
  assert.deepEqual([ws.panes[0].id, ws.panes[0].docId, ws.panes[0].page], ['p0', 'cur', 3]);
  assert.equal(ws.panes[1].kind, 'ink');
});

test('propagatePageDelta moves linked document panes together', () => {
  const panes = [pane('a', { page: 4 }), pane('b', { page: 10 }), pane('c', { kind: 'note', page: 1 })];
  assert.deepEqual(propagatePageDelta(panes, { a: 3, b: 10, c: 1 }, () => 10), []);
  assert.equal(panes[1].page, 10);
  panes[1].page = 9;
  assert.deepEqual(propagatePageDelta(panes, { a: 4, b: 10, c: 1 }, () => 10), ['a']);
  assert.equal(panes[0].page, 3);
});

test('samplePages spreads up to 8 samples and always includes the title page', () => {
  assert.deepEqual(samplePages(1), [1]);
  assert.deepEqual(samplePages(3), [1, 2, 3]);
  const many = samplePages(200);
  assert.equal(many.length, 8);
  assert.equal(many[0], 1);
  assert.equal(many[many.length - 1], 200);
  assert.ok(many.every((p, i) => i === 0 || p > many[i - 1]));
  assert.deepEqual(samplePages(5), [1, 2, 3, 4, 5]);
});

test('widenCropToFit narrows only the sides where a page has ink inside the crop', () => {
  const crop = { l: 0.1, t: 0.08, r: 0.1, b: 0.08 };
  assert.equal(widenCropToFit(crop, { l: 0.12, t: 0.1, r: 0.15, b: 0.1 }), null);
  assert.equal(widenCropToFit(crop, null), null);
  // A title page whose keyword line reaches 4% from the right edge.
  assert.deepEqual(widenCropToFit(crop, { l: 0.12, t: 0.1, r: 0.04, b: 0.1 }), { l: 0.1, t: 0.08, r: 0.025, b: 0.08 });
  assert.deepEqual(widenCropToFit(crop, { l: 0.005, t: 0.1, r: 0.2, b: 0.1 }), { l: 0, t: 0.08, r: 0.1, b: 0.08 });
});

test('applyLayout counts each missing note and notebook, and ignores panes beyond the workspace', () => {
  const ws: SplitWorkspaceState = { preset: 'single', splitX: 50, splitYLeft: 50, splitYRight: 50, panes: [pane('p0', { kind: 'note', noteId: 'n-cur' }), pane('p1', { kind: 'ink', notebookId: 'nb-cur' })] };
  const saved = snapshotLayout(
    { ...ws, preset: 'quad', splitX: 30, panes: [pane('x0', { kind: 'note', noteId: 'n-gone' }), pane('x1', { kind: 'ink', notebookId: 'nb-gone' }), pane('x2', { docId: 'd' })] },
    'B'
  );
  const replaced = applyLayout(ws, saved, { doc: () => true, note: (id) => id !== 'n-gone', notebook: (id) => id !== 'nb-gone' });
  assert.equal(replaced, 2);
  assert.equal(ws.panes.length, 2);
  assert.equal(ws.panes[0].noteId, 'n-cur');
  assert.equal(ws.panes[1].notebookId, 'nb-cur');
  assert.equal(ws.splitX, 30);
});

test('propagatePageDelta clamps to each document length and ignores ambiguous moves', () => {
  const panes = [pane('a', { page: 6, docId: 'long' }), pane('b', { page: 2, docId: 'short' })];
  assert.deepEqual(propagatePageDelta(panes, { a: 1, b: 2 }, (id) => (id === 'short' ? 4 : 50)), ['b']);
  assert.equal(panes[1].page, 4);
  const both = [pane('a', { page: 3 }), pane('b', { page: 3 })];
  assert.deepEqual(propagatePageDelta(both, { a: 2, b: 2 }, () => 10), []);
  const fresh = [pane('a', { page: 3 }), pane('b', { page: 1 })];
  assert.deepEqual(propagatePageDelta(fresh, {}, () => 10), []);
});

test('rotateCrop turns stored margins with the view and round-trips', () => {
  const c = { l: 0.12, t: 0.05, r: 0.08, b: 0.03 };
  assert.deepEqual(rotateCrop(c, 0), c);
  // 90° clockwise: the stored left margin ends up on top, top on the right, right at the bottom.
  assert.deepEqual(rotateCrop(c, 90), { l: 0.03, t: 0.12, r: 0.05, b: 0.08 });
  assert.deepEqual(rotateCrop(c, 180), { l: 0.08, t: 0.03, r: 0.12, b: 0.05 });
  assert.deepEqual(rotateCrop(c, 270), { l: 0.05, t: 0.08, r: 0.03, b: 0.12 });
  assert.deepEqual(rotateCrop(c, -90), rotateCrop(c, 270));
  for (const d of [90, 180, 270]) assert.deepEqual(rotateCrop(rotateCrop(c, d), 360 - d), c);
});

test('viewCrop applies only when crop is on and follows the view rotation', () => {
  const c = { l: 0.12, t: 0.05, r: 0.08, b: 0.03 };
  assert.equal(viewCrop({ columnCrop: false, marginCrop: c }), null);
  assert.equal(viewCrop({ columnCrop: true, marginCrop: null }), null);
  assert.deepEqual(viewCrop({ columnCrop: true, marginCrop: c, rotationDeg: 90 }), rotateCrop(c, 90));
  // A widened view crop stored back un-rotated widens the same physical side.
  const view = viewCrop({ columnCrop: true, marginCrop: c, rotationDeg: 90 })!;
  const widened = widenCropToFit(view, { l: 0.2, t: 0.02, r: 0.2, b: 0.2 })!;
  assert.equal(rotateCrop(widened, 270).l < c.l, true);
  assert.equal(rotateCrop(widened, 270).r, c.r);
});

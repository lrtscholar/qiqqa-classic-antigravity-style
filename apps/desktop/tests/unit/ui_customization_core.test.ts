import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createDefaultUiCustomization,
  hiddenElementSelector,
  hiddenPaletteIds,
  movePinned,
  nextToolbarMode,
  normalizeUiCustomization,
  sanitizeNamedLayout,
  snapshotLayout,
  togglePinned,
  upsertNamedLayout,
  type LayoutStateLike,
} from '../../src/ui_customization_core.ts';

test('13" laptops default to Streamlined, wide desks to Standard', () => {
  assert.equal(createDefaultUiCustomization(1366).toolbarMode, 'streamlined');
  assert.equal(createDefaultUiCustomization(2560).toolbarMode, 'standard');
});

test('normalize rejects garbage and unknown suites', () => {
  const c = normalizeUiCustomization({ toolbarMode: 'bogus', hiddenSuiteIds: ['shelf3d', 'nope'], keymapPreset: 'emacs' }, 1920);
  assert.equal(c.toolbarMode, 'standard');
  assert.deepEqual(c.hiddenSuiteIds, ['shelf3d']);
  assert.equal(c.keymapPreset, 'classic');
});

test('toolbar modes cycle', () => {
  assert.equal(nextToolbarMode('streamlined'), 'standard');
  assert.equal(nextToolbarMode('standard'), 'expert');
  assert.equal(nextToolbarMode('expert'), 'streamlined');
});

test('pinning toggles, reorders and caps at 12', () => {
  let c = { ...createDefaultUiCustomization(), pinnedActionIds: [] as string[] };
  c = togglePinned(c, 'a');
  c = togglePinned(c, 'b');
  assert.deepEqual(c.pinnedActionIds, ['a', 'b']);
  c = movePinned(c, 'b', -1);
  assert.deepEqual(c.pinnedActionIds, ['b', 'a']);
  c = togglePinned(c, 'b');
  assert.deepEqual(c.pinnedActionIds, ['a']);
  for (let i = 0; i < 20; i++) c = togglePinned(c, `x${i}`);
  assert.equal(c.pinnedActionIds.length, 12);
});

test('hidden suites hide their commands and launchers', () => {
  const c = { hiddenSuiteIds: ['shelf3d', 'anki'] };
  assert.ok(hiddenPaletteIds(c).has('suite:citation-galaxy'));
  assert.ok(hiddenPaletteIds(c).has('suite:anki'));
  assert.match(hiddenElementSelector(c), /#sp-btn-shelf3d/);
  assert.equal(hiddenElementSelector({ hiddenSuiteIds: [] }), '');
});

test('named layouts drop missing papers, keep Home and clamp ratios', () => {
  const layout: LayoutStateLike = {
    tabs: [
      { id: 'library', kind: 'library', title: 'Library', iconName: 'library', canClose: true, location: 'top-left' },
      { id: 'doc:a', kind: 'reader', title: 'A', iconName: 'pdf', canClose: true, location: 'top-right', docId: 'a' },
      { id: 'doc:gone', kind: 'reader', title: 'Gone', iconName: 'pdf', canClose: true, location: 'bottom-left', docId: 'gone' },
    ],
    activeTabByGroup: { 'top-left': 'library', 'top-right': 'doc:a', 'bottom-left': 'doc:gone', 'bottom-right': '' },
    focusedGroup: 'bottom-left',
    topSplitRatio: 3,
    bottomSplitRatio: Number.NaN,
    rowSplitRatio: 0.5,
  };
  const s = sanitizeNamedLayout(layout, new Set(['a']));
  assert.ok(s.tabs.some((t) => t.kind === 'start'));
  assert.ok(!s.tabs.some((t) => t.docId === 'gone'));
  assert.equal(s.activeTabByGroup['bottom-left'], '');
  assert.notEqual(s.focusedGroup, 'bottom-left');
  assert.equal(s.topSplitRatio, 0.82);
  assert.equal(s.bottomSplitRatio, 0.5);
});

test('named layouts upsert by case-insensitive name', () => {
  const base: LayoutStateLike = {
    tabs: [],
    activeTabByGroup: { 'top-left': '', 'top-right': '', 'bottom-left': '', 'bottom-right': '' },
    focusedGroup: 'top-left',
    topSplitRatio: 0.5,
    bottomSplitRatio: 0.5,
    rowSplitRatio: 0.5,
  };
  let list = upsertNamedLayout([], snapshotLayout('R&R', base, 1));
  list = upsertNamedLayout(list, snapshotLayout('r&r', base, 2));
  assert.equal(list.length, 1);
  assert.equal(list[0].savedAt, 2);
});

test('saved layouts without a name or a tab list are dropped instead of throwing', async () => {
  const { sanitizeNamedLayouts, sanitizeNamedLayout } = await import('../../src/ui_customization_core');
  assert.equal(sanitizeNamedLayouts({}), null);
  const ok = { name: 'Writing', savedAt: 1, layout: { tabs: [], activeTabByGroup: {}, focusedGroup: 'top-left', topSplitRatio: 0.5, bottomSplitRatio: 0.5, rowSplitRatio: 0.5 } };
  assert.deepEqual(sanitizeNamedLayouts([null, { name: 3 }, { name: 'x', layout: { tabs: 'no' } }, ok]), [ok]);
  const fixed = sanitizeNamedLayout({ ...ok.layout, tabs: undefined } as never, new Set());
  assert.ok(fixed.tabs.some((t) => t.kind === 'start'), 'Home tab kept');
});

test('damaged tab entries in a saved layout are dropped and a missing save date is zero', async () => {
  const { sanitizeNamedLayouts, sanitizeNamedLayout } = await import('../../src/ui_customization_core');
  const [l] = sanitizeNamedLayouts([{ name: 'x', layout: { tabs: [null, 3, { id: 'a', kind: 'library', location: 'top-left' }] } }])!;
  assert.equal(l.savedAt, 0);
  const fixed = sanitizeNamedLayout(l.layout, new Set());
  assert.deepEqual(fixed.tabs.map((t) => t.id).sort(), ['a', 'start']);
});

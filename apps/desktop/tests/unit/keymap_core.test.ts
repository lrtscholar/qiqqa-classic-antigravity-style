import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  eventToChord,
  findKeymapConflicts,
  isBareChord,
  KEYMAP_PRESETS,
  matchShortcut,
  normalizeChord,
  resolveKeymap,
} from '../../src/keymap_core.ts';

const ev = (key: string, mods: Partial<{ ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }> = {}, code?: string) => ({
  key,
  code,
  ctrlKey: Boolean(mods.ctrl),
  metaKey: Boolean(mods.meta),
  altKey: Boolean(mods.alt),
  shiftKey: Boolean(mods.shift),
});

test('normalizeChord canonicalizes modifier order, aliases and macOS Cmd', () => {
  assert.equal(normalizeChord('shift+ctrl+p'), 'Ctrl+Shift+P');
  assert.equal(normalizeChord('cmd + k'), 'Ctrl+K');
  assert.equal(normalizeChord('Shift+f1'), 'Shift+F1');
  assert.equal(normalizeChord('alt+1'), 'Alt+1');
  assert.equal(normalizeChord('ctrl+,'), 'Ctrl+,');
  assert.equal(normalizeChord(''), '');
});

test('eventToChord maps keyboard events, keeping shifted punctuation glyphs', () => {
  assert.equal(eventToChord(ev('k', { ctrl: true })), 'Ctrl+K');
  assert.equal(eventToChord(ev('K', { meta: true, shift: true })), 'Ctrl+Shift+K');
  assert.equal(eventToChord(ev('F1', { shift: true })), 'Shift+F1');
  assert.equal(eventToChord(ev(':', { shift: true })), ':');
  assert.equal(eventToChord(ev('¡', { alt: true }, 'Digit1')), 'Alt+1');
  assert.equal(eventToChord(ev('Shift', { shift: true })), '');
});

test('Classic preset preserves Qiqqa muscle memory', () => {
  const km = resolveKeymap('classic');
  assert.equal(matchShortcut(km, 'F1'), 'home');
  assert.equal(matchShortcut(km, 'Shift+F1'), 'config');
  assert.equal(matchShortcut(km, 'Ctrl+Shift+Z'), 'popupInCite');
  assert.equal(matchShortcut(km, 'Ctrl+K'), 'palette');
  assert.equal(matchShortcut(km, 'Alt+N'), 'quickCapture');
});

test('every preset is conflict-free and keeps F1 / Shift+F1', () => {
  for (const id of Object.keys(KEYMAP_PRESETS) as (keyof typeof KEYMAP_PRESETS)[]) {
    const km = resolveKeymap(id);
    assert.deepEqual(findKeymapConflicts(km), [], id);
    assert.ok(km.home.includes('F1'), id);
    assert.ok(km.config.includes('Shift+F1'), id);
  }
});

test('presets switch palette chords (Obsidian Ctrl+P, Vim :)', () => {
  assert.equal(matchShortcut(resolveKeymap('obsidian'), 'Ctrl+P'), 'palette');
  assert.equal(matchShortcut(resolveKeymap('vim'), ':'), 'palette');
  assert.equal(matchShortcut(resolveKeymap('zotero'), 'Ctrl+Shift+Z'), 'popupInCite');
});

test('Zotero preset uses Zotero Quick Copy keys without clashing with the Clipboard Stack', () => {
  const z = resolveKeymap('zotero');
  assert.equal(matchShortcut(z, 'Ctrl+Shift+C'), 'quickCopyBibliography');
  assert.equal(matchShortcut(z, 'Ctrl+Shift+A'), 'quickCopyCitation');
  assert.equal(matchShortcut(z, 'Ctrl+Alt+C'), 'clipAdd');
  assert.equal(matchShortcut(resolveKeymap('classic'), 'Ctrl+Shift+C'), 'clipAdd');
  assert.equal(matchShortcut(resolveKeymap('classic'), 'Ctrl+Alt+Shift+C'), 'quickCopyBibliography');
  for (const id of Object.keys(KEYMAP_PRESETS) as (keyof typeof KEYMAP_PRESETS)[]) {
    assert.deepEqual(findKeymapConflicts(resolveKeymap(id)), [], id);
  }
});

test('conflict detection flags duplicates and reserved editing chords', () => {
  const km = resolveKeymap('classic', { sniffer: ['Ctrl+K'], find: ['Ctrl+C'] });
  const conflicts = findKeymapConflicts(km);
  assert.ok(conflicts.some((c) => c.chord === 'Ctrl+K' && c.reason === 'duplicate' && c.actions.includes('sniffer')));
  assert.ok(conflicts.some((c) => c.chord === 'Ctrl+C' && c.reason === 'reserved'));
});

test('bare chords are recognized so they never fire while typing', () => {
  assert.equal(isBareChord(':'), true);
  assert.equal(isBareChord('Shift+L'), true);
  assert.equal(isBareChord('Ctrl+K'), false);
  assert.equal(isBareChord('Shift+F1'), false);
  assert.equal(isBareChord('Alt+N'), false);
});

test('damaged shortcut overrides are dropped, so F1 and Shift+F1 keep working', async () => {
  const { resolveKeymap: resolve, sanitizeKeymapOverrides, splitChordList } = await import('../../src/keymap_core');
  const { normalizeUiCustomization } = await import('../../src/ui_customization_core');
  const raw = { home: 'F1', config: [7, 'shift+f1', ''], palette: null, nope: ['Ctrl+Q'] };
  assert.deepEqual(sanitizeKeymapOverrides(raw), { config: ['Shift+F1'] });
  assert.deepEqual(sanitizeKeymapOverrides('junk'), {});
  const km = resolve('classic', raw as never);
  assert.equal(matchShortcut(km, 'F1'), 'home');
  assert.equal(matchShortcut(km, 'Shift+F1'), 'config');
  const c = normalizeUiCustomization({ keymapOverrides: raw });
  assert.deepEqual(c.keymapOverrides, { config: ['Shift+F1'] });
  // A typed list keeps "Ctrl+," (the comma is the key) and still splits on ", ".
  assert.deepEqual(splitChordList('Ctrl+,, Shift+F1'), ['Ctrl+,', 'Shift+F1']);
  assert.deepEqual(splitChordList('Ctrl+,'), ['Ctrl+,']);
  assert.deepEqual(splitChordList('F2,Ctrl+K'), ['F2', 'Ctrl+K']);
  // Every modifier spelling normalizeChord accepts also starts a new chord after a space.
  assert.deepEqual(splitChordList('Control+K Control+S'), ['Ctrl+K', 'Ctrl+S']);
  assert.deepEqual(splitChordList('Command+K Mod+S'), ['Ctrl+K', 'Ctrl+S']);
  assert.deepEqual(splitChordList('Opt+X Option+Y'), ['Alt+X', 'Alt+Y']);
});

test('a typed list with a piece that is not a chord is reported, not quietly shortened', async () => {
  const { parseChordList } = await import('../../src/keymap_core');
  // The typo "Ctrl+Shift F1" must not end up binding a bare F1.
  assert.deepEqual(parseChordList('Ctrl+Shift F1'), { chords: ['F1'], unreadable: ['Ctrl+Shift'] });
  assert.deepEqual(parseChordList('Ctrl+Shift+F1'), { chords: ['Ctrl+Shift+F1'], unreadable: [] });
  assert.deepEqual(parseChordList('Ctrl+K, , Shift+F1'), { chords: ['Ctrl+K', 'Shift+F1'], unreadable: [] }, 'empty pieces are just spacing');
  assert.deepEqual(parseChordList('Ctrl++, F2'), { chords: ['Ctrl++', 'F2'], unreadable: [] }, 'Ctrl with the plus key, as the box shows it');
  assert.deepEqual(parseChordList('Ctrl+,, Ctrl++'), { chords: ['Ctrl+,', 'Ctrl++'], unreadable: [] });
  assert.deepEqual(parseChordList(''), { chords: [], unreadable: [] }, 'an empty box still unbinds');
});

test('an override whose chords are all damaged keeps the preset keys; an empty list still unbinds', async () => {
  const { resolveKeymap: resolve } = await import('../../src/keymap_core');
  const km = resolve('classic', { home: [5], palette: [null, 3], config: [] } as never);
  assert.equal(matchShortcut(km, 'F1'), 'home');
  assert.deepEqual(km.config, []);
});

test('typed chord lists split on commas and on a space before a new chord, never inside one', async () => {
  const { splitChordList } = await import('../../src/keymap_core');
  assert.deepEqual(splitChordList('Ctrl+, Ctrl+K'), ['Ctrl+,', 'Ctrl+K']);
  assert.deepEqual(splitChordList('F2 Shift+F1'), ['F2', 'Shift+F1']);
  assert.deepEqual(splitChordList('Ctrl + , , F2'), ['Ctrl+,', 'F2']);
  assert.deepEqual(splitChordList('ctrl + shift + p'), ['Ctrl+Shift+P']);
});

test('every shortcut box reads back unchanged: all presets, and every chord the record button can make', async () => {
  const { KEYMAP_PRESETS, eventToChord, formatChordList, parseChordList } = await import('../../src/keymap_core');
  const roundTrip = (chords: string[]) => {
    const text = formatChordList(chords);
    assert.deepEqual(parseChordList(text), { chords, unreadable: [] }, `box "${text}"`);
  };
  for (const p of Object.values(KEYMAP_PRESETS)) for (const chords of Object.values(p.keymap)) roundTrip(chords as string[]);
  const recorded: string[] = [];
  for (const key of ['+', ',', '=', '-', '/', ':', 'a', 'F1', 'F12', 'Escape', 'ArrowUp', ' '])
    for (let m = 0; m < 16; m++) {
      const c = eventToChord({ key, ctrlKey: !!(m & 1), metaKey: !!(m & 2), altKey: !!(m & 4), shiftKey: !!(m & 8) } as never);
      if (c) recorded.push(c);
    }
  // A recorded key goes first in its list, next to others: each must survive both positions.
  for (const c of recorded) {
    roundTrip([c]);
    roundTrip([c, 'F1']);
    roundTrip(['G', c, 'F2']);
  }
  roundTrip(['+', ',', 'Ctrl++', 'Ctrl+,']);
});

test('a chord with two keys is a typo, not a shortcut for its last key', async () => {
  const { normalizeChord, parseChordList } = await import('../../src/keymap_core');
  assert.equal(normalizeChord('Ctrl+Shft+F1'), '');
  assert.equal(normalizeChord('Ctrl+Shift+F1+F2'), '');
  assert.equal(normalizeChord('Ctrl+Plus'), 'Ctrl++');
  assert.deepEqual(parseChordList('Ctrl+Shft+F1').unreadable, ['Ctrl+Shft+F1']);
});

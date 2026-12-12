import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// The InCite popup has no DOM test harness here, so its markup contract is checked in the
// source: a labelled modal dialog, a combobox that points at a listbox of options, the chord
// from the keymap (not a fixed one) and sentence-case labels.
const src = readFileSync(join(import.meta.dirname, '../../src/qiqqa_incite_popup.ts'), 'utf8').replace(/\r\n/g, '\n');

test('InCite popup is an accessible dialog with a combobox and listbox', () => {
  assert.match(src, /role="dialog" aria-modal="true" aria-labelledby="pop-inc-title"/);
  assert.match(src, /role="combobox"[\s\S]{0,120}aria-controls="pop-inc-results"/);
  assert.match(src, /aria-activedescendant=/);
  assert.match(src, /id="pop-inc-results"[^>]*role="listbox"/);
  assert.match(src, /role="option" aria-selected=/);
  assert.doesNotMatch(src, /Ctrl\+Shift\+Z/, 'the chord comes from the keymap');
  assert.doesNotMatch(src, /Insert Selected Citation|Quick Citation Insertion/);
  assert.doesNotMatch(src, /style="/);
  assert.doesNotMatch(src, /\.innerHTML\s*=/);
});

test('InCite popup updates the list in place and traps Tab inside the dialog', () => {
  // Typing and arrow keys redraw only the result list, so the search field keeps focus; the
  // behaviour of the list, the arrow keys and the Tab wrap is tested in incite_popup_core.
  const start = src.indexOf("addEventListener('input'");
  const end = src.indexOf("addEventListener('keydown', (e) => {\n      const moved");
  assert.ok(start >= 0 && end > start, 'the input handler precedes the keyboard handler');
  const onInput = src.slice(start, end);
  assert.match(onInput, /renderList\(\)/);
  assert.doesNotMatch(onInput, /renderModal\(\)/);
  assert.match(src, /if \(e\.key !== 'Tab'\) return;[\s\S]{0,400}tabTarget\(/);
  assert.match(src, /from '\.\/qiqqa_incite_popup_core'/);
});

test('callers pass the current chord for the popup', () => {
  for (const f of ['main_shortcuts.ts', 'main_tab_incite_expedition.ts']) {
    const text = readFileSync(join(import.meta.dirname, '../../src', f), 'utf8');
    assert.match(text, /popupInCite/, f);
  }
});

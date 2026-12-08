import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// `invokeDesktop` swallows failures and returns null. It is only allowed for
// commands that read data, or that have a working fallback when the desktop
// engine fails. Every command that writes, imports, exports or otherwise acts on
// a user's request must go through `desktopStep`, `invokeDesktopReporting` or
// `invokeDesktopOrThrow`, so that a failure reaches the user.
const READ_OR_FALLBACK = new Set([
  // Read-only loaders: a null result renders an empty or "not computed" state.
  'bootstrap_library_state',
  'get_citation_network_view',
  'get_connector_settings',
  'get_document_detail',
  'get_ink_page_transcript',
  'get_screening_queue',
  'list_entity_backlinks',
  'list_notebook_page_strokes',
  'load_studio_suite_snapshot',
  'preview_srs_card_intervals',
  'read_cas_blob_base64',
  // Background refresh of the Publish preview; the user-triggered preview reports failures.
  'render_library_csl_preview',
  // Commands with a browser fallback that gives the same answer when the desktop call fails.
  'evaluate_spreadsheet_workbook',
  'run_native_page_ocr',
]);

const SRC = join(import.meta.dirname, '..', '..', 'src');

function silentDesktopCommands(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const pattern = /\binvokeDesktop(?:<[\s\S]{0,600}?>)?\(\s*'([a-z0-9_]+)'/g;
  for (const name of readdirSync(SRC)) {
    if (!name.endsWith('.ts')) continue;
    const text = readFileSync(join(SRC, name), 'utf8');
    for (const m of text.matchAll(pattern)) {
      const line = text.slice(0, m.index).split('\n').length;
      const at = `${name}:${line}`;
      found.set(m[1], [...(found.get(m[1]) ?? []), at]);
    }
  }
  return found;
}

test('silent desktop calls are limited to reads and calls with a fallback', () => {
  const found = silentDesktopCommands();
  assert.ok(found.size > 0, 'scanner found no invokeDesktop calls; the pattern is broken');
  const offenders = [...found.entries()]
    .filter(([cmd]) => !READ_OR_FALLBACK.has(cmd))
    .map(([cmd, at]) => `${cmd} (${at.join(', ')})`);
  assert.deepEqual(offenders, [], `use desktopStep or invokeDesktopReporting for: ${offenders.join('; ')}`);
});

test('the allow-list holds no stale commands', () => {
  const found = silentDesktopCommands();
  const stale = [...READ_OR_FALLBACK].filter((cmd) => !found.has(cmd));
  assert.deepEqual(stale, []);
});

// A clipboard write can reject (no focus, no permission). Claiming "copied" without awaiting it is
// a false success, so user actions go through copy_text.ts. Files still being split by another
// change are listed here until they move over.
const CLIPBOARD_PENDING = new Set([
  'qiqqa_annotation_report.ts',
  'qiqqa_incite.ts',
  'qiqqa_incite_popup.ts',
  'qiqqa_reader_epub.ts',
  'qiqqa_reader_interactions.ts',
  'qiqqa_reader_menus.ts',
]);

test('clipboard copies wait for the clipboard before reporting success', () => {
  const offenders: string[] = [];
  for (const name of readdirSync(SRC)) {
    if (!name.endsWith('.ts') || name === 'copy_text.ts' || CLIPBOARD_PENDING.has(name)) continue;
    const text = readFileSync(join(SRC, name), 'utf8');
    for (const m of text.matchAll(/navigator\.clipboard\??\.writeText\(/g)) {
      offenders.push(`${name}:${text.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(offenders, [], `use copyText or copyTextReporting from copy_text.ts: ${offenders.join(', ')}`);
});

// Saving user data must not swallow storage errors. Files listed here hold only view preferences,
// caches or history, where a lost write costs nothing the user typed.
const STORAGE_WRITE_ALLOWED = new Set([
  'command_palette.ts', // recently used commands
  'local_store.ts',
  'open_discovery.ts', // metadata cache with its own quota handling
  'qiqqa_doc_metadata_panel.ts', // preview column count
  'research_bus.ts', // applies a vault bundle in one batch and reports the result
  'studio_vault.ts', // vault restore and pending-mount marker
  'synthetic_pdf.ts', // search history and intranet presets
  'theme_appearance.ts', // appearance settings
  'sidebar_layouts.ts', // sidebar layout
  'ui_customization.ts', // named layouts
  'knowledge_productivity_suites.ts', // vault merge that saves through saveSuiteState afterwards
]);

test('user data is saved through local_store so failures are reported', () => {
  const offenders: string[] = [];
  for (const name of readdirSync(SRC)) {
    if (!name.endsWith('.ts') || STORAGE_WRITE_ALLOWED.has(name)) continue;
    const text = readFileSync(join(SRC, name), 'utf8');
    for (const m of text.matchAll(/localStorage\.setItem\(/g)) {
      offenders.push(`${name}:${text.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(offenders, [], `use saveLocal or saveLocalJson from local_store.ts: ${offenders.join(', ')}`);
});

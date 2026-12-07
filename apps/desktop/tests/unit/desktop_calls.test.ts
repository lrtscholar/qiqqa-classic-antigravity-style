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
  // Read-only loaders: a null result renders the empty state.
  'bootstrap_library_state',
  'detect_references_page',
  'diagnose_model_packs',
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
  'render_library_csl_preview',
  'search_ink_notes',
  // Commands with a browser fallback when the desktop call returns null.
  'evaluate_spreadsheet_workbook',
  'fetch_journal_latest_works',
  'fetch_open_scholarly_text',
  'run_native_page_ocr',
  'search_grounded_qa',
  // Background autosave that records the failure in the vault status line.
  'save_studio_suite_snapshot',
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

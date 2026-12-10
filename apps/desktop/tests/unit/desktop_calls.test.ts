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
  'read_library_document_summaries',
  'get_citation_network_view',
  'get_connector_settings',
  'get_library_model_state',
  'list_trashed_documents',
  'get_connector_proxies',
  // Background hint for the browser extension (selected collection, "not duplicates"); without it
  // the extension's picker starts at My library and duplicate checks match titles as before.
  'connector_set_library_hints',
  'get_document_detail',
  'get_ink_page_transcript',
  'get_screening_queue',
  'list_notebook_page_strokes',
  'read_cas_blob_base64',
  // Attachments: the index and list fall back to empty; the EPUB viewer and the file check
  // show their own "could not be read" message when the result is null.
  'get_attachment_index',
  'list_doc_attachments',
  'get_attachment_epub_chapters',
  'scan_attachment_integrity',
  // Background refresh of the Publish preview; the user-triggered preview reports failures.
  'render_library_csl_preview',
  // Commands with a browser fallback that gives the same answer when the desktop call fails.
  'evaluate_spreadsheet_workbook',
  'run_native_page_ocr',
  // Reader follow-along Read Aloud falls back to the OS voice and names the engine in its bar.
  'synthesize_read_aloud_audio',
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
// a false success, so every copy goes through copy_text.ts.

test('clipboard copies wait for the clipboard before reporting success', () => {
  const offenders: string[] = [];
  for (const name of readdirSync(SRC)) {
    if (!name.endsWith('.ts') || name === 'copy_text.ts') continue;
    const text = readFileSync(join(SRC, name), 'utf8');
    for (const m of text.matchAll(/navigator\.clipboard\??\.writeText\(/g)) {
      offenders.push(`${name}:${text.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(offenders, [], `use copyText or copyTextReporting from copy_text.ts: ${offenders.join(', ')}`);
});

// A swallowed storage error means a setting or document silently fails to persist, and a silently
// failed parse lets samples replace (then overwrite) the user's data. So every localStorage read,
// write and remove goes through local_store.ts, which reports failures and keeps unreadable data.

test('every localStorage read, write and remove goes through local_store', () => {
  const offenders: string[] = [];
  for (const name of readdirSync(SRC)) {
    if (!name.endsWith('.ts') || name === 'local_store.ts') continue;
    const text = readFileSync(join(SRC, name), 'utf8');
    for (const m of text.matchAll(/localStorage\.(?:setItem|getItem|removeItem|clear)\(/g)) {
      offenders.push(`${name}:${text.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(offenders, [], `use loadLocalJson, readLocal, saveLocal(Json) or removeLocal from local_store.ts: ${offenders.join(', ')}`);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyText, copyTextReporting } from '../../src/copy_text';

test('copyTextReporting reports success only after the clipboard accepts the text', async () => {
  const written: string[] = [];
  const toasts: string[] = [];
  const ok = await copyTextReporting('@key', 'Copied key', (m) => toasts.push(m), {
    writeText: async (t: string) => {
      written.push(t);
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(written, ['@key']);
  assert.deepEqual(toasts, ['Copied key']);
});

test('a rejected clipboard write is reported, not claimed as copied', async () => {
  const toasts: string[] = [];
  const ok = await copyTextReporting('x', 'Copied', (m) => toasts.push(m), {
    writeText: async () => {
      throw new Error('Document is not focused.');
    },
  });
  assert.equal(ok, false);
  assert.deepEqual(toasts, ['Could not copy to the clipboard: Document is not focused.']);
});

test('a missing clipboard is a failure with a reason', async () => {
  assert.deepEqual(await copyText('x', undefined), { ok: false, error: 'this window has no clipboard access' });
});

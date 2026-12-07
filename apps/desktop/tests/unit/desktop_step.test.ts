import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDesktopStep } from '../../src/desktop_step';

test('a failed desktop command reports the failure and never counts as success', async () => {
  const toasts: string[] = [];
  const res = await runDesktopStep(
    async () => {
      throw new Error('Permission denied (os error 13)');
    },
    'write_text_file',
    { outputPath: '/x' },
    'save the file',
    (m) => toasts.push(m)
  );
  assert.equal(res.ok, false);
  assert.deepEqual(toasts, ['Could not save the file: Permission denied (os error 13)']);
});

test('a successful desktop command returns its value and reports nothing', async () => {
  const toasts: string[] = [];
  const res = await runDesktopStep(async () => 42, 'write_text_file', {}, 'save', (m) => toasts.push(m));
  assert.deepEqual(res, { ok: true, value: 42 });
  assert.equal(toasts.length, 0);
});

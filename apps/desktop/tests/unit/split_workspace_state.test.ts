import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord, InkNotebookRecord, NoteRecord } from '../../src/bridge';
import { createDefaultSplitWorkspaceState, visiblePaneCount } from '../../src/split_workspace_state';

test('visiblePaneCount matches each layout preset', () => {
  assert.deepEqual(
    (['single', 'split-v', 'split-h', 'triple', 'quarters'] as const).map(visiblePaneCount),
    [1, 2, 2, 3, 4]
  );
});

test('createDefaultSplitWorkspaceState fills four panes from the first records', () => {
  const docs = [{ id: 'd0' }, { id: 'd1' }] as DocRecord[];
  const ws = createDefaultSplitWorkspaceState(docs, [{ id: 'n0' }] as NoteRecord[], [] as InkNotebookRecord[]);
  assert.equal(ws.preset, 'split-v');
  assert.deepEqual(
    ws.panes.map((p) => [p.kind, p.docId]),
    [
      ['doc', 'd0'],
      ['word', 'd1'],
      ['sheet', 'd0'],
      ['citnet', 'd1'],
    ]
  );
  assert.ok(ws.panes.every((p) => p.noteId === 'n0' && p.notebookId === 'nb-default'));
});

test('createDefaultSplitWorkspaceState reuses the only document for the second pane', () => {
  const ws = createDefaultSplitWorkspaceState([{ id: 'only' }] as DocRecord[], [], []);
  assert.equal(ws.panes[1].docId, 'only');
  assert.equal(ws.panes[0].noteId, '');
});

// After a rejected edit only the author can decide which version to use.
// Preserve all other tools and fields. Never silently adopt a new base.
import { asRecord } from './local_store';

export type WritingKind = 'office' | 'word';

export interface UnsavedWriting {
  kind: WritingKind;
  libraryId: string;
  base: string | null;
  snapshot: string;
  changed: string[];
}

type Fields = Record<string, unknown>;
const officeTools = ['calc', 'slides', 'prismaStats'];
const manuscript = ['bodyMarkdown', 'trackedChanges', 'marginComments', 'baselineSnapshot', 'captured', 'baselineCaptured', 'bindings', 'baselineBindings'];
const labels: Record<string, string> = {
  calc: 'Calc', slides: 'Slides', prismaStats: 'PRISMA', title: 'Title', blocks: 'Text and tables',
  bodyMarkdown: 'Manuscript', trackedChanges: 'Tracked changes', marginComments: 'Margin comments',
  abstractText: 'Abstract', baselineSnapshot: 'Comparison copy', sampleContent: 'Sample labels',
};
function fields(kind: WritingKind, file: Fields) {
  return kind === 'office' ? asRecord(file.writer) : file;
}
function valid(name: string) {
  return /^[A-Za-z][A-Za-z0-9]*$/.test(name) && name !== 'constructor' && name !== 'prototype';
}
function changed(a: unknown, b: unknown) {
  return JSON.stringify(a) !== JSON.stringify(b);
}

/** Compare the normalized in-memory base, so migrations and defaults cannot
 * masquerade as edits. A reload retains the dirty fields on the recovery copy. */
export function changedParts(kind: WritingKind, base: string, snapshot: string, earlier: string[] = []): string[] {
  const before = JSON.parse(base), after = JSON.parse(snapshot);
  const dirty = new Set(earlier);
  if (kind === 'office') {
    for (const key of [...officeTools, 'sampleContent']) if (changed(before[key], after[key])) dirty.add(key);
  }
  const a = fields(kind, before)!;
  const b = fields(kind, after)!;
  const names = kind === 'office' ? new Set([...Object.keys(a), ...Object.keys(b)]) : ['title', 'blocks'];
  for (const name of names) if (valid(name) && changed(a[name], b[name])) dirty.add(name);
  // These anchors are meaningful only inside the exact manuscript they describe.
  if (manuscript.some((name) => dirty.has(name))) for (const name of manuscript) dirty.add(name);
  if (dirty.has('abstractText') || dirty.has('abstractCaptured') || dirty.has('abstractBindings')) {
    dirty.add('abstractText');
    dirty.add('abstractCaptured');
    dirty.add('abstractBindings');
  }
  return [...dirty];
}

function display(value: unknown): string {
  if (value === undefined) return '(empty)';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

/** Build a proposal from the latest file. The caller must compare the exact
 * raw storage value again under the normal writing lock before committing. */
export function writingProposal(item: UnsavedWriting, raw: string) {
  const { kind, libraryId } = item;
  const current = asRecord(JSON.parse(raw));
  const local = asRecord(JSON.parse(item.snapshot));
  if (!current || !local || current.libraryId !== libraryId || local.libraryId !== libraryId) return;
  const now = fields(kind, current);
  const mine = fields(kind, local);
  if (!now || !mine) return;
  if (kind === 'office') {
    if (typeof now.bodyMarkdown !== 'string' || typeof mine.bodyMarkdown !== 'string') return;
  } else if (!Array.isArray(now.blocks) || !Array.isArray(mine.blocks) ||
      typeof now.title !== 'string' || typeof mine.title !== 'string') return;
  const changes: { name: string; saved: string; proposed: string }[] = [];
  for (const key of item.changed) {
    if (!valid(key) || key === 'sampleContent' || kind === 'word' && key !== 'title' && key !== 'blocks') continue;
    const top = kind === 'office' && (officeTools.includes(key) || key === 'sampleContent');
    const target = top ? current : now;
    const value = (top ? local : mine)[key];
    if (!changed(target[key], value)) continue;
    if (value === undefined && !['docxCslStyle', 'captured', 'baselineCaptured', 'abstractCaptured', 'bindings', 'baselineBindings', 'abstractBindings'].includes(key)) continue;
    changes.push({ name: labels[key] ?? key, saved: display(target[key]), proposed: display(value) });
    target[key] = value;
  }
  // A retry must not remove sample labels from other tools.
  if (kind === 'office' && local.sampleContent === true && current.sampleContent !== true) {
    changes.push({ name: labels.sampleContent, saved: display(current.sampleContent), proposed: 'true' });
    current.sampleContent = true;
  }
  return { file: current, changes };
}

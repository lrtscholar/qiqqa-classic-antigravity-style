// One chronological history per mounted editor. Keep a reverse splice, not
// a second manuscript for every keystroke. Sources and citation ids share
// the same cursor, including browser undo that groups many input events.
import { clipInputEvent, inputReplacement, textEdit, transferAt, watchWritingInput,
  type CitationBinding, type Replacement, type SourceTransfer, type TextRange } from './writing_ranges';

export interface WritingState {
  captured?: TextRange[];
  bindings?: CitationBinding[];
}

// The Stack recognizes its own paste in capture phase and applies it after
// editor cancellation checks. Never splice a large queued quote as raw text.
export const pendingStackPastes = new WeakMap<ClipboardEvent, () => void>();

interface Caret {
  start: number;
  end: number;
  direction?: 'forward' | 'backward' | 'none';
  scrollTop: number;
}

interface Step<T> {
  edit: Replacement;
  removed: string;
  state: T;
  caret: Caret;
  opposite?: Caret;
}

function caret(field: HTMLTextAreaElement): Caret {
  return { start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection, scrollTop: field.scrollTop };
}

const insertions = new WeakMap<Event, Caret>();

/** Explicit paste and toolbar commands both have their own undo boundary.
 * Do not depend on execCommand support, or let an insertion accidentally
 * merge with a preceding run of typing. */
export function insertWritingText(field: HTMLTextAreaElement, { edit, captured, bindings }: SourceTransfer) {
  const event = clipInputEvent(edit, captured, bindings);
  insertions.set(event, caret(field));
  field.focus();
  field.setRangeText(edit.replacement, edit.start, edit.end, 'end');
  field.dispatchEvent(event);
}

function step<T>(before: string, edit: Replacement, state: T, selection?: Caret): Step<T> {
  const { start, end } = edit;
  return { edit, removed: before.slice(start, end), state, caret: selection ?? { start, end, scrollTop: 0 } };
}

function size<T>({ removed, edit }: Step<T>) {
  return removed.length + edit.replacement.length;
}

function revert<T>(value: string, { edit, removed }: Step<T>) {
  if (edit.start < 0 || edit.start > value.length || !value.startsWith(edit.replacement, edit.start)) return;
  return value.slice(0, edit.start) + removed + value.slice(edit.start + edit.replacement.length);
}

export class WritingHistory<T> {
  private past: Step<T>[] = [];
  private future: Step<T>[] = [];
  private changed = 0;
  // Assigning a value or using setRangeText discards older native undo.
  // New native typing above this boundary still uses the browser's grouping.
  private boundary = 0;
  private manualRedo = false;

  record(before: string, edit: Replacement, state: T, selection?: Caret, manual = false) {
    const item = step(before, edit, state, selection);
    this.future.length = 0;
    this.past.push(item);
    this.changed += size(item);
    // The limit depends on changed characters, independent of document
    // length. Always keep the last replacement, even a very large paste.
    while (this.past.length > 1 && (this.changed > 8_000_000 || this.past.length > 8192)) {
      this.changed -= size(this.past.shift()!);
      this.boundary = Math.max(0, this.boundary - 1);
    }
    if (manual) this.boundary = this.past.length;
  }

  managed(redo: boolean) {
    return redo ? this.manualRedo && !!this.future.length : this.past.length > 0 && this.past.length <= this.boundary;
  }

  target(before: string, redo: boolean) {
    const item = (redo ? this.future : this.past).at(-1);
    if (!item) return;
    const value = revert(before, item);
    if (value !== undefined) return { value, caret: item.caret };
  }

  /** Only cross steps in the requested direction. Native events may span
   * many keystrokes. Their reverse is a single operation on the other stack. */
  restore(before: string, next: string, current: T, redo: boolean, selection?: Caret, manual = false) {
    const from = redo ? this.future : this.past;
    const to = redo ? this.past : this.future;
    let value = before;
    for (let i = from.length - 1; i >= 0; i--) {
      const restored = revert(value, from[i]);
      if (restored === undefined) break;
      value = restored;
      if (value !== next) continue;
      const state = from[i].state;
      const inverse = textEdit(before, next)[0] ?? { start: 0, end: 0, replacement: '' };
      const reverse = step(before, inverse, current, from[i].opposite ?? selection);
      reverse.opposite = from[i].caret;
      if (!redo) for (let n = i; n < from.length; n++) this.changed -= size(from[n]);
      else this.changed += size(reverse);
      from.length = i;
      to.push(reverse);
      if (manual) this.boundary = this.past.length;
      this.manualRedo = manual;
      return state;
    }
    // An unverified event (including an evicted version) starts a new
    // branch. Matching a similar phrase in another edit could change owners.
    this.past.length = this.future.length = this.boundary = this.changed = 0;
  }
}

/** Install before the editor's input handler. read() returns immutable
 * ranges and any other state that must travel with an undo, e.g. a Writer
 * revision. The caller persists both ordinary and restored edits as usual. */
export function watchWritingHistory<T = never>(
  field: HTMLTextAreaElement, read: () => WritingState & { review?: T }, warn: (message: string) => void,
) {
  watchWritingInput(field);
  type Snapshot = WritingState & { review?: T };
  const history = new WritingHistory<Snapshot>();
  let prior = field.value;
  let selected: Caret | undefined;
  let synthetic: Event | undefined;
  const restored = new WeakMap<Event, Snapshot>();

  function apply(redo: boolean) {
    if (field.value !== prior) return false;
    const target = history.target(prior, redo);
    if (!target) return false;
    selected = caret(field);
    field.value = target.value;
    field.setSelectionRange(target.caret.start, target.caret.end, target.caret.direction);
    field.scrollTop = target.caret.scrollTop;
    synthetic = new InputEvent('input', { bubbles: true, inputType: redo ? 'historyRedo' : 'historyUndo' });
    field.dispatchEvent(synthetic);
    synthetic = undefined;
    return true;
  }

  field.addEventListener('keydown', (event) => {
    if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== 'y' && key !== 'z') return;
    const redo = key === 'y' || event.shiftKey;
    if (history.managed(redo) && apply(redo)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
  function largePaste(event: Event, data?: string | null) {
    if (!event.cancelable || event.defaultPrevented || !data || field.value !== prior || field.readOnly || field.disabled ||
      data.length < 16_384 && !(data.length >= 512 && data.split('\n', 512).length >= 512)) return false;
    const { start, end } = caret(field);
    event.preventDefault();
    insertWritingText(field, { edit: { start, end, replacement: data.replace(/\r\n?/g, '\n') }, captured: [] });
    return true;
  }
  field.addEventListener('paste', (event) => {
    if (event.isTrusted && !pendingStackPastes.has(event)) largePaste(event, event.clipboardData?.getData('text/plain'));
  });
  field.addEventListener('beforeinput', (event) => {
    selected = caret(field);
    const type = event.inputType;
    // Long, multiline insertions can leave the browser rebuilding an
    // editable paragraph at a time without ever reaching the save handler.
    // Commit them as one textarea splice and one undoable input.
    if (!event.isComposing && (type === 'insertText' || type === 'insertFromPaste') && largePaste(event, event.data)) return;
    const redo = type === 'historyRedo';
    if ((redo || type === 'historyUndo') && event.cancelable && history.managed(redo)) {
      event.preventDefault();
      apply(redo);
    }
  });
  field.addEventListener('input', (event) => {
    const before = prior;
    prior = field.value;
    const selection = insertions.get(event) ?? selected;
    selected = undefined;
    const type = (event as InputEvent).inputType;
    const state = read();
    if (type === 'historyUndo' || type === 'historyRedo') {
      const value = history.restore(before, prior, state, type === 'historyRedo', selection, event === synthetic);
      if (value) restored.set(event, value);
      else {
        restored.set(event, { captured: prior ? [{ start: 0, text: prior }] : undefined });
        warn('The original sources could not be verified. Restored text is protected. Review the citations before exporting.');
      }
      return;
    }
    const transfer = transferAt(event, before, prior);
    if (!transfer && before === prior) return;
    const edit = transfer?.edit ?? inputReplacement(before, prior, event, state.captured) ?? textEdit(before, prior)[0];
    if (edit) history.record(before, edit, state, selection, !!transfer || !type);
  }, true);
  return {
    // An editor control can change the text without an input event, for
    // example a checkbox in the split Notes preview.
    recordControlChange: () => {
      const edit = textEdit(prior, field.value)[0];
      if (edit) history.record(prior, edit, read(), undefined, true);
      prior = field.value;
    },
    seed: (before: string, state: Snapshot, selection: Caret) => {
      const edit = textEdit(before, prior)[0] ?? { start: 0, end: 0, replacement: '' };
      history.record(before, edit, state, selection, true);
    },
    undo: () => apply(false),
    restored: (event?: Event) => event && restored.get(event),
    insertion: (event?: Event) => event && insertions.get(event),
  };
}

// Keep copy/cut/paste native so undo still belongs to the textarea. Only the
// exact selection with our own token may carry document ids to another block.
import { copySelectionWithToken } from './copy_text';
import { newId } from './new_id';
import {
  compactCaptures, registerWordPaste, sliceCaptures, verifiedCaptures,
  type GeneratedReference, type TextRange, type WritingOrigins,
} from './writing_ranges';

const TYPE = 'application/x-folio-word-selection';
type WordField = HTMLTextAreaElement | HTMLInputElement;
interface Selection {
  text: string;
  captured: TextRange[];
  formatted: GeneratedReference[];
}
let last: (Selection & { libraryId: string; token: string }) | undefined;

function selected(block: WritingOrigins & { text: string }, start: number, end: number): Selection {
  const text = block.text.slice(start, end);
  const captured = sliceCaptures(verifiedCaptures(block.text, block.captured), start, end);
  const formatted: GeneratedReference[] = [];
  if (Array.isArray(block.formatted)) for (const ref of block.formatted) {
    if (!Number.isSafeInteger(ref?.start) || !ref.text || !block.text.startsWith(ref.text, ref.start)) continue;
    const until = ref.start + ref.text.length;
    if (until <= start || ref.start >= end) continue;
    if (ref.start >= start && until <= end) formatted.push({ ...ref, start: ref.start - start });
    else {
      // A partial cluster no longer owns a complete generated label.
      const left = Math.max(start, ref.start);
      captured.push({ start: left - start, text: block.text.slice(left, Math.min(end, until)) });
    }
  }
  return { text, captured: compactCaptures(text, captured.sort((a, b) => a.start - b.start)), formatted };
}

export function watchWordClipboard(
  field: WordField, block: WritingOrigins & { text: string } | undefined, libraryId: string, toast: (message: string) => void,
) {
  const copy = (event: Event) => {
    if (block && field.value !== block.text || field.selectionStart === field.selectionEnd) return;
    const text = field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
    const value = block ? selected(block, field.selectionStart ?? 0, field.selectionEnd ?? 0)
      : { text, captured: [{ start: 0, text }], formatted: [] };
    if (!value.captured.length && !value.formatted.length) return;
    const token = newId('selection');
    if (!copySelectionWithToken(event as ClipboardEvent, value.text, TYPE, token)) return;
    last = { ...structuredClone(value), token, libraryId };
    // Cancelling the native cut to add a clipboard format also cancels its
    // deletion. Use the browser's undoable delete operation on this selection.
    if (event.type === 'cut' && !document.execCommand('delete')) toast('The original selection was kept. Delete it to finish the cut.');
  };
  field.addEventListener('copy', copy);
  field.addEventListener('cut', copy);
  if (!block) return; // Tables, quotations and references always contain literal text.
  field.addEventListener('paste', (event) => {
    const data = (event as ClipboardEvent).clipboardData;
    const token = data?.getData(TYPE);
    if (!event.isTrusted || !data || !token) return;
    const replacement = data.getData('text/plain').replace(/\r\n?/g, '\n');
    if (!replacement) return;
    const edit = { start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0, replacement };
    const same = last?.token === token && last.libraryId === libraryId && last.text === replacement;
    const selection = same ? last! : { captured: [{ start: 0, text: replacement }], formatted: [] };
    const transfer = (input: Event) => {
      if ((input as InputEvent).inputType === 'insertFromPaste') {
        registerWordPaste(input, { edit, captured: selection.captured }, selection.formatted);
      }
    };
    field.addEventListener('input', transfer, { capture: true, once: true });
    // A canceled paste must not authorize a subsequent unrelated input.
    window.setTimeout(() => field.removeEventListener('input', transfer, true), 0);
  });
}

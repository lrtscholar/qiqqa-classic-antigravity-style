/**
 * Sizes a textarea to a whole number of text lines (between `minLines` and `maxLines`), so the
 * last visible line is never cut in half. Longer text scrolls inside the box. The textarea needs a
 * numeric line-height for an exact fit.
 */
export function fitTextareaToLines(ta: HTMLTextAreaElement, minLines: number, maxLines: number): void {
  const cs = getComputedStyle(ta);
  const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
  const chrome =
    parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  ta.style.height = 'auto';
  const needed = Math.ceil((ta.scrollHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 1) / line);
  const lines = Math.min(maxLines, Math.max(minLines, needed));
  ta.style.height = `${Math.round(lines * line + chrome)}px`;
}

/** Fits every matching textarea now and again whenever its text changes. */
export function autoFitTextareas(root: ParentNode, selector: string, minLines: number, maxLines: number): void {
  root.querySelectorAll<HTMLTextAreaElement>(selector).forEach((ta) => {
    fitTextareaToLines(ta, minLines, maxLines);
    ta.addEventListener('input', () => fitTextareaToLines(ta, minLines, maxLines));
  });
}

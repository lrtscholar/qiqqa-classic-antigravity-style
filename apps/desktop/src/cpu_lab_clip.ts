// Sends copilot results to the Scholarly Clipboard Manager (Clipboard Stack) through the shared
// window event 'folio:clip'. The stack calls preventDefault() on events it records, which is how we
// know a clip landed; when nothing takes it, the caller falls back to the system clipboard and says so.

/** The `folio:clip` content types the Clipboard Stack accepts (clip_stack_core.ts ClipContentType). */
export type LabClipType = 'text' | 'quote' | 'citation';

export interface LabClip {
  text: string;
  contentType: LabClipType;
  sourceDocId: string | null;
  citekey: string;
  page: number | null;
  /** Author list as displayed in the library ("Kim, P.; Dirks, K."); '' when unknown. */
  authors: string;
  year: number | null;
}

export const CLIP_ORIGIN = 'CPU AI Lab';

/** Dispatches each clip in order; returns how many the Clipboard Stack accepted. */
export function dispatchLabClips(clips: LabClip[], target: EventTarget = window, now: () => Date = () => new Date()): number {
  let accepted = 0;
  for (const c of clips) {
    if (!c.text.trim()) continue;
    const ev = new CustomEvent('folio:clip', {
      cancelable: true,
      detail: {
        text: c.text.trim(),
        contentType: c.contentType,
        sourceDocId: c.sourceDocId,
        citekey: c.citekey,
        authors: c.authors,
        year: c.year,
        page: c.page,
        origin: CLIP_ORIGIN,
        createdAt: now().toISOString(),
      },
    });
    target.dispatchEvent(ev);
    if (!ev.defaultPrevented) break;
    accepted++;
  }
  return accepted;
}

/** Plain-text form used when the Clipboard Stack is not available. */
export function clipsAsPlainText(clips: LabClip[]): string {
  return clips
    .filter((c) => c.text.trim())
    .map((c) => `${c.text.trim()} [@${c.citekey}${c.page != null ? `, p. ${c.page}` : ''}]`)
    .join('\n\n');
}

// Reads what a lookup needs from a document's PDF: the text of its first pages (to find a DOI or
// arXiv ID) and its own title (document info, or the largest line on page 1). Read-only.

import { isTauriRuntime, studioCasUrl, type DocRecord } from './bridge';
import { ensureBrowserPdfBytes } from './browser_library_store';
import { loadPdfDocument } from './pdf_reader';

export interface PdfProbe {
  text: string;
  title: string;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

export function largestLine(items: TextItemLike[]): string {
  const sizes = new Map<number, string[]>();
  for (const it of items) {
    const s = (it.str ?? '').trim();
    if (!s || !it.transform) continue;
    const size = Math.round(Math.hypot(it.transform[2] ?? 0, it.transform[3] ?? 0));
    if (!sizes.has(size)) sizes.set(size, []);
    sizes.get(size)!.push(s);
  }
  const top = [...sizes.entries()].sort((a, b) => b[0] - a[0])[0];
  const line = top ? top[1].join(' ').replace(/\s+/g, ' ').trim() : '';
  return line.length >= 12 && line.length <= 300 ? line : '';
}

export async function probePdf(doc: DocRecord, pages = 2): Promise<PdfProbe | null> {
  if (doc.doc_kind !== 'pdf') return null;
  await ensureBrowserPdfBytes(doc);
  const src = doc.localPdfBytes?.byteLength
    ? { data: doc.localPdfBytes }
    : isTauriRuntime() && doc.content_blake3
      ? { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3, ext: 'pdf' }
      : null;
  if (!src) return null;
  try {
    const handle = await loadPdfDocument(`probe-${doc.id}`, src);
    const parts: string[] = [];
    let firstItems: TextItemLike[] = [];
    for (let n = 1; n <= Math.min(pages, handle.numPages); n++) {
      const page = await handle.doc.getPage(n);
      const tc = await page.getTextContent();
      const items = tc.items as TextItemLike[];
      if (n === 1) firstItems = items;
      parts.push(items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join(''));
    }
    let title = '';
    try {
      const meta = (await handle.doc.getMetadata()) as { info?: { Title?: unknown } };
      const t = typeof meta.info?.Title === 'string' ? meta.info.Title.trim() : '';
      // Many PDFs carry a file name or a word processor default as their "title".
      if (t.split(/\s+/).length >= 3 && !/\.(docx?|tex|pdf)$|^Microsoft Word/i.test(t)) title = t;
    } catch {
      // No document info: use the page text.
    }
    return { text: parts.join('\n'), title: title || largestLine(firstItems) };
  } catch {
    // Unreadable or encrypted PDF: the look-up goes on with the record's DOI or title, and the
    // dialog says which one it used ("Matched through the title"), so nothing is claimed from the PDF.
    return null;
  }
}

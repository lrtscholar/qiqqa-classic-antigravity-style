import type { Page } from '@playwright/test';

/** Builds a PDF with cross-reference offsets, with '\f' separating pages of text. */
export function pdfWithText(text: string): number[] {
  const pages = text.split('\f');
  const pageRefs = pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageRefs}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [i, content] of pages.entries()) {
    // Keep lines short so PDF.js extracts all the text.
    const lines = content.split('\n').map((l, j) => `${j === 0 ? '/F1 16 Tf' : '/F1 11 Tf'} (${l}) Tj 0 -20 Td`).join(' ');
    const stream = `BT 54 740 Td ${lines} ET`;
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Array.from(out, (c) => c.charCodeAt(0));
}

export const crossrefWork = {
  status: 'ok',
  message: {
    DOI: '10.2307/2393553',
    title: ['Absorptive Capacity: A New Perspective on Learning and Innovation'],
    author: [{ family: 'Cohen', given: 'Wesley M.' }, { family: 'Levinthal', given: 'Daniel A.' }],
    issued: { 'date-parts': [[1990]] },
    'container-title': ['Administrative Science Quarterly'],
    type: 'journal-article',
    volume: '35',
    issue: '1',
    page: '128-152',
  },
};


declare global {
  interface Window {
    __folioHydrationTest: {
      bootstraps: (string | null)[];
      catalogReads: string[];
      finishCatalog: (succeed?: boolean) => void;
      holdBootstrap: () => void;
      finishBootstrap: () => void;
      holdMetadata: () => void;
      finishMetadata: () => void;
      metadataWrites: number;
      lastReadingWrite?: { readingStage?: string | null; rating?: number | null; isFavourite?: boolean | null };
      metadataReturnsRecord: boolean;
      applyBibliographyWrites: boolean;
      failNextBibliography: boolean;
      updateNativePaper: (fields: { title?: string; abstract_text?: string }) => void;
      bibliographyWrites: { title?: string; abstractText?: string }[];
      rawBibliographyWrites: (string | null)[];
      manuscriptTags: { libraryId: string; docIds: string[]; tag: string }[];
      watchIngested: () => void;
      finishSwitch: () => void;
      archiveTrashed: boolean;
      bookReady: boolean;
    };
  }
}

export async function mockNativePdfProtocol(page: Page, pdf: string): Promise<void> {
  // The desktop webview handles this protocol in-process. The test browser needs the same response.
  await page.route('http://studio-pdf.localhost/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/pdf',
    headers: { 'access-control-allow-origin': '*' },
    body: Buffer.from(pdf, 'base64'),
  }));
}

export async function mockNativeHydration(page: Page, large = false, remoteCatalogDetails = false, book = false): Promise<void> {
  const pdf = Buffer.from(pdfWithText('The archive has two pages.The archived basaltmarker is on page two.')).toString('base64');
  await mockNativePdfProtocol(page, pdf);
  await page.addInitScript(({ pdf, large, remoteCatalogDetails, book }) => {
    const library = (id: string, title: string) => ({ id, title, description: '', watch_folders: [], created_at_ms: 1 });
    const libraryA = library('library-a', 'Original library');
    const libraryB = library('library-b', 'New native library');
    const unavailable = library('unavailable', 'Unavailable native library');
    const libraries = [libraryA];
    const summary = (
      libraryId: string, id: string, title: string, pages = 1, hash: string | null = null,
    ) => ({
      document: {
        id, library_id: libraryId, doc_kind: hash ? 'pdf' : 'vanilla', content_blake3: hash,
        title, authors_display: 'Test Author', year: 2024, venue: '', citekey: id,
        reading_stage: 'Unread', rating: 0, page_or_spine_cnt: pages, abstract_text: '',
      },
      tags: [],
    });
    const archived = summary('library-a', 'old-native-paper', 'An archived study', 2, 'a'.repeat(64));
    const newest = summary('library-a', 'current-native-paper', 'Different current study');
    if (book) Object.assign(newest.document, { doc_kind: 'epub_reflow', page_or_spine_cnt: 3, content_blake3: 'b'.repeat(64) });
    archived.document.citekey = '';
    archived.document.authors_display = 'Mira Sato';
    archived.document.year = 1982;
    const catalogArchive = { ...archived, tags: [['archivemethod', 'manual', 1]] };
    const startupDocs = large ? [newest, ...Array.from({ length: 499 }, (_, i) =>
      summary('library-a', `first-native-${i}`, `Recent test paper ${i}`))] : [newest];
    const pendingCatalogReads: ((succeed: boolean) => void)[] = [];
    let waitingForBootstrap: Promise<void> | undefined;
    let resumeBootstrap: (() => void) | undefined;
    let waitingForMetadata: Promise<void> | undefined;
    let resumeMetadata: (() => void) | undefined;
    const newLibraryPaper = summary('library-b', 'new-library-paper', 'Paper in the new library');
    const events = new Map<string, (e: { payload: number }) => void>();
    const callbacks = new Map<number, (e: { payload: number }) => void>();
    let finishSwitch!: () => void;
    const blockedSwitch = new Promise<void>((resolve) => { finishSwitch = resolve; });
    const controls: Window['__folioHydrationTest'] = {
      bootstraps: [],
      catalogReads: [],
      finishCatalog: (succeed = true) => pendingCatalogReads.shift()?.(succeed),
      holdBootstrap: () => { waitingForBootstrap = new Promise((resolve) => { resumeBootstrap = resolve; }); },
      finishBootstrap: () => {
        resumeBootstrap?.();
        waitingForBootstrap = undefined;
      },
      holdMetadata: () => { waitingForMetadata = new Promise((resolve) => { resumeMetadata = resolve; }); },
      finishMetadata: () => {
        resumeMetadata?.();
        waitingForMetadata = undefined;
      },
      metadataWrites: 0,
      metadataReturnsRecord: false,
      applyBibliographyWrites: false,
      failNextBibliography: false,
      updateNativePaper: (fields) => Object.assign(newest.document, fields),
      bibliographyWrites: [],
      rawBibliographyWrites: [],
      manuscriptTags: [],
      watchIngested: () => events.get('folio://watch-ingested')?.({ payload: 1 }),
      finishSwitch,
      archiveTrashed: false,
      bookReady: false,
    };
    window.__folioHydrationTest = controls;
    let nextHandler = 0;
    Object.defineProperty(window, '__TAURI_EVENT_PLUGIN_INTERNALS__', {
      value: {
        unregisterListener(event: string, id: number) {
          if (events.get(event) === callbacks.get(id)) events.delete(event);
          callbacks.delete(id);
        },
      },
    });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        transformCallback: (cb: (e: { payload: number }) => void) => {
          const id = ++nextHandler;
          callbacks.set(id, cb);
          return id;
        },
        invoke: async (cmd: string, args: {
          event?: string; handler?: number; libraryId?: string; docIds?: string[];
          title?: string; tag?: string; abstractText?: string;
          bibtexRaw?: string | null;
          readingStage?: string | null; rating?: number | null; isFavourite?: boolean | null;
        }) => {
          if (cmd === 'plugin:event|listen' && args.event && args.handler) {
            const callback = callbacks.get(args.handler);
            if (callback) events.set(args.event, callback);
            return args.handler;
          }
          if (book && cmd === 'add_document_annotation') {
            const marks = JSON.parse(sessionStorage.getItem('book-annotations') || '[]');
            sessionStorage.setItem('book-annotations', JSON.stringify([...marks, args]));
            return { id: 'book-' + marks.length, anchor_id: 'epub-' + marks.length, library_id: libraryA.id, modified_at_ms: 1 };
          }
          if (book && cmd === 'set_document_annotations_deleted') {
            const { marks } = args as { marks: { id: string; anchor_id: string; modified_at_ms: number }[] };
            sessionStorage.setItem('book-deletion', JSON.stringify(args));
            return marks.map((m) => ({ ...m, modified_at_ms: m.modified_at_ms + 1 }));
          }
          if (book && cmd === 'get_document_detail') {
            if (!controls.bookReady) return null;
            return {
              document: { ...newest.document }, annotations: [], portals: [], epub_chapters: [0, 1, 2].map((spine_index) => ({
                spine_index, title: `Book part ${spine_index + 1}`, href: `chapter-${spine_index}.xhtml`, cfi_prefix: '',
                plain_text: sessionStorage.getItem('book-paragraphs') || `Distinctive paragraph in part ${spine_index + 1}`,
              })),
            };
          }
          if (cmd === 'create_library') {
            const created = args.title === unavailable.title ? unavailable : libraryB;
            libraries.push(created);
            return created;
          }
          if (cmd === 'bootstrap_library_state') {
            controls.bootstraps.push(args.libraryId ?? null);
            if (args.libraryId === libraryB.id) await blockedSwitch;
            const target = args.libraryId === libraryB.id ? libraryB : libraryA;
            const documents = structuredClone(target === libraryB ? [newLibraryPaper] : startupDocs);
            if (waitingForBootstrap) await waitingForBootstrap;
            return {
              active_library_id: target.id, libraries: [...libraries],
              documents,
              ...(large ? { document_count: target === libraryB ? 1 : controls.archiveTrashed ? 500 : 501 } : {}),
              notebooks: [], default_notebook_id: 'scratchpad', due_cards: [],
            };
          }
          if (cmd === 'read_library_catalog' && args.libraryId === libraryA.id) {
            controls.catalogReads.push(libraryA.id);
            const current = remoteCatalogDetails
              ? { document: { ...newest.document, abstract_text: 'Abstract updated by another device.' }, tags: [['remote-tag', 'manual', 1]] }
              : newest;
            const startup = [current, ...startupDocs.slice(1)];
            const rows = controls.archiveTrashed ? startup : [...startup, catalogArchive];
            const succeed = await new Promise<boolean>((resolve) => pendingCatalogReads.push(resolve));
            if (!succeed) throw new Error('Mocked catalog read failure');
            return rows;
          }
          if (cmd === 'update_document_meta') {
            controls.metadataWrites++;
            controls.lastReadingWrite = { readingStage: args.readingStage, rating: args.rating, isFavourite: args.isFavourite };
            if (waitingForMetadata) await waitingForMetadata;
            if (controls.metadataReturnsRecord) return { ...newest.document };
          }
          if (cmd === 'update_document_bibliographic_fields') {
            controls.bibliographyWrites.push({ title: args.title, abstractText: args.abstractText });
            controls.rawBibliographyWrites.push(args.bibtexRaw ?? null);
            if (controls.failNextBibliography) {
              controls.failNextBibliography = false;
              throw new Error('Bibliography temporarily unavailable');
            }
            if (controls.applyBibliographyWrites) {
              newest.document.title = args.title ?? newest.document.title;
              newest.document.abstract_text = args.abstractText ?? newest.document.abstract_text;
            }
          }
          if (cmd === 'get_library_model_state' && large) {
            return args.libraryId === libraryA.id ? {
              collections: [{ id: 'archive-shelf', library_id: libraryA.id, name: 'Archive shelf',
                parent_id: null, sort_order: 0, created_at_ms: 1, modified_at_ms: 1, deleted_hlc: null }],
              memberships: [['archive-shelf', archived.document.id]], relations: [], marks: [],
            } : { collections: [], memberships: [], relations: [], marks: [] };
          }
          if (cmd === 'search_library_fulltext' && args.libraryId === libraryA.id) {
            return [[{
              chunk_id: 'archive:page:2', doc_id: archived.document.id, title: archived.document.title,
              snippet_html: 'The archived <b>basaltmarker</b>', location: 'page:2', score: 1,
            }], [archived]];
          }
          if (cmd === 'read_citation_export_snapshot' && args.libraryId === libraryA.id) {
            return { library_id: libraryA.id, documents: [newest, archived], collections: [], memberships: [] };
          }
          if (cmd === 'tag_library_documents' && args.libraryId && args.docIds && args.tag) {
            controls.manuscriptTags.push({ libraryId: args.libraryId, docIds: args.docIds, tag: args.tag });
            return args.docIds;
          }
          if (cmd === 'read_cas_blob_base64') return pdf;
          return null;
        },
      },
    });
  }, { pdf, large, remoteCatalogDetails, book });
}

/** Observe close registration and trigger the Tauri API without closing a real window. */
export async function observeNativeClose(page: Page) {
  // Observe the real Tauri window API through the simulated bridge.
  await page.evaluate(() => {
    type Handler = (event: { id: number; event: string }) => void;
    const tauri = (window as unknown as { __TAURI_INTERNALS__: {
      transformCallback: (cb: Handler) => number;
      invoke: (command: string, args: { event?: string; handler?: number }) => Promise<unknown>;
    } }).__TAURI_INTERNALS__;
    const transform = tauri.transformCallback, invoke = tauri.invoke;
    const handlers = new Map<number, Handler>();
    const active = new Set<number>();
    const state = {
      get listening() { return active.size > 0; },
      get count() { return active.size; },
      destroyed: false,
      // Tauri invokes *every* subscribed listener. A veto from one of them
      // cannot cancel the automatic destroy request made by a second one.
      request: () => {
        for (const id of [...active]) handlers.get(id)!({ id, event: 'tauri://close-requested' });
      },
    };
    Object.assign(window, { noteClose: state });
    if (!('__TAURI_EVENT_PLUGIN_INTERNALS__' in window)) {
      Object.assign(window, { __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener: (_event: string, id: number) => handlers.delete(id),
      } });
    }
    tauri.transformCallback = (callback) => {
      const id = transform(callback);
      handlers.set(id, callback);
      return id;
    };
    tauri.invoke = (command, args) => {
      if (command === 'plugin:event|listen' && args.event === 'tauri://close-requested') {
        active.add(args.handler!);
        // Match the native registration id to this test's unique callback id.
        return Promise.resolve(args.handler);
      }
      if (command === 'plugin:event|unlisten' && args.event === 'tauri://close-requested') {
        active.delete((args as { eventId: number }).eventId);
      }
      if (command === 'plugin:window|destroy') state.destroyed = true;
      return invoke(command, args);
    };
  });
  type CloseTest = typeof window & { noteClose: { count: number; listening: boolean; destroyed: boolean; request: () => void } };
  const listening = () => page.evaluate(() => (window as CloseTest).noteClose.listening);
  return {
    listening,
    count: () => page.evaluate(() => (window as CloseTest).noteClose.count),
    request: () => page.evaluate(() => (window as CloseTest).noteClose.request()),
    destroyed: () => page.evaluate(() => (window as CloseTest).noteClose.destroyed),
  };
}

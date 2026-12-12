import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

/** Builds a PDF with cross-reference offsets, with '\f' separating pages of text. */
function pdfWithText(text: string): number[] {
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

const crossrefWork = {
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

test('browser build keeps imported PDFs across reloads and fills details from Crossref and OpenAlex', async ({ page, pageErrors, externalRequests }) => {
  void externalRequests;
  await page.route(/^https:\/\/api\.crossref\.org\/works\/10\.2307%2F2393553/, (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(crossrefWork) })
  );
  await page.route(/^https:\/\/api\.openalex\.org\/works\/doi:10\.2307\/2393553/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Absorptive capacity: a new perspective on learning and innovation', doi: 'https://doi.org/10.2307/2393553', publication_year: 1990, abstract_inverted_index: { Firms: [0], learn: [1] }, cited_by_count: 40000 }),
    })
  );
  await boot(page);
  const bytes = pdfWithText('Absorptive Capacity: A New Perspective on Learning and Innovation\nAdministrative Science Quarterly doi:10.2307/2393553');
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'cohen_levinthal_scan.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(page.locator('#status-toast')).toContainText('saved in this browser');

  // The record and its PDF survive a reload.
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText(/Loaded 1 reference saved in this browser/);

  await runPaletteAction(page, 'Library');
  await page.locator('text=cohen levinthal scan').first().click();
  await runPaletteAction(page, 'Look up details of the selected record');
  const dialog = page.locator('#reference-lookup-modal');
  await expect(dialog.getByRole('status')).toContainText('Matched through the DOI printed in the PDF');
  await expect(dialog).toContainText('Administrative Science Quarterly');
  await expect(dialog).toContainText('Firms learn');
  // Crossref supplies the bibliographic fields; OpenAlex fills the abstract Crossref lacks.
  await expect(dialog.locator('tr', { hasText: 'Abstract' })).toContainText('OpenAlex');
  await expect(dialog.locator('tr', { hasText: 'Pages' })).toContainText('Crossref');
  await dialog.getByRole('button', { name: /^Apply \d+ fields?$/ }).click();
  await expect(page.locator('#status-toast')).toContainText(/Updated \d+ fields/);

  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText(/Loaded 1 reference/);
  const stored = await page.evaluate(
    () =>
      new Promise<{ title: string; doi: string | null; year: number | null; browserStoredPdf?: boolean }[]>((resolve, reject) => {
        const req = indexedDB.open('folio-studio-browser-library');
        req.onsuccess = () => {
          const get = req.result.transaction('docs').objectStore('docs').getAll();
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
  expect(stored).toHaveLength(1);
  expect(stored[0].doi).toBe('10.2307/2393553');
  expect(stored[0].year).toBe(1990);
  expect(stored[0].title).toBe('Absorptive Capacity: A New Perspective on Learning and Innovation');
  expect(stored[0].browserStoredPdf).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('bookmarklet captures ask before saving and offer the record a look-up', async ({ page, pageErrors }) => {
  const capture = { t: 'Dynamic capabilities and strategic management', a: ['Teece, David J.'], y: '1997', v: 'Strategic Management Journal', u: 'https://example.org/article' };
  await page.goto(`/#folio-capture=${encodeURIComponent(JSON.stringify(capture))}`);
  const dialog = page.locator('#web-capture-modal');
  await expect(dialog).toContainText('Dynamic capabilities and strategic management');
  await expect(dialog).toContainText('nothing has been saved yet');
  expect(page.url()).not.toContain('folio-capture');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#status-toast')).toContainText('Saved "Dynamic capabilities');
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText(/Loaded 1 reference/);

  // Configuration offers the bookmarklet in the browser build.
  await page.keyboard.press('Shift+F1');
  await expect(page.locator('#cfg-bookmarklet')).toHaveAttribute('href', /^javascript:/);
  expect(pageErrors).toEqual([]);
});

test('a DOI the PDF only cites is offered for review, never applied as a match', async ({ page, pageErrors, externalRequests }) => {
  void externalRequests;
  await page.route(/^https:\/\/api\.crossref\.org\/works\/10\.2307%2F2393553/, (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(crossrefWork) })
  );
  await page.route(/^https:\/\/api\.openalex\.org\/works\/doi:/, (route) => route.fulfill({ status: 404, body: '{}' }));
  await page.route(/^https:\/\/api\.(crossref|openalex)\.org\/works\?/, (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', message: { items: [] }, results: [] }) })
  );
  await boot(page);
  const bytes = pdfWithText('Knowledge Spillovers in Regional Clusters\nWorking paper. We build on Cohen and Levinthal\n(1990), doi:10.2307/2393553');
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'spillovers_wp.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(page.locator('#status-toast')).toContainText('saved in this browser');
  await runPaletteAction(page, 'Library');
  await page.locator('text=spillovers wp').first().click();
  await runPaletteAction(page, 'Look up details of the selected record');
  const dialog = page.locator('#reference-lookup-modal');
  await expect(dialog.getByRole('status')).toContainText('whose titles do not match this PDF');
  await expect(dialog).toContainText('Absorptive Capacity');
  await expect(dialog.getByRole('button', { name: /^Apply \d+ fields?$/ })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'This is the one' }).first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('the browser build says plainly when an import could not be saved', async ({ page, pageErrors, externalRequests }) => {
  void externalRequests;
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
  });
  await boot(page);
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'unsaved.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pdfWithText('Unsaved paper'));
  await expect(page.locator('#status-toast')).toContainText('NOT saved in this browser');
  expect(pageErrors).toEqual([]);
});

test('Zotero-familiar Everything search indexes PDFs, opens the match and respects explicit fields', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'research_notes.pdf', { type: 'application/pdf' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pdfWithText('Research notes\fThe quartzsignal marker is in the PDF text.'));
  await expect(page.locator('#status-toast')).toContainText('saved in this browser');
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const search = layout.getByRole('searchbox', { name: 'Search the library' });
  const grid = layout.getByRole('treegrid', { name: 'Items' });
  await layout.getByRole('combobox', { name: 'Search mode' }).selectOption('everything');
  await search.fill('quartzsignal');
  await layout.getByRole('button', { name: 'Index PDF text (1)' }).click();
  const hit = grid.locator('.zl-td-title .qs-ft');
  await expect(hit).toContainText('Matched in full text (page 2)');
  await expect(hit.locator('mark')).toHaveText('quartzsignal');
  await expect(layout.locator('.qs-status')).toContainText('1 paper matched');
  expectAccessible(await audit(page), 'Zotero-familiar full-text results');

  await layout.getByRole('button', { name: 'Advanced', exact: true }).click();
  const builder = page.getByRole('dialog', { name: 'Advanced search' });
  await builder.getByRole('combobox', { name: 'Field', exact: true }).selectOption('title');
  await builder.getByRole('combobox', { name: 'Operator' }).selectOption('contains');
  await builder.locator('input[data-adv-value]').fill('quartzsignal');
  await builder.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(search).toHaveValue('title:"quartzsignal"');
  await expect(grid.locator('tbody [data-cat-id]')).toHaveCount(0);
  await expect(layout.locator('.qs-status')).toHaveCount(0);
  await search.fill('all:"quartzsignal"');
  await expect(layout.locator('#lc-listview')).toContainText('No items match this view.');

  await search.fill('"quartzsignal"');
  await hit.getByRole('button', { name: 'Open at page 2' }).press('Enter');
  await expect(page.locator('[data-pdf-text-layer="2"]')).toContainText('quartzsignal', { timeout: 15000 });
  await expect(page.locator('#pr-page-input')).toHaveValue('2');
  expect(pageErrors).toEqual([]);
});

test('desktop Everything opens a hit omitted from library hydration', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const hitId = 'archived-native-record';
  const row = layout.locator('[data-cat-id="archived-native-record"]');
  await expect(row).toHaveCount(0);

  const pdf = Buffer.from(pdfWithText('Archived study\fThe basaltstamp marker is on page two.')).toString('base64');
  await mockNativePdfProtocol(page, pdf);
  // Start in browser preview, then substitute only the native index and file commands for an
  // otherwise real library and reader. The engine test covers the 500-record hydration limit.
  await page.evaluate(({ hitId, pdf }) => {
    const nativeRecord = {
      id: hitId, doc_kind: 'pdf', content_blake3: 'a'.repeat(64), page_or_spine_cnt: 2,
      title: 'Archived study', authors_display: 'Kim, Sara', year: 2024, venue: 'Field journal',
      doi: null, arxiv_id: null, citekey: 'kim2024archive', abstract_text: '', reading_stage: 'Read',
      rating: 4, is_favourite: false, ocr_status: 'embedded',
    };
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {
        invoke: async (cmd: string, args: { libraryId?: string; docId?: string; query?: string }) => {
          if (cmd === 'search_library_fulltext' && args.query === '+basaltstamp') {
            const document = { ...nativeRecord, library_id: args.libraryId };
            return [[{
              chunk_id: hitId + ':p2', doc_id: hitId, title: document.title, location: 'page:2',
              snippet_html: 'The <b>basaltstamp</b> marker', score: 1,
            }], [{ document, tags: [['Archive', 'manual', 1]] }]];
          }
          if (cmd === 'read_cas_blob_base64') return pdf;
          if (cmd === 'get_document_detail' && args.docId === hitId) return { annotations: [], portals: [], epub_chapters: [] };
          return null;
        },
      },
    });
  }, { hitId, pdf });

  await layout.getByRole('combobox', { name: 'Search mode' }).selectOption('everything');
  const search = layout.getByRole('searchbox', { name: 'Search the library' });
  await search.fill('basaltstamp');
  await expect(row).toContainText('Archived study');
  await expect(row.locator('mark')).toHaveText('basaltstamp');
  await expect(layout.locator('.qs-status')).toContainText('1 paper matched');

  // Opening directly from the page link exercises the hit promotion without preselecting it.
  await row.getByRole('button', { name: 'Open at page 2' }).press('Enter');
  await expect(page.locator('[data-pdf-text-layer="2"]')).toContainText('basaltstamp', { timeout: 20000 });
  await expect(page.locator('#pr-page-input')).toHaveValue('2');
  expect(pageErrors).toEqual([]);
});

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

async function mockNativePdfProtocol(page: Page, pdf: string): Promise<void> {
  // The desktop webview handles this protocol in-process. The test browser needs the same response.
  await page.route('http://studio-pdf.localhost/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/pdf',
    headers: { 'access-control-allow-origin': '*' },
    body: Buffer.from(pdf, 'base64'),
  }));
}

async function mockNativeHydration(page: Page, large = false, remoteCatalogDetails = false, book = false): Promise<void> {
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
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        transformCallback: (cb: (e: { payload: number }) => void) => {
          const id = callbacks.size + 1;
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
          if (book && cmd === 'get_document_detail') {
            if (!controls.bookReady) return null;
            return {
              annotations: [], portals: [], epub_chapters: [0, 1, 2].map((spine_index) => ({
                spine_index, title: `Book part ${spine_index + 1}`, href: `chapter-${spine_index}.xhtml`, cfi_prefix: '',
                plain_text: `Distinctive paragraph in part ${spine_index + 1}`,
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

async function createNativeTestLibrary(page: Page, title: string): Promise<void> {
  page.once('dialog', (dialog) => dialog.accept(title));
  await page.locator('#sp-btn-libraries').click();
  await page.getByText('Create New Local Library', { exact: true }).click();
}

test('desktop watch refresh waits for a library switch and failed switches report the active state', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await createNativeTestLibrary(page, 'New native library');
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.bootstraps)).toEqual([null, 'library-b']);
  await page.evaluate(() => window.__folioHydrationTest.watchIngested());
  await expect(page.locator('#status-toast')).toContainText('watch folders');
  await expect(page.locator('[data-cat-id="new-library-paper"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__folioHydrationTest.bootstraps)).toEqual([null, 'library-b']);

  await page.evaluate(() => window.__folioHydrationTest.finishSwitch());
  await expect(page.locator('[data-cat-id="new-library-paper"]')).toBeVisible();
  await expect(page.locator('[data-dtl-tab="library"]')).toContainText('New native library');
  await expect(page.locator('#status-toast')).toContainText('Created & switched to library "New native library"');
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.bootstraps)).toEqual([null, 'library-b', 'library-b']);

  await page.locator('[data-dtl-tab="start"]').click();
  await createNativeTestLibrary(page, 'Unavailable native library');
  await expect(page.locator('#status-toast')).toContainText('Created library "Unavailable native library". Select it in Home to open it.');
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('[data-cat-id="new-library-paper"]')).toBeVisible();
  await expect(page.locator('[data-cat-id="current-native-paper"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('desktop watch refresh retains a search-only reader tab and shows when its paper is gone', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  await expect(layout.locator('[data-cat-id="current-native-paper"]')).toBeVisible();
  const row = layout.locator('[data-cat-id="old-native-paper"]');
  await expect(row).toHaveCount(0);
  await layout.getByRole('combobox', { name: 'Search mode' }).selectOption('everything');
  await layout.getByRole('searchbox', { name: 'Search the library' }).fill('basaltmarker');
  await row.getByRole('button', { name: 'Open at page 2' }).press('Enter');
  await expect(page.locator('[data-pdf-text-layer="2"]')).toContainText('basaltmarker', { timeout: 20000 });

  await page.evaluate(() => window.__folioHydrationTest.watchIngested());
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads)).toEqual(['library-a', 'library-a']);
  await page.evaluate(() => {
    window.__folioHydrationTest.finishCatalog(); // Superseded startup read.
    window.__folioHydrationTest.finishCatalog(); // Current catalog read.
  });
  await expect(page.locator('[data-pdf-text-layer="2"]')).toContainText('basaltmarker', { timeout: 20000 });
  await expect(page.locator('#pr-page-input')).toHaveValue('2');

  await page.evaluate(() => {
    window.__folioHydrationTest.archiveTrashed = true;
    window.__folioHydrationTest.watchIngested();
  });
  await expect(page.getByText('This document is unavailable in the current library.')).toBeVisible();
  await expect(page.locator('[data-dtl-tab="doc:old-native-paper"]')).toHaveClass(/active/);
  await expect(page.locator('[data-dtl-content="top-left"]')).not.toContainText('Different current study');
  expect(pageErrors).toEqual([]);
});

test('desktop manuscript scan tags a citation omitted from library hydration', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  const existing = { id: 'my-original-view', name: 'cited: pasted manuscript', query: 'original query', sortField: 'year' };
  await page.addInitScript((view) => localStorage.setItem('folio_smart_collections_v10', JSON.stringify([view])), existing);
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  await expect(layout.locator('[data-cat-id="old-native-paper"]')).toHaveCount(0);

  await layout.getByRole('button', { name: 'Folio tools' }).click();
  await page.getByText('Scan a manuscript for citekeys…', { exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Scan a manuscript for citations' });
  await expect(modal).toContainText('Original library');
  await modal.getByRole('textbox', { name: 'Manuscript text' }).fill('See [@old-native-p; @old-native-paper].');
  await modal.getByRole('button', { name: 'Scan pasted text' }).click();
  await expect(modal.getByRole('table')).toContainText('An archived study');
  await expect(modal.getByText('2 matched', { exact: true })).toBeVisible();
  await expect(modal.getByText('(legacy key: use @old-native-paper for new citations)', { exact: true })).toBeVisible();
  await modal.getByRole('button', { name: 'Tag 1 paper and save a smart collection' }).click();
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.manuscriptTags)).toEqual([
    { libraryId: 'library-a', docIds: ['old-native-paper'], tag: 'cited: pasted manuscript' },
  ]);
  const toast = page.locator('#status-toast');
  await expect(toast).toContainText('and saved the smart collection “cited: pasted manuscript (2)”');
  const savedViews = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_smart_collections_v10') || '[]'));
  const afterFirstSave = await savedViews();
  expect(afterFirstSave).toHaveLength(2);
  expect(afterFirstSave[0]).toEqual(existing);

  await modal.getByRole('button', { name: 'Tag 1 paper and save a smart collection' }).click();
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.manuscriptTags.length)).toBe(2);
  await expect(modal.getByRole('button', { name: 'Tag 1 paper and save a smart collection' })).toBeEnabled();
  expect(await savedViews()).toEqual(afterFirstSave);

  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_smart_collections_v10') throw new DOMException('Test write denied', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  await modal.getByRole('textbox', { name: 'Tag' }).fill('cited: failed saved view');
  await modal.getByRole('button', { name: 'Tag 1 paper and save a smart collection' }).click();
  await expect(toast).toContainText('Tagged 1 paper “cited: failed saved view”. The smart collection could not be saved.');
  expect(pageErrors).toEqual([]);
});

test('browser manuscript scan finds sample citations and labels their tagging availability', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  await page.getByRole('button', { name: 'Folio tools' }).click();
  await page.getByText('Scan a manuscript for citekeys…', { exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Scan a manuscript for citations' });
  await modal.getByRole('textbox', { name: 'Manuscript text' }).fill('See [@ye2022stochastic].');
  await modal.getByRole('button', { name: 'Scan pasted text' }).click();
  await expect(modal.getByRole('table')).toContainText('A Stochastic Shortest Path Algorithm');
  await expect(modal.getByText('Tags are available for papers saved in your own library.')).toBeVisible();
  await expect(modal.getByRole('button', { name: /Tag .* paper/ })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('desktop complete catalog covers older search, collection and saved-search records', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await page.addInitScript(() => localStorage.setItem('folio_smart_collections_v10', JSON.stringify([
    { id: 'archive-saved', name: 'Archive method', query: 'tag:archivemethod', sortField: 'year' },
  ])));
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  const list = page.locator('#lc-listview');
  const archived = list.locator('[data-cat-id="old-native-paper"]');
  await expect(list).toContainText('Different current study');
  await expect(page.getByText('Loading the rest of the library…')).toBeVisible();
  await expect(archived).toHaveCount(0);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog(false));
  await expect(page.getByText('The full library could not be loaded. Results may be incomplete.')).toBeVisible();
  await page.getByRole('button', { name: 'Retry library load' }).click();
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads)).toEqual(['library-a', 'library-a']);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());

  await page.getByRole('button', { name: 'Next papers' }).click();
  await expect(archived).toBeVisible();
  await expect(list.locator('[data-cat-id]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Previous papers' }).click();
  await expect(list).toContainText('Different current study');
  await expect(archived).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Search mode' }).selectOption('fields');
  const search = page.locator('#lc-quick-search');
  await search.fill('Mira Sato 1982');
  await expect(archived).toBeVisible();
  await expect(list.locator('[data-cat-id]')).toHaveCount(1);
  await expect(list).not.toContainText('Different current study');
  await search.fill('');
  await expect(list).toContainText('Different current study');
  await page.locator('[data-lm-col="archive-shelf"]').click();
  await expect(archived).toBeVisible();
  await expect(list.locator('[data-cat-id]')).toHaveCount(1);
  await page.locator('[data-lm-scope="library"]').click();
  await expect(list).toContainText('Different current study');
  await page.locator('[data-lm-smart="archive-saved"]').click();
  await expect(archived).toBeVisible();
  await expect(list.locator('[data-cat-id]')).toHaveCount(1);

  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const items = layout.getByRole('treegrid', { name: 'Items' });
  await expect(archived).toBeVisible();
  await search.fill('');
  await expect(items).toHaveAttribute('aria-rowcount', '502');
  await search.fill('title:"An archived study"');
  await expect(items).toHaveAttribute('aria-rowcount', '2');
  await expect(archived).toBeVisible();
  await search.fill('');
  await expect(items).toHaveAttribute('aria-rowcount', '502');
  await layout.locator('[data-lm-col="archive-shelf"]').click();
  await expect(archived).toBeVisible();
  await expect(list.locator('[data-cat-id]')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('desktop complete catalog ignores a former vault response after switching', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await boot(page);
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads)).toEqual(['library-a']);
  await createNativeTestLibrary(page, 'New native library');
  await page.evaluate(() => window.__folioHydrationTest.finishSwitch());
  const list = page.locator('#lc-listview');
  await expect(list).toContainText('Paper in the new library');
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await page.locator('#lc-quick-search').fill('archived');
  await expect(list.locator('[data-cat-id]')).toHaveCount(0);
  await page.locator('#lc-quick-search').fill('');
  await expect(list).toContainText('Paper in the new library');
  await expect(list.locator('[data-cat-id]')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('desktop catalog keeps local edits and drafts while adopting unrelated native fields', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true, true);
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview [data-cat-id="current-native-paper"]').click();
  await page.locator('[data-dm-tab="annotations"]').click();
  const classicTag = page.getByRole('textbox', { name: 'Add a tag' });
  await classicTag.fill('classic-tag');
  await classicTag.press('Enter');
  await expect(page.locator('[data-rm-tag="classic-tag"]')).toBeVisible();
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const row = layout.locator('[data-cat-id="current-native-paper"]');
  const itemPane = layout.locator('#zl-item-pane');
  const loading = page.getByText('Loading the rest of the library…');
  const newTag = itemPane.getByRole('textbox', { name: 'New tag' });
  const editTitle = async (title: string) => {
    await itemPane.getByRole('button', { name: 'Edit item…' }).click();
    const editor = page.locator('#lm-item-editor');
    await editor.locator('[data-ed-field="title"]').fill(title);
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(row).toContainText(title);
  };

  await row.click();
  await expect(loading).toBeVisible();
  await editTitle('A title edited during the catalog read');
  await newTag.fill('local-tag');
  await newTag.press('Enter');
  await expect(itemPane.getByRole('button', { name: 'Remove tag local-tag' })).toBeVisible();
  await newTag.fill('draft-tag');
  await newTag.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 4, 'backward'));

  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await expect(loading).toHaveCount(0);
  await expect(row).toContainText('A title edited during the catalog read');
  await expect(itemPane).toContainText('Abstract updated by another device.');
  await expect(itemPane.getByRole('button', { name: 'Remove tag classic-tag' })).toBeVisible();
  await expect(itemPane.getByRole('button', { name: 'Remove tag local-tag' })).toBeVisible();
  await expect(itemPane.getByRole('button', { name: 'Remove tag remote-tag' })).toBeVisible();
  await expect(newTag).toBeFocused();
  await expect(newTag).toHaveValue('draft-tag');
  expect(await newTag.evaluate((input: HTMLInputElement) => [
    input.selectionStart, input.selectionEnd, input.selectionDirection,
  ])).toEqual([1, 4, 'backward']);
  const writesBeforeTag = await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites.length);
  await newTag.press('Enter');
  await expect(itemPane.getByRole('button', { name: 'Remove tag draft-tag' })).toBeVisible();
  expect(await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites.length)).toBe(writesBeforeTag);

  await page.evaluate(() => {
    window.__folioHydrationTest.holdBootstrap();
    window.__folioHydrationTest.watchIngested();
  });
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.bootstraps)).toEqual([null, 'library-a']);
  await editTitle('A title edited during bootstrap');
  await page.evaluate(() => window.__folioHydrationTest.finishBootstrap());
  await expect(loading).toBeVisible();
  await expect(row).toContainText('A title edited during bootstrap');
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads)).toEqual(['library-a', 'library-a']);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await expect(loading).toHaveCount(0);
  await expect(row).toContainText('A title edited during bootstrap');
  await expect(itemPane).toContainText('Abstract updated by another device.');
  expect(pageErrors).toEqual([]);
});

test('desktop catalog cannot revert a title while its native save is pending or just committed', async ({ page, pageErrors }) => {
  const title = 'Title saved through a pending metadata write';
  const remoteAbstract = 'First unrelated native abstract.';
  await mockNativeHydration(page);
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const row = layout.locator('[data-cat-id="current-native-paper"]');
  const pane = layout.locator('#zl-item-pane');
  await row.click();

  await page.evaluate(() => {
    window.__folioHydrationTest.holdMetadata();
    window.__folioHydrationTest.applyBibliographyWrites = true;
  });
  await pane.getByRole('button', { name: 'Edit item…' }).click();
  const editor = page.locator('#lm-item-editor');
  await editor.locator('[data-ed-field="title"]').fill(title);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.metadataWrites)).toBe(1);
  // The edit is in memory and the bibliography command has not started.
  await page.evaluate((abstract_text) => {
    window.__folioHydrationTest.updateNativePaper({ abstract_text });
    window.__folioHydrationTest.watchIngested();
  }, remoteAbstract);
  await expect(pane).toContainText(remoteAbstract);
  await expect(row).toContainText(title);
  expect(await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites)).toEqual([]);

  await page.evaluate(() => {
    window.__folioHydrationTest.holdBootstrap();
    window.__folioHydrationTest.updateNativePaper({ abstract_text: 'Abstract in the delayed response.' });
    window.__folioHydrationTest.watchIngested();
  });
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.bootstraps)).toEqual([null, 'library-a', 'library-a']);
  await page.evaluate(() => window.__folioHydrationTest.finishMetadata());
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites)).toEqual([{ title, abstractText: remoteAbstract }]);
  // This reply took its snapshot before the edit committed, but reaches the window afterward.
  await page.evaluate(() => window.__folioHydrationTest.finishBootstrap());
  await expect(pane).toContainText('Abstract in the delayed response.');
  await expect(row).toContainText(title);

  await page.evaluate(() => {
    window.__folioHydrationTest.updateNativePaper({ title: 'A later title from another device' });
    window.__folioHydrationTest.watchIngested();
  });
  await expect(row).toContainText('A later title from another device');
  expect(pageErrors).toEqual([]);
});

test('desktop tag saves cannot resubmit a rejected title or overwrite a newer native reference', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await page.addInitScript(() => {
    localStorage.setItem('folio_qiqqa_doc_extra_v5', JSON.stringify({
      'current-native-paper': {
        bibType: '', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '',
        dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [],
        rawBibtexOverride: '@article{rejecteddraft, title={Draft retained locally}}',
      },
    }));
  });
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const layout = page.locator('[data-zotero-layout]');
  const row = layout.locator('[data-cat-id="current-native-paper"]');
  const pane = layout.locator('#zl-item-pane');
  const editor = page.locator('#lm-item-editor');
  await row.click();
  const newTag = pane.getByRole('textbox', { name: 'New tag' });
  async function submitTitle(title: string) {
    await pane.getByRole('button', { name: 'Edit item…' }).click();
    await editor.locator('[data-ed-field="title"]').fill(title);
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
  }

  // The read begins first, so the generic catalog overlay also sees this optimistic title change.
  await page.evaluate(() => {
    const hydration = window.__folioHydrationTest;
    hydration.holdBootstrap();
    hydration.updateNativePaper({ abstract_text: 'The overlapping refresh was applied.' });
    hydration.failNextBibliography = true;
    hydration.watchIngested();
  });
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.bootstraps)).toEqual([null, 'library-a']);
  await submitTitle('A rejected title');
  await expect(page.locator('#status-toast')).toContainText('Bibliography temporarily unavailable');
  await expect(row).toContainText('Different current study');
  await page.evaluate(() => window.__folioHydrationTest.finishBootstrap());
  await expect(pane).toContainText('The overlapping refresh was applied.');
  await expect(row).toContainText('Different current study');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await newTag.fill('tag-after-failure');
  await newTag.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.metadataWrites)).toBe(2);
  expect(await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites.map((write) => write.title))).toEqual(['A rejected title']);
  await expect(row).toContainText('Different current study');

  await page.evaluate(() => {
    window.__folioHydrationTest.metadataReturnsRecord = true;
    window.__folioHydrationTest.updateNativePaper({ title: 'A newer native title', abstract_text: 'A newer native abstract.' });
  });
  await newTag.fill('tag-after-native-sync');
  await newTag.press('Enter');
  await expect(row).toContainText('A newer native title');
  await expect(pane).toContainText('A newer native abstract.');
  expect(await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites.length)).toBe(1);
  expect(await page.evaluate(() => window.__folioHydrationTest.lastReadingWrite)).toEqual({
    readingStage: null, rating: null, isFavourite: null,
  });

  // A real bibliography edit keeps unchanged fields from the record returned by the first write.
  await page.evaluate(() => window.__folioHydrationTest.updateNativePaper({ abstract_text: 'A native abstract newer than the window.' }));
  await submitTitle('A deliberate new title');
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => window.__folioHydrationTest.bibliographyWrites.at(-1))).toEqual({
    title: 'A deliberate new title', abstractText: 'A native abstract newer than the window.',
  });
  expect(await page.evaluate(() => window.__folioHydrationTest.rawBibliographyWrites)).toEqual([null, null]);
  expect(pageErrors).toEqual([]);
});

test('Research Studio waits for a complete catalog and retries without treating the first 500 as the library', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await boot(page);
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads.length)).toBe(1);
  await clickToolbarButton(page, '#sp-btn-research');
  const loading = page.locator('[data-rs-loading]');
  await expect(loading).toContainText('Loading your library');
  await expect(page.locator('[data-section-nav]')).toHaveCount(0);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog(false));
  await expect(loading).toContainText('Could not load the full library');
  await loading.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads.length)).toBe(2);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await page.locator('[data-section-nav=atlas]').click();
  await expect(page.locator('[data-match-count]')).toContainText('501');
  await page.locator('[data-matches] [data-text]').fill('archived study');
  await expect(page.locator('[data-result]')).toHaveCount(1);
  await expect(page.locator('[data-result]')).toContainText('An archived study');
  await page.locator('[data-add-paper]').click();
  await page.locator('[data-scope=project]').click();
  await expect(page.locator('[data-result]')).toContainText('An archived study');
  await expect(page.locator('[data-match-count]')).toContainText('1 matching paper');
  expect(pageErrors).toEqual([]);
});

test('Research Studio keeps a cold EPUB chapter jump after a failed detail load and retry', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, false, false, true);
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-add-evidence]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=paper]').selectOption('current-native-paper');
  await expect(form.getByLabel('Chapter (optional)')).toBeVisible();
  await form.locator('[name=text]').fill('A note about part three');
  await form.locator('[name=page]').fill('3');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('[data-evidence]')).toContainText('ch. 3');
  await page.locator('[data-act=source]').click();
  const retry = page.getByRole('button', { name: 'Retry loading EPUB' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => { window.__folioHydrationTest.bookReady = true; });
  await retry.click();
  await expect(page.getByText('Distinctive paragraph in part 3', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Distinctive paragraph in part 1', { exact: true })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

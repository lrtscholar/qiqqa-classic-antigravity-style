import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const office = 'folio_office_stats_lab_v1:default';
const word = 'folio_word_doc_v8:default';
const vault = 'folio_knowledge_suites_v1';
const key = 'ye2022stochastic';

test.beforeEach(async ({ context }) => {
  // Clipboard Stack mirrors a picker paste to the clipboard. Keep tests in
  // the disposable context, including any second tab used for verification.
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await context.addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => { text = value; }, readText: async () => text,
    } });
  });
});

async function seed(page: Page, markdown: string) {
  await page.addInitScript(({ office, word, markdown }) => {
    if (!localStorage.getItem(office)) localStorage.setItem(office, JSON.stringify({
      version: 1, libraryId: 'default', sampleContent: false, activeSubSuite: 'writer',
      writer: { title: 'Analysis report', authors: '', affiliation: '', abstractText: '', mode: 'manuscript',
        bodyMarkdown: markdown, baselineSnapshot: 'Original comparison', trackChangesEnabled: true,
        trackedChanges: [], marginComments: [] },
    }));
    if (!localStorage.getItem(word)) localStorage.setItem(word, JSON.stringify({
      libraryId: 'default', title: 'Notes', blocks: [{ kind: 'paragraph', text: 'Original paragraph.' }],
    }));
  }, { office, word, markdown });
  await boot(page);
}

function writer(page: Page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').writer, office);
}
function wordBlocks(page: Page): Promise<{ kind: string; level?: number; text?: string;
  formatted?: { markerOnly: boolean; docIds: string[]; keys: string[] }[] }[]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').blocks ?? [], word);
}
function currentNote(page: Page) {
  return page.evaluate((key) => {
    const obs = JSON.parse(localStorage.getItem(key) ?? '{}').obsidian;
    return obs?.notes.find((n: { id: string }) => n.id === obs.activeNoteId);
  }, vault);
}
async function inspector(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="doc-fsrs"]').first().click();
  const properties = page.locator('[data-dm-tab=properties]');
  if (!await properties.isVisible()) await page.getByTitle(/^Expand Document Inspector/).first().click();
  await expect(properties).toBeVisible();
  await properties.click();
}
async function sendClips(page: Page, target: 'word' | 'writer' | 'vault', format: string) {
  if (!await page.locator('.cs-pane').first().isVisible()) await page.keyboard.press('Control+Alt+v');
  await page.locator('#cs-sel-all').click();
  await page.locator('#cs-format').selectOption(format);
  await page.locator('.cs-pane [data-target="' + target + '"]').click();
}
async function capture(page: Page, doc: string, text: string) {
  const accepted = await page.evaluate(({ doc, text }) => {
    const event = new CustomEvent('folio:clip', { cancelable: true, detail: {
      text, sourceDocId: doc, page: 2, contentType: 'quote',
    } });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }, { doc, text });
  expect(accepted).toBeTruthy();
}

const measured = '> 0.5 mg/kg and a * b * c. Literal [@' + key + '].';
const authored = 'Author [@' + key + '].';

async function pastePlain(page: Page, selector: string) {
  const field = page.locator(selector);
  await field.focus();
  await field.press('Control+End');
  await field.press('Control+Shift+v');
  await page.locator('#cs-picker-format').selectOption('plain');
  await page.locator('#cs-picker-q').press('Enter');
  await expect(field).toHaveValue(new RegExp('0\\.5 mg/kg'));
}

async function expandKey(page: Page) {
  await inspector(page);
  await page.locator('#dm-bib-key').fill('Changed2025');
  await page.locator('#dm-bib-key').blur();
}

function activeProject(page: Page) {
  return page.evaluate(() => {
    const lib = JSON.parse(localStorage.getItem('folio_research_projects_v1') ?? '{}').libraries?.[0];
    return lib?.projects.find((p: { id: string }) => p.id === lib.activeId);
  });
}


async function writerXml(page: Page) {
  const pending = page.waitForEvent('download');
  await page.locator('[data-wexp=docx]').click();
  const bytes = await (await import('node:fs/promises')).readFile(await (await pending).path());
  const { readZip } = await import('../src/ooxml_zip');
  const xml = new TextDecoder().decode((await readZip(bytes)).get('word/document.xml'));
  return { bytes, xml };
}

async function reuseKey(page: Page) {
  await page.locator('[data-cat-id="doc-asreview"]').first().click();
  await page.locator('#dm-bib-key').fill(key);
  await page.locator('#dm-bib-key').blur();
  await expect(page.locator('#dm-bib-key')).toHaveValue(key);
}

test.describe('Writing identities', () => {
  test('two consecutive inspector edits update project, Notes, Writer, Quick Word and exported bibliography', async ({ page, pageErrors }) => {
    await seed(page, '');
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('.rs-writing-editor').fill(authored);
    await page.locator('[data-rw-note]').click();
    await expect.poll(async () => (await currentNote(page))?.body).toBe(authored);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('[data-rw-writer]').click();
    await page.locator('[data-append]').click();
    await page.locator('#aos-w-push-word').click();
    await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toBe(authored);
    expect((await wordBlocks(page)).at(-1)?.formatted?.[0]).toMatchObject({ markerOnly: true, docIds: ['doc-fsrs'], keys: [key] });
    await expandKey(page);
    await reuseKey(page);
    const revised = 'Author [@Changed2025].';
    await expect.poll(async () => (await activeProject(page))?.draft).toBe(revised);
    await expect.poll(async () => (await currentNote(page))?.body).toBe(revised);
    await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(revised);
    await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toBe(revised);
    await runPaletteAction(page, 'Writer Pro');
    const { xml } = await writerXml(page);
    expect(xml).toContain('10.1145/3534678.3539081');
    expect(xml).not.toContain('10.1038/s42256-020-00287-7');
    expect(pageErrors).toEqual([]);
  });

  test('an explicit same-label source correction changes only its paper ID and can be undone', async ({ page, pageErrors }) => {
    await page.addInitScript(({ draft, key }) => {
      const project = {
        id: 'review', title: 'Review', archived: false, question: '', paperIds: ['doc-fsrs'],
        draft, wordTarget: 500, updatedAt: '', ideas: [], reviews: [], evidence: [],
        draftBindings: [{ start: draft.indexOf('@'), text: '@' + key, libraryId: 'default', docId: 'doc-asreview' }],
      };
      localStorage.setItem('folio_research_projects_v1', JSON.stringify({ version: 1, libraries: [{
        libraryId: 'default', activeId: project.id, projects: [project],
      }] }));
    }, { draft: authored, key });
    await boot(page);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('[data-rw-issues]').click();
    await page.locator('[data-rw-fix="0"]').click();
    await page.locator('[data-rw-replace="doc-fsrs"]').click();
    await expect.poll(async () => (await activeProject(page))?.draftBindings?.[0]?.docId).toBe('doc-fsrs');
    await expect(page.locator('.rs-writing-editor')).toHaveValue(authored);
    await expect(page.locator('[data-rw-issues]')).toBeHidden();
    await page.locator('[data-rw-undo]').click();
    await expect.poll(async () => (await activeProject(page))?.draftBindings?.[0]?.docId).toBe('doc-asreview');
    await expect(page.locator('.rs-writing-editor')).toHaveValue(authored);
    await expect(page.locator('[data-rw-issues]')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('a stale confirmation refuses the original key after another tab changes the project', async ({ page, pageErrors }) => {
    await seed(page, 'Keep this.');
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('.rs-writing-editor').fill(authored);
    await page.locator('[data-rw-writer]').click();
    await expect(page.locator('[data-append]')).toBeVisible();
    const peer = await page.context().newPage();
    try {
      await boot(peer);
      await expandKey(peer);
      await expect.poll(async () => (await activeProject(page))?.draft).toBe('Author [@Changed2025].');
      await reuseKey(peer);
      await page.locator('[data-append]').click();
      await expect(page.locator('#rs-send-to-writer [data-error]')).toContainText('project or its sources changed');
      expect((await writer(page)).bodyMarkdown).toBe('Keep this.');
    } finally { await peer.close(); }
    expect(pageErrors).toEqual([]);
  });

  test('rejecting a tracked deletion after reassignment restores the original source', async ({ page, pageErrors }) => {
    await seed(page, authored);
    await runPaletteAction(page, 'Writer Pro');
    const editor = page.locator('#aos-w-body-ta');
    await editor.focus();
    await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.indexOf('['), el.value.indexOf(']') + 1));
    await editor.press('Backspace');
    await expect.poll(async () => (await writer(page)).trackedChanges[0]?.removedBindings?.[0]?.docId).toBe('doc-fsrs');
    await expandKey(page);
    await expect.poll(async () => (await writer(page)).trackedChanges[0].text).toBe('[@Changed2025]');
    await reuseKey(page);
    await runPaletteAction(page, 'Writer Pro');
    await page.locator('[data-tc-act=reject]').click();
    await expect(editor).toHaveValue('Author [@Changed2025].');
    const { xml } = await writerXml(page);
    expect(xml).toContain('10.1145/3534678.3539081');
    expect(xml).not.toContain('10.1038/s42256-020-00287-7');
    expect(pageErrors).toEqual([]);
  });

  test('a prefaced note keeps its header and outgoing link when a source update needs review', async ({ page, pageErrors }) => {
    await boot(page);
    await capture(page, 'doc-fsrs', 'A literal source.');
    await sendClips(page, 'vault', 'obsidian');
    const editor = page.locator('#obs-md-textarea');
    const revised = 'My independent assessment.\n\n' + await editor.inputValue();
    await editor.fill(revised);
    await expect.poll(async () => (await currentNote(page)).body).toBe(revised);
    await expandKey(page);
    await expect.poll(async () => (await currentNote(page)).frontmatter.citekey).toBe('Changed2025');
    await reuseKey(page);
    await runPaletteAction(page, 'Obsidian');
    await expect(editor).toHaveValue(revised);
    await expect(page.locator('#obs-live-preview [data-fks-open-doc=doc-fsrs]')).toHaveCount(2);
    await expect(page.locator('.fks-inspector [data-fks-open-doc=doc-fsrs]').first()).toBeVisible();
    await expect(page.locator('[data-fks-open-doc=doc-asreview]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('a binder move preserves the quote, the referring paper and both headings in Word', async ({ page, pageErrors }) => {
    const methods = '# Methods\n' + authored, findings = '# Findings';
    await seed(page, methods + '\n\n' + findings);
    await capture(page, 'doc-asreview', measured);
    await sendClips(page, 'writer', 'plain');
    await page.getByRole('button', { name: 'Move “Findings” up' }).click();
    const text = findings + '\n\n' + measured + '\n\n' + methods;
    await expect(page.locator('#aos-w-body-ta')).toHaveValue(text);
    await expect.poll(async () => (await writer(page)).captured?.[0]?.start).toBe(text.indexOf(measured));
    const { xml } = await writerXml(page);
    expect(xml).toContain('10.1145/3534678.3539081');
    await page.locator('#aos-w-push-word').click();
    await expect.poll(async () => (await wordBlocks(page)).filter((b) => b.kind === 'heading').map((b) => b.text))
      .toEqual(['Analysis report', 'Findings', 'Methods']);
    expect(pageErrors).toEqual([]);
  });

  test('replacing a selected clip removes its source and allows the new citation in Notes', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await pastePlain(page, '.rs-writing-editor');
    const field = page.locator('.rs-writing-editor');
    await field.press('Control+a');
    await page.keyboard.insertText(authored);
    await expect.poll(async () => (await activeProject(page))?.draft).toBe(authored);
    expect((await activeProject(page)).draftCaptured?.length ?? 0).toBe(0);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open=doc-fsrs]')).toHaveCount(1);
    await page.locator('[data-rw-note]').click();
    await expect.poll(async () => (await currentNote(page))?.body).toBe(authored);
    expect((await currentNote(page)).captured?.length ?? 0).toBe(0);
    expect((await currentNote(page)).bindings[0].docId).toBe('doc-fsrs');
    expect(pageErrors).toEqual([]);
  });

  test('Writer imports literal Word measurements until an explicit selection is matched', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await sendClips(page, 'writer', 'plain');
    const { bytes } = await writerXml(page);
    await page.locator('#aos-w-docx-in').setInputFiles({
      name: 'measurements.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
    });
    await expect(page.locator('#aos-w-match-docx')).toBeVisible();
    const result = await writerXml(page);
    expect(result.xml.split('&gt; 0.5 mg/kg').length - 1).toBe(2);
    expect(result.xml).not.toContain('10.1145/3534678.3539081');
    await page.locator('#aos-w-body-ta').evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(el.value.lastIndexOf('[@'), el.value.lastIndexOf(']') + 1);
    });
    await page.locator('#aos-w-match-docx').click();
    await expect.poll(async () => (await writer(page)).bindings?.[0]?.docId).toBe('doc-fsrs');
    expect((await writerXml(page)).xml).toContain('10.1145/3534678.3539081');
    expect(pageErrors).toEqual([]);
  });

  test('a Word file with a different XML prefix, deleted runs and soft breaks preserves visible measurements', async ({ page, pageErrors }) => {
    await seed(page, '');
    await runPaletteAction(page, 'Writer Pro');
    const { buildZip } = await import('../src/ooxml_zip');
    const data = `<m:document xmlns:m="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><m:body>
      <m:p><m:pPr><m:pStyle m:val="Heading2"/></m:pPr><m:r><m:t>Measurements</m:t></m:r></m:p>
      <m:p><m:r><m:t>&#62; 0.</m:t></m:r><m:del><m:r><m:t>999</m:t></m:r></m:del>
      <m:r><m:t>5 mg/kg</m:t><m:br /><m:t>[@${key}]</m:t></m:r></m:p>
    </m:body></m:document>`;
    await page.locator('#aos-w-docx-in').setInputFiles({
      name: 'revisions.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from(buildZip([{ name: 'word/document.xml', data }])),
    });
    await expect(page.locator('#aos-w-body-ta')).toHaveValue('## Measurements\n\n> 0.5 mg/kg\n[@' + key + ']');
    const { xml } = await writerXml(page);
    expect(xml).toContain('&gt; 0.5 mg/kg');
    expect(xml).not.toContain('10.1145/3534678.3539081');
    expect(pageErrors).toEqual([]);
  });

  test('the Word comment points at the second repeat after editing earlier text', async ({ page, pageErrors }) => {
    const body = '# Methods\nrepeat\n\n# Results\nrepeat';
    await seed(page, body);
    await runPaletteAction(page, 'Writer Pro');
    const editor = page.locator('#aos-w-body-ta');
    await editor.evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(el.value.lastIndexOf('repeat'), el.value.length);
    });
    await page.locator('#aos-w-add-comment').click();
    await page.locator('#aos-w-mc-new').fill('Verify the second observation.');
    await page.locator('#aos-w-mc-post').click();
    await expect.poll(async () => (await writer(page)).marginComments[0]?.offset).toBe(body.lastIndexOf('repeat'));
    await editor.press('Control+Home');
    await page.keyboard.insertText('Summary\n');
    await expect.poll(async () => (await writer(page)).marginComments[0]?.offset).toBe(body.lastIndexOf('repeat') + 8);
    const { xml } = await writerXml(page);
    expect(xml.indexOf('w:commentRangeStart')).toBeGreaterThan(xml.indexOf('Results'));
    expect(xml.slice(xml.indexOf('w:commentRangeStart'), xml.indexOf('w:commentRangeEnd'))).toContain('>repeat<');
    expect(pageErrors).toEqual([]);
  });
});

test('a project clip stays literal through preview, undo, reload, Notes, Writer and an inspector rename', async ({ page, pageErrors }) => {
  await seed(page, '');
  await capture(page, 'doc-asreview', measured);
  await runPaletteAction(page, 'Research Studio · Project draft');
  const draft = page.locator('.rs-writing-editor');
  await draft.fill(authored + '\n\n');
  await pastePlain(page, '.rs-writing-editor');
  const initial = authored + '\n\n' + measured;
  await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.text).toBe(measured);
  await draft.press('Control+End');
  await draft.press('Control+Shift+Home');
  await draft.press('Backspace');
  await expect(draft).toHaveValue('');
  await draft.press('Control+z');
  await expect(draft).toHaveValue(initial);
  await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.text).toBe(measured);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Research Studio · Project draft');
  await expect(draft).toHaveValue(initial);
  await page.locator('[data-rw-preview]').click();
  await expect(page.locator('.rs-writing-preview')).toContainText(measured);
  await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(1);
  await page.locator('[data-rw-note]').click();
  await expect.poll(async () => (await currentNote(page))?.captured?.[0]?.text).toBe(measured);
  await expect(page.locator('#obs-live-preview')).toContainText(measured);
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.locator('[data-rw-writer]').click();
  await page.locator('#rs-send-to-writer [data-append]').click();
  await expect.poll(async () => (await writer(page)).captured?.[0]?.text).toBe(measured);
  await expandKey(page);
  const updated = 'Author [@Changed2025].\n\n' + measured;
  await expect.poll(async () => (await activeProject(page)).draft).toBe(updated);
  await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(updated);
  await expect.poll(async () => (await currentNote(page)).body).toBe(updated);
  expect(pageErrors).toEqual([]);
});

test('Writer picker keeps both abstract and body, measured symbols and source boundaries after a mode switch', async ({ page, pageErrors }) => {
  await seed(page, authored + '\n\n');
  await capture(page, 'doc-asreview', measured);
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('#aos-w-abs').fill(authored + '\n\n');
  await pastePlain(page, '#aos-w-abs');
  await pastePlain(page, '#aos-w-body-ta');
  await expect.poll(async () => (await writer(page)).abstractCaptured?.[0]?.text).toBe(measured);
  await expect.poll(async () => (await writer(page)).captured?.[0]?.text).toBe(measured);
  await page.locator('[data-wmode=preview]').click();
  await expect(page.locator('.aos-paper-preview')).toContainText(measured);
  await page.locator('[data-wmode=manuscript]').click();
  for (const id of ['#aos-w-abs', '#aos-w-body-ta']) await expect(page.locator(id)).toHaveValue(authored + '\n\n' + measured);
  await page.locator('#aos-w-push-word').click();
  await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toBe(measured);
  await expandKey(page);
  for (const name of ['bodyMarkdown', 'abstractText']) {
    await expect.poll(async () => (await writer(page))[name]).toBe('Author [@Changed2025].\n\n' + measured);
  }
  await expect.poll(async () => (await wordBlocks(page)).find((b) => b.text?.startsWith('Abstract:'))?.text)
    .toBe('Abstract: Author [@Changed2025].\n\n' + measured);
  expect((await wordBlocks(page)).at(-1)?.text).toBe(measured);
  expect(pageErrors).toEqual([]);
});

for (const separator of [false, true]) {
  test('reject restores a final clipped paragraph and its protection ' + (separator ? 'with' : 'without') + ' its separator', async ({ page, pageErrors }) => {
    await seed(page, authored);
    await capture(page, 'doc-asreview', measured);
    await sendClips(page, 'writer', 'plain');
    const editor = page.locator('#aos-w-body-ta');
    await expect(editor).toHaveValue(authored + '\n\n' + measured);
    await editor.focus();
    await editor.evaluate((el, start) => {
      const field = el as HTMLTextAreaElement;
      field.setSelectionRange(start, field.value.length);
    }, authored.length + (separator ? 0 : 2));
    await editor.press('Backspace');
    await expect.poll(async () => (await writer(page)).trackedChanges[0]?.removedCaptures?.[0]?.text).toBe(measured);
    await editor.blur();
    await page.locator('[data-tc-act=reject]').click();
    await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(authored + '\n\n' + measured);
    await expect.poll(async () => (await writer(page)).captured?.[0]?.text).toBe(measured);
    await expandKey(page);
    await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe('Author [@Changed2025].\n\n' + measured);
    expect(pageErrors).toEqual([]);
  });
}

test('a single-paper clip keeps both header and semantically bound attribution after key reuse', async ({ page, pageErrors }) => {
  await boot(page);
  await capture(page, 'doc-fsrs', 'This exact paper.');
  await sendClips(page, 'vault', 'obsidian');
  await expect(page.locator('#obs-live-preview [data-fks-open-doc=doc-fsrs]')).toHaveCount(2);
  await expandKey(page);
  await expect.poll(async () => (await currentNote(page))?.frontmatter.citekey).toBe('Changed2025');
  await page.locator('[data-cat-id="doc-asreview"]').first().click();
  await page.locator('#dm-bib-key').fill(key);
  await page.locator('#dm-bib-key').blur();
  await expect(page.locator('#dm-bib-key')).toHaveValue(key);
  await runPaletteAction(page, 'Obsidian');
  for (const section of ['#obs-live-preview', '.fks-inspector']) {
    await expect(page.locator(section + ' [data-fks-open-doc=doc-asreview]')).toHaveCount(0);
    await expect(page.locator(section + ' [data-fks-open-doc=doc-fsrs]').first()).toBeVisible();
  }
  await expect(page.locator('#obs-live-preview [data-fks-open-doc=doc-fsrs]')).toHaveCount(2);
  expect(pageErrors).toEqual([]);
});

test('Discourse exports a quotation with nested examples and keeps the actual reference editable', async ({ page, pageErrors }) => {
  const quote = 'A "nested" [@' + key + '] and {' + key + '} are literal (n = 45).';
  await page.addInitScript(({ quote, key }) => localStorage.setItem('folio_discourse_qce_v7', JSON.stringify([{
    id: 'claim', sourceLibraryId: 'default', questionText: 'Evidence?', claimText: 'My own interpretation.',
    evidence: [{ id: 'item', sourceLibraryId: 'default', docId: 'doc-fsrs', citekey: key, pageOrLoc: 'p. 2', quote, intent: 'Supports' }],
  }])), { quote, key });
  await seed(page, '');
  await runPaletteAction(page, 'QCE');
  await page.locator('#dl-send-word').click();
  await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toContain(quote);
  await inspector(page);
  await page.locator('#dm-bib-key').fill('Changed2025');
  await page.locator('#dm-bib-key').blur();
  await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toBe('[Supports] "' + quote + '" (p. 2) [@Changed2025]');
  expect(pageErrors).toEqual([]);
});

test('stage sync and paper picker keep personal conclusions, then propose an update for an edited source', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Obsidian');
  const picker = page.locator('#obs-lit-doc-picker, #obs-empty-lit');
  await picker.selectOption('doc-fsrs');
  const area = page.locator('#obs-md-textarea');
  await expect(area).toHaveValue(/Bibliographic Provenance/);
  const personal = '## Personal Synthesis\n\nMy conclusion. Keep all trailing spaces.  \n';
  const saved = (await area.inputValue()).split('## Personal Synthesis')[0] + personal;
  await area.fill(saved);
  await expect.poll(async () => (await currentNote(page))?.body).toBe(saved);
  await inspector(page);
  await page.locator('[data-dm-tab=annotations]').click();
  await page.locator('#dm-rev-stage').selectOption('Top priority');
  await expect.poll(async () => (await currentNote(page))?.body).toContain('Top priority');
  expect((await currentNote(page)).body.endsWith(personal)).toBeTruthy();
  await runPaletteAction(page, 'Obsidian');
  await picker.selectOption('doc-fsrs');
  await expect(area).toHaveValue(/My conclusion/);
  const edited = 'My independent summary\n' + await area.inputValue();
  await area.fill(edited);
  await expect.poll(async () => (await currentNote(page))?.body).toBe(edited);
  await picker.selectOption('doc-fsrs');
  await page.locator('.fks-source-review summary').click();
  await expect(page.getByLabel('Proposed source update')).toHaveValue(/Bibliographic Provenance/);
  expect((await currentNote(page)).body).toBe(edited);
  expect(pageErrors).toEqual([]);
});

test('scaffold appends only headings and rejecting it restores all original prose', async ({ page, pageErrors }) => {
  const original = 'Keep the original discussion.\n\nAuthor note with trailing space. ';
  await seed(page, original);
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('#aos-w-apply-tpl').click();
  await expect.poll(async () => (await writer(page)).trackedChanges.length).toBe(1);
  const saved = await writer(page);
  expect(saved.bodyMarkdown.startsWith(original)).toBeTruthy();
  expect(saved.baselineSnapshot).toBe('Original comparison');
  const inserted = saved.bodyMarkdown.slice(original.length);
  expect(inserted.trim().split('\n').filter(Boolean).every((s: string) => /^#+ /.test(s))).toBeTruthy();
  await page.locator('[data-tc-act=reject]').click();
  await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(original);
  expect((await writer(page)).baselineSnapshot).toBe('Original comparison');
  // A later sentence next to the headings must never join the same change.
  await page.locator('#aos-w-apply-tpl').click();
  await expect.poll(async () => (await writer(page)).bodyMarkdown).not.toBe(original);
  const after = '\nMy own additional interpretation.';
  await page.locator('#aos-w-body-ta').fill((await writer(page)).bodyMarkdown + after);
  await expect.poll(async () => (await writer(page)).trackedChanges.filter((c: {status: string}) => c.status === 'pending').length).toBe(2);
  const entry = (await writer(page)).trackedChanges.find((c: { sectionHeadings?: boolean; status: string }) => c.sectionHeadings && c.status === 'pending');
  await page.locator('[data-tc-act=reject][data-tc-id="' + entry.id + '"]').click();
  await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(original + after);
  expect((await writer(page)).baselineSnapshot).toBe('Original comparison');
  expect(pageErrors).toEqual([]);
});

test('copy preserves every heading level and InCite leaves measurements, quotes and examples intact', async ({ page, pageErrors }) => {
  const prose = 'A benefit (n = 45) [@' + key + ']';
  const quote = 'The study (n = 32) [@' + key + '] {' + key + '}';
  const literal = '`{' + key + '}`';
  await seed(page, ['# Analysis', '## Method', prose, '> ' + quote, literal, '{' + key + '}', '### Conclusions'].join('\n'));
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('#aos-w-push-word').click();
  await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toBe('Conclusions');
  const headings = (await wordBlocks(page)).filter((b) => b.kind === 'heading').map((b) => [b.level, b.text]);
  expect(headings).toEqual([[1, 'Analysis report'], [1, 'Analysis'], [2, 'Method'], [3, 'Conclusions']]);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-reformat');
  await expect.poll(async () => (await wordBlocks(page)).some((b) => b.text === '{' + key + '}')).toBeFalsy();
  const after = await wordBlocks(page);
  expect(after.map((b) => b.text)).toEqual(expect.arrayContaining([prose, quote, literal]));
  expect(after.some((b) => b.kind === 'quote' && b.text === quote)).toBeTruthy();
  expect(pageErrors).toEqual([]);
});

test('every Quick Word field has a distinct name including table coordinates', async ({ page, pageErrors }) => {
  await seed(page, '');
  await runPaletteAction(page, 'Open Built-In Word');
  for (const action of ['add-h1', 'add-h2', 'add-bullet', 'add-quote', 'add-table']) {
    await page.locator('[data-wact="' + action + '"]').click();
  }
  const fields = page.locator('[data-wblock],[data-wtbl-block],[data-wact=doc-title]');
  expect(await fields.count()).toBeGreaterThanOrEqual(12);
  await expect(fields.and(page.getByRole('textbox', { name: '' , exact: true }))).toHaveCount(0);
  const names = await fields.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(new Set(names).size).toBe(names.length);
  await expect(page.locator('[data-wtbl-row="1"][data-wtbl-col="2"]')).toHaveAccessibleName(/row 2, column 3/i);
  expect(pageErrors).toEqual([]);
});

test('the same Reader quotation stays literal after a Library rename in both Writer and Quick Word', async ({ page, pageErrors }) => {
  const quoted = 'Our input used [@' + key + '] as a literal token.';
  await seed(page, 'The authored reference [@' + key + '].');
  await capture(page, 'doc-asreview', quoted);
  await sendClips(page, 'writer', 'bulleted');
  await expect.poll(async () => (await writer(page)).bodyMarkdown).toContain(quoted);
  await sendClips(page, 'word', 'bulleted');
  await expect.poll(async () => (await wordBlocks(page)).at(-1)?.text).toContain(quoted);
  await inspector(page);
  await page.locator('#dm-bib-key').fill('Changed2025');
  await page.locator('#dm-bib-key').blur();
  await expect.poll(async () => (await writer(page)).bodyMarkdown).toContain('The authored reference [@Changed2025]');
  expect((await writer(page)).bodyMarkdown).toContain(quoted);
  expect((await wordBlocks(page)).at(-1)?.text).toContain(quoted);
  expect(pageErrors).toEqual([]);
});

test('a collection stores both source identities and suppresses preview and outgoing routes in another library', async ({ page, pageErrors }) => {
  await boot(page);
  await capture(page, 'doc-fsrs', 'First source.');
  await capture(page, 'doc-asreview', 'Second source.');
  await sendClips(page, 'vault', 'obsidian');
  await expect.poll(async () => (await currentNote(page))?.capturedPapers?.length).toBe(2);
  const note = await currentNote(page);
  expect(note.citationLibraryId).toBe('default');
  expect(note.capturedPapers.map((p: { libraryId: string; docId: string }) => [p.libraryId, p.docId]))
    .toEqual([['default', 'doc-fsrs'], ['default', 'doc-asreview']]);
  await expect(page.locator('#obs-live-preview [data-fks-open-doc=doc-fsrs]').first()).toBeVisible();
  await page.evaluate((key) => {
    const data = JSON.parse(localStorage.getItem(key)!);
    const n = data.obsidian.notes.find((note: { id: string }) => note.id === data.obsidian.activeNoteId);
    n.citationLibraryId = 'another';
    n.capturedPapers.forEach((paper: { libraryId: string }) => paper.libraryId = 'another');
    localStorage.setItem(key, JSON.stringify(data));
  }, vault);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Obsidian');
  await expect(page.locator('#obs-live-preview')).toContainText('First source.');
  await expect(page.locator('[data-fks-open-doc]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('re-adding a clip after replacing the quote still lets a fresh confirmation send both sources', async ({ page, pageErrors }) => {
  await seed(page, '');
  await capture(page, 'doc-asreview', measured);
  await runPaletteAction(page, 'Research Studio · Project draft');
  await pastePlain(page, '.rs-writing-editor');
  await expect.poll(async () => (await activeProject(page))?.draftCaptured?.length).toBe(1);
  await page.locator('.rs-writing-editor').press('Control+a');
  await page.keyboard.insertText(authored);
  await expect.poll(async () => (await activeProject(page))?.draft).toBe(authored);
  await pastePlain(page, '.rs-writing-editor');
  await expect.poll(async () => (await activeProject(page))?.draftCaptured?.length).toBe(1);
  await page.locator('[data-rw-writer]').click();
  await page.locator('[data-append]').click();
  await expect.poll(async () => (await writer(page))?.captured?.[0]?.source?.docId).toBe('doc-asreview');
  expect((await writer(page)).bindings[0].docId).toBe('doc-fsrs');
  expect(pageErrors).toEqual([]);
});

test.describe('Writing source and history safeguards', () => {
  test('a leading newline survives handoff, later edits, a rename and DOCX export', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('.rs-writing-editor').press('Enter');
    await pastePlain(page, '.rs-writing-editor');
    const initial = '\n' + measured;
    await expect.poll(async () => (await activeProject(page))?.draft).toBe(initial);
    await page.locator('[data-rw-note]').click();
    const note = page.locator('#obs-md-textarea');
    await expect(note).toHaveValue(initial);
    await note.press('Control+End');
    await page.keyboard.insertText(' X');
    await expect.poll(async () => (await currentNote(page))?.body).toBe(initial + ' X');
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('[data-rw-writer]').click();
    await page.locator('[data-append]').click();
    const body = page.locator('#aos-w-body-ta');
    await expect(body).toHaveValue(initial);
    await body.press('Control+End');
    await page.keyboard.insertText(' X');
    await expect.poll(async () => (await writer(page))?.bodyMarkdown).toBe(initial + ' X');
    expect((await writer(page)).captured?.[0]).toMatchObject({ text: measured, start: 1 });
    const abstract = page.locator('#aos-w-abs');
    await abstract.fill('\n');
    await pastePlain(page, '#aos-w-abs');
    await page.locator('[data-wmode=preview]').click();
    await page.locator('[data-wmode=manuscript]').click();
    await expect(abstract).toHaveValue(initial);
    await abstract.press('Control+End');
    await page.keyboard.insertText(' X');
    await expect.poll(async () => (await writer(page)).abstractText).toBe(initial + ' X');
    expect((await writer(page)).abstractCaptured?.[0]?.text).toBe(measured);
    const { xml } = await writerXml(page);
    expect(xml).toContain('&gt; 0.5 mg/kg');
    expect(xml).not.toContain('10.1145/3534678.3539081');
    await expandKey(page);
    expect((await currentNote(page)).body).toBe(initial + ' X');
    expect((await writer(page)).bodyMarkdown).toBe(initial + ' X');
    expect(pageErrors).toEqual([]);
  });

  test('picker replacements restore a selection and source identities in Studio, Notes and untracked Writer', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    const previous = authored + '\n\n' + measured;
    const studio = page.locator('.rs-writing-editor');
    await studio.fill(authored + '\n\n');
    await pastePlain(page, '.rs-writing-editor');
    await expect.poll(async () => (await activeProject(page))?.draft).toBe(previous);
    await capture(page, 'doc-fsrs', 'Replacement.');
    async function replace(selector: string) {
      const field = page.locator(selector);
      await field.press('Control+a');
      await field.press('Control+Shift+v');
      await page.locator('#cs-picker-format').selectOption('plain');
      await page.locator('#cs-picker-q').press('Enter');
      await expect(field).toHaveValue('Replacement.');
      if (selector === '.rs-writing-editor') await expect(page.locator('[data-rw-undo]')).toBeVisible();
      await field.press('Control+z');
      await expect(field).toHaveValue(previous);
      expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, previous.length]);
      await field.press('Control+y');
      await expect(field).toHaveValue('Replacement.');
      if (selector === '.rs-writing-editor') await page.locator('[data-rw-undo]').click();
      else await field.press('Control+z');
      await expect(field).toHaveValue(previous);
    }
    await replace('.rs-writing-editor');
    await expect.poll(async () => (await activeProject(page))?.draft).toBe(previous);
    expect((await activeProject(page)).draftCaptured[0].source.docId).toBe('doc-asreview');
    expect((await activeProject(page)).draftBindings[0].docId).toBe('doc-fsrs');
    await page.locator('[data-rw-note]').click();
    await replace('#obs-md-textarea');
    await expect.poll(async () => (await currentNote(page)).body).toBe(previous);
    expect((await currentNote(page)).captured[0].source.docId).toBe('doc-asreview');
    const note = page.locator('#obs-md-textarea');
    await note.press('Control+a');
    await page.locator('[data-obs-fmt=bold]').click();
    await expect.poll(async () => (await currentNote(page)).body).toBe('**' + previous + '**');
    expect((await currentNote(page)).captured[0]).toMatchObject({ text: measured, start: previous.indexOf(measured) + 2 });
    expect((await currentNote(page)).bindings[0]).toMatchObject({ docId: 'doc-fsrs', start: previous.indexOf('@') + 2 });
    await note.press('Control+z');
    await expect.poll(async () => (await currentNote(page)).body).toBe(previous);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('[data-rw-writer]').click();
    await page.locator('[data-append]').click();
    await page.locator('#aos-w-toggle-tc').click();
    await expect(page.locator('#aos-w-toggle-tc')).toContainText('OFF');
    await replace('#aos-w-body-ta');
    await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(previous);
    expect((await writer(page)).captured[0].source.docId).toBe('doc-asreview');
    expect((await writer(page)).trackedChanges).toEqual([]);
    await page.reload();
    await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
    expect((await activeProject(page)).draft).toBe(previous);
    expect((await writer(page)).bodyMarkdown).toBe(previous);
    expect((await currentNote(page)).body).toBe(previous);
    expect(pageErrors).toEqual([]);
  });

  test('identical picker text keeps its own undo boundary when only attribution changes', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', authored);
    await runPaletteAction(page, 'Research Studio · Project draft');
    const field = page.locator('.rs-writing-editor');
    const undo = page.locator('[data-rw-undo]');
    await field.fill(authored);
    await expect.poll(async () => (await activeProject(page))?.draftBindings?.[0]?.docId).toBe('doc-fsrs');
    for (let i = 0; i < 2; i++) {
      await field.press('Control+a');
      await field.press('Control+Shift+v');
      await page.locator('#cs-picker-format').selectOption('plain');
      await page.locator('#cs-picker-q').press('Enter');
      await expect(undo).toBeVisible();
      await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.source?.docId).toBe('doc-asreview');
    }
    await undo.click();
    await expect(undo).toBeHidden();
    await expect(field).toHaveValue(authored);
    await field.press('Control+z');
    await expect.poll(async () => (await activeProject(page))?.draftBindings?.[0]?.docId).toBe('doc-fsrs');
    await field.press('Control+Shift+z');
    await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.source?.docId).toBe('doc-asreview');
    expect((await activeProject(page))?.draftBindings?.length ?? 0).toBe(0);
    expect(pageErrors).toEqual([]);
  });

  test('raw YAML paste and undo keep source positions relative to the note body', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('.rs-writing-editor').fill(authored);
    await page.locator('[data-rw-note]').click();
    const field = page.locator('#obs-md-textarea');
    await expect(field).toHaveValue(authored);
    await page.locator('#obs-toggle-yaml').click();
    await expect(field).toHaveValue(/^---\n/);
    const raw = await field.inputValue();
    await pastePlain(page, '#obs-md-textarea');
    await expect.poll(async () => (await currentNote(page))?.captured?.[0]?.start).toBe(authored.length);
    await capture(page, 'doc-fsrs', 'Another measurement. ' + measured);
    await field.press('Control+a');
    await field.press('Control+Shift+v');
    await page.locator('#cs-picker-format').selectOption('plain');
    await page.locator('#cs-picker-q').press('Enter');
    await expect(field).toHaveValue('Another measurement. ' + measured);
    await expect.poll(async () => (await currentNote(page))?.body).toBe('Another measurement. ' + measured);
    expect((await currentNote(page)).captured?.[0]).toMatchObject({ start: 0, text: 'Another measurement. ' + measured, source: { docId: 'doc-fsrs' } });
    await field.press('Control+z');
    await expect(field).toHaveValue(raw + measured);
    await field.press('Control+z');
    await expect(field).toHaveValue(raw);
    await expect.poll(async () => (await currentNote(page))?.body).toBe(authored);
    expect((await currentNote(page)).bindings?.[0]?.docId).toBe('doc-fsrs');
    expect(pageErrors).toEqual([]);
  });

  test('tracked Writer picker and toolbar undo restore revisions alongside the sources', async ({ page, pageErrors }) => {
    await seed(page, authored);
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Writer Pro');
    const body = page.locator('#aos-w-body-ta');
    await body.press('Control+a');
    await body.press('Control+Shift+v');
    await page.locator('#cs-picker-format').selectOption('plain');
    await page.locator('#cs-picker-q').press('Enter');
    await expect.poll(async () => (await writer(page))?.trackedChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'delete', text: authored, removedBindings: [expect.objectContaining({ docId: 'doc-fsrs' })] }),
      expect.objectContaining({ kind: 'insert', text: measured }),
    ]));
    const revisions = (await writer(page)).trackedChanges;
    expect((await writer(page)).captured[0].source.docId).toBe('doc-asreview');
    await page.locator('#aos-w-ins-eq').click();
    await expect(body).toHaveValue(/\$\$/);
    await body.press('Control+z');
    await expect(body).toHaveValue(measured);
    await expect.poll(async () => (await writer(page)).trackedChanges).toEqual(revisions);
    await body.press('Control+z');
    await expect(body).toHaveValue(authored);
    await expect.poll(async () => (await writer(page)).trackedChanges).toEqual([]);
    expect((await writer(page)).bindings[0].docId).toBe('doc-fsrs');
    await body.press('Control+y');
    await expect(body).toHaveValue(measured);
    await expect.poll(async () => (await writer(page)).trackedChanges).toEqual(revisions);
    expect((await writer(page)).captured[0].source.docId).toBe('doc-asreview');
    expect(pageErrors).toEqual([]);
  });

  test('a hundred keystrokes, native undo and redo keep the quotation literal', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await pastePlain(page, '.rs-writing-editor');
    const field = page.locator('.rs-writing-editor');
    await field.press('Control+a');
    await field.pressSequentially('x'.repeat(100));
    await expect.poll(async () => (await activeProject(page))?.draft).toBe('x'.repeat(100));
    // A browser can combine a typing run or deliver each edit separately.
    for (let n = 0; n < 100 && (await field.inputValue()) !== measured; n++) await field.press('Control+z');
    await expect(field).toHaveValue(measured);
    await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.source?.docId).toBe('doc-asreview');
    await expect(page.locator('[data-rw-undo]')).toBeVisible();
    for (let n = 0; n < 100 && (await field.inputValue()) !== 'x'.repeat(100); n++) await field.press('Control+y');
    await expect(field).toHaveValue('x'.repeat(100));
    for (let n = 0; n < 100 && (await field.inputValue()) !== measured; n++) await field.press('Control+z');
    await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.text).toBe(measured);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('a 2,500-paragraph paste saves, then undo restores the final source', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    const field = page.locator('.rs-writing-editor');
    const prefix = ('Evidence in paragraph. Text and more. [@' + key + '] (p. 2).\n\n').repeat(2500);
    await field.fill(prefix);
    await expect(page.locator('[data-rw-save]')).toHaveText('Saved locally');
    await expect.poll(async () => (await activeProject(page))?.draft?.length).toBe(prefix.length);
    await pastePlain(page, '.rs-writing-editor');
    await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.start).toBe(prefix.length);
    await field.evaluate((el: HTMLTextAreaElement, start) => el.setSelectionRange(start, el.value.length), prefix.length);
    await field.pressSequentially('New result');
    await expect.poll(async () => (await activeProject(page))?.draft?.length).toBe(prefix.length + 10);
    for (let n = 0; n < 10 && (await field.inputValue()) !== prefix + measured; n++) await field.press('Control+z');
    await expect.poll(async () => (await activeProject(page))?.draftCaptured?.[0]?.source?.docId).toBe('doc-asreview');
    expect((await activeProject(page)).draftBindings).toHaveLength(2500);
    await expect(page.locator('[data-rw-save]')).toHaveText('Saved locally');
    expect(pageErrors).toEqual([]);
  });

  test('a heading inserted while typing updates binder moves and jump targets immediately', async ({ page, pageErrors }) => {
    const methods = '# Methods\nHow', results = '# Results\nWhat', conclusions = '# Conclusions\nWhy';
    await seed(page, [methods, results, conclusions].join('\n\n'));
    await runPaletteAction(page, 'Writer Pro');
    const field = page.locator('#aos-w-body-ta');
    await field.press('Control+Home');
    await page.keyboard.insertText('# Overview\n\n');
    await page.getByRole('button', { name: 'Move “Results” up' }).click();
    const moved = ['# Overview', results, methods, conclusions].join('\n\n');
    await expect(field).toHaveValue(moved);
    await field.press('Control+Home');
    await page.keyboard.insertText('Preamble.\n');
    await page.locator('[data-binder-jump]').filter({ hasText: 'Methods' }).click();
    expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('# Methods');
    expect(pageErrors).toEqual([]);
  });

  test('only the outside citation follows an inspector rename in all three editors', async ({ page, pageErrors }) => {
    const quote = 'The instructions said “Use [@' + key + '] in a sample file.”';
    await seed(page, '');
    await runPaletteAction(page, 'Research Studio · Project draft');
    const draft = page.locator('.rs-writing-editor');
    await draft.fill(quote);
    await page.locator('[data-rw-preview]').click();
    await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(0);
    await page.locator('[data-rw-edit]').click();
    await draft.fill(quote + ' ' + authored);
    await page.locator('[data-rw-note]').click();
    await expect(page.locator('#obs-md-textarea')).toHaveValue(quote + ' ' + authored);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.locator('[data-rw-writer]').click();
    await page.locator('[data-append]').click();
    await expect(page.locator('#aos-w-body-ta')).toHaveValue(quote + ' ' + authored);
    const { xml } = await writerXml(page);
    expect(xml).toContain('[@' + key + ']');
    expect(xml).toContain('10.1145/3534678.3539081');
    await expandKey(page);
    const expected = quote + ' Author [@Changed2025].';
    await expect.poll(async () => (await activeProject(page)).draft).toBe(expected);
    await expect.poll(async () => (await currentNote(page)).body).toBe(expected);
    await expect.poll(async () => (await writer(page)).bodyMarkdown).toBe(expected);
    expect(pageErrors).toEqual([]);
  });

  test('quota recovery and editor Markdown downloads both preserve literal examples after reopening', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-asreview', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    await page.evaluate(() => {
      const previous = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === 'folio_research_projects_v1') throw new DOMException('Deliberate test quota', 'QuotaExceededError');
        return previous.call(this, name, value);
      };
    });
    await pastePlain(page, '.rs-writing-editor');
    await expect(page.locator('[data-rw-save]')).toHaveText('Draft not saved');
    async function download(selector: string) {
      const pending = page.waitForEvent('download');
      await page.locator(selector).click();
      const file = await pending;
      return (await import('node:fs/promises')).readFile(await file.path(), 'utf8');
    }
    const normal = await download('[data-rw-download]');
    await page.locator('[data-unsaved]').click();
    const recovery = page.locator('#rs-draft-recovery');
    await recovery.locator('[data-discard]').click();
    await expect(recovery.locator('[data-keep]')).toBeFocused();
    await recovery.locator('[data-keep]').press('Enter');
    await expect(recovery.locator('[data-download]')).toBeFocused();
    const recovered = await download('#rs-draft-recovery [data-download]');
    expect(recovered).toBe(normal);
    expect(recovered).toContain('\\> 0.5 mg/kg');
    const peer = await page.context().newPage();
    try {
      await boot(peer);
      await runPaletteAction(peer, 'Research Studio · Project draft');
      await peer.locator('.rs-writing-editor').fill(recovered);
      await peer.locator('[data-rw-preview]').click();
      await expect(peer.locator('.rs-writing-preview')).toContainText(measured);
      await expect(peer.locator('.rs-writing-preview [data-rw-open], .rs-writing-preview blockquote')).toHaveCount(0);
    } finally { await peer.close(); }
    expect(pageErrors).toEqual([]);
  });

  test('a bulleted Stack citation keeps the page button and sends a working page link to Notes', async ({ page, pageErrors }) => {
    await seed(page, '');
    await capture(page, 'doc-fsrs', measured);
    await runPaletteAction(page, 'Research Studio · Project draft');
    const draft = page.locator('.rs-writing-editor');
    await draft.press('Control+Shift+v');
    await page.locator('#cs-picker-format').selectOption('bulleted');
    await page.locator('#cs-picker-q').press('Enter');
    await expect.poll(async () => (await activeProject(page))?.draftBindings?.[0]?.page).toBe(2);
    await page.locator('[data-rw-preview]').click();
    const source = page.locator('.rs-writing-preview [data-rw-open=doc-fsrs]');
    await expect(source).toHaveAttribute('data-rw-page', '2');
    await expect(source).toHaveText('[@' + key + ', p. 2]');
    await page.locator('[data-rw-note]').click();
    await expect.poll(async () => (await currentNote(page))?.body).toContain('folio://doc/doc-fsrs?page=2&library=default');
    const link = page.locator('#obs-live-preview').getByText('p. 2', { exact: true });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.locator('[data-page-sheet="2"]').first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});

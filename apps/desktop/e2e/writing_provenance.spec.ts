import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

const office = 'folio_office_stats_lab_v1:default';
const word = 'folio_word_doc_v8:default';
const vault = 'folio_knowledge_suites_v1';
const key = 'ye2022stochastic';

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
function wordBlocks(page: Page): Promise<{ kind: string; level?: number; text?: string }[]> {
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

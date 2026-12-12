import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test('Writing labels sample references and can undo insertion, repair and a plan after switching projects', async ({ page, pageErrors }) => {
  const initial = 'Before [@missing] (p. 2), then [@missing].';
  await page.addInitScript((draft) => {
    const project = {
      id: 'writing', title: 'Manuscript', question: '', archived: false, paperIds: ['doc-fsrs'],
      draft, wordTarget: 1000, updatedAt: '', ideas: [], reviews: [],
      evidence: [{
        id: 'saved', docId: 'doc-epub-book', kind: 'Sample reading note', text: 'A reading note for this test.',
        claim: 'Example', title: '', interpretation: '', page: 2, stance: 'context', checked: false, createdAt: '',
      }, {
        id: 'gone', docId: 'removed-book', kind: 'Reading note', text: 'Check against the original.',
        claim: 'Check source', title: 'Missing book', interpretation: '', page: 7, locator: 'chapter',
        stance: 'context', checked: false, createdAt: '',
      }],
    };
    localStorage.setItem('folio_research_projects_v1', JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: project.id,
      projects: [project, { ...project, id: 'other', title: 'Other project', draft: 'A separate draft.' }],
    }] }));
    const original = document.execCommand.bind(document);
    document.execCommand = (command, ui, value) => command === 'insertText' ? false : original(command, ui, value);
  }, initial);
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project draft');
  const root = page.locator('.rs-root');
  const editor = root.getByLabel('Project draft');
  const undo = root.locator('[data-rw-undo]');
  await expect(editor).toHaveValue(initial);
  await root.locator('[data-rw-issues]').click();
  await root.locator('[data-rw-fix="0"]').click();
  const card = root.locator('.rs-writing-card').first();
  await expect(card).toContainText('Sample library');
  await expect(card.locator('[data-rw-replace]')).toHaveAccessibleName(/Sample library/);
  await expect(card.locator('[data-rw-open]')).toHaveAccessibleName(/Sample library/);
  expectAccessible(await audit(page), 'key repair');
  await card.locator('[data-rw-replace]').click();
  const repaired = initial.replace('@missing', '@ye2022stochastic');
  await expect(editor).toHaveValue(repaired);
  await expect(undo).toHaveText('Undo repair');

  // Navigation rebuilds the textarea. The undo snapshot belongs to the project.
  const switchProject = async (id: string) => {
    await root.getByLabel('Current research project').selectOption(id);
    await expect(root.locator('[data-section-nav="overview"]')).toHaveAttribute('aria-current', 'page');
    await expect(root.getByLabel('Current research project')).toHaveValue(id);
    await root.locator('[data-section-nav="writing"]').click();
  };
  await switchProject('other');
  await expect(undo).toBeHidden();
  await expect(editor).toHaveValue('A separate draft.');
  await switchProject('writing');
  await expect(editor).toHaveValue(repaired);
  await undo.click();
  await expect(editor).toHaveValue(initial);

  await root.locator('[data-rw-rail="references"]').click();
  await expect(card.locator('[data-rw-cite]')).toHaveAccessibleName(/Sample library/);
  await card.locator('[data-rw-cite]').click();
  await expect(editor).toHaveValue(/@ye2022stochastic/);
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initial);

  await root.locator('[data-rw-rail="evidence"]').click();
  await expect(root.locator('[data-rw-open="doc-epub-book"]')).toHaveAccessibleName(/Open ch\. 2/);
  await expect(root.locator('[data-rw-insert="saved"]')).toHaveAccessibleName(/ch\. 2/);
  await expect(root.locator('[data-rw-insert="gone"]')).toHaveAccessibleName(/ch\. 7/);
  await expect(root.locator('.rs-writing-source').filter({ hasText: 'Missing book' })).toContainText('ch. 7');
  await root.locator('[data-rw-plan]').click();
  await expect(root.locator('.rs-writing-plan-preview [data-rw-page="2"]')).toHaveText('[@ahrens2022smart] (ch. 2)');
  await expect(root.locator('.rs-writing-plan-preview')).toContainText('Missing book · ch. 7');
  await root.locator('[data-rw-append]').click();
  await expect(editor).toHaveValue(/## Example/);
  await expect(editor).toHaveValue(/\[@ahrens2022smart\] \(ch\. 2\)/);
  await expect(undo).toHaveText('Undo plan');
  await root.locator('[data-section-nav="ideas"]').click();
  await root.locator('[data-section-nav="writing"]').click();
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initial);
  await expect(undo).toBeHidden();

  // Later typing is never overwritten by restoring a stale insertion snapshot.
  await root.locator('[data-rw-insert="saved"]').click();
  await expect(undo).toBeVisible();
  await editor.fill('Later edits  ');
  await expect(undo).toBeHidden();
  await switchProject('other');
  await switchProject('writing');
  await expect(editor).toHaveValue('Later edits  ');
  expect(pageErrors).toEqual([]);
});

test('generated evidence keeps literal examples through Writer and InCite Reformat', async ({ page, pageErrors }) => {
  const phrase = 'Literal {ahrens2022smart} [@ahrens2022smart] {unknown} x@@example';
  const author = 'Author {ahrens2022smart}';
  await page.addInitScript(({ phrase, author }) => {
    const project = {
      id: 'writing', title: 'Manuscript', question: 'Compare {unknown}', archived: false, paperIds: ['doc-fsrs'],
      draft: '', wordTarget: 1000, updatedAt: '', ideas: [], reviews: [],
      evidence: [{ id: 'clip', docId: 'doc-fsrs', kind: 'Clipboard clip', text: phrase, claim: 'Heading {unknown}',
        title: '', interpretation: 'Check {unknown}', page: 2, stance: 'context', checked: false, createdAt: '' }],
    };
    localStorage.setItem('folio_research_projects_v1', JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: project.id, projects: [project],
    }] }));
    localStorage.setItem('folio_office_stats_lab_v1:default', JSON.stringify({
      version: 1, libraryId: 'default', sampleContent: false, activeSubSuite: 'writer',
      writer: { title: 'Paper', authors: '', affiliation: '', abstractText: '', mode: 'manuscript',
        bodyMarkdown: author, citationStyle: 'ieee', trackedChanges: [], marginComments: [] },
    }));
    localStorage.setItem('folio_word_doc_v8:default', JSON.stringify({ libraryId: 'default', title: 'Notes', blocks: [] }));
  }, { phrase, author });
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.locator('[data-rw-insert="clip"]').click();
  await page.locator('[data-rw-plan]').click();
  await expect(page.locator('.rs-writing-plan-preview [data-rw-open]')).toHaveCount(1);
  await page.locator('[data-rw-append]').click();
  await page.locator('[data-rw-preview]').click();
  await expect(page.locator('.rs-writing-preview [data-rw-open="doc-fsrs"]')).toHaveCount(2);
  await expect(page.locator('.rs-writing-preview [data-rw-open]')).toHaveCount(2);
  await page.locator('[data-rw-writer]').click();
  await page.locator('#rs-send-to-writer [data-append]').click();
  await expect(page.locator('#aos-w-body-ta')).toHaveValue(/x@@example \[@ye2022stochastic\]/);
  await page.locator('#aos-w-push-word').click();
  const prose = () => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('folio_word_doc_v8:default') ?? '{}');
    return (data.blocks ?? []).map((b: { text?: string }) => b.text ?? '').join('\n') as string;
  });
  await expect.poll(prose).toContain(author);
  const expected = phrase + ' [@ye2022stochastic] (p. 2)';
  expect((await prose()).split(expected)).toHaveLength(3);
  await runPaletteAction(page, 'Open Qiqqa InCite Citation Manager');
  await clickToolbarButton(page, '#inc-reformat');
  await expect.poll(prose).not.toContain(author);
  const after = await prose();
  expect(after).toMatch(/Author [^\n]+\[@ahrens2022smart\]/);
  expect(after.split(expected)).toHaveLength(3);
  expect(pageErrors).toEqual([]);
});

test('Sending a project draft to Writer preserves Markdown and numbers only real citations', async ({ page, pageErrors }) => {
  const prior = 'Previous manuscript  \n\n\n';
  await page.addInitScript((bodyMarkdown) => {
    localStorage.setItem('folio_office_stats_lab_v1:default', JSON.stringify({
      libraryId: 'default', version: 1, sampleContent: true, activeSubSuite: 'writer',
      writer: { title: 'Existing manuscript', mode: 'manuscript', bodyMarkdown, citationStyle: 'ieee',
        abstractText: 'Abstract source [@ahrens2022smart].',
        trackedChanges: [], marginComments: [] },
    }));
  }, prior);
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project draft');
  const markdown = [
    '    @indentedCode', '', 'Sources [@ye2022stochastic] [@VANDESCHOOT2021OPEN] and [@ye2022stochastic,@vandeschoot2021open].',
    '', 'Contact team@ye2022stochastic.org or type \\@ye2022stochastic.', '', '```', '[@example]', '```', '', 'Hard break  ',
  ].join('\n');
  await page.getByLabel('Project draft').fill(markdown);
  await page.locator('[data-rw-writer]').click();
  await page.locator('.rs-dialog [data-append]').click();
  await expect(page.locator('#aos-w-body-ta')).toHaveValue(prior + markdown);
  await page.locator('[data-wmode="preview"]').click();
  const body = page.locator('.aos-paper-columns');
  await expect(page.getByText('Abstract source [1].', { exact: false }).first()).toBeVisible();
  await expect(body).toContainText('Sources [2] [3] and [2, 3].');
  await expect(body).toContainText('Contact team@ye2022stochastic.org or type @ye2022stochastic.');
  await expect(body).toContainText('@indentedCode');
  await expect(body).toContainText('[@example]');
  await expect(body).not.toContainText('Reference not found');
  await expect(body).not.toContainText('[4]');
  expect(pageErrors).toEqual([]);
});

test('older Writer and Quick Word files need a deliberate library choice and stay intact', async ({ page, pageErrors }) => {
  const previous = {
    office: JSON.stringify({ version: 1, sampleContent: false, activeSubSuite: 'writer',
      writer: { title: 'Earlier manuscript', mode: 'manuscript', bodyMarkdown: 'Earlier [@ye2022stochastic].' } }),
    word: JSON.stringify({ title: 'Earlier Word document', blocks: [{ kind: 'paragraph', text: 'Earlier Word text.' }] }),
  };
  await page.addInitScript(({ office, word }) => {
    localStorage.setItem('folio_office_stats_lab_v1', office);
    localStorage.setItem('folio_word_doc_v8', word);
  }, previous);
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  await expect(page.locator('[data-office-copy]')).toBeVisible();
  await expect(page.locator('#aos-w-body-ta')).toHaveCount(0);
  await expect(page.locator('.aos-card').filter({ hasText: 'Earlier manuscript' })).toContainText('Earlier [@ye2022stochastic].');
  expectAccessible(await audit(page), 'Office library choice');
  await page.locator('[data-office-copy]').click();
  await expect(page.locator('#aos-w-body-ta')).toHaveValue('Earlier [@ye2022stochastic].');
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-word-copy]')).toBeVisible();
  expectAccessible(await audit(page), 'Quick Word library choice');
  await page.locator('[data-word-copy]').click();
  await expect(page.locator('[data-wact="doc-title"]')).toHaveValue('Earlier Word document');
  const stored = await page.evaluate(() => ({
    office: localStorage.getItem('folio_office_stats_lab_v1'),
    word: localStorage.getItem('folio_word_doc_v8'),
    scoped: ['folio_office_stats_lab_v1:default', 'folio_word_doc_v8:default'].map((key) =>
      JSON.parse(localStorage.getItem(key) ?? '{}').libraryId),
  }));
  expect(stored).toEqual({ ...previous, scoped: ['default', 'default'] });
  expect(pageErrors).toEqual([]);
});

test('Writer and Quick Word show only the documents owned by the open library', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const libraries = [{ id: 'default', title: 'Original library' }, { id: 'lib-second', title: 'Other library' }];
    localStorage.setItem('folio_browser_catalogs_v1', JSON.stringify({ hidden: [], libraries: libraries.map((lib) =>
      ({ ...lib, created_at_ms: 1, description: '', watch_folders: [] })) }));
    for (const { id, title } of libraries) {
      const key = 'folio_office_stats_lab_v1:' + id;
      if (localStorage.getItem(key)) continue;
      localStorage.setItem(key, JSON.stringify({ version: 1, sampleContent: false, libraryId: id,
        activeSubSuite: 'writer', writer: { title, bodyMarkdown: title + ' [@ye2022stochastic].',
          abstractText: '', mode: 'manuscript', citationStyle: 'ieee', trackedChanges: [], marginComments: [] } }));
      localStorage.setItem('folio_word_doc_v8:' + id, JSON.stringify({ libraryId: id, title, blocks: [] }));
    }
  });
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const editor = page.locator('#aos-w-body-ta');
  await expect(editor).toHaveValue('Original library [@ye2022stochastic].');
  await editor.fill('Revised original [@ye2022stochastic].');
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-wact="doc-title"]')).toHaveValue('Original library');
  await page.goto('/?folioLibrary=lib-second');
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Writer Pro');
  await expect(editor).toHaveValue('Other library [@ye2022stochastic].');
  await runPaletteAction(page, 'Open Built-In Word');
  await expect(page.locator('[data-wact="doc-title"]')).toHaveValue('Other library');
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  await expect(editor).toHaveValue('Revised original [@ye2022stochastic].');
  expect(pageErrors).toEqual([]);
});

test('Save to Notes transfers a linked draft with its originating library and leaves author text intact', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project draft');
  const draft = 'From [@ye2022stochastic] (p. 7). Contact x@Old. `[@Old]` remains literal.';
  await page.getByLabel('Project draft').fill(draft);
  await page.locator('[data-rw-note]').click();
  await expect.poll(() => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}');
    const note = data.obsidian?.notes?.[0];
    return [note?.citationLibraryId, note?.citationSource, note?.body];
  })).toEqual(['default', 'draft', expect.stringMatching(/folio:\/\/doc\/[^)]+\?page=7&library=default\).*Contact x@Old\. `\[@Old\]` remains literal\./)]);
  expect(pageErrors).toEqual([]);
});

test('Evidence to Notes preserves literal examples and follows only the selected paper', async ({ page, pageErrors }) => {
  const text = 'a * b * c, where x == y and p == q. See [[@ahrens2022smart]].';
  await page.addInitScript((quote) => {
    const key = 'folio_research_projects_v1';
    if (localStorage.getItem(key)) return;
    const project = {
      id: 'origins', title: 'Compare models', question: 'Which study?', archived: false, paperIds: ['doc-fsrs'],
      draft: '', wordTarget: 1000, updatedAt: '', ideas: [], reviews: [],
      evidence: [{ id: 'quote', docId: 'doc-fsrs', kind: 'Direct quote', text: quote, claim: 'Study design',
        title: '', interpretation: '', page: 2, stance: 'context', checked: true, createdAt: '' }],
    };
    localStorage.setItem(key, JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: project.id, projects: [project],
    }] }));
  }, text);
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Evidence');
  await page.locator('[data-to-note]').click();
  const preview = page.locator('#obs-live-preview');
  const check = async () => {
    await expect(preview.locator('blockquote')).toHaveText(text);
    await expect(preview.locator('blockquote a, blockquote em, blockquote mark')).toHaveCount(0);
    await expect(preview.locator('[data-folio-prov]')).toHaveAttribute('data-folio-prov', /doc-fsrs\?page=2&library=default/);
    await expect(page.locator('[data-fks-open-doc="doc-epub-book"]')).toHaveCount(0);
  };
  await check();
  await page.reload();
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await check();
  expect(pageErrors).toEqual([]);
});

test('a manual matrix citation records the active library without assigning imported cells', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Synthesis Matrix');
  const cell = page.locator('.q-matrix-cell-ta').first();
  const text = 'Check the evidence [@ye2022stochastic].';
  await cell.fill(text);
  await expect.poll(() => cell.evaluate((element) => {
    const doc = element.getAttribute('data-sm-doc')!;
    const col = element.getAttribute('data-sm-col')!;
    const matrix = JSON.parse(localStorage.getItem('folio_synthesis_matrix_v7') ?? '{}');
    const row = matrix.cells?.[doc] ?? {};
    return { manual: row[col], others: Object.keys(row).filter((key) => key !== col && row[key].citationLibraryId) };
  })).toMatchObject({ manual: { value: text, citationLibraryId: 'default', autoExtracted: false }, others: [] });
  expect(pageErrors).toEqual([]);
});

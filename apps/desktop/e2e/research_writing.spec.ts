import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

test('Writing labels sample references and can undo insertion, repair and a plan after switching projects', async ({ page, pageErrors }) => {
  const initial = 'Before [@missing] (p. 2), then [@missing].';
  await page.addInitScript((draft) => {
    const project = {
      id: 'writing', title: 'Manuscript', question: '', archived: false, paperIds: ['doc-fsrs'],
      draft, wordTarget: 1000, updatedAt: '', ideas: [], reviews: [],
      evidence: [{
        id: 'saved', docId: 'doc-epub-book', kind: 'Sample reading note', text: 'A reading note for this test.',
        claim: 'Example', title: '', interpretation: '', page: 2, stance: 'context', checked: false, createdAt: '',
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
  await expect(root.locator('[data-rw-insert]')).toHaveAccessibleName(/ch\. 2/);
  await root.locator('[data-rw-plan]').click();
  await expect(root.locator('.rs-writing-plan-preview [data-rw-page="2"]')).toHaveText('[@ahrens2022smart] (ch. 2)');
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
  await root.locator('[data-rw-insert]').click();
  await expect(undo).toBeVisible();
  await editor.fill('Later edits  ');
  await expect(undo).toBeHidden();
  await switchProject('other');
  await switchProject('writing');
  await expect(editor).toHaveValue('Later edits  ');
  expect(pageErrors).toEqual([]);
});

test('Sending a project draft to Writer preserves Markdown and numbers only real citations', async ({ page, pageErrors }) => {
  const prior = 'Previous manuscript  \n\n\n';
  await page.addInitScript((bodyMarkdown) => {
    localStorage.setItem('folio_office_stats_lab_v1', JSON.stringify({
      version: 1, sampleContent: true, activeSubSuite: 'writer',
      writer: { title: 'Existing manuscript', mode: 'manuscript', bodyMarkdown, citationStyle: 'ieee',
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
  await expect(body).toContainText('Sources [1] [2] and [1, 2].');
  await expect(body).toContainText('Contact team@ye2022stochastic.org or type @ye2022stochastic.');
  await expect(body).toContainText('@indentedCode');
  await expect(body).toContainText('[@example]');
  await expect(body).not.toContainText('Reference not found');
  await expect(body).not.toContainText('[3]');
  expect(pageErrors).toEqual([]);
});

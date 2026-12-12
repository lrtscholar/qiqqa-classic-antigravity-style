import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { audit, boot, clickToolbarButton, expect, expectAccessible, test } from './fixtures';

const key = 'folio_research_projects_v1';
const alpha = 'Alpha <research> & notes';
const saved = (page: Page) => page.evaluate((name) => JSON.parse(localStorage.getItem(name)!).libraries[0], key);
const section = (page: Page, id: string) => page.locator('[data-section-nav=' + id + ']').click();
const form = (page: Page) => page.locator('#rs-editor form');
const source = (page: Page) => page.getByRole('combobox', { name: 'Evidence source' });
const query = (page: Page) => page.getByRole('searchbox', { name: 'Search evidence' });

async function start(page: Page, onePassage = false) {
  await page.addInitScript(({ key, alpha, onePassage }) => {
    if (localStorage.getItem(key)) return;
    const entry = (id: string, docId: string, text: string, claim: string, stance: string, checked: boolean) => ({
      id, docId, title: docId, text, kind: 'Reading note', claim, stance, checked, interpretation: '', createdAt: '',
    });
    const project = {
      id: 'alpha', title: alpha, question: 'What explains the difference?', archived: false,
      paperIds: ['doc-asreview', 'doc-fsrs', 'doc-citnet'], draft: '', wordTarget: 500, updatedAt: '',
      ideas: [], reviews: [], evidence: [
        entry('support', 'doc-asreview', 'Visible finding', 'Mechanism', 'supports', false),
        entry('challenge', 'doc-fsrs', 'Checked challenge', 'Mechanism', 'challenges', true),
        entry('other', 'doc-asreview', 'Other pending observation', 'Boundary', 'method', false),
        entry('last', 'doc-epub-book', 'Unassigned passage', '', 'context', false),
      ],
    };
    if (onePassage) project.evidence.length = 1;
    const other = {
      ...project, id: 'beta', title: 'Beta', paperIds: ['doc-vanilla'],
      evidence: [entry('private', 'doc-vanilla', 'Private Beta entry', 'Other study', 'method', true)],
    };
    localStorage.setItem(key, JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: project.id, projects: [project, other],
    }] }));
  }, { key, alpha, onePassage });
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await expect(page.locator('.rs-project-card h2')).toHaveText(alpha);
}

async function guide(page: Page, goal: string, step: string) {
  await page.locator('[data-guide]').click();
  await page.locator('[data-goal=' + goal + ']').click();
  await page.locator('[data-guide-step=' + step + ']').click();
}

async function save(page: Page) {
  await form(page).locator('[type=submit]').click();
  await expect(form(page)).toHaveCount(0);
}

async function openPeer(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (error) => errors.push(error.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await clickToolbarButton(peer, '#sp-btn-research');
  return peer;
}

async function switchElsewhere(page: Page, errors: string[]) {
  const peer = await openPeer(page, errors);
  await peer.locator('[data-project]').selectOption('beta');
  await expect(peer.locator('.rs-project-card h2')).toHaveText('Beta');
  await expect.poll(async () => (await saved(page)).activeId).toBe('beta');
  return peer;
}

async function interrupted(page: Page, afterSave = false) {
  const picker = page.getByRole('combobox', { name: 'Project to open' });
  await expect(picker).toBeFocused();
  await expect(picker).toHaveValue('alpha');
  await expect(picker).toHaveAccessibleDescription(/active project changed/);
  await expect(page.locator('#status-toast')).toContainText('active project changed');
  if (afterSave) {
    await expect(page.locator('#rs-project-change')).toContainText('Saved your changes to “' + alpha + '”');
    await expect(page.locator('#status-toast')).toContainText(alpha);
  }
  await expect(page.locator('.rs-root research')).toHaveCount(0);
  await expect(page.locator('[data-evidence],[data-csv],[data-brief-body],[data-rp-view],[data-output],#rs-editor')).toHaveCount(0);
  await expect(page.locator('.rs-root')).not.toContainText('Private Beta entry');
  expect((await saved(page)).activeId).toBe('beta');
}

async function reopen(page: Page) {
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.rs-project-card h2')).toHaveText(alpha);
}

async function noExport(page: Page) {
  await expect(page.locator('[data-evidence]')).toHaveCount(0);
  for (const attr of ['csv', 'to-note', 'to-calc']) await expect(page.locator('[data-' + attr + ']')).toBeDisabled();
}

test('a guided assignment saves to the original project and requires an explicit choice after a peer switch', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  const before = await saved(page);
  await guide(page, 'compare', 'unassigned');
  await source(page).selectOption('doc-epub-book');
  await query(page).fill('passage');
  await page.locator('[data-act=edit]').click();
  await form(page).locator('[name=claim]').fill('Assigned in Alpha');
  const peer = await switchElsewhere(page, pageErrors);
  await save(page);
  await interrupted(page, true);
  const latest = await saved(peer);
  expect(latest.projects[1]).toEqual(before.projects[1]);
  expect(latest.projects[0].evidence.at(-1).claim).toBe('Assigned in Alpha');
  expectAccessible(await audit(page), 'Interrupted save');
  await page.setViewportSize({ width: 360, height: 620 });
  await expect(page.locator('.rs-project-choice select')).toBeInViewport({ ratio: .98 });
  expect(await page.locator('.rs-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await reopen(page);
  await section(page, 'evidence');
  await expect(query(page)).toHaveValue('passage');
  await expect(source(page)).toHaveValue('doc-epub-book');
  await expect(page.locator('[data-filter=unassigned]')).toHaveAttribute('aria-pressed', 'true');
  await noExport(page);
  await peer.close();
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('the decision editor saves the exact project and leaves the peer’s brief and selection alone', async ({ page, pageErrors }) => {
  await start(page);
  await guide(page, 'decide', 'decision');
  await form(page).locator('[name=context]').fill('Alpha decision only');
  const peer = await switchElsewhere(page, pageErrors);
  await save(page);
  await interrupted(page, true);
  const latest = await saved(peer);
  expect(latest.projects[1].brief).toBeUndefined();
  expect(latest.projects[0].brief).toMatchObject({ mode: 'decision', context: 'Alpha decision only' });
  await reopen(page);
  await section(page, 'brief');
  await expect(page.locator('.rs-brief-page')).toContainText('Alpha decision only');
  await peer.close();
  expect(pageErrors).toEqual([]);
});

test('a peer catalog redraw cannot silently replace a filtered project or restore an archived project', async ({ page, pageErrors }) => {
  await start(page);
  await guide(page, 'compare', 'unchecked');
  await query(page).fill('Visible finding');
  await page.locator('[data-view=list]').focus();
  const peer = await switchElsewhere(page, pageErrors);
  await peer.locator('#hidden-file-picker').setInputFiles({
    name: 'research-guide.bib', mimeType: 'text/plain',
    buffer: Buffer.from('@article{testCatalog, title={A catalog redraw test}, author={Fixture, Test}, year={2001}}'),
  });
  await expect(peer.locator('#status-toast')).toContainText('Imported 1 reference');
  await interrupted(page);
  await peer.locator('[data-project]').selectOption('alpha');
  await expect(peer.locator('.rs-project-card h2')).toHaveText(alpha);
  await peer.locator('[data-project-editor]').first().click();
  await form(peer).locator('[data-archive]').click();
  await expect(peer.locator('.rs-project-card h2')).toHaveText('Beta');
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.locator('.rs-project-choice [role=alert]')).toBeVisible();
  await expect(page.locator('[data-project]')).toBeFocused();
  expect((await saved(page)).projects[0].archived).toBe(true);
  await page.locator('[data-project]').selectOption('beta');
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.locator('.rs-project-card h2')).toHaveText('Beta');
  await peer.close();
  expect(pageErrors).toEqual([]);
});

async function holdWriter(page: Page, name: string) {
  await page.evaluate((name) => new Promise<void>((resolve, reject) => {
    void navigator.locks.request(name, () => new Promise<void>((release) => {
      window.addEventListener('release-guide-writer', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }), name);
  return {
    queued: (count: number) => expect.poll(() => page.evaluate(async (name) =>
      (await navigator.locks.query()).pending?.filter((lock) => lock.name === name).length, name)).toBe(count),
    release: () => page.evaluate(() => window.dispatchEvent(new Event('release-guide-writer'))),
  };
}

test('a queued Notes handoff cannot save a superseded evidence filter', async ({ page, pageErrors }) => {
  await start(page);
  await guide(page, 'compare', 'unchecked');
  await query(page).fill('Visible finding');
  const writer = await holdWriter(page, 'folio-home-knowledge-writes');
  try {
    await page.locator('[data-to-note]').click();
    await writer.queued(1);
    await query(page).fill('Unassigned passage');
  } finally {
    await writer.release();
  }
  await expect(page.locator('#status-toast')).toContainText('Could not save a new note');
  const notes = await page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
  expect(notes ?? '').not.toMatch(/Visible finding|Unassigned passage|Private Beta entry/);
  await expect(page.locator('[data-evidence]')).toHaveCount(1);
  await expect(page.locator('[data-evidence]')).toContainText('Unassigned passage');
  expect(pageErrors).toEqual([]);
});

for (const change of ['withdrawn check', 'new preview']) {
  test('a queued decision brief cannot reach Notes after a ' + change, async ({ page, pageErrors, externalRequests }) => {
    await start(page);
    await guide(page, 'decide', 'export');
    await page.locator('[data-depth]').selectOption('checked');
    const output = page.locator('[data-output]');
    const note = page.locator('.rs-brief-export [data-note]');
    await expect(output).toHaveValue(/Checked challenge/);
    const peer = change === 'withdrawn check' ? await openPeer(page, pageErrors) : undefined;
    const vault = () => page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
    const before = await vault();
    const writer = await holdWriter(page, 'folio-home-knowledge-writes');
    try {
      await note.click();
      await writer.queued(1);
      await expect(note).toHaveAttribute('aria-busy', 'true');
      await note.click();
      if (peer) {
        await section(peer, 'evidence');
        await peer.locator('[data-evidence=challenge] [data-act=edit]').click();
        await form(peer).locator('[name=checked]').uncheck();
        await save(peer);
        await expect(output).toHaveValue('');
        await expect(page.locator('[data-reload-brief]')).toBeVisible();
      } else {
        await page.locator('[data-depth]').selectOption('none');
        await expect(output).not.toHaveValue(/Checked challenge/);
      }
      await writer.queued(1);
    } finally {
      await writer.release();
    }
    await expect(page.locator('#status-toast')).toContainText('Could not save a new note');
    await expect(note).not.toHaveAttribute('aria-busy', 'true');
    expect(await vault()).toEqual(before);
    if (peer) {
      await expect(note).toBeDisabled();
      await peer.close();
    } else {
      await expect(note).toBeEnabled();
      await note.click();
      await expect.poll(vault).toContain('Brief');
      expect(await vault()).not.toContain('Checked challenge');
    }
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
}

for (const action of ['rating after a peer correction', 'queued flashcard']) {
  test('Practice keeps the answer available during a ' + action, async ({ page, pageErrors, externalRequests }) => {
    await start(page, true);
    await guide(page, 'recall', 'practice');
    const text = 'My response <needs review> & a second line\nKeep this until review.';
    const answer = page.locator('[data-answer]');
    const card = page.locator('[data-solution] [data-card]');
    const latest = page.locator('[data-review-latest]');
    await answer.fill(text);
    await page.locator('[data-show]').click();
    const peer = await openPeer(page, pageErrors);
    await section(peer, 'evidence');
    await peer.locator('[data-evidence=support] [data-act=edit]').click();
    await form(peer).locator('[name=text]').fill('Corrected finding');
    const deck = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}').anki?.cards ?? []);
    const before = await deck();
    if (action === 'queued flashcard') {
      const writer = await holdWriter(page, 'folio-home-knowledge-writes');
      try {
        await card.click();
        await writer.queued(1);
        await expect(card).toHaveAttribute('aria-busy', 'true');
        await card.click();
        await save(peer);
        await writer.queued(1);
      } finally {
        await writer.release();
      }
      await expect(card).not.toHaveAttribute('aria-busy', 'true');
      await expect(latest).toHaveAccessibleDescription(/Could not create a flashcard/);
    } else {
      await save(peer);
      await page.locator('button[data-rating=recalled]').press('Enter');
      await expect(latest).toHaveAccessibleDescription(/Could not save this rating/);
    }
    expect(await deck()).toEqual(before);
    expect((await saved(page)).projects[0].reviews).toEqual([]);
    await expect(latest).toBeFocused();
    await expect(answer).toHaveValue(text);
    await expect(page.locator('[data-solution] .rs-passage')).toHaveText('Visible finding');
    await page.getByRole('button', { name: 'Select answer', exact: true }).press('Enter');
    await expect(answer).toBeFocused();
    expect(await answer.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(text);
    await latest.press('Enter');
    await expect(answer).toBeFocused();
    await expect(answer).toHaveValue('');
    await page.getByText('Unsaved answer to the earlier passage', { exact: true }).click();
    await expect(page.locator('[data-earlier-answer]')).toHaveValue(text);
    await expect(page.locator('[data-earlier-answer]')).not.toBeEditable();
    await page.locator('[data-show]').click();
    await expect(page.locator('[data-solution] .rs-passage')).toHaveText('Corrected finding');
    if (action === 'queued flashcard') {
      await card.click();
      await expect(page.locator('#status-toast')).toContainText('Created a flashcard');
      const cards = await deck();
      expect(cards).toHaveLength(before.length + 1);
      expect(cards[0]).toMatchObject({ id: 'research-card-support', back: expect.stringContaining('Corrected finding') });
      expect(cards[0].back).not.toContain('Visible finding');
      await card.click();
      await expect(page.locator('#status-toast')).toContainText('already exists');
      expect(await deck()).toEqual(cards);
    } else {
      await page.locator('button[data-rating=recalled]').click();
      await expect(page.locator('.rs-complete')).toBeVisible();
      expect((await saved(page)).projects[0].reviews[0]).toMatchObject({ rating: 'recalled', answer: '' });
    }
    await peer.close();
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
}

for (const first of ['correction', 'rating']) {
  test('queued recall and a peer edit keep the answer with its own passage, ' + first + ' first', async ({ page, pageErrors }) => {
    await start(page, true);
    await guide(page, 'recall', 'practice');
    const answer = page.locator('[data-answer]');
    await answer.fill('Answer to the first version');
    await page.locator('[data-show]').click();
    await expect(page.locator('[data-solution]')).toContainText('Visible finding');
    const peer = await openPeer(page, pageErrors);
    await section(peer, 'evidence');
    await peer.locator('[data-evidence=support] [data-act=edit]').click();
    await form(peer).locator('[name=text]').fill('Corrected finding');
    const rate = () => page.locator('button[data-rating=recalled]').click();
    const correct = () => form(peer).locator('[type=submit]').click();
    const writer = await holdWriter(page, 'folio-research-projects');
    try {
      await (first === 'correction' ? correct() : rate());
      await writer.queued(1);
      await (first === 'correction' ? rate() : correct());
      await writer.queued(2);
    } finally {
      await writer.release();
    }
    if (first === 'correction') {
      await expect(form(peer)).toHaveCount(0);
      await expect(page.locator('[data-solution] [role=alert]')).toContainText('Could not save this rating');
      await expect(answer).toHaveValue('Answer to the first version');
      await expect(page.locator('.rs-complete')).toHaveCount(0);
      await expect(page.locator('[data-review-latest]')).toBeFocused();
      await page.locator('[data-review-latest]').click();
      await expect(answer).toBeFocused();
      await expect(answer).toHaveValue('');
      await page.locator('[data-show]').click();
      await expect(page.locator('[data-solution]')).toContainText('Corrected finding');
    } else {
      await expect(page.locator('.rs-complete')).toContainText('Every passage now has a Recalled rating');
      await expect(form(peer).locator('[data-rs-error]')).toContainText('Could not save this evidence');
      await expect(form(peer).locator('[name=text]')).toHaveValue('Corrected finding');
      const prior = (await saved(peer)).projects[0];
      expect(prior.evidence[0].text).toBe('Visible finding');
      expect(prior.reviews[0].answer).toBe('Answer to the first version');
      await form(peer).locator('[data-cancel]').click();
      await boot(peer);
      await clickToolbarButton(peer, '#sp-btn-research');
      await section(peer, 'evidence');
      await peer.locator('[data-evidence=support] [data-act=edit]').click();
      await form(peer).locator('[name=text]').fill('Corrected finding');
      await save(peer);
    }
    const revised = (await saved(page)).projects[0];
    expect(revised.evidence[0].text).toBe('Corrected finding');
    expect(revised.reviews).toEqual([]);
    await peer.close();
    expect(pageErrors).toEqual([]);
  });
}

for (const action of ['Inspect claim', 'Inspect paper', 'Read next', 'Project papers', 'Topic map', 'Brief export', 'Download CSV']) {
  test('a peer switch cannot redirect ' + action, async ({ page, pageErrors, externalRequests }) => {
    await start(page);
    const downloads: string[] = [];
    page.on('download', (item) => downloads.push(item.suggestedFilename()));
    let target = page.locator('[data-inspect]').first();
    if (action === 'Inspect claim' || action === 'Inspect paper' || action === 'Brief export') {
      await guide(page, 'decide', 'review');
      if (action === 'Brief export') target = page.locator('[data-brief-view=export]');
      else {
        await page.locator('[data-lens]').selectOption(action === 'Inspect claim' ? 'opposing' : 'empty');
        target = page.getByRole('button', { name: action, exact: true });
      }
    } else if (action === 'Project papers') target = page.locator('[data-queue] [data-papers]');
    else if (action === 'Topic map') target = page.locator('[data-rs-topics]');
    else if (action === 'Download CSV') {
      await guide(page, 'compare', 'unchecked');
      await query(page).fill('Visible');
      target = page.locator('[data-csv]');
    }
    await expect(target).toBeVisible();
    const peer = await switchElsewhere(page, pageErrors);
    await target.press('Enter');
    await interrupted(page);
    await reopen(page);
    await section(page, 'evidence');
    await expect(page.locator('[data-view=list]')).toHaveAttribute('aria-pressed', 'true');
    if (action === 'Download CSV') await expect(query(page)).toHaveValue('Visible');
    expect(downloads).toEqual([]);
    await peer.close();
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
}

test('pressed Entries, map, timeline and brief round trips preserve every filter and every exported row', async ({ page, pageErrors, externalRequests }) => {
  await start(page);
  await guide(page, 'compare', 'unchecked');
  await source(page).selectOption('doc-asreview');
  await query(page).fill('finding');
  const list = page.locator('[data-view=list]');
  const single = async () => {
    await expect(list).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-filter=unchecked]')).toHaveAttribute('aria-pressed', 'true');
    await expect(query(page)).toHaveValue('finding');
    await expect(source(page)).toHaveValue('doc-asreview');
    await expect(page.locator('[data-evidence]')).toHaveCount(1);
    await expect(page.locator('[data-evidence]')).toContainText('Visible finding');
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-csv]').click()]);
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv.split(/\r?\n/)).toHaveLength(2);
    expect(csv).toContain('"Visible finding"');
    expect(csv).not.toMatch(/Checked challenge|Other pending|Unassigned passage|Private Beta/);
  };
  const original = await query(page).elementHandle();
  await list.press('Enter');
  expect(await original.evaluate((node) => node.isConnected)).toBe(true);
  await single();
  await page.locator('[data-view=map]').click();
  await page.locator('[data-query-claim]').fill('Boundary');
  await list.press('Space');
  await single();
  await page.locator('[data-view=timeline]').click();
  await page.locator('[data-time-status]').selectOption('checked');
  await expect(page.locator('#rs-time-results [data-evidence]')).toHaveCount(1);
  await list.click();
  await single();
  await guide(page, 'decide', 'review');
  await page.locator('[data-lens]').selectOption('opposing');
  await page.locator('[data-claim-map]').click();
  await expect(page.locator('[data-map-review]')).toContainText('Mechanism');
  await list.click();
  await single();
  await page.locator('[data-view=timeline]').click();
  await expect(page.locator('[data-time-status]')).toHaveValue('checked');
  await list.click();
  await page.locator('[data-to-note]').click();
  const notes = () => page.evaluate(() => localStorage.getItem('folio_knowledge_suites_v1'));
  await expect.poll(notes).toContain('Visible finding');
  expect(await notes()).not.toMatch(/Checked challenge|Other pending observation|Unassigned passage|Private Beta/);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('a removed source remains selected without enabling unrelated exports, even after a project round trip', async ({ page, pageErrors }) => {
  await start(page);
  await guide(page, 'compare', 'unassigned');
  await source(page).selectOption('doc-epub-book');
  await query(page).fill('passage');
  await page.locator('[data-act=remove]').click();
  await save(page);
  const empty = async () => {
    await expect(source(page)).toHaveValue('doc-epub-book');
    await expect(source(page).locator('option:checked')).toContainText('(no entries)');
    await expect(query(page)).toHaveValue('passage');
    await expect(page.locator('[data-filter=unassigned]')).toHaveAttribute('aria-pressed', 'true');
    await noExport(page);
  };
  await page.locator('[data-view=list]').press('Space');
  await empty();
  for (const view of ['map', 'timeline']) {
    await page.locator('[data-view=' + view + ']').press('Enter');
    await page.locator('[data-view=list]').click();
    await empty();
  }
  await page.locator('[data-project]').selectOption('beta');
  await expect(page.locator('.rs-project-card h2')).toHaveText('Beta');
  await section(page, 'evidence');
  await expect(page.locator('[data-evidence]')).toContainText('Private Beta entry');
  await expect(query(page)).toHaveValue('');
  await page.locator('[data-project]').selectOption('alpha');
  await expect(page.locator('.rs-project-card h2')).toHaveText(alpha);
  await section(page, 'evidence');
  await empty();
  await page.locator('[data-clear-filters]').click();
  await expect(page.locator('[data-evidence]')).toHaveCount(3);
  await expect(page.locator('[data-csv]')).toBeEnabled();
  expect(pageErrors).toEqual([]);
});

test('the filtered claim question and saved idea only use matching sources', async ({ page, pageErrors }) => {
  await start(page);
  await guide(page, 'compare', 'unchecked');
  await query(page).fill('finding');
  const prompt = page.locator('[data-prompt]');
  await expect(prompt).toContainText('overturn this claim');
  await prompt.press('Enter');
  await expect(form(page)).toContainText('overturn this claim');
  await expect(form(page)).toContainText('Machine Learning Framework');
  await expect(form(page)).not.toContainText('Stochastic Shortest Path');
  await form(page).locator('[name=idea]').fill('Test the matching source only');
  await save(page);
  const [idea] = (await saved(page)).projects[0].ideas;
  expect(idea.paperIds).toEqual(['doc-asreview']);
  expect(idea.prompt).toContain('overturn this claim');
  await expect(query(page)).toHaveValue('finding');
  await query(page).fill('');
  await page.locator('[data-filter=all]').click();
  await expect(prompt.first()).toContainText('supporting and challenging');
  expect(pageErrors).toEqual([]);
});

test('Project papers drops stale comparisons and search but ordinary tab navigation retains them', async ({ page, pageErrors }) => {
  await start(page);
  await section(page, 'papers');
  await page.locator('[data-rp-compare]').first().click();
  await page.locator('[data-rp-search]').fill('not in the local catalog');
  await page.locator('[data-rp-faves]').click();
  await page.locator('[data-rp-order]').selectOption('oldest');
  await section(page, 'overview');
  await section(page, 'papers');
  await expect(page.locator('[data-rp-search]')).toHaveValue('not in the local catalog');
  await expect(page.locator('[data-rp-end]')).toBeVisible();
  await section(page, 'overview');
  await page.locator('[data-queue] [data-papers]').press('Enter');
  await expect(page.locator('[data-rp-scope=project]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-rp-end]')).toHaveCount(0);
  await expect(page.locator('[data-rp-search]')).toHaveValue('');
  await expect(page.locator('[data-rp-order]')).toHaveValue('best');
  await expect(page.locator('[data-rp-faves]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-rp-view]')).toHaveCount(3);
  await section(page, 'overview');
  const first = page.locator('[data-queue] .rs-result').first();
  const id = await first.locator('[data-rs-open]').getAttribute('data-rs-open');
  await first.locator('[data-inspect]').click();
  await expect(page.locator('[data-rp-scope=project]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-rp-view][aria-current=true]')).toHaveAttribute('data-rp-view', id!);
  expect(pageErrors).toEqual([]);
});

test('a peer update with an unchanged timestamp cancels a stale CSV and keeps the empty search focused', async ({ page, pageErrors }) => {
  await start(page);
  const downloads: string[] = [];
  page.on('download', (item) => downloads.push(item.suggestedFilename()));
  await guide(page, 'compare', 'unchecked');
  await source(page).selectOption('doc-asreview');
  await query(page).fill('finding');
  // Simulate a suspended browser that has not delivered any notification yet.
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key)!);
    state.libraries[0].projects[0].evidence[0].checked = true;
    localStorage.setItem(key, JSON.stringify(state));
  }, key);
  await page.locator('[data-csv]').click();
  await noExport(page);
  await expect(query(page)).toBeFocused();
  await expect(query(page)).toHaveValue('finding');
  await expect(source(page)).toHaveValue('doc-asreview');
  await expect(page.locator('#status-toast')).toContainText('project changed');
  expect(downloads).toEqual([]);
  expect(pageErrors).toEqual([]);
});

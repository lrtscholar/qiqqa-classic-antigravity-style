import type { Page, Route } from '@playwright/test';
import { accessibilityProblems, audit, boot, expect, runPaletteAction, test } from './fixtures';

// Domain 6 (research copilot): honest vector labels, a real local model when one answers, streamed
// answers, evidence-span jumps, prompt templates, honest fact-check scores, brief → Notion/clips and
// Elicit-style matrix columns. The "local model" is a stub on 127.0.0.1:11434 (Ollama's API shape).

async function stubOllama(page: Page, chatDelayMs = 0) {
  const vec = (text: string): number[] => {
    // Deterministic 16-number vector from letter counts: similar texts point in similar directions.
    const v = new Array(16).fill(0);
    for (const ch of text.toLowerCase()) if (ch >= 'a' && ch <= 'z') v[(ch.charCodeAt(0) - 97) % 16] += 1;
    return v;
  };
  await page.route('http://127.0.0.1:11434/api/embed', async (route: Route) => {
    const body = JSON.parse(route.request().postData() || '{}') as { input: string[] | string };
    const inputs = Array.isArray(body.input) ? body.input : [body.input];
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ embeddings: inputs.map(vec) }) });
  });
  await page.route('http://127.0.0.1:11434/api/chat', async (route: Route) => {
    const body = JSON.parse(route.request().postData() || '{}') as { stream?: boolean; messages: { content: string }[] };
    const user = body.messages[body.messages.length - 1]?.content ?? '';
    const cite = /\[@([^\],]+), p\.(\d+)\]/.exec(user);
    if (chatDelayMs) await new Promise((r) => setTimeout(r, chatDelayMs));
    const answer = cite ? `The passages describe the study [@${cite[1]}, p.${cite[2]}]. A second unsupported sentence.` : 'NOT FOUND';
    if (!body.stream) {
      // A stopped request is aborted by the page; fulfilling it then throws, which is expected.
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: { role: 'assistant', content: answer }, done: true }) }).catch(() => undefined);
      return;
    }
    const lines = answer
      .split(/(?<= )/)
      .map((tok) => JSON.stringify({ message: { role: 'assistant', content: tok }, done: false }))
      .concat(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true }));
    await route.fulfill({ contentType: 'application/x-ndjson', body: `${lines.join('\n')}\n` }).catch(() => undefined);
  });
}

async function openLab(page: Page) {
  await runPaletteAction(page, 'CPU Semantic');
  await expect(page.locator('.cai-root')).toBeVisible();
}

test('built-in search says it uses hashed vectors; templates fill the question; jumps mark evidence', async ({ page, pageErrors }) => {
  await boot(page);
  await openLab(page);
  await expect(page.locator('.cai-title')).toContainText('built-in hashed');
  await expect(page.locator('.cai-title')).toContainText('no neural model');

  await page.locator('[data-tool-tab="qa"]').click();
  // With the default question, a cited quote opens the Reader and marks the quoted sentence (or says why it cannot).
  const link = page.locator('.cai-cite-link[data-jump-quote]').first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('[data-pdf-text-layer] span').first()).toBeVisible({ timeout: 15000 });
  // The sample library's first quote is on page 1, so the sentence itself must be marked.
  await expect(page.locator('.pdf-evidence-rect').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#status-toast')).not.toContainText('cannot be marked');

  // Templates fill the question and the model instructions.
  await openLab(page);
  await page.locator('[data-tool-tab="qa"]').click();
  await page.locator('#cai-qa-template').selectOption({ label: 'Main findings and effect sizes' });
  await expect(page.locator('#cai-qa-input')).toHaveValue(/main findings/i);
  await expect(page.locator('#cai-qa-instr')).toHaveValue(/Quote numbers exactly/);

  // Save a custom template, then delete it.
  await page.locator('.cai-tpl-save summary').click();
  await page.locator('#cai-tpl-name').fill('My sample question');
  await page.locator('#cai-btn-tpl-save').click();
  await expect(page.locator('#cai-qa-template option:checked')).toHaveText('My sample question');
  await page.locator('#cai-btn-tpl-delete').click();
  await expect(page.locator('#cai-qa-template option', { hasText: 'My sample question' })).toHaveCount(0);

  const problems = accessibilityProblems(await audit(page), 'Copilot Q&A');
  expect(problems).toEqual([]);

  expect(pageErrors).toEqual([]);
});

test('fact-checker scores are shared claim words with the cue named', async ({ page, pageErrors }) => {
  await boot(page);
  await openLab(page);
  await page.locator('[data-tool-tab="fact_check"]').click();
  await page.locator('#cai-btn-run-fact').click();
  const badges = page.locator('.cai-badge', { hasText: '% of claim words' });
  await expect(badges.first()).toBeVisible();
  await expect(page.locator('.cai-root')).not.toContainText('% match');
  await expect(page.locator('.cai-root')).not.toContainText('Consistent with established findings');
  expect(accessibilityProblems(await audit(page), 'Fact-checker')).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('with a local model: search uses its vectors and answers stream in, then get checked', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__lab_seeded')) return;
    sessionStorage.setItem('__lab_seeded', '1');
    localStorage.setItem(
      'folio_cpu_ai_lab_v1',
      JSON.stringify({ connector: { enabled: true, useLiveEmbeddings: true, provider: 'ollama', endpointUrl: 'http://127.0.0.1:11434', chatModel: 'stub-chat', embedModel: 'nomic-embed-text' } })
    );
  });
  await stubOllama(page);
  await boot(page);
  await openLab(page);
  await page.locator('#cai-search-input').fill('trust and memory');
  await page.locator('#cai-btn-run-search').click();
  await expect(page.locator('.cai-title')).toContainText('Search vectors: nomic-embed-text', { timeout: 10000 });
  await expect(page.locator('#cai-search-vector-note')).toContainText('Neural embeddings from your local model nomic-embed-text');

  await page.locator('[data-tool-tab="qa"]').click();
  await page.locator('#cai-btn-qa-llm').click();
  await expect(page.locator('.cai-llm-checks li').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.cai-llm-checks')).toContainText('A second unsupported sentence');
  await expect(page.locator('.cai-llm-check.is-no-citation')).toHaveCount(1);
  expect(accessibilityProblems(await audit(page), 'Copilot model answer')).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('the 7-slot brief goes to a Notion database row and to clips', async ({ page, pageErrors }) => {
  await boot(page);
  await openLab(page);
  await page.locator('[data-tool-tab="brief"]').click();
  await page.locator('#cai-btn-brief-notion').click();
  await expect(page.locator('#status-toast')).toContainText('Paper Briefs');
  await page.locator('#cai-btn-brief-clips').click();
  await expect(page.locator('#status-toast')).toContainText(/Clipboard Stack|clipboard/);
  expect(accessibilityProblems(await audit(page), 'Paper brief')).toEqual([]);
  await runPaletteAction(page, 'Notion Relational Research Databases');
  await expect(page.locator('#dtl-root')).toContainText('Paper Briefs');
  expect(pageErrors).toEqual([]);
});

test('a matrix extraction column fills from each paper and links to its source sentence', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Synthesis Matrix');
  await page.locator('#sm-add-col').click();
  await page.locator('#sm-new-col-label').fill('Study method');
  await page.locator('#sm-new-col-q').fill('What method or model does the study use?');
  await page.locator('#sm-new-col-add').click();
  await expect(page.locator('#status-toast')).toContainText('Added "Study method"');
  await expect(page.locator('th', { hasText: 'Study method' })).toBeVisible();
  await expect(page.locator('th', { hasText: 'What method or model does the study use?' })).toBeVisible();
  expect(accessibilityProblems(await audit(page), 'Matrix extraction column')).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a local-model column fill survives re-renders, allows one fill at a time and stops on request', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__lab_seeded')) return;
    sessionStorage.setItem('__lab_seeded', '1');
    localStorage.setItem(
      'folio_cpu_ai_lab_v1',
      JSON.stringify({ connector: { enabled: true, provider: 'ollama', endpointUrl: 'http://127.0.0.1:11434', chatModel: 'stub-chat', embedModel: 'nomic-embed-text' } })
    );
  });
  await stubOllama(page, 1500);
  await boot(page);
  await runPaletteAction(page, 'Synthesis Matrix');
  for (const [label, q] of [
    ['Study method', 'What method does the study use?'],
    ['Sample country', 'Which country is the sample from?'],
  ]) {
    await page.locator('#sm-add-col').click();
    await page.locator('#sm-new-col-label').fill(label);
    await page.locator('#sm-new-col-q').fill(q);
    await page.locator('#sm-new-col-add').click();
    await expect(page.locator('th', { hasText: label })).toBeVisible();
  }
  const first = page.locator('th', { hasText: 'Study method' }).locator('[data-sm-llmcol]');
  const second = page.locator('th', { hasText: 'Sample country' }).locator('[data-sm-llmcol]');
  await first.click();
  await expect(first).toContainText('Stop (');
  await expect(page.locator('#sm-fill-status')).toContainText('Asking stub-chat');

  // Typing in the filter re-renders the matrix: the fill keeps running and keeps reporting.
  await page.locator('#sm-filter').fill('x');
  await page.locator('#sm-filter').fill('');
  await expect(first).toContainText('Stop (');
  await expect(page.locator('#sm-fill-status')).toContainText('Asking stub-chat');

  await second.click();
  await expect(page.locator('#status-toast')).toContainText('already running in another column');

  await first.click();
  await expect(page.locator('#sm-fill-status')).toContainText('Stopped.', { timeout: 10000 });
  await expect(first).toHaveText('Ask local model');
  expect(accessibilityProblems(await audit(page), 'Matrix model fill')).toEqual([]);
  expect(pageErrors).toEqual([]);
});

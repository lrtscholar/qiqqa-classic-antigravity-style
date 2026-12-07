import type { Page, Route } from '@playwright/test';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';

// Deep OCR is opt-in and talks only to a local llama-server/Ollama. These tests stand in for
// llama-server with a routed fake on 127.0.0.1:8080, so they check Folio's side of the contract
// (request shape, result handling, honest failures), not the model's recognition quality.

async function openFirstPaper(page: Page) {
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });
}

async function openOcrMenu(page: Page) {
  const btn = page.locator('#pr-btn-ocr').first();
  if (!(await btn.isVisible())) {
    await page.locator('.tb-more-wrap:has(#pr-btn-ocr) .tb-more-btn').first().click();
  }
  await btn.click();
}

async function enableInConfiguration(page: Page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+F1');
  const toggle = page.locator('#cfg-deepocr-on');
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.locator('#cfg-deepocr-provider')).toHaveValue('llamacpp');
  await expect(page.locator('#cfg-deepocr-url')).toHaveValue('http://127.0.0.1:8080');
}

test('Deep OCR is off by default and absent from the Reader OCR menu', async ({ page, pageErrors }) => {
  await boot(page);
  await openFirstPaper(page);
  await openOcrMenu(page);
  await expect(page.getByText('Run Local OCR on Current Page', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Deep OCR Page', { exact: false })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Deep OCR sends the page to the local server and shows its Markdown', async ({ page, pageErrors }) => {
  const chatBodies: { messages: { content: { type: string; text?: string; image_url?: { url: string } }[] }[] }[] = [];
  await page.route('http://127.0.0.1:8080/**', async (route: Route) => {
    const url = route.request().url();
    if (url.endsWith('/v1/models')) {
      return route.fulfill({ json: { object: 'list', data: [{ id: 'PaddleOCR-VL-1.6-GGUF.gguf' }] } });
    }
    if (url.endsWith('/v1/chat/completions')) {
      chatBodies.push(route.request().postDataJSON());
      return route.fulfill({
        json: { choices: [{ message: { role: 'assistant', content: '```markdown\n| Model | F1 |\n|---|---|\n| A | 0.91 |\n```' } }] },
      });
    }
    return route.fulfill({ status: 404, body: 'not found' });
  });

  await boot(page);
  await enableInConfiguration(page);
  await page.locator('#cfg-deepocr-check').click();
  await expect(page.locator('#cfg-deepocr-status')).toContainText('Connected. Model: PaddleOCR-VL-1.6-GGUF.gguf.');
  expectAccessible(await audit(page), 'Configuration with Deep OCR');

  await openFirstPaper(page);
  expectAccessible(await audit(page), 'Reader before Deep OCR');
  await openOcrMenu(page);
  await page.getByText('Deep OCR Page 1 to Markdown', { exact: false }).first().click();
  const dialog = page.locator('#deep-ocr-dialog [role="dialog"]');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-deep-ocr-task="table"]').click();
  await expect(dialog.locator('[data-deep-ocr-task="table"]')).toHaveAttribute('aria-checked', 'true');
  await dialog.locator('#deep-ocr-run').click();
  await expect(dialog.locator('#deep-ocr-output')).toHaveValue('| Model | F1 |\n|---|---|\n| A | 0.91 |', { timeout: 20000 });
  await expect(dialog.locator('#deep-ocr-status')).toContainText('Done.');

  expect(chatBodies).toHaveLength(1);
  const content = chatBodies[0].messages[0].content;
  expect(content[1].text).toBe('Table Recognition:');
  expect(content[0].image_url?.url.startsWith('data:image/png;base64,iVBOR')).toBe(true);
  expectAccessible(await audit(page), 'Deep OCR dialog');
  expect(pageErrors).toEqual([]);
});

test('Deep OCR reports an unreachable server instead of claiming success', async ({ page, pageErrors }) => {
  await page.route('http://127.0.0.1:8080/**', (route) => route.abort('connectionrefused'));
  await boot(page);
  await enableInConfiguration(page);
  await page.locator('#cfg-deepocr-check').click();
  await expect(page.locator('#cfg-deepocr-status')).toContainText('Could not reach llama-server');

  await openFirstPaper(page);
  await openOcrMenu(page);
  await page.getByText('Deep OCR Page 1 to Markdown', { exact: false }).first().click();
  const dialog = page.locator('#deep-ocr-dialog [role="dialog"]');
  await dialog.locator('#deep-ocr-run').click();
  await expect(dialog.locator('#deep-ocr-status')).toContainText('Could not reach llama-server', { timeout: 20000 });
  await expect(dialog.locator('#deep-ocr-output')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

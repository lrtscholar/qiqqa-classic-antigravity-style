import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boot, expect, runPaletteAction, test } from './fixtures';

// Runs the app under the desktop Content-Security-Policy from tauri.conf.json, so a change that
// needs inline <style>, blob: scripts or eval is caught here instead of in the packaged app.
const conf = JSON.parse(readFileSync(join(import.meta.dirname, '../src-tauri/tauri.conf.json'), 'utf8')) as {
  app: { security: { csp: string } };
};
const CSP = conf.app.security.csp;

test('the desktop CSP allows the app, the reader, local OCR and runtime stylesheets', async ({ page, pageErrors, baseURL }) => {
  test.setTimeout(150_000);
  expect(CSP).not.toMatch(/script-src[^;]*blob:/);
  // Scholarly APIs go through the Rust proxy (scholarly_fetch.ts), never straight from the webview.
  expect(CSP).not.toMatch(/crossref|openalex|semanticscholar|doi\.org/);
  expect(CSP).toMatch(/style-src-elem 'self'(;|$)/);
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${e.effectiveDirective} ${e.blockedURI}`);
    });
  });
  const origin = new URL(baseURL!).origin;
  await page.route((url) => url.origin === origin && url.pathname === '/', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': CSP } });
  });
  await boot(page);
  expect(await page.evaluate(() => document.querySelector('meta[http-equiv]') === null)).toBe(true);

  // Suites that build their CSS in code mount it as adopted stylesheets.
  await runPaletteAction(page, 'Obsidian');
  await expect(page.locator('.fks-root').first()).toHaveCSS('display', 'flex');
  await runPaletteAction(page, 'Writer Pro');
  await expect(page.locator('.aos-root').first()).toHaveCSS('display', 'flex');
  await runPaletteAction(page, 'CPU Semantic');
  await expect(page.locator('.cai-root').first()).toHaveCSS('display', 'flex');
  await runPaletteAction(page, '3D Paper Shelf');
  await expect(page.locator('.s3g-root').first()).toHaveCSS('display', 'flex');

  // PDF.js loads its worker and renders a selectable text layer.
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });
  // Reader chrome (outside the PDF text) shows no escaped markup.
  const leaked = await page.evaluate(() => {
    const copy = document.querySelector('#dtl-root')!.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[data-pdf-text-layer], textarea, input').forEach((n) => n.remove());
    copy.style.cssText = 'position:absolute;left:-99999px;';
    document.body.appendChild(copy);
    const text = copy.innerText;
    copy.remove();
    return text.match(/<\/?(?:div|span|svg|li|ul|td|tr|button|strong|em|p|br|h[1-6])(?=[\s>/])|&(?:lt|gt|amp|quot|#\d+);/)?.[0] ?? '';
  });
  expect(leaked, 'escaped markup visible in the Reader').toBe('');

  // Local OCR starts the Tesseract worker from its own URL (no blob: script) and finishes.
  const ocrBtn = page.locator('#pr-btn-ocr').first();
  if (!(await ocrBtn.isVisible())) await page.locator('.tb-more-wrap:has(#pr-btn-ocr) .tb-more-btn').first().click();
  await ocrBtn.click();
  await page.getByText('Run Local OCR on Current Page', { exact: false }).first().click();
  await expect(page.getByText(/Local OCR (recognized|finished)/).first()).toBeVisible({ timeout: 90000 });

  const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect(violations).toEqual([]);

  // The policy is really applied: an inline <style> element is refused.
  await page.evaluate(() => {
    const el = document.createElement('style');
    el.textContent = '.csp-probe{color:red}';
    document.head.appendChild(el);
  });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp.join(' ')))
    .toContain('style-src-elem');
  expect(pageErrors).toEqual([]);
});

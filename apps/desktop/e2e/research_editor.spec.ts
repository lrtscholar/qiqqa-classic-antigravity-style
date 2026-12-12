import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

async function holdWriter(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-research-projects', () => new Promise<void>((release) => {
      window.addEventListener('release-project-writer', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
}
async function unlock(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('release-project-writer')));
}

const first = 'Local evidence editor test alpha';
const next = 'Local evidence editor test beta';
const note = 'Keep this passage attached to the first paper';

async function addReference(page: Page, title: string) {
  const key = title === first ? 'recordOne' : 'recordTwo';
  await page.locator('#hidden-file-picker').setInputFiles({
    name: `${key}.bib`, mimeType: 'text/plain',
    buffer: Buffer.from(`@article{${key}, title={${title}}, author={Test, Research}, year={2020}}`),
  });
  await expect(page.locator('#status-toast')).toContainText('Imported 1 reference');
}

async function openEditor(page: Page, errors: string[], missed = false) {
  await boot(page);
  await addReference(page, first);
  const tab = await page.context().newPage();
  tab.on('pageerror', (error) => errors.push(error.message));
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  if (missed) await tab.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined }));
  await boot(tab);
  await clickToolbarButton(tab, '#sp-btn-research');
  await tab.locator('[data-section-nav=papers]').click();
  const source = tab.locator('[data-rp-view]').filter({ hasText: first });
  await source.click();
  await tab.locator('[data-rp-detail] [data-rp-note]').click();
  const form = tab.locator('#rs-editor form');
  await form.locator('[name=text]').fill(note);
  return { tab, form, save: form.getByRole('button', { name: 'Save evidence' }) };
}

test('a slow project save protects the submitted text and every dismissal path', async ({ page, pageErrors }) => {
  const { tab, form, save } = await openEditor(page, pageErrors);
  const guarded = () => tab.evaluate(() =>
    !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await guarded()).toBe(true);
  await holdWriter(page);
  await save.click();
  await expect(form).toHaveAttribute('aria-busy', 'true');
  await expect(form.locator('[data-saving]')).toBeVisible();
  await expect(form.locator('[name=text]')).toBeDisabled();
  await expect(form.locator('[data-cancel]')).toBeDisabled();
  await expect(tab.locator('#rs-editor [data-close-modal]')).toBeDisabled();
  await tab.keyboard.press('Tab');
  await expect(form.locator('[data-saving]')).toBeFocused();
  await tab.keyboard.press('Escape');
  await tab.mouse.click(2, 2);
  await expect(form).toBeVisible();
  await unlock(page);
  await expect(form).toHaveCount(0);
  expect(await guarded()).toBe(false);
  await tab.reload();
  await expect(tab.locator('#sp-btn-research').first()).toBeAttached();
  await clickToolbarButton(tab, '#sp-btn-research');
  await tab.locator('[data-section-nav=evidence]').click();
  await expect(tab.locator('[data-evidence]')).toHaveCount(1);
  await expect(tab.locator('[data-evidence]')).toContainText(note);
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('an unrelated import in a second window preserves and refreshes the same-library form', async ({ page, pageErrors }) => {
  const { tab, form, save } = await openEditor(page, pageErrors);
  await addReference(page, next);
  await save.focus();
  // Observe the committed row independently before submitting, as a user might
  // pause between tabbing through the fields and pressing Enter.
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('#lc-listview').getByText(next, { exact: true }).first()).toBeVisible();
  await expect(form.locator('[name=text]')).toHaveValue(note);
  await save.press('Enter');
  await expect(form).toHaveCount(0);
  await expect(tab.locator('[data-rp-view]').filter({ hasText: next })).toBeVisible();
  await tab.locator('[data-section-nav=evidence]').click();
  const evidence = tab.locator('[data-evidence]');
  await expect(evidence).toContainText(note);
  await expect(evidence).toContainText(first);
  await expect(evidence).not.toContainText(next);
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('a missed removal while queued cannot save evidence against a trashed record', async ({ page, pageErrors }) => {
  const { tab, form, save } = await openEditor(page, pageErrors, true);
  await holdWriter(page);
  await save.click();
  await expect(form).toHaveAttribute('aria-busy', 'true');
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('#lc-listview').getByText(first, { exact: true }).first().click({ button: 'right' });
  await page.getByText('Move to trash').first().click();
  const confirm = page.locator('#del-ok');
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.locator('#status-toast')).toContainText('Moved 1 paper to the trash');
  await unlock(page);
  await expect(form.locator('[data-rs-error]')).toContainText('source');
  await expect(form.locator('[name=text]')).toBeEditable();
  await expect(form.locator('[name=text]')).toHaveValue(note);
  await expect(save).toBeEnabled();
  await form.locator('[data-cancel]').click();
  await tab.locator('[data-section-nav=evidence]').click();
  await expect(tab.locator('[data-evidence]')).toHaveCount(0);
  await tab.close();
  expect(pageErrors).toEqual([]);
});

test('adding a different paper behind a note preserves the form focus and both memberships', async ({ page, pageErrors }) => {
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=papers]').click();
  await holdWriter(page);
  const first = page.locator('[data-rp-results] [data-rp-member=doc-asreview]');
  await first.click();
  await page.locator('[data-rp-view=doc-fsrs]').click();
  await page.locator('[data-rp-note=doc-fsrs]').click();
  const form = page.locator('#rs-editor form');
  const field = form.locator('[name=text]');
  await field.fill('The second source was added with its note.');
  await unlock(page);
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toBeFocused();
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#sp-btn-research').first()).toBeAttached();
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-scope=project]').click();
  await expect(page.locator('[data-rp-view]')).toHaveCount(2);
  await expect(page.locator('[data-rp-view=doc-asreview]')).toBeVisible();
  await expect(page.locator('[data-rp-view=doc-fsrs]')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

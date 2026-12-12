import { expect, type Locator } from '@playwright/test';

/** Library row handlers are shared with cards. Check actual cell positions after layout. */
export async function checkColumnAlignment(table: Locator) {
  const geometry = await table.evaluate((el) => {
    const headers = [...el.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect());
    const rows = [...el.querySelectorAll('tbody tr.q-cat-item')].slice(0, 5);
    return {
      columns: headers.length,
      rows: rows.map((row) => [...row.querySelectorAll(':scope > td')].map((cell, i) => {
        const box = cell.getBoundingClientRect();
        const header = headers[i];
        return !!header && box.width > 0 &&
          Math.abs(box.left - header.left) < 1 && Math.abs(box.right - header.right) < 1;
      })),
    };
  });
  expect(geometry.columns).toBeGreaterThan(1);
  expect(geometry.rows.length).toBeGreaterThan(0);
  for (const row of geometry.rows) expect(row).toEqual(Array(geometry.columns).fill(true));
}

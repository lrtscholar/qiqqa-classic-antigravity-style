// Classic Qiqqa LibraryPivotReportControl: rows by columns cross-tab with spreadsheet export.

import type { DocRecord } from './bridge';
import { escapeHtml, renderToolbarButtonHtml } from './qiqqa_widgets';
import { buildPivotGrid, pivotCountMatrix, type PivotAxis, type QiqqaPivotState } from './qiqqa_pivot_core';

export * from './qiqqa_pivot_core';

// ============================================================================
// 3. PIVOT REPORT (`Qiqqa/DocumentLibrary/LibraryPivotReport/LibraryPivotReportControl.xaml`)
// ============================================================================

export function renderQiqqaPivotView(
  container: HTMLElement,
  docs: DocRecord[],
  pState: QiqqaPivotState,
  onRerender: () => void,
  onExportToIronCalc: (matrixRows: string[][]) => void,
  onOpenDocTab: (docId: string) => void
) {
  const axes: PivotAxis[] = [
    'ReadingStage',
    'Year',
    'Rating',
    'Tag',
    'AutoTag',
    'Author',
    'Publication',
    'Format',
  ];

  const { rowKeys, colKeys, grid } = buildPivotGrid(docs, pState.rowAxis, pState.colAxis);

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({ id: 'piv-regen', iconName: 'sync', caption: 'Regenerate', tooltip: 'Rebuild Pivot cross-tabulation.' })}
          ${renderToolbarButtonHtml({ id: 'piv-excel', iconName: 'sheet', caption: 'Export to\nExcel (.xlsx)', tooltip: 'Open this Pivot matrix directly in pure-Rust IronCalc Excel!' })}
          ${renderToolbarButtonHtml({ id: 'piv-pdf', iconName: 'print', caption: 'Export to\nPDF / Print', tooltip: 'Print Pivot table.' })}
        </div>
      </div>

      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <div style="width:155px;padding:8px;background:var(--q-surface);border-right:1px solid var(--q-veryverydark);overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
          <div>
            <div style="font-weight:700;margin-bottom:3px;">Rows</div>
            <select id="piv-row-sel" size="8" style="width:100%;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              ${axes.map((a) => `<option value="${a}" ${pState.rowAxis === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </div>
          <div>
            <div style="font-weight:700;margin-bottom:3px;">Columns</div>
            <select id="piv-col-sel" size="8" style="width:100%;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              ${axes.map((a) => `<option value="${a}" ${pState.colAxis === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </div>
          <div>
            <div style="font-weight:700;margin-bottom:3px;">Identifier</div>
            <select id="piv-id-sel" style="width:100%;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              ${(['Count', 'CiteKey', 'Title'] as const)
                .map((m) => `<option value="${m}" ${pState.identifier === m ? 'selected' : ''}>${m}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div style="flex:1;overflow:auto;padding:10px;background:var(--q-surface);">
          <table style="border-collapse:collapse;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));min-width:100%;">
            <thead>
              <tr>
                <th style="border:1px solid var(--q-veryverydark);padding:5px 8px;background:var(--q-base);text-align:left;">${pState.rowAxis} \\ ${pState.colAxis}</th>
                ${colKeys.map((ck) => `<th style="border:1px solid var(--q-veryverydark);padding:5px 8px;background:var(--q-base);">${escapeHtml(ck)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${rowKeys
                .map(
                  (rk) => `
                <tr>
                  <td style="border:1px solid var(--q-verydark);padding:4px 8px;font-weight:700;background:var(--q-light);">${escapeHtml(rk)}</td>
                  ${colKeys
                    .map((ck) => {
                      const cellDocs = grid.get(`${rk}|||${ck}`) ?? [];
                      if (cellDocs.length === 0) {
                        return `<td style="border:1px solid var(--q-verydark);padding:4px 8px;color:var(--q-muted);text-align:center;">·</td>`;
                      }
                      const txt =
                        pState.identifier === 'Count'
                          ? String(cellDocs.length)
                          : pState.identifier === 'CiteKey'
                            ? cellDocs.map((d) => `@${d.citekey}`).join(', ')
                            : cellDocs.map((d) => d.title.slice(0, 24)).join('; ');
                      return `<td data-piv-doc="${escapeHtml(cellDocs[0].id)}" style="border:1px solid var(--q-verydark);padding:4px 8px;background:var(--q-bibtex-ok);font-weight:600;text-align:center;cursor:pointer;" title="Click to open ${escapeHtml(cellDocs[0].title)}">${escapeHtml(txt)}</td>`;
                    })
                    .join('')}
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#piv-regen')?.addEventListener('click', onRerender);
  container.querySelector('#piv-pdf')?.addEventListener('click', () => window.print());
  container.querySelector('#piv-excel')?.addEventListener('click', () => {
    const matrix = pivotCountMatrix({ rowKeys, colKeys, grid }, pState.rowAxis, pState.colAxis);
    onExportToIronCalc(matrix);
  });
  container.querySelector<HTMLSelectElement>('#piv-row-sel')?.addEventListener('change', (e) => {
    pState.rowAxis = (e.target as HTMLSelectElement).value as PivotAxis;
    onRerender();
  });
  container.querySelector<HTMLSelectElement>('#piv-col-sel')?.addEventListener('change', (e) => {
    pState.colAxis = (e.target as HTMLSelectElement).value as PivotAxis;
    onRerender();
  });
  container.querySelector<HTMLSelectElement>('#piv-id-sel')?.addEventListener('change', (e) => {
    pState.identifier = (e.target as HTMLSelectElement).value as QiqqaPivotState['identifier'];
    onRerender();
  });
  container.querySelectorAll<HTMLElement>('[data-piv-doc]').forEach((td) =>
    td.addEventListener('click', () => onOpenDocTab(td.dataset.pivDoc!))
  );
}

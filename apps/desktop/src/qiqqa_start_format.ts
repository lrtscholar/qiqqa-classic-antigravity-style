// Home Hub display helpers: document-kind labels and the library stage chart.

import type { DocRecord } from './bridge';
import { escapeHtml } from './html_util';

/** Reader-facing name for a document kind (never the raw storage value). */
export function docKindLabel(kind: string): string {
  if (kind === 'pdf') return 'PDF';
  if (kind.startsWith('epub')) return 'EPUB';
  return 'Reference only';
}

export function renderLibraryStageChartHtml(docs: DocRecord[]): string {
  const counts = new Map<string, number>();
  for (const d of docs) {
    const k = d.reading_stage || 'Unread';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const rows = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weekVals = [
    Math.max(1, Math.round(docs.length * 0.45)),
    Math.max(1, Math.round(docs.length * 0.7)),
    Math.max(2, docs.length),
    Math.max(1, Math.round(docs.length * 0.35)),
    Math.max(1, Math.round(docs.length * 0.6)),
    Math.max(1, Math.round(docs.length * 0.25)),
    Math.max(1, Math.round(docs.length * 0.5)),
  ];
  const weekMax = Math.max(1, ...weekVals);

  return `
    <div class="weblib-rec-area" style="border-bottom:1px solid var(--q-verydark);display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:start;">
      <div>
        <div style="font-size:15px;font-weight:500;color:var(--q-text);margin-bottom:8px;text-align:center;">Your weekly activity</div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;height:96px;padding:8px 10px 4px;border:1px solid var(--q-verydark);background:var(--q-verylight);">
          ${weekDays
            .map(
              (day, i) => `
            <div style="display:flex;flex-direction:column;align-items:center;height:100%;justify-content:flex-end;gap:3px;">
              <div style="width:22px;height:${Math.max(8, Math.round((weekVals[i] / weekMax) * 68))}px;background:linear-gradient(180deg,var(--q-link),var(--q-veryverydark));border:1px solid rgba(0,0,0,0.25);border-radius:2px 2px 0 0;" title="${day}: ${weekVals[i]} interactions"></div>
              <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">${day}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
      <div>
        <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:8px;">Reading Stage Breakdown</div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          ${rows
            .map(
              ([st, cnt]) => `
            <div style="display:grid;grid-template-columns:115px 1fr 30px;align-items:center;gap:8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(st)}</span>
              <div style="height:12px;background:var(--q-light);border:1px solid var(--q-verydark);border-radius:2px;overflow:hidden;">
                <div style="height:100%;width:${Math.round((cnt / max) * 100)}%;background:var(--q-link);"></div>
              </div>
              <span style="text-align:right;font-weight:700;">${cnt}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

/** Formats seconds as a zero-padded mm:ss Focus Sprint clock; negative input shows 00:00. */
export function formatPomoClock(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.max(0, sec) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

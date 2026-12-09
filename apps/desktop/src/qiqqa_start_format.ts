// Home Hub display helpers: document-kind labels and the library stage chart.

import type { DocRecord } from './bridge';
import { loadFocusProductivityState } from './focus_productivity';
import { escapeHtml } from './html_util';
import { lastSevenDaysActivity } from './weekly_activity';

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
  // Real recorded activity (reading, notes, sprints) for the last seven days, never a guess from the
  // library size.
  const week = lastSevenDaysActivity(loadFocusProductivityState().dailyActivityByYmd);
  const weekMax = Math.max(1, ...week.map((w) => w.value));
  const weekHasActivity = week.some((w) => w.value > 0);

  return `
    <div class="is-c1e8bf3 weblib-rec-area">
      <div>
        <div class="is-57ce185">Your weekly activity</div>
        ${
          weekHasActivity
            ? `<div class="is-4f8bda6">
          ${week
            .map(
              (w) => `
            <div class="is-74c0141">
              <div style="width:22px;height:${w.value > 0 ? Math.max(8, Math.round((w.value / weekMax) * 68)) : 2}px;background:linear-gradient(180deg,var(--q-link),var(--q-veryverydark));border:1px solid rgba(0,0,0,0.25);border-radius:2px 2px 0 0;" title="${w.day} ${w.ymd}: ${w.value} activity point${w.value === 1 ? '' : 's'}"></div>
              <span class="is-c33627c">${w.day}</span>
            </div>`
            )
            .join('')}
        </div>`
            : `<div data-weekly-activity-empty class="is-97506c9">No activity recorded in the last 7 days. Reading, notes and focus sprints show up here.</div>`
        }
      </div>
      <div>
        <div class="is-0d294f5">Reading Stage Breakdown</div>
        <div class="is-3b58b3a">
          ${rows
            .map(
              ([st, cnt]) => `
            <div class="is-628fa36">
              <span class="is-fb7680b">${escapeHtml(st)}</span>
              <div class="is-03628a7">
                <div style="height:100%;width:${Math.round((cnt / max) * 100)}%;background:var(--q-link);"></div>
              </div>
              <span class="is-4c8630f">${cnt}</span>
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

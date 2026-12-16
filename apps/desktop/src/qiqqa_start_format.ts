// Home Hub display helpers: document-kind labels and the library stage chart.

import type { DocRecord } from './bridge';
import { loadFocusProductivityState } from './focus_productivity';
import { html, type SafeHtml } from './html_util';
import { lastSevenDaysActivity } from './weekly_activity';

/** Reader-facing name for a document kind (never the raw storage value). */
export function docKindLabel(kind: string): string {
  if (kind === 'pdf') return 'PDF';
  if (kind.startsWith('epub')) return 'EPUB';
  return 'Reference only';
}

/** Refresh just the activity half of an open chart when a sprint finishes. */
export function renderWeeklyActivityHtml(activity: Record<string, number>): SafeHtml {
  const week = lastSevenDaysActivity(activity);
  const weekMax = Math.max(1, ...week.map((w) => w.value));
  const total = week.reduce((sum, day) => sum + day.value, 0);
  return html`
    <div class="is-57ce185">Your weekly activity</div>
    ${total > 0
      ? html`<div class="is-4f8bda6" role="img" aria-label="${total} activity point${total === 1 ? '' : 's'} in the last 7 days">
          ${week.map((w) => html`
            <div class="is-74c0141" title="${w.day} ${w.ymd} · ${w.value} activity point${w.value === 1 ? '' : 's'}">
              <span class="ff-bar-value">${w.value}</span>
              <div class="ff-bar">
                <progress aria-label="${w.day} activity points" max="${weekMax}" value="${w.value}"></progress>
              </div>
              <span class="is-c33627c">${w.day}</span>
            </div>`)}
        </div>`
      : html`<div data-weekly-activity-empty class="is-97506c9">No activity recorded in the last 7 days. Reading, notes and focus sprints show up here.</div>`}
  `;
}

export function renderLibraryStageChartHtml(docs: DocRecord[]): SafeHtml {
  const counts = new Map<string, number>();
  for (const d of docs) {
    const k = d.reading_stage || 'Unread';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const rows = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));

  return html`
    <div class="is-c1e8bf3 weblib-rec-area ff-library-chart">
      <div data-library-weekly-activity>${renderWeeklyActivityHtml(loadFocusProductivityState().dailyActivityByYmd)}</div>
      <div>
        <div class="is-0d294f5">Reading Stage Breakdown</div>
        <div class="is-3b58b3a">
          ${rows.length === 0 && html`<div>No documents in this library yet.</div>`}
          ${rows.map(([st, cnt]) => html`
            <div class="is-628fa36">
              <span class="is-fb7680b">${st}</span>
              <progress class="ff-stage-meter" aria-label="${st} documents" max="${max}" value="${cnt}"></progress>
              <span class="is-4c8630f">${cnt}</span>
            </div>`)}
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

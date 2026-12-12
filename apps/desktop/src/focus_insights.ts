import { localYmd } from './date_local';
import type { FocusSessions } from './focus_clock';
import { html, setHtml, type SafeHtml } from './html_util';

export type Period = 7 | 28;

export function focusWindow(sessions: FocusSessions, period: Period, today = new Date()) {
  // Calendar days end at local midnight, including when the UTC offset changes.
  const days = Array.from({ length: 2 * period }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 2 * period + 1 + index, 12);
    const ymd = localYmd(date);
    const { minutes = 0, count = 0 } = sessions.days[ymd] ?? {};
    return { ymd, minutes, count, date };
  });
  const current = days.slice(period);
  const sum = (entries: typeof days) => entries.reduce((n, d) => n + d.minutes, 0);
  const previous = sum(days.slice(0, period));
  const minutes = sum(current);
  return {
    current, minutes, previous, change: minutes - previous,
    count: current.reduce((n, d) => n + d.count, 0),
    max: Math.max(1, ...current.map((d) => d.minutes)),
  };
}

export function describeMinutes(n: number): string {
  return n < 60 ? `${n} min` : `${Math.floor(n / 60)}h${n % 60 ? ' ' + (n % 60) + 'm' : ''}`;
}

export function insightFrame(): SafeHtml {
  return html`<section class="fr-history" aria-label="Completed sessions">
    <header class="fr-split">
      <h3>Focus history</h3>
      <div class="fr-tabs" role="group" aria-label="History period">
        <button type="button" data-fr-days="7">7 days</button>
        <button type="button" data-fr-days="28">28 days</button>
      </div>
    </header>
    <div data-fr-summary></div>
    <div data-fr-chart role="group" aria-label="Recorded minutes by day" aria-describedby="fr-keys"></div>
    <div role="status" aria-atomic="true" data-fr-details></div>
    <span id="fr-keys" class="fr-sr">Select a day for details. Use arrow keys to move by day or week. Home and End jump to the first day or today.</span>
    <p class="fr-note" data-fr-compare></p>
    <p class="fr-note" data-fr-undated hidden></p>
  </section>`;
}

const weekdays = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
const sessionsLabel = (n: number) => `${n} session${n === 1 ? '' : 's'}`;

export function bindInsights(panel: HTMLElement): (sessions: FocusSessions) => void {
  let period: Period = 7;
  let picked = '';
  let source: FocusSessions;
  const chart = panel.querySelector<HTMLElement>('[data-fr-chart]')!;
  const summary = panel.querySelector<HTMLElement>('[data-fr-summary]')!;
  const details = panel.querySelector<HTMLElement>('[data-fr-details]')!;
  let range: ReturnType<typeof focusWindow>;
  const buttons = () => [...chart.querySelectorAll<HTMLButtonElement>('button')];
  const reveal = (button: HTMLElement) => {
    // Keep the detail in view on entry by Tab as well as during navigation.
    // Prioritize the focused day when magnification leaves too little room for both.
    details.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  chart.addEventListener('focusin', (event) => {
    // Mouse-down focuses the day before mouse-up delivers the click.
    // Moving it under the pointer in between can cancel that first click.
    if (event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible:not(:active)')) {
      reveal(event.target);
    }
  });
  const show = (ymd: string, move: boolean) => {
    const day = range.current.find((d) => d.ymd === ymd);
    if (!day) return;
    picked = day.ymd;
    let selected: HTMLButtonElement | undefined;
    for (const button of buttons()) {
      const active = button.dataset.frDay === picked;
      button.setAttribute('aria-pressed', String(active));
      button.tabIndex = active ? 0 : -1;
      if (active) selected = button;
    }
    const today = day === range.current[period - 1];
    setHtml(details, html`<span>${today ? 'Today' : weekdays.format(day.date)} · ${short.format(day.date)}</span>
      <strong>${describeMinutes(day.minutes)} · ${sessionsLabel(day.count)}</strong>`);
    if (move && selected) {
      if (selected !== document.activeElement) selected.focus({ preventScroll: true });
      reveal(selected);
    }
  };
  const draw = (next: FocusSessions) => {
    source = next;
    const focus = chart.contains(document.activeElement);
    const previousToday = range?.current.at(-1)?.ymd;
    range = focusWindow(source, period);
    const { current, minutes, count, max, change, previous } = range;
    const today = current[period - 1].ymd;
    if (picked === previousToday || !current.some((d) => d.ymd === picked)) picked = today;
    panel.querySelectorAll<HTMLButtonElement>('[data-fr-days]').forEach((button) =>
      button.setAttribute('aria-pressed', String(Number(button.dataset.frDays) === period)));
    setHtml(summary, html`<strong>${describeMinutes(minutes)}</strong><span>${sessionsLabel(count)}</span>`);
    chart.dataset.period = String(period);
    setHtml(chart, html`
      ${period === 28 && current.slice(0, 7).map((d) => html`<span aria-hidden="true">${weekdays.format(d.date)}</span>`)}
      ${current.map((d) => {
        const h = d.minutes ? Math.max(3, Math.round(64 * d.minutes / max)) : 0;
        const name = `${full.format(d.date)} · ${d.minutes} minutes · ${sessionsLabel(d.count)}`;
        return html`<button type="button" data-fr-day="${d.ymd}" aria-label="${name}" title="${name}"
          data-level="${Math.ceil(4 * d.minutes / max)}" ${d.ymd === today && html`aria-current="date"`}>
          ${period === 7 ? html`
            <svg viewBox="0 0 32 68" aria-hidden="true" focusable="false">
              <rect x="6" y="64" width="20" height="2" rx="1" fill="var(--fr-edge)"/>
              ${h > 0 && html`<rect x="7" y="${66 - h}" width="18" height="${h}" rx="${Math.min(h / 2, 5)}" fill="var(--fr-light)"/>`}
            </svg><span>${weekdays.format(d.date)}</span>` : d.date.getDate()}
        </button>`;
      })}`);
    const compare = panel.querySelector<HTMLElement>('[data-fr-compare]')!;
    const comparison = change ? describeMinutes(Math.abs(change)) + (change > 0 ? ' more than' : ' less than') : 'Same time as';
    compare.textContent = !minutes && !count && !previous
      ? 'Complete a focus timer to record minutes here.'
      : `${comparison} the previous ${period} days (${describeMinutes(previous)}). Includes today so far.`;
    const undated = panel.querySelector<HTMLElement>('[data-fr-undated]')!;
    undated.hidden = !source.undated;
    undated.textContent = source.undated ? `Excluded ${describeMinutes(source.undated.minutes)} with no date.` : '';
    show(picked, focus);
  };
  panel.querySelectorAll<HTMLButtonElement>('[data-fr-days]').forEach((button) => {
    button.onclick = () => {
      period = button.dataset.frDays === '28' ? 28 : 7;
      draw(source);
    };
  });
  chart.addEventListener('click', (event) => {
    const target = (event.target as Element).closest<HTMLButtonElement>('button');
    if (target?.dataset.frDay) show(target.dataset.frDay, true);
  });
  chart.addEventListener('keydown', (event) => {
    const row = range.current.findIndex((d) => d.ymd === picked);
    const positions = new Map([
      ['ArrowLeft', row - 1], ['ArrowRight', row + 1], ['ArrowUp', row - 7],
      ['ArrowDown', row + 7], ['Home', 0], ['End', period - 1],
    ]);
    const next = positions.get(event.key);
    if (next === undefined || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    show(range.current[Math.max(0, Math.min(period - 1, next))].ymd, true);
  });
  return draw;
}

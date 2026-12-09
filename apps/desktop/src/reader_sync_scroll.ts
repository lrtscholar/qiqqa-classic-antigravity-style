// Synced scroll for the same-PDF split: when on, scrolling either pane moves the other so both
// keep the page offset they had when sync was switched on (e.g. text on the left, its figures or
// references on the right).
import { pagePositionAt, scrollTopForPosition, type PageBand } from './reader_view_core';
import type { ReaderSession } from './qiqqa_reader_types';

function bands(stage: HTMLElement): PageBand[] {
  return Array.from(stage.querySelectorAll<HTMLElement>('[data-page-sheet]'))
    .map((sh) => ({ page: Number(sh.dataset.pageSheet) || 1, top: sh.offsetTop, height: sh.offsetHeight }))
    .sort((a, b) => a.top - b.top);
}

export function wireSyncScroll(rv: ReaderSession): void {
  const { container, rs, ctx } = rv;
  const pri = container.querySelector<HTMLElement>('#pr-stage');
  const sec = container.querySelector<HTMLElement>('#pr-stage-secondary');
  const btn = container.querySelector<HTMLButtonElement>('#pr-sec-sync');
  if (!pri || !sec || !btn) return;

  let pageDelta = 0;
  let fracDelta = 0;
  const syncUi = () => {
    btn.classList.toggle('primary', rs.syncScroll);
    btn.setAttribute('aria-pressed', String(rs.syncScroll));
    btn.textContent = rs.syncScroll ? '🔗 Synced' : '🔗 Sync';
    sec.classList.toggle('reader-sync-on', rs.syncScroll);
  };
  const capture = () => {
    const a = pagePositionAt(bands(pri), pri.scrollTop);
    const b = pagePositionAt(bands(sec), sec.scrollTop);
    pageDelta = a && b ? b.page - a.page : 0;
    fracDelta = a && b ? b.frac - a.frac : 0;
  };
  syncUi();
  if (rs.syncScroll) capture();

  btn.addEventListener('click', () => {
    rs.syncScroll = !rs.syncScroll;
    if (rs.syncScroll) capture();
    syncUi();
    ctx.onToast(
      rs.syncScroll
        ? `Split panes scroll together (${pageDelta === 0 ? 'same page' : `${pageDelta > 0 ? '+' : ''}${pageDelta} page${Math.abs(pageDelta) === 1 ? '' : 's'}`})`
        : 'Split panes scroll independently'
    );
  });

  let echo: HTMLElement | null = null;
  const follow = (from: HTMLElement, to: HTMLElement, dir: 1 | -1) => {
    if (!rs.syncScroll) return;
    if (echo === from) {
      echo = null;
      return;
    }
    const pos = pagePositionAt(bands(from), from.scrollTop);
    if (!pos) return;
    const toBands = bands(to);
    const maxPage = toBands.length > 0 ? toBands[toBands.length - 1].page : 1;
    let page = pos.page + dir * pageDelta;
    let frac = pos.frac + dir * fracDelta;
    if (frac > 1) {
      page += 1;
      frac -= 1;
    } else if (frac < 0) {
      page -= 1;
      frac += 1;
    }
    page = Math.max(1, Math.min(maxPage, page));
    const top = scrollTopForPosition(toBands, page, frac, 0);
    if (top === null || Math.abs(to.scrollTop - top) < 2) return;
    echo = to;
    to.scrollTop = top;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (echo === to) echo = null;
      })
    );
  };
  pri.addEventListener('scroll', () => follow(pri, sec, 1), { passive: true });
  sec.addEventListener('scroll', () => follow(sec, pri, -1), { passive: true });
}

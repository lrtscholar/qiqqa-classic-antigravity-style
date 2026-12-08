/**
 * Marks a horizontally scrolling box while more content lies to its right: the box gets the
 * `has-more-right` class (styled as a fade at the right edge), so a column cut at the edge never
 * looks like the end of the table. When the box holds a table, a small "→ N more columns" button
 * also appears at its right edge and scrolls the next hidden column into view.
 */
export function markHorizontalOverflow(el: HTMLElement): void {
  const table = el.querySelector('table');
  let hint: HTMLButtonElement | null = null;
  const hiddenColumns = (): HTMLElement[] => {
    if (!table) return [];
    const right = el.scrollLeft + el.clientWidth;
    const heads = Array.from(table.querySelectorAll<HTMLElement>('thead tr:first-child > th'));
    return heads.filter((th) => (th.textContent ?? '').trim() && th.offsetLeft + th.offsetWidth > right + 2);
  };
  const update = () => {
    const more = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    el.classList.toggle('has-more-right', more);
    if (!table) return;
    const hidden = more ? hiddenColumns() : [];
    if (!hidden.length) {
      hint?.remove();
      hint = null;
      return;
    }
    if (!hint) {
      hint = document.createElement('button');
      hint.type = 'button';
      hint.className = 'scroll-more-hint';
      hint.addEventListener('click', () => {
        const next = hiddenColumns()[0];
        if (next) el.scrollTo({ left: next.offsetLeft + next.offsetWidth - el.clientWidth + 12, behavior: 'smooth' });
      });
      const host = el.parentElement;
      if (host && getComputedStyle(host).position === 'static') host.style.position = 'relative';
      el.insertAdjacentElement('afterend', hint);
    }
    const label = `→ ${hidden.length} more column${hidden.length === 1 ? '' : 's'}`;
    if (hint.textContent !== label) hint.textContent = label;
    hint.title = 'Scroll right to the next hidden column';
    hint.style.top = `${el.offsetTop + 6}px`;
    hint.style.right = `${Math.max(6, (el.parentElement?.clientWidth ?? 0) - el.offsetLeft - el.clientWidth + 6)}px`;
  };
  requestAnimationFrame(update);
  el.addEventListener('scroll', update, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(el);
}

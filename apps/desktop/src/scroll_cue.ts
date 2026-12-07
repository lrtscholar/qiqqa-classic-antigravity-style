/**
 * Marks a horizontally scrolling box while more content lies to its right: the box gets the
 * `has-more-right` class (styled as a fade at the right edge), so a column cut at the edge never
 * looks like the end of the table.
 */
export function markHorizontalOverflow(el: HTMLElement): void {
  const update = () => {
    el.classList.toggle('has-more-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };
  requestAnimationFrame(update);
  el.addEventListener('scroll', update, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(el);
}

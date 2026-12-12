// Keyboard model of the collections tree (WAI-ARIA tree pattern): which row an arrow key, Home or
// End moves to, and when Right/Left expand or collapse a collection. Pure, no DOM; the wiring is
// in library_tree_ui.ts.

export interface TreeNavItem {
  /** aria-level (1 = top). */
  level: number;
  /** Has children that can be shown or hidden. */
  expandable: boolean;
  expanded: boolean;
}

export type TreeNavAction =
  | { kind: 'focus'; index: number }
  | { kind: 'expand'; index: number }
  | { kind: 'collapse'; index: number }
  | { kind: 'activate'; index: number }
  | { kind: 'none' };

/** What `key` does on row `current` of the visible rows `items`. */
export function treeKeyAction(items: TreeNavItem[], current: number, key: string): TreeNavAction {
  const n = items.length;
  if (!n || current < 0 || current >= n) return { kind: 'none' };
  const it = items[current];
  switch (key) {
    case 'ArrowDown':
      return current + 1 < n ? { kind: 'focus', index: current + 1 } : { kind: 'none' };
    case 'ArrowUp':
      return current > 0 ? { kind: 'focus', index: current - 1 } : { kind: 'none' };
    case 'Home':
      return { kind: 'focus', index: 0 };
    case 'End':
      return { kind: 'focus', index: n - 1 };
    case 'ArrowRight':
      if (!it.expandable) return { kind: 'none' };
      if (!it.expanded) return { kind: 'expand', index: current };
      return current + 1 < n && items[current + 1].level > it.level ? { kind: 'focus', index: current + 1 } : { kind: 'none' };
    case 'ArrowLeft': {
      if (it.expandable && it.expanded) return { kind: 'collapse', index: current };
      for (let i = current - 1; i >= 0; i--) if (items[i].level < it.level) return { kind: 'focus', index: i };
      return { kind: 'none' };
    }
    case 'Enter':
      return { kind: 'activate', index: current };
    default:
      return { kind: 'none' };
  }
}

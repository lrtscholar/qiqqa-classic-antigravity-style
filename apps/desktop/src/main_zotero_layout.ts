// Switching the library between Folio's layout and the optional Zotero-familiar one. Turning
// the Zotero-familiar layout on offers to switch the keyboard shortcuts to the Zotero preset
// too (and back to Classic Qiqqa when it is turned off).

import { setToast } from './app_state';
import { shell } from './app_shell';
import { askConfirm } from './library_tree_ui';
import { loadUiCustomization, saveUiCustomization } from './ui_customization';
import { LIBRARY_LAYOUTS, loadZoteroLayoutPrefs, updateZoteroLayoutPrefs, type LibraryLayoutId } from './zotero_layout_core';
import { QUICK_SEARCH_MODES, loadQuickSearchPrefs, saveQuickSearchPrefs, type QuickSearchMode } from './quick_search_core';

export async function setLibraryLayout(id: LibraryLayoutId): Promise<void> {
  if (loadZoteroLayoutPrefs().layout === id) return;
  updateZoteroLayoutPrefs({ layout: id });
  const ui = loadUiCustomization();
  if (id === 'zotero' && ui.keymapPreset !== 'zotero') {
    if (await askConfirm('Use Zotero keyboard shortcuts too?', 'The Zotero shortcut preset uses the keys Zotero uses (for example Ctrl+Shift+C to copy a bibliography). Your own shortcut changes are kept. You can change this later in Customize Workspace > Shortcuts.', 'Use Zotero shortcuts')) {
      saveUiCustomization({ ...ui, keymapPreset: 'zotero' });
    }
  } else if (id === 'folio' && ui.keymapPreset === 'zotero') {
    if (await askConfirm('Switch the keyboard shortcuts back?', 'Return to the Classic Qiqqa shortcut preset? Your own shortcut changes are kept.', 'Use Classic Qiqqa shortcuts')) {
      saveUiCustomization({ ...ui, keymapPreset: 'classic' });
    }
  }
  setToast(`Library layout: ${LIBRARY_LAYOUTS.find((l) => l.id === id)?.label ?? id}`);
  shell.openToolMdiTab('library');
  shell.renderWorkspace();
}

export function toggleLibraryLayout(): Promise<void> {
  return setLibraryLayout(loadZoteroLayoutPrefs().layout === 'zotero' ? 'folio' : 'zotero');
}

/** Opens the library and its Advanced search dialog (both layouts have the button). */
export function openAdvancedSearchNow(): void {
  shell.openToolMdiTab('library');
  shell.renderWorkspace();
  // The library draws on the next frame; try a few frames before saying it could not open.
  let tries = 0;
  const attempt = () => {
    const btn = document.querySelector<HTMLButtonElement>('#lc-adv-search');
    if (btn) {
      btn.click();
      return;
    }
    if (++tries < 10) requestAnimationFrame(attempt);
    else setToast('Open the library to use Advanced search.');
  };
  requestAnimationFrame(attempt);
}

/** Sets the quick search mode (the menu before the library's search box) and shows the library. */
export function setQuickSearchModeNow(mode: QuickSearchMode): void {
  saveQuickSearchPrefs({ ...loadQuickSearchPrefs(), mode });
  setToast(`Library search: ${QUICK_SEARCH_MODES.find((m) => m.id === mode)?.label ?? mode}`);
  shell.openToolMdiTab('library');
  shell.renderWorkspace();
}

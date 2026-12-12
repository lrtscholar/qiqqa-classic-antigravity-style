// Global keyboard handling: configurable shortcut actions, scoped search focus and the window keydown handler.

import { precedingCitations } from './office_word_pane';
import { insertCitationIntoManuscriptAndWord, openSnifferForDoc } from './main_actions';
import {
  applyWorkspacePresetNow,
  closeDockTab,
  openQuickCaptureNow,
  openToolMdiTab,
  openUniversalCommandPaletteNow,
} from './main_shell_actions';
import { getSelectedDoc, saveWordDocToStorage, state } from './app_state';
import { shell } from './app_shell';
import { openPopupInCiteModal } from './qiqqa_incite_sniffer_config';
import { getActiveKeymap } from './ui_customization';
import { eventToChord, isBareChord, matchShortcut, skipWhileTyping, type ShortcutActionId } from './keymap_core';
import { type WorkspacePresetId } from './theme_and_layout';
import { addSelectionToClipStackNow, openClipPickerNow, openClipStackPaneNow } from './main_clip_stack';
import {
  cycleToolbarModeNow,
  openCustomizeWorkspaceNow,
  openSubmissionDeskNow,
  openUnifiedVaultNow,
  saveCurrentLayoutNow,
} from './main_suite_openers';
import { quickCopyNow } from './main_cite';

import type { KeyChange } from './research_renames';
import { renameWordBatch, rewriteCitationBatch } from './research_bus_core';

export async function rewriteCitekeyInMemory(changes: KeyChange[], libraryId: string): Promise<number> {
  if (libraryId !== state.activeLibraryId) return 0;
  const manuscript = rewriteCitationBatch(state.manuscriptBody, changes);
  if (manuscript.count) state.manuscriptBody = manuscript.text;
  const copy = structuredClone(state.wordDoc);
  const edits = renameWordBatch(copy, changes);
  if (!edits || !await saveWordDocToStorage(copy)) return manuscript.count;
  return manuscript.count + edits;
}

function runShortcutAction(action: ShortcutActionId, isTyping: boolean): boolean {
  switch (action) {
    case 'palette':
      openUniversalCommandPaletteNow();
      return true;
    case 'home':
      openToolMdiTab('start');
      return true;
    case 'config':
      openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings');
      return true;
    case 'library':
      openToolMdiTab('library');
      return true;
    case 'quickCapture':
      openQuickCaptureNow();
      return true;
    case 'popupInCite':
      openPopupInCiteModal(state.docs, state.cslStyle, (formatted, keys, keep) => {
        insertCitationIntoManuscriptAndWord(formatted, keys, keep);
      }, shell.getDocExtra, getActiveKeymap().popupInCite?.[0] ?? '', precedingCitations(state.wordDoc, state.docs));
      return true;
    case 'sniffer':
      if (isTyping) return false;
      openSnifferForDoc(getSelectedDoc());
      return true;
    case 'closeTab': {
      const focusedTabId = state.dockLayout.activeTabByGroup[state.dockLayout.focusedGroup];
      const tabObj = state.dockLayout.tabs.find((t) => t.id === focusedTabId);
      if (tabObj && tabObj.canClose) {
        closeDockTab(tabObj.id);
        return true;
      }
      return false;
    }
    case 'find':
      return focusScopedSearchBox();
    case 'preset1':
    case 'preset2':
    case 'preset3':
    case 'preset4': {
      if (isTyping) return false;
      const map: Record<string, WorkspacePresetId> = {
        preset1: 'balanced',
        preset2: 'zen_reading',
        preset3: 'synthesis_matrix',
        preset4: 'drafting_split',
      };
      applyWorkspacePresetNow(map[action]);
      return true;
    }
    case 'unifiedVault':
      openUnifiedVaultNow();
      return true;
    case 'submissionDesk':
      openSubmissionDeskNow();
      return true;
    case 'cycleToolbarMode':
      cycleToolbarModeNow();
      return true;
    case 'customizeWorkspace':
      openCustomizeWorkspaceNow('toolbar');
      return true;
    case 'saveNamedLayout':
      saveCurrentLayoutNow();
      return true;
    case 'clipAdd':
      addSelectionToClipStackNow();
      return true;
    case 'clipPicker':
      openClipPickerNow();
      return true;
    case 'clipPane':
      openClipStackPaneNow();
      return true;
    case 'quickCopyBibliography':
      void quickCopyNow('bibliography');
      return true;
    case 'quickCopyCitation':
      void quickCopyNow('citation');
      return true;
  }
  return false;
}

function focusScopedSearchBox(): boolean {
  const focusedHost = document.querySelector(
    `[data-dtl-content="${state.dockLayout.focusedGroup}"]`
  ) as HTMLElement | null;
  const sel = '#pr-pdf-search, #lc-quick-search, #sm-filter, #inc-search-input, #web-q-input, #sp-global-search, #od-filter';
  const searchTarget =
    (focusedHost?.querySelector(sel) as HTMLInputElement | null) ||
    (document.querySelector(sel) as HTMLInputElement | null);
  if (!searchTarget) return false;
  searchTarget.focus();
  searchTarget.select();
  return true;
}

export function handleGlobalKeydown(e: KeyboardEvent) {
  // Escape and arrow keys belong to the native modal and its controls.
  if (document.querySelector('dialog.ff-room[open]')) return;
  const activeEl = document.activeElement;
  const isTyping =
    activeEl instanceof HTMLInputElement ||
    activeEl instanceof HTMLTextAreaElement ||
    activeEl instanceof HTMLSelectElement ||
    (activeEl instanceof HTMLElement && activeEl.isContentEditable);

  const hlPopover = document.getElementById('qiqqa-hl-popover');
  const popupMenu = document.querySelector('.aug-popup-menu') as HTMLElement | null;
  const drawerBackdrop = document.querySelector('.q-drawer-backdrop') as HTMLElement | null;
  const modalBackdrops = Array.from(
    document.querySelectorAll('.qiqqa-modal-backdrop')
  ) as HTMLElement[];
  const topModal = modalBackdrops[modalBackdrops.length - 1] ?? null;

  if (e.key === 'Escape') {
    if (hlPopover) {
      e.preventDefault();
      hlPopover.remove();
      return;
    }
    if (popupMenu) {
      e.preventDefault();
      popupMenu.remove();
      return;
    }
    if (topModal) {
      e.preventDefault();
      const closeBtn = topModal.querySelector(
        '[data-close-modal], .qiqqa-modal-close, #cmd-close, #blm-close, #pop-inc-close, #qman-close, #sr-close, #qssm-close, #chm-close, #qae-close, #qsh-close, #bwl-close, #qbpm-close, #fam-close, #qcm-close, #rpm-close, #ubx-close, #bcf-close'
      ) as HTMLButtonElement | null;
      if (closeBtn) closeBtn.click();
      else topModal.remove();
      return;
    }
    if (drawerBackdrop) {
      e.preventDefault();
      drawerBackdrop.remove();
      return;
    }
    const restore = document.querySelector<HTMLButtonElement>('.rs-root[data-expanded=true] [data-expand-studio]');
    if (restore && !e.defaultPrevented && !isTyping && !e.isComposing) {
      e.preventDefault();
      restore.click();
      restore.focus({ preventScroll: true });
      return;
    }
  }

  // Customizable keymap (Classic Qiqqa by default: F1 Home, Shift+F1 Configuration, Ctrl+K palette…).
  const chord = eventToChord(e);
  const action = chord ? matchShortcut(getActiveKeymap(), chord) : null;

  // While a modal dialog or appearance drawer is open, only the command palette may punch through;
  // background tab/layout shortcuts must not mutate the workspace underneath.
  if (topModal || drawerBackdrop) {
    // The clipboard picker and Add-to-stack also work inside dialogs (for example Quick Capture).
    if ((action === 'clipPicker' || action === 'clipAdd') && topModal?.id !== 'cs-picker') {
      e.preventDefault();
      runShortcutAction(action, isTyping);
      return;
    }
    if (action === 'palette' && !isBareChord(chord)) {
      e.preventDefault();
      if (topModal) {
        const closeBtn = topModal.querySelector(
          '[data-close-modal], .qiqqa-modal-close, #cmd-close, #blm-close, #pop-inc-close, #qman-close, #sr-close, #qssm-close, #chm-close, #qae-close, #qsh-close, #bwl-close, #qbpm-close, #fam-close, #qcm-close, #rpm-close, #ubx-close, #bcf-close'
        ) as HTMLButtonElement | null;
        if (closeBtn) closeBtn.click();
        else topModal.remove();
      }
      if (drawerBackdrop) drawerBackdrop.remove();
      openUniversalCommandPaletteNow();
    }
    return;
  }

  if (action) {
    // Bare chords (":" "/" "Shift+L") and text-editing chords (Ctrl+Shift+Z = Redo) never fire
    // while the user is typing.
    if (isTyping && skipWhileTyping(chord)) return;
    if (runShortcutAction(action, isTyping)) {
      e.preventDefault();
      return;
    }
  }

  // Ink Undo/Redo shortcuts
  if (state.tab === 'ink' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    document.getElementById(e.shiftKey ? 'btn-ink-redo' : 'btn-ink-undo')?.click();
  } else if (state.tab === 'ink' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    document.getElementById('btn-ink-redo')?.click();
  }
}

// Top-level app rendering: the first-run Novice/Expert choice and the main window shell (renderApp).

import {
  bindStatusBarResize,
  ensureReadingRulerElement,
  fitStatusBarByPriority,
  ingestBrowserFileObjects,
} from './main_native';
import {
  computeOcrStatusSummary,
  openFeatureAtlasNow,
  openQuickAppearanceDrawerNow,
  openQuickCaptureNow,
  openToolMdiTab,
  openUniversalCommandPaletteNow,
} from './main_shell_actions';
import { persistQiqqaConfig, setToast, state } from './app_state';
import { icon } from './icons';
import { describeVaultSyncStatus } from './studio_vault';
import { chordLabel, loadUiCustomization, openToolbarModeMenu, scheduleToolbarPass } from './ui_customization';
import { TOOLBAR_MODES } from './ui_customization_core';
import { applyAppearanceSettingsToDom, loadAppearanceSettings, toggledThemeId, saveAppearanceSettings, repaintAppearanceHosts, resolveActivePalette } from './theme_and_layout';
import { openUnifiedVaultNow } from './main_suite_openers';
import { renderWorkspace } from './main_workspace';
import { openResearchStudio } from './main_research';
import { mountFocusStatus } from './focus_panel';
import { hasChosenExperienceMode, persistQiqqaConfigIfChosen } from './main_experience_mode';
import { html, setHtml } from './html_util';

/** First run only: a short, dismissible choice between Novice (fewer buttons) and Expert (full Classic toolbars). */
export function mountFirstRunModeChoice(container: HTMLElement) {
  if (hasChosenExperienceMode()) return;
  const card = document.createElement('section');
  card.className = 'folio-first-run';
  card.setAttribute('aria-labelledby', 'folio-first-run-h');
  setHtml(card, html`
    <div class="folio-first-run-copy">
      <strong id="folio-first-run-h">Choose your toolbar</strong>
      <div>Novice hides advanced Library and Reader tools. Change this any time in Configuration (Shift+F1).</div>
    </div>
    <button class="aug-small-btn primary" data-first-run="novice">Start in Novice Mode</button>
    <button class="aug-small-btn" data-first-run="expert">Show all tools (Expert)</button>`);
  card.querySelectorAll<HTMLButtonElement>('[data-first-run]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.qConfig.isNovice = btn.dataset.firstRun === 'novice';
      persistQiqqaConfig();
      setToast(state.qConfig.isNovice ? 'Novice Mode on. Turn it off in Configuration (Shift+F1).' : 'Expert Mode: all tools shown.');
      renderApp();
    })
  );
  container.prepend(card);
}

function applySavedAppearance() {
  state.appearance = loadAppearanceSettings();
  const activePalette = applyAppearanceSettingsToDom(state.appearance);
  state.qConfig.darkMode = activePalette.scheme === 'dark';
  state.theme = activePalette.scheme === 'dark' ? 'dark' : 'qiqqa';
  return activePalette;
}

/** Repaint instead of unmounting open editors. The dock, text selections,
 * audio, scrolling and unsaved form values all belong to the current session. */
export function refreshShellAppearance() {
  const pal = applySavedAppearance();
  persistQiqqaConfigIfChosen();
  const theme = document.getElementById('sb-theme-btn');
  if (theme) {
    theme.title = `Theme: ${pal.name}. Switch 24 Looseleaf Color Combinations, Customize Sidebars & Workspace Presets`;
    const name = theme.querySelector('.sb-ellipsis');
    if (name) name.textContent = pal.name.replace(/^\d+\.\s*/, '');
  }
  const night = document.getElementById('sb-dark-btn');
  if (night) setHtml(night, icon(pal.scheme === 'dark' ? 'sun' : 'moon', 12));
  const toggle = document.querySelector<HTMLInputElement>('#cfg-dark');
  if (toggle) toggle.checked = pal.scheme === 'dark';
  document.querySelectorAll<HTMLElement>('[data-cfg-theme-id]').forEach((card) => {
    const active = card.dataset.cfgThemeId === pal.id;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', String(active));
  });
  repaintAppearanceHosts(state.appearance);
  scheduleToolbarPass();
  fitStatusBarByPriority();
  // The newly chosen face can change caption widths after the first fit.
  void document.fonts?.ready.then(() => {
    scheduleToolbarPass();
    fitStatusBarByPriority();
  });
}

export function renderApp() {
  persistQiqqaConfigIfChosen();
  const activePalette = applySavedAppearance();
  document.documentElement.setAttribute('data-touch', String(state.touchMode));
  ensureReadingRulerElement();

  const root = document.getElementById('app');
  if (!root) return;

  // A background hydration rebuilds the status bar. Reuse an action only
  // while both its owning library and its accompanying message are current.
  const action = root.querySelector<HTMLButtonElement>('#status-toast .status-toast-action');
  const restoreAction = action?.dataset.toastLibrary === state.activeLibraryId && action.parentElement?.title === state.toast;
  const actionFocused = action && document.activeElement === action;
  setHtml(root, html`
    <div class="qiqqa-main-window ${state.qConfig.hideToolbarCaptions ? 'qiqqa-hide-captions' : ''}">
      <input id="hidden-file-picker" type="file" accept=".pdf,.epub,.bib,.bibtex,.ris,.json,.nbib,.medline,.xml,.txt" multiple class="is-6b99de8" />

      <!-- Row 1: Classic Qiqqa DualTabbedLayout DockingManager (Home F1 + Libraries + Readers + Tools) -->
      <div class="dtl-root" id="dtl-root"></div>

      <!-- Row 2: Classic Qiqqa StatusBar.xaml & StatusBarItem boxes -->
      <footer class="qiqqa-statusbar">
        <span id="sb-focus" data-sb-priority="1"></span>
        <button class="aug-small-btn" id="sb-version-btn" data-sb-priority="1" title="Click for v2.1.0 Manual &amp; Guide, or Shift+F1 for Configuration">
          <strong>Qiqqa · Folio v2.1.0</strong>
        </button>
        <button class="aug-small-btn" id="sb-atlas-btn" data-sb-priority="3" title="Browse and launch every tool in Folio Studio">
          ${icon('sparkles', 12)} <strong>Feature guide</strong>
        </button>
        <button class="aug-small-btn" id="sb-quicknote-btn" data-sb-priority="4" title="Global Quick-Capture Research Scratchpad (${chordLabel('quickCapture')})">
          ${icon('plus', 12)} <strong data-chord-for="quickCapture">${chordLabel('quickCapture')}</strong>
        </button>
        <button class="aug-small-btn" id="sb-cmdk-btn" data-sb-priority="1" title="Universal Command, Option, Theme &amp; Paper Finder (${chordLabel('palette')})">
          ${icon('command', 12)} <strong data-chord-for="palette">${chordLabel('palette')}</strong>
        </button>
        <button class="aug-small-btn" id="sb-toolbar-mode-btn" data-sb-priority="3" aria-haspopup="menu" title="Toolbar density (${chordLabel('cycleToolbarMode')}): Streamlined · Standard · Full Expert">
          ${icon('ruler', 12)} ${TOOLBAR_MODES.find((m) => m.id === loadUiCustomization().toolbarMode)?.label ?? 'Standard'}
        </button>
        <button class="aug-small-btn" id="sb-theme-btn" data-sb-priority="2" title="Theme: ${activePalette.name}. Switch 24 Looseleaf Color Combinations, Customize Sidebars &amp; Workspace Presets">
          ${icon('palette', 12)} <span class="sb-ellipsis">${activePalette.name.replace(/^\d+\.\s*/, '')}</span>
        </button>
        <button class="aug-small-btn" id="sb-vault-btn" data-sb-priority="2" title="Unified Studio Vault: backup, restore and persistence status (${chordLabel('unifiedVault')})">
          ${icon('lock', 12)} <span id="sb-vault-status">${describeVaultSyncStatus()}</span>
        </button>
        <span class="qiqqa-status-item" id="sb-ocr-item" data-sb-priority="5" title="Background PDF/EPUB Text &amp; Local CPU OCR Queue">
          OCR/Text: <strong>${computeOcrStatusSummary()}</strong>
        </span>
        <span class="qiqqa-status-item" data-sb-priority="5" title="Local &amp; Intranet Sync-Point Watch Folders">
          Watch: <strong>${state.watchFolders.length} folder(s)</strong>
        </span>
        <button class="aug-small-btn" id="sb-touch-btn" data-sb-priority="4" title="Toggle Touchscreen &amp; Stylus Tablet Mode">
          ${icon('touch', 12)} ${state.touchMode ? 'Touch: ON' : 'Desktop'}
        </button>
        <button class="aug-small-btn" id="sb-dark-btn" data-sb-priority="2" title="Quick Toggle Daylight / Nocturnal Dark Theme">
          ${activePalette.scheme === 'dark' ? icon('sun', 12) : icon('moon', 12)}
        </button>
        <span id="status-toast" role="status" aria-live="polite" title="${state.toast}">
          ${state.toast}
        </span>
      </footer>
    </div>
  `);

  if (action && restoreAction) {
    document.getElementById('status-toast')?.prepend(action);
    if (actionFocused) action.focus({ preventScroll: true });
  }
  mountFocusStatus(document.getElementById('sb-focus')!, setToast,
    () => openResearchStudio('overview', { focus: true }), fitStatusBarByPriority);
  fitStatusBarByPriority();
  bindStatusBarResize();
  const hiddenPicker = document.getElementById('hidden-file-picker') as HTMLInputElement | null;
  hiddenPicker?.addEventListener('change', () => {
    if (hiddenPicker.files && hiddenPicker.files.length > 0) {
      void ingestBrowserFileObjects(hiddenPicker.files);
    }
  });
  document.getElementById('sb-version-btn')?.addEventListener('click', () => {
    openToolMdiTab('manual', 'The Qiqqa Manual', 'book');
  });
  document.getElementById('sb-atlas-btn')?.addEventListener('click', () => {
    openFeatureAtlasNow();
  });
  document.getElementById('sb-quicknote-btn')?.addEventListener('click', () => {
    openQuickCaptureNow();
  });
  document.getElementById('sb-cmdk-btn')?.addEventListener('click', () => {
    openUniversalCommandPaletteNow();
  });
  const modeBtn = document.getElementById('sb-toolbar-mode-btn');
  modeBtn?.addEventListener('click', () => openToolbarModeMenu(modeBtn, () => renderApp()));
  document.getElementById('sb-vault-btn')?.addEventListener('click', () => openUnifiedVaultNow());
  document.getElementById('sb-theme-btn')?.addEventListener('click', () => {
    openQuickAppearanceDrawerNow();
  });
  document.getElementById('sb-touch-btn')?.addEventListener('click', () => {
    state.touchMode = !state.touchMode;
    state.inkPenOnly = state.touchMode;
    renderApp();
  });
  document.getElementById('sb-dark-btn')?.addEventListener('click', () => {
    const cur = loadAppearanceSettings();
    cur.themeId = toggledThemeId(resolveActivePalette(cur));
    if (saveAppearanceSettings(cur)) refreshShellAppearance();
  });

  renderWorkspace();
}

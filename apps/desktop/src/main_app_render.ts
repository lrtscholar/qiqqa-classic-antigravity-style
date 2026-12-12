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
import { escapeHtml, persistQiqqaConfig, setToast, state } from './app_state';
import { icon } from './icons';
import { describeVaultSyncStatus } from './studio_vault';
import { chordLabel, loadUiCustomization, openToolbarModeMenu } from './ui_customization';
import { TOOLBAR_MODES } from './ui_customization_core';
import { applyAppearanceSettingsToDom, loadAppearanceSettings, oppositeSchemeTheme, saveAppearanceSettings } from './theme_and_layout';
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
  card.style.cssText =
    'margin:8px 10px 0;padding:10px 12px;border:1px solid var(--q-link);border-radius:6px;background:var(--q-verylight);color:var(--q-text);display:flex;gap:12px;align-items:center;flex-wrap:wrap;';
  setHtml(card, html`
    <div class="is-9405df2">
      <strong id="folio-first-run-h">Welcome. How much of the toolbar would you like to see?</strong>
      <div class="is-7528220">Novice Mode hides advanced buttons on the Library and Reader toolbars. You can switch any time in Configuration (Shift+F1).</div>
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

export function renderApp() {
  persistQiqqaConfigIfChosen();
  state.appearance = loadAppearanceSettings();
  const activePalette = applyAppearanceSettingsToDom(state.appearance);
  state.qConfig.darkMode = activePalette.scheme === 'dark';
  state.theme = activePalette.scheme === 'dark' ? 'dark' : 'qiqqa';
  document.documentElement.setAttribute('data-touch', String(state.touchMode));
  ensureReadingRulerElement();

  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <div class="qiqqa-main-window ${state.qConfig.hideToolbarCaptions ? 'qiqqa-hide-captions' : ''}">
      <input id="hidden-file-picker" type="file" accept=".pdf,.epub,.bib,.bibtex,.ris,.json,.nbib,.medline,.xml,.txt" multiple class="is-6b99de8" />

      <!-- Row 1: Classic Qiqqa DualTabbedLayout DockingManager (Home F1 + Libraries + Readers + Tools) -->
      <div class="dtl-root" id="dtl-root"></div>

      <!-- Row 2: Classic Qiqqa StatusBar.xaml & StatusBarItem boxes -->
      <footer class="qiqqa-statusbar">
        <span id="sb-focus" data-sb-priority="1"></span>
        <button class="aug-small-btn" id="sb-version-btn" data-sb-priority="1" title="Click for v2.0.1 Manual &amp; Guide, or Shift+F1 for Configuration">
          <strong>Qiqqa · Folio v2.0.1</strong>
        </button>
        <button class="aug-small-btn" id="sb-atlas-btn" data-sb-priority="3" title="Browse and launch every tool in Folio Studio">
          ${icon('sparkles', 12)} <strong>Feature guide</strong>
        </button>
        <button class="aug-small-btn" id="sb-quicknote-btn" data-sb-priority="4" title="Global Quick-Capture Research Scratchpad (${escapeHtml(chordLabel('quickCapture'))})">
          ${icon('plus', 12)} <strong data-chord-for="quickCapture">${escapeHtml(chordLabel('quickCapture'))}</strong>
        </button>
        <button class="aug-small-btn" id="sb-cmdk-btn" data-sb-priority="1" title="Universal Command, Option, Theme &amp; Paper Finder (${escapeHtml(chordLabel('palette'))})">
          ${icon('command', 12)} <strong data-chord-for="palette">${escapeHtml(chordLabel('palette'))}</strong>
        </button>
        <button class="aug-small-btn" id="sb-toolbar-mode-btn" data-sb-priority="3" aria-haspopup="menu" title="Toolbar density (${escapeHtml(chordLabel('cycleToolbarMode'))}): Streamlined · Standard · Full Expert">
          ${icon('ruler', 12)} ${escapeHtml(TOOLBAR_MODES.find((m) => m.id === loadUiCustomization().toolbarMode)?.label ?? 'Standard')}
        </button>
        <button class="aug-small-btn" id="sb-theme-btn" data-sb-priority="2" title="Theme: ${escapeHtml(activePalette.name)}. Switch 24 Looseleaf Color Combinations, Customize Sidebars &amp; Workspace Presets">
          ${icon('palette', 12)} <span class="sb-ellipsis">${escapeHtml(activePalette.name.replace(/^\d+\.\s*/, ''))}</span>
        </button>
        <button class="aug-small-btn" id="sb-vault-btn" data-sb-priority="2" title="Unified Studio Vault: backup, restore and persistence status (${escapeHtml(chordLabel('unifiedVault'))})">
          ${icon('lock', 12)} <span id="sb-vault-status">${escapeHtml(describeVaultSyncStatus())}</span>
        </button>
        <span class="qiqqa-status-item" id="sb-ocr-item" data-sb-priority="5" title="Background PDF/EPUB Text &amp; Local CPU OCR Queue">
          OCR/Text: <strong>${escapeHtml(computeOcrStatusSummary())}</strong>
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
        <span id="status-toast" role="status" aria-live="polite" title="${escapeHtml(state.toast)}">
          ${escapeHtml(state.toast)}
        </span>
      </footer>
    </div>
  `;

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
    const sibling = activePalette.id.startsWith('g-') ? oppositeSchemeTheme(activePalette) : undefined;
    if (sibling) {
      cur.themeId = sibling.id;
    } else if (activePalette.looseleafStyle) {
      cur.themeId = activePalette.scheme === 'dark' ? 'looseleaf' : 'll-night-library';
    } else {
      cur.themeId = activePalette.scheme === 'dark' ? 'qiqqa-blue' : 'dark-slate';
    }
    saveAppearanceSettings(cur);
    state.appearance = cur;
    renderApp();
  });

  renderWorkspace();
}

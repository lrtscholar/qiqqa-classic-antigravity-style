// Slide-over Quick Appearance, Sidebar & Workspace Preset drawer.

import { escapeHtml } from './html_util';
import { icon } from './icons';
import { resetAllSidebarLayouts, swapViewSidebars } from './sidebar_layouts';
import {
  type AppearanceSettings,
  applyAppearanceSettingsToDom,
  type CustomThemeColors,
  resolveActivePalette,
  saveAppearanceSettings,
} from './theme_appearance';
import {
  CURATED_THEMES,
  type LooseleafPenWeightId,
  type LooseleafRuleStyleId,
  type PdfPaperTintId,
  type ThemeCategoryLabel,
  type ThemeId,
  type UiDensityId,
  type UiFontFamilyId,
  type WorkspacePresetId,
} from './theme_palettes';

// ============================================================================
// 3. Slide-Over Quick Appearance, Sidebar & Workspace Preset Drawer
// ============================================================================

export function openQuickAppearanceDrawer(opts: {
  appearance: AppearanceSettings;
  isNovice: boolean;
  touchMode: boolean;
  onApplyAppearance: (next: AppearanceSettings) => void;
  onApplyPreset: (preset: WorkspacePresetId) => void;
  onToggleNovice: () => void;
  onToggleTouch: () => void;
  onOpenFullConfig: () => void;
  onRerender: () => void;
}) {
  const existing = document.getElementById('qiqqa-quick-appearance-drawer');
  if (existing) {
    existing.remove();
    return;
  }

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-quick-appearance-drawer';
  backdrop.className = 'q-drawer-backdrop';

  const renderDrawer = () => {
    const a = opts.appearance;
    const activePal = resolveActivePalette(a);
    const categories: ThemeCategoryLabel[] = [
      'Looseleaf Daylight & Studio (16)',
      'Looseleaf Nocturnal Desk (8)',
      'Classic & Daylight',
      'Parchment & Botanical',
      'Dark & Low-Light',
      'High-Contrast',
    ];

    backdrop.innerHTML = `
      <div class="q-appearance-drawer" role="dialog" aria-label="Themes, Sidebars &amp; Workspace Customization">
        <div class="q-drawer-header">
          <div style="display:flex;align-items:center;gap:7px;font-weight:700;font-size:13.5px;">
            ${icon('palette', 16)} Themes (24 Looseleaf + 16 Classic), Layout &amp; Preferences
          </div>
          <div style="display:flex;gap:5px;">
            <button class="aug-small-btn" id="qad-full-cfg" title="Open Full 10-Tab Qiqqa Configuration (Shift+F1)">All Settings</button>
            <button class="aug-small-btn" id="qad-close" aria-label="Close appearance drawer" title="Close appearance drawer">✕</button>
          </div>
        </div>

        <div class="q-drawer-body">
          <!-- Workspace Presets -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">1-Click Workspace Presets (Alt+1..4)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              ${(
                [
                  ['balanced', '1. Balanced Qiqqa', 'Classic 3-column layout'],
                  ['zen_reading', '2. Deep Reading Zen', 'Full-bleed PDF + Focus Ruler'],
                  ['synthesis_matrix', '3. Synthesis Studio', 'Library + Matrix comparison'],
                  ['drafting_split', '4. Manuscript Split', 'PDF Reader + Word .docx'],
                ] as const
              )
                .map(
                  ([id, title, sub]) => `
                  <button class="q-preset-card ${a.activePreset === id ? 'active' : ''}" data-qad-preset="${id}">
                    <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${title}</div>
                    <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${sub}</div>
                  </button>`
                )
                .join('')}
            </div>
          </div>

          <!-- 24 Looseleaf Matching Color Combinations + 16 Classic/Studio + Custom -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Primary Theme Switcher (Looseleaf Default ↔ Classic Qiqqa)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
              <button
                class="q-preset-card ${a.themeId === 'looseleaf' ? 'active' : ''}"
                data-qad-theme="looseleaf"
                id="qad-featured-looseleaf"
                style="text-align:left;"
              >
                <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">✎ Looseleaf (Default)</div>
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Hand-drawn paper, ink &amp; highlighter</div>
              </button>
              <button
                class="q-preset-card ${a.themeId === 'qiqqa-blue' ? 'active' : ''}"
                data-qad-theme="qiqqa-blue"
                id="qad-featured-qiqqa"
                style="text-align:left;"
              >
                <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">🏛 Classic Qiqqa Blue</div>
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Original WPF Powder Blue chrome</div>
              </button>
            </div>

            <!-- Looseleaf Stationer Customizer (Paper Rule, Pen Weight, Hand Corners) -->
            <div style="margin-bottom:10px;padding:8px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                <strong style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">✎ Looseleaf Stationer Customizer ${activePal.looseleafStyle ? '(Active)' : '(Select a Looseleaf palette)'}</strong>
                <label style="display:inline-flex;align-items:center;gap:5px;font-size:max(11px, calc(11px * var(--q-fs, 1)));cursor:pointer;">
                  <input type="checkbox" id="qad-ll-corners" ${a.llHandCorners !== false ? 'checked' : ''} />
                  <span>Hand-Cut Corners</span>
                </label>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
                <div>
                  <div style="color:var(--q-muted);margin-bottom:3px;font-weight:600;">Sidebar Paper Rule</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${(
                      [
                        ['ruled', 'Ruled'],
                        ['dots', 'Dot Grid'],
                        ['graph', 'Graph'],
                        ['plain', 'Plain'],
                      ] as const
                    )
                      .map(
                        ([id, lbl]) =>
                          `<button class="aug-small-btn ${(a.llRuleStyle || 'ruled') === id ? 'primary' : ''}" data-qad-ll-rule="${id}" style="padding:2px 6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${lbl}</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div>
                  <div style="color:var(--q-muted);margin-bottom:3px;font-weight:600;">Fountain-Pen Outline</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${(
                      [
                        ['fine', '0.35 Fine'],
                        ['fountain', '0.7 Fountain'],
                        ['bold', '1.1 Bold'],
                      ] as const
                    )
                      .map(
                        ([id, lbl]) =>
                          `<button class="aug-small-btn ${(a.llPenWeight || 'fountain') === id ? 'primary' : ''}" data-qad-ll-pen="${id}" style="padding:2px 6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${lbl}</button>`
                      )
                      .join('')}
                  </div>
                </div>
              </div>
            </div>

            <div class="q-drawer-sec-title">24 Looseleaf Matching Color Combinations + 16 Classic/Studio</div>
            ${categories
              .map(
                (cat) => `
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);margin:7px 0 4px 0;text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(cat)}</div>
                <div class="q-theme-swatch-grid">
                  ${CURATED_THEMES.filter((t) => t.category === cat)
                    .map(
                      (t) => `
                      <button
                        class="q-theme-card-btn ${a.themeId === t.id ? 'active' : ''}"
                        data-qad-theme="${t.id}"
                        title="${escapeHtml(t.name)}"
                      >
                        <span class="q-theme-mini-preview" style="background:${t.base};border-color:${t.veryverydark};">
                          <span style="background:${t.surface};color:${t.text};border-bottom:2px solid ${t.llMarker ?? t.link};">Aa</span>
                        </span>
                        <span class="q-theme-card-lbl">${escapeHtml(t.name)}</span>
                      </button>`
                    )
                    .join('')}
                </div>`
              )
              .join('')}

            <!-- Custom User Palette Builder -->
            <div style="margin-top:8px;padding:8px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;flex-wrap:wrap;">
                <strong style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Custom Theme Palette Builder</strong>
                <div style="display:inline-flex;align-items:center;gap:8px;">
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));cursor:pointer;">
                    <input type="checkbox" id="qad-c-llmode" ${a.customColors.looseleafMode !== false ? 'checked' : ''} />
                    <span>Looseleaf Skin</span>
                  </label>
                  <button class="aug-small-btn ${a.themeId === 'custom' ? 'primary' : ''}" id="qad-use-custom">Use Custom</button>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
                <label style="display:flex;flex-direction:column;gap:2px;">Desk/Chrome<input type="color" id="qad-c-base" value="${a.customColors.base}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
                <label style="display:flex;flex-direction:column;gap:2px;">Paper<input type="color" id="qad-c-surf" value="${a.customColors.surface}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
                <label style="display:flex;flex-direction:column;gap:2px;">Ink<input type="color" id="qad-c-text" value="${a.customColors.text}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
                <label style="display:flex;flex-direction:column;gap:2px;">Marker<input type="color" id="qad-c-acc" value="${a.customColors.accent}" style="width:100%;height:24px;padding:0;border:1px solid var(--q-veryverydark);" /></label>
              </div>
            </div>
          </div>

          <!-- Typography, Scale & Density -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Typography, UI Density &amp; Scale</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
              <label style="font-size:max(11px, calc(11px * var(--q-fs, 1)));display:flex;flex-direction:column;gap:3px;min-width:0;">
                <span>Interface Font</span>
                <select id="qad-font" style="width:100%;min-width:0;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);">
                  <option value="system" ${a.uiFontFamily === 'system' ? 'selected' : ''}>Theme Default (Auto)</option>
                  <option value="looseleaf" ${a.uiFontFamily === 'looseleaf' ? 'selected' : ''}>Looseleaf Hand (Kevin Sans)</option>
                  <option value="humanist" ${a.uiFontFamily === 'humanist' ? 'selected' : ''}>Clean System / Humanist Sans</option>
                  <option value="serif" ${a.uiFontFamily === 'serif' ? 'selected' : ''}>Editorial Serif (Georgia/Charter)</option>
                  <option value="mono" ${a.uiFontFamily === 'mono' ? 'selected' : ''}>Technical Mono</option>
                  <option value="dyslexic" ${a.uiFontFamily === 'dyslexic' ? 'selected' : ''}>High-Legibility Wide</option>
                </select>
              </label>
              <label style="font-size:max(11px, calc(11px * var(--q-fs, 1)));display:flex;flex-direction:column;gap:3px;">
                <span>Text &amp; Control Scale (${a.uiScalePct}%)</span>
                <select id="qad-scale" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);">
                  ${[90, 100, 110, 125, 140, 150]
                    .map((p) => `<option value="${p}" ${a.uiScalePct === p ? 'selected' : ''}>${p}%</option>`)
                    .join('')}
                </select>
              </label>
            </div>
            <div style="display:flex;gap:5px;">
              ${(['compact', 'comfortable', 'spacious'] as UiDensityId[])
                .map(
                  (d) =>
                    `<button class="aug-small-btn ${a.uiDensity === d ? 'primary' : ''}" data-qad-density="${d}" style="flex:1;text-transform:capitalize;">${d}</button>`
                )
                .join('')}
            </div>
          </div>

          <!-- PDF Paper Tint & Reading Aids -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">PDF / EPUB Paper Comfort &amp; Reading Aids</div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
              ${(
                [
                  ['white', 'Crisp White', '#ffffff'],
                  ['cream', 'Warm Cream', '#fbf6e8'],
                  ['sepia', 'Archival Sepia', '#f1e4c8'],
                  ['sage', 'Eye-Care Sage', '#e5f1e7'],
                  ['mist', 'Nordic Mist', '#e8eef6'],
                  ['oled_dim', 'Night Amber', '#dfd0b4'],
                  ['dark_invert', 'Night Invert', '#18181b'],
                ] as const
              )
                .map(
                  ([id, lbl, hex]) => `
                  <button class="aug-small-btn ${a.pdfPaperTint === id ? 'primary' : ''}" data-qad-tint="${id}" style="display:inline-flex;align-items:center;gap:5px;">
                    <span style="width:11px;height:11px;border-radius:2px;background:${hex};border:1px solid #64748b;display:inline-block;"></span>${lbl}
                  </button>`
                )
                .join('')}
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
                <input type="checkbox" id="qad-ruler" ${a.readingRulerEnabled ? 'checked' : ''} />
                <span><strong>Sioyek Focus Reading Ruler</strong> (highlights active line on PDF pages)</span>
              </label>
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
                <input type="checkbox" id="qad-minimap" ${a.minimapEnabled ? 'checked' : ''} />
                <span><strong>Scrollbar Annotation Minimap</strong> (shows colour ticks along PDF edge)</span>
              </label>
            </div>
          </div>

          <!-- Sidebar Reshaping & Ergonomics -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Sidebars, Touch &amp; Toolbar Mode</div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
              <button class="aug-small-btn" id="qad-swap-lib">⇄ Swap Library Sidebars</button>
              <button class="aug-small-btn" id="qad-swap-rdr">⇄ Swap Reader Sidebars</button>
              <button class="aug-small-btn" id="qad-reset-sb">↺ Reset All Sidebar Widths &amp; Docks</button>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="qad-expert" ${!opts.isNovice ? 'checked' : ''} />
                <span>Expert Mode (Show all advanced Qiqqa tools)</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="qad-touch" ${opts.touchMode ? 'checked' : ''} />
                <span>Touch &amp; Stylus Wider Splitters</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    `;

    const commit = (patch: Partial<AppearanceSettings>) => {
      const next: AppearanceSettings = { ...opts.appearance, ...patch };
      opts.appearance = next;
      saveAppearanceSettings(next);
      applyAppearanceSettingsToDom(next);
      opts.onApplyAppearance(next);
      renderDrawer();
    };

    backdrop.querySelector('#qad-close')?.addEventListener('click', closeDrawer);
    backdrop.querySelector('#qad-full-cfg')?.addEventListener('click', () => {
      closeDrawer();
      opts.onOpenFullConfig();
    });
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = b.dataset.qadPreset as WorkspacePresetId;
        opts.onApplyPreset(p);
        renderDrawer();
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-theme]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ themeId: b.dataset.qadTheme as ThemeId });
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-ll-rule]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ llRuleStyle: b.dataset.qadLlRule as LooseleafRuleStyleId });
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-ll-pen]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ llPenWeight: b.dataset.qadLlPen as LooseleafPenWeightId });
      })
    );
    backdrop.querySelector<HTMLInputElement>('#qad-ll-corners')?.addEventListener('change', (e) => {
      commit({ llHandCorners: (e.target as HTMLInputElement).checked });
    });
    backdrop.querySelector('#qad-use-custom')?.addEventListener('click', () => {
      commit({ themeId: 'custom' });
    });
    backdrop.querySelector<HTMLInputElement>('#qad-c-llmode')?.addEventListener('change', (e) => {
      commit({
        themeId: 'custom',
        customColors: {
          ...opts.appearance.customColors,
          looseleafMode: (e.target as HTMLInputElement).checked,
        },
      });
    });
    const bindCustomColor = (sel: string, key: 'base' | 'surface' | 'text' | 'accent') => {
      backdrop.querySelector<HTMLInputElement>(sel)?.addEventListener('input', (e) => {
        const nextCustom: CustomThemeColors = {
          ...opts.appearance.customColors,
          [key]: (e.target as HTMLInputElement).value,
        };
        const next: AppearanceSettings = {
          ...opts.appearance,
          themeId: 'custom',
          customColors: nextCustom,
        };
        opts.appearance = next;
        saveAppearanceSettings(next);
        applyAppearanceSettingsToDom(next);
        opts.onApplyAppearance(next);
      });
    };
    bindCustomColor('#qad-c-base', 'base');
    bindCustomColor('#qad-c-surf', 'surface');
    bindCustomColor('#qad-c-text', 'text');
    bindCustomColor('#qad-c-acc', 'accent');

    backdrop.querySelector<HTMLSelectElement>('#qad-font')?.addEventListener('change', (e) => {
      commit({ uiFontFamily: (e.target as HTMLSelectElement).value as UiFontFamilyId });
    });
    backdrop.querySelector<HTMLSelectElement>('#qad-scale')?.addEventListener('change', (e) => {
      commit({ uiScalePct: Number((e.target as HTMLSelectElement).value) || 100 });
    });
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-density]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ uiDensity: b.dataset.qadDensity as UiDensityId });
      })
    );
    backdrop.querySelectorAll<HTMLButtonElement>('[data-qad-tint]').forEach((b) =>
      b.addEventListener('click', () => {
        commit({ pdfPaperTint: b.dataset.qadTint as PdfPaperTintId });
      })
    );
    backdrop.querySelector<HTMLInputElement>('#qad-ruler')?.addEventListener('change', (e) => {
      commit({ readingRulerEnabled: (e.target as HTMLInputElement).checked });
    });
    backdrop.querySelector<HTMLInputElement>('#qad-minimap')?.addEventListener('change', (e) => {
      commit({ minimapEnabled: (e.target as HTMLInputElement).checked });
    });
    backdrop.querySelector('#qad-swap-lib')?.addEventListener('click', () => {
      swapViewSidebars('library');
      opts.onRerender();
    });
    backdrop.querySelector('#qad-swap-rdr')?.addEventListener('click', () => {
      swapViewSidebars('reader');
      opts.onRerender();
    });
    backdrop.querySelector('#qad-reset-sb')?.addEventListener('click', () => {
      resetAllSidebarLayouts();
      opts.onRerender();
    });
    backdrop.querySelector('#qad-expert')?.addEventListener('change', () => {
      opts.onToggleNovice();
      renderDrawer();
    });
    backdrop.querySelector('#qad-touch')?.addEventListener('change', () => {
      opts.onToggleTouch();
      renderDrawer();
    });
  };

  const closeDrawer = () => {
    window.removeEventListener('keydown', onEscDrawer, true);
    backdrop.remove();
  };
  const onEscDrawer = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeDrawer();
    }
  };
  window.addEventListener('keydown', onEscDrawer, true);

  renderDrawer();
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeDrawer();
  });
  document.body.appendChild(backdrop);
}

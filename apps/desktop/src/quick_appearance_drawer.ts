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
          <div class="is-d34e57f">
            ${icon('palette', 16)} Themes (24 Looseleaf + 16 Classic), Layout &amp; Preferences
          </div>
          <div class="is-31a824a">
            <button class="aug-small-btn" id="qad-full-cfg" title="Open Full 10-Tab Qiqqa Configuration (Shift+F1)">All Settings</button>
            <button class="aug-small-btn" id="qad-close" aria-label="Close appearance drawer" title="Close appearance drawer">✕</button>
          </div>
        </div>

        <div class="q-drawer-body">
          <!-- Workspace Presets -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">1-Click Workspace Presets (Alt+1..4)</div>
            <div class="is-489324a">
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
                    <div class="is-f7979e6">${title}</div>
                    <div class="is-bffffa7">${sub}</div>
                  </button>`
                )
                .join('')}
            </div>
          </div>

          <!-- 24 Looseleaf Matching Color Combinations + 16 Classic/Studio + Custom -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Primary Theme Switcher (Looseleaf Default ↔ Classic Qiqqa)</div>
            <div class="is-247fc4f">
              <button
                class="is-6be0d8b q-preset-card ${a.themeId === 'looseleaf' ? 'active' : ''}"
                data-qad-theme="looseleaf"
                id="qad-featured-looseleaf"
               
              >
                <div class="is-f7979e6">✎ Looseleaf (Default)</div>
                <div class="is-bffffa7">Hand-drawn paper, ink &amp; highlighter</div>
              </button>
              <button
                class="is-6be0d8b q-preset-card ${a.themeId === 'qiqqa-blue' ? 'active' : ''}"
                data-qad-theme="qiqqa-blue"
                id="qad-featured-qiqqa"
               
              >
                <div class="is-f7979e6">🏛 Classic Qiqqa Blue</div>
                <div class="is-bffffa7">Original WPF Powder Blue chrome</div>
              </button>
            </div>

            <!-- Looseleaf Stationer Customizer (Paper Rule, Pen Weight, Hand Corners) -->
            <div class="is-8c509a2">
              <div class="is-50c1f5a">
                <strong class="is-f1974a4">✎ Looseleaf Stationer Customizer ${activePal.looseleafStyle ? '(Active)' : '(Select a Looseleaf palette)'}</strong>
                <label class="is-17d0e15">
                  <input type="checkbox" id="qad-ll-corners" ${a.llHandCorners !== false ? 'checked' : ''} />
                  <span>Hand-Cut Corners</span>
                </label>
              </div>
              <div class="is-3be0ce5">
                <div>
                  <div class="is-a86e1d2">Sidebar Paper Rule</div>
                  <div class="is-d185606">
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
                          `<button class="is-54dd95f aug-small-btn ${(a.llRuleStyle || 'ruled') === id ? 'primary' : ''}" data-qad-ll-rule="${id}">${lbl}</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div>
                  <div class="is-a86e1d2">Fountain-Pen Outline</div>
                  <div class="is-d185606">
                    ${(
                      [
                        ['fine', '0.35 Fine'],
                        ['fountain', '0.7 Fountain'],
                        ['bold', '1.1 Bold'],
                      ] as const
                    )
                      .map(
                        ([id, lbl]) =>
                          `<button class="is-54dd95f aug-small-btn ${(a.llPenWeight || 'fountain') === id ? 'primary' : ''}" data-qad-ll-pen="${id}">${lbl}</button>`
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
                <div class="is-3a9c9e8">${escapeHtml(cat)}</div>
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
            <div class="is-3f8c66b">
              <div class="is-ec03bff">
                <strong class="is-f1974a4">Custom Theme Palette Builder</strong>
                <div class="is-48a19c8">
                  <label class="is-d567b71">
                    <input type="checkbox" id="qad-c-llmode" ${a.customColors.looseleafMode !== false ? 'checked' : ''} />
                    <span>Looseleaf Skin</span>
                  </label>
                  <button class="aug-small-btn ${a.themeId === 'custom' ? 'primary' : ''}" id="qad-use-custom">Use Custom</button>
                </div>
              </div>
              <div class="is-4ddfa77">
                <label class="is-1f53cf1">Desk/Chrome<input type="color" id="qad-c-base" value="${a.customColors.base}" class="is-68ac279" /></label>
                <label class="is-1f53cf1">Paper<input type="color" id="qad-c-surf" value="${a.customColors.surface}" class="is-68ac279" /></label>
                <label class="is-1f53cf1">Ink<input type="color" id="qad-c-text" value="${a.customColors.text}" class="is-68ac279" /></label>
                <label class="is-1f53cf1">Marker<input type="color" id="qad-c-acc" value="${a.customColors.accent}" class="is-68ac279" /></label>
              </div>
            </div>
          </div>

          <!-- Typography, Scale & Density -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Typography, UI Density &amp; Scale</div>
            <div class="is-2a51d0f">
              <label class="is-5f8bac5">
                <span>Interface Font</span>
                <select id="qad-font" class="is-b72d990">
                  <option value="system" ${a.uiFontFamily === 'system' ? 'selected' : ''}>Theme Default (Auto)</option>
                  <option value="looseleaf" ${a.uiFontFamily === 'looseleaf' ? 'selected' : ''}>Looseleaf Hand (Kevin Sans)</option>
                  <option value="humanist" ${a.uiFontFamily === 'humanist' ? 'selected' : ''}>Clean System / Humanist Sans</option>
                  <option value="serif" ${a.uiFontFamily === 'serif' ? 'selected' : ''}>Editorial Serif (Georgia/Charter)</option>
                  <option value="mono" ${a.uiFontFamily === 'mono' ? 'selected' : ''}>Technical Mono</option>
                  <option value="dyslexic" ${a.uiFontFamily === 'dyslexic' ? 'selected' : ''}>High-Legibility Wide</option>
                </select>
              </label>
              <label class="is-917ce7e">
                <span>Text &amp; Control Scale (${a.uiScalePct}%)</span>
                <select id="qad-scale" class="is-e253bfa">
                  ${[90, 100, 110, 125, 140, 150]
                    .map((p) => `<option value="${p}" ${a.uiScalePct === p ? 'selected' : ''}>${p}%</option>`)
                    .join('')}
                </select>
              </label>
            </div>
            <div class="is-31a824a">
              ${(['compact', 'comfortable', 'spacious'] as UiDensityId[])
                .map(
                  (d) =>
                    `<button class="is-245e06d aug-small-btn ${a.uiDensity === d ? 'primary' : ''}" data-qad-density="${d}">${d}</button>`
                )
                .join('')}
            </div>
          </div>

          <!-- PDF Paper Tint & Reading Aids -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">PDF / EPUB Paper Comfort &amp; Reading Aids</div>
            <div class="is-a6f47a8">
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
                  <button class="is-f2f12e0 aug-small-btn ${a.pdfPaperTint === id ? 'primary' : ''}" data-qad-tint="${id}">
                    <span style="width:11px;height:11px;border-radius:2px;background:${hex};border:1px solid #64748b;display:inline-block;"></span>${lbl}
                  </button>`
                )
                .join('')}
            </div>
            <div class="is-ed4af9b">
              <label class="is-f4ae19c">
                <input type="checkbox" id="qad-ruler" ${a.readingRulerEnabled ? 'checked' : ''} />
                <span><strong>Sioyek Focus Reading Ruler</strong> (highlights active line on PDF pages)</span>
              </label>
              <label class="is-f4ae19c">
                <input type="checkbox" id="qad-minimap" ${a.minimapEnabled ? 'checked' : ''} />
                <span><strong>Scrollbar Annotation Minimap</strong> (shows colour ticks along PDF edge)</span>
              </label>
            </div>
          </div>

          <!-- Sidebar Reshaping & Ergonomics -->
          <div class="q-drawer-section">
            <div class="q-drawer-sec-title">Sidebars, Touch &amp; Toolbar Mode</div>
            <div class="is-a6f47a8">
              <button class="aug-small-btn" id="qad-swap-lib">⇄ Swap Library Sidebars</button>
              <button class="aug-small-btn" id="qad-swap-rdr">⇄ Swap Reader Sidebars</button>
              <button class="aug-small-btn" id="qad-reset-sb">↺ Reset All Sidebar Widths &amp; Docks</button>
            </div>
            <div class="is-5fdc693">
              <label class="is-896e5ae">
                <input type="checkbox" id="qad-expert" ${!opts.isNovice ? 'checked' : ''} />
                <span>Expert Mode (Show all advanced Qiqqa tools)</span>
              </label>
              <label class="is-896e5ae">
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

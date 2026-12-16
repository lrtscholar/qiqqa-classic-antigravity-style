// Clean-sheet port of Classic Qiqqa Configuration (`ConfigurationControl.xaml`, Shift+F1 — all 9 Classic sections + CPU Model Packs & Daemons).

import { renderBookmarkletHelp } from './web_capture';
import { type WatchFolderItem } from './bridge';
import { renderDeepOcrConfigHtml, wireDeepOcrConfig } from './deep_ocr_settings_ui';
import { icon } from './icons';
import { html, setHtml } from './html_util';
import { findTheme, toggledThemeId } from './theme_gallery';
import { bindThemeGallery, renderThemeGallery, type ThemeGalleryState } from './theme_picker';
import { escapeHtml } from './qiqqa_widgets';
import { describeProxyRule, plainPrefixFor, type ProxyRule } from './connector_proxies';
import { DEFAULT_MODEL_PACK_URLS, type ModelPackRow } from './settings';
import {
  applyAppearanceSettingsToDom,
  loadAppearanceSettings,
  resetAllSidebarLayouts,
  resolveActivePalette,
  saveAppearanceSettings,
  type ThemeId,
} from './theme_and_layout';
import { LIBRARY_LAYOUTS, loadZoteroLayoutPrefs, type LibraryLayoutId } from './zotero_layout_core';

/** Theme Gallery search, filter and open families, kept while the configuration screen re-renders. */
const cfgGalleryState: ThemeGalleryState = { query: '', scheme: 'all', openGroups: new Set<string>() };

// ============================================================================
// 6. QIQQA CONFIGURATION (`ConfigurationControl.xaml`, Shift+F1)
// ============================================================================

export type QiqqaThemeSwatch =
  | 'blue'
  | 'silver'
  | 'rose'
  | 'sage'
  | 'sand'
  | 'mint'
  | 'lavender';

export interface QiqqaConfigurationState {
  isNovice: boolean;
  hideToolbarCaptions: boolean;
  qtheme: QiqqaThemeSwatch;
  darkMode: boolean;
  smartDarkInvert: boolean;
  autoParsePdfOnImport: boolean;
  autoRunAutoTags: boolean;
  ocrPaused: boolean;
  ezProxyPrefix: string;
  restoreTabsOnStartup: boolean;
  collapsedSections: Record<string, boolean>;
}

export function createDefaultQiqqaConfigState(): QiqqaConfigurationState {
  return {
    isNovice: false,
    hideToolbarCaptions: false,
    qtheme: 'blue',
    darkMode: false,
    smartDarkInvert: true,
    autoParsePdfOnImport: true,
    autoRunAutoTags: true,
    ocrPaused: false,
    ezProxyPrefix: '',
    restoreTabsOnStartup: true,
    collapsedSections: {},
  };
}

export interface QiqqaConfigurationCtx {
  cfg: QiqqaConfigurationState;
  touchMode: boolean;
  activeLibraryId: string;
  docsCount: number;
  modelPacks: ModelPackRow[];
  watchFolders: WatchFolderItem[];
  lastSyncInfo: string;
  daemonStatus: { browserCapture: string; lanListener: string };
  /** Connector token and options; null in the browser preview, where no connector runs. */
  connector: { token: string; allowZoteroConnector: boolean } | null;
  /** Library proxies the browser extension learned (connector_proxies.ts). */
  learnedProxies: ProxyRule[];

  onRerender: () => void;
  onApplyAppearance: () => void;
  onChangePalette: () => void;
  onToggleTouchMode: () => void;
  onResetDismissedBanners: () => void;

  // Troubleshooting & Daemons
  onImportQiqqa: () => void;
  onImportZotero: () => void;
  onMigrateQiqqaDocx: () => void;
  onRefreshExpedition: () => void;
  onAddWatchFolder: () => void;
  onScanWatchFolders: () => void;
  onRunCloudSync: () => void;
  onStartLanListener: () => void;
  onStopLanListener: () => void;
  onSyncLanPeer: (peerAddr: string, pairingCode: string) => void;
  onTestBrowserCapture: () => void;
  onCopyConnectorToken: () => void;
  onRegenerateConnectorToken: () => void;
  onSetAllowZoteroConnector: (allow: boolean) => void;
  /** Uses learned proxy `index` as the prefix for DOI links. */
  onUseProxyForDoi: (index: number) => void;
  onPingAnkiConnect: () => void;
  onRefreshModelPacks: () => void;
  onDownloadModelPack: (packId: string, url: string) => void;
  onUninstallModelPack: (packId: string) => void;
  onOpenAppearanceDrawer?: () => void;
  /** Folio's library layout or the Zotero-familiar one. */
  onSetLibraryLayout?: (id: LibraryLayoutId) => void;
  onToast: (msg: string) => void;
  /** Mounts the Citing and writing settings (style manager, Quick Copy, auto-export). */
  onMountCiteSettings?: (host: HTMLElement) => void;
  /** Mounts the Files and attachments settings (file names, linked files, full-text resolvers). */
  onMountFilesSettings?: (host: HTMLElement) => void;
  onMountIntegrationSettings?: (host: HTMLElement) => void;
}

// These headings are the same anchor targets whether the pane is a wide
// desktop sheet or a narrow split. No duplicate tab panels or hidden form copies.
const sectionNames: Record<string, string> = {
  novice: 'Toolbars & touch', appearance: 'Appearance', premium: 'Classic tools',
  metadata: 'Metadata & OCR', network: 'Capture & proxy', startup: 'Startup',
  system: 'Storage & vault', sync: 'Sync', troubleshooting: 'Import & repair',
  models: 'Local models', citing: 'Citing & writing', integrations: 'Search & feeds',
  files: 'Attachments',
};
const restoreSection = new WeakMap<QiqqaConfigurationState, string>();

function wireSettingsIndex(container: HTMLElement, ctx: QiqqaConfigurationCtx) {
  const scroll = container.querySelector<HTMLElement>('.cfg-scroll')!;
  const index = scroll.querySelector<HTMLElement>('.cfg-index')!;
  const headers = Array.from(scroll.querySelectorAll<HTMLButtonElement>('[data-cfg-sec]'));
  const sections = headers.map(h => h.dataset.cfgSec!);
  setHtml(index, html`
    <div class="cfg-index-pad">
      <div class="cfg-index-title">${icon('settings', 17)} Configuration</div>
      <div class="cfg-index-links">
        ${sections.map(id => html`<button type="button" data-cfg-jump="${id}">${sectionNames[id] ?? id}</button>`)}
      </div>
    </div>
    <label class="cfg-index-picker">
      ${icon('settings', 16)} Go to
      <select aria-label="Go to settings section">
        ${sections.map(id => html`<option value="${id}">${sectionNames[id] ?? id}</option>`)}
      </select>
    </label>
  `);

  const links = Array.from(index.querySelectorAll<HTMLButtonElement>('[data-cfg-jump]'));
  const picker = index.querySelector<HTMLSelectElement>('select')!;
  let active = -1;
  const mark = (i: number) => {
    if (i < 0 || i === active) return;
    links[active]?.removeAttribute('aria-current');
    links[i].setAttribute('aria-current', 'location');
    picker.selectedIndex = i;
    active = i;
    const list = links[i].parentElement!;
    if (list.clientHeight && list.scrollHeight > list.clientHeight) {
      const top = links[i].offsetTop;
      const bottom = top + links[i].offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
  };

  const jump = (i: number) => {
    const header = headers[i];
    if (!header) return;
    if (header.getAttribute('aria-expanded') === 'false') {
      header.click();
      return;
    }
    header.focus({ preventScroll: true });
    header.scrollIntoView({ block: 'start', inline: 'nearest' });
    mark(i);
  };
  links.forEach((b, i) => b.addEventListener('click', () => jump(i)));
  picker.addEventListener('change', () => jump(picker.selectedIndex));

  headers.forEach((btn, i) => {
    btn.setAttribute('aria-expanded', String(!ctx.cfg.collapsedSections[sections[i]]));
    btn.addEventListener('click', () => {
      const id = sections[i];
      ctx.cfg.collapsedSections[id] = !ctx.cfg.collapsedSections[id];
      // Collapsed sections are deliberately left unmounted, so a jump to
      // one goes through the existing render path and its usual setup.
      restoreSection.set(ctx.cfg, id);
      ctx.onRerender();
    });
  });

  let updating = false;
  const trackSection = () => {
    if (updating) return;
    updating = true;
    requestAnimationFrame(() => {
      updating = false;
      if (!scroll.isConnected) return;
      const top = scroll.getBoundingClientRect().top;
      const anchor = top + Math.min(98, scroll.clientHeight / 3);
      const focus = headers.indexOf(document.activeElement as HTMLButtonElement);
      if (focus >= 0 && headers[focus].getBoundingClientRect().top >= top &&
          headers[focus].getBoundingClientRect().bottom <= top + scroll.clientHeight) {
        mark(focus);
        return;
      }
      let i = 0;
      while (i + 1 < headers.length && headers[i + 1].getBoundingClientRect().top <= anchor) i++;
      mark(i);
    });
  };
  scroll.addEventListener('scroll', trackSection, { passive: true });
  const restore = restoreSection.get(ctx.cfg);
  restoreSection.delete(ctx.cfg);
  if (restore) {
    const i = sections.indexOf(restore);
    const btn = headers[i];
    if (btn) {
      btn.focus({ preventScroll: true });
      btn.scrollIntoView({ block: 'start', inline: 'nearest' });
      mark(i);
    }
  } else {
    trackSection();
  }
}

export function renderQiqqaConfigurationView(container: HTMLElement, ctx: QiqqaConfigurationCtx) {
  const c = ctx.cfg;
  const appSettings = loadAppearanceSettings();

  const section = (id: string, title: string, bodyHtml: string) => {
    const collapsed = Boolean(c.collapsedSections[id]);
    return `
      <div class="infobar-item cfg-section">
        <button class="infobar-header" data-cfg-sec="${escapeHtml(id)}">
          <span>${escapeHtml(title)}</span>
          <span aria-hidden="true">${collapsed ? '▸' : '▾'}</span>
        </button>
        ${collapsed ? '' : `<div class="infobar-body">${bodyHtml}</div>`}
      </div>`;
  };

  container.innerHTML = `
    <div class="cfg-scroll">
      <div class="cfg-workspace">
        <nav class="cfg-index" aria-label="Configuration sections"></nav>
        <div class="cfg-sheet">
          <div class="cfg-heading">
            <div class="cfg-title">
              <h1>Qiqqa Configuration <span>(Shift+F1)</span></h1>
              <div>Set up your workspace, library and research tools.</div>
            </div>
            <span class="cfg-version">v2.1.0 · Sync and online lookups are optional.</span>
          </div>

        ${section(
          'novice',
          '1. Novice or expert mode, and touchscreen mode',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <label><input type="checkbox" id="cfg-novice" ${c.isNovice ? 'checked' : ''} /> <strong>Use Novice Mode</strong> (hide advanced expert buttons on Library &amp; Reader toolbars)</label>
            <label><input type="checkbox" id="cfg-hide-cap" ${c.hideToolbarCaptions ? 'checked' : ''} /> <strong>Hide toolbar button captions</strong> (icon-only toolbars leave more room for documents)</label>
            <label><input type="checkbox" id="cfg-touch" ${ctx.touchMode ? 'checked' : ''} /> <strong>Touchscreen &amp; Stylus Tablet Mode</strong> (wider splitters, larger buttons, ignores palm touches while inking)</label>
          </div>`
        )}

        ${section(
          'appearance',
          '2. Appearance and themes',
          `
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <div class="cfg-gallery-title">Choose a theme</div>
              <div class="cfg-theme-actions">
                <button class="aug-small-btn primary" id="cfg-open-theme-drawer">${icon('palette', 13)} Theme &amp; Sidebar Studio</button>
                <button class="aug-small-btn" id="cfg-reset-sidebars" title="Reset every sidebar to its default size and position">↺ Reset sidebars</button>
              </div>
            </div>
            ${renderThemeGallery({ activeId: appSettings.themeId, dataAttr: 'cfg-theme-id', ...cfgGalleryState })}
            <div style="display:flex;gap:16px;margin-top:2px;flex-wrap:wrap;">
              <label><input type="checkbox" id="cfg-dark" ${resolveActivePalette(appSettings).scheme === 'dark' ? 'checked' : ''} /> <strong>Dark mode</strong></label>
              <label><input type="checkbox" id="cfg-invert" ${c.smartDarkInvert ? 'checked' : ''} /> Smart dark-mode ink &amp; paper inversion</label>
            </div>
            <fieldset class="cfg-layout" id="cfg-layout">
              <legend>Library layout</legend>
              ${LIBRARY_LAYOUTS.map((l) => `<label class="cfg-layout-opt"><input type="radio" name="cfg-layout" value="${l.id}" ${loadZoteroLayoutPrefs().layout === l.id ? 'checked' : ''} /> <strong>${escapeHtml(l.label)}</strong> <span class="cfg-layout-desc">${escapeHtml(l.description)}</span></label>`).join('')}
            </fieldset>
          </div>`
        )}

        ${section(
          'premium',
          '3. Former Qiqqa Premium features (included)',
          `
          <div style="font-size:12px;color:var(--q-muted);line-height:1.5;">
            Features that needed Qiqqa Premium in the original app (<strong>LAN sync</strong>, <strong>shared-folder sync</strong>, <strong>Expedition theme swatches</strong>, <strong>InCite for Word and Typst</strong>, and <strong>any number of local libraries</strong>) are included here. Folio Studio is licensed <code>MIT OR Apache-2.0</code> and needs no account; it sends no telemetry.
          </div>`
        )}

        ${section(
          'metadata',
          '4. Metadata lookup, AutoTags and OCR',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <label><input type="checkbox" id="cfg-autoparse" ${c.autoParsePdfOnImport ? 'checked' : ''} /> Automatically extract PDF title, authors &amp; DOI on ingestion</label>
            <label><input type="checkbox" id="cfg-autotags" ${c.autoRunAutoTags ? 'checked' : ''} /> Automatically refresh RAKE/TF-IDF AutoTags when new papers arrive</label>
            <label><input type="checkbox" id="cfg-ocrpause" ${c.ocrPaused ? 'checked' : ''} /> Pause background OCR &amp; text extraction queue</label>
            ${renderDeepOcrConfigHtml()}
          </div>`
        )}

        ${section(
          'network',
          '5. Network, university proxy and browser capture',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="bibtex-grid-row" style="grid-template-columns:180px 1fr;">
              <label>University EZProxy Prefix:</label>
              <input id="cfg-ezproxy" aria-label="University proxy prefix" type="text" value="${escapeHtml(c.ezProxyPrefix)}" placeholder="https://ezproxy.university.edu/login?url=" />
            </div>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">
              Browser capture connector: <strong>${escapeHtml(ctx.daemonStatus.browserCapture)}</strong>
              ${ctx.connector ? '<button class="aug-small-btn" id="cfg-test-cap" style="margin-left:8px;">Check connector</button>' : ''}
            </div>
            ${
              ctx.connector
                ? `<div style="display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 30%,transparent);border-radius:4px;">
              <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                The Folio browser extension saves a page only when it sends this token. Paste it once into the extension (click its icon, then <em>Connector token</em>). Websites and other programs without the token cannot add items.
              </div>
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <label for="cfg-conn-token" style="font-weight:600;">Connector token</label>
                <input id="cfg-conn-token" type="text" readonly value="${escapeHtml(ctx.connector.token)}" style="font-family:var(--font-mono, monospace);width:26ch;max-width:100%;padding:3px 6px;border:1px solid var(--q-veryverydark);background:var(--q-surface);color:var(--q-text);" />
                <button class="aug-small-btn" id="cfg-conn-copy">Copy</button>
                <button class="aug-small-btn" id="cfg-conn-new" title="Replace the token. Extensions that hold the old token stop saving until you paste the new one.">New token</button>
              </div>
              <label style="display:flex;gap:6px;align-items:center;">
                <input type="checkbox" id="cfg-conn-zotero" ${ctx.connector.allowZoteroConnector ? 'checked' : ''} />
                Also accept the Zotero Connector (it cannot send a token, so any local program that claims to be it can save)
              </label>
              <div class="cfg-learned-proxies" role="group" aria-label="Library proxies learned by the browser extension">
                <strong>Library proxies learned by the browser extension</strong>
                ${
                  ctx.learnedProxies.length
                    ? ctx.learnedProxies
                        .map((r, i) => {
                          const prefix = plainPrefixFor(r);
                          const inUse = !!prefix && c.ezProxyPrefix === prefix;
                          const action = prefix
                            ? `<button class="aug-small-btn" data-proxy-use="${i}" ${inUse ? 'disabled' : ''}>${inUse ? 'Used for DOI links' : 'Use for DOI links'}</button>`
                            : '<span>(OpenAthens: not used for DOI links)</span>';
                          return `<div>${escapeHtml(describeProxyRule(r))} ${action}</div>`;
                        })
                        .join('')
                    : '<div>None yet. In the extension, open Settings and tick <em>Learn my library proxy</em>, then open an article through your library.</div>'
                }
              </div>
            </div>`
                : '<div id="cfg-web-capture"></div>'
            }
          </div>`
        )}

        ${section(
          'startup',
          '6. Startup, shutdown and notices',
          `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label><input type="checkbox" id="cfg-restore" ${c.restoreTabsOnStartup ? 'checked' : ''} /> Restore open DualTabbedLayout panes on startup</label>
            <button class="aug-small-btn" id="cfg-reset-banners">Reset Dismissed Catalog &amp; Tutorial Banners</button>
          </div>`
        )}

        ${section(
          'system',
          '7. Storage, vault and watch folders',
          `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Active Library ID: <code>${escapeHtml(ctx.activeLibraryId)}</code> · Indexed Documents: <strong>${ctx.docsCount}</strong> · Storage: Portable SQLite WAL + BLAKE3 CAS + Tantivy BM25F</div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>Local Watch Folders (${ctx.watchFolders.length}):</strong>
              <span style="display:inline-flex;gap:6px;">
                <button class="aug-small-btn primary" id="cfg-add-watch">+ Add Watch Folder</button>
                <button class="aug-small-btn" id="cfg-scan-watch">Scan Watch Folders Now</button>
              </span>
            </div>
            ${
              ctx.watchFolders.length === 0
                ? `<div style="color:var(--q-muted);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">No Watch Folders configured yet. Drop PDFs/EPUBs into a watched folder for automatic ingestion.</div>`
                : ctx.watchFolders
                    .map(
                      (wf) =>
                        `<div style="padding:4px 8px;background:var(--q-light);border:1px solid var(--q-verydark);font-family:Consolas,monospace;font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(wf.path)} (tags: ${escapeHtml(wf.auto_tags.join(', '))})</div>`
                    )
                    .join('')
            }
          </div>`
        )}

        ${section(
          'sync',
          '8. Shared-folder sync and LAN sync',
          `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Last Sync Status: <strong>${escapeHtml(ctx.lastSyncInfo)}</strong> · LAN Listener: <code>${escapeHtml(ctx.daemonStatus.lanListener)}</code></div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <button class="aug-small-btn primary" id="cfg-cloud-sync">Sync from shared folder</button>
              <button class="aug-small-btn" id="cfg-lan-start">Start LAN listener (:24242)</button>
              <button class="aug-small-btn" id="cfg-lan-stop">Stop LAN listener</button>
              <input id="cfg-lan-peer" aria-label="LAN peer address" type="text" placeholder="192.168.1.42:24242" style="padding:3px 6px;border:1px solid var(--q-veryverydark);width:155px;" />
              <input id="cfg-lan-code" aria-label="Pairing code shown on the other device" type="text" placeholder="Pairing code" autocomplete="off" style="padding:3px 6px;border:1px solid var(--q-veryverydark);width:110px;" />
              <button class="aug-small-btn" id="cfg-lan-pull">Pull from LAN peer</button>
            </div>
            <p style="margin:0;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Starting the listener shows a one-time pairing code. A peer must enter it to receive anything, and only for this library. Traffic is encrypted with a key that only the two paired devices hold.</p>
          </div>`
        )}

        ${section(
          'troubleshooting',
          '9. Troubleshooting and importers',
          `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <button class="aug-small-btn" id="cfg-imp-qiqqa">${icon('import', 13)} Import Classic Qiqqa Library</button>
            <button class="aug-small-btn" id="cfg-imp-zotero">${icon('import', 13)} Import Zotero Data Directory</button>
            <button class="aug-small-btn" id="cfg-mig-docx">${icon('word', 13)} Migrate Qiqqa InCite .docx</button>
            <button class="aug-small-btn" id="cfg-rebuild-exp">${icon('expedition', 13)} Rebuild Expedition &amp; AutoTags</button>
            <button class="aug-small-btn" id="cfg-ping-anki">${icon('cards', 13)} Ping AnkiConnect (127.0.0.1:8765)</button>
            <button class="aug-small-btn" id="cfg-refresh-packs">${icon('sparkles', 13)} Verify Local CPU Model Packs</button>
          </div>`
        )}

        ${section(
          'models',
          '10. Optional on-device model packs (MIT / Apache-2.0 licensed)',
          `
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Each pack is downloaded only when you click it, checked with a BLAKE3 hash, and then runs offline on your CPU. Its licence is shown beside it:</div>
            ${ctx.modelPacks
              .map((p) => {
                const url = p.default_url ?? DEFAULT_MODEL_PACK_URLS[p.pack_id] ?? '';
                return `
              <div style="padding:6px 8px;border:1px solid var(--q-verydark);background:var(--q-verylight);display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span><strong>${escapeHtml(p.display_name)}</strong> <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-link);">[${escapeHtml(p.spdx_license)}]</span> — ${p.estimated_ram_mb} MB RAM</span>
                  <span style="font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(p.state)}</span>
                </div>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(p.detail)}</div>
                <div style="display:flex;gap:4px;">
                  <input data-cfg-pack-url="${escapeHtml(p.pack_id)}" aria-label="Download address for ${escapeHtml(p.display_name)}" type="text" value="${escapeHtml(url)}" style="flex:1;padding:2px 5px;border:1px solid var(--q-verydark);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" />
                  <button class="aug-small-btn primary" data-cfg-dl-pack="${escapeHtml(p.pack_id)}">Download &amp; Verify</button>
                  ${p.state === 'Ready' ? `<button class="aug-small-btn" data-cfg-rm-pack="${escapeHtml(p.pack_id)}">Uninstall</button>` : ''}
                </div>
              </div>`;
              })
              .join('')}
          </div>`
        )}

        ${section('citing', '11. Citing and writing (citation styles, Quick Copy, auto-export)', '<div id="cfg-cite-mount"></div>')}
        ${section('integrations', '12. Search, feeds and integrations (OpenURL, local API, MCP)', '<div id="cfg-integrations-mount"></div>')}

        ${section('files', '13. Files and attachments (file names, linked files, Find full text)', '<div id="cfg-files-mount"></div>')}
        </div>
      </div>
    </div>
  `;

  const citeHost = container.querySelector<HTMLElement>('#cfg-cite-mount');
  if (citeHost) ctx.onMountCiteSettings?.(citeHost);
  const filesHost = container.querySelector<HTMLElement>('#cfg-files-mount');
  if (filesHost) ctx.onMountFilesSettings?.(filesHost);
  const integrationsHost = container.querySelector<HTMLElement>('#cfg-integrations-mount');
  if (integrationsHost) ctx.onMountIntegrationSettings?.(integrationsHost);

  wireSettingsIndex(container, ctx);

  container.querySelector<HTMLInputElement>('#cfg-novice')?.addEventListener('change', (e) => {
    c.isNovice = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });
  container.querySelector<HTMLInputElement>('#cfg-hide-cap')?.addEventListener('change', (e) => {
    c.hideToolbarCaptions = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });
  container.querySelector<HTMLInputElement>('#cfg-touch')?.addEventListener('change', () => {
    ctx.onToggleTouchMode();
  });

  container.querySelector('#cfg-open-theme-drawer')?.addEventListener('click', () => {
    ctx.onOpenAppearanceDrawer?.();
  });
  container.querySelector('#cfg-reset-sidebars')?.addEventListener('click', () => {
    resetAllSidebarLayouts();
    ctx.onToast('Reset all Home, Library & Reader sidebars to default widths and dock positions');
    ctx.onApplyAppearance();
  });
  bindThemeGallery(container, 'cfg-theme-id', cfgGalleryState, {
    onPick: (nextId: ThemeId) => {
      const cur = loadAppearanceSettings();
      cur.themeId = nextId;
      saveAppearanceSettings(cur);
      c.darkMode = findTheme(nextId)?.scheme === 'dark';
      ctx.onChangePalette();
    },
    onPreview: (id: ThemeId) => applyAppearanceSettingsToDom({ ...loadAppearanceSettings(), themeId: id }),
    onRevert: () => applyAppearanceSettingsToDom(loadAppearanceSettings()),
  });
  container.querySelector<HTMLInputElement>('#cfg-dark')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    c.darkMode = checked;
    const cur = loadAppearanceSettings();
    const current = resolveActivePalette(cur);
    if ((current.scheme === 'dark') !== checked) cur.themeId = toggledThemeId(current);
    saveAppearanceSettings(cur);
    ctx.onChangePalette();
  });
  container.querySelector<HTMLInputElement>('#cfg-invert')?.addEventListener('change', (e) => {
    c.smartDarkInvert = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });

  container.querySelector<HTMLInputElement>('#cfg-autoparse')?.addEventListener('change', (e) => {
    c.autoParsePdfOnImport = (e.target as HTMLInputElement).checked;
  });
  container.querySelector<HTMLInputElement>('#cfg-autotags')?.addEventListener('change', (e) => {
    c.autoRunAutoTags = (e.target as HTMLInputElement).checked;
  });
  container.querySelector<HTMLInputElement>('#cfg-ocrpause')?.addEventListener('change', (e) => {
    c.ocrPaused = (e.target as HTMLInputElement).checked;
    ctx.onApplyAppearance();
  });
  wireDeepOcrConfig(container, ctx.onRerender);
  container.querySelector<HTMLInputElement>('#cfg-ezproxy')?.addEventListener('change', (e) => {
    c.ezProxyPrefix = (e.target as HTMLInputElement).value.trim();
  });
  container.querySelector<HTMLInputElement>('#cfg-restore')?.addEventListener('change', (e) => {
    c.restoreTabsOnStartup = (e.target as HTMLInputElement).checked;
  });
  container.querySelector('#cfg-reset-banners')?.addEventListener('click', ctx.onResetDismissedBanners);

  container.querySelector('#cfg-test-cap')?.addEventListener('click', ctx.onTestBrowserCapture);
  const webCapture = container.querySelector('#cfg-web-capture');
  if (webCapture) renderBookmarkletHelp(webCapture, window.location.href);
  container.querySelectorAll<HTMLButtonElement>('[data-proxy-use]').forEach((b) =>
    b.addEventListener('click', () => ctx.onUseProxyForDoi(Number(b.dataset.proxyUse)))
  );
  container.querySelector('#cfg-conn-copy')?.addEventListener('click', ctx.onCopyConnectorToken);
  container.querySelector('#cfg-conn-new')?.addEventListener('click', ctx.onRegenerateConnectorToken);
  container.querySelector<HTMLInputElement>('#cfg-conn-zotero')?.addEventListener('change', (e) =>
    ctx.onSetAllowZoteroConnector((e.target as HTMLInputElement).checked)
  );
  container.querySelector('#cfg-add-watch')?.addEventListener('click', ctx.onAddWatchFolder);
  container.querySelector('#cfg-scan-watch')?.addEventListener('click', ctx.onScanWatchFolders);
  container.querySelector('#cfg-cloud-sync')?.addEventListener('click', ctx.onRunCloudSync);
  container.querySelector('#cfg-lan-start')?.addEventListener('click', ctx.onStartLanListener);
  container.querySelector('#cfg-lan-stop')?.addEventListener('click', ctx.onStopLanListener);
  container.querySelector('#cfg-lan-pull')?.addEventListener('click', () => {
    const addr = (container.querySelector('#cfg-lan-peer') as HTMLInputElement | null)?.value.trim() ?? '';
    const code = (container.querySelector('#cfg-lan-code') as HTMLInputElement | null)?.value.trim() ?? '';
    ctx.onSyncLanPeer(addr, code);
  });

  container.querySelectorAll<HTMLInputElement>('input[name="cfg-layout"]').forEach((r) =>
    r.addEventListener('change', () => {
      if (r.checked) ctx.onSetLibraryLayout?.(r.value === 'zotero' ? 'zotero' : 'folio');
    })
  );
  container.querySelector('#cfg-imp-qiqqa')?.addEventListener('click', ctx.onImportQiqqa);
  container.querySelector('#cfg-imp-zotero')?.addEventListener('click', ctx.onImportZotero);
  container.querySelector('#cfg-mig-docx')?.addEventListener('click', ctx.onMigrateQiqqaDocx);
  container.querySelector('#cfg-rebuild-exp')?.addEventListener('click', ctx.onRefreshExpedition);
  container.querySelector('#cfg-ping-anki')?.addEventListener('click', ctx.onPingAnkiConnect);
  container.querySelector('#cfg-refresh-packs')?.addEventListener('click', ctx.onRefreshModelPacks);

  container.querySelectorAll<HTMLButtonElement>('[data-cfg-dl-pack]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.cfgDlPack!;
      const url =
        container.querySelector<HTMLInputElement>(`input[data-cfg-pack-url="${id}"]`)?.value.trim() ?? '';
      ctx.onDownloadModelPack(id, url);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-cfg-rm-pack]').forEach((btn) =>
    btn.addEventListener('click', () => ctx.onUninstallModelPack(btn.dataset.cfgRmPack!))
  );
}

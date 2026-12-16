// Classic Qiqqa Configuration tab: wires settings, appearance, sync and maintenance actions.

import { setToast, state } from './app_state';
import { setLibraryLayout } from './main_zotero_layout';
import { desktopStep, invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { shell } from './app_shell';
import { renderQiqqaConfigurationView } from './qiqqa_incite_sniffer_config';
import { checkModelPacks, fetchModelPackDiagnostics } from './settings';
import { copyTextReporting } from './copy_text';
import { plainPrefixFor } from './connector_proxies';
import { mountCiteSettings } from './main_cite';
import { mountFilesSettings } from './files_settings_ui';
import { mountIntegrationSettings } from './integration_settings_ui';

export function renderQiqqaConfigTab(container: HTMLElement) {
  renderQiqqaConfigurationView(container, {
    cfg: state.qConfig,
    touchMode: state.touchMode,
    activeLibraryId: state.activeLibraryId,
    docsCount: state.docs.length,
    modelPacks: state.modelPacks,
    watchFolders: state.watchFolders,
    lastSyncInfo: state.lastSyncInfo,
    daemonStatus: state.daemonStatus,
    connector: state.connectorSettings,
    learnedProxies: state.connectorProxies,

    onRerender: () => shell.renderWorkspace(),
    onChangePalette: () => shell.refreshShellAppearance(),
    onApplyAppearance: () => {
      state.theme = state.qConfig.darkMode ? 'dark' : 'qiqqa';
      state.smartDarkInvert = state.qConfig.smartDarkInvert;
      state.startPage.ocrPaused = state.qConfig.ocrPaused;
      shell.renderApp();
    },
    onToggleTouchMode: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      setToast(
        state.touchMode
          ? 'Touchscreen & Stylus Mode ON — larger hit targets & palm rejection enabled'
          : 'Desktop Mouse/Keyboard Density restored'
      );
      shell.renderApp();
    },
    onResetDismissedBanners: () => {
      state.libFilters.hideEmptyBanner = false;
      state.libFilters.hideMissingBibBanner = false;
      setToast('Reset dismissed Library & Tutorial banners');
      shell.renderWorkspace();
    },
    onImportQiqqa: () => void shell.handleImportQiqqa(),
    onImportZotero: () => void shell.handleImportZotero(),
    onMigrateQiqqaDocx: () => void shell.handleMigrateLegacyQiqqaDocx(),
    onRefreshExpedition: () => void shell.refreshExpeditionFromRust(state.expeditionState.numThemes, 'update'),
    onAddWatchFolder: () => void shell.handleAddWatchFolder(),
    onScanWatchFolders: () => void shell.handleScanWatchFolders(),
    onRunCloudSync: () => void shell.handleRunCloudSync(),
    onStartLanListener: () => void shell.handleStartLanListener(),
    onStopLanListener: () => void shell.handleStopLanListener(),
    onSyncLanPeer: (peerAddr, pairingCode) => void shell.handleSyncLanPeer(peerAddr, pairingCode),
    onTestBrowserCapture: () => void shell.handleTestBrowserCapture(),
    onCopyConnectorToken: () => {
      const token = state.connectorSettings?.token;
      if (!token) return;
      void copyTextReporting(token, 'Copied the connector token. Paste it into the extension.', setToast);
    },
    onRegenerateConnectorToken: async () => {
      if (!window.confirm('Make a new connector token? The extension stops saving until you paste the new token into it.')) return;
      const step = await desktopStep<{ token: string; allowZoteroConnector: boolean }>(
        'regenerate_connector_token',
        {},
        'make a new connector token',
        setToast
      );
      if (!step.ok) return;
      state.connectorSettings = step.value;
      setToast('Made a new connector token. Paste it into the extension.');
      shell.renderWorkspace();
    },
    onSetAllowZoteroConnector: async (allow) => {
      const step = await desktopStep<{ token: string; allowZoteroConnector: boolean }>(
        'set_connector_allow_zotero',
        { allow },
        'change the Zotero Connector setting',
        setToast
      );
      if (step.ok) state.connectorSettings = step.value;
      setToast(
        step.ok
          ? allow
            ? 'The connector now also accepts the Zotero Connector.'
            : 'The connector now accepts only the Folio extension with its token.'
          : 'The Zotero Connector setting was not changed.'
      );
      shell.renderWorkspace();
    },
    onUseProxyForDoi: (index) => {
      const rule = state.connectorProxies[index];
      const prefix = rule ? plainPrefixFor(rule) : '';
      if (!rule || !prefix) return;
      state.qConfig.ezProxyPrefix = prefix;
      setToast(`DOI links now open through your library proxy ${rule.proxyHost}.`);
      shell.renderWorkspace();
    },
    onPingAnkiConnect: () => void shell.handlePingAnkiConnect(),
    onRefreshModelPacks: async () => {
      const checked = await checkModelPacks();
      state.modelPacks = checked.packs;
      setToast(
        checked.checked
          ? `Checked ${checked.packs.length} MIT/Apache-2.0 CPU Model Packs on this computer`
          : `Could not check the model packs: ${checked.error}. The list shows the packs Folio Studio knows about, not what is installed.`
      );
      shell.renderWorkspace();
    },
    onDownloadModelPack: async (packId, url) => {
      if (!url) {
        setToast(`Enter an HTTPS artifact URL for ${packId}`);
        return;
      }
      if (!isTauriRuntime()) {
        setToast(`Streaming BLAKE3 installer for ${packId} runs natively inside Tauri Desktop`);
        return;
      }
      setToast(`Streaming & BLAKE3-verifying ${packId}...`);
      try {
        const receipt = await invokeDesktopOrThrow<{ bytes_written: number; blake3_hex: string }>(
          'download_model_pack',
          { packId, url }
        );
        state.modelPacks = await fetchModelPackDiagnostics();
        setToast(
          `Installed ${packId} (${Math.round(receipt.bytes_written / 1024)} KB · BLAKE3 ${receipt.blake3_hex.slice(0, 12)}...)`
        );
        shell.renderWorkspace();
      } catch (err) {
        setToast(`Model Pack download rejected: ${String(err)}`);
      }
    },
    onUninstallModelPack: async (packId) => {
      const removed = await desktopStep('uninstall_model_pack', { packId }, 'remove the model pack', setToast);
      state.modelPacks = await fetchModelPackDiagnostics();
      if (removed.ok) setToast(`Removed local model pack ${packId}`);
      shell.renderWorkspace();
    },
    onOpenAppearanceDrawer: () => shell.openQuickAppearanceDrawerNow(),
    onSetLibraryLayout: (id) => void setLibraryLayout(id),
    onMountCiteSettings: (host) => mountCiteSettings(host),
    onMountFilesSettings: (host) => mountFilesSettings(host),
    onMountIntegrationSettings: (host) => mountIntegrationSettings(host, { onToast: setToast }),
    onToast: setToast,
  });
}

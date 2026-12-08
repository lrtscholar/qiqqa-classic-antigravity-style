// CPU lab wiring for the tab chrome: drawer toggles, tool tabs, feature catalog and the local model connector.

import { clearLiveEmbeddingCache, embedServerKey } from './cpu_lab_live_embed';
import { pingLocalCpuEndpoint } from './cpu_lab_model';
import { saveLabState } from './cpu_lab_state';
import type { CpuAiLabPersistedState } from './cpu_lab_state';
import type { CopilotToolId, CpuSemanticLlmCtx } from './cpu_lab_types';

export function wireCpuLabChrome({
  container,
  renderAll,
  state,
}: {
  container: HTMLElement;
  renderAll: () => void;
  state: CpuAiLabPersistedState;
}) {
  container.querySelector('#cai-toggle-engine')?.addEventListener('click', () => {
    state.engine.showEngineDrawer = !state.engine.showEngineDrawer;
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-toggle-connector')?.addEventListener('click', () => {
    state.connector.showConnectorDrawer = !state.connector.showConnectorDrawer;
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-toggle-catalog')?.addEventListener('click', () => {
    state.showCatalogDrawer = !state.showCatalogDrawer;
    saveLabState(state);
    renderAll();
  });

  // Sub-tab switching
  container.querySelectorAll<HTMLButtonElement>('[data-tool-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.toolTab as CopilotToolId | undefined;
      if (next) {
        state.activeTool = next;
        saveLabState(state);
        renderAll();
      }
    });
  });

  // Feature catalog filter & jump
  const catInput = container.querySelector<HTMLInputElement>('#cai-catalog-filter');
  catInput?.addEventListener('input', () => {
    const pos = catInput.selectionStart ?? catInput.value.length;
    state.catalogFilter = catInput.value;
    saveLabState(state);
    renderAll();
    const next = container.querySelector<HTMLInputElement>('#cai-catalog-filter');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });
  container.querySelectorAll<HTMLButtonElement>('[data-jump-feature-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.jumpFeatureTool;
      if (target === 'engine') state.engine.showEngineDrawer = true;
      else if (target === 'connector') state.connector.showConnectorDrawer = true;
      else if (target) state.activeTool = target as CopilotToolId;
      state.showCatalogDrawer = false;
      saveLabState(state);
      renderAll();
    });
  });
}

export function wireCpuLabConnector({
  container,
  ctx,
  renderAll,
  state,
  onEmbedServerChanged,
}: {
  container: HTMLElement;
  ctx: CpuSemanticLlmCtx;
  renderAll: () => void;
  state: CpuAiLabPersistedState;
  /** Called when cached model vectors no longer match the configured server (or are switched off). */
  onEmbedServerChanged?: () => void;
}) {
  const embedKeyNow = (): string =>
    state.connector.enabled && state.connector.useLiveEmbeddings
      ? embedServerKey(state.connector, state.connector.provider === 'openai_compat' ? state.connector.discoveredModels[0] ?? '' : '')
      : '';
  const afterChange = (before: string): void => {
    if (embedKeyNow() !== before) {
      clearLiveEmbeddingCache();
      onEmbedServerChanged?.();
    }
  };
  // Local CPU Connector controls
  const syncConnectorInputs = (): void => {
    const before = embedKeyNow();
    const prov = container.querySelector<HTMLSelectElement>('#cai-conn-provider');
    const url = container.querySelector<HTMLInputElement>('#cai-conn-url');
    const chatM = container.querySelector<HTMLInputElement>('#cai-conn-chat-model');
    const embM = container.querySelector<HTMLInputElement>('#cai-conn-embed-model');
    const thr = container.querySelector<HTMLInputElement>('#cai-conn-threads');
    const ctxLen = container.querySelector<HTMLSelectElement>('#cai-conn-ctx');
    const en = container.querySelector<HTMLInputElement>('#cai-conn-enabled');
    const le = container.querySelector<HTMLInputElement>('#cai-conn-live-emb');
    if (prov) state.connector.provider = prov.value as 'ollama' | 'openai_compat';
    if (url) state.connector.endpointUrl = url.value.trim();
    if (chatM) state.connector.chatModel = chatM.value.trim();
    if (embM) state.connector.embedModel = embM.value.trim();
    if (thr) state.connector.cpuThreads = Math.max(1, Math.min(64, Number(thr.value) || 4));
    if (ctxLen) state.connector.contextLength = Number(ctxLen.value) || 4096;
    if (en) state.connector.enabled = en.checked;
    if (le) state.connector.useLiveEmbeddings = le.checked;
    saveLabState(state);
    afterChange(before);
  };

  container.querySelector('#cai-conn-provider')?.addEventListener('change', (ev) => {
    const nextProv = (ev.target as HTMLSelectElement).value as 'ollama' | 'openai_compat';
    const before = embedKeyNow();
    state.connector.provider = nextProv;
    if (nextProv === 'ollama' && state.connector.endpointUrl.includes('8080')) {
      state.connector.endpointUrl = 'http://127.0.0.1:11434';
    } else if (nextProv === 'openai_compat' && state.connector.endpointUrl.includes('11434')) {
      state.connector.endpointUrl = 'http://127.0.0.1:8080/v1';
    }
    saveLabState(state);
    afterChange(before);
    renderAll();
  });
  ['#cai-conn-url', '#cai-conn-chat-model', '#cai-conn-embed-model', '#cai-conn-threads', '#cai-conn-ctx', '#cai-conn-enabled', '#cai-conn-live-emb'].forEach(
    (sel) => container.querySelector(sel)?.addEventListener('change', syncConnectorInputs)
  );
  container.querySelectorAll<HTMLButtonElement>('[data-model-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.modelPreset ?? '';
      const before = embedKeyNow();
      if (m.includes('embed')) state.connector.embedModel = m;
      else state.connector.chatModel = m;
      saveLabState(state);
      afterChange(before);
      renderAll();
    });
  });
  container.querySelector('#cai-btn-ping-endpoint')?.addEventListener('click', async () => {
    syncConnectorInputs();
    const before = embedKeyNow();
    ctx.onToast(`Testing local CPU endpoint (${state.connector.endpointUrl})...`);
    const res = await pingLocalCpuEndpoint(state.connector);
    state.connector.lastPingMs = res.latencyMs;
    state.connector.lastStatus = res.online ? 'online' : 'offline';
    state.connector.lastStatusMsg = res.message;
    if (res.models.length > 0) state.connector.discoveredModels = res.models;
    if (res.online) state.connector.enabled = true;
    saveLabState(state);
    afterChange(before);
    ctx.onToast(res.message);
    renderAll();
  });
}

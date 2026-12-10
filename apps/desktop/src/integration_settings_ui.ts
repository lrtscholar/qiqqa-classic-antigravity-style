// Configuration → Search, feeds and integrations: the library's OpenURL resolver, the local API
// (and the MCP server that uses it), and the hosts approved for feed downloads.

import { html, setHtml } from './html_util';
import { ensureStyleSheet } from './style_sheets';
import { desktopStep, invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { describeDesktopError } from './desktop_step';
import { copyTextReporting } from './copy_text';
import { checkResolverUrl, loadOpenUrlPrefs, saveOpenUrlPrefs } from './openurl_core';
import { approvedFeedHosts, removeFeedHost } from './feeds_store';

const STYLES = `
.int-block{display:flex;flex-direction:column;gap:6px;padding:6px 0;border-bottom:1px solid var(--q-verydark);}
.int-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;}
.int-row input[type=url]{flex:1;min-width:240px;min-height:24px;}
.int-muted{color:var(--q-muted);font-size:12px;margin:0;}
.int-code{font-family:var(--q-mono,monospace);font-size:11.5px;white-space:pre-wrap;word-break:break-all;background:var(--q-verylight);border:1px solid var(--q-verydark);padding:6px;margin:0;}
.int-hosts{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;}
`;

interface ApiSettings {
  enabled: boolean;
  allowWrite: boolean;
  /** The local API's own token (not the browser connector's). */
  token: string;
}

/** Text for an MCP client's configuration file (Claude Desktop and others). */
export function mcpClientConfig(cliPath: string): string {
  return JSON.stringify({ mcpServers: { 'folio-studio': { command: cliPath, args: ['mcp'] } } }, null, 2);
}

export function mountIntegrationSettings(host: HTMLElement, opts: { onToast: (msg: string) => void }): void {
  ensureStyleSheet('integration-settings', () => STYLES);
  const desktop = isTauriRuntime();
  let api: ApiSettings | null = null;
  let hosts: string[] = [];
  let loadError = '';
  let showToken = false;

  const render = () => {
    const prefs = loadOpenUrlPrefs();
    const token = api?.token ?? '';
    const masked = token ? `${token.slice(0, 4)}${'•'.repeat(Math.max(0, token.length - 4))}` : '';
    setHtml(
      host,
      html`<div class="int-block">
          <strong>Library lookup (OpenURL)</strong>
          <p class="int-muted">"Library lookup" in an item's menu opens it at your library's link resolver, which shows whether the library holds it and links to the full text. Ask your library for its OpenURL resolver address.</p>
          <form class="int-row" id="int-openurl-form">
            <input type="url" id="int-openurl" aria-label="OpenURL resolver address" placeholder="https://resolver.example.edu/openurl" value="${prefs.resolver}" />
            <button class="aug-small-btn" type="submit">Save</button>
          </form>
          <label class="int-row"><input type="checkbox" id="int-openurl-proxy" ${prefs.useProxy ? 'checked' : ''} /> Open through the library proxy learned by the browser extension, when there is one</label>
        </div>
        <div class="int-block">
          <strong>Local API and MCP server (for Claude and other tools)</strong>
          ${
            !desktop
              ? html`<p class="int-muted">The local API is part of the desktop app. Tools on your computer cannot reach a library kept in this browser.</p>`
              : loadError
                ? html`<p class="int-muted">${loadError}</p>`
                : !api
                  ? html`<p class="int-muted">Loading…</p>`
                  : html`
                    <p class="int-muted">Lets programs on this computer read your library at http://127.0.0.1:23119/api/ with the local API token below: search (including full text), items as CSL-JSON, annotations, notes, formatted citations and exports. Editors and scripts also use it for exports and cite-as-you-write at /folio/. Web pages and browser extensions are always refused. Off until you turn it on.</p>
                    <label class="int-row"><input type="checkbox" id="int-api-on" ${api.enabled ? 'checked' : ''} /> Allow programs on this computer to read the library</label>
                    <label class="int-row"><input type="checkbox" id="int-api-write" ${api.allowWrite ? 'checked' : ''} ${api.enabled ? '' : 'disabled'} /> Also allow them to add tags and notes</label>
                    <div class="int-row">
                      <span>Local API token: <code>${showToken ? token : masked}</code></span>
                      <button class="aug-small-btn" id="int-token-show" aria-label="${showToken ? 'Hide the local API token' : 'Show the local API token'}">${showToken ? 'Hide' : 'Show'}</button>
                      <button class="aug-small-btn" id="int-token-copy">Copy token</button>
                      <button class="aug-small-btn" id="int-token-new">New token…</button>
                    </div>
                    <p class="int-muted">This token is only for the local API. It cannot save items through the browser connector, which has its own token. If you gave it to a program you no longer trust, make a new one: programs holding the old token stop working.</p>
                    <p class="int-muted">MCP server for Claude Desktop, Claude Code and other MCP clients: run <code>folio-cli mcp</code> (it reads the local API token from this app's data folder; or set FOLIO_TOKEN). Claude Desktop configuration:</p>
                    <pre class="int-code" id="int-mcp-config">${mcpClientConfig('folio-cli')}</pre>
                    <div class="int-row">
                      <button class="aug-small-btn" id="int-mcp-copy">Copy configuration</button>
                      <button class="aug-small-btn" id="int-mcp-code">Copy the Claude Code command</button>
                    </div>
                    <p class="int-muted">Setup steps and the list of tools: docs/zotero/MCP.md.</p>`
          }
        </div>
        <div class="int-block">
          <strong>Approved feed hosts</strong>
          ${
            !desktop
              ? html`<p class="int-muted">In the browser build, feeds are read directly by the browser where the feed's server allows it.</p>`
              : hosts.length === 0
                ? html`<p class="int-muted">None yet. When you add a feed in Journal Radar, Folio Studio asks before it downloads anything from a new host.</p>`
                : html`<p class="int-muted">Folio Studio downloads feeds only from these hosts.</p>
                  <ul class="int-hosts">
                    ${hosts.map((h) => html`<li class="int-row"><span>${h}</span><button class="aug-small-btn" data-int-host="${h}" aria-label="Remove ${h}">Remove</button></li>`)}
                  </ul>`
          }
        </div>`
    );
    wire();
  };

  const saveApi = async (next: { enabled: boolean; allowWrite: boolean }) => {
    const res = await desktopStep<ApiSettings>('set_local_api_settings', { enabled: next.enabled, allowWrite: next.allowWrite }, 'change the local API setting', opts.onToast);
    if (res.ok) {
      api = res.value;
      opts.onToast(api.enabled ? (api.allowWrite ? 'The local API is on; tools may add tags and notes.' : 'The local API is on (read only).') : 'The local API is off.');
    }
    render();
  };

  const wire = () => {
    host.querySelector<HTMLFormElement>('#int-openurl-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const checked = checkResolverUrl(host.querySelector<HTMLInputElement>('#int-openurl')?.value ?? '');
      if ('error' in checked) {
        opts.onToast(checked.error);
        return;
      }
      saveOpenUrlPrefs({ ...loadOpenUrlPrefs(), resolver: checked.url });
      opts.onToast(checked.url ? 'Saved the OpenURL resolver.' : 'Removed the OpenURL resolver.');
      render();
    });
    host.querySelector<HTMLInputElement>('#int-openurl-proxy')?.addEventListener('change', (e) => {
      saveOpenUrlPrefs({ ...loadOpenUrlPrefs(), useProxy: (e.currentTarget as HTMLInputElement).checked });
    });
    host.querySelector<HTMLInputElement>('#int-api-on')?.addEventListener('change', (e) => {
      const on = (e.currentTarget as HTMLInputElement).checked;
      void saveApi({ enabled: on, allowWrite: on && Boolean(api?.allowWrite) });
    });
    host.querySelector<HTMLInputElement>('#int-api-write')?.addEventListener('change', (e) => {
      void saveApi({ enabled: Boolean(api?.enabled), allowWrite: (e.currentTarget as HTMLInputElement).checked });
    });
    host.querySelector('#int-token-show')?.addEventListener('click', () => {
      showToken = !showToken;
      render();
    });
    host.querySelector('#int-token-copy')?.addEventListener('click', () => void copyTextReporting(api?.token ?? '', 'Copied the local API token.', opts.onToast));
    host.querySelector('#int-token-new')?.addEventListener('click', () => {
      if (!window.confirm('Make a new local API token? Programs using the current one (MCP clients, scripts, editors) stop working until you give them the new one.')) return;
      void desktopStep<ApiSettings>('regenerate_local_api_token', {}, 'make a new local API token', opts.onToast).then((res) => {
        if (!res.ok) return;
        api = res.value;
        opts.onToast('Made a new local API token. Give it to the programs that use the local API.');
        render();
      });
    });
    host.querySelector('#int-mcp-copy')?.addEventListener('click', () => void copyTextReporting(mcpClientConfig('folio-cli'), 'Copied the MCP configuration.', opts.onToast));
    host.querySelector('#int-mcp-code')?.addEventListener('click', () => void copyTextReporting('claude mcp add folio-studio -- folio-cli mcp', 'Copied the Claude Code command.', opts.onToast));
    host.querySelectorAll<HTMLButtonElement>('[data-int-host]').forEach((b) =>
      b.addEventListener('click', () => {
        const h = b.dataset.intHost!;
        void removeFeedHost(h)
          .then((list) => {
            hosts = list;
            opts.onToast(`Removed ${h}. Feeds on it will not refresh until you approve it again.`);
            render();
          })
          .catch((e: unknown) => opts.onToast(`Could not remove ${h}: ${describeDesktopError(e)}`));
      })
    );
  };

  render();
  if (!desktop) return;
  void (async () => {
    try {
      const [s, list] = await Promise.all([invokeDesktopOrThrow<ApiSettings>('get_local_api_settings'), approvedFeedHosts()]);
      api = s;
      hosts = list;
    } catch (e) {
      loadError = `Could not read these settings: ${describeDesktopError(e)}`;
    }
    if (host.isConnected) render();
  })();
}

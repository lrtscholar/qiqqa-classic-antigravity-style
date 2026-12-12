// Journal Radar → Feeds: follow RSS / Atom feeds, read and triage their entries, add entries with
// a DOI to the library (through the identifier lookup, so only real metadata is saved), mark all
// read, and import or export the subscriptions as OPML.

import { html, setHtml } from './html_util';
import { ensureStyleSheet } from './style_sheets';
import { isTauriRuntime, triggerBrowserDownload, type DocRecord } from './bridge';
import { describeDesktopError } from './desktop_step';
import { openExternal } from './open_external';
import { doiUrl } from './doi_url';
import {
  feedHostOf,
  isRead,
  itemId,
  normalizeFeedUrl,
  parseOpml,
  removeFeed,
  setRead,
  toOpml,
  unreadCount,
  type StoredFeedItem,
} from './feed_core';
import { approveFeedHost, approvedFeedHosts, loadFeedState, onFeedsChange, refreshFeed, saveFeedState, startFeedAutoRefresh, subscribeFeed } from './feeds_store';

const STYLES = `
.fd-wrap{display:grid;grid-template-columns:minmax(220px,280px) 1fr;gap:10px;min-height:0;height:100%;}
.fd-side,.fd-main{display:flex;flex-direction:column;gap:6px;min-height:0;overflow:auto;}
.fd-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;}
.fd-feed{border:1px solid var(--q-verydark);padding:6px;display:flex;flex-direction:column;gap:4px;}
.fd-feed[aria-current="true"]{border-color:var(--q-link);background:var(--q-verylight);}
.fd-feed-title{font-weight:600;text-align:left;background:none;border:none;padding:0;cursor:pointer;color:inherit;min-height:24px;}
.fd-err{color:var(--q-danger-text,#b91c1c);font-size:11.5px;}
.fd-muted{color:var(--q-muted);font-size:11.5px;}
.fd-item{border-bottom:1px solid var(--q-verydark);padding:6px 2px;display:flex;flex-direction:column;gap:3px;}
.fd-item-title{font-weight:400;text-align:left;background:none;border:none;padding:0;cursor:pointer;color:var(--q-link);min-height:24px;}
.fd-item.fd-unread .fd-item-title{font-weight:700;}
.fd-summary{font-size:12px;color:var(--q-muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;}
.fd-url{flex:1;min-width:200px;min-height:24px;}
`;

export interface FeedsPanelCallbacks {
  docs: DocRecord[];
  onToast: (msg: string) => void;
  /** Looks up an identifier and adds what the lookup returns. */
  onAddByIdentifier?: (identifier: string) => Promise<{ ok: boolean; message: string }>;
  onOpenExistingDoc: (docId: string) => void;
}

interface PanelUi {
  feedId: string | 'all';
  show: 'unread' | 'all';
  busy: string;
}

const ui: PanelUi = { feedId: 'all', show: 'unread', busy: '' };
let unsubscribe: (() => void) | null = null;

export function mountFeedsPanel(host: HTMLElement, cb: FeedsPanelCallbacks): void {
  ensureStyleSheet('feeds-panel', () => STYLES);
  startFeedAutoRefresh();
  unsubscribe?.();
  unsubscribe = onFeedsChange(() => {
    if (host.isConnected) render();
  });
  const inLibrary = new Map(cb.docs.filter((d) => d.doi).map((d) => [d.doi!.toLowerCase(), d.id]));

  const render = () => {
    const st = loadFeedState();
    if (ui.feedId !== 'all' && !st.feeds.some((f) => f.id === ui.feedId)) ui.feedId = 'all';
    const items = st.items
      .filter((i) => ui.feedId === 'all' || i.feedId === ui.feedId)
      .filter((i) => ui.show === 'all' || !isRead(st, i))
      .sort((a, b) => (b.published || '').localeCompare(a.published || '') || b.firstSeenMs - a.firstSeenMs)
      .slice(0, 300);
    const feedTitle = (id: string) => st.feeds.find((f) => f.id === id)?.title ?? '';
    setHtml(
      host,
      html`<div class="fd-wrap">
        <div class="fd-side">
          <form class="fd-row" id="fd-add-form">
            <input class="fd-url" id="fd-url" type="url" aria-label="Feed address" placeholder="https://journal.example.org/rss" />
            <button class="aug-small-btn primary" type="submit" ${ui.busy ? 'disabled' : ''}>Add feed</button>
          </form>
          <div class="fd-row">
            <button class="aug-small-btn" id="fd-refresh-all" ${ui.busy || !st.feeds.length ? 'disabled' : ''}>Refresh all</button>
            <button class="aug-small-btn" id="fd-import">Import OPML…</button>
            <button class="aug-small-btn" id="fd-export" ${st.feeds.length ? '' : 'disabled'}>Export OPML</button>
            <input type="file" id="fd-opml-file" accept=".opml,.xml,text/xml,application/xml" hidden />
          </div>
          ${ui.busy ? html`<p class="fd-muted" role="status">${ui.busy}</p>` : ''}
          ${isTauriRuntime() ? '' : html`<p class="fd-muted">In the browser, most feeds cannot be read because their servers do not allow web pages to read them. The desktop app downloads them for you.</p>`}
          <div class="fd-feed" aria-current="${String(ui.feedId === 'all')}">
            <button class="fd-feed-title" data-fd-pick="all">All feeds (${unreadCount(st)} unread)</button>
          </div>
          ${st.feeds.map(
            (f) => html`<div class="fd-feed" aria-current="${String(ui.feedId === f.id)}">
              <button class="fd-feed-title" data-fd-pick="${f.id}" title="${f.url}">${f.title || f.url} (${unreadCount(st, f.id)})</button>
              <span class="fd-muted">${feedHostOf(f.url)}${f.lastFetchedAtMs ? html` · updated ${new Date(f.lastFetchedAtMs).toLocaleString()}` : ''}</span>
              ${f.lastError ? html`<span class="fd-err">Last refresh failed: ${f.lastError}</span>` : ''}
              <div class="fd-row">
                <button class="aug-small-btn" data-fd-refresh="${f.id}" ${ui.busy ? 'disabled' : ''}>Refresh</button>
                <button class="aug-small-btn" data-fd-readall="${f.id}">Mark read</button>
                <label class="fd-muted">Refresh every
                  <select data-fd-interval="${f.id}" aria-label="Automatic refresh for ${f.title || f.url}">
                    ${[0, 1, 6, 24].map((h) => html`<option value="${String(h)}" ${f.refreshHours === h ? 'selected' : ''}>${h === 0 ? 'Off' : h === 1 ? 'hour' : `${h} hours`}</option>`)}
                  </select>
                </label>
                <button class="aug-small-btn" data-fd-remove="${f.id}" aria-label="Unsubscribe from ${f.title || f.url}">Unsubscribe</button>
              </div>
            </div>`
          )}
        </div>
        <div class="fd-main">
          <div class="fd-row">
            <strong>${ui.feedId === 'all' ? 'All feeds' : feedTitle(ui.feedId)}</strong>
            <select id="fd-show" aria-label="Which entries to show">
              <option value="unread" ${ui.show === 'unread' ? 'selected' : ''}>Unread</option>
              <option value="all" ${ui.show === 'all' ? 'selected' : ''}>All entries</option>
            </select>
            <button class="aug-small-btn" id="fd-mark-all" ${items.length ? '' : 'disabled'}>Mark all read</button>
          </div>
          ${
            st.feeds.length === 0
              ? html`<p class="fd-muted">Follow a journal's RSS or Atom feed: paste its address above. Feeds are downloaded only when you press Refresh, or on the interval you choose for a feed.</p>`
              : items.length === 0
                ? html`<p class="fd-muted">${ui.show === 'unread' ? 'No unread entries.' : 'No entries yet: press Refresh.'}</p>`
                : ''
          }
          ${items.map((it) => {
            const read = isRead(st, it);
            const libId = it.doi ? inLibrary.get(it.doi) : undefined;
            return html`<div class="fd-item ${read ? '' : 'fd-unread'}">
              <button class="fd-item-title" data-fd-open="${itemId(it)}" title="Open the entry and mark it read">${it.title}</button>
              <span class="fd-muted">${[it.authors.slice(0, 4).join('; ') + (it.authors.length > 4 ? ' et al.' : ''), it.journal || feedTitle(it.feedId), it.published].filter(Boolean).join(' · ')}${it.doi ? html` · DOI ${it.doi}` : ''}</span>
              ${it.summary ? html`<span class="fd-summary">${it.summary}</span>` : ''}
              <div class="fd-row">
                <button class="aug-small-btn" data-fd-toggle="${itemId(it)}">${read ? 'Mark unread' : 'Mark read'}</button>
                ${
                  libId
                    ? html`<button class="aug-small-btn" data-fd-inlib="${libId}">In library: open</button>`
                    : it.doi && cb.onAddByIdentifier
                      ? html`<button class="aug-small-btn primary" data-fd-add="${itemId(it)}">Add to library</button>`
                      : html`<span class="fd-muted">${it.doi ? '' : 'No DOI in this entry, so its metadata cannot be looked up.'}</span>`
                }
              </div>
            </div>`;
          })}
        </div>
      </div>`
    );
    wire(items);
  };

  const byId = (id: string | undefined): StoredFeedItem | undefined => loadFeedState().items.find((i) => itemId(i) === id);
  const mutate = (fn: (st: ReturnType<typeof loadFeedState>) => void) => {
    const st = loadFeedState();
    fn(st);
    saveFeedState(st);
  };

  const runBusy = async (label: string, work: () => Promise<void>) => {
    ui.busy = label;
    render();
    try {
      await work();
    } finally {
      ui.busy = '';
      render();
    }
  };

  /** Desktop: the feed's host must be on the approved list; asks the user once per host. */
  const ensureHostApproved = async (url: string): Promise<boolean> => {
    if (!isTauriRuntime()) return true;
    const host = feedHostOf(url);
    let hosts: string[];
    try {
      hosts = await approvedFeedHosts();
    } catch (e) {
      cb.onToast(`Could not read the approved feed hosts: ${describeDesktopError(e)}`);
      return false;
    }
    if (hosts.includes(host)) return true;
    if (!window.confirm(`Allow Folio Studio to download feeds from ${host}?\n\nFolio Studio only contacts web hosts you approve. You can remove it later in Configuration, Search, feeds and integrations.`)) return false;
    try {
      await approveFeedHost(host);
      return true;
    } catch (e) {
      cb.onToast(`Could not approve ${host}: ${describeDesktopError(e)}`);
      return false;
    }
  };

  const addFeed = async (raw: string) => {
    const norm = normalizeFeedUrl(raw);
    if ('error' in norm) {
      cb.onToast(norm.error);
      return;
    }
    if (!(await ensureHostApproved(norm.url))) return;
    await runBusy('Downloading the feed…', async () => {
      const res = await subscribeFeed(norm.url);
      if ('error' in res) cb.onToast(res.error);
      else {
        ui.feedId = res.feed.id;
        cb.onToast(`Following "${res.feed.title}" (${res.added} entr${res.added === 1 ? 'y' : 'ies'})${norm.upgraded ? '; the address was changed to https://' : ''}.`);
      }
    });
  };

  const wire = (shown: StoredFeedItem[]) => {
    host.querySelector<HTMLFormElement>('#fd-add-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void addFeed(host.querySelector<HTMLInputElement>('#fd-url')?.value ?? '');
    });
    host.querySelectorAll<HTMLButtonElement>('[data-fd-pick]').forEach((b) =>
      b.addEventListener('click', () => {
        ui.feedId = b.dataset.fdPick!;
        render();
      })
    );
    host.querySelector<HTMLSelectElement>('#fd-show')?.addEventListener('change', (e) => {
      ui.show = (e.currentTarget as HTMLSelectElement).value === 'all' ? 'all' : 'unread';
      render();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-fd-refresh]').forEach((b) =>
      b.addEventListener('click', () =>
        void runBusy('Refreshing…', async () => {
          const res = await refreshFeed(b.dataset.fdRefresh!);
          cb.onToast(res.ok ? `${res.added} new entr${res.added === 1 ? 'y' : 'ies'}.` : `The feed could not be refreshed: ${res.error}`);
        })
      )
    );
    host.querySelector('#fd-refresh-all')?.addEventListener('click', () =>
      void runBusy('Refreshing every feed…', async () => {
        let added = 0;
        let failed = 0;
        for (const f of loadFeedState().feeds) {
          const res = await refreshFeed(f.id);
          if (res.ok) added += res.added;
          else failed++;
        }
        cb.onToast(`${added} new entr${added === 1 ? 'y' : 'ies'}${failed ? `; ${failed} feed${failed === 1 ? '' : 's'} could not be refreshed (see the list)` : ''}.`);
      })
    );
    host.querySelectorAll<HTMLButtonElement>('[data-fd-readall]').forEach((b) =>
      b.addEventListener('click', () => mutate((st) => setRead(st, st.items.filter((i) => i.feedId === b.dataset.fdReadall), true)))
    );
    host.querySelectorAll<HTMLSelectElement>('[data-fd-interval]').forEach((s) =>
      s.addEventListener('change', () =>
        mutate((st) => {
          const f = st.feeds.find((x) => x.id === s.dataset.fdInterval);
          if (f) f.refreshHours = Number(s.value) || 0;
        })
      )
    );
    host.querySelectorAll<HTMLButtonElement>('[data-fd-remove]').forEach((b) =>
      b.addEventListener('click', () => {
        const f = loadFeedState().feeds.find((x) => x.id === b.dataset.fdRemove);
        if (!f || !window.confirm(`Unsubscribe from "${f.title || f.url}"? Its entries are removed from Journal Radar (papers you added to the library stay).`)) return;
        mutate((st) => removeFeed(st, f.id));
        cb.onToast(`Unsubscribed from "${f.title || f.url}".`);
      })
    );
    host.querySelector('#fd-mark-all')?.addEventListener('click', () => {
      const keys = new Set(shown.map(itemId));
      mutate((st) => setRead(st, st.items.filter((i) => keys.has(itemId(i))), true));
    });
    host.querySelectorAll<HTMLButtonElement>('[data-fd-toggle]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = byId(b.dataset.fdToggle);
        if (it) mutate((st) => setRead(st, [it], !isRead(st, it)));
      })
    );
    host.querySelectorAll<HTMLButtonElement>('[data-fd-open]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = byId(b.dataset.fdOpen);
        if (!it) return;
        mutate((st) => setRead(st, [it], true));
        const target = it.link || (it.doi ? doiUrl(it.doi) : '');
        if (target) void openExternal(target);
        else cb.onToast('This entry has no web address.');
      })
    );
    host.querySelectorAll<HTMLButtonElement>('[data-fd-inlib]').forEach((b) => b.addEventListener('click', () => cb.onOpenExistingDoc(b.dataset.fdInlib!)));
    host.querySelectorAll<HTMLButtonElement>('[data-fd-add]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = byId(b.dataset.fdAdd);
        if (!it?.doi || !cb.onAddByIdentifier) return;
        b.disabled = true;
        b.textContent = 'Looking up…';
        void cb.onAddByIdentifier(it.doi).then((res) => {
          cb.onToast(res.message);
          if (res.ok) mutate((st) => setRead(st, [it], true));
          else {
            b.disabled = false;
            b.textContent = 'Add to library';
          }
        });
      })
    );
    host.querySelector('#fd-export')?.addEventListener('click', () => {
      const text = toOpml(loadFeedState().feeds);
      triggerBrowserDownload('folio-feeds.opml', new TextEncoder().encode(text), 'text/x-opml');
    });
    const fileInput = host.querySelector<HTMLInputElement>('#fd-opml-file');
    host.querySelector('#fd-import')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void file.text().then(async (text) => {
        let list: { url: string; title: string }[];
        try {
          list = parseOpml(text);
        } catch (e) {
          cb.onToast(`Could not read the file: ${e instanceof Error ? e.message : String(e)}`);
          return;
        }
        const have = new Set(loadFeedState().feeds.map((f) => f.url));
        const fresh = list
          .map((x) => ({ ...x, norm: normalizeFeedUrl(x.url) }))
          .filter((x): x is { url: string; title: string; norm: { url: string; upgraded: boolean } } => !('error' in x.norm) && !have.has(x.norm.url));
        if (!fresh.length) {
          cb.onToast(list.length ? 'You already follow every feed in this file.' : 'The file lists no feeds.');
          return;
        }
        const hosts = [...new Set(fresh.map((x) => feedHostOf(x.norm.url)))];
        if (isTauriRuntime()) {
          let approved: string[] = [];
          try {
            approved = await approvedFeedHosts();
          } catch (e) {
            cb.onToast(`Could not read the approved feed hosts: ${describeDesktopError(e)}`);
            return;
          }
          const missing = hosts.filter((h) => !approved.includes(h));
          if (missing.length && !window.confirm(`Allow Folio Studio to download feeds from these ${missing.length} host${missing.length === 1 ? '' : 's'}?\n\n${missing.join('\n')}`)) return;
          for (const h of missing) {
            try {
              await approveFeedHost(h);
            } catch (e) {
              cb.onToast(`Could not approve ${h}: ${describeDesktopError(e)}`);
              return;
            }
          }
        }
        await runBusy(`Adding ${fresh.length} feeds…`, async () => {
          let ok = 0;
          const failed: string[] = [];
          for (const x of fresh) {
            const res = await subscribeFeed(x.norm.url);
            if ('error' in res) failed.push(x.title || x.norm.url);
            else ok++;
          }
          cb.onToast(`Added ${ok} feed${ok === 1 ? '' : 's'}${failed.length ? `; ${failed.length} could not be read: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''}` : ''}.`);
        });
      });
      fileInput.value = '';
    });
  };

  render();
}

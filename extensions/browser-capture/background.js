// Folio Studio capture: service worker. Runs batch saves one item at a time at a human pace,
// keeps the job in chrome.storage.local after every step (Chrome may stop this worker at any
// moment; an alarm wakes it and the job resumes where it was), talks to the local Folio Studio
// app on 127.0.0.1:23119, shows result counts on the toolbar button, and stores library
// proxies the user chose to learn. It never fetches anything the user did not pick.

// Chrome runs this as a service worker; Firefox loads the same files as background scripts.
if (typeof importScripts === 'function') importScripts('lib/core.js', 'lib/proxy.js', 'lib/job.js', 'lib/pages.js');

const FC = self.FolioCapture;
const CONNECTOR = 'http://127.0.0.1:23119/connector';
const JOB_KEY = 'folioJob';
// "Add next page" / "Add all pages": read here, so closing the popup does not drop the walk.
const WALK_KEY = 'folioWalk';
const ALARM = 'folio-job-watchdog';
const PDF_LIMIT = 36 * 1048576;
// Hosts the worker may fetch for content scripts (adapters' extraOrigins), and nothing else.
const WORKER_FETCH_HOSTS = ['scholar.googleusercontent.com'];

class DesktopOffline extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadJob() {
  return (await chrome.storage.local.get(JOB_KEY))[JOB_KEY] || null;
}

async function loadWalk() {
  return (await chrome.storage.local.get(WALK_KEY))[WALK_KEY] || null;
}

// Every change to the job (and to a page walk) goes through this queue, so a Pause or Stop
// pressed while a step runs is never overwritten by the step's result.
let jobQueue = Promise.resolve();
function queued(task) {
  const next = jobQueue.then(task);
  jobQueue = next.catch(() => null);
  return next;
}
function mutateJob(fn) {
  return queued(async () => {
    const job = await loadJob();
    if (!job) return null;
    fn(job);
    await chrome.storage.local.set({ [JOB_KEY]: job });
    return job;
  });
}
/** Changes the stored walk `id` (nothing when another walk replaced it or it was cleared). */
function mutateWalk(id, fn) {
  return queued(async () => {
    const walk = await loadWalk();
    if (!walk || walk.id !== id) return null;
    fn(walk);
    await chrome.storage.local.set({ [WALK_KEY]: walk });
    return walk;
  });
}

async function token() {
  const { folioToken } = await chrome.storage.local.get('folioToken');
  return typeof folioToken === 'string' ? folioToken : '';
}

/** Header-safe JSON (non-ASCII as \u escapes, which the desktop decodes). */
function asciiJson(v) {
  return JSON.stringify(v).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** POSTs to the desktop connector. Throws DesktopOffline when Folio Studio is not answering. */
async function desktop(path, body, opts) {
  const o = opts || {};
  const headers = Object.assign({ 'X-Folio-Connector': '1', 'X-Folio-Token': await token() }, o.headers || {});
  if (!o.raw) headers['Content-Type'] = 'application/json';
  let resp;
  try {
    resp = await fetch(`${CONNECTOR}/${path}`, { method: o.method || 'POST', headers, body: o.raw ? body : body === undefined ? undefined : JSON.stringify(body) });
  } catch (_) {
    throw new DesktopOffline('Folio Studio is not running on this computer. Start it, then press Resume.');
  }
  let json = null;
  try {
    json = await resp.json();
  } catch (_) {
    json = null;
  }
  return { status: resp.status, json };
}

function sendTab(tabId, msg) {
  return chrome.tabs.sendMessage(tabId, msg).catch(() => null);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** Downloads a PDF here (publisher CDNs the page cannot read). Needs host permission for it. */
async function workerPdf(url) {
  const allowed = await chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] }).catch(() => false);
  if (!allowed) return { error: 'the PDF is on another site the extension may not read', kind: 'html' };
  let resp;
  try {
    resp = await fetch(url, { credentials: 'include' });
  } catch (err) {
    return { error: `the PDF could not be downloaded (${err.message})`, kind: 'network' };
  }
  if (resp.status === 429 || resp.status === 503) return { error: `the site answered HTTP ${resp.status} (it is limiting requests)`, kind: 'throttle', status: resp.status, retryAfterMs: FC.retryAfterMs(resp.headers.get('retry-after'), Date.now()) };
  if (!resp.ok) return { error: `the publisher answered HTTP ${resp.status}`, kind: resp.status === 401 || resp.status === 403 ? 'html' : 'http' };
  const buf = new Uint8Array(await resp.arrayBuffer());
  if (buf.length > PDF_LIMIT) return { error: 'the PDF is larger than 36 MB', kind: 'size' };
  const head = new TextDecoder('latin1').decode(buf.slice(0, 1024));
  if (!head.includes('%PDF-')) return { error: 'the link returned a web page, not a PDF', kind: 'html' };
  return { bytes: buf };
}

async function setBadgeForJob(job) {
  if (!job || job.tabId == null) return;
  const s = FC.Job.summary(job);
  const text = job.status === 'running' ? `${s.total - s.left}/${s.total}` : job.status === 'paused' ? '||' : '';
  await chrome.action.setBadgeText({ tabId: job.tabId, text }).catch(() => {
    // The tab is gone: nothing to show.
  });
}

async function pauseWith(reason) {
  const job = await mutateJob((j) => FC.Job.pause(j, reason));
  await setBadgeForJob(job);
}

/**
 * The site is limiting requests: wait longer before the next one, or pause after several. A 403
 * also counts as a try of item `at`, which fails after a few.
 */
async function backOff(info, at) {
  const job = await mutateJob((j) => FC.Job.throttled(j, info, Date.now(), undefined, at));
  await setBadgeForJob(job);
}

async function stepRecord(job, i) {
  const it = job.items[i];
  const res = await sendTab(job.tabId, { type: 'FOLIO_FETCH_RECORD', adapterId: job.adapterId, key: it.key, meta: it.meta });
  if (!res) return pauseWith('The results page is not open any more. Open it again in the same tab, then press Resume.');
  if (res.challenge) return pauseWith(`${res.error} Folio stopped here so your library access is not blocked.`);
  if (res.throttle) return backOff(res, { type: 'record', index: i });
  await mutateJob((j) => FC.Job.siteAnswered(j));
  if (res.error || !res.raw) return mutateJob((j) => FC.Job.recordFailed(j, i, res.error || 'no record came back'));
  const { folioProxies } = await chrome.storage.local.get('folioProxies');
  const source = FC.unproxyUrl(it.meta.url || (/^https?:/.test(it.key) ? it.key : job.pageUrl), folioProxies || []);
  let reply;
  try {
    reply = await desktop('saveItems', { sessionID: job.sessionId, reservedSession: !!job.reservedSession, uri: job.pageUrl, target: job.target, items: [{ key: it.key, title: it.title, raw: res.raw, sourceUrl: source }] });
  } catch (err) {
    if (err instanceof DesktopOffline) return pauseWith(err.message);
    throw err;
  }
  if (reply.status === 401) return pauseWith('Folio Studio refused the connector token. Paste it again (Connector token below), then press Resume.');
  if (job.reservedSession && reply.json?.error === 'SESSION_NOT_FOUND') {
    return pauseWith('Folio Studio no longer has this save session. Cancel it and start a new save in the intended library.');
  }
  if (reply.status !== 201 || !reply.json) return mutateJob((j) => FC.Job.recordFailed(j, i, reply.json?.error || `Folio Studio answered HTTP ${reply.status}`));
  const items = reply.json.items || [];
  const item = items.find((x) => x.key === it.key) || items[0];
  return mutateJob((j) => FC.Job.recordSaved(j, i, item));
}

async function stepPdf(job, i) {
  const it = job.items[i];
  let url = it.pdfUrl;
  if (!url) {
    const res = await sendTab(job.tabId, { type: 'FOLIO_FIND_PDF', adapterId: job.adapterId, key: it.key, meta: it.meta });
    if (!res) return pauseWith('The results page is not open any more. Open it again in the same tab, then press Resume.');
    if (res.challenge) return pauseWith(`${res.error} Folio stopped here so your library access is not blocked.`);
    if (res.throttle) return backOff(res, { type: 'pdf', index: i });
    if (res.error) return mutateJob((j) => FC.Job.pdfResult(j, i, 'failed', { error: res.error }));
    if (!res.url) return mutateJob((j) => FC.Job.pdfResult(j, i, 'not-found'));
    url = res.url;
  }
  let got = await sendTab(job.tabId, { type: 'FETCH_FOLIO_PDF', url, maxBytes: PDF_LIMIT });
  let bytes = got && got.base64 ? base64ToBytes(got.base64) : null;
  if (!bytes && (!got || got.kind === 'network')) {
    got = await workerPdf(url);
    bytes = got.bytes || null;
  }
  if (got && got.kind === 'throttle') return backOff(got);
  await mutateJob((j) => FC.Job.siteAnswered(j));
  if (!bytes) {
    // A sign-in, terms or robot-check page: the user opens it and saves the PDF with one click.
    const outcome = got && (got.kind === 'html' || got.kind === 'network') ? 'needs-click' : 'failed';
    return mutateJob((j) => FC.Job.pdfResult(j, i, outcome, { url, error: got && got.error }));
  }
  let reply;
  try {
    reply = await desktop('saveAttachment', bytes, {
      raw: true,
      headers: { 'Content-Type': 'application/pdf', 'X-Metadata': asciiJson({ sessionID: job.sessionId, itemKey: it.key, url, title: it.title.slice(0, 200) }) },
    });
  } catch (err) {
    if (err instanceof DesktopOffline) return pauseWith(err.message);
    throw err;
  }
  const outcome = reply.status === 201 ? 'attached' : reply.status === 202 ? 'waiting' : reply.status === 200 && reply.json && reply.json.pdf === 'attached' ? 'attached' : reply.status === 200 ? 'skipped' : 'failed';
  return mutateJob((j) => FC.Job.pdfResult(j, i, outcome, { url, error: outcome === 'failed' ? `Folio Studio answered HTTP ${reply.status}` : '' }));
}

async function refreshProgress() {
  const job = await loadJob();
  if (!job) return null;
  try {
    const r = await desktop('sessionProgress', { sessionID: job.sessionId });
    if (r.status === 200 && r.json) return mutateJob((j) => FC.Job.applyProgress(j, r.json));
  } catch (_) {
    // Folio Studio closed after the save: the job keeps what it already knew.
  }
  return job;
}

let running = false;

async function runJob() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      let job = await loadJob();
      const act = FC.Job.nextAction(job);
      if (!act) break;
      await setBadgeForJob(job);
      if (act.type === 'finish') {
        await mutateJob((j) => FC.Job.finish(j, Date.now()));
        // Records sent as RIS/BibTeX are made by the app a moment later: read back the result.
        for (let n = 0; n < 3; n += 1) {
          await sleep(2000);
          const j = await refreshProgress();
          const s = j ? FC.Job.summary(j) : null;
          if (!s || (!s.pending && !s.pdfWaiting)) break;
        }
        await setBadgeForJob(await loadJob());
        break;
      }
      await sleep(FC.Job.delayFor(job, Date.now()));
      job = await loadJob();
      if (!job || job.status !== 'running') break;
      const again = FC.Job.nextAction(job);
      if (!again || again.type !== act.type || again.index !== act.index) continue;
      try {
        if (act.type === 'record') await stepRecord(job, act.index);
        else await stepPdf(job, act.index);
      } catch (err) {
        const message = (err && err.message) || String(err);
        await mutateJob((j) => (act.type === 'record' ? FC.Job.recordFailed(j, act.index, message) : FC.Job.pdfResult(j, act.index, 'failed', { error: message })));
      }
      await mutateJob((j) => {
        j.lastStepAt = Date.now();
      });
    }
  } finally {
    running = false;
  }
  await clearWatchdogWhenIdle();
}

function startWatchdog() {
  chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
}

/** The watchdog stops once neither a save nor a page walk is running. */
async function clearWatchdogWhenIdle() {
  const [job, walk] = await Promise.all([loadJob(), loadWalk()]);
  if ((!job || job.status !== 'running') && (!walk || walk.status !== 'running')) await chrome.alarms.clear(ALARM);
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name !== ALARM) return;
  runJob();
  runWalk();
});

// ---------------------------------------------------------------- more result pages

async function batchCap() {
  const { folioBatchCap } = await chrome.storage.local.get('folioBatchCap');
  const n = Number(folioBatchCap);
  return n >= 1 && n <= FC.MAX_BATCH_CAP ? Math.floor(n) : FC.DEFAULT_BATCH_CAP;
}

let walking = false;

/**
 * Reads further result pages for the stored walk, one at a time with paced pauses, and stores
 * the list after every page. Runs here (not in the popup) so closing the popup does not drop
 * it; a restarted worker carries on from the last stored page. Stop sets `stop` on the record.
 */
async function runWalk() {
  if (walking) return;
  walking = true;
  try {
    const w = await loadWalk();
    if (!w || w.status !== 'running') return;
    const state = { pages: w.pages, next: w.next, items: w.items };
    const res = await FC.walkPages(state, {
      all: w.all,
      cap: w.cap,
      pacing: w.pacing,
      wait: sleep,
      shouldStop: async () => {
        const cur = await loadWalk();
        return !cur || cur.id !== w.id || !!cur.stop;
      },
      load: async (url) => {
        const r = await sendTab(w.tabId, { type: 'FOLIO_LIST_PAGE', adapterId: w.adapterId, url });
        if (!r) throw new Error('the results tab did not answer; reload it');
        if (r.error) throw Object.assign(new Error(r.error), { code: r.challenge ? 'challenge' : r.throttle ? 'throttle' : '' });
        return r;
      },
      onPage: (st) =>
        mutateWalk(w.id, (cur) => {
          cur.pages = st.pages;
          cur.next = st.next;
          cur.items = st.items;
        }),
    });
    await mutateWalk(w.id, (cur) => {
      cur.status = 'done';
      cur.why = res.why;
      cur.text = FC.walkStopText(res, state, w.cap);
      cur.pages = state.pages;
      cur.next = state.next;
      cur.items = state.items;
      cur.stop = false;
    });
  } finally {
    walking = false;
  }
  // Started again (another walk replaced this one) while this one finished: run that one.
  const again = await loadWalk();
  if (again && again.status === 'running') return runWalk();
  await clearWatchdogWhenIdle();
}

/** Starts a walk from the popup's list (replacing an older walk). */
async function startWalk(spec) {
  const cur = await loadJob();
  if (cur && (cur.status === 'running' || cur.status === 'paused')) return { error: 'A save is running or paused. Finish or cancel it before loading more pages.' };
  if (!spec || typeof spec.next !== 'string' || !spec.next || !Array.isArray(spec.items)) return { error: 'There is no next page to read.' };
  const walk = {
    id: `fw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    tabId: spec.tabId,
    adapterId: String(spec.adapterId || ''),
    label: String(spec.label || ''),
    pageUrl: String(spec.pageUrl || ''),
    pacing: spec.pacing || null,
    cap: await batchCap(),
    all: !!spec.all,
    pages: Math.max(1, Number(spec.pages) || 1),
    next: spec.next,
    items: spec.items.slice(0, FC.MAX_BATCH_CAP).map((it) => ({ key: String(it.key), title: String(it.title || ''), meta: it.meta || {} })),
    status: 'running',
    stop: false,
    why: '',
    text: '',
  };
  await queued(() => chrome.storage.local.set({ [WALK_KEY]: walk }));
  startWatchdog();
  runWalk();
  return { ok: true, walk };
}

async function learnProxy(rule) {
  const s = await chrome.storage.local.get(['folioLearnProxies', 'folioProxies']);
  if (!s.folioLearnProxies) return;
  const merged = FC.mergeProxyRule(s.folioProxies || [], rule);
  if (!merged.changed) return;
  await chrome.storage.local.set({ folioProxies: merged.rules });
  try {
    await desktop('proxies', { proxies: merged.rules });
  } catch (_) {
    // Folio Studio is closed: the popup sends the list again when you open it.
  }
}

/**
 * "Save snapshot": the tab's page as one HTML file, sent to Folio Studio. When the last save in
 * this tab was the single item of this very page, finished in the last 30 minutes, the snapshot
 * goes to that record; otherwise the desktop matches it by DOI or makes a web page record.
 */
async function saveSnapshot(tabId) {
  const snap = await sendTab(tabId, { type: 'FOLIO_SNAPSHOT' });
  if (!snap) return { error: 'This page cannot be saved (browser pages and the extension store do not allow it). Reload the page and try again.' };
  if (snap.error) return { error: `Not saved: ${snap.error}.` };
  const job = await loadJob();
  const body = { html: snap.html, url: snap.url, title: snap.title, doi: snap.doi || undefined };
  const link = FC.Job.snapshotTarget(job, tabId, snap.url, Date.now());
  if (link) Object.assign(body, link);
  let reply;
  try {
    reply = await desktop('saveSnapshot', body);
  } catch (err) {
    if (err instanceof DesktopOffline) return { error: 'Folio Studio is not running on this computer. Start it and press Save snapshot again.' };
    throw err;
  }
  if (reply.status === 401) return { error: 'Folio Studio refused the connector token. Paste it again in Settings.' };
  if (reply.status === 413) return { error: 'The page is too large to save as a snapshot.' };
  if (reply.status === 404) return { error: 'This version of Folio Studio does not save snapshots yet. Update the app.' };
  if (reply.status !== 201 || !reply.json) return { error: `Folio Studio answered HTTP ${reply.status}${reply.json && reply.json.error ? ` (${reply.json.error})` : ''}.` };
  return { ok: true, createdRecord: !!reply.json.createdRecord, sizeBytes: reply.json.sizeBytes || snap.html.length, images: snap.images, imagesSkipped: snap.imagesSkipped, stylesSkipped: snap.stylesSkipped };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || sender.id !== chrome.runtime.id) return false;
  if (msg.type === 'FOLIO_PAGE_STATE' && sender.tab && sender.tab.id != null) {
    const tabId = sender.tab.id;
    const multi = msg.mode === 'multiple' && msg.count > 1;
    chrome.action.setBadgeText({ tabId, text: multi ? (msg.count > 99 ? '99+' : String(msg.count)) : '' }).catch(() => {
      // The tab closed meanwhile.
    });
    chrome.action.setTitle({ tabId, title: multi ? `Save ${msg.count} results from ${msg.label} to Folio Studio` : msg.label ? `Save to Folio Studio (${msg.label})` : 'Save to Folio Studio' }).catch(() => {
      // The tab closed meanwhile.
    });
    return false;
  }
  if (msg.type === 'FOLIO_PROXY_OFFER' && sender.tab && sender.tab.id != null && typeof msg.proxyHost === 'string') {
    const tabId = sender.tab.id;
    // Only marks the button; the page is reopened when the user presses the popup's offer.
    chrome.action.getBadgeText({ tabId }).then((text) => {
      if (text) return null;
      chrome.action.setBadgeText({ tabId, text: '↪' });
      return chrome.action.setTitle({ tabId, title: `Save to Folio Studio. You can reopen this page through ${msg.proxyHost.slice(0, 100)}.` });
    }).catch(() => {
      // The tab closed meanwhile.
    });
    return false;
  }
  if (msg.type === 'FOLIO_PROXY_SEEN' && msg.rule) {
    learnProxy(msg.rule);
    return false;
  }
  if (msg.type === 'FOLIO_SW_FETCH' && typeof msg.url === 'string') {
    let host = '';
    try {
      host = new URL(msg.url).hostname;
    } catch (_) {
      host = '';
    }
    if (!WORKER_FETCH_HOSTS.includes(host)) {
      sendResponse({ error: 'the extension does not fetch that site for pages' });
      return false;
    }
    fetch(msg.url, { credentials: 'include' })
      .then(async (r) => sendResponse({ ok: r.ok, status: r.status, url: r.url, text: await r.text() }))
      .catch((err) => sendResponse({ error: `the record could not be fetched (${err.message}); allow the extension to read ${host} when the popup asks` }));
    return true;
  }
  if (msg.type === 'FOLIO_START_JOB') {
    queued(async () => {
      const cur = await loadJob();
      if (cur && (cur.status === 'running' || cur.status === 'paused')) return { error: 'Another save is still running or paused. Finish or cancel it first.' };
      const id = `fc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const job = FC.Job.create(Object.assign({}, msg.job, { id, sessionId: id }));
      if (!job.items.length) return { error: 'No items were selected.' };
      const reserved = await desktop('reserveSession', { sessionID: id, target: job.target });
      if (reserved.status === 200 && reserved.json?.sessionID === id) {
        job.reservedSession = true;
      } else if (reserved.status !== 404) {
        return { error: reserved.json?.error || `Folio Studio could not start the save (HTTP ${reserved.status}).` };
      }
      // Desktop versions without reserveSession still accept the original saveItems body.
      await chrome.storage.local.set({ [JOB_KEY]: job });
      await chrome.storage.local.remove([WALK_KEY, 'folioWalkPicks']);
      return { ok: true, job };
    }).then((result) => {
      if (result.ok) {
        startWatchdog();
        runJob();
      }
      sendResponse(result);
    }, (err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.type === 'FOLIO_JOB_CONTROL') {
    (async () => {
      let job = null;
      if (msg.action === 'clear') {
        const cur = await loadJob();
        if (cur && cur.status === 'running') return { error: 'Pause or cancel the save first.' };
        await chrome.storage.local.remove(JOB_KEY);
        return { ok: true, job: null };
      }
      if (msg.action === 'pause') job = await mutateJob((j) => FC.Job.pause(j, 'Paused by you.'));
      if (msg.action === 'resume') job = await mutateJob((j) => FC.Job.resume(j));
      if (msg.action === 'cancel') job = await mutateJob((j) => FC.Job.cancel(j));
      if (msg.action === 'retry') job = await mutateJob((j) => FC.Job.retryFailed(j));
      if (msg.action === 'pdf-done' && typeof msg.key === 'string') {
        job = await mutateJob((j) => {
          const i = j.items.findIndex((x) => x.key === msg.key);
          if (i >= 0) FC.Job.pdfResult(j, i, msg.outcome === 'attached' || msg.outcome === 'waiting' ? msg.outcome : 'failed', { error: msg.error || '' });
        });
      }
      if (msg.action === 'retarget' && msg.target) {
        const current = await loadJob();
        if (!current) return { error: 'There is no browser save to update.' };
        const r = await desktop('updateSession', { sessionID: current.sessionId, reservedSession: !!current.reservedSession, target: msg.target }).catch((e) => ({ status: 0, error: e.message }));
        if (current.reservedSession && r.json?.error === 'SESSION_NOT_FOUND') {
          return { error: 'Folio Studio no longer has this save session.', job: current };
        }
        if (r.status !== 200 && (current.reservedSession || r.status !== 400)) {
          return { error: r.error || r.json?.error || `Folio Studio could not update the save (HTTP ${r.status}).`, job: current };
        }
        // Older desktops return 400 before the first item. The new target goes with that item.
        job = await mutateJob((j) => {
          if (j.sessionId !== current.sessionId) return;
          j.target = r.json?.target || msg.target;
          if (r.status === 200) FC.Job.applyProgress(j, r.json);
        });
      }
      if (job && job.status === 'running') {
        startWatchdog();
        runJob();
      }
      await setBadgeForJob(job);
      return { ok: true, job };
    })().then(sendResponse, (err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.type === 'FOLIO_SAVE_SNAPSHOT' && typeof msg.tabId === 'number') {
    saveSnapshot(msg.tabId).then(sendResponse, (err) => sendResponse({ error: `Not saved: ${err.message}` }));
    return true;
  }
  if (msg.type === 'FOLIO_WALK_START') {
    startWalk(msg.walk).then(sendResponse, (err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.type === 'FOLIO_WALK_STOP') {
    loadWalk()
      .then((w) => (w && w.status === 'running' ? mutateWalk(w.id, (cur) => (cur.stop = true)) : w))
      .then((w) => sendResponse({ ok: true, walk: w }), (err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.type === 'FOLIO_JOB_REFRESH') {
    refreshProgress().then((job) => sendResponse({ job }), () => sendResponse({ job: null }));
    return true;
  }
  return false;
});

// Started (or restarted by Chrome) with a job or a page walk still running: carry on.
loadJob().then((job) => {
  if (job && job.status === 'running') {
    startWatchdog();
    runJob();
  }
});
loadWalk().then((walk) => {
  if (walk && walk.status === 'running') {
    startWatchdog();
    runWalk();
  }
});

// Folio Studio capture: the toolbar popup. Shows what the page offers, lets the user pick
// items (with "already in my library" marks from Folio Studio), starts a batch save in the
// service worker and shows its progress, pause, cancel, retry and final summary.

const FC = globalThis.FolioCapture;
const CONNECTOR = 'http://127.0.0.1:23119/connector';
// The connector stores PDFs up to 36 MB (MAX_CAPTURED_PDF in crates/folio-app/src/connector.rs).
const MAX_PDF_BYTES = 36 * 1024 * 1024;
const STAGES = ['', 'Unread', 'Top priority', 'Started reading', 'Interrupted', 'Read again', 'Finished reading', 'Browsed', 'Skim read', 'Interest only'];

const $ = (id) => document.getElementById(id);
let activeTab = null;
let page = null; // { adapterId, label, mode, pacing, extraOrigins, pageUrl, items }
const picks = new Map(); // key -> { on, pdf }
const existing = new Map(); // key -> { docId, match }

function el(tag, attrs, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

function showStatus(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

async function getToken() {
  const { folioToken } = await chrome.storage.local.get('folioToken');
  return typeof folioToken === 'string' ? folioToken : '';
}

async function desktopPost(path, body) {
  const resp = await fetch(`${CONNECTOR}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Folio-Connector': '1', 'X-Folio-Token': await getToken() },
    body: JSON.stringify(body),
  });
  let json = null;
  try {
    json = await resp.json();
  } catch (_) {
    json = null;
  }
  return { status: resp.status, json };
}

async function checkToken(token) {
  try {
    const resp = await fetch(`${CONNECTOR}/ping`, { headers: { 'X-Folio-Token': token } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    return data.tokenAccepted ? 'ok' : 'refused';
  } catch {
    return 'offline';
  }
}

function fillStages(select, value) {
  select.replaceChildren(...STAGES.map((s) => el('option', { value: s, text: s || '(leave as Folio sets it)', selected: s === (value || '') })));
}

function readTarget(prefix) {
  const tags = $(`${prefix}tags`).value.split(',').map((t) => t.trim()).filter(Boolean);
  const stage = $(`${prefix}stage`).value;
  const note = $(`${prefix}note`).value.trim();
  const collection = $(`${prefix}collection`).value;
  const t = { tags };
  if (collection) t.collectionId = collection;
  if (stage) t.readingStage = stage;
  if (note) t.note = note;
  return t;
}

// Cache each request by scope. An unscoped response is only valid for the new-save picker.
const collections = new Map();
const collectionLoads = new WeakMap();

function loadCollections(sessionId = '') {
  if (collections.has(sessionId)) return collections.get(sessionId);
  const load = (async () => {
    try {
      const url = sessionId ? `${CONNECTOR}/collections?sessionID=${encodeURIComponent(sessionId)}` : `${CONNECTOR}/collections`;
      const resp = await fetch(url, { headers: { 'X-Folio-Connector': '1', 'X-Folio-Token': await getToken() } });
      if (!resp.ok) return null;
      const json = await resp.json();
      // Older desktop versions ignore the query parameter. Don't offer the active library's
      // collections for a different job when the server hasn't confirmed its scope.
      if (sessionId && json?.sessionID !== sessionId) return null;
      return FC.collectionOptions(json);
    } catch (_) {
      return null;
    }
  })();
  collections.set(sessionId, load);
  void load.then((result) => {
    if (!result && collections.get(sessionId) === load) collections.delete(sessionId);
  });
  return load;
}

/** Fills a collection picker; `value` undefined means the current selection in Folio. */
async function fillCollections(select, value, sessionId = '') {
  select.disabled = true;
  const load = loadCollections(sessionId);
  collectionLoads.set(select, load);
  const got = await load;
  if (collectionLoads.get(select) !== load) return;
  const want = value === undefined ? (got && got.selectedId) || '' : value || '';
  const opts = [el('option', { value: '', text: 'My library (no collection)', selected: want === '' })];
  for (const c of (got && got.list) || []) opts.push(el('option', { value: c.id, text: c.label, selected: c.id === want }));
  if (want && !(got && got.list.some((c) => c.id === want))) opts.push(el('option', { value: want, text: got ? '(a collection Folio Studio no longer lists)' : 'Keep the current collection', selected: true }));
  select.replaceChildren(...opts);
  select.disabled = !got;
  select.title = got ? '' : sessionId
    ? 'The collections for this save are unavailable. The current collection will be kept.'
    : 'Folio Studio is not running or refused the token, so its collections cannot be listed.';
}

async function batchCap() {
  const { folioBatchCap } = await chrome.storage.local.get('folioBatchCap');
  const n = Number(folioBatchCap);
  return n >= 1 && n <= FC.MAX_BATCH_CAP ? Math.floor(n) : FC.DEFAULT_BATCH_CAP;
}

// ---------------------------------------------------------------- picker

function subLine(it) {
  const m = it.meta || {};
  const bits = [];
  if (m.year) bits.push(String(m.year));
  if (m.authors && m.authors.length) bits.push(m.authors.slice(0, 2).join('; '));
  if (m.doi) bits.push(`DOI ${m.doi}`);
  return bits.join(' · ');
}

async function renderPicker() {
  const list = $('item-list');
  const cap = await batchCap();
  list.replaceChildren(
    ...page.items.map((it, i) => {
      const p = picks.get(it.key);
      const ex = existing.get(it.key);
      const id = `pick-${i}`;
      const pdfOk = it.meta && it.meta.hasPdf !== false;
      return el(
        'li',
        {},
        el('input', { type: 'checkbox', id, checked: p.on, onchange: (e) => { p.on = e.target.checked; renderCount(cap); savePicks(); } }),
        el(
          'label',
          { for: id, class: 'main' },
          el('span', { class: 'title' }, ex ? el('span', { class: 'badge dup', text: 'In library' }) : null, it.title || it.key),
          el('span', { class: 'sub', text: subLine(it) })
        ),
        el('label', { class: 'pdf', title: pdfOk ? 'Also save the PDF' : 'The page shows no PDF for this item' }, el('input', { type: 'checkbox', checked: p.pdf && pdfOk, disabled: !pdfOk, 'aria-label': `Save the PDF of ${it.title || it.key}`, onchange: (e) => { p.pdf = e.target.checked; savePicks(); } }), 'PDF')
      );
    })
  );
  $('sel-new').hidden = existing.size === 0;
  renderCount(cap);
}

function renderCount(cap) {
  const n = Array.from(picks.values()).filter((p) => p.on).length;
  $('sel-count').textContent = `${n} of ${page.items.length} selected`;
  const over = n > cap;
  $('cap-warning').hidden = !over;
  $('cap-warning').textContent = over ? `At most ${cap} items can be saved at once (Settings). Unselect ${n - cap}, or save the rest afterwards.` : '';
  $('save-btn').disabled = n === 0 || over;
  $('save-btn').textContent = n === 1 ? 'Save 1 item' : `Save ${n} items`;
}

async function markExisting() {
  const items = page.items.map((it) => ({ key: it.key, doi: (it.meta && it.meta.doi) || '', title: it.title, year: (it.meta && it.meta.year) || null }));
  try {
    const r = await desktopPost('checkExisting', { items });
    if (r.status !== 200 || !r.json) return;
    for (const e of r.json.existing || []) {
      // Items marked before (an earlier page) keep the choice the user made since.
      // So do items whose choice was kept from before this window opened (a page walk).
      const known = existing.has(e.key) || decided.has(e.key);
      existing.set(e.key, e);
      const p = picks.get(e.key);
      if (p && !known) p.on = false;
    }
    savePicks();
    if (existing.size) showStatus(`${existing.size} of these ${existing.size === 1 ? 'is' : 'are'} already in your library and ${existing.size === 1 ? 'was' : 'were'} unselected.`);
    await renderPicker();
  } catch (_) {
    showStatus('Folio Studio is not running, so items already in your library are not marked.', true);
  }
}

/** A tab showing a PDF has no page to read: offer to save it with its file name. */
function pdfTabPage(tab) {
  const name = FC.safeDecode(tab.url.split(/[?#]/)[0].split('/').pop() || 'document.pdf').replace(/\.pdf$/i, '');
  const doi = FC.cleanDoi(FC.safeDecode(tab.url));
  const title = (tab.title && !/\.pdf$/i.test(tab.title) ? tab.title : name).trim();
  return { adapterId: 'pdf-tab', label: 'PDF in this tab', mode: 'single', pageUrl: tab.url, items: [{ key: tab.url, title, meta: { doi, hasPdf: true, pdfUrl: tab.url } }] };
}

async function blobToBase64(blob) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

/** Downloads a PDF from here (the open tab's own site, which the user just clicked on). */
async function downloadHere(url) {
  try {
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) return { error: `the publisher answered HTTP ${resp.status}` };
    const blob = await resp.blob();
    if (blob.size > MAX_PDF_BYTES) return { error: 'the PDF is larger than 36 MB' };
    const head = new TextDecoder('latin1').decode(await blob.slice(0, 1024).arrayBuffer());
    if (!head.includes('%PDF-')) return { error: 'the link returned a web page, not a PDF (finish signing in or the robot check in the tab first)' };
    return { blob };
  } catch (err) {
    return { error: `the PDF could not be downloaded (${err.message})` };
  }
}

/** The one-step save of a PDF tab (no batch): reference plus file in one request. */
async function savePdfTab(item, withPdf) {
  const payload = { items: [{ itemType: 'journalArticle', title: item.title, authors: [], url: item.key, DOI: item.meta.doi || undefined }] };
  let note = '';
  if (withPdf) {
    showStatus('Downloading the PDF…');
    const got = await downloadHere(item.key);
    if (got.blob) payload.items[0].pdfBase64 = await blobToBase64(got.blob);
    else note = ` The PDF was not saved: ${got.error}.`;
  }
  const t = readTarget('');
  const r = await desktopPost('saveItems', Object.assign(payload, { sessionID: `fc-tab-${Date.now().toString(36)}`, target: t }));
  if (r.status === 401) return showStatus('Folio Studio refused the token. Paste it again under Settings.', true);
  if (r.status !== 201 || !r.json) return showStatus(`Folio Studio answered HTTP ${r.status}.`, true);
  const it = (r.json.items || [])[0] || {};
  if (it.status === 'duplicate') return showStatus('This is already in your library; nothing new was saved.');
  if (it.status !== 'saved' && !r.json.saved) return showStatus(it.message || 'Folio Studio could not save this record.', true);
  const withFile = it.pdf === 'attached' || r.json.pdfs_attached ? ' with its PDF' : '';
  const filing = it.filingError ? ` ${it.filingError}` : '';
  showStatus(`Saved to your library${withFile}.${note}${filing}`, Boolean(note || filing));
}

async function startSave() {
  const chosen = page.items.filter((it) => picks.get(it.key).on);
  if (!chosen.length) return;
  // Permission for an extra site an adapter reads (asked here, while the click counts).
  if (page.extraOrigins && page.extraOrigins.length) {
    const ok = await chrome.permissions.request({ origins: page.extraOrigins }).catch(() => false);
    if (!ok) return showStatus(`${page.label} needs to read ${page.extraOrigins.join(', ')} to get the citations. Nothing was saved.`, true);
  }
  if (!(await getToken())) {
    $('settings-box').open = true;
    return showStatus('Paste the connector token from Folio Studio first (Settings).', true);
  }
  const wantPdfs = $('pdf-all').checked;
  if (page.adapterId === 'pdf-tab') return savePdfTab(chosen[0], wantPdfs);
  const job = {
    tabId: activeTab.id,
    adapterId: page.adapterId,
    adapterLabel: page.label,
    pageUrl: page.pageUrl,
    pacing: page.pacing,
    cap: await batchCap(),
    target: readTarget(''),
    items: chosen.map((it) => ({ key: it.key, title: it.title, meta: it.meta || {}, wantPdf: wantPdfs && picks.get(it.key).pdf && (it.meta || {}).hasPdf !== false })),
  };
  const r = await chrome.runtime.sendMessage({ type: 'FOLIO_START_JOB', job });
  if (!r || r.error) return showStatus((r && r.error) || 'The save could not start.', true);
  showStatus('');
  showProgress(r.job);
}

// ---------------------------------------------------------------- more result pages

// The service worker reads further pages (it keeps going when this window closes) and keeps
// the list in storage as `folioWalk`; the ticks are kept as `folioWalkPicks`, so a walk that
// finished while the window was closed comes back with the user's choices.
let walk = null; // { pages, next } of the list shown
let walkRun = null; // the worker's walk for this page, when there is one
let walking = false;
let selectNew = true; // tick for results from new pages (follows the last Select all / none)
const decided = new Set(); // keys whose tick was restored from an earlier window
let startedHere = ''; // id of the walk this window started
let announced = ''; // id of the finished walk whose result was shown

function walkIsMine(w) {
  return !!(w && activeTab && page && w.tabId === activeTab.id && w.pageUrl === page.pageUrl && w.adapterId === page.adapterId);
}

/** Keeps the ticks of the list a walk belongs to (nothing to keep without a walk). */
function savePicks() {
  if (!walkRun) return;
  chrome.storage.local.set({ folioWalkPicks: { walkId: walkRun.id, picks: Object.fromEntries(picks) } }).catch(() => {
    // Storage is full or gone: the ticks stay in this window only.
  });
}

async function setSelectNew(on) {
  selectNew = on;
  $('select-new-pages').checked = on;
  await chrome.storage.local.set({ folioSelectNew: on });
}

function renderPages(cap, text) {
  const box = $('pages-box');
  box.hidden = !(page && page.mode === 'multiple' && (walk.next || walk.pages > 1));
  const full = page.items.length >= cap;
  $('more-next').disabled = walking || !walk.next || full;
  $('more-all').disabled = walking || !walk.next || full;
  $('more-stop').hidden = !walking;
  $('more-next').title = full ? `The batch limit of ${cap} items is reached (Settings).` : walk.next ? '' : 'This is the last page.';
  $('pages-info').textContent = text || `${walk.pages} page${walk.pages === 1 ? '' : 's'} loaded · ${page.items.length} results`;
}

/** Shows the worker's walk: its list, with new results ticked as the user chose. */
async function showWalk(w) {
  const was = walking;
  walkRun = w;
  page.items = w.items;
  walk = { pages: w.pages, next: w.next };
  if (FC.pickNewItems(page.items, picks, selectNew)) savePicks();
  walking = w.status === 'running';
  const cap = await batchCap();
  renderPages(cap, walking ? `Reading page ${w.pages + 1}… ${page.items.length} results so far. You can close this window; Folio keeps reading.` : w.text);
  $('page-info').textContent = `${page.items.length} results found (${page.label}). Pick the ones to save.`;
  await renderPicker();
  // A walk seen running here (or started here) that is over: say why, and mark known items.
  if (!walking && w.id !== announced && (was || w.id === startedHere)) {
    announced = w.id;
    showStatus(w.text, ['challenge', 'throttle', 'error'].includes(w.why));
    markExisting();
  }
}

/** Asks the worker to read the next result page, or all of them, with pauses between pages. */
async function addPages(all) {
  if (walking || !walk || !walk.next) return;
  const r = await chrome.runtime.sendMessage({
    type: 'FOLIO_WALK_START',
    walk: { tabId: activeTab.id, adapterId: page.adapterId, label: page.label, pageUrl: page.pageUrl, pacing: page.pacing, pages: walk.pages, next: walk.next, items: page.items, all },
  });
  if (!r || r.error) return showStatus((r && r.error) || 'The extension did not answer.', true);
  walkRun = r.walk;
  startedHere = r.walk.id;
  savePicks();
  // Pages may have come in while the worker answered: show the stored walk as it is now.
  const { folioWalk } = await chrome.storage.local.get('folioWalk');
  await showWalk(walkIsMine(folioWalk) && folioWalk.id === r.walk.id ? folioWalk : r.walk);
}

async function showPicker() {
  $('progress').hidden = true;
  if (!activeTab || !activeTab.id) return;
  try {
    page = await chrome.tabs.sendMessage(activeTab.id, { type: 'FOLIO_DETECT' });
  } catch {
    page = null;
  }
  if ((!page || !page.items || !page.items.length) && /^https?:/i.test(activeTab.url || '') && /\.pdf($|[?#])|\/pdf\//i.test(activeTab.url)) page = pdfTabPage(activeTab);
  if (!page || !page.items || !page.items.length) {
    $('page-info').textContent = 'Nothing to save was found on this page. Reload it and try again.';
    return;
  }
  picks.clear();
  decided.clear();
  for (const it of page.items) picks.set(it.key, { on: page.items.length === 1 || page.mode === 'multiple', pdf: true });
  const n = page.items.length;
  $('page-info').textContent = n > 1 ? `${n} results found (${page.label}). Pick the ones to save.` : `${page.label}: ${page.items[0].title || page.items[0].key}`;
  $('picker').hidden = false;
  walk = { pages: 1, next: page.nextPage || '' };
  walkRun = null;
  walking = false;
  const { folioWalk, folioWalkPicks, folioSelectNew } = await chrome.storage.local.get(['folioWalk', 'folioWalkPicks', 'folioSelectNew']);
  selectNew = folioSelectNew !== false;
  $('select-new-pages').checked = selectNew;
  if (walkIsMine(folioWalk)) {
    // Pages read for this list earlier (perhaps after this window closed), with the ticks kept.
    if (folioWalkPicks && folioWalkPicks.walkId === folioWalk.id) {
      for (const [k, p] of Object.entries(folioWalkPicks.picks || {})) {
        picks.set(k, { on: !!p.on, pdf: p.pdf !== false });
        decided.add(k);
      }
    }
    await showWalk(folioWalk);
  } else {
    renderPages(await batchCap());
    await renderPicker();
  }
  markExisting();
}

// ---------------------------------------------------------------- progress

const STATE_TEXT = {
  queued: 'Waiting',
  saved: 'Saved; getting the PDF next',
  skipped: 'Skipped',
};

function docText(it) {
  if (it.state === 'failed') return it.error || 'Failed';
  if (it.docStatus === 'duplicate') return 'Already in your library';
  if (it.docStatus === 'pending') return 'Saved (Folio Studio is adding it)';
  if (it.docStatus === 'saved') return 'Saved';
  return STATE_TEXT[it.state] || '';
}

function pdfText(it) {
  return {
    attached: 'PDF attached',
    waiting: 'PDF received; stored when the record is ready',
    'needs-click': 'PDF needs your click: open it, then use "Attach this PDF"',
    'not-found': 'No PDF link found',
    failed: `PDF not saved${it.error ? `: ${it.error}` : ''}`,
    skipped: '',
    todo: '',
    none: '',
  }[it.pdf];
}

function renderJob(job) {
  const s = FC.Job.summary(job);
  const doneCount = s.total - s.left;
  $('bar-fill').style.width = `${s.total ? Math.round((100 * doneCount) / s.total) : 0}%`;
  const backoffText = job.status === 'running' && job.backoffNote && job.backoffUntil > Date.now() ? ` ${job.backoffNote}` : '';
  const head = job.status === 'running' ? `Saving from ${job.adapterLabel}: ${doneCount} of ${s.total} done. Pausing between items so the site is not overloaded.${backoffText}` : job.status === 'paused' ? `Paused: ${doneCount} of ${s.total} done.` : job.status === 'cancelled' ? `Cancelled. ${FC.Job.summaryText(job)}.` : `Finished. ${FC.Job.summaryText(job)}.`;
  $('job-head').textContent = head + (job.truncated ? ' (Only the first items were taken: the batch limit is set in Settings.)' : '');
  $('job-pause').hidden = !(job.status === 'paused' && job.pauseReason);
  $('job-pause').textContent = job.pauseReason || '';
  $('job-pause-btn').hidden = job.status !== 'running';
  $('job-resume-btn').hidden = job.status !== 'paused';
  $('job-cancel-btn').hidden = !(job.status === 'running' || job.status === 'paused');
  $('job-retry-btn').hidden = !(s.failed || s.pdfFailed) || job.status === 'running';
  $('job-clear-btn').hidden = job.status === 'running';
  $('job-list').replaceChildren(
    ...job.items.map((it) => {
      const bad = it.state === 'failed';
      const ok = it.docStatus === 'saved' || it.docStatus === 'pending';
      const badge = bad ? el('span', { class: 'badge fail', text: 'Failed' }) : it.docStatus === 'duplicate' ? el('span', { class: 'badge dup', text: 'In library' }) : ok ? el('span', { class: 'badge ok', text: 'Saved' }) : null;
      const pt = pdfText(it);
      return el(
        'li',
        {},
        el(
          'div',
          { class: 'main' },
          el('span', { class: 'title' }, badge, it.title || it.key),
          el('span', { class: `state${bad ? ' err' : ''}`, text: docText(it) }),
          it.filingError ? el('span', { class: 'state err', text: `${it.filingError} Choose a collection and select Apply to retry.` }) : null,
          pt ? el('span', { class: `state${it.pdf === 'failed' ? ' err' : ''}`, text: pt }) : null
        ),
        it.pdf === 'needs-click' && it.pdfUrl ? el('button', { type: 'button', class: 'secondary small', text: 'Open PDF', 'aria-label': `Open the PDF of ${it.title}`, onclick: () => chrome.tabs.create({ url: it.pdfUrl }) }) : null
      );
    })
  );
  // Attach a PDF the user opened (sign-in or robot check done by them) to its item.
  const waiting = job.items.filter((it) => it.pdf === 'needs-click');
  const onOtherTab = activeTab && activeTab.id !== job.tabId && /^https?:/i.test(activeTab.url || '');
  $('attach-box').hidden = !(waiting.length && onOtherTab);
  if (waiting.length && onOtherTab) {
    const sel = $('attach-item');
    const match = waiting.find((it) => it.pdfUrl && (activeTab.url === it.pdfUrl || activeTab.url.startsWith(it.pdfUrl.split('?')[0])));
    sel.replaceChildren(...waiting.map((it) => el('option', { value: it.key, text: it.title || it.key, selected: match === it })));
  }
}

let shownJobId = '';
let shownJob;
function showProgress(job) {
  shownJob = job;
  $('picker').hidden = true;
  $('progress').hidden = false;
  $('page-info').textContent = '';
  if (shownJobId !== job.id) {
    shownJobId = job.id;
    $('rt-tags').value = (job.target.tags || []).join(', ');
    fillStages($('rt-stage'), job.target.readingStage);
    $('rt-note').value = job.target.note || '';
    fillCollections($('rt-collection'), job.target.collectionId || '', job.sessionId);
  }
  renderJob(job);
}

async function control(action, extra) {
  const r = await chrome.runtime.sendMessage(Object.assign({ type: 'FOLIO_JOB_CONTROL', action }, extra || {}));
  if (!r || r.error) showStatus((r && r.error) || 'The extension did not answer.', true);
  return r;
}

async function attachOpenPdf() {
  const { folioJob: job } = await chrome.storage.local.get('folioJob');
  const key = $('attach-item').value;
  const it = job && job.items.find((x) => x.key === key);
  if (!it) return;
  showStatus('Downloading the PDF from this tab…');
  const got = await downloadHere(activeTab.url);
  if (!got.blob) return showStatus(`Not attached: ${got.error}.`, true);
  const meta = JSON.stringify({ sessionID: job.sessionId, itemKey: key, url: activeTab.url, title: it.title.slice(0, 200) }).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  try {
    const resp = await fetch(`${CONNECTOR}/saveAttachment`, { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-Folio-Connector': '1', 'X-Folio-Token': await getToken(), 'X-Metadata': meta }, body: got.blob });
    const outcome = resp.status === 201 || resp.status === 200 ? 'attached' : resp.status === 202 ? 'waiting' : 'failed';
    await control('pdf-done', { key, outcome, error: outcome === 'failed' ? `Folio Studio answered HTTP ${resp.status}` : '' });
    showStatus(outcome === 'failed' ? `Folio Studio did not take the PDF (HTTP ${resp.status}).` : 'PDF attached.', outcome === 'failed');
  } catch (_) {
    showStatus('Folio Studio is not running. Start it and try again.', true);
  }
}

// ---------------------------------------------------------------- settings

async function renderProxies() {
  const { folioProxies, folioLearnProxies, folioProxyOnCampus } = await chrome.storage.local.get(['folioProxies', 'folioLearnProxies', 'folioProxyOnCampus']);
  $('learn-proxies').checked = !!folioLearnProxies;
  $('proxy-campus').checked = !!folioProxyOnCampus;
  const list = folioProxies || [];
  $('proxy-list').replaceChildren(
    ...list.map((r, i) =>
      el(
        'li',
        {},
        el('span', { text: `${r.kind === 'openathens' ? 'OpenAthens' : 'EZproxy'}: ${r.proxyHost} (${(r.hosts || []).length} site${(r.hosts || []).length === 1 ? '' : 's'})` }),
        r.loginPrefix
          ? el(
              'label',
              { class: 'check' },
              el('input', {
                type: 'checkbox',
                checked: !!r.autoRedirect,
                onchange: async (e) => {
                  const next = list.map((x, j) => (j === i ? Object.assign({}, x, { autoRedirect: e.target.checked }) : x));
                  await chrome.storage.local.set({ folioProxies: next });
                  await syncProxies(next);
                  showStatus(e.target.checked ? `On the sites you reached through ${r.proxyHost}, this popup offers to reopen the page through it.` : `No more offers to reopen pages through ${r.proxyHost}.`);
                  renderProxies();
                },
              }),
              'Offer to reopen these sites through it'
            )
          : null,
        el('button', {
          type: 'button',
          class: 'secondary small',
          text: 'Remove',
          'aria-label': `Remove proxy ${r.proxyHost}`,
          onclick: async () => {
            const next = list.filter((_, j) => j !== i);
            await chrome.storage.local.set({ folioProxies: next });
            await syncProxies(next);
            renderProxies();
          },
        })
      )
    )
  );
}

async function syncProxies(list) {
  try {
    const r = await desktopPost('proxies', { proxies: list });
    if (r.status !== 200) showStatus(`Folio Studio did not take the proxy list (HTTP ${r.status}).`, true);
  } catch (_) {
    // Folio Studio is closed: the list is sent again the next time the popup opens.
  }
}

// ---------------------------------------------------------------- proxy offer

let offer = null;

async function showProxyOffer() {
  $('proxy-offer').hidden = true;
  if (!activeTab || !activeTab.url) return;
  const s = await chrome.storage.local.get(['folioProxies', 'folioProxyOnCampus', 'folioProxyReopened']);
  offer = FC.proxyOffer(activeTab.url, s.folioProxies || [], { onCampus: !!s.folioProxyOnCampus, reopened: s.folioProxyReopened || {} });
  if (!offer) return;
  $('proxy-offer').hidden = false;
  $('proxy-offer-go').hidden = !!offer.bounced;
  $('proxy-offer-text').textContent = offer.bounced
    ? `You reopened this site through ${offer.rule.proxyHost} a moment ago and are back on the publisher's own page, so the proxy probably sent you here (for example because you are on campus). Folio will not offer it again for this site for 30 minutes.`
    : `You reached this site through your library proxy before. Reopen this page through ${offer.rule.proxyHost} for your library's access?`;
}

$('proxy-offer-go').addEventListener('click', async () => {
  if (!offer || !offer.url || !activeTab) return;
  const host = new URL(activeTab.url).hostname;
  const { folioProxyReopened } = await chrome.storage.local.get('folioProxyReopened');
  await chrome.storage.local.set({ folioProxyReopened: FC.noteProxyReopen(folioProxyReopened || {}, host) });
  await chrome.tabs.update(activeTab.id, { url: offer.url });
  window.close();
});
$('proxy-offer-no').addEventListener('click', () => {
  $('proxy-offer').hidden = true;
});
$('proxy-campus').addEventListener('change', async (e) => {
  await chrome.storage.local.set({ folioProxyOnCampus: e.target.checked });
  showStatus(e.target.checked ? 'On campus: no offers to reopen pages through your proxy until you clear this.' : 'Off campus: offers to reopen pages through your proxy are back on for the proxies you chose.');
  showProxyOffer();
});

// ---------------------------------------------------------------- wiring

$('sel-all').addEventListener('click', async () => {
  for (const p of picks.values()) p.on = true;
  savePicks();
  await setSelectNew(true);
  await renderPicker();
});
$('sel-none').addEventListener('click', async () => {
  for (const p of picks.values()) p.on = false;
  savePicks();
  await setSelectNew(false);
  await renderPicker();
});
$('sel-new').addEventListener('click', async () => {
  for (const [k, p] of picks) p.on = !existing.has(k);
  savePicks();
  await renderPicker();
});
$('select-new-pages').addEventListener('change', (e) => {
  setSelectNew(e.target.checked);
});
$('more-next').addEventListener('click', () => {
  addPages(false).catch((err) => showStatus(`The next page could not be read (${err.message}).`, true));
});
$('more-all').addEventListener('click', () => {
  addPages(true).catch((err) => showStatus(`The pages could not be read (${err.message}).`, true));
});
$('more-stop').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'FOLIO_WALK_STOP' }).catch(() => {
    // The worker is restarting; it reads the stored walk again and Stop can be pressed again.
  });
});
$('save-btn').addEventListener('click', () => {
  startSave().catch((err) => showStatus(`The save could not start (${err.message}).`, true));
});
$('job-pause-btn').addEventListener('click', () => control('pause'));
$('job-resume-btn').addEventListener('click', () => control('resume'));
$('job-cancel-btn').addEventListener('click', () => control('cancel'));
$('job-retry-btn').addEventListener('click', () => control('retry'));
$('job-clear-btn').addEventListener('click', async () => {
  const r = await control('clear');
  if (r && r.ok) {
    shownJobId = '';
    shownJob = undefined;
    showPicker();
  }
});
$('attach-btn').addEventListener('click', () => {
  attachOpenPdf().catch((err) => showStatus(`Not attached (${err.message}).`, true));
});
$('retarget-box').addEventListener('toggle', () => {
  if (!$('retarget-box').open || !shownJob) return;
  collections.delete(shownJob.sessionId);
  fillCollections($('rt-collection'), shownJob.target.collectionId || '', shownJob.sessionId);
});
$('rt-apply').addEventListener('click', async () => {
  if (!shownJob) return;
  const target = readTarget('rt-');
  if ($('rt-collection').disabled) {
    if (shownJob.target.collectionId) target.collectionId = shownJob.target.collectionId;
    else delete target.collectionId;
  }
  const r = await control('retarget', { target });
  if (r && r.ok) showStatus('Save target updated.');
});
$('snapshot-btn').addEventListener('click', async () => {
  if (!activeTab || activeTab.id == null) return;
  const btn = $('snapshot-btn');
  btn.disabled = true;
  showStatus('Saving a snapshot of this page…');
  const r = await chrome.runtime.sendMessage({ type: 'FOLIO_SAVE_SNAPSHOT', tabId: activeTab.id }).catch((err) => ({ error: `Not saved: ${err.message}` }));
  btn.disabled = false;
  if (!r || r.error) return showStatus((r && r.error) || 'Not saved.', true);
  const kb = Math.max(1, Math.round(r.sizeBytes / 1024));
  const left = [];
  if (r.imagesSkipped) left.push(`${r.imagesSkipped} image${r.imagesSkipped === 1 ? '' : 's'} left out (too large or not readable)`);
  if (r.stylesSkipped) left.push(`${r.stylesSkipped} stylesheet${r.stylesSkipped === 1 ? '' : 's'} from other sites left out`);
  showStatus(`Snapshot saved (${kb} KB${r.images ? `, ${r.images} image${r.images === 1 ? '' : 's'}` : ''})${r.createdRecord ? ' as a new web page record' : ''}.${left.length ? ` ${left.join('; ')}.` : ''}`);
});

$('token-save').addEventListener('click', async () => {
  const token = $('token-input').value.trim();
  await chrome.storage.local.set({ folioToken: token });
  const result = await checkToken(token);
  if (result === 'ok') {
    showStatus('Token accepted. You can save pages now.');
    collections.clear();
    fillCollections($('collection'));
  }
  else if (result === 'refused') showStatus('Folio Studio refused this token. Copy it again from Configuration, section 5.', true);
  else showStatus('Folio Studio is not running, so the token could not be checked.', true);
});
$('cap-input').addEventListener('change', async (e) => {
  const n = Math.max(1, Math.min(FC.MAX_BATCH_CAP, Math.floor(Number(e.target.value) || FC.DEFAULT_BATCH_CAP)));
  e.target.value = String(n);
  await chrome.storage.local.set({ folioBatchCap: n });
  if (page && !$('picker').hidden) renderCount(n);
});
const ALL_SITES = { origins: ['https://*/*', 'http://*/*'] };
$('pdf-servers').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const ok = await chrome.permissions.request(ALL_SITES).catch(() => false);
    e.target.checked = !!ok;
    showStatus(ok ? 'PDFs on publisher file servers are now downloaded with your login, only for items you save.' : 'Not allowed: PDFs on other servers go to "needs your click".', !ok);
  } else {
    await chrome.permissions.remove(ALL_SITES).catch(() => false);
    showStatus('The extension no longer reads publisher file servers.');
  }
});
$('learn-proxies').addEventListener('change', async (e) => {
  await chrome.storage.local.set({ folioLearnProxies: e.target.checked });
  showStatus(e.target.checked ? 'Folio will note library proxy addresses (EZproxy, OpenAthens) of pages you open, and nothing else.' : 'Proxy learning is off. Learned proxies stay until you remove them.');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.folioWalk && walkIsMine(changes.folioWalk.newValue) && !$('picker').hidden) showWalk(changes.folioWalk.newValue);
  if (!changes.folioJob) return;
  const job = changes.folioJob.newValue;
  if (job) showProgress(job);
});

async function init() {
  const token = await getToken();
  $('token-input').value = token;
  $('cap-input').value = String(await batchCap());
  fillStages($('stage'), '');
  if (token) fillCollections($('collection'));
  if (!token) {
    $('settings-box').open = true;
    showStatus('Paste the connector token from Folio Studio to start saving.', true);
  }
  renderProxies();
  $('pdf-servers').checked = await chrome.permissions.contains(ALL_SITES).catch(() => false);
  const { folioProxies, folioLearnProxies } = await chrome.storage.local.get(['folioProxies', 'folioLearnProxies']);
  if (token && folioLearnProxies && (folioProxies || []).length) syncProxies(folioProxies);
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $('snapshot-box').hidden = !(activeTab && /^https?:/i.test(activeTab.url || '') && !/\.pdf($|[?#])/i.test(activeTab.url || ''));
  showProxyOffer();
  const { folioJob } = await chrome.storage.local.get('folioJob');
  // A finished save from another page is put away, unless a PDF still waits for a click.
  const finished = folioJob && (folioJob.status === 'done' || folioJob.status === 'cancelled');
  const stale = finished && !folioJob.items.some((it) => it.pdf === 'needs-click') && (!activeTab || activeTab.id !== folioJob.tabId || activeTab.url !== folioJob.pageUrl);
  if (stale) {
    await chrome.runtime.sendMessage({ type: 'FOLIO_JOB_CONTROL', action: 'clear' }).catch(() => null);
  } else if (folioJob) {
    showProgress(folioJob);
    if (folioJob.status === 'done' || folioJob.status === 'cancelled') chrome.runtime.sendMessage({ type: 'FOLIO_JOB_REFRESH' }).catch(() => {
      // The worker is restarting; the stored state is shown meanwhile.
    });
    return;
  }
  await showPicker();
}

init();

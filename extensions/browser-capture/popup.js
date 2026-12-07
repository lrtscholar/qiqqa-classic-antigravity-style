const CONNECTOR = 'http://127.0.0.1:23119/connector';
let capturedPayload = null;

const statusEl = document.getElementById('status');
function showStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

async function getToken() {
  const { folioToken } = await chrome.storage.local.get('folioToken');
  return typeof folioToken === 'string' ? folioToken : '';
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

async function init() {
  const token = await getToken();
  document.getElementById('token-input').value = token;
  if (!token) {
    document.getElementById('token-box').open = true;
    showStatus('Paste the connector token from Folio Studio to start saving.', true);
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    capturedPayload = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_FOLIO_META' });
    const item = capturedPayload?.items?.[0];
    if (item) {
      document.getElementById('preview').textContent =
        `${item.title}\n${(item.authors || []).slice(0, 3).join('; ')}${item.DOI ? ` · DOI: ${item.DOI}` : ''}`;
    }
  } catch {
    document.getElementById('preview').textContent = 'Reload the page to read its metadata.';
  }
}

document.getElementById('token-save').addEventListener('click', async () => {
  const token = document.getElementById('token-input').value.trim();
  await chrome.storage.local.set({ folioToken: token });
  const result = await checkToken(token);
  if (result === 'ok') showStatus('Token accepted. You can save pages now.');
  else if (result === 'refused') showStatus('Folio Studio refused this token. Copy it again from Configuration, section 5.', true);
  else showStatus('Folio Studio is not running, so the token could not be checked.', true);
});

document.getElementById('save-btn').addEventListener('click', async () => {
  if (!capturedPayload) {
    showStatus('No metadata found on this page.', true);
    return;
  }
  const token = await getToken();
  if (!token) {
    document.getElementById('token-box').open = true;
    showStatus('Paste the connector token first.', true);
    return;
  }
  showStatus('Sending to Folio Studio on this computer...');
  try {
    const resp = await fetch(`${CONNECTOR}/saveItems`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Folio-Connector': '1', 'X-Folio-Token': token },
      body: JSON.stringify(capturedPayload),
    });
    if (resp.status === 401) {
      document.getElementById('token-box').open = true;
      showStatus('Folio Studio refused the token. Copy it again from Configuration, section 5.', true);
      return;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const n = data.saved ?? 0;
    showStatus(`Saved ${n} item${n === 1 ? '' : 's'} to your library.`);
  } catch (err) {
    showStatus(`Folio Studio is not answering (${err.message}). Start Folio Studio and try again.`, true);
  }
});

init();

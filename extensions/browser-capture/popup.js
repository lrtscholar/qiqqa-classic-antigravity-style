const CONNECTOR_URL = 'http://127.0.0.1:23119/connector/saveItems';
let capturedPayload = null;

async function init() {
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
    document.getElementById('preview').textContent = 'Reload page to extract scholarly metadata.';
  }
}

document.getElementById('save-btn').addEventListener('click', async () => {
  const statusEl = document.getElementById('status');
  if (!capturedPayload) return;
  statusEl.textContent = 'Sending to local Folio Studio (127.0.0.1:23119)...';
  try {
    const resp = await fetch(CONNECTOR_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Folio-Connector': '1' },
      body: JSON.stringify(capturedPayload),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    statusEl.textContent = `Saved ${data.saved ?? 1} item(s) locally!`;
  } catch (err) {
    statusEl.style.color = '#9a3412';
    statusEl.textContent = `Folio Studio connector offline (${err.message}). Start Folio Studio or folio-cli connector.`;
  }
});

init();

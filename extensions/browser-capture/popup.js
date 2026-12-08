const CONNECTOR = 'http://127.0.0.1:23119/connector';
// The connector stores PDFs up to 36 MB (see MAX_CAPTURED_PDF in crates/folio-app/src/connector.rs).
const MAX_PDF_BYTES = 36 * 1024 * 1024;
let capturedPayload = null;
let activeTab = null;
let pageIsPdf = false;

const statusEl = document.getElementById('status');
/** decodeURIComponent that keeps the raw text when an address holds a stray "%" (it would throw). */
function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch (_) {
    return s;
  }
}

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

/** A tab showing a PDF has no page metadata; save it under its file name and let Folio look up the details. */
function payloadForPdfTab(tab) {
  const name = safeDecode((tab.url.split(/[?#]/)[0].split('/').pop() || 'document.pdf')).replace(/\.pdf$/i, '');
  const doi = /10\.\d{4,9}\/[^\s?#]+/.exec(safeDecode(tab.url));
  return {
    items: [{ itemType: 'journalArticle', title: (tab.title && !/\.pdf$/i.test(tab.title) ? tab.title : name).trim(), authors: [], url: tab.url, pdfUrl: tab.url, DOI: doi ? doi[0] : undefined }],
  };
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

/** Downloads the PDF: in the page when a content script runs there, else here (the tab's own PDF). */
async function downloadPdf(url) {
  if (!pageIsPdf && activeTab?.id) {
    try {
      const res = await chrome.tabs.sendMessage(activeTab.id, { type: 'FETCH_FOLIO_PDF', url, maxBytes: MAX_PDF_BYTES });
      if (res && (res.base64 || res.error)) return res;
    } catch {
      // Fall through and try from the popup.
    }
  }
  try {
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) return { error: `the publisher answered HTTP ${resp.status}` };
    const blob = await resp.blob();
    if (blob.size > MAX_PDF_BYTES) return { error: 'the PDF is larger than 36 MB' };
    const head = new TextDecoder('latin1').decode(await blob.slice(0, 1024).arrayBuffer());
    if (!head.includes('%PDF-')) return { error: 'the link returned a web page, not a PDF (sign in or open the PDF first)' };
    return { base64: await blobToBase64(blob), bytes: blob.size };
  } catch (err) {
    return { error: `the PDF could not be downloaded (${err.message})` };
  }
}

async function init() {
  const token = await getToken();
  document.getElementById('token-input').value = token;
  if (!token) {
    document.getElementById('token-box').open = true;
    showStatus('Paste the connector token from Folio Studio to start saving.', true);
  }
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab?.id) return;
  try {
    capturedPayload = await chrome.tabs.sendMessage(activeTab.id, { type: 'EXTRACT_FOLIO_META' });
  } catch {
    capturedPayload = null;
  }
  if (!capturedPayload && activeTab.url && /^https?:/i.test(activeTab.url) && /\.pdf($|[?#])|\/pdf\//i.test(activeTab.url)) {
    pageIsPdf = true;
    capturedPayload = payloadForPdfTab(activeTab);
  }
  const item = capturedPayload?.items?.[0];
  const preview = document.getElementById('preview');
  if (item) {
    preview.textContent =
      `${item.title}\n${(item.authors || []).slice(0, 3).join('; ')}${item.DOI ? ` · DOI: ${item.DOI}` : ''}` +
      (item.pdfUrl ? '\nPDF link found on this page.' : '\nNo PDF link on this page; only the reference is saved.');
    document.getElementById('with-pdf').disabled = !item.pdfUrl;
  } else {
    preview.textContent = 'Reload the page to read its metadata.';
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
  const payload = JSON.parse(JSON.stringify(capturedPayload));
  const item = payload.items[0];
  let pdfNote = '';
  if (document.getElementById('with-pdf').checked && item.pdfUrl) {
    showStatus('Downloading the PDF…');
    const pdf = await downloadPdf(item.pdfUrl);
    if (pdf.base64) item.pdfBase64 = pdf.base64;
    else pdfNote = ` The PDF was not saved: ${pdf.error}.`;
  }
  showStatus('Sending to Folio Studio on this computer...');
  try {
    const resp = await fetch(`${CONNECTOR}/saveItems`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Folio-Connector': '1', 'X-Folio-Token': token },
      body: JSON.stringify(payload),
    });
    if (resp.status === 401) {
      document.getElementById('token-box').open = true;
      showStatus('Folio Studio refused the token. Copy it again from Configuration, section 5.', true);
      return;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const n = data.saved ?? 0;
    if (item.pdfBase64 && !data.pdfs_attached) pdfNote = ' Folio Studio could not store the PDF; the reference was saved.';
    const withPdf = data.pdfs_attached ? ' with its PDF' : '';
    showStatus(`Saved ${n} item${n === 1 ? '' : 's'}${withPdf} to your library.${pdfNote}`, Boolean(pdfNote));
  } catch (err) {
    showStatus(`Folio Studio is not answering (${err.message}). Start Folio Studio and try again.`, true);
  }
});

init();

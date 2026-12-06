// Dedicated Tear-Off Multi-Window / Multi-Monitor Sioyek Portal Viewer
// Mounted automatically when window.location.search contains `?view=portal&doc=<id>&page=<n>`.

import {
  invokeDesktop,
  studioCasUrl,
  type NativeDocDetailPayload,
} from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function isPortalWindowMode(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'portal';
}

export async function mountTearOffPortalWindow() {
  const params = new URLSearchParams(window.location.search);
  const docId = params.get('doc') ?? '';
  let pageNum = Math.max(1, Number(params.get('page') ?? '1') || 1);
  let scale = 1.3;
  let theme: 'light' | 'dark' = 'light';
  let totalPages = pageNum;
  let docTitle = 'Synchronized Sioyek Portal';
  let blake3: string | null = null;

  const detail = docId
    ? await invokeDesktop<NativeDocDetailPayload>('get_document_detail', { docId })
    : null;
  if (detail) {
    docTitle = detail.document.title || docTitle;
    totalPages = Math.max(1, detail.document.page_or_spine_cnt || 1);
    blake3 = detail.document.content_blake3;
  }

  const root = document.getElementById('app');
  if (!root) return;

  const render = async () => {
    document.documentElement.setAttribute('data-theme', theme);
    root.innerHTML = `
      <div class="portal-window-shell">
        <div class="portal-header">
          <span>SIOYEK TEAR-OFF PORTAL · ${escapeHtml(docTitle.slice(0, 48))}</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="btn" id="pw-prev">←</button>
            <span style="font-family:var(--font-mono);font-size:11px;" id="pw-page">p.${pageNum} / ${totalPages}</span>
            <button class="btn" id="pw-next">→</button>
            <button class="btn" id="pw-zout">−</button>
            <span style="font-family:var(--font-mono);font-size:11px;">${Math.round(scale * 100)}%</span>
            <button class="btn" id="pw-zin">+</button>
            <button class="btn" id="pw-theme">${theme === 'light' ? 'Dark' : 'Light'}</button>
          </div>
        </div>
        <div class="reader-stage" style="text-align:center;">
          ${
            blake3
              ? `<div class="pdf-page-frame"><canvas id="pw-canvas" class="pdf-canvas-el"></canvas><div id="pw-text" class="pdf-text-layer"></div></div>`
              : `<div class="paper-sheet"><h2>${escapeHtml(docTitle)}</h2><p>Target Page ${pageNum} pinned in multi-monitor Sioyek Portal window. Open a local PDF in the main vault to stream high-DPI pages directly via <code>studio-pdf://</code>.</p></div>`
          }
        </div>
      </div>
    `;

    document.getElementById('pw-prev')?.addEventListener('click', () => {
      pageNum = Math.max(1, pageNum - 1);
      void render();
    });
    document.getElementById('pw-next')?.addEventListener('click', () => {
      pageNum = Math.min(totalPages, pageNum + 1);
      void render();
    });
    document.getElementById('pw-zout')?.addEventListener('click', () => {
      scale = Math.max(0.7, Number((scale - 0.15).toFixed(2)));
      void render();
    });
    document.getElementById('pw-zin')?.addEventListener('click', () => {
      scale = Math.min(2.5, Number((scale + 0.15).toFixed(2)));
      void render();
    });
    document.getElementById('pw-theme')?.addEventListener('click', () => {
      theme = theme === 'light' ? 'dark' : 'light';
      void render();
    });

    if (blake3) {
      const canvas = document.getElementById('pw-canvas') as HTMLCanvasElement | null;
      const textHost = document.getElementById('pw-text');
      if (canvas) {
        try {
          const handle = await loadPdfDocument(`portal-${docId}`, {
            url: studioCasUrl(blake3, 'pdf'),
          });
          totalPages = handle.numPages;
          const lbl = document.getElementById('pw-page');
          if (lbl) lbl.textContent = `p.${Math.min(pageNum, totalPages)} / ${totalPages}`;
          await renderPdfPageToCanvas(handle.doc, pageNum, canvas, {
            scale,
            textLayerHost: textHost,
          });
        } catch {
          // Graceful fallback if blob missing
        }
      }
    }
  };

  await render();
}

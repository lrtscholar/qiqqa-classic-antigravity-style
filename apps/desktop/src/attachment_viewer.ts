// Folio's own viewer for extra attachments: PDF pages (pdf.js), EPUB chapters (parsed by the
// desktop engine), and web snapshots. A snapshot is shown in a sandboxed frame without script
// permission and with a content policy that allows no scripts or network loads; the user can
// highlight text in it, stored as text-quote anchors (quote plus surrounding text).

import { invokeDesktop, isTauriRuntime } from './bridge';
import { attachmentHost, readAttachmentBytes, saveSnapshotHighlights, type AttachmentRecord, type SnapshotHighlightRec } from './attachments_core';
import { loadAttachmentBaseDir } from './attachment_prefs';
import { html, setHtml } from './html_util';
import { newId } from './new_id';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { SNAPSHOT_SANDBOX, locateQuote, quoteFromOffsets, segmentsFor, snapshotSrcdoc } from './snapshot_anchor';
import { openStudioModal } from './ui_modal';
import type { EpubChapterPayload } from './epub_reader';

export function openAttachmentViewer(a: AttachmentRecord, parentTitle: string): void {
  if (a.kind === 'snapshot' || a.ext === 'html' || a.ext === 'htm') return openSnapshotViewer(a, parentTitle);
  if (a.ext === 'epub') return openEpubViewer(a, parentTitle);
  if (a.ext === 'pdf') return openPdfViewer(a, parentTitle);
  attachmentHost().toast(`Folio cannot show ${a.ext.toUpperCase()} files itself; use "Open in another app".`);
}

function openPdfViewer(a: AttachmentRecord, parentTitle: string): void {
  let scale = 1.2;
  let disposed = false;
  const observers: IntersectionObserver[] = [];
  openStudioModal({
    id: 'att-viewer',
    title: `${a.title} · ${parentTitle.slice(0, 60)}`,
    width: '980px',
    onClose: () => {
      disposed = true;
      for (const o of observers) o.disconnect();
    },
    render: (body) => {
      setHtml(body, html`<div class="att-viewer">
        <div class="att-viewer-bar" role="toolbar" aria-label="Viewer">
          <button type="button" class="aug-small-btn" id="att-zoom-out" aria-label="Zoom out">−</button>
          <span id="att-zoom-lbl">${String(Math.round(scale * 100))}%</span>
          <button type="button" class="aug-small-btn" id="att-zoom-in" aria-label="Zoom in">+</button>
          <span class="att-note" id="att-pages-lbl">Loading…</span>
        </div>
        <div class="att-viewer-pages" id="att-pages" tabindex="0" aria-label="Pages"></div>
      </div>`);
      const pagesHost = body.querySelector<HTMLElement>('#att-pages')!;
      const label = body.querySelector<HTMLElement>('#att-pages-lbl')!;
      const draw = async () => {
        const bytes = await readAttachmentBytes(a);
        if (disposed) return;
        if (!bytes.ok) {
          label.textContent = `Could not open the file: ${bytes.error}`;
          return;
        }
        let handle: Awaited<ReturnType<typeof loadPdfDocument>>;
        try {
          handle = await loadPdfDocument(`att-${a.id}`, { data: bytes.value });
        } catch (err) {
          label.textContent = `This is not a readable PDF (${err instanceof Error ? err.message : String(err)}).`;
          return;
        }
        if (disposed) return;
        label.textContent = `${handle.numPages} page${handle.numPages === 1 ? '' : 's'}`;
        const render = () => {
          for (const o of observers.splice(0)) o.disconnect();
          pagesHost.replaceChildren();
          const io = new IntersectionObserver(
            (entries) => {
              for (const e of entries) {
                if (!e.isIntersecting) continue;
                const el = e.target as HTMLElement;
                if (el.dataset.done) continue;
                el.dataset.done = '1';
                const canvas = el.querySelector('canvas')!;
                const text = el.querySelector<HTMLElement>('.pdf-text-layer');
                renderPdfPageToCanvas(handle.doc, Number(el.dataset.page), canvas, { scale, textLayerHost: text }).catch(() => {
                  // A page that fails to draw stays blank with its page label; the others still show.
                  el.dataset.failed = '1';
                });
              }
            },
            { root: pagesHost, rootMargin: '600px 0px' }
          );
          observers.push(io);
          for (let p = 1; p <= handle.numPages; p++) {
            const page = document.createElement('div');
            page.className = 'att-viewer-page';
            page.dataset.page = String(p);
            page.setAttribute('aria-label', `Page ${p}`);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(595 * scale);
            canvas.height = Math.round(842 * scale);
            const text = document.createElement('div');
            text.className = 'pdf-text-layer qiqqa-selectable';
            page.append(canvas, text);
            pagesHost.append(page);
            io.observe(page);
          }
        };
        render();
        const zoom = (f: number) => {
          scale = Math.min(3, Math.max(0.5, Math.round(scale * f * 10) / 10));
          const lbl = body.querySelector('#att-zoom-lbl');
          if (lbl) lbl.textContent = `${Math.round(scale * 100)}%`;
          render();
        };
        body.querySelector('#att-zoom-in')?.addEventListener('click', () => zoom(1.2));
        body.querySelector('#att-zoom-out')?.addEventListener('click', () => zoom(1 / 1.2));
      };
      void draw();
    },
  });
}

function openEpubViewer(a: AttachmentRecord, parentTitle: string): void {
  openStudioModal({
    id: 'att-viewer',
    title: `${a.title} · ${parentTitle.slice(0, 60)}`,
    width: '860px',
    render: (body) => {
      if (!isTauriRuntime()) {
        setHtml(body, html`<p class="att-note">EPUB attachments open in the desktop app (it reads the book's chapters). In the browser you can download the file from the attachment's menu.</p>`);
        return;
      }
      setHtml(body, html`<div class="att-viewer"><div class="att-viewer-bar"><label>Chapter <select id="att-ch" aria-label="Chapter"></select></label></div><div class="att-viewer-text" id="att-ch-text" tabindex="0">Loading…</div></div>`);
      void invokeDesktop<EpubChapterPayload[]>('get_attachment_epub_chapters', { attachmentId: a.id, baseDir: loadAttachmentBaseDir() || null }).then((chapters) => {
        const sel = body.querySelector<HTMLSelectElement>('#att-ch');
        const text = body.querySelector<HTMLElement>('#att-ch-text');
        if (!sel || !text) return;
        if (!chapters || !chapters.length) {
          text.textContent = 'The book could not be read (the file is missing or not a valid EPUB).';
          return;
        }
        setHtml(sel, html`${chapters.map((c, i) => html`<option value="${String(i)}">${c.title}</option>`)}`);
        const show = (i: number) => {
          const c = chapters[i];
          setHtml(text, html`<h2>${c.title}</h2>${c.plain_text.split(/\n{2,}/).filter((p) => p.trim()).map((p) => html`<p>${p.trim()}</p>`)}`);
          text.scrollTop = 0;
        };
        sel.addEventListener('change', () => show(Number(sel.value)));
        show(0);
      });
    },
  });
}

// ------------------------------------------------------------------------- snapshots

const HL_ATTR = 'data-folio-hl';

function textNodesOf(doc: Document): Text[] {
  const out: Text[] = [];
  if (!doc.body) return out;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const p = n.parentElement?.tagName;
      return p === 'STYLE' || p === 'SCRIPT' || p === 'NOSCRIPT' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

function clearMarks(doc: Document): void {
  for (const m of [...doc.querySelectorAll(`mark[${HL_ATTR}]`)]) {
    const parent = m.parentNode;
    if (!parent) continue;
    while (m.firstChild) parent.insertBefore(m.firstChild, m);
    parent.removeChild(m);
    parent.normalize();
  }
}

/** Paints every highlight it can find; returns the ids not found in the page any more. */
function paintHighlights(doc: Document, list: SnapshotHighlightRec[]): string[] {
  clearMarks(doc);
  const lost: string[] = [];
  for (const h of list) {
    const nodes = textNodesOf(doc);
    const text = nodes.map((n) => n.data).join('');
    const at = locateQuote(text, h);
    if (!at) {
      lost.push(h.id);
      continue;
    }
    const segs = segmentsFor(
      nodes.map((n) => n.data.length),
      at.start,
      at.end
    );
    // Wrap from the last segment back, so earlier offsets stay valid.
    for (const s of segs.reverse()) {
      let node = nodes[s.node];
      if (s.to < node.data.length) node.splitText(s.to);
      if (s.from > 0) node = node.splitText(s.from);
      const mark = doc.createElement('mark');
      mark.setAttribute(HL_ATTR, h.id);
      mark.style.background = h.color === 'green' ? '#b8f0b0' : h.color === 'blue' ? '#bcdcff' : h.color === 'pink' ? '#ffc6e0' : '#ffe36e';
      mark.title = h.comment || 'Highlight';
      node.parentNode?.insertBefore(mark, node);
      mark.appendChild(node);
    }
  }
  return lost;
}

/** Character offsets of the frame's current selection in its page text, or null. */
function selectionOffsets(doc: Document): { start: number; end: number; text: string } | null {
  const sel = doc.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const nodes = textNodesOf(doc);
  let pos = 0;
  let start = -1;
  let end = -1;
  for (const n of nodes) {
    if (n === range.startContainer) start = pos + range.startOffset;
    if (n === range.endContainer) end = pos + range.endOffset;
    pos += n.data.length;
  }
  // A selection that starts or ends on an element (not a text node): use the nodes inside it.
  if (start < 0 || end < 0) {
    pos = 0;
    for (const n of nodes) {
      if (range.intersectsNode(n)) {
        if (start < 0) start = pos + (n === range.startContainer ? range.startOffset : 0);
        end = pos + (n === range.endContainer ? range.endOffset : n.data.length);
      }
      pos += n.data.length;
    }
  }
  const text = nodes.map((n) => n.data).join('');
  if (start < 0 || end <= start) return null;
  return { start, end, text };
}

/** Applies the snapshot's own <style> rules (the inherited app policy blocks <style> elements). */
function adoptPageStyles(frame: HTMLIFrameElement): void {
  const win = frame.contentWindow as (Window & { CSSStyleSheet?: typeof CSSStyleSheet }) | null;
  const doc = frame.contentDocument;
  if (!win || !doc || !win.CSSStyleSheet || !('adoptedStyleSheets' in doc)) return;
  const css = [...doc.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  if (!css.trim()) return;
  try {
    const sheet = new win.CSSStyleSheet();
    sheet.replaceSync(css);
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  } catch {
    // Unparseable page CSS: the page shows unstyled, which is still readable.
  }
}

function openSnapshotViewer(a: AttachmentRecord, parentTitle: string): void {
  let highlights = [...a.highlights];
  let rec = a;
  let color = 'yellow';
  openStudioModal({
    id: 'att-viewer',
    title: `${a.title} · ${parentTitle.slice(0, 60)}`,
    width: '1040px',
    render: (body) => {
      setHtml(body, html`<div class="att-viewer">
        <div class="att-viewer-bar" role="toolbar" aria-label="Snapshot">
          <span class="att-note">${a.source_url ? html`Saved from ${a.source_url.slice(0, 90)} · ` : ''}Scripts are off in snapshots.</span>
          <label>Colour <select id="att-hl-color" aria-label="Highlight colour">${['yellow', 'green', 'blue', 'pink'].map((c) => html`<option value="${c}" ${c === color ? 'selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`)}</select></label>
          <button type="button" class="aug-small-btn primary" id="att-hl-add">Highlight selection</button>
          <span class="att-note" id="att-hl-msg" role="status"></span>
        </div>
        <iframe class="att-snapshot-frame" id="att-snap" title="Snapshot of ${a.title}" sandbox="${SNAPSHOT_SANDBOX}" referrerpolicy="no-referrer"></iframe>
        <ul class="att-hl-list" id="att-hl-list" aria-label="Highlights"></ul>
      </div>`);
      const frame = body.querySelector<HTMLIFrameElement>('#att-snap')!;
      const msg = body.querySelector<HTMLElement>('#att-hl-msg')!;
      const list = body.querySelector<HTMLElement>('#att-hl-list')!;
      body.querySelector<HTMLSelectElement>('#att-hl-color')?.addEventListener('change', (e) => {
        color = (e.target as HTMLSelectElement).value;
      });
      const save = async (next: SnapshotHighlightRec[]) => {
        const r = await saveSnapshotHighlights(rec, next, (m) => (msg.textContent = m));
        if (!r.ok) return false;
        rec = r.value;
        highlights = next;
        return true;
      };
      const renderList = () => {
        const doc = frame.contentDocument;
        const lost = doc ? paintHighlights(doc, highlights) : [];
        setHtml(list, html`${highlights.map((h) => html`<li>
            <span>“${h.exact.slice(0, 200)}${h.exact.length > 200 ? '…' : ''}”${h.comment ? html` · <em>${h.comment}</em>` : ''}${lost.includes(h.id) ? html` <strong class="att-bad">(not found in the page)</strong>` : ''}</span>
            <input type="text" class="lm-ask-input" data-hl-text="${h.id}" value="${h.comment}" aria-label="Comment on this highlight" placeholder="Comment" />
            <button type="button" class="aug-small-btn" data-hl-note="${h.id}">Save comment</button>
            <button type="button" class="aug-small-btn" data-hl-del="${h.id}" aria-label="Remove highlight">Remove</button></li>`)}
          ${highlights.length ? '' : html`<li class="att-note">Select text in the page, then press Highlight selection.</li>`}`);
        list.querySelectorAll<HTMLButtonElement>('[data-hl-del]').forEach((b) =>
          b.addEventListener('click', async () => {
            if (await save(highlights.filter((h) => h.id !== b.dataset.hlDel))) renderList();
          })
        );
        list.querySelectorAll<HTMLButtonElement>('[data-hl-note]').forEach((b) =>
          b.addEventListener('click', async () => {
            const h = highlights.find((x) => x.id === b.dataset.hlNote);
            if (!h) return;
            const text = list.querySelector<HTMLInputElement>(`[data-hl-text="${h.id}"]`)?.value ?? '';
            if (await save(highlights.map((x) => (x.id === h.id ? { ...x, comment: text.slice(0, 4000) } : x)))) renderList();
          })
        );
      };
      body.querySelector('#att-hl-add')?.addEventListener('click', async () => {
        const doc = frame.contentDocument;
        if (!doc) return;
        clearMarks(doc);
        const sel = selectionOffsets(doc);
        if (!sel) {
          msg.textContent = 'Select some text in the page first.';
          renderList();
          return;
        }
        const q = quoteFromOffsets(sel.text, sel.start, sel.end);
        if (!q.exact.trim()) {
          msg.textContent = 'The selection has no text.';
          renderList();
          return;
        }
        const h: SnapshotHighlightRec = { id: newId('hl'), ...q, color, comment: '', created_at_ms: Date.now() };
        doc.getSelection()?.removeAllRanges();
        if (await save([...highlights, h])) msg.textContent = 'Highlighted.';
        renderList();
      });
      frame.addEventListener('load', () => {
        adoptPageStyles(frame);
        renderList();
      });
      void readAttachmentBytes(a).then((bytes) => {
        if (!bytes.ok) {
          msg.textContent = `Could not open the snapshot: ${bytes.error}`;
          return;
        }
        frame.srcdoc = snapshotSrcdoc(new TextDecoder('utf-8').decode(bytes.value));
      });
    },
  });
}

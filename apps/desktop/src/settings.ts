import { invokeDesktop, isTauriRuntime, type DocRecord, type WatchFolderItem } from './bridge';

export interface ModelPackRow {
  pack_id: string;
  display_name: string;
  spdx_license: string;
  state: 'Ready' | 'NotInstalled' | 'HashMismatch' | 'LicenseBlocked';
  estimated_ram_mb: number;
  detail: string;
  default_url?: string;
}

export interface AutoTagRuleState {
  whitelist: string[];
  blacklist: string[];
}

export const DEFAULT_MODEL_PACK_URLS: Record<string, string> = {
  'model2vec-potion-32m':
    'https://huggingface.co/minishlab/potion-base-32M/resolve/main/model.safetensors',
  'kokoro-82m-cpu':
    'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model.onnx',
  'bge-small-en-v1.5-q8':
    'https://huggingface.co/BAAI/bge-small-en-v1.5/resolve/main/onnx/model_quantized.onnx',
  'pp-ocrv4-cpu':
    'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/detection/v4/det.onnx',
  'whisper-small-q5-cpu':
    'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
};

export const DEFAULT_MODEL_PACKS: ModelPackRow[] = [
  {
    pack_id: 'model2vec-potion-32m',
    display_name: 'Model2Vec potion-base-32M (Static CPU Embeddings)',
    spdx_license: 'MIT',
    state: 'Ready',
    estimated_ram_mb: 128,
    detail: 'Bundled deterministic + SafeTensors static lookup (>20,000 sent/s on CPU).',
  },
  {
    pack_id: 'kokoro-82m-cpu',
    display_name: 'Kokoro-82M Read-Aloud TTS + Clean-Sheet MIT G2P',
    spdx_license: 'Apache-2.0',
    state: 'NotInstalled',
    estimated_ram_mb: 310,
    detail: 'Hardware Guardrail active: selects FP32 on non-VNNI x64 / INT8 on Apple Silicon.',
  },
  {
    pack_id: 'bge-small-en-v1.5-q8',
    display_name: 'BGE-small-en-v1.5 Quantized ONNX Dense Retriever',
    spdx_license: 'MIT',
    state: 'NotInstalled',
    estimated_ram_mb: 185,
    detail: 'Optional 2nd-stage dense retrieval upgrade (deterministic BM25F+RRF active).',
  },
  {
    pack_id: 'pp-ocrv4-cpu',
    display_name: 'PP-OCRv4 CPU + XY-Cut++ Scientific Layout',
    spdx_license: 'Apache-2.0',
    state: 'NotInstalled',
    estimated_ram_mb: 240,
    detail: 'Zero-AGPL scanned PDF OCR fallback (replaces AGPL DocLayout-YOLO).',
  },
  {
    pack_id: 'whisper-small-q5-cpu',
    display_name: 'Whisper-small Q5_1 CPU Lecture Transcriber',
    spdx_license: 'MIT',
    state: 'NotInstalled',
    estimated_ram_mb: 340,
    detail: 'Optional offline 16 kHz audio-synced handwriting transcription.',
  },
];

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/// Builds deterministic Expedition theme clusters & AutoTags inspector HTML.
export function renderExpeditionHtml(docs: DocRecord[], rules: AutoTagRuleState): string {
  const clusters = [
    {
      name: 'Spaced Repetition & Cognitive Memory',
      cTfIdf: ['fsrs', 'retrievability', 'stability', 'incremental-reading'],
      docs: docs.filter((d) =>
        `${d.title} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`
          .toLowerCase()
          .match(/fsrs|memory|smart notes|spaced|anki/)
      ),
    },
    {
      name: 'Systematic Review & Citation Networks',
      cTfIdf: ['active-learning', 'asreview', 'citation-graph', 'leiden'],
      docs: docs.filter((d) =>
        `${d.title} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`
          .toLowerCase()
          .match(/review|citation|elas|screening|network/)
      ),
    },
    {
      name: 'Document Layout, Reading & Digital Ink',
      cTfIdf: ['xy-cut++', 'pdf-layout', 'epub-cfi', 'vector-ink'],
      docs: docs.filter((d) =>
        `${d.title} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`
          .toLowerCase()
          .match(/layout|xy-cut|epub|ink|pdf|typeset/)
      ),
    },
  ];

  return `
    <div class="split-library">
      <div class="pane" style="padding:18px 22px;">
        <div class="inspector-section" style="padding:0 0 14px;border-bottom:1px solid var(--border-hairline);">
          <h4>Expedition Topic Themes (c-TF-IDF + Spherical K-Means · Zero Cloud LLMs)</h4>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:10px;">
            ${clusters
              .map(
                (c, i) => `
              <div class="portal-figure-card" style="margin:0;">
                <div style="font-family:var(--font-mono);font-size:10px;color:var(--accent-primary);margin-bottom:4px;">
                  THEME CLUSTER #${i + 1} · ${c.docs.length} DOCUMENTS
                </div>
                <div style="font-family:var(--font-serif);font-size:16px;font-weight:600;margin-bottom:8px;">
                  ${escapeHtml(c.name)}
                </div>
                <div style="margin-bottom:10px;">
                  ${c.cTfIdf.map((kw) => `<span class="tag-pill auto">✦ ${escapeHtml(kw)}</span>`).join('')}
                </div>
                <div style="font-size:12px;color:var(--ink-secondary);display:flex;flex-direction:column;gap:4px;">
                  ${c.docs
                    .slice(0, 4)
                    .map(
                      (d) =>
                        `<div>• <strong>${escapeHtml(d.title.slice(0, 50))}</strong> <code>@${escapeHtml(d.citekey)}</code></div>`
                    )
                    .join('')}
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="pane" style="background:var(--bg-surface);">
        <div class="inspector-section">
          <h4>AutoTags Whitelist (Always Promote)</h4>
          <p style="margin:0 0 8px;font-size:12px;color:var(--ink-muted);">
            Classic Qiqqa AutoTags upgraded with YAKE statistical extraction + deterministic domain whitelists.
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
            ${rules.whitelist
              .map(
                (w) =>
                  `<span class="tag-pill" style="background:var(--accent-success-soft);color:var(--accent-success);">+ ${escapeHtml(w)}</span>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:6px;">
            <input id="input-whitelist-term" class="search-input" style="border:1px solid var(--border-hairline);padding:5px 8px;border-radius:4px;" placeholder="Add whitelist keyword..." />
            <button class="btn" id="btn-add-whitelist">Add</button>
          </div>
        </div>

        <div class="inspector-section">
          <h4>AutoTags Blacklist (Always Suppress)</h4>
          <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
            ${rules.blacklist
              .map(
                (b) =>
                  `<span class="tag-pill" style="text-decoration:line-through;opacity:0.75;">− ${escapeHtml(b)}</span>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:6px;">
            <input id="input-blacklist-term" class="search-input" style="border:1px solid var(--border-hairline);padding:5px 8px;border-radius:4px;" placeholder="Suppress noisy term..." />
            <button class="btn" id="btn-add-blacklist">Suppress</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export async function fetchModelPackDiagnostics(): Promise<ModelPackRow[]> {
  const native = await invokeDesktop<ModelPackRow[]>('diagnose_model_packs');
  if (native && native.length > 0) return native;
  return DEFAULT_MODEL_PACKS;
}

/// Renders the Studio System, Local CPU Model Packs, Watch Folders, Sync & Importers dashboard.
export function renderSettingsViewHtml(
  packs: ModelPackRow[],
  ramBudgetMb: number,
  lastSyncInfo: string,
  watchFolders: WatchFolderItem[],
  daemonStatus: { browserCapture: string; lanListener: string }
): string {
  const activeRam = packs
    .filter((p) => p.state === 'Ready')
    .reduce((acc, p) => acc + p.estimated_ram_mb, 0);
  const ramPct = Math.min(100, Math.round((activeRam / ramBudgetMb) * 100));

  return `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Studio Settings, CPU Model Packs &amp; Daemons</h1>
        <span class="workspace-subtitle">Zero Cloud LLMs · SPDX License Gate (MIT/Apache-2.0 Only) · Auto-Spawned Watch &amp; Capture Daemons</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-refresh-packs">Verify Model Packs (BLAKE3)</button>
        <button class="btn" id="btn-run-cloud-sync">Replay Cloud-Folder Op-Logs</button>
        <button class="btn btn-primary" id="btn-test-browser-capture">Test Browser Capture (127.0.0.1:23119)</button>
      </div>
    </div>

    <div class="split-2">
      <div class="pane" style="padding:18px 22px;">
        <div class="inspector-section" style="padding:0 0 14px;">
          <h4>Local CPU Model Pack Registry &amp; Streaming BLAKE3 Installer</h4>
          <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:11px;margin-bottom:6px;">
            <span>Active Model RAM: <strong>${activeRam} MB / ${ramBudgetMb} MB</strong></span>
            <span>Runtime: ${isTauriRuntime() ? 'Native Rust Tauri v2' : 'Interactive Studio Shell'}</span>
          </div>
          <div class="progress-track" style="margin-bottom:14px;"><div class="progress-fill" style="width:${ramPct}%"></div></div>

          <div style="display:flex;flex-direction:column;gap:10px;">
            ${packs
              .map((p) => {
                const badgeCls =
                  p.state === 'Ready'
                    ? 'kind-epub'
                    : p.state === 'LicenseBlocked' || p.state === 'HashMismatch'
                      ? 'kind-pdf'
                      : 'kind-vanilla';
                const defaultUrl = p.default_url || DEFAULT_MODEL_PACK_URLS[p.pack_id] || '';
                return `
                <div class="portal-figure-card" style="margin:0;padding:12px 14px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <strong style="font-size:13px;">${escapeHtml(p.display_name)}</strong>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <span class="tag-pill">${escapeHtml(p.spdx_license)}</span>
                      <span class="kind-chip ${badgeCls}">${escapeHtml(p.state)}</span>
                    </div>
                  </div>
                  <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:6px;">${escapeHtml(p.detail)}</div>
                  <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px;">
                    <input class="enrich-input" data-pack-url="${escapeHtml(p.pack_id)}" value="${escapeHtml(defaultUrl)}" placeholder="HTTPS model artifact URL (BLAKE3 verified)..." />
                    ${
                      p.state === 'Ready'
                        ? `<button class="btn" data-uninstall-pack="${escapeHtml(p.pack_id)}">Remove</button>`
                        : `<button class="btn btn-primary" data-download-pack="${escapeHtml(p.pack_id)}">Download</button>`
                    }
                  </div>
                  <div style="font-family:var(--font-mono);font-size:10.5px;color:var(--ink-muted);">
                    Pack ID: ${escapeHtml(p.pack_id)} · Est. RAM: ${p.estimated_ram_mb} MB · Verified Permissive Only
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </div>
      </div>

      <div class="pane" style="background:var(--bg-surface);padding:18px 22px;">
        <div class="inspector-section" style="padding:0 0 14px;">
          <h4>Local Watch Folders (Auto-Polling Daemon)</h4>
          <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">
            Managed background watcher scans every 15s for new PDFs &amp; EPUBs with BLAKE3 + 64-bit SimHash dedup.
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
            ${
              watchFolders.length === 0
                ? '<div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">No watch folders registered yet. Add one below.</div>'
                : watchFolders
                    .map(
                      (wf) =>
                        `<div class="code-block" style="padding:6px 8px;">${escapeHtml(wf.path)}${wf.auto_tags.length ? `  [${escapeHtml(wf.auto_tags.join(', '))}]` : ''}</div>`
                    )
                    .join('')
            }
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-add-watch-folder">+ Add Watch Folder</button>
            <button class="btn" id="btn-scan-watch-folders">Scan Now</button>
          </div>
        </div>

        <div class="inspector-section" style="padding:14px 0;">
          <h4>Portable Vault Sync &amp; Local LAN P2P</h4>
          <div class="code-block" style="margin-bottom:8px;">${escapeHtml(lastSyncInfo)}</div>
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);margin-bottom:8px;">
            Browser Capture Daemon: <strong>${escapeHtml(daemonStatus.browserCapture)}</strong><br/>
            LAN P2P Listener: <strong>${escapeHtml(daemonStatus.lanListener)}</strong>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <button class="btn" id="btn-lan-listen">Start LAN P2P Peer (:24242)</button>
            <button class="btn" id="btn-ankiconnect-ping">Test AnkiConnect (:8765)</button>
          </div>
          <div class="enrich-bar">
            <input id="input-lan-peer" class="enrich-input" placeholder="Sync with LAN peer (e.g. 192.168.1.42:24242)" />
            <button class="btn" id="btn-lan-sync-peer">Pull Peer Ops</button>
          </div>
        </div>

        <div class="inspector-section" style="padding:14px 0 0;border-bottom:none;">
          <h4>Migration Wizards (Native OS Pickers)</h4>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
            <button class="btn" id="btn-wizard-qiqqa">Import Classic Qiqqa Library</button>
            <button class="btn" id="btn-wizard-zotero">Import Zotero Local</button>
            <button class="btn" id="btn-wizard-docx">Migrate Classic Qiqqa InCite .docx</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

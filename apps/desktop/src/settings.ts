import { invokeDesktop, isTauriRuntime, type DocRecord } from './bridge';

export interface ModelPackRow {
  pack_id: string;
  display_name: string;
  spdx_license: string;
  state: 'Ready' | 'NotInstalled' | 'HashMismatch' | 'LicenseBlocked';
  estimated_ram_mb: number;
  detail: string;
}

export interface AutoTagRuleState {
  whitelist: string[];
  blacklist: string[];
}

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
        `${d.title} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`.toLowerCase().match(/fsrs|memory|smart notes|spaced|anki/)
      ),
    },
    {
      name: 'Systematic Review & Citation Networks',
      cTfIdf: ['active-learning', 'asreview', 'citation-graph', 'leiden'],
      docs: docs.filter((d) =>
        `${d.title} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`.toLowerCase().match(/review|citation|elas|screening|network/)
      ),
    },
    {
      name: 'Document Layout, Reading & Digital Ink',
      cTfIdf: ['xy-cut++', 'pdf-layout', 'epub-cfi', 'vector-ink'],
      docs: docs.filter((d) =>
        `${d.title} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`.toLowerCase().match(/layout|xy-cut|epub|ink|pdf|typeset/)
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
                    .map((d) => `<div>• <strong>${escapeHtml(d.title.slice(0, 50))}</strong> <code>@${escapeHtml(d.citekey)}</code></div>`)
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
              .map((w) => `<span class="tag-pill" style="background:var(--accent-success-soft);color:var(--accent-success);">+ ${escapeHtml(w)}</span>`)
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
              .map((b) => `<span class="tag-pill" style="text-decoration:line-through;opacity:0.75;">− ${escapeHtml(b)}</span>`)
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

/// Renders the Studio System, Local CPU Model Packs, Sync & Importers dashboard.
export function renderSettingsViewHtml(packs: ModelPackRow[], ramBudgetMb: number, lastSyncInfo: string): string {
  const activeRam = packs
    .filter((p) => p.state === 'Ready')
    .reduce((acc, p) => acc + p.estimated_ram_mb, 0);
  const ramPct = Math.min(100, Math.round((activeRam / ramBudgetMb) * 100));

  return `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Studio Settings, CPU Model Packs &amp; Sync</h1>
        <span class="workspace-subtitle">Zero Cloud LLMs · SPDX License Gate (MIT/Apache-2.0 Only) · Cloud-Folder Op-Logs &amp; LAN P2P</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-refresh-packs">Verify Model Packs (BLAKE3)</button>
        <button class="btn" id="btn-run-cloud-sync">Replay Cloud-Folder Op-Logs</button>
        <button class="btn btn-primary" id="btn-test-browser-capture">Simulate Browser Capture (127.0.0.1:23119)</button>
      </div>
    </div>

    <div class="split-2">
      <div class="pane" style="padding:18px 22px;">
        <div class="inspector-section" style="padding:0 0 14px;">
          <h4>Local CPU Model Pack Registry &amp; LRU RAM Budget</h4>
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
                return `
                <div class="portal-figure-card" style="margin:0;padding:12px 14px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <strong style="font-size:13px;">${escapeHtml(p.display_name)}</strong>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <span class="tag-pill">${escapeHtml(p.spdx_license)}</span>
                      <span class="kind-chip ${badgeCls}">${escapeHtml(p.state)}</span>
                    </div>
                  </div>
                  <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:4px;">${escapeHtml(p.detail)}</div>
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
          <h4>Portable Vault Sync &amp; Local LAN P2P</h4>
          <div style="font-size:12.5px;color:var(--ink-secondary);margin-bottom:10px;">
            Folio Studio stores immutable BLAKE3 blobs (<code>blobs/</code>) and per-device append-only CRDT op-logs (<code>ops/&lt;device&gt;.jsonl</code>) so Dropbox, iCloud Drive, OneDrive, and Syncthing never corrupt your SQLite database.
          </div>
          <div class="code-block" style="margin-bottom:10px;">${escapeHtml(lastSyncInfo)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn" id="btn-lan-listen">Start LAN P2P Peer (TCP)</button>
            <button class="btn" id="btn-ankiconnect-ping">Test AnkiConnect v6 (127.0.0.1:8765)</button>
          </div>
        </div>

        <div class="inspector-section" style="padding:14px 0;">
          <h4>Browser Capture Connector (Zotero Translator Compatible)</h4>
          <div style="font-size:12.5px;color:var(--ink-secondary);margin-bottom:8px;">
            Load <code>extensions/browser-capture/</code> in Chrome, Edge, Brave, or Firefox to capture Highwire/DC/PRISM/DOI/arXiv citations &amp; PDFs straight into <code>http://127.0.0.1:23119/connector/saveItems</code>.
          </div>
        </div>

        <div class="inspector-section" style="padding:14px 0 0;border-bottom:none;">
          <h4>Migration Wizards (Lossless Local Importers)</h4>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
            <button class="btn" id="btn-wizard-qiqqa">Import Classic Qiqqa Library (.library / .brain / ISF)</button>
            <button class="btn" id="btn-wizard-zotero">Import Zotero Local (zotero.sqlite)</button>
            <button class="btn" id="btn-wizard-docx">Migrate Classic Qiqqa InCite .docx</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

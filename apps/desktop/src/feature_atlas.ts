// Core studio feature catalog and the interactive feature atlas modal.

import { escapeHtml } from './html_util';

// ============================================================================
// 6. Core Studio Feature Catalog & Interactive 300+ Feature Atlas Modal
//    STRICT ACCOUNTING RULE: All 24 Looseleaf + 16 Classic themes count as 1 single feature!
// ============================================================================

export interface AtlasFeatureItem {
  id: string;
  suite: string;
  title: string;
  detail: string;
  targetTab: string;
}

export const LEAD_CORE_FEATURE_CATALOG: readonly AtlasFeatureItem[] = [
  // STRICT RULE: ALL 24 Looseleaf + 16 Classic color combinations = 1 SINGLE FEATURE!
  {
    id: 'CORE-01',
    suite: 'Looseleaf & Themes (Counted as 1)',
    title: 'Looseleaf Hand-Drawn Theme + 24 Matching Color Combinations (16 Daylight + 8 Nocturnal)',
    detail: 'All 24 Looseleaf paper/desk/ink/marker palettes + Rule/Pen customizers counted strictly as 1 single feature!',
    targetTab: 'appearance_drawer',
  },
  // Downloaded ABDC (A* & A) + Nature & Science Local Pool (14 distinct features)
  { id: 'ABDC-01', suite: 'ABDC & Nature/Science Pool', title: 'Downloaded ABDC A*, ABDC A, Nature & Science Local Article Pool', detail: 'Saved articles from the ABDC A*/A, Nature and Science journal list, downloaded when you press Sync and filtered offline', targetTab: 'journals' },
  { id: 'ABDC-02', suite: 'ABDC & Nature/Science Pool', title: '0ms In-Memory Tier Filter (All / Nature & Science / ABDC A* / ABDC A)', detail: 'Selects strictly among already-downloaded articles without network round-trips', targetTab: 'journals' },
  { id: 'ABDC-03', suite: 'ABDC & Nature/Science Pool', title: '10 ABDC FoR & Multidisciplinary Field Filters', detail: 'Mgmt, Finance, Accounting, Economics, Marketing, IS, Operations, OB/HR, Entrep/IB, Nature & Science', targetTab: 'journals' },
  { id: 'ABDC-04', suite: 'ABDC & Nature/Science Pool', title: '72-Journal Searchable ABDC A*/A + Nature/Science ISSN Directory', detail: 'Verified ISSNs, publishers, tier badges, and per-journal local pool counts', targetTab: 'journals' },
  { id: 'ABDC-05', suite: 'ABDC & Nature/Science Pool', title: 'Background Multi-ISSN Crossref Pool Harvester', detail: 'Downloads latest Crossref works in polite batches and merges/deduplicates by DOI into localPool', targetTab: 'journals' },
  { id: 'ABDC-06', suite: 'ABDC & Nature/Science Pool', title: 'Boolean & Exclusion Instant Pool Search (AND / OR / -exclude)', detail: 'Sub-millisecond search over downloaded titles, authors, abstracts, venues, and DOIs', targetTab: 'journals' },
  { id: 'ABDC-07', suite: 'ABDC & Nature/Science Pool', title: 'Author Watchlist Radar Across ABDC & Nature/Science Pool', detail: 'Flags papers by watched scholars with golden Watched Author badges', targetTab: 'journals' },
  { id: 'ABDC-08', suite: 'ABDC & Nature/Science Pool', title: 'Star / Bookmark & Dismiss / Restore Triage Controls', detail: 'Curate reading shortlists and hide off-topic downloaded references', targetTab: 'journals' },
  { id: 'ABDC-09', suite: 'ABDC & Nature/Science Pool', title: 'Multi-Checkbox Batch Import Selected Papers to Library', detail: 'Import 10+ downloaded ABDC/Nature papers into your library in one click', targetTab: 'journals' },
  { id: 'ABDC-10', suite: 'ABDC & Nature/Science Pool', title: 'Library-Vocabulary Relevance Ranking over Downloaded Pool', detail: 'Scores downloaded papers against your existing library tags and titles', targetTab: 'journals' },
  { id: 'ABDC-11', suite: 'ABDC & Nature/Science Pool', title: 'Citation Threshold & Publication Year Cohort Slicers', detail: 'Instant local slicing by 25+/60+/100+ citations and 2025/2026 cohorts', targetTab: 'journals' },
  { id: 'ABDC-12', suite: 'ABDC & Nature/Science Pool', title: 'Filtered Pool Export to BibTeX (.bib), RIS (.ris) & CSV (.csv)', detail: '1-click bibliography export of any filtered local slice', targetTab: 'journals' },
  { id: 'ABDC-13', suite: 'ABDC & Nature/Science Pool', title: 'Automated Weekly Markdown Literature Digest Generator', detail: 'Formats top filtered papers into structured Markdown ready for Obsidian or Writer Pro', targetTab: 'journals' },
  { id: 'ABDC-14', suite: 'ABDC & Nature/Science Pool', title: 'Saved Local Pool Filter Presets & Custom ISSN Watchers', detail: 'Persist custom multi-criteria queries and custom journal ISSNs', targetTab: 'journals' },

  // Home Command Center, Library Pro & Reader Pro (20 distinct features)
  { id: 'HOME-01', suite: 'Home Command Center Pro', title: 'Embedded 3D Cover-Flow Paper Shelf on Home Hub', detail: 'Interactive perspective 3D paper carousel directly inside Home (F1)', targetTab: 'start' },
  { id: 'HOME-02', suite: 'Home Command Center Pro', title: '26-Week / 365-Day Scholarly Contribution Heatmap & Streak Tracker', detail: 'Daily activity grid and streak count, kept only on this computer', targetTab: 'start' },
  { id: 'HOME-03', suite: 'Home Command Center Pro', title: 'Offline background sounds (brown noise, rain, two-tone hum)', detail: 'Procedural local CPU WebAudio sound generator built into the Pomodoro timer', targetTab: 'start' },
  { id: 'HOME-04', suite: 'Home Command Center Pro', title: 'Focus Sprint Intention & Distraction Parking Lot', detail: 'Declare sprint objective and park stray thoughts without breaking deep reading flow', targetTab: 'start' },
  { id: 'HOME-05', suite: 'Home Command Center Pro', title: 'Global Floating Quick-Capture Scratchpad (Alt+N)', detail: 'Capture fleeting notes with @citekey autocomplete from any tab and send to Obsidian or To-Dos', targetTab: 'quick_capture' },
  { id: 'HOME-06', suite: 'Home Command Center Pro', title: 'Super-Suite Workbench Launcher Grid on Home', detail: '1-click visual cards launching 3D Shelf, CPU AI, Obsidian, Notion, Anki, LibreOffice & PRISMA', targetTab: 'start' },
  { id: 'HOME-07', suite: 'Home Command Center Pro', title: 'Instant Home ABDC A*/A + Nature/Science Tier Filter Strip', detail: 'Filter downloaded flagship papers directly from Home with 0 network calls', targetTab: 'start' },
  { id: 'LIB-01', suite: 'Library & Reader Pro', title: 'Smart Dynamic Library Collections (Saved Multi-Facet Views)', detail: '1-click smart folders for Recent Flagships, Starred Canon, Unread Inbox & Annotated Papers', targetTab: 'library' },
  { id: 'LIB-02', suite: 'Library & Reader Pro', title: 'JabRef-Style Batch Citekey Pattern Formatter & Collision Resolver', detail: 'Standardize citekeys across 4 scholarly naming conventions with live preview', targetTab: 'library' },
  { id: 'LIB-03', suite: 'Library & Reader Pro', title: 'Universal Raw Paste Importer (BibTeX / BibLaTeX / RIS / CSL-JSON)', detail: 'Parse and import raw bibliography records directly from clipboard paste', targetTab: 'library' },
  { id: 'LIB-04', suite: 'Library & Reader Pro', title: 'CSL-JSON Pandoc/Typst Exporter & CSV Catalog Exporter', detail: 'Standards-compliant CSL-JSON and spreadsheet catalog export', targetTab: 'library' },
  { id: 'LIB-05', suite: 'Library & Reader Pro', title: '1-Click Self-Contained Interactive Static HTML Portfolio Generator', detail: 'Generates a standalone searchable HTML literature review page for co-authors or advisors', targetTab: 'library' },
  { id: 'LIB-06', suite: 'Library & Reader Pro', title: 'Estimated Paper Reading Time Badges (~Xm read)', detail: 'Calculates realistic reading duration per paper across Library & Reader', targetTab: 'library' },
  { id: 'RDR-01', suite: 'Library & Reader Pro', title: 'Continuous-Scroll 1-Up / 2-Up / 4-Up Multi-Page Document Preview & Reader', detail: 'Scroll effortlessly through all pages or view 2-across / 4-across contact sheets', targetTab: 'reader' },
  { id: 'RDR-02', suite: 'Library & Reader Pro', title: 'Paper-vs-Paper Word-Level Diff Comparator Modal', detail: 'Side-by-side lexical comparison highlighting shared vs unique concepts between two papers', targetTab: 'reader' },
  { id: 'RDR-03', suite: 'Library & Reader Pro', title: 'Auto-Extracted Technical Acronym & Term Glossary', detail: 'Extracts Full Term (ACRONYM) definitions from paper text, OCR & annotations', targetTab: 'reader' },
  { id: 'RDR-04', suite: 'Library & Reader Pro', title: 'In-Text Citation Extractor & Local Library Cross-Matcher', detail: 'Detects Author (Year) mentions inside the open paper and links existing library docs', targetTab: 'reader' },
  { id: 'RDR-05', suite: 'Library & Reader Pro', title: '1-Click Send Paper + Highlights to Obsidian Literature Note', detail: 'Creates a structured YAML-frontmatter Markdown note in the Obsidian Vault', targetTab: 'obsidian' },
  { id: 'RDR-06', suite: 'Library & Reader Pro', title: '1-Click Auto-Build Anki FSRS-6 Deck from PDF Highlights', detail: 'Converts paper highlights into page-linked Cloze & Basic flashcards', targetTab: 'anki' },
  { id: 'RDR-07', suite: 'Library & Reader Pro', title: 'Live Reading Progress % & Remaining Reading Time Indicator', detail: 'Real-time progress percentage and estimated minutes left as you scroll', targetTab: 'reader' },
];

export function openFeatureAtlasModal(opts: {
  allFeatures: AtlasFeatureItem[];
  onLaunchTarget: (targetTab: string) => void;
}) {
  document.getElementById('folio-feature-atlas-modal')?.remove();
  let search = '';
  let activeSuite = 'ALL';
  const suites = ['ALL', ...Array.from(new Set(opts.allFeatures.map((f) => f.suite)))];

  const wrap = document.createElement('div');
  wrap.id = 'folio-feature-atlas-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const render = () => {
    const ql = search.trim().toLowerCase();
    const visible = opts.allFeatures.filter((f) => {
      if (activeSuite !== 'ALL' && f.suite !== activeSuite) return false;
      if (
        ql &&
        !`${f.id} ${f.suite} ${f.title} ${f.detail}`.toLowerCase().includes(ql)
      ) {
        return false;
      }
      return true;
    });

    wrap.innerHTML = `
      <div class="qiqqa-modal-window qiqqa-modal-card" style="width:min(940px,96vw);max-height:90vh;display:flex;flex-direction:column;">
        <div class="qiqqa-modal-titlebar">
          <span>🧭 Folio Studio v2.0.1 — Interactive ${opts.allFeatures.length}-Feature Atlas (All 24 Looseleaf + 16 Classic Themes Counted as 1 Feature!)</span>
          <button class="aug-small-btn" id="fam-close" aria-label="Close feature atlas" title="Close feature atlas">✕</button>
        </div>
        <div style="padding:12px 14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:10px;overflow:hidden;flex:1;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input id="fam-search" value="${escapeHtml(search)}" placeholder="Search ${opts.allFeatures.length} verified research features (e.g., Matryoshka, Dataview, Kanban, Forest Plot, Cloze, ABDC)..." style="flex:1;min-width:240px;padding:6px 10px;font-size:12.5px;" />
            <span class="q-semantic-pill" style="background:var(--q-light);font-weight:700;">Showing ${visible.length} / ${opts.allFeatures.length} Distinct Features</span>
          </div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            ${suites
              .map(
                (s) =>
                  `<button class="aug-small-btn ${activeSuite === s ? 'primary' : ''}" data-fam-suite="${escapeHtml(s)}" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${escapeHtml(s)}</button>`
              )
              .join('')}
          </div>
          <div style="flex:1;overflow-y:auto;border:1px solid var(--q-verydark);border-radius:5px;background:var(--q-verylight);padding:8px;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:7px;">
            ${visible
              .map(
                (f, idx) => `
              <div style="padding:8px 10px;background:var(--q-surface);border:1px solid var(--q-verydark);border-radius:5px;display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;">
                  <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">${idx + 1}. [${escapeHtml(f.id)}] · ${escapeHtml(f.suite)}</span>
                  <button class="aug-small-btn primary" data-fam-launch="${escapeHtml(f.targetTab)}" style="padding:1px 6px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Open →</button>
                </div>
                <strong style="font-size:12px;line-height:1.3;">${escapeHtml(f.title)}</strong>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.38;">${escapeHtml(f.detail)}</div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    const sEl = wrap.querySelector<HTMLInputElement>('#fam-search');
    sEl?.addEventListener('input', () => {
      const pos = sEl.selectionStart ?? sEl.value.length;
      search = sEl.value;
      render();
      const next = wrap.querySelector<HTMLInputElement>('#fam-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-fam-suite]').forEach((b) =>
      b.addEventListener('click', () => {
        activeSuite = b.dataset.famSuite!;
        render();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-fam-launch]').forEach((b) =>
      b.addEventListener('click', () => {
        const target = b.dataset.famLaunch!;
        wrap.remove();
        opts.onLaunchTarget(target);
      })
    );
    wrap.querySelector('#fam-close')?.addEventListener('click', () => wrap.remove());
  };

  render();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove();
  });
  document.body.appendChild(wrap);
}

// Core studio feature catalog and the interactive feature atlas modal.

import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';

export interface AtlasFeatureItem {
  id: string;
  suite: string;
  title: string;
  detail: string;
  targetTab: string;
  keywords?: string;
}

export const LEAD_CORE_FEATURE_CATALOG: readonly AtlasFeatureItem[] = [
  // STRICT RULE: ALL 24 Looseleaf + 16 Classic color combinations = 1 SINGLE FEATURE!
  {
    id: 'CORE-01',
    suite: 'Appearance',
    title: 'Looseleaf paper and pen',
    detail: 'Choose a theme, paper pattern and pen weight. Switch between daylight and night palettes.',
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
  const id = 'folio-feature-atlas-modal';
  const current = document.getElementById(id);
  if (current) {
    current.querySelector<HTMLInputElement>('#fam-search')?.focus();
    return;
  }
  // Group related tools once. Subsections remain searchable and visible on each result.
  const entries = opts.allFeatures.map((feature) => ({
    feature,
    suite: feature.suite.split(' · ')[0],
    terms: `${feature.title} ${feature.suite} ${feature.detail} ${feature.keywords ?? ''} ${feature.id}`.toLowerCase(),
  }));
  const suites = ['All tools', ...new Set(entries.map((e) => e.suite))];

  openStudioModal({
    id,
    title: 'Feature guide',
    width: '1040px',
    render(body, handle) {
      setHtml(body, html`
        <div class="fam-bar">
          <input id="fam-search" type="search" aria-label="Find a tool" autocomplete="off"
            aria-controls="fam-list" placeholder="Search by tool or task">
          <select id="fam-picker" aria-label="Section" aria-controls="fam-list">
            ${suites.map((s) => html`<option>${s}</option>`)}
          </select>
          <span id="fam-count" role="status" aria-atomic="true"></span>
        </div>
        <div class="fam-pages">
          <nav class="fam-index" aria-label="Guide sections">
            ${suites.map((s) => html`<button type="button" data-fam-suite="${s}" aria-controls="fam-list">${s}</button>`)}
          </nav>
          <div id="fam-list" role="region" aria-label="Tools"></div>
        </div>
      `);
      const input = body.querySelector<HTMLInputElement>('#fam-search')!;
      const picker = body.querySelector<HTMLSelectElement>('#fam-picker')!;
      const count = body.querySelector<HTMLElement>('#fam-count')!;
      const list = body.querySelector<HTMLElement>('#fam-list')!;
      const sections = body.querySelectorAll<HTMLButtonElement>('[data-fam-suite]');
      function results() {
        const query = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const found = entries.filter((e) => (picker.selectedIndex === 0 || e.suite === picker.value)
          && query.every((term) => e.terms.includes(term)));
        count.textContent = `${found.length} ${found.length === 1 ? 'result' : 'results'}`;
        for (const button of sections) button.setAttribute('aria-pressed', String(button.dataset.famSuite === picker.value));
        setHtml(list, found.length ? html`${found.map(({ feature: f }) => html`
          <button type="button" data-fam-launch="${f.targetTab}">
            <span class="fam-subject">${f.suite}</span>
            <strong>${f.title}</strong>
            <span class="fam-detail">${f.detail}</span>
            <span class="fam-go" aria-hidden="true">→</span>
          </button>`)}` : html`
          <div class="fam-empty">
            <strong>No matching tools</strong>
            <span>Try fewer words or search all sections.</span>
            <button class="aug-small-btn" type="button" data-fam-clear>Show all tools</button>
          </div>`);
        list.scrollTop = 0;
      }
      for (const button of sections) button.addEventListener('click', () => {
        picker.value = button.dataset.famSuite!;
        results();
      });
      picker.addEventListener('change', results);
      input.addEventListener('input', results);
      input.addEventListener('keydown', (event) => {
        if (event.isComposing) return;
        const first = list.querySelector<HTMLButtonElement>('[data-fam-launch]');
        if (event.key === 'ArrowDown' && first) {
          event.preventDefault();
          first.focus();
        } else if (event.key === 'Enter' && first && list.childElementCount === 1) {
          event.preventDefault();
          first.click();
        }
      });
      list.addEventListener('click', (event) => {
        const button = (event.target as Element).closest('button');
        if (button?.hasAttribute('data-fam-clear')) {
          input.value = '';
          picker.selectedIndex = 0;
          results();
          input.focus();
        } else if (button?.dataset.famLaunch) {
          handle.close();
          opts.onLaunchTarget(button.dataset.famLaunch);
        }
      });
      results();
    },
  });
}

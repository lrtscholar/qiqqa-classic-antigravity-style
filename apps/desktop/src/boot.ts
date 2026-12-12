// v1.1.0 boot sequence: (1) paint styles, (2) hydrate every studio suite from the desktop vault so
// suites never render stale browser-only state, (3) start vault autosave, (4) load the shell.
import { installExternalLinkHandler } from './open_external';
import './styles/studio.css';
import './styles/qiqqa_classic.css';
import './styles/home_v2.css';
import './styles/studio_v11.css';
import './styles/reader_v2.css';
import './styles/clip_stack.css';
import './styles/library_v2.css';
import './styles/library_model.css';
import './styles/attachments.css';
import './styles/zotero_layout.css';
import './styles/theme_skins.css';
import './styles/inline_extracted.css';
import './styles/journal_radar.css';
import './styles/cite.css';
import './styles/citation_intent.css';
import './styles/focus_panel.css';
import './styles/focus_room.css';
import './styles/research_studio.css';
import './styles/research_dashboard.css';
import './styles/research_guide.css';
import './styles/research_charts.css';
import './styles/research_timeline.css';
import './styles/research_topics.css';
import './styles/research_brief.css';
import './styles/research_workshop.css';
import './styles/research_map.css';
import './styles/research_papers.css';
import './styles/research_writing.css';
import './styles/word_workspace.css';
import './styles/feature_guide.css';
import './styles/looseleaf_paper.css';
import './styles/looseleaf_shell.css';
import './styles/looseleaf_overlays.css';
import './styles/looseleaf_settings.css';
import './styles/looseleaf_reading.css';
import './styles/looseleaf_reference.css';
import './styles/looseleaf_search.css';
import './styles/looseleaf_tools.css';
import './styles/looseleaf_scholarly.css';
import './styles/looseleaf_publisher.css';
import './styles/looseleaf_note_graph.css';
import './styles/looseleaf_expedition.css';
import './styles/looseleaf_library.css';
import './styles/looseleaf_studio.css';
import './styles/looseleaf_suites.css';
import './styles/touch_mode.css';
import { reportLocalStoreProblem } from './local_store';
import { hydrateSuitesFromNativeVault, installSuiteAutosave } from './studio_vault';

async function boot() {
  try {
    // A slow or failed load is reported by the vault sync itself, and autosave then never prunes
    // the vault, so suites the vault holds are not deleted by a save from this window.
    await hydrateSuitesFromNativeVault();
  } catch (err) {
    reportLocalStoreProblem(
      `Could not load the desktop vault (${err instanceof Error ? err.message : String(err)}). Suites show what this window had saved, and nothing in the vault will be deleted.`
    );
  }
  installSuiteAutosave();
  installExternalLinkHandler();
  await import('./main');
}

void boot();

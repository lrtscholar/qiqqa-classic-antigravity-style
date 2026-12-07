// v1.1.0 boot sequence: (1) paint styles, (2) hydrate every studio suite from the desktop vault so
// suites never render stale browser-only state, (3) start vault autosave, (4) load the shell.
import './styles/studio.css';
import './styles/qiqqa_classic.css';
import './styles/studio_v11.css';
import { hydrateSuitesFromNativeVault, installSuiteAutosave } from './studio_vault';

async function boot() {
  try {
    await hydrateSuitesFromNativeVault();
  } catch {
    // Vault hydration is best-effort: the shell still starts from local state.
  }
  installSuiteAutosave();
  await import('./main');
}

void boot();

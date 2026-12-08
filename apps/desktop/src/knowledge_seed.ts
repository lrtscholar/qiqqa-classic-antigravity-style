// First-run sample content for the knowledge suites. Shown only until the user has their own data.
import type { PersistedKnowledgeSuitesState } from './knowledge_types';
import { buildSeedAnkiState } from './knowledge_seed_anki';
import { buildSeedNotionDatabases } from './knowledge_seed_notion';
import { buildSeedObsidianState } from './knowledge_seed_obsidian';

export function createDefaultState(): PersistedKnowledgeSuitesState {
  return {
    version: 1,
    activeSubSuite: 'obsidian',
    obsidian: buildSeedObsidianState(),
    notion: buildSeedNotionDatabases(),
    anki: buildSeedAnkiState(),
  };
}

// Stored state of the CPU search & research lab (folio_cpu_ai_lab_v1).
import type { CopilotToolId, MatryoshkaDim, RetrievalTaskKind } from './cpu_lab_types';
import { preserveUnreadable, readLocal, saveLocalJson } from './local_store';
import { sanitizeUserTemplates, type PromptTemplate } from './cpu_lab_prompts';

// ============================================================================
// Persisted State (`folio_cpu_ai_lab_v1`)
// ============================================================================

export const STORAGE_KEY = 'folio_cpu_ai_lab_v1';

export type BriefSlotId =
  | 'tldr'
  | 'research_question'
  | 'theory_mechanism'
  | 'method_data'
  | 'key_finding'
  | 'limitations'
  | 'citeable_takeaway';

export interface EngineConfigState {
  dim: MatryoshkaDim;
  task: RetrievalTaskKind;
  bm25K1: number;
  bm25B: number;
  rrfK: number;
  mmrLambda: number;
  topK: number;
  showEngineDrawer: boolean;
}

export interface LocalConnectorState {
  enabled: boolean;
  provider: 'ollama' | 'openai_compat';
  endpointUrl: string;
  chatModel: string;
  embedModel: string;
  useLiveEmbeddings: boolean;
  cpuThreads: number;
  contextLength: number;
  temperature: number;
  discoveredModels: string[];
  lastPingMs: number | null;
  lastStatus: 'untested' | 'online' | 'offline';
  lastStatusMsg: string;
  showConnectorDrawer: boolean;
}

export interface CpuAiLabPersistedState {
  activeTool: CopilotToolId;
  showCatalogDrawer: boolean;
  catalogFilter: string;
  engine: EngineConfigState;
  connector: LocalConnectorState;
  searchQuery: string;
  searchDocFilterId: string;
  searchTagFilter: string;
  qaQuestion: string;
  qaLlmOverride: string;
  /** The passages the model was given for `qaLlmOverride`; its citations are checked against these. */
  qaLlmGiven: { citekey: string; page: number; snippet: string }[];
  /** Prompt template last applied to the Q&A box ('' = none). */
  qaTemplateId: string;
  /** Extra instructions sent to the local model with the Q&A question. */
  qaInstructions: string;
  /** The user's own prompt templates (built-in ones live in cpu_lab_prompts.ts). */
  promptTemplates: PromptTemplate[];
  factClaim: string;
  /** Local model's per-passage verdicts for `factLlmClaim`. */
  factLlmReport: string;
  factLlmClaim: string;
  gapSelectedDocIds: string[];
  gapFocusQuery: string;
  rev2SectionKind: 'abstract' | 'introduction' | 'methods' | 'full';
  rev2ManuscriptText: string;
  rev2CheckedIds: Record<string, boolean>;
  rev2LlmReport: string;
  rwSelectedDocIds: string[];
  rwCiteStyle: 'apa' | 'author_year' | 'latex';
  rwClusterCount: 'auto' | 2 | 3 | 4;
  rwTopicHint: string;
  rwLlmDraft: string;
  briefSelectedDocId: string;
  briefEdits: Record<string, Partial<Record<BriefSlotId, string>>>;
  glossMode: 'doc' | 'corpus' | 'custom';
  glossDocId: string;
  glossCustomText: string;
  glossFilter: string;
}

function defaultLabState(): CpuAiLabPersistedState {
  return {
    activeTool: 'search',
    showCatalogDrawer: false,
    catalogFilter: '',
    engine: {
      dim: 256,
      task: 'search',
      bm25K1: 1.5,
      bm25B: 0.75,
      rrfK: 60,
      mmrLambda: 0.72,
      topK: 10,
      showEngineDrawer: false,
    },
    connector: {
      enabled: false,
      provider: 'ollama',
      endpointUrl: 'http://127.0.0.1:11434',
      chatModel: 'qwen3:0.6b',
      embedModel: 'nomic-embed-text',
      useLiveEmbeddings: false,
      cpuThreads: 6,
      contextLength: 4096,
      temperature: 0.15,
      discoveredModels: [],
      lastPingMs: null,
      lastStatus: 'untested',
      lastStatusMsg: 'Not tested yet. Built-in search works without a model.',
      showConnectorDrawer: false,
    },
    searchQuery: '',
    searchDocFilterId: 'all',
    searchTagFilter: '',
    qaQuestion: '',
    qaLlmOverride: '',
    qaLlmGiven: [],
    qaTemplateId: '',
    qaInstructions: '',
    promptTemplates: [],
    factClaim: '',
    factLlmReport: '',
    factLlmClaim: '',
    gapSelectedDocIds: [],
    gapFocusQuery: '',
    rev2SectionKind: 'introduction',
    rev2ManuscriptText: '',
    rev2CheckedIds: {},
    rev2LlmReport: '',
    rwSelectedDocIds: [],
    rwCiteStyle: 'author_year',
    rwClusterCount: 'auto',
    rwTopicHint: '',
    rwLlmDraft: '',
    briefSelectedDocId: '',
    briefEdits: {},
    glossMode: 'corpus',
    glossDocId: '',
    glossCustomText: '',
    glossFilter: '',
  };
}

/** v1 saved a model tag that does not exist in Ollama ('embeddinggemma2'); move it to a real one. */
function migrateConnector(c: LocalConnectorState): LocalConnectorState {
  if (!c.embedModel || c.embedModel === 'embeddinggemma2') c.embedModel = 'nomic-embed-text';
  if (/^Offline fallback active/.test(c.lastStatusMsg)) c.lastStatusMsg = 'Not tested yet. Built-in search works without a model.';
  return c;
}

export function loadLabState(): CpuAiLabPersistedState {
  const base = defaultLabState();
  try {
    if (typeof localStorage === 'undefined') return base;
    const raw = readLocal(STORAGE_KEY);
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a saved CPU lab state');
    const rec = parsed as Partial<CpuAiLabPersistedState>;
    return {
      ...base,
      ...rec,
      engine: { ...base.engine, ...(rec.engine ?? {}) },
      connector: migrateConnector({ ...base.connector, ...(rec.connector ?? {}) }),
      rev2CheckedIds: rec.rev2CheckedIds && typeof rec.rev2CheckedIds === 'object' ? rec.rev2CheckedIds : {},
      briefEdits: rec.briefEdits && typeof rec.briefEdits === 'object' ? rec.briefEdits : {},
      gapSelectedDocIds: Array.isArray(rec.gapSelectedDocIds) ? rec.gapSelectedDocIds : [],
      rwSelectedDocIds: Array.isArray(rec.rwSelectedDocIds) ? rec.rwSelectedDocIds : [],
      qaLlmGiven: Array.isArray(rec.qaLlmGiven)
        ? rec.qaLlmGiven.filter(
            (g): g is { citekey: string; page: number; snippet: string } =>
              !!g && typeof g.citekey === 'string' && typeof g.page === 'number' && typeof g.snippet === 'string'
          )
        : [],
      qaTemplateId: typeof rec.qaTemplateId === 'string' ? rec.qaTemplateId : '',
      qaInstructions: typeof rec.qaInstructions === 'string' ? rec.qaInstructions : '',
      promptTemplates: sanitizeUserTemplates(rec.promptTemplates),
    };
  } catch {
    preserveUnreadable(STORAGE_KEY, 'CPU AI Lab data');
    return base;
  }
}

export function saveLabState(state: CpuAiLabPersistedState): void {
  if (typeof localStorage === 'undefined') return;
  saveLocalJson(STORAGE_KEY, state, 'the CPU AI Lab data');
}

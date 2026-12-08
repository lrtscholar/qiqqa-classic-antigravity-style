// Public types for the CPU search & research lab.
import type { DocRecord } from './bridge';
import { CPU_AI_LAB_CATALOG_ITEMS } from './suite_catalogs';

// ============================================================================
// Required Public Interfaces & 56-Feature Catalog
// ============================================================================

export interface DocPassageInput {
  doc: DocRecord;
  highlights?: { page: number; text: string; semanticLabel?: string; comment?: string }[];
  ocrTextByPage?: Record<number, string>;
}

export interface SemanticPassageHit {
  docId: string;
  citekey: string;
  title: string;
  page: number;
  snippet: string;
  denseScore: number;
  bm25Score: number;
  rrfScore: number;
  matchedConcepts: string[];
  /** False when the score came only from the paper's title or tags, not from this passage's own words. */
  passageMatched?: boolean;
}

export interface ExtractedRefItem {
  raw: string;
  authors: string;
  year: number | null;
  titleGuess: string;
  doi: string | null;
  matchedDocId: string | null;
}

export interface CpuSemanticLlmCtx {
  items: DocPassageInput[];
  onOpenDocAtPage: (docId: string, page: number) => void;
  /** Opens the page and marks the quoted sentence on it (falls back to onOpenDocAtPage when absent). */
  onOpenDocAtEvidence?: (docId: string, page: number, quote: string) => void;
  onSendToNotes?: (markdown: string, title: string) => void;
  onSendToMatrix?: (docId: string, slot: string, text: string) => void;
  /** Adds or updates the paper's row in the Notion suite's "Paper Briefs" database. */
  onSendBriefToNotion?: (brief: {
    docId: string;
    citekey: string;
    title: string;
    year: number | null;
    slots: { label: string; value: string; page: number }[];
  }) => Promise<string>;
  onCreateFlashcard?: (doc: DocRecord, front: string, back: string) => void;
  onAddMissingRef?: (ref: ExtractedRefItem) => void;
  onToast: (msg: string) => void;
}

export type MatryoshkaDim = 128 | 256 | 512 | 768;
export type RetrievalTaskKind = 'search' | 'qa' | 'fact_check' | 'clustering';

export type CopilotToolId =
  | 'search'
  | 'qa'
  | 'fact_check'
  | 'gaps'
  | 'reviewer2'
  | 'related_work'
  | 'brief'
  | 'glossary_refs';

export interface CatalogFeatureItem {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly tool?: CopilotToolId | 'engine' | 'connector';
}

export const CATALOG_ITEMS = CPU_AI_LAB_CATALOG_ITEMS as readonly CatalogFeatureItem[];


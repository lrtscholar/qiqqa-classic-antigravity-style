// Public types for the 3D Shelf, Topic Islands and Citation Galaxy suite.
import type { DocRecord } from './bridge';
import { SHELF3D_GALAXY_FEATURE_CATALOG } from './suite_catalogs';

// ============================================================================
// PUBLIC TYPES & FEATURE CATALOG (52 REAL, INTERACTIVE FEATURES)
// ============================================================================

export interface Shelf3dGalaxyCtx {
  docs: DocRecord[];
  getHighlightsCount?: (docId: string) => number;
  onOpenDoc: (docId: string, page?: number) => void;
  onOpenSplitDoc?: (docId: string) => void;
  onImportWork?: (item: {
    title: string;
    authors_display: string;
    year: number | null;
    venue: string;
    doi: string | null;
    abstract_text: string;
  }) => Promise<boolean>;
  onCiteDoc?: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}

export { SHELF3D_GALAXY_FEATURE_CATALOG };

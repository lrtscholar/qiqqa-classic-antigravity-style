// Keeps the shell's mirrors of the knowledge store (card list, note list, vault word count) up to
// date, and adopts notes, cards and the Brainstorm board that older releases kept in the desktop
// store. The vault and the Anki studio are the only places notes and cards are stored.

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import type { CanvasBoardRecord, NoteRecord, SrsCardItem } from './bridge';
import { INITIAL_NOTE_MARKDOWN, SEED_CANVAS_NODES } from './data';
import { withSuite } from './suite_loader';

export interface DesktopKnowledge {
  notes?: NoteRecord[];
  canvases?: CanvasBoardRecord[];
  cards?: SrsCardItem[];
}

const SAMPLE_NODE_TEXT = new Map(SEED_CANVAS_NODES.map((n) => [n.id, n.text]));

/** True when a stored board holds only the sample cards older releases showed on first run. */
function isSampleBoard(nodes: { id: string; text: string }[]): boolean {
  return nodes.length > 0 && nodes.every((n) => SAMPLE_NODE_TEXT.get(n.id) === n.text);
}

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const VISIBLE_KINDS_USING_MIRRORS = new Set(['start', 'workspace']);

/** Adopts desktop-store notes/cards/board once, then refreshes the shell's mirrors. */
export async function syncKnowledgeMirrors(desktop?: DesktopKnowledge): Promise<void> {
  try {
    await withSuite('knowledge', (k) => {
      let adopted = 0;
      if (desktop?.notes?.length) {
        adopted += k.adoptLegacyNotes(
          desktop.notes.filter((n) => !n.id.startsWith('seed-') && n.markdown_cache !== INITIAL_NOTE_MARKDOWN)
        );
      }
      const board = desktop?.canvases?.[0];
      if (board) {
        try {
          const parsed = JSON.parse(board.jsoncanvas_blob) as { nodes?: unknown; edges?: unknown };
          const nodes = Array.isArray(parsed.nodes) ? (parsed.nodes as Parameters<typeof k.adoptLegacyBrainstorm>[1]) : [];
          const edges = Array.isArray(parsed.edges) ? (parsed.edges as Parameters<typeof k.adoptLegacyBrainstorm>[2]) : [];
          if (!isSampleBoard(nodes) && k.adoptLegacyBrainstorm(board.id, nodes, edges)) adopted++;
        } catch {
          setToast('The Brainstorm board saved by an older version could not be read; it was left in the desktop store.');
        }
      }
      if (desktop?.cards?.length) adopted += k.adoptLegacyCards(desktop.cards);
      state.srsCards = [...k.studioCards()];
      state.notesList = k.vaultNoteRecords();
      state.vaultWordCount = state.notesList.reduce((sum, n) => sum + words(n.markdown_cache), 0);
      if (adopted > 0) {
        setToast(`Moved ${adopted} note(s), card(s) or board(s) from the desktop store into the vault and Anki studio.`);
      }
    });
  } catch (err) {
    setToast(`Could not open the notes and flashcards store: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const visible = Object.values(state.dockLayout.activeTabByGroup)
    .map((id) => state.dockLayout.tabs.find((t) => t.id === id)?.kind)
    .filter((k): k is NonNullable<typeof k> => Boolean(k));
  if (visible.some((k) => VISIBLE_KINDS_USING_MIRRORS.has(k))) shell.renderWorkspace();
}

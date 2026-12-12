// Keeps the shell's mirrors of the knowledge store (card list, note list, vault word count) up to
// date, and adopts notes, cards and the Brainstorm board that older releases kept in the desktop
// store. The vault and the Anki studio are the only places notes and cards are stored.

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import { invokeDesktop, invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import type { CanvasBoardRecord, NoteRecord, SrsCardItem } from './bridge';
import { INITIAL_NOTE_MARKDOWN, SEED_CANVAS_NODES } from './data';
import { withSuite, type SuiteModules } from './suite_loader';
import { vaultReadyForWrites } from './studio_vault';

export interface DesktopKnowledge {
  notes?: NoteRecord[];
  canvases?: CanvasBoardRecord[];
}

/** A card as the desktop engine's migration list returns it. */
interface NativeMigrationCard {
  card: {
    id: string;
    deck_id: string;
    source_anchor_id: string | null;
    card_kind: SrsCardItem['card_kind'];
    front_md: string;
    back_md: string;
    occlusion_json: string | null;
    state: number;
    stability: number;
    difficulty: number;
    due_at_ms: number;
    last_review_ms: number | null;
    reps: number;
    lapses: number;
    suspended: boolean;
    anki_guid: string | null;
  };
  deck_name: string | null;
}

interface NativeOcclusion {
  image_blob_blake3?: string;
  masks?: { label?: string; rect?: { x: number; y: number; w: number; h: number } }[];
  active_mask_index?: number;
}

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif'];

/** Image type from the first bytes of a base64 file, so a JPEG is not labelled as PNG. */
function imageMime(b64: string): string {
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('UklGR')) return 'image/webp';
  if (b64.startsWith('R0lGOD')) return 'image/gif';
  return 'image/png';
}

/** Reads an occlusion card's image from the desktop file store, whatever extension it was kept under. */
async function readOcclusionImage(blake3: string): Promise<string | undefined> {
  for (const ext of IMAGE_EXTS) {
    const b64 = await invokeDesktop<string>('read_cas_blob_base64', { blake3, ext });
    if (b64) return `data:${imageMime(b64)};base64,${b64}`;
  }
  return undefined;
}

/**
 * Reads every desktop card (no limit, suspended ones too) and returns the ones `pending` names, with
 * their occlusion masks and images (read only for those cards).
 */
async function readDesktopCards(pending: (ids: string[]) => Promise<string[]>) {
  const rows = await invokeDesktopOrThrow<NativeMigrationCard[]>('list_srs_cards_for_migration');
  const want = new Set(await pending(rows.map((r) => r.card.id)));
  const out = [];
  for (const { card: c, deck_name } of rows) {
    if (!want.has(c.id)) continue;
    let occlusionRects: { id: string; x: number; y: number; w: number; h: number; label: string }[] | undefined;
    let occlusionImageDataUrl: string | undefined;
    let activeMaskId: string | undefined;
    if (c.occlusion_json) {
      try {
        const occ = JSON.parse(c.occlusion_json) as NativeOcclusion;
        occlusionRects = (occ.masks ?? []).map((m, i) => ({
          id: `m${i + 1}`,
          x: (m.rect?.x ?? 0) * 100,
          y: (m.rect?.y ?? 0) * 100,
          w: Math.max(2, (m.rect?.w ?? 0) * 100),
          h: Math.max(2, (m.rect?.h ?? 0) * 100),
          label: m.label ?? `Mask ${i + 1}`,
        }));
        const active = occ.active_mask_index ?? 0;
        activeMaskId = occlusionRects[active]?.id ?? occlusionRects[0]?.id;
        // A missing image leaves the masks on a blank stage; the card text still says what to recall.
        if (occ.image_blob_blake3) occlusionImageDataUrl = await readOcclusionImage(occ.image_blob_blake3);
      } catch {
        occlusionRects = undefined;
      }
    }
    out.push({
      card: {
        id: c.id,
        deck_id: deck_name || c.deck_id,
        source_anchor_id: c.source_anchor_id,
        card_kind: c.card_kind,
        source_label: c.source_anchor_id ? `Anchor ${c.source_anchor_id.slice(0, 8)}` : 'Desktop deck',
        front: c.front_md,
        back: c.back_md,
        stability: c.stability,
        difficulty: c.difficulty,
        reps: c.reps,
        lapses: c.lapses,
        state: c.state,
        due_at_ms: c.due_at_ms,
        ...(occlusionRects?.length ? { occlusion_labels: occlusionRects.map((r) => r.label) } : {}),
      } satisfies SrsCardItem,
      rawDeckId: c.deck_id,
      suspended: c.suspended,
      lastReviewMs: c.last_review_ms,
      ankiGuid: c.anki_guid,
      occlusionRects,
      occlusionImageDataUrl,
      activeMaskId,
    });
  }
  return out;
}

const sampleNodeKey = (n: { id: string; text: string; x: number; y: number; width: number; height: number }) =>
  JSON.stringify([n.id, n.text, n.x, n.y, n.width, n.height]);
const SAMPLE_NODES = new Set(SEED_CANVAS_NODES.map(sampleNodeKey));

/** True when a stored board is exactly the sample board older releases showed (same cards, same places). */
function isSampleBoard(nodes: { id: string; text: string; x: number; y: number; width: number; height: number }[]): boolean {
  return nodes.length === SEED_CANVAS_NODES.length && nodes.every((n) => SAMPLE_NODES.has(sampleNodeKey(n)));
}

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Copies the card list, note list and word count the shell shows from the knowledge store. */
export function refreshKnowledgeMirrors(k: SuiteModules['knowledge']): void {
  state.srsCards = [...k.studioCards()];
  state.notesList = k.vaultNoteRecords();
  state.vaultWordCount = state.notesList.reduce((sum, n) => sum + words(n.markdown_cache), 0);
}

const VISIBLE_KINDS_USING_MIRRORS = new Set(['start', 'workspace']);

/** Adopts desktop-store notes/cards/board once, then refreshes the shell's mirrors. */
export async function syncKnowledgeMirrors(desktop?: DesktopKnowledge): Promise<void> {
  try {
    // Wait until this window holds the vault's copy; before that, a save could replace it. After a
    // failed vault load only the mirrors are read and nothing is adopted or saved.
    // Show what the store holds now, without waiting for a slow vault load.
    await withSuite('knowledge', refreshKnowledgeMirrors);
    const canWrite = await vaultReadyForWrites();
    await withSuite('knowledge', (k) => k.invalidateKnowledgeSuiteCache());
    let desktopCards: Awaited<ReturnType<typeof readDesktopCards>> | null = null;
    if (canWrite && desktop && isTauriRuntime()) {
      desktopCards = await readDesktopCards((ids) => withSuite('knowledge', (k) => k.pendingLegacyCardIds(ids)));
    }
    await withSuite('knowledge', async (k) => {
      let adopted = 0;
      const hadDesktopData = Boolean(isTauriRuntime() && (desktop?.notes?.length || desktop?.canvases?.length));
      if (!canWrite) desktop = undefined;
      if (desktopCards) adopted += await k.adoptLegacyCards(desktopCards);
      if (desktop?.notes?.length) {
        adopted += await k.adoptLegacyNotes(
          desktop.notes.filter(
            (n) => !n.id.startsWith('seed-') && n.markdown_cache !== INITIAL_NOTE_MARKDOWN && Boolean(n.markdown_cache.trim() || n.title.trim())
          )
        );
      }
      const board = desktop?.canvases?.[0];
      if (board) {
        try {
          const parsed = JSON.parse(board.jsoncanvas_blob) as { nodes?: unknown; edges?: unknown };
          const nodes = Array.isArray(parsed.nodes) ? (parsed.nodes as Parameters<typeof k.adoptLegacyBrainstorm>[1]) : [];
          const edges = Array.isArray(parsed.edges) ? (parsed.edges as Parameters<typeof k.adoptLegacyBrainstorm>[2]) : [];
          if (!isSampleBoard(nodes) && await k.adoptLegacyBrainstorm(board.id, nodes, edges)) adopted++;
        } catch {
          setToast('The Brainstorm board saved by an older version could not be read; it was left in the desktop store.');
        }
      }
      refreshKnowledgeMirrors(k);
      if (!canWrite && hadDesktopData) {
        setToast(
          'The desktop vault has not finished loading, so notes and cards from older versions stay in the desktop store for now. They move into the vault the next time it loads (restart Folio if this keeps showing).'
        );
      } else if (adopted > 0) {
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

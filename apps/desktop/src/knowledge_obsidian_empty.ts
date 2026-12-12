// Empty-vault start screen: a fresh profile has no notes, so instead of inventing one we offer
// the ways to begin (blank note, template, today's log, literature note from a paper, import).
import { createOrUpdateLiteratureNoteForDoc } from './knowledge_actions';
import { buildObsidianNoteFromTemplate } from './knowledge_markdown';
import { pickAndImportMarkdown } from './knowledge_obsidian_wiring';
import { saveSuiteState } from './knowledge_state';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState, VaultNote } from './knowledge_types';
import { html, setHtml } from './html_util';
import { newId } from './new_id';

export function blankVaultNote(title: string, folder: string): VaultNote {
  const nowIso = new Date().toISOString();
  return {
    id: newId('note'),
    title,
    folder,
    pinned: false,
    frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' },
    body: `# ${title}\n\n`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function renderObsidianEmptyVault(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const obs = state.obsidian;
  setHtml(
    host,
    html`<section class="fks-main fks-empty-vault" aria-labelledby="obs-empty-title">
      <div class="fks-empty-card">
        <h2 id="obs-empty-title">Your vault is empty</h2>
        <p>Notes you write here are plain Markdown with YAML properties, [[wiki links]], block references and Dataview queries. They also appear in the classic Notes tab.</p>
        <div class="fks-empty-actions">
          <button class="fks-btn fks-btn-primary" id="obs-empty-new">+ New note</button>
          <label class="fks-empty-field">
            <span>From a template</span>
            <select class="fks-select" id="obs-empty-template">
              <option value="">Choose…</option>
              <option value="zettel">Permanent note</option>
              <option value="lit">Literature note</option>
              <option value="moc">Map of content</option>
              <option value="protocol">Empirical protocol</option>
              <option value="daily">Today's lab log</option>
            </select>
          </label>
          ${ctx.docs.length > 0 &&
          html`<label class="fks-empty-field">
            <span>Literature note for a paper</span>
            <select class="fks-select" id="obs-empty-lit">
              <option value="">Choose a paper…</option>
              ${ctx.docs.map((d) => html`<option value="${d.id}">${d.citekey ? `@${d.citekey} — ` : ''}${d.title.slice(0, 60)}</option>`)}
            </select>
          </label>`}
          <button class="fks-btn" id="obs-empty-import">⬆ Import Markdown or vault bundle</button>
        </div>
        <div class="fks-empty-actions">
          <button class="fks-btn fks-btn-xs" data-obs-mode="canvas">🎨 Open canvas</button>
          <button class="fks-btn fks-btn-xs" data-obs-mode="graph">🕸️ Open graph</button>
        </div>
      </div>
    </section>`
  );

  const open = (note: VaultNote) => {
    obs.notes.unshift(note);
    obs.activeNoteId = note.id;
    obs.workspaceMode = 'split';
    saveSuiteState(state);
    rerender();
  };
  host.querySelector('#obs-empty-new')?.addEventListener('click', () => open(blankVaultNote('Untitled', '20 Permanent Zettels')));
  host.querySelector<HTMLSelectElement>('#obs-empty-template')?.addEventListener('change', (ev) => {
    const kind = (ev.target as HTMLSelectElement).value as 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily' | '';
    if (kind) open(buildObsidianNoteFromTemplate(kind, ctx.docs));
  });
  host.querySelector<HTMLSelectElement>('#obs-empty-lit')?.addEventListener('change', async (ev) => {
    const doc = ctx.docs.find((d) => d.id === (ev.target as HTMLSelectElement).value);
    if (!doc) return;
    const saved = await createOrUpdateLiteratureNoteForDoc(doc, ctx.getDocHighlights?.(doc.id) ?? [], {
      libraryId: ctx.libraryId, isCurrent: ctx.isCurrent,
    });
    if (!saved) {
      (ev.target as HTMLSelectElement).value = '';
      ctx.onToast('Could not save the literature note. Choose the paper again to retry.');
    }
  });
  host.querySelector('#obs-empty-import')?.addEventListener('click', () =>
    pickAndImportMarkdown({ ctx, obs, rerender, state })
  );
  host.querySelectorAll<HTMLElement>('[data-obs-mode]').forEach((btn) =>
    btn.addEventListener('click', () => {
      obs.workspaceMode = btn.dataset.obsMode as 'canvas' | 'graph';
      saveSuiteState(state);
      rerender();
    })
  );
}

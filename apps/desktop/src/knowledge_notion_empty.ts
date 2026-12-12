// Notion suite with no databases (all deleted or none restored), and creating a database from a template.
import { buildDatabaseFromTemplate, DB_TEMPLATE_CHOICES } from './knowledge_db_templates';
import { persistSuiteView } from './knowledge_state';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { html, setHtml } from './html_util';

/** Adds an empty database built from a template and makes it active. */
export async function addDatabaseFromTemplate(state: PersistedKnowledgeSuitesState, key: string): Promise<boolean> {
  const db = buildDatabaseFromTemplate(key);
  if (!db) return false;
  state.notion.databases.push(db);
  state.notion.activeDbId = db.id;
  state.notion.peekRowId = null;
  return persistSuiteView(state);
}

export function renderNotionNoDatabases(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  setHtml(
    host,
    html`<section class="fks-main fks-empty-vault" aria-labelledby="not-empty-title">
      <div class="fks-empty-card">
        <h2 id="not-empty-title">No databases yet</h2>
        <p>Start from a template. Each one is an empty table with typed properties and views; add your own rows.</p>
        <div class="fks-template-grid">
          ${DB_TEMPLATE_CHOICES.map(
            (t) => html`<button class="fks-template-card" data-not-template="${t.key}">
              <strong>${t.icon} ${t.name}</strong>
              <span>${t.description}</span>
            </button>`
          )}
        </div>
      </div>
    </section>`
  );
  host.querySelectorAll<HTMLElement>('[data-not-template]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (await addDatabaseFromTemplate(state, btn.dataset.notTemplate ?? '')) {
        ctx.onToast(`Created an empty "${state.notion.databases[state.notion.databases.length - 1].name}" database.`);
        rerender();
      }
    })
  );
}

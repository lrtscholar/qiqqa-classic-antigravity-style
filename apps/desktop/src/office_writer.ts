// Academic Writer UI.
import type { AcademicOfficeStatsCtx, OfficeStatsPersistedState } from './office_types';
import {
  FALLBACK_SCHOLARLY_REFS,
  WRITER_TEMPLATES,
  analyzeAcademicProse,
  renderRichScholarlyMarkdown,
} from './office_writer_core';
import { renderWriterShell, renderWriterWorkbench } from './office_writer_view';
import { wireWriterToolbar, wireWriterWorkbench } from './office_writer_wiring';
import { renderRrLetterMode } from './office_writer_rr';
import { renderWriterPreview } from './office_writer_view';

// ============================================================================
// Sub-Workbench 1 UI: Academic Writer Pro
// ============================================================================

export function renderWriterSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const w = state.writer;
  const tplMeta = WRITER_TEMPLATES.find((t) => t.id === w.templateId) ?? WRITER_TEMPLATES[0];
  const diag = analyzeAcademicProse(w.bodyMarkdown);
  const renderedPreview = renderRichScholarlyMarkdown(w.bodyMarkdown, w.citationStyle, ctx.docs, w.trackedChanges);
  const pendingChanges = w.trackedChanges.filter((c) => c.status === 'pending');
  const openComments = w.marginComments.filter((c) => !c.resolved);
  const addressedRr = w.rrRows.filter((r) => r.status === 'Addressed').length;

  const vaultDocsList: { id: string | null; citekey: string; label: string }[] =
    ctx.docs.length > 0
      ? ctx.docs.slice(0, 24).map((d) => ({
          id: d.id,
          citekey: d.citekey,
          label: `@${d.citekey} — ${d.title} (${d.year ?? 'n.d.'})`,
        }))
      : Object.entries(FALLBACK_SCHOLARLY_REFS).map(([k, v]) => ({
          id: null,
          citekey: k,
          label: `@${k} — ${v.title} (${v.year})`,
        }));
  renderWriterShell({ addressedRr, ctx, host, pendingChanges, w });

  const stage = host.querySelector<HTMLElement>('#aos-w-stage');
  if (!stage) return;
  wireWriterToolbar({ ctx, host, renderedPreview, rerenderAll, state, tplMeta, w });

  // --- Sub-view A: R&R Point-by-Point Letter Builder ---
  if (w.mode === 'rr_letter') {
    renderRrLetterMode({ ctx, rerenderAll, stage, state, w });
    return;
  }

  // --- Sub-view B: Live Typeset & Print Preview ---
  if (w.mode === 'preview') {
    renderWriterPreview({ renderedPreview, stage, tplMeta, w });
    return;
  }
  renderWriterWorkbench({ diag, openComments, pendingChanges, renderedPreview, stage, tplMeta, vaultDocsList, w });
  wireWriterWorkbench({ ctx, rerenderAll, stage, state, w });
}

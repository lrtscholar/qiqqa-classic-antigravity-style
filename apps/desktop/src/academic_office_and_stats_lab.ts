// ============================================================================
// Academic Office Pro & PRISMA / Meta-Analysis / Econometrics Lab
// Shell for four scholarly workbenches, each in its own office_*.ts module:
//   1. LibreOffice-Class Academic Writer Pro (7 Journal Templates, Track Changes,
//      Margin Comment Threads, 8-Category Phrasebank, 7 Citation Styles, KaTeX
//      Equation Palette, Readability/Passive/Hedging Diagnostics, R&R Letter
//      Builder, .fodt / .doc / .tex / .typ / .md exports)
//   2. Calc Statistical & Empirical Sheet (12+ Live Formulas, CSV/TSV/.fods I/O,
//      Viridis/Cool-Warm/GYR Conditional Color Scales, Pivot Grouping, 5-Mode
//      Publication SVG/PNG Chart Studio with OLS Regression & 95% CI Band)
//   3. Impress Academic Slide Deck & 3-Column Research Poster Studio (4 Deck
//      Generators, 6 Slide Layouts, KaTeX & Chart Embeds, @citekey Auto-Bib,
//      Speaker Notes, Live Presenter Rehearsal Pace Timer, HTML5 & Handout Export)
//   4. PRISMA 2020, DerSimonian-Laird Meta-Analysis & StatCheck Lab (Official
//      PRISMA 2020 SVG Flowchart, PICO/SPIDER/CIMO Protocol, Dual-Reviewer
//      Cohen's Kappa & PABAK, Cochrane RoB 2 Traffic-Light SVG, Forest &
//      Contour-Enhanced Funnel Plots, Egger's Test, Leave-One-Out Sensitivity,
//      GRIM, Exact Lanczos Incomplete-Beta/Gamma StatCheck Auditor, A-Priori
//      Power Curve SVG, Universal Effect-Size Converter, Axial Coding Matrix)
// ============================================================================
import { renderCalcSubSuite } from './office_calc';
import { renderSlidesSubSuite, stopRehearsalTimer } from './office_impress';
import { renderPrismaStatsSubSuite } from './office_prisma';
import { createDefaultState, loadState, saveState, setCurrentSampleContent } from './office_state';
import { ensureOfficeStatsStyles } from './office_styles';
import { escapeHtml } from './office_util';
import { renderWriterSubSuite } from './office_writer';
import type { AcademicOfficeStatsCtx, OfficeStatsSubSuite } from './office_types';
import { OFFICE_STATS_FEATURE_CATALOG } from './suite_catalogs';
import { mountOfficeRecovery } from './office_file';
import { OFFICE_WRITERS } from './office_store_lock';

// The tools live in office_*.ts; these re-exports keep the public API (and the unit tests) stable.
export { OFFICE_STATS_FEATURE_CATALOG };
export { computeCalcPivot, detectDataEndRow } from './office_calc';
export { evaluateSpreadsheetGrid } from './office_calc_engine';
export { computeOlsRegression, spreadsheetTTest } from './office_math';
export { checkGrim, computeCohensKappa, runPoolCore } from './office_meta';
export { buildPrisma2020Svg, prismaTotals } from './office_prisma_svg';
export { appendToWriterProManuscript } from './office_clip_target';
export { buildReferenceDocx, buildReportDocx } from './office_docx';
export { buildEvidenceXlsx } from './office_xlsx';
export { createDefaultCalcCells, getWriterProSnapshot, markSampleSvg } from './office_state';
export type { AcademicOfficeStatsCtx, OfficeStatsSubSuite } from './office_types';

// ============================================================================
// Main Entry Point: renderAcademicOfficeAndStatsLabTab
// ============================================================================

export function renderAcademicOfficeAndStatsLabTab(
  container: HTMLElement,
  ctx: AcademicOfficeStatsCtx,
  initialSubSuite?: OfficeStatsSubSuite
): void {
  ensureOfficeStatsStyles();
  const state = loadState(ctx.docs);
  setCurrentSampleContent(state.sampleContent);
  if (initialSubSuite && state.activeSubSuite !== initialSubSuite) {
    state.activeSubSuite = initialSubSuite;
    saveState(state);
  }

  let catalogOpen = false;
  let catalogQuery = '';

  const renderShell = () => {
    if (state.activeSubSuite !== 'slides') {
      stopRehearsalTimer();
    }

    const filteredCatalog = OFFICE_STATS_FEATURE_CATALOG.filter(
      (f) =>
        !catalogQuery ||
        f.title.toLowerCase().includes(catalogQuery.toLowerCase()) ||
        f.category.toLowerCase().includes(catalogQuery.toLowerCase())
    );

    container.innerHTML = `
      <div class="aos-root">
        <div class="aos-topbar">
          <div class="aos-suite-tabs">
            <button class="aos-suite-tab ${state.activeSubSuite === 'writer' ? 'active' : ''}" data-suite="writer">
              1. Academic Writer Pro
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'calc' ? 'active' : ''}" data-suite="calc">
              2. Calc Statistical Sheet
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'slides' ? 'active' : ''}" data-suite="slides">
              3. Impress Slides &amp; Poster
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'prisma_stats' ? 'active' : ''}" data-suite="prisma_stats">
              4. PRISMA, Meta-Analysis &amp; StatCheck Lab
            </button>
          </div>
          <div class="is-b88d181">
            <button class="aos-btn aos-btn-sm" id="aos-toggle-catalog">
              Feature guide
            </button>
            <button class="aos-btn aos-btn-sm" id="aos-reset-defaults" title="Replace everything in these four tools with the original sample data">
              Restore sample data
            </button>
          </div>
        </div>
        ${
          state.sampleContent
            ? `<div class="aos-sample-notice" role="note">
                <span><strong>Sample data.</strong> These tools open with made-up examples so you can try them: the authors, studies, registration ID, counts and results are fictional. Figures and exports carry a "Sample data" mark until you replace the examples and remove the marks.</span>
                <button class="aos-btn aos-btn-sm aos-nowrap" id="aos-sample-clear" title="Use this once Writer, Calc, Slides and PRISMA hold your own work">Remove sample marks</button>
              </div>`
            : ''
        }

        ${
          catalogOpen
            ? `<div class="is-1028161">
                <div class="is-71729cd">
                  <strong>Feature guide (${filteredCatalog.length} shown)</strong>
                  <input class="is-30196da aos-input" id="aos-cat-q" placeholder="Filter features…" value="${escapeHtml(catalogQuery)}"/>
                </div>
                <div class="aos-pill-list">
                  ${filteredCatalog
                    .map((f) => {
                      const targetSuite: OfficeStatsSubSuite =
                        f.category.startsWith('Academic Writer') ? 'writer' :
                        f.category.startsWith('Calc') ? 'calc' :
                        f.category.startsWith('Impress') ? 'slides' : 'prisma_stats';
                      return `<button class="aos-btn aos-btn-sm" data-jump-suite="${targetSuite}" title="${escapeHtml(f.category)}">${escapeHtml(f.title)}</button>`;
                    })
                    .join('')}
                </div>
              </div>`
            : ''
        }

        <div class="aos-body" id="aos-subsuite-host"></div>
      </div>
    `;

    mountOfficeRecovery(container.querySelector<HTMLElement>('.aos-root')!, OFFICE_WRITERS.lab, renderShell);
    container.querySelectorAll<HTMLButtonElement>('[data-suite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.suite as OfficeStatsSubSuite;
        state.activeSubSuite = next;
        saveState(state);
        renderShell();
      });
    });

    container.querySelector<HTMLButtonElement>('#aos-toggle-catalog')?.addEventListener('click', () => {
      catalogOpen = !catalogOpen;
      renderShell();
    });

    container.querySelector<HTMLInputElement>('#aos-cat-q')?.addEventListener('input', (e) => {
      catalogQuery = (e.target as HTMLInputElement).value;
      renderShell();
      const qEl = container.querySelector<HTMLInputElement>('#aos-cat-q');
      if (qEl) {
        qEl.focus();
        qEl.setSelectionRange(catalogQuery.length, catalogQuery.length);
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-jump-suite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeSubSuite = btn.dataset.jumpSuite as OfficeStatsSubSuite;
        catalogOpen = false;
        saveState(state);
        renderShell();
      });
    });

    container.querySelector<HTMLButtonElement>('#aos-sample-clear')?.addEventListener('click', () => {
      const ok = window.confirm(
        'Remove the "Sample data" marks from figures and exports? Do this only after you have replaced the example authors, text and numbers with your own work.'
      );
      if (!ok) return;
      state.sampleContent = false;
      saveState(state);
      ctx.onToast('Sample marks removed. Restore sample data brings the examples and marks back.');
      renderShell();
    });

    container.querySelector<HTMLButtonElement>('#aos-reset-defaults')?.addEventListener('click', () => {
      stopRehearsalTimer();
      const fresh = createDefaultState(ctx.docs);
      fresh.activeSubSuite = state.activeSubSuite;
      Object.assign(state, fresh);
      saveState(state);
      ctx.onToast('Restored the sample data in Writer, Calc, Slides and PRISMA.');
      renderShell();
    });

    const subHost = container.querySelector<HTMLElement>('#aos-subsuite-host');
    if (!subHost) return;

    if (state.activeSubSuite === 'writer') {
      renderWriterSubSuite(subHost, state, ctx, renderShell);
    } else if (state.activeSubSuite === 'calc') {
      renderCalcSubSuite(subHost, state, ctx, renderShell);
    } else if (state.activeSubSuite === 'slides') {
      renderSlidesSubSuite(subHost, state, ctx, renderShell);
    } else {
      renderPrismaStatsSubSuite(subHost, state, ctx, renderShell);
    }
  };

  renderShell();
}

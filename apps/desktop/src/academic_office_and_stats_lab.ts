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
import { chooseOfficeFile, createDefaultState, editorState, officeRecovery, previousOfficeFile, saveState, setCurrentSampleContent } from './office_state';
import { mountWritingRecovery, writingDraft } from './writing_recovery';
import { html, setHtml } from './html_util';
import { ensureOfficeStatsStyles } from './office_styles';
import { icon } from './icons';
import { renderWriterSubSuite } from './office_writer';
import type { AcademicOfficeStatsCtx, OfficeStatsSubSuite } from './office_types';
import { OFFICE_STATS_FEATURE_CATALOG } from './suite_catalogs';

// The tools live in office_*.ts; these re-exports keep the public API (and the unit tests) stable.
export { OFFICE_STATS_FEATURE_CATALOG };
export { computeCalcPivot, detectDataEndRow } from './office_calc';
export { evaluateSpreadsheetGrid } from './office_calc_engine';
export { computeOlsRegression, spreadsheetTTest } from './office_math';
export { checkGrim, computeCohensKappa, runPoolCore } from './office_meta';
export { buildPrisma2020Svg, prismaTotals } from './office_prisma_svg';
export { appendToWriterProManuscript } from './office_clip_target';
export { buildReferenceDocx } from './office_docx';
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
  if (!ctx.isCurrent()) return;
  let state: ReturnType<typeof editorState>;
  try {
    const previous = previousOfficeFile(ctx.libraryId);
    if (previous && !writingDraft('office', ctx.libraryId)) {
      setHtml(container, html`<div class="aos-root"><section class="aos-body">
        <div class="aos-card">
          <h2>Choose your Office file for ${ctx.libraryTitle}</h2>
          <p>Your earlier Office file has no library label. Copy it here if this library contains its sources.
            The original stays intact. This choice covers Writer, Calc, Slides and the review lab.</p>
          <strong>${previous.title || 'Untitled manuscript'}</strong>
          <blockquote>${previous.excerpt || 'Empty manuscript'}</blockquote>
          <div class="aos-suite-tabs">
            <button type="button" class="aos-btn aos-btn-primary" data-office-copy>Copy previous file here</button>
            <button type="button" class="aos-btn" data-office-new>Start separately with sample data</button>
          </div>
          <p data-office-choice-error role="alert"></p>
        </div>
      </section></div>`);
      const choose = async (copy: boolean) => {
        const saved = await chooseOfficeFile(ctx.docs, ctx.libraryId, previous.raw, copy, ctx.isCurrent);
        if (!ctx.isCurrent()) return;
        if (!saved) {
          container.querySelector('[data-office-choice-error]')!.textContent =
            'The library or file changed, or the copy could not be saved. Reopen Office to review it again.';
          return;
        }
        renderAcademicOfficeAndStatsLabTab(container, ctx, initialSubSuite);
      };
      container.querySelector('[data-office-copy]')!.addEventListener('click', () => choose(true));
      container.querySelector('[data-office-new]')!.addEventListener('click', () => choose(false));
      return;
    }
    state = editorState(ctx.docs, ctx.libraryId);
  } catch (error) {
    setHtml(container, html`<p role="alert">${error instanceof Error ? error.message : 'Could not open the Office file.'}</p>`);
    return;
  }
  setCurrentSampleContent(state.sampleContent);
  if (initialSubSuite) state.activeSubSuite = initialSubSuite;

  let catalogOpen = false;
  let catalogQuery = '';

  const renderShell = () => {
    if (!ctx.isCurrent() || state.libraryId !== ctx.libraryId) return;
    if (state.activeSubSuite !== 'slides') {
      stopRehearsalTimer();
    }

    const filteredCatalog = OFFICE_STATS_FEATURE_CATALOG.filter(
      (f) =>
        !catalogQuery ||
        f.title.toLowerCase().includes(catalogQuery.toLowerCase()) ||
        f.category.toLowerCase().includes(catalogQuery.toLowerCase())
    );

    setHtml(container, html`
      <div class="aos-root">
        <div class="aos-topbar">
          <div class="aos-suite-tabs" role="group" aria-label="Office tools">
            <button class="aos-suite-tab ${state.activeSubSuite === 'writer' ? 'active' : ''}" data-suite="writer"
                aria-pressed="${String(state.activeSubSuite === 'writer')}" title="Academic Writer Pro">
              ${icon('word')} Writer Pro
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'calc' ? 'active' : ''}" data-suite="calc"
                aria-pressed="${String(state.activeSubSuite === 'calc')}" title="Calc statistical sheet">
              ${icon('sheet')} Calc
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'slides' ? 'active' : ''}" data-suite="slides"
                aria-pressed="${String(state.activeSubSuite === 'slides')}" title="Impress slides and posters">
              ${icon('play')} Slides &amp; posters
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'prisma_stats' ? 'active' : ''}" data-suite="prisma_stats"
                aria-pressed="${String(state.activeSubSuite === 'prisma_stats')}" title="PRISMA, meta-analysis and StatCheck lab">
              ${icon('chart')} PRISMA &amp; statistics
            </button>
          </div>
          <div class="is-b88d181">
            <button class="aos-btn aos-btn-sm" id="aos-toggle-catalog" aria-expanded="${String(catalogOpen)}">
              ${icon('help', 14)} Feature guide
            </button>
            <button class="aos-btn aos-btn-sm" id="aos-reset-defaults" title="Replace everything in these four tools with the original sample data">
              Restore sample data
            </button>
          </div>
        </div>
        ${
          state.sampleContent
            ? html`<div class="aos-sample-notice" role="note">
                <span><strong>Sample data.</strong> These tools open with made-up examples so you can try them: the authors, studies, registration ID, counts and results are fictional. Figures and exports carry a "Sample data" mark until you replace the examples and remove the marks.</span>
                <button class="aos-btn aos-btn-sm aos-nowrap" id="aos-sample-clear" title="Use this once Writer, Calc, Slides and PRISMA hold your own work">Remove sample marks</button>
              </div>`
            : ''
        }

        ${
          catalogOpen
            ? html`<div class="is-1028161">
                <div class="is-71729cd">
                  <strong>Feature guide (${filteredCatalog.length} shown)</strong>
                  <input class="is-30196da aos-input" id="aos-cat-q" aria-label="Filter Office features" placeholder="Filter features…" value="${catalogQuery}"/>
                </div>
                <div class="aos-pill-list">
                  ${filteredCatalog
                    .map((f) => {
                      const targetSuite: OfficeStatsSubSuite =
                        f.category.startsWith('Academic Writer') ? 'writer' :
                        f.category.startsWith('Calc') ? 'calc' :
                        f.category.startsWith('Impress') ? 'slides' : 'prisma_stats';
                      return html`<button class="aos-btn aos-btn-sm" data-jump-suite="${targetSuite}" title="${f.category}">${f.title}</button>`;
                    })}
                </div>
              </div>`
            : ''
        }

        <div class="aos-body" id="aos-subsuite-host"></div>
      </div>
    `);

    mountWritingRecovery(container.querySelector<HTMLElement>('.aos-root')!, 'office', ctx.libraryId,
      officeRecovery(state, ctx.libraryId, () => {
        if (ctx.isCurrent()) renderAcademicOfficeAndStatsLabTab(container, ctx, state.activeSubSuite);
      }));
    container.querySelectorAll<HTMLButtonElement>('[data-suite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.suite as OfficeStatsSubSuite;
        state.activeSubSuite = next;
        saveState(state);
        const refocus = document.activeElement === btn;
        renderShell();
        if (refocus) container.querySelector<HTMLButtonElement>('.aos-suite-tab.active')?.focus();
      });
    });

    container.querySelector<HTMLButtonElement>('#aos-toggle-catalog')?.addEventListener('click', () => {
      catalogOpen = !catalogOpen;
      renderShell();
      container.querySelector<HTMLElement>(catalogOpen ? '#aos-cat-q' : '#aos-toggle-catalog')?.focus();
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

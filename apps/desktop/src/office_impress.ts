// Impress slide deck and three-column poster studio.
import type { DocRecord } from './bridge';
import { triggerBlobDownload } from './office_download';
import { SAMPLE_MARK_HTML, createSlideBlueprint, isSampleContent, saveState } from './office_state';
import type {
  AcademicOfficeStatsCtx,
  OfficeStatsPersistedState,
  PosterData,
  SlideDeckPresetId,
  SlideItem,
  SlideLayoutId,
  SlideThemeId,
  SlidesState,
} from './office_types';
import { escapeHtml, uid } from './office_util';
import { extractCitedKeysInOrder, resolveCitekeyEntry, safeRenderKatex } from './office_writer_core';
import type { ResolvedBibEntry } from './office_writer_core';

// ============================================================================
// Sub-Workbench 3: Impress Academic Slide Deck & 3-Column Poster Studio
// ============================================================================

let rehearsalIntervalId: number | null = null;
let rehearsalRunning = false;
let rehearsalSlideSec = 0;
let rehearsalTotalSec = 0;

export function stopRehearsalTimer(): void {
  if (rehearsalIntervalId !== null) {
    window.clearInterval(rehearsalIntervalId);
    rehearsalIntervalId = null;
  }
  rehearsalRunning = false;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatSlideInlineText(text: string, docs: DocRecord[]): string {
  const mathSegs: string[] = [];
  const tokenized = text.replace(/\$([^$\n]+)\$/g, (_, expr: string) => {
    const i = mathSegs.length;
    mathSegs.push(safeRenderKatex(expr, false));
    return `@@SM_${i}@@`;
  });
  let html = escapeHtml(tokenized);
  html = html.replace(/@([A-Za-z0-9_:-]+)/g, (_, key: string) => {
    const e = resolveCitekeyEntry(key, docs);
    return `<span style="font-weight:600;opacity:0.9;">(${escapeHtml(e.shortAuthor)}, ${escapeHtml(e.year)})</span>`;
  });
  html = html.replace(/@@SM_(\d+)@@/g, (_, idx: string) => mathSegs[Number(idx)] ?? '');
  return html;
}

function collectDeckCitedEntries(slides: SlideItem[], docs: DocRecord[]): ResolvedBibEntry[] {
  const blob = slides
    .map((s) => [s.title, s.subtitle, ...s.bullets, ...s.rightColBullets, s.equationCaption, s.figureCaption].join(' '))
    .join('\n');
  const keys = extractCitedKeysInOrder(blob);
  return keys.map((k) => resolveCitekeyEntry(k, docs));
}

function renderSingleSlideCanvasHtml(slide: SlideItem, idx: number, total: number, allSlides: SlideItem[], docs: DocRecord[]): string {
  const header = `
    <div>
      <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));opacity:0.7;text-transform:uppercase;letter-spacing:0.06em;">Slide ${idx + 1} of ${total} • ${slide.layout.toUpperCase()}</div>
      <h2 style="margin:4px 0 4px;font-size:23px;line-height:1.25;">${formatSlideInlineText(slide.title, docs)}</h2>
      ${slide.subtitle ? `<div style="font-size:14px;opacity:0.82;margin-bottom:14px;">${formatSlideInlineText(slide.subtitle, docs)}</div>` : ''}
    </div>
  `;

  let body = '';
  if (slide.layout === 'title') {
    body = `
      <div style="margin:auto 0;text-align:center;padding:22px 10px;">
        <h1 style="font-size:28px;margin:0 0 10px;">${formatSlideInlineText(slide.title, docs)}</h1>
        <div style="font-size:16px;opacity:0.88;margin-bottom:18px;">${formatSlideInlineText(slide.subtitle, docs)}</div>
        ${slide.bullets.map((b) => `<div style="font-size:14px;margin:4px 0;">${formatSlideInlineText(b, docs)}</div>`).join('')}
      </div>
    `;
    return body;
  }

  if (slide.layout === 'bullets') {
    body = `<ul style="font-size:16px;line-height:1.7;margin:8px 0 0 20px;padding:0;">
      ${slide.bullets.map((b) => `<li style="margin-bottom:8px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
    </ul>`;
  } else if (slide.layout === 'two_col') {
    body = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:6px;">
      <div style="padding:12px;border-radius:8px;background:rgba(128,128,128,0.10);">
        <ul style="margin:0 0 0 18px;padding:0;font-size:14.5px;line-height:1.6;">
          ${slide.bullets.map((b) => `<li style="margin-bottom:6px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
        </ul>
      </div>
      <div style="padding:12px;border-radius:8px;background:rgba(128,128,128,0.10);">
        <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(slide.rightColTitle || 'Comparison / Extension')}</div>
        <ul style="margin:0 0 0 18px;padding:0;font-size:14.5px;line-height:1.6;">
          ${slide.rightColBullets.map((b) => `<li style="margin-bottom:6px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
        </ul>
      </div>
    </div>`;
  } else if (slide.layout === 'equation') {
    body = `<div style="margin:16px 0;padding:18px;border-radius:8px;background:rgba(128,128,128,0.11);text-align:center;font-size:18px;overflow-x:auto;">
        ${safeRenderKatex(slide.equationTex || 'Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\varepsilon_{it}', true)}
      </div>
      <div style="font-size:13.5px;opacity:0.9;text-align:center;">${formatSlideInlineText(slide.equationCaption, docs)}</div>`;
  } else if (slide.layout === 'figure') {
    body = `<div style="display:grid;grid-template-columns:${slide.bullets.length > 0 ? '1.35fr 1fr' : '1fr'};gap:14px;align-items:center;">
      <div style="background:#ffffff;color:#0f172a;padding:8px;border-radius:8px;text-align:center;overflow:hidden;">
        ${
          slide.figureSvg
            ? slide.figureSvg
            : '<div style="padding:36px 12px;font-size:13px;color:#475569;">[Figure Placeholder — Push any Chart from Calc or Forest/Funnel Plot from PRISMA Lab]</div>'
        }
        <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:#334155;margin-top:4px;">${escapeHtml(slide.figureCaption)}</div>
      </div>
      ${
        slide.bullets.length > 0
          ? `<ul style="font-size:14px;line-height:1.55;margin:0 0 0 18px;padding:0;">
              ${slide.bullets.map((b) => `<li style="margin-bottom:6px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
            </ul>`
          : ''
      }
    </div>`;
  } else if (slide.layout === 'references') {
    const entries = collectDeckCitedEntries(allSlides, docs);
    body =
      entries.length === 0
        ? '<div style="opacity:0.75;">Add @citekey tags in any slide bullet to populate this bibliography slide automatically.</div>'
        : `<div style="font-size:13px;line-height:1.55;display:flex;flex-direction:column;gap:7px;">
            ${entries.map((e) => `<div>• <strong>${escapeHtml(e.shortAuthor)} (${escapeHtml(e.year)})</strong>. ${escapeHtml(e.title)}. <em>${escapeHtml(e.venue)}</em>.</div>`).join('')}
          </div>`;
  }

  return `${header}<div style="flex:1;">${body}</div><div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));opacity:0.65;margin-top:14px;display:flex;justify-content:space-between;"><span>Folio Impress Academic Studio</span><span>Budget: ${slide.targetSec}s${slide.recordedSec > 0 ? ` • Last Lap: ${slide.recordedSec}s` : ''}</span></div>`;
}

function buildStandaloneHtml5Deck(s: SlidesState, docs: DocRecord[]): string {
  const sections = s.slides
    .map(
      (sl, idx) => `<section class="slide" data-idx="${idx}" style="display:${idx === 0 ? 'flex' : 'none'};">
        ${renderSingleSlideCanvasHtml(sl, idx, s.slides.length, s.slides, docs)}
        <aside class="notes" style="display:none;margin-top:16px;padding:10px;border-top:1px dashed rgba(128,128,128,0.4);font-size:13px;">
          <strong>Speaker Notes:</strong> ${escapeHtml(sl.speakerNotes)}
        </aside>
      </section>`
    )
    .join('\n');

  const bg =
    s.themeId === 'oxford_navy' ? '#13294b' :
    s.themeId === 'midnight_keynote' ? '#0f172a' :
    s.themeId === 'eth_minimal' ? '#ffffff' : '#f8f2de';
  const fg = s.themeId === 'oxford_navy' || s.themeId === 'midnight_keynote' ? '#f8fafc' : '#1e293b';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Academic Slide Deck</title>
  <style>/* Offline maths: show KaTeX's built-in MathML (rendered natively by the browser), no CDN. */ .katex-html{display:none} .katex-display{display:block;text-align:center;margin:0.6em 0}</style>
  <style>
    body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:${bg}; color:${fg}; display:flex; flex-direction:column; min-height:100vh; }
    .slide { flex:1; max-width:1040px; width:92%; margin:28px auto; padding:36px 44px; flex-direction:column; justify-content:space-between; border:1px solid rgba(128,128,128,0.28); border-radius:12px; box-sizing:border-box; }
    .bar { text-align:center; padding:10px; font-size:12px; opacity:0.8; }
    button { padding:5px 12px; margin:0 4px; cursor:pointer; }
  </style></head><body>
  ${sections}
  <div class="bar">
    <button onclick="go(-1)">← Prev</button>
    <span id="counter">1 / ${s.slides.length}</span>
    <button onclick="go(1)">Next →</button>
    <button onclick="toggleNotes()">Toggle Notes (S)</button>
  </div>
  <script>
    let cur = 0;
    const slides = document.querySelectorAll('.slide');
    function go(d) {
      slides[cur].style.display = 'none';
      cur = Math.max(0, Math.min(slides.length - 1, cur + d));
      slides[cur].style.display = 'flex';
      document.getElementById('counter').textContent = (cur + 1) + ' / ' + slides.length;
    }
    function toggleNotes() {
      document.querySelectorAll('.notes').forEach(n => n.style.display = n.style.display === 'none' ? 'block' : 'none');
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key.toLowerCase() === 's') toggleNotes();
    });
  </script></body></html>`;
}

function buildPrintableHandoutHtml(s: SlidesState, docs: DocRecord[]): string {
  const rows = s.slides
    .map(
      (sl, idx) => `<div style="display:grid;grid-template-columns:1.35fr 1fr;gap:18px;margin-bottom:22px;page-break-inside:avoid;border-bottom:1px solid #cbd5e1;padding-bottom:18px;">
        <div style="border:1px solid #94a3b8;border-radius:8px;padding:16px;">
          ${renderSingleSlideCanvasHtml(sl, idx, s.slides.length, s.slides, docs)}
        </div>
        <div style="font-size:12.5px;">
          <div style="font-weight:700;margin-bottom:6px;">Speaker Notes (${sl.targetSec}s):</div>
          <div style="margin-bottom:12px;color:#334155;">${escapeHtml(sl.speakerNotes)}</div>
          <div style="font-weight:700;margin-bottom:6px;">Audience Seminar Notes:</div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
        </div>
      </div>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Seminar Printable Handout</title></head>
  <body style="font-family:Georgia,serif;max-width:980px;margin:24px auto;color:#0f172a;">
    <h1 style="margin-bottom:18px;">Conference / Seminar Handout (${s.slides.length} Slides)</h1>
    ${rows}
  </body></html>`;
}

function renderPosterMarkup(p: PosterData, docs: DocRecord[]): string {
  const posterRefs = extractCitedKeysInOrder(`${p.col1Intro} ${p.col1Theory} ${p.col2Identification} ${p.col3Results}`).map((k) =>
    resolveCitekeyEntry(k, docs)
  );
  return `
    <div style="border:2px solid var(--q-link);border-radius:10px;overflow:hidden;background:var(--q-surface);color:var(--q-text);">
      <div style="background:var(--q-link);color:var(--q-on-link,#ffffff);padding:16px 22px;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
        <div>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));opacity:0.9;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(p.conference)}</div>
          <h2 style="margin:4px 0;font-size:20px;">${escapeHtml(p.title)}</h2>
          <div style="font-size:13px;"><strong>${escapeHtml(p.authors)}</strong> • ${escapeHtml(p.institution)}</div>
        </div>
        <div style="background:rgba(255,255,255,0.16);padding:8px 12px;border-radius:6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));text-align:right;">
          <div style="font-weight:700;">DOI / Preprint QR</div>
          <div>${escapeHtml(p.doiOrUrl)}</div>
        </div>
      </div>

      <div class="aos-poster-grid" style="padding:14px;">
        <div class="aos-card" style="margin:0;">
          <div class="aos-card-title"><span>1. Motivation &amp; Research Objective</span></div>
          <p style="margin:0 0 10px;">${formatSlideInlineText(p.col1Intro, docs)}</p>
          <div class="aos-card-title"><span>2. Theoretical Mechanism</span></div>
          <p style="margin:0;">${formatSlideInlineText(p.col1Theory, docs)}</p>
        </div>

        <div class="aos-card" style="margin:0;">
          <div class="aos-card-title"><span>3. Data &amp; Econometric Identification</span></div>
          <p style="margin:0 0 8px;">${formatSlideInlineText(p.col2Method, docs)}</p>
          <div style="padding:10px;background:var(--q-surface);border-radius:6px;text-align:center;margin-bottom:8px;overflow-x:auto;">
            ${safeRenderKatex(p.col2EquationTex, true)}
          </div>
          <p style="margin:0 0 8px;font-size:12px;">${formatSlideInlineText(p.col2Identification, docs)}</p>
          ${
            p.embeddedSvg
              ? `<div style="background:#fff;padding:6px;border-radius:6px;">${p.embeddedSvg}</div>`
              : '<div class="aos-muted" style="padding:14px;border:1px dashed rgba(128,128,128,0.35);border-radius:6px;text-align:center;">Embed any SVG figure from Calc or PRISMA Forest Plot to display here.</div>'
          }
        </div>

        <div class="aos-card" style="margin:0;">
          <div class="aos-card-title"><span>4. Main Empirical Findings</span></div>
          <div style="white-space:pre-line;margin-bottom:10px;">${formatSlideInlineText(p.col3Results, docs)}</div>
          <div class="aos-card-title"><span>5. Policy &amp; Managerial Takeaways</span></div>
          <div style="white-space:pre-line;margin-bottom:10px;">${formatSlideInlineText(p.col3Takeaways, docs)}</div>
          <div class="aos-card-title"><span>Key References</span></div>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
            ${posterRefs.map((e) => `<div>• ${escapeHtml(e.shortAuthor)} (${escapeHtml(e.year)}). <em>${escapeHtml(e.venue)}</em>.</div>`).join('') || '<div class="aos-muted">Add @citekey in poster text.</div>'}
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderSlidesSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const s = state.slides;
  if (s.activeSlideIndex >= s.slides.length) s.activeSlideIndex = Math.max(0, s.slides.length - 1);
  const curSlide = s.slides[s.activeSlideIndex];
  const totalBudgetSec = s.slides.reduce((acc, sl) => acc + (sl.targetSec || 60), 0);

  const paceRatio = curSlide ? rehearsalSlideSec / Math.max(10, curSlide.targetSec) : 0;
  const paceBadgeClass = paceRatio > 1 ? 'aos-badge-err' : paceRatio > 0.82 ? 'aos-badge-warn' : 'aos-badge-ok';
  const paceLabel = paceRatio > 1 ? 'OVER PACE' : paceRatio > 0.82 ? 'WRAP UP' : 'ON PACE';

  host.innerHTML = `
    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <strong>Blueprint:</strong>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'deck' && s.presetId === 'conf_12' ? 'aos-btn-primary' : ''}" data-sgen="conf_12">12-Slide Conference Talk</button>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'deck' && s.presetId === 'jmp_seminar' ? 'aos-btn-primary' : ''}" data-sgen="jmp_seminar">Job Market Paper Seminar</button>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'deck' && s.presetId === 'thesis_defense' ? 'aos-btn-primary' : ''}" data-sgen="thesis_defense">Thesis Defense</button>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'poster' ? 'aos-btn-primary' : ''}" data-sgen="poster_3col">3-Column Research Poster</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <label class="aos-muted">Theme:</label>
        <select class="aos-select" id="aos-s-theme">
          <option value="looseleaf_paper" ${s.themeId === 'looseleaf_paper' ? 'selected' : ''}>Looseleaf Parchment</option>
          <option value="oxford_navy" ${s.themeId === 'oxford_navy' ? 'selected' : ''}>Oxford Navy Seminar</option>
          <option value="eth_minimal" ${s.themeId === 'eth_minimal' ? 'selected' : ''}>ETH Minimalist White</option>
          <option value="midnight_keynote" ${s.themeId === 'midnight_keynote' ? 'selected' : ''}>Midnight Keynote</option>
        </select>
        <button class="aos-btn aos-btn-sm" id="aos-s-exp-html5">Export HTML5 Deck</button>
        <button class="aos-btn aos-btn-sm" id="aos-s-exp-handout">Printable Handout</button>
      </div>
    </div>

    <!-- Presenter Rehearsal Timer Bar -->
    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <strong>Rehearsal Timer:</strong>
        <button class="aos-btn aos-btn-sm ${rehearsalRunning ? 'aos-btn-primary' : ''}" id="aos-s-timer-toggle">${rehearsalRunning ? 'Pause' : 'Start Rehearsal'}</button>
        <button class="aos-btn aos-btn-sm" id="aos-s-timer-lap" title="Record lap time on current slide & advance">Next Slide Lap →</button>
        <button class="aos-btn aos-btn-sm" id="aos-s-timer-reset">Reset</button>
        <span>Slide: <strong id="aos-s-clock-slide">${formatClock(rehearsalSlideSec)}</strong> / ${formatClock(curSlide?.targetSec ?? 60)}</span>
        <span class="aos-badge ${paceBadgeClass}" id="aos-s-pace-badge">${paceLabel}</span>
      </div>
      <div class="aos-muted">
        Total Elapsed: <strong id="aos-s-clock-total">${formatClock(rehearsalTotalSec)}</strong> / Deck Target ${formatClock(totalBudgetSec)}
      </div>
    </div>

    <div id="aos-s-main"></div>
  `;

  // Blueprint buttons
  host.querySelectorAll<HTMLButtonElement>('[data-sgen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.sgen as SlideDeckPresetId;
      s.presetId = pid;
      if (pid === 'poster_3col') {
        s.viewMode = 'poster';
      } else {
        s.viewMode = 'deck';
        s.slides = createSlideBlueprint(pid, ctx.docs);
        s.activeSlideIndex = 0;
      }
      saveState(state);
      ctx.onToast(pid === 'poster_3col' ? 'Switched to 3-Column Academic Research Poster Studio' : `Generated ${btn.textContent} slide deck`);
      rerenderAll();
    });
  });

  host.querySelector<HTMLSelectElement>('#aos-s-theme')?.addEventListener('change', (e) => {
    s.themeId = (e.target as HTMLSelectElement).value as SlideThemeId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-s-exp-html5')?.addEventListener('click', () => {
    const deckSample = isSampleContent();
    triggerBlobDownload('academic_slide_deck.html', buildStandaloneHtml5Deck(s, ctx.docs).replace('</body>', `${deckSample ? SAMPLE_MARK_HTML : ''}</body>`), 'text/html;charset=utf-8');
    ctx.onToast('Exported standalone keyboard-navigable HTML5 Slide Deck');
  });

  host.querySelector<HTMLButtonElement>('#aos-s-exp-handout')?.addEventListener('click', () => {
    const handoutSample = isSampleContent();
    triggerBlobDownload('seminar_handout.html', buildPrintableHandoutHtml(s, ctx.docs).replace('</body>', `${handoutSample ? SAMPLE_MARK_HTML : ''}</body>`), 'text/html;charset=utf-8');
    ctx.onToast('Exported printable seminar handout with lined audience note boxes');
  });

  // Rehearsal timer controls
  host.querySelector<HTMLButtonElement>('#aos-s-timer-toggle')?.addEventListener('click', () => {
    if (rehearsalRunning) {
      stopRehearsalTimer();
      rerenderAll();
    } else {
      rehearsalRunning = true;
      rehearsalIntervalId = window.setInterval(() => {
        rehearsalSlideSec += 1;
        rehearsalTotalSec += 1;
        const slEl = document.getElementById('aos-s-clock-slide');
        const totEl = document.getElementById('aos-s-clock-total');
        const badgeEl = document.getElementById('aos-s-pace-badge');
        if (slEl) slEl.textContent = formatClock(rehearsalSlideSec);
        if (totEl) totEl.textContent = formatClock(rehearsalTotalSec);
        if (badgeEl && curSlide) {
          const ratio = rehearsalSlideSec / Math.max(10, curSlide.targetSec);
          badgeEl.textContent = ratio > 1 ? 'OVER PACE' : ratio > 0.82 ? 'WRAP UP' : 'ON PACE';
          badgeEl.className = `aos-badge ${ratio > 1 ? 'aos-badge-err' : ratio > 0.82 ? 'aos-badge-warn' : 'aos-badge-ok'}`;
        }
      }, 1000);
      rerenderAll();
    }
  });

  host.querySelector<HTMLButtonElement>('#aos-s-timer-lap')?.addEventListener('click', () => {
    if (curSlide) curSlide.recordedSec = rehearsalSlideSec;
    rehearsalSlideSec = 0;
    if (s.activeSlideIndex < s.slides.length - 1) s.activeSlideIndex += 1;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-s-timer-reset')?.addEventListener('click', () => {
    stopRehearsalTimer();
    rehearsalSlideSec = 0;
    rehearsalTotalSec = 0;
    s.slides.forEach((sl) => { sl.recordedSec = 0; });
    saveState(state);
    rerenderAll();
  });

  const mainArea = host.querySelector<HTMLElement>('#aos-s-main');
  if (!mainArea) return;

  // --- Poster Studio Mode ---
  if (s.viewMode === 'poster') {
    const p = s.poster;
    mainArea.innerHTML = `
      <div style="margin-bottom:12px;">
        ${renderPosterMarkup(p, ctx.docs)}
      </div>
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Edit 3-Column Academic Research Poster Content</span>
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-p-exp-html">Export Printable Poster .html</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;">
          <label>Poster Title<br/><input class="aos-input" style="width:100%" data-pfield="title" value="${escapeHtml(p.title)}"/></label>
          <label>Authors<br/><input class="aos-input" style="width:100%" data-pfield="authors" value="${escapeHtml(p.authors)}"/></label>
          <label>Institution<br/><input class="aos-input" style="width:100%" data-pfield="institution" value="${escapeHtml(p.institution)}"/></label>
          <label>Conference &amp; Board #<br/><input class="aos-input" style="width:100%" data-pfield="conference" value="${escapeHtml(p.conference)}"/></label>
          <label>Col 1: Motivation<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col1Intro">${escapeHtml(p.col1Intro)}</textarea></label>
          <label>Col 1: Theory (@citekey)<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col1Theory">${escapeHtml(p.col1Theory)}</textarea></label>
          <label>Col 2: Data &amp; Design<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col2Method">${escapeHtml(p.col2Method)}</textarea></label>
          <label>Col 2: KaTeX Equation<br/><textarea class="aos-textarea" rows="3" style="width:100%;font-family:monospace;" data-pfield="col2EquationTex">${escapeHtml(p.col2EquationTex)}</textarea></label>
          <label>Col 3: Empirical Results<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col3Results">${escapeHtml(p.col3Results)}</textarea></label>
          <label>Col 3: Takeaways<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col3Takeaways">${escapeHtml(p.col3Takeaways)}</textarea></label>
        </div>
      </div>
    `;
    mainArea.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-pfield]').forEach((el) => {
      el.addEventListener('change', () => {
        const k = el.dataset.pfield as keyof PosterData;
        p[k] = el.value;
        saveState(state);
        rerenderAll();
      });
    });
    mainArea.querySelector<HTMLButtonElement>('#aos-p-exp-html')?.addEventListener('click', () => {
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(p.title)}</title>
      <style>/* Offline maths: show KaTeX's built-in MathML (rendered natively by the browser), no CDN. */ .katex-html{display:none} .katex-display{display:block;text-align:center;margin:0.6em 0}</style>
      <style>body{font-family:system-ui,sans-serif;margin:18px;background:#f8fafc;color:#0f172a;} .aos-poster-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;} .aos-card{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:12px;} .aos-card-title{font-weight:700;margin-bottom:6px;color:#1e3a8a;}</style>
      </head><body>${renderPosterMarkup(p, ctx.docs)}${isSampleContent() ? SAMPLE_MARK_HTML : ''}</body></html>`;
      triggerBlobDownload('research_poster_3col.html', html, 'text/html;charset=utf-8');
      ctx.onToast('Exported standalone 3-Column Academic Research Poster (.html)');
    });
    return;
  }

  // --- Deck Studio Mode ---
  if (!curSlide) return;
  mainArea.innerHTML = `
    <div style="display:grid;grid-template-columns:230px minmax(0,1fr);gap:12px;align-items:start;">
      <!-- Left Slide Sorter -->
      <div class="aos-card" style="padding:8px;">
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-s-add">+ Slide</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-dup">Dup</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-up" aria-label="Move slide up" title="Move slide up">↑</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-dn" aria-label="Move slide down" title="Move slide down">↓</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-del">Del</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:540px;overflow-y:auto;">
          ${s.slides
            .map(
              (sl, idx) => `
            <button class="aos-btn" data-sidx="${idx}" style="justify-content:space-between;text-align:left;${idx === s.activeSlideIndex ? 'border-color:var(--q-link);background:color-mix(in srgb, var(--q-link) 16%, var(--q-surface));font-weight:700;' : ''}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${escapeHtml(sl.title.slice(0, 22))}</span>
              <span class="aos-muted">${sl.targetSec}s</span>
            </button>`
            )
            .join('')}
        </div>
      </div>

      <!-- Right Live Canvas & Slide Editor -->
      <div>
        <div class="aos-slide-stage aos-slide-theme-${s.themeId}" style="margin-bottom:12px;">
          ${renderSingleSlideCanvasHtml(curSlide, s.activeSlideIndex, s.slides.length, s.slides, ctx.docs)}
        </div>

        <div class="aos-card">
          <div class="aos-card-title">
            <span>Slide ${s.activeSlideIndex + 1} Inspector &amp; Speaker Notes</span>
            <div style="display:flex;gap:6px;align-items:center;">
              <label class="aos-muted">Layout:
                <select class="aos-select" id="aos-sl-layout">
                  <option value="title" ${curSlide.layout === 'title' ? 'selected' : ''}>Title Slide</option>
                  <option value="bullets" ${curSlide.layout === 'bullets' ? 'selected' : ''}>Academic Bullets</option>
                  <option value="two_col" ${curSlide.layout === 'two_col' ? 'selected' : ''}>Two-Column Comparison</option>
                  <option value="equation" ${curSlide.layout === 'equation' ? 'selected' : ''}>Equation Spotlight (KaTeX)</option>
                  <option value="figure" ${curSlide.layout === 'figure' ? 'selected' : ''}>Figure / SVG Chart Embed</option>
                  <option value="references" ${curSlide.layout === 'references' ? 'selected' : ''}>Auto @citekey Bibliography</option>
                </select>
              </label>
              <label class="aos-muted">Target Sec:
                <input type="number" class="aos-input" id="aos-sl-sec" style="width:68px;" value="${curSlide.targetSec}" />
              </label>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label>Slide Title<br/><input class="aos-input" id="aos-sl-title" style="width:100%" value="${escapeHtml(curSlide.title)}"/></label>
            <label>Subtitle / Takeaway Header<br/><input class="aos-input" id="aos-sl-sub" style="width:100%" value="${escapeHtml(curSlide.subtitle)}"/></label>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label>Primary Bullets (one per line; supports <code>$math$</code> &amp; <code>@citekey</code>)<br/>
              <textarea class="aos-textarea" id="aos-sl-bullets" rows="4" style="width:100%">${escapeHtml(curSlide.bullets.join('\n'))}</textarea>
            </label>
            ${
              curSlide.layout === 'two_col'
                ? `<label>Right Column Title &amp; Bullets<br/>
                    <input class="aos-input" id="aos-sl-rtitle" style="width:100%;margin-bottom:4px;" value="${escapeHtml(curSlide.rightColTitle)}"/>
                    <textarea class="aos-textarea" id="aos-sl-rbullets" rows="3" style="width:100%">${escapeHtml(curSlide.rightColBullets.join('\n'))}</textarea>
                  </label>`
                : curSlide.layout === 'equation'
                  ? `<label>KaTeX Display Equation &amp; Intuition Note<br/>
                      <input class="aos-input" id="aos-sl-eq" style="width:100%;font-family:monospace;margin-bottom:4px;" value="${escapeHtml(curSlide.equationTex)}"/>
                      <textarea class="aos-textarea" id="aos-sl-eqcap" rows="3" style="width:100%">${escapeHtml(curSlide.equationCaption)}</textarea>
                    </label>`
                  : `<label>Speaker Notes &amp; Delivery Cues<br/>
                      <textarea class="aos-textarea" id="aos-sl-notes" rows="4" style="width:100%">${escapeHtml(curSlide.speakerNotes)}</textarea>
                    </label>`
            }
          </div>
          ${
            curSlide.layout === 'two_col' || curSlide.layout === 'equation'
              ? `<label>Speaker Notes<br/><textarea class="aos-textarea" id="aos-sl-notes" rows="2" style="width:100%">${escapeHtml(curSlide.speakerNotes)}</textarea></label>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  mainArea.querySelectorAll<HTMLButtonElement>('[data-sidx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.activeSlideIndex = Number(btn.dataset.sidx) || 0;
      rehearsalSlideSec = 0;
      saveState(state);
      rerenderAll();
    });
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-add')?.addEventListener('click', () => {
    s.slides.splice(s.activeSlideIndex + 1, 0, {
      id: uid('sl'), layout: 'bullets', title: 'New Analytical Point', subtitle: 'Supporting empirical evidence',
      bullets: ['Key empirical observation with $p < .01$', 'Mechanism check across cohorts'],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Transition smoothly to next point.', targetSec: 75, recordedSec: 0,
    });
    s.activeSlideIndex += 1;
    saveState(state);
    rerenderAll();
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-dup')?.addEventListener('click', () => {
    const copy: SlideItem = { ...curSlide, id: uid('sl'), bullets: [...curSlide.bullets], rightColBullets: [...curSlide.rightColBullets] };
    s.slides.splice(s.activeSlideIndex + 1, 0, copy);
    s.activeSlideIndex += 1;
    saveState(state);
    rerenderAll();
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-up')?.addEventListener('click', () => {
    if (s.activeSlideIndex > 0) {
      const idx = s.activeSlideIndex;
      const tmp = s.slides[idx - 1];
      s.slides[idx - 1] = s.slides[idx];
      s.slides[idx] = tmp;
      s.activeSlideIndex -= 1;
      saveState(state);
      rerenderAll();
    }
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-dn')?.addEventListener('click', () => {
    if (s.activeSlideIndex < s.slides.length - 1) {
      const idx = s.activeSlideIndex;
      const tmp = s.slides[idx + 1];
      s.slides[idx + 1] = s.slides[idx];
      s.slides[idx] = tmp;
      s.activeSlideIndex += 1;
      saveState(state);
      rerenderAll();
    }
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-del')?.addEventListener('click', () => {
    if (s.slides.length <= 1) return;
    s.slides.splice(s.activeSlideIndex, 1);
    s.activeSlideIndex = Math.max(0, s.activeSlideIndex - 1);
    saveState(state);
    rerenderAll();
  });

  mainArea.querySelector<HTMLSelectElement>('#aos-sl-layout')?.addEventListener('change', (e) => {
    curSlide.layout = (e.target as HTMLSelectElement).value as SlideLayoutId;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-sec')?.addEventListener('change', (e) => {
    curSlide.targetSec = Math.max(15, Number((e.target as HTMLInputElement).value) || 60);
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-title')?.addEventListener('change', (e) => {
    curSlide.title = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-sub')?.addEventListener('change', (e) => {
    curSlide.subtitle = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-bullets')?.addEventListener('change', (e) => {
    curSlide.bullets = (e.target as HTMLTextAreaElement).value.split('\n').map((l) => l.trim()).filter(Boolean);
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-rtitle')?.addEventListener('change', (e) => {
    curSlide.rightColTitle = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-rbullets')?.addEventListener('change', (e) => {
    curSlide.rightColBullets = (e.target as HTMLTextAreaElement).value.split('\n').map((l) => l.trim()).filter(Boolean);
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-eq')?.addEventListener('change', (e) => {
    curSlide.equationTex = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-eqcap')?.addEventListener('change', (e) => {
    curSlide.equationCaption = (e.target as HTMLTextAreaElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-notes')?.addEventListener('change', (e) => {
    curSlide.speakerNotes = (e.target as HTMLTextAreaElement).value;
    saveState(state);
  });
}

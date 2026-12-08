import { localYmd } from './date_local';
// v1.1.0 Submission Desk: journal compliance (limits, double-blind audit, citation cross-check),
// milestone back-planning, writing streak & word-velocity analytics, reading-to-writing nudges and
// a shareable co-author review packet. Runs 100% offline over your own manuscripts.

import type { DocRecord } from './bridge';
import {
  analyzeWritingLog,
  backPlanMilestones,
  countWords,
  daysBetween,
  extractCitekeys,
  splitManuscript,
  JOURNAL_PROFILES,
  readingToWritingNudge,
  recordWordCount,
  runComplianceCheck,
  type ComplianceReport,
  type JournalProfile,
  type PlannedMilestone,
  type WritingLogEntry,
} from './submission_desk_core';
import { triggerBrowserDownload } from './bridge';
import { escapeHtml } from './ui_modal';
import { html, rawHtml, setHtml } from './html_util';
import { asRecord, loadLocalJson, readLocal, saveLocalJson } from './local_store';
import { ABDC_2025_ANNOUNCEMENT_URL, FLAGSHIP_JOURNALS, RESEARCH_FIELDS } from './journal_alerts';
import {
  assessJournalFit,
  assessReferenceHealth,
  REFERENCE_PROBLEM_LABELS,
  shareLabel,
  type JournalFit,
  type ReferenceHealth,
} from './submission_desk_panels';
import { doiUrl } from './doi_url';

const DESK_KEY = 'folio_submission_desk_v1';

type SourceId = 'writer_pro' | 'quick_word' | 'manuscript' | 'paste';

interface DeskState {
  version: 1;
  source: SourceId;
  pasted: string;
  profileId: string;
  customProfile: JournalProfile;
  authorNames: string;
  affiliations: string;
  project: string;
  deadline: string;
  milestones: (PlannedMilestone & { done: boolean })[];
  writingLog: WritingLogEntry[];
  targetWords: number;
}

function defaultDesk(): DeskState {
  return {
    version: 1,
    source: 'writer_pro',
    pasted: '',
    profileId: 'amr',
    customProfile: { ...JOURNAL_PROFILES[0] },
    authorNames: '',
    affiliations: '',
    project: '',
    deadline: '',
    milestones: [],
    writingLog: [],
    targetWords: 9000,
  };
}

export function loadDesk(): DeskState {
  return loadLocalJson(
    DESK_KEY,
    'Submission Desk',
    (v) => {
      const raw = asRecord(v) as Partial<DeskState> | null;
      return raw && raw.version === 1 ? { ...defaultDesk(), ...raw } : null;
    },
    defaultDesk
  );
}

function saveDesk(d: DeskState) {
  saveLocalJson(DESK_KEY, d, 'the Submission Desk');
}

interface WriterProSnapshot {
  title: string;
  authors: string;
  affiliation: string;
  abstractText: string;
  keywords: string;
  bodyMarkdown: string;
  targetWords: number;
  /** True while Writer Pro still holds the shipped sample manuscript. */
  isSample?: boolean;
}

let writerProFallback: WriterProSnapshot | null = null;

function loadWriterPro(): WriterProSnapshot | null {
  // Read-only peek at the Office suite's data; that suite's own loader preserves unreadable data.
  try {
    const raw = JSON.parse(readLocal('folio_office_stats_lab_v1') || 'null') as {
      writer?: WriterProSnapshot;
      sampleContent?: boolean;
    } | null;
    if (raw?.writer) return { ...raw.writer, isSample: raw.sampleContent ?? writerProFallback?.isSample ?? false };
    return writerProFallback;
  } catch {
    return writerProFallback;
  }
}

export interface SubmissionDeskCtx {
  docs: DocRecord[];
  quickWordText: () => string;
  manuscriptText: () => string;
  papersReadSince: (isoDate: string) => number;
  onAddTodos: (items: { text: string; due: string }[]) => void;
  onOpenWriterPro: () => void;
  /** Opens a library record (Reference health "Open" buttons). */
  onOpenDoc?: (docId: string) => void;
  onToast: (msg: string) => void;
  /** Writer Pro's current manuscript when it has never been saved (the suite's built-in draft). */
  writerProFallback?: WriterProSnapshot | null;
}

function manuscriptFor(
  d: DeskState,
  ctx: SubmissionDeskCtx
): { id: string; label: string; text: string; isSample?: boolean } {
  if (d.source === 'writer_pro') {
    const w = loadWriterPro();
    if (w) {
      return {
        id: 'writer_pro',
        label: `Academic Writer Pro · ${w.title || 'Untitled'}`,
        isSample: w.isSample === true,
        text: `# ${w.title}\n\n## Abstract\n${w.abstractText}\n\nKeywords: ${w.keywords}\n\n${w.bodyMarkdown}`,
      };
    }
  }
  if (d.source === 'quick_word') return { id: 'quick_word', label: 'Quick Word (.docx)', text: ctx.quickWordText() };
  if (d.source === 'manuscript') return { id: 'manuscript', label: 'InCite manuscript', text: ctx.manuscriptText() };
  return { id: 'paste', label: 'Pasted text', text: d.pasted };
}

const today = () => localYmd();

/** Records today's word count for every manuscript source (called by the shell on saves too). */
export function logWritingSnapshot(ctx: Pick<SubmissionDeskCtx, 'quickWordText' | 'manuscriptText'>) {
  const d = loadDesk();
  const w = loadWriterPro();
  const entries: WritingLogEntry[] = [];
  if (w) entries.push({ date: today(), manuscriptId: 'writer_pro', words: countWords(`${w.abstractText}\n${w.bodyMarkdown}`) });
  entries.push({ date: today(), manuscriptId: 'quick_word', words: countWords(ctx.quickWordText()) });
  entries.push({ date: today(), manuscriptId: 'manuscript', words: countWords(ctx.manuscriptText()) });
  let log = d.writingLog;
  for (const e of entries) if (e.words > 0) log = recordWordCount(log, e);
  if (log !== d.writingLog) saveDesk({ ...d, writingLog: log });
}

function statusGlyph(s: string): string {
  return s === 'pass' ? '✓ Pass' : s === 'warn' ? '⚠ Check' : s === 'fail' ? '✗ Fix' : 'ℹ Info';
}

function profileOf(d: DeskState): JournalProfile {
  return d.profileId === 'custom' ? d.customProfile : JOURNAL_PROFILES.find((p) => p.id === d.profileId) ?? JOURNAL_PROFILES[1];
}

function splitNames(s: string): string[] {
  return s
    .split(/[;,\n]|\band\b/)
    .map((x) => x.replace(/\*|\d|†|‡/g, '').trim())
    .filter((x) => x.length > 2);
}

function buildReport(d: DeskState, ctx: SubmissionDeskCtx): { ms: ReturnType<typeof manuscriptFor>; report: ComplianceReport } {
  const ms = manuscriptFor(d, ctx);
  const w = loadWriterPro();
  const authorNames = splitNames(d.authorNames || (d.source === 'writer_pro' ? w?.authors ?? '' : ''));
  const affiliations = splitNames(d.affiliations || (d.source === 'writer_pro' ? w?.affiliation ?? '' : ''));
  const report = runComplianceCheck(ms.text, profileOf(d), { authorNames, affiliations }, new Set(ctx.docs.map((x) => x.citekey).filter(Boolean)));
  return { ms, report };
}

function sparkline(days: { date: string; words: number }[]): string {
  const last = days.slice(-28);
  if (!last.length) return '<p class="sd-note">No writing logged yet. Word counts are logged automatically while you write.</p>';
  if (last.length < 2)
    return `<p class="sd-note">Word logging started on ${escapeHtml(last[0].date)}. A daily bar chart appears after your second writing day.</p>`;
  const max = Math.max(1, ...last.map((d) => d.words));
  const bw = 10;
  return `<svg role="img" aria-label="Net words written per day, last ${last.length} days" viewBox="0 0 ${last.length * (bw + 2)} 48" preserveAspectRatio="none" width="100%" height="48" style="display:block;max-width:${last.length * 24}px;">
    ${last
      .map((d, i) => {
        const h = Math.max(1, Math.round((d.words / max) * 44));
        return `<rect x="${i * (bw + 2)}" y="${46 - h}" width="${bw}" height="${h}" fill="var(--q-link)"><title>${escapeHtml(d.date)}: ${d.words} words</title></rect>`;
      })
      .join('')}
  </svg>`;
}

export function buildReviewPacketHtml(d: DeskState, ctx: SubmissionDeskCtx): string {
  const { ms, report } = buildReport(d, ctx);
  const cited = ctx.docs.filter((doc) => doc.citekey && ms.text.includes(`@${doc.citekey}`));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Review packet · ${escapeHtml(ms.label)}</title>
  <style>body{font:15px/1.55 Georgia,serif;max-width:860px;margin:32px auto;padding:0 16px;color:#1f2328}h1,h2{font-family:system-ui,sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}pre{white-space:pre-wrap;background:#f6f8fa;padding:12px;border-radius:6px}</style></head><body>
  <h1>Co-author review packet</h1>
  <p>${escapeHtml(ms.label)} · target journal: <strong>${escapeHtml(report.profile.name)}</strong> · generated ${escapeHtml(new Date().toLocaleString())} by Folio Studio (offline).</p>
  <h2>Compliance (${report.score}/100)</h2>
  <table><thead><tr><th>Check</th><th>Status</th><th>Detail</th></tr></thead><tbody>
  ${report.checks.map((c) => `<tr><td>${escapeHtml(c.label)}</td><td>${statusGlyph(c.status)}</td><td>${escapeHtml(c.detail)}</td></tr>`).join('')}
  </tbody></table>
  ${report.anonymization.length ? `<h2>Anonymization items</h2><ul>${report.anonymization.map((f) => `<li><strong>${escapeHtml(f.kind)}</strong>: ${escapeHtml(f.excerpt)} — ${escapeHtml(f.advice)}</li>`).join('')}</ul>` : ''}
  ${d.milestones.length ? `<h2>Milestones${d.project ? ` · ${escapeHtml(d.project)}` : ''}</h2><ol>${d.milestones.map((m) => `<li>${m.done ? '✓ ' : ''}${escapeHtml(m.label)} — ${escapeHtml(m.due)}</li>`).join('')}</ol>` : ''}
  ${cited.length ? `<h2>Cited library papers (${cited.length})</h2><ul>${cited.map((c) => `<li>@${escapeHtml(c.citekey)} — ${escapeHtml(c.authors_display)} (${c.year ?? 'n.d.'}). ${escapeHtml(c.title)}${c.doi ? ` ${escapeHtml(doiUrl(c.doi))}` : ''}</li>`).join('')}</ul>` : ''}
  <h2>Manuscript</h2><pre>${escapeHtml(ms.text)}</pre>
  <h2>Reviewer notes</h2><p>Add comments below or reply in your usual channel.</p></body></html>`;
}

/** Reference health card: cited library records with missing metadata, missing text or duplicate DOIs. */
function referenceHealthHtml(h: ReferenceHealth, msWords: number, isSample: boolean): string {
  const head = '<h2 id="sd-h-refs" class="sd-h">Reference health</h2>';
  if (msWords === 0) return `${head}<p class="sd-note">Choose or write a manuscript above to check the library records it cites.</p>`;
  if (h.citedCount === 0)
    return `${head}<p class="sd-note">No citations found in this manuscript. Insert @citekeys from your library (or author–year citations such as Smith, 2020) and they are checked here.</p>`;
  const unresolved = [...h.unknownCitekeys.map((k) => '@' + k), ...h.unmatchedAuthorYear];
  const unresolvedHtml = unresolved.length
    ? `<p class="sd-note"><strong>Not in your library (${unresolved.length}):</strong> ${escapeHtml(unresolved.slice(0, 12).join(', '))}${unresolved.length > 12 ? ` and ${unresolved.length - 12} more` : ''}</p>`
    : '';
  if (h.resolved.length === 0)
    return `${head}<p class="sd-note">None of the ${h.citedCount} citation(s) match a record in your library, so their metadata cannot be checked.</p>${unresolvedHtml}`;
  const summary = `<p class="sd-note">${isSample ? 'Sample manuscript · ' : ''}${h.resolved.length} cited record(s) found in your library · ${shareLabel(h.recentCount, h.datedCount)} from the last five years · ${h.rows.length ? `${h.rows.length} need attention` : 'no problems found'}</p>`;
  const rows = h.rows
    .map(
      (r) => `<li class="sd-ref-row">
        <div class="sd-ref-main"><strong>@${escapeHtml(r.doc.citekey)}</strong> <span class="sd-detail">${escapeHtml(r.doc.title)}</span></div>
        <div class="sd-ref-tags">${r.problems
          .map((p) => `<span class="sd-kind">${escapeHtml(REFERENCE_PROBLEM_LABELS[p])}${p === 'duplicate_doi' ? `: @${escapeHtml(r.duplicates.join(', @'))}` : ''}</span>`)
          .join(' ')}<button class="aug-small-btn" data-sd-open-doc="${escapeHtml(r.doc.id)}" title="Open ${escapeHtml(r.doc.title)}">Open</button></div>
      </li>`
    )
    .join('');
  return `${head}${summary}${rows ? `<ul class="sd-refs">${rows}</ul>` : ''}${unresolvedHtml}`;
}

const FIELD_LABEL = new Map(RESEARCH_FIELDS.map((f) => [f.id as string, f.label]));

/** Target journal fit card: the target's tier and how much of the reference list comes from it and its field. */
function journalFitHtml(fit: JournalFit, profileName: string, msWords: number): string {
  const head = '<h2 id="sd-h-fit" class="sd-h">Target journal fit</h2>';
  const edition = `<p class="sd-note">Tiers come from the ABDC 2022 Journal Quality List. ABDC released a 2025 list that changed some tiers; <a class="q-hyperlink" href="${ABDC_2025_ANNOUNCEMENT_URL}" target="_blank" rel="noopener noreferrer">ABDC 2025 review report (PDF) ↗</a></p>`;
  const tierLine = fit.target
    ? `<p><strong>${escapeHtml(fit.target.title)}</strong> · <span class="sd-kind">${escapeHtml(fit.target.rank)}</span> · ${escapeHtml(FIELD_LABEL.get(fit.target.fieldId) ?? '')}</p>`
    : `<p class="sd-note">${escapeHtml(profileName)} is not in Folio's ABDC A*/A and Nature/Science journal set, so its tier and field are not shown.</p>`;
  if (msWords === 0) return `${head}${tierLine}<p class="sd-note">Choose or write a manuscript above to compare its references with this journal.</p>${edition}`;
  if (fit.citedCount === 0)
    return `${head}${tierLine}<p class="sd-note">No cited records were found in your library, so there is nothing to compare yet.</p>${edition}`;
  const ranks = Object.entries(fit.byRank)
    .map(([rank, n]) => `${escapeHtml(rank)}: ${n}`)
    .join(' · ');
  const shares = fit.target
    ? `<div class="sd-stats sd-fit-stats">
        <div><span class="sd-big">${fit.sameJournal}</span><span class="sd-detail">from ${escapeHtml(fit.target.shortTitle)} itself · ${shareLabel(fit.sameJournal, fit.citedCount)}</span></div>
        <div><span class="sd-big">${fit.sameField}</span><span class="sd-detail">from its field · ${shareLabel(fit.sameField, fit.citedCount)}</span></div>
      </div>
      ${fit.sameJournal === 0 ? `<p class="sd-nudge" role="note">None of your cited library records come from ${escapeHtml(fit.target.shortTitle)}. Editors often read that as a weak fit with the journal's conversation.</p>` : ''}`
    : '';
  return `${head}${tierLine}${shares}<p class="sd-note">Cited library records in the ABDC A*/A or Nature/Science set: ${ranks || 'none'} (of ${fit.citedCount}).</p>${edition}`;
}

export function renderSubmissionDeskTab(container: HTMLElement, ctx: SubmissionDeskCtx) {
  if (ctx.writerProFallback !== undefined) writerProFallback = ctx.writerProFallback;
  logWritingSnapshot(ctx);
  const d = loadDesk();
  const { ms, report } = buildReport(d, ctx);
  const profile = profileOf(d);
  const analytics = analyzeWritingLog(d.writingLog, today(), d.targetWords || null);
  const fourteenAgo = localYmd(new Date(Date.now() - 14 * 86400000));
  const netLast14 = analytics.netWordsByDay.filter((x) => x.date >= fourteenAgo).reduce((s, x) => s + x.words, 0);
  const nudge = readingToWritingNudge(ctx.papersReadSince(fourteenAgo), netLast14);
  const msWords = countWords(ms.text);

  const citekeyTotal = extractCitekeys(splitManuscript(ms.text).body).size;
  const refHealth = assessReferenceHealth(ms.text, ctx.docs, new Date().getFullYear());
  const fit = assessJournalFit(profile.name, refHealth.resolved, FLAGSHIP_JOURNALS);
  const checksHtml =
    msWords === 0
      ? `<p class="sd-nudge" role="note"><strong>This manuscript is empty.</strong> Write in ${escapeHtml(ms.label)}, choose another source above, or paste text to run the ${escapeHtml(profile.name)} checks.</p>`
      : `
      <ul class="sd-checks" style="list-style:none;padding:0;margin:6px 0;">
        ${report.checks
          .map(
            (c) => `<li class="sd-check sd-${c.status}" data-check-id="${escapeHtml(c.id)}"><span class="sd-status">${statusGlyph(c.status)}</span> <strong>${escapeHtml(c.label)}</strong><br/><span class="sd-detail">${escapeHtml(c.detail)}</span></li>`
          )
          .join('')}
      </ul>
      ${
        report.anonymization.length
          ? `<details open><summary><strong>${report.anonymization.length} anonymization item(s)</strong></summary><ul class="sd-findings">${report.anonymization
              .map((f) => `<li><span class="sd-kind">${escapeHtml(f.kind)}</span> “${escapeHtml(f.excerpt)}”<br/><span class="sd-detail">${escapeHtml(f.advice)}</span></li>`)
              .join('')}</ul></details>`
          : ''
      }
`;
  setHtml(container, html`
  <div class="sd-root" style="height:100%;overflow:auto;background:var(--q-surface);color:var(--q-text);padding:10px 12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:12px;align-content:start;">
    <section class="sd-card" aria-labelledby="sd-h-compliance">
      ${ms.isSample ? html`<p class="sd-nudge" role="note"><strong>Sample manuscript.</strong> Writer Pro still holds the made-up example, so these results describe the sample, not your paper.</p>` : ''}
      <h2 id="sd-h-compliance" class="sd-h">Journal compliance check ${msWords > 0 ? html`<span class="sd-score" title="Information-only checks are not graded">${report.checks.filter((c) => c.status === 'pass').length} of ${report.checks.filter((c) => c.status !== 'info').length} graded checks passed</span>` : html`<span class="sd-score">No text yet</span>`}</h2>
      <div class="sd-row">
        <label>Manuscript <select id="sd-source">
          <option value="writer_pro" ${d.source === 'writer_pro' ? 'selected' : ''}>Academic Writer Pro</option>
          <option value="quick_word" ${d.source === 'quick_word' ? 'selected' : ''}>Quick Word (.docx)</option>
          <option value="manuscript" ${d.source === 'manuscript' ? 'selected' : ''}>InCite manuscript</option>
          <option value="paste" ${d.source === 'paste' ? 'selected' : ''}>Paste text…</option></select></label>
        <label>Journal <select id="sd-profile">${JOURNAL_PROFILES.map((p) => html`<option value="${p.id}" ${d.profileId === p.id ? 'selected' : ''}>${p.name}</option>`)}</select></label>
      </div>
      ${d.source === 'paste' ? html`<label for="sd-paste" class="sr-only">Manuscript text</label><textarea id="sd-paste" rows="6" style="width:100%;" placeholder="Paste Markdown, plain text or LaTeX">${d.pasted}</textarea>` : ''}
      ${
        d.profileId === 'custom'
          ? html`<div class="sd-row">
              <label>Max words <input type="number" id="sd-c-words" value="${d.customProfile.maxWords ?? ''}" style="width:80px;"/></label>
              <label>Max abstract <input type="number" id="sd-c-abs" value="${d.customProfile.maxAbstractWords ?? ''}" style="width:70px;"/></label>
              <label>Max keywords <input type="number" id="sd-c-kw" value="${d.customProfile.maxKeywords ?? ''}" style="width:60px;"/></label>
              <label><input type="checkbox" id="sd-c-blind" ${d.customProfile.doubleBlind ? 'checked' : ''}/> Double-blind</label></div>`
          : html`<p class="sd-note">${profile.note}</p>`
      }
      <div class="sd-row">
        <label>Author names to look for <input id="sd-authors" value="${d.authorNames}" placeholder="${d.source === 'writer_pro' && loadWriterPro()?.authors ? 'Empty: the Writer Pro authors below are used' : 'e.g. Jane Doe, Ali Khan'}"/></label>
        <label>Affiliations to look for <input id="sd-affs" value="${d.affiliations}" placeholder="${d.source === 'writer_pro' && loadWriterPro()?.affiliation ? 'Empty: the Writer Pro affiliation below is used' : 'e.g. University of …'}"/></label>
      </div>
      ${(() => { const w = d.source === 'writer_pro' ? loadWriterPro() : null; const used = [!d.authorNames.trim() ? w?.authors : '', !d.affiliations.trim() ? w?.affiliation : ''].filter(Boolean); return used.length ? html`<p class="sd-note">Checking the blinded text for these Writer Pro details: ${used.join(' · ')}</p>` : ''; })()}
      <p class="sd-note">${ms.label} · ${msWords} words in total (${report.stats.bodyWords} in the main text) · ${report.stats.abstractWords}-word abstract · ${report.stats.keywordCount} keywords · ${report.stats.references > 0 ? html`${report.stats.references} references` : citekeyTotal > 0 ? html`reference list generated from ${citekeyTotal} @citekey(s)` : 'no reference list yet'}</p>
      ${rawHtml(checksHtml)}
      <div class="sd-row"><button class="aug-small-btn" id="sd-open-writer">Open in Writer Pro</button><button class="aug-small-btn primary" id="sd-packet">⬇ Co-author review packet (.html)</button></div>
    </section>

    <div class="sd-side">
    <section class="sd-card" aria-labelledby="sd-h-plan">
      <h2 id="sd-h-plan" class="sd-h">Milestone back-planner</h2>
      <form id="sd-plan-form" class="sd-row">
        <label>Project <input id="sd-project" value="${d.project}" placeholder="Dissertation ch. 2 / AMR R&amp;R"/></label>
        <label>Deadline <input id="sd-deadline" type="date" value="${d.deadline}" min="${today()}"/></label>
        <button class="aug-small-btn primary" type="submit">Back-plan</button>
      </form>
      ${
        d.milestones.length
          ? html`<ol class="sd-milestones">${d.milestones
              .map((m, i) => {
                const left = daysBetween(today(), m.due);
                return html`<li><label><input type="checkbox" data-sd-ms="${i}" ${m.done ? 'checked' : ''}/> ${m.label}</label> <span class="sd-detail">${m.due} · ${m.done ? 'done' : left < 0 ? html`${-left} day(s) overdue` : html`${left} day(s) left`}</span></li>`;
              })
              }</ol>
             <button class="aug-small-btn" id="sd-to-todos">Send to Home research to-dos</button>`
          : html`<p class="sd-note">Pick a deadline to spread seven milestones (literature map to submission) backwards across the time you have.</p>`
      }
    </section>

    <section class="sd-card" aria-labelledby="sd-h-velocity">
      <h2 id="sd-h-velocity" class="sd-h">Writing streak &amp; word velocity</h2>
      <div class="sd-stats">
        <div><span class="sd-big">${analytics.currentStreak}</span><span class="sd-detail">day streak</span></div>
        <div><span class="sd-big">${analytics.longestStreak}</span><span class="sd-detail">longest streak</span></div>
        <div><span class="sd-big">${analytics.avgDailyVelocity7}</span><span class="sd-detail">words/day (7d)</span></div>
        <div><span class="sd-big">${analytics.avgDailyVelocity28}</span><span class="sd-detail">words/day (28d)</span></div>
      </div>
      ${rawHtml(sparkline(analytics.netWordsByDay))}
      <div class="sd-row"><label>Target words <input id="sd-target" type="number" min="500" step="500" value="${d.targetWords}" style="width:90px;"/></label>
      <span class="sd-detail">${analytics.projectedFinishDate ? html`At this pace you reach ${d.targetWords} words by <strong>${analytics.projectedFinishDate}</strong>.` : 'Write a little each day to see a projected finish date.'}</span></div>
      <p class="sd-nudge" role="note"><strong>Reading ↔ writing:</strong> ${nudge.message}</p>
    </section>

    <section class="sd-card sd-card-fit" aria-labelledby="sd-h-fit">${rawHtml(journalFitHtml(fit, profile.name, msWords))}</section>
    </div>

    <section class="sd-card sd-card-refs" aria-labelledby="sd-h-refs">${rawHtml(referenceHealthHtml(refHealth, msWords, ms.isSample === true))}</section>
  </div>`);

  const rerender = () => renderSubmissionDeskTab(container, ctx);
  const patch = (p: Partial<DeskState>) => {
    saveDesk({ ...loadDesk(), ...p });
    rerender();
  };
  container.querySelector<HTMLSelectElement>('#sd-source')?.addEventListener('change', (e) => patch({ source: (e.target as HTMLSelectElement).value as SourceId }));
  container.querySelector<HTMLSelectElement>('#sd-profile')?.addEventListener('change', (e) => patch({ profileId: (e.target as HTMLSelectElement).value }));
  container.querySelector<HTMLTextAreaElement>('#sd-paste')?.addEventListener('change', (e) => patch({ pasted: (e.target as HTMLTextAreaElement).value }));
  container.querySelector<HTMLInputElement>('#sd-authors')?.addEventListener('change', (e) => patch({ authorNames: (e.target as HTMLInputElement).value }));
  container.querySelector<HTMLInputElement>('#sd-affs')?.addEventListener('change', (e) => patch({ affiliations: (e.target as HTMLInputElement).value }));
  const num = (id: string) => {
    const v = Number((container.querySelector(id) as HTMLInputElement | null)?.value);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  ['#sd-c-words', '#sd-c-abs', '#sd-c-kw', '#sd-c-blind'].forEach((id) =>
    container.querySelector(id)?.addEventListener('change', () =>
      patch({
        customProfile: {
          ...loadDesk().customProfile,
          maxWords: num('#sd-c-words'),
          maxAbstractWords: num('#sd-c-abs'),
          maxKeywords: num('#sd-c-kw'),
          doubleBlind: Boolean((container.querySelector('#sd-c-blind') as HTMLInputElement | null)?.checked),
        },
      })
    )
  );
  container.querySelector('#sd-open-writer')?.addEventListener('click', () => ctx.onOpenWriterPro());
  container.querySelectorAll<HTMLButtonElement>('[data-sd-open-doc]').forEach((b) =>
    b.addEventListener('click', () => ctx.onOpenDoc?.(b.dataset.sdOpenDoc ?? ''))
  );
  container.querySelector('#sd-packet')?.addEventListener('click', () => {
    const html = buildReviewPacketHtml(loadDesk(), ctx);
    triggerBrowserDownload(`review-packet-${today()}.html`, new TextEncoder().encode(html), 'text/html');
    ctx.onToast('Downloaded co-author review packet (manuscript + compliance + milestones + cited papers)');
  });
  container.querySelector('#sd-plan-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const deadline = (container.querySelector('#sd-deadline') as HTMLInputElement).value;
    const project = (container.querySelector('#sd-project') as HTMLInputElement).value.trim();
    if (!deadline || deadline <= today()) {
      ctx.onToast('Pick a deadline after today');
      return;
    }
    patch({ project, deadline, milestones: backPlanMilestones(today(), deadline).map((m) => ({ ...m, done: false })) });
  });
  container.querySelectorAll<HTMLInputElement>('[data-sd-ms]').forEach((cb) =>
    cb.addEventListener('change', () => {
      const cur = loadDesk();
      const i = Number(cb.dataset.sdMs);
      cur.milestones[i] = { ...cur.milestones[i], done: cb.checked };
      patch({ milestones: cur.milestones });
    })
  );
  container.querySelector('#sd-to-todos')?.addEventListener('click', () => {
    const cur = loadDesk();
    ctx.onAddTodos(cur.milestones.filter((m) => !m.done).map((m) => ({ text: `${cur.project ? `${cur.project}: ` : ''}${m.label}`, due: m.due })));
    ctx.onToast('Milestones added to Home (F1) research to-dos');
  });
  container.querySelector<HTMLInputElement>('#sd-target')?.addEventListener('change', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    if (v > 0) patch({ targetWords: v });
  });
}

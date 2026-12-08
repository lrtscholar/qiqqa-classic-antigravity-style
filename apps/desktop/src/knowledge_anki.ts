// Anki-style study studio: FSRS-6 reviews, card creation (cloze and occlusion), browser, stats and AnkiConnect sync.
import { safeUrl } from './html_util';
import type { DocRecord, SrsCardItem } from './bridge';
import { computeFsrs6PreviewAllRatings, fsrs6OptimalIntervalDays, fsrs6Retrievability } from './fsrs6_core';
import type { FsrsRating } from './fsrs6_core';
import { renderObsidianMarkdownToHtml } from './knowledge_markdown';
import {
  autoGenerateAnkiDeckFromDocHighlights,
  clozeifySentence,
  computeAnkiStreakDays,
  isCardDueToday,
} from './knowledge_actions';
import { saveSuiteState } from './knowledge_state';
import type {
  AnkiCardExtraMeta,
  AnkiCreatorKind,
  AnkiFlagColor,
  AnkiSubView,
  AnkiSuiteState,
  AnkiUndoSnapshot,
  KnowledgeSuiteCtx,
  OcclusionDiagramPreset,
  OcclusionMaskRect,
  PersistedKnowledgeSuitesState,
  VaultNote,
} from './knowledge_types';
import { escapeHtml, offsetIsoDate, todayIsoDate, triggerTextDownload, uid } from './knowledge_util';

let cleanupWindowKeydown: (() => void) | null = null;
const ankiUndoStack: AnkiUndoSnapshot[] = [];
// ============================================================================
// SUB-SUITE 3: ANKI & FSRS-6 SPACED-REPETITION MASTERY STUDIO
// ============================================================================

// --- Cloze & Occlusion Visual Renderers ---

function renderAnkiClozeMarkdown(
  rawText: string,
  revealed: boolean,
  vaultNotes: VaultNote[],
  docs: DocRecord[]
): string {
  const mdHtml = renderObsidianMarkdownToHtml(rawText, vaultNotes, docs, 1);
  return mdHtml.replace(
    /\{\{c(\d+)::([^}:]+)(?:::([^}]+))?\}\}/g,
    (_m, _cNum: string, answer: string, hint?: string) => {
      if (!revealed) {
        return `<span class="fks-cloze-blank">[…${hint ? `: ${hint}` : ''}]</span>`;
      }
      return `<span class="fks-cloze-reveal">${answer}</span>`;
    }
  );
}

function buildOcclusionBackdropSvg(
  preset: OcclusionDiagramPreset,
  customImageUrl?: string
): string {
  if (preset === 'custom_image' && customImageUrl) {
    return `<img src="${escapeHtml(safeUrl(customImageUrl, true))}" alt="Occlusion Diagram" style="width:100%;height:100%;object-fit:contain;pointer-events:none;" />`;
  }
  if (preset === 'transformer_attention') {
    return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
      <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
      <text x="280" y="28" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">Scaled Dot-Product Multi-Head Attention</text>
      <rect x="45" y="130" width="110" height="55" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
      <text x="100" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">MatMul Q·Kᵀ</text>
      <rect x="195" y="130" width="120" height="55" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
      <text x="255" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">Scale 1 / √dₖ</text>
      <rect x="355" y="130" width="150" height="55" rx="8" fill="#d1fae5" stroke="#059669" stroke-width="2"/>
      <text x="430" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46">Softmax(·) · V</text>
      <line x1="155" y1="157" x2="195" y2="157" stroke="#475569" stroke-width="2.5" />
      <line x1="315" y1="157" x2="355" y2="157" stroke="#475569" stroke-width="2.5" />
    </svg>`;
  }
  if (preset === 'euler_bellman') {
    return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
      <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
      <text x="280" y="32" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">Stochastic Bellman &amp; Euler Optimality</text>
      <rect x="40" y="85" width="480" height="75" rx="8" fill="#ede9fe" stroke="#6d28d9" stroke-width="2"/>
      <text x="280" y="128" text-anchor="middle" font-size="15" font-weight="700" fill="#4c1d95">V(x) = max_a { u(x, a) + β · E[ V(x') | x, a ] }</text>
      <rect x="70" y="195" width="420" height="70" rx="8" fill="#e0f2fe" stroke="#0284c7" stroke-width="2"/>
      <text x="280" y="236" text-anchor="middle" font-size="14" font-weight="700" fill="#075985">u'(c_t) = β · E_t [ (1 + r_{t+1}) · u'(c_{t+1}) ]</text>
    </svg>`;
  }
  if (preset === 'prisma_flow') {
    return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
      <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
      <text x="280" y="26" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">PRISMA 2020 Systematic Screening Stages</text>
      <rect x="180" y="45" width="200" height="46" rx="6" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
      <text x="280" y="73" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">1. Identification (Deduplicated)</text>
      <rect x="180" y="125" width="200" height="46" rx="6" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
      <text x="280" y="153" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">2. Title &amp; Abstract Screening</text>
      <rect x="180" y="205" width="200" height="46" rx="6" fill="#d1fae5" stroke="#059669" stroke-width="2"/>
      <text x="280" y="233" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46">3. Full-Text Synthesis Cohort</text>
      <line x1="280" y1="91" x2="280" y2="125" stroke="#475569" stroke-width="2"/>
      <line x1="280" y1="171" x2="280" y2="205" stroke="#475569" stroke-width="2"/>
    </svg>`;
  }
  // Default: iv_causal_dag
  return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
    <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
    <text x="280" y="26" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">Instrumental Variables Causal DAG</text>
    <rect x="305" y="42" width="135" height="52" rx="8" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>
    <text x="372" y="72" text-anchor="middle" font-size="12" font-weight="700" fill="#991b1b">Confounder U</text>
    <rect x="48" y="142" width="120" height="58" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
    <text x="108" y="176" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">Instrument Z</text>
    <rect x="225" y="142" width="130" height="58" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
    <text x="290" y="176" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">Treatment D</text>
    <rect x="415" y="142" width="110" height="58" rx="8" fill="#d1fae5" stroke="#059669" stroke-width="2"/>
    <text x="470" y="176" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46">Outcome Y</text>
    <line x1="168" y1="171" x2="225" y2="171" stroke="#1e293b" stroke-width="2.5"/>
    <line x1="355" y1="171" x2="415" y2="171" stroke="#1e293b" stroke-width="2.5"/>
    <line x1="345" y1="94" x2="305" y2="142" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>
    <line x1="400" y1="94" x2="455" y2="142" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>
  </svg>`;
}

function renderOcclusionCardStageHtml(
  meta: AnkiCardExtraMeta,
  revealed: boolean
): string {
  const preset = meta.occlusionPreset || 'iv_causal_dag';
  const rects = meta.occlusionRects || [];
  const targetId = meta.activeMaskId || rects[0]?.id || '';
  const hideAll = meta.hideAllGuessOne !== false;

  const masksHtml = rects
    .map((r) => {
      const isTarget = r.id === targetId;
      if (revealed && isTarget) {
        return `<div style="position:absolute;left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%;border:2.5px dashed #059669;background:rgba(16,185,129,0.14);border-radius:6px;display:flex;align-items:flex-end;justify-content:center;padding:2px;box-sizing:border-box;">
          <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));font-weight:700;background:#059669;color:#fff;padding:0 5px;border-radius:3px;">✓ ${escapeHtml(r.label)}</span>
        </div>`;
      }
      if (!isTarget && !hideAll) return '';
      const bg = isTarget ? '#ea580c' : '#334155';
      const label = isTarget ? '? GUESS THIS' : 'MASKED';
      return `<div style="position:absolute;left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%;background:${bg};color:#fff;border:2px solid #fff;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.22);box-sizing:border-box;">
        ${label}
      </div>`;
    })
    .join('');

  return `<div class="fks-occlusion-stage">
    ${buildOcclusionBackdropSvg(preset, meta.occlusionImageDataUrl)}
    ${masksHtml}
  </div>`;
}

// --- Deck Hierarchy Helpers ---

function cardBelongsToDeckFilter(card: SrsCardItem, selectedDeck: string): boolean {
  if (!selectedDeck || selectedDeck === 'ALL') return true;
  const d = card.deck_id || 'Research::Core Claims';
  return d === selectedDeck || d.startsWith(`${selectedDeck}::`);
}

function getAllDeckPaths(anki: AnkiSuiteState): string[] {
  const set = new Set<string>(anki.decks);
  for (const c of anki.cards) {
    if (c.deck_id) set.add(c.deck_id);
  }
  // Ensure parent prefixes exist so Parent::Child renders hierarchically
  for (const path of Array.from(set)) {
    const parts = path.split('::');
    for (let i = 1; i < parts.length; i++) {
      set.add(parts.slice(0, i).join('::'));
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function computeDeckCounts(
  anki: AnkiSuiteState,
  deckPath: string
): { newCnt: number; learnCnt: number; dueCnt: number; total: number } {
  let newCnt = 0;
  let learnCnt = 0;
  let dueCnt = 0;
  let total = 0;
  const now = Date.now();
  const today = todayIsoDate();

  for (const c of anki.cards) {
    if (!cardBelongsToDeckFilter(c, deckPath)) continue;
    total++;
    const meta = anki.cardMeta[c.id];
    if (meta?.suspended) continue;
    if (meta?.buriedUntilDay && meta.buriedUntilDay >= today) continue;

    if ((c.reps ?? 0) === 0 || (c.state ?? 0) === 0) {
      newCnt++;
    } else if ((c.state ?? 0) === 1 || (c.state ?? 0) === 3) {
      if ((c.due_at_ms ?? 0) <= now) learnCnt++;
    } else if ((c.due_at_ms ?? 0) <= now) {
      dueCnt++;
    }
  }
  return { newCnt, learnCnt, dueCnt, total };
}

// --- Analytics SVG Builders (365-Day Heatmap, 30-Day Forecast, Retrievability Curve) ---

function build365ReviewHeatmapHtml(historyByDay: Record<string, number>): string {
  // 53 columns (weeks) x 7 rows (days), ending today
  const cells: string[] = [];
  let totalReviewsYear = 0;
  let longestStreak = 0;
  let running = 0;

  for (let d = 364; d >= 0; d--) {
    const iso = offsetIsoDate(-d);
    const cnt = historyByDay[iso] ?? 0;
    totalReviewsYear += cnt;
    if (cnt > 0) {
      running++;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
    const idx = 364 - d;
    const col = Math.floor(idx / 7);
    const row = idx % 7;
    const fill =
      cnt === 0
        ? 'color-mix(in srgb,var(--q-veryverydark) 10%,var(--q-surface))'
        : cnt < 6
          ? '#86efac'
          : cnt < 14
            ? '#22c55e'
            : '#15803d';
    cells.push(
      `<rect x="${col * 13 + 4}" y="${row * 13 + 4}" width="10" height="10" rx="2" fill="${fill}"><title>${iso}: ${cnt} reviews</title></rect>`
    );
  }

  const currentStreak = computeAnkiStreakDays(historyByDay);

  return `<div style="padding:12px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
      <strong>🟩 365-Day Review Contribution Heatmap</strong>
      <div style="display:flex;gap:6px;">
        <span class="fks-badge fks-badge-ok">🔥 Active Streak: ${currentStreak}d</span>
        <span class="fks-badge">🏆 Best Streak: ${longestStreak}d</span>
        <span class="fks-badge">${totalReviewsYear.toLocaleString()} reviews / 365d</span>
      </div>
    </div>
    <div style="overflow-x:auto;">
      <svg viewBox="0 0 698 98" style="width:100%;min-width:560px;height:auto;">
        ${cells.join('')}
      </svg>
    </div>
  </div>`;
}

function build30DayDueForecastSvgHtml(anki: AnkiSuiteState): string {
  const buckets = new Array<number>(30).fill(0);
  const nowStartMs = new Date(`${todayIsoDate()}T00:00:00`).getTime();

  for (const c of anki.cards) {
    const meta = anki.cardMeta[c.id];
    if (meta?.suspended) continue;
    const dueMs = c.due_at_ms ?? nowStartMs;
    const dayOffset = Math.max(0, Math.floor((dueMs - nowStartMs) / 86_400_000));
    if (dayOffset < 30) {
      buckets[dayOffset]++;
    }
  }

  const maxCnt = Math.max(4, ...buckets);
  const bars = buckets
    .map((cnt, d) => {
      const h = Math.round((cnt / maxCnt) * 115);
      const x = 34 + d * 21;
      const y = 135 - h;
      const color = d === 0 ? '#ea580c' : 'var(--q-link,#2c4f9e)';
      return `<g>
        <rect x="${x}" y="${y}" width="15" height="${Math.max(2, h)}" rx="3" fill="${color}">
          <title>Day +${d} (${offsetIsoDate(d)}): ${cnt} due card(s)</title>
        </rect>
        ${cnt > 0 ? `<text x="${x + 7.5}" y="${y - 4}" text-anchor="middle" font-size="9" fill="var(--q-text)">${cnt}</text>` : ''}
        ${d % 5 === 0 ? `<text x="${x + 7.5}" y="150" text-anchor="middle" font-size="9" fill="var(--q-muted)">+${d}d</text>` : ''}
      </g>`;
    })
    .join('');

  return `<div style="padding:12px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong>📅 30-Day Due Forecast Bar Chart</strong>
      <span class="fks-badge">Next 30d Total: ${buckets.reduce((a, b) => a + b, 0)} cards</span>
    </div>
    <svg viewBox="0 0 675 162" style="width:100%;height:auto;">
      <line x1="28" y1="135" x2="665" y2="135" stroke="var(--q-muted)" stroke-width="1" />
      ${bars}
    </svg>
  </div>`;
}

function buildRetrievabilityCurveSvgHtml(anki: AnkiSuiteState): string {
  const reviewedStabilities = anki.cards
    .map((c) => c.stability)
    .filter((s) => s > 0.2);
  const avgS =
    reviewedStabilities.length > 0
      ? reviewedStabilities.reduce((a, b) => a + b, 0) / reviewedStabilities.length
      : 6.0;
  const rTarget = anki.desiredRetention;
  const optDay = fsrs6OptimalIntervalDays(avgS, rTarget);

  const pts: string[] = [];
  for (let day = 0; day <= 60; day++) {
    const r = fsrs6Retrievability(day, avgS);
    const x = 42 + (day / 60) * 590;
    const y = 140 - ((r - 0.5) / 0.5) * 120; // maps 0.5..1.0 -> 140..20
    pts.push(`${x.toFixed(1)},${Math.max(18, Math.min(145, y)).toFixed(1)}`);
  }
  const threshY = 140 - ((rTarget - 0.5) / 0.5) * 120;
  const optX = 42 + (Math.min(60, optDay) / 60) * 590;

  return `<div style="padding:12px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px;">
      <strong>📉 FSRS-6 Power-Law Retrievability Curve R(t, S=${avgS.toFixed(1)}d)</strong>
      <span class="fks-badge fks-badge-ok">Target Retention ${Math.round(rTarget * 100)}% → Optimal Interval ${optDay}d</span>
    </div>
    <svg viewBox="0 0 660 165" style="width:100%;height:auto;">
      <line x1="42" y1="20" x2="42" y2="140" stroke="var(--q-muted)" stroke-width="1" />
      <line x1="42" y1="140" x2="632" y2="140" stroke="var(--q-muted)" stroke-width="1" />
      <text x="36" y="24" text-anchor="end" font-size="9.5" fill="var(--q-muted)">100%</text>
      <text x="36" y="${threshY + 3}" text-anchor="end" font-size="9.5" fill="#dc2626">${Math.round(rTarget * 100)}%</text>
      <text x="36" y="142" text-anchor="end" font-size="9.5" fill="var(--q-muted)">50%</text>
      <line x1="42" y1="${threshY.toFixed(1)}" x2="632" y2="${threshY.toFixed(1)}" stroke="#dc2626" stroke-dasharray="4,4" stroke-width="1.3" />
      <line x1="${optX.toFixed(1)}" y1="20" x2="${optX.toFixed(1)}" y2="140" stroke="#059669" stroke-dasharray="3,3" stroke-width="1.3" />
      <polyline fill="none" stroke="var(--q-link,#2c4f9e)" stroke-width="2.6" points="${pts.join(' ')}" />
      <circle cx="${optX.toFixed(1)}" cy="${threshY.toFixed(1)}" r="4.5" fill="#059669" />
      <text x="42" y="156" font-size="9.5" fill="var(--q-muted)">t = 0d</text>
      <text x="${optX.toFixed(1)}" y="156" text-anchor="middle" font-size="9.5" font-weight="700" fill="#059669">Review @ ${optDay}d</text>
      <text x="632" y="156" text-anchor="end" font-size="9.5" fill="var(--q-muted)">60d</text>
    </svg>
  </div>`;
}

// --- Module-Scoped Interactive State for Anki Study Answer Reveal & Occlusion Creator ---
let studyAnswerRevealedCardId: string | null = null;
let creatorOcclusionPreset: OcclusionDiagramPreset = 'iv_causal_dag';
let creatorCustomImageUrl = '';
let creatorHideAllGuessOne = true;
let creatorOcclusionMasks: OcclusionMaskRect[] = [
  { id: 'cmask-1', x: 8, y: 44, w: 22, h: 20, label: 'Instrument Z' },
  { id: 'cmask-2', x: 40, y: 44, w: 24, h: 20, label: 'Treatment D' },
];

export function renderAnkiSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const anki = state.anki;
  const allDecks = getAllDeckPaths(anki);
  const allCounts = computeDeckCounts(anki, 'ALL');
  const leechCards = anki.cards.filter((c) => (c.lapses ?? 0) >= 4);

  // Determine active study queue (either Custom Cram Mode or FSRS Scheduled Due Queue)
  const activeQueue: SrsCardItem[] = anki.cramActive
    ? anki.cramQueueIds
        .map((id) => anki.cards.find((c) => c.id === id))
        .filter((c): c is SrsCardItem => Boolean(c))
    : anki.cards.filter(
        (c) =>
          cardBelongsToDeckFilter(c, anki.selectedDeck) &&
          isCardDueToday(c, anki.cardMeta[c.id])
      );

  const currentStudyCard = activeQueue[0] ?? null;
  if (currentStudyCard && studyAnswerRevealedCardId !== currentStudyCard.id) {
    studyAnswerRevealedCardId = null;
  }
  const isRevealed =
    currentStudyCard !== null && studyAnswerRevealedCardId === currentStudyCard.id;

  const applyRatingToCurrentCard = (rating: FsrsRating) => {
    if (!currentStudyCard) return;
    const existingMeta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    const today = todayIsoDate();

    // Push Undo Snapshot
    ankiUndoStack.push({
      cardSnapshot: { ...currentStudyCard },
      metaSnapshot: {
        ...existingMeta,
        tags: [...existingMeta.tags],
      },
      dayIso: today,
      prevDayCount: anki.reviewHistoryByDay[today] ?? 0,
    });

    const previews = computeFsrs6PreviewAllRatings(
      currentStudyCard,
      existingMeta,
      anki.desiredRetention
    );
    const chosen = previews[rating];

    currentStudyCard.stability = chosen.nextStability;
    currentStudyCard.difficulty = chosen.nextDifficulty;
    currentStudyCard.reps = (currentStudyCard.reps ?? 0) + 1;
    currentStudyCard.lapses = chosen.nextLapses;
    currentStudyCard.state = chosen.nextState;
    currentStudyCard.due_at_ms = chosen.nextDueMs;

    existingMeta.lastReviewMs = Date.now();
    anki.cardMeta[currentStudyCard.id] = existingMeta;
    anki.reviewHistoryByDay[today] = (anki.reviewHistoryByDay[today] ?? 0) + 1;

    if (anki.cramActive) {
      if (rating === 1) {
        // Re-append missed card to end of cram session
        anki.cramQueueIds = [...anki.cramQueueIds.slice(1), currentStudyCard.id];
      } else {
        anki.cramQueueIds = anki.cramQueueIds.slice(1);
        if (anki.cramQueueIds.length === 0) {
          anki.cramActive = false;
          ctx.onToast('Completed Custom Cram / Exam Session.');
        }
      }
    }

    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    if (chosen.nextLapses >= 4 && rating === 1) {
      ctx.onToast(`🩸 Leech Alert: card reached ${chosen.nextLapses} lapses! Consider rewriting as simpler Cloze.`);
    }
    rerender();
  };

  const undoLastAnkiRating = () => {
    const snap = ankiUndoStack.pop();
    if (!snap) {
      ctx.onToast('Nothing to undo.');
      return;
    }
    const idx = anki.cards.findIndex((c) => c.id === snap.cardSnapshot.id);
    if (idx >= 0) {
      anki.cards[idx] = snap.cardSnapshot;
      anki.cardMeta[snap.cardSnapshot.id] = snap.metaSnapshot;
    }
    anki.reviewHistoryByDay[snap.dayIso] = snap.prevDayCount;
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    ctx.onToast('Undid last FSRS-6 review rating.');
    rerender();
  };

  // Build Center Sub-View HTML
  let mainSubHtml = '';

  if (anki.subView === 'study') {
    if (!currentStudyCard) {
      mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;">
        <div class="fks-anki-card-box" style="text-align:center;">
          <h2 style="margin-top:0;">🎉 Deck Caught Up!</h2>
          <p style="color:var(--q-muted);">Zero scheduled cards remain due right now in <b>${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}</b>.</p>
          <div style="display:flex;justify-content:center;gap:8px;margin-top:12px;flex-wrap:wrap;">
            <button class="fks-btn fks-btn-primary" id="ank-empty-start-cram">🔥 Launch Custom Cram / Exam Mode</button>
            <button class="fks-btn" id="ank-empty-go-create">+ Create or Auto-Generate Cards</button>
            ${ankiUndoStack.length > 0 ? `<button class="fks-btn" id="ank-undo-btn">↶ Undo Last Rating (Z)</button>` : ''}
          </div>
        </div>
      </div>`;
    } else {
      const meta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
        tags: [],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        createdAtMs: Date.now(),
      };
      const isLeech = (currentStudyCard.lapses ?? 0) >= 4;
      const previews = computeFsrs6PreviewAllRatings(
        currentStudyCard,
        meta,
        anki.desiredRetention
      );

      // Source PDF link check
      let sourceDocId = meta.docId;
      let sourcePage = meta.docPage;
      if (!sourceDocId && currentStudyCard.source_anchor_id) {
        const [dPart, pPart] = currentStudyCard.source_anchor_id.split('#p=');
        if (dPart) sourceDocId = dPart;
        if (pPart) sourcePage = parseInt(pPart, 10) || undefined;
      }
      const matchedDoc = sourceDocId
        ? ctx.docs.find((d) => d.id === sourceDocId)
        : undefined;

      const flagColors: Record<AnkiFlagColor, string> = {
        none: 'transparent',
        red: '#ef4444',
        orange: '#f97316',
        green: '#10b981',
        blue: '#3b82f6',
      };

      const frontRendered =
        currentStudyCard.card_kind === 'cloze'
          ? renderAnkiClozeMarkdown(currentStudyCard.front, isRevealed, state.obsidian.notes, ctx.docs)
          : renderObsidianMarkdownToHtml(currentStudyCard.front, state.obsidian.notes, ctx.docs, 1);

      const occlusionHtml =
        currentStudyCard.card_kind === 'image_occlusion'
          ? renderOcclusionCardStageHtml(meta, isRevealed)
          : '';

      const backRendered = renderObsidianMarkdownToHtml(
        currentStudyCard.back,
        state.obsidian.notes,
        ctx.docs,
        1
      );

      mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:12px 20px;">
        <div class="fks-anki-card-box" style="${meta.flag !== 'none' ? `border-top:4px solid ${flagColors[meta.flag]};` : ''}">
          <!-- Card Header Metadata & Provenance -->
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);">
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
              ${anki.cramActive ? `<span class="fks-badge fks-badge-warn">🔥 Cram Mode (${activeQueue.length} left)</span>` : `<span class="fks-badge">${activeQueue.length} due</span>`}
              <span class="fks-badge">${escapeHtml(currentStudyCard.deck_id || 'Research::Core Claims')}</span>
              <span class="fks-badge">${escapeHtml(currentStudyCard.card_kind)}</span>
              ${isLeech ? `<span class="fks-badge fks-badge-danger" title="lapses >= 4">🩸 Leech (${currentStudyCard.lapses} lapses)</span>` : ''}
            </div>
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
              ${
                matchedDoc || sourceDocId
                  ? `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-open-source-pdf">↗ Open Source PDF${sourcePage ? ` (p. ${sourcePage})` : ''}</button>`
                  : ''
              }
              <select class="fks-select" id="ank-flag-select" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 5px;" title="Card Flag Color">
                <option value="none" ${meta.flag === 'none' ? 'selected' : ''}>🏳️ No Flag</option>
                <option value="red" ${meta.flag === 'red' ? 'selected' : ''}>🚩 Red Flag</option>
                <option value="orange" ${meta.flag === 'orange' ? 'selected' : ''}>🟧 Orange Flag</option>
                <option value="green" ${meta.flag === 'green' ? 'selected' : ''}>🟩 Green Flag</option>
                <option value="blue" ${meta.flag === 'blue' ? 'selected' : ''}>🟦 Blue Flag</option>
              </select>
              <button class="fks-btn fks-btn-xs" id="ank-bury-btn" title="Bury Until Tomorrow (B)">Bury (B)</button>
              <button class="fks-btn fks-btn-xs" id="ank-suspend-btn" title="Suspend Card (S)">Suspend (S)</button>
              ${ankiUndoStack.length > 0 ? `<button class="fks-btn fks-btn-xs" id="ank-undo-btn" title="Undo Last Rating (Z)">↶ Undo (Z)</button>` : ''}
            </div>
          </div>

          <!-- Front Prompt & Occlusion Canvas -->
          <div style="font-size:15px;line-height:1.6;">
            ${frontRendered}
            ${occlusionHtml}
          </div>

          ${
            !isRevealed
              ? `<div style="margin-top:22px;text-align:center;">
                  <button class="fks-btn fks-btn-primary" id="ank-show-answer" style="padding:9px 28px;font-size:13.5px;">Show Answer (Space)</button>
                </div>`
              : `<div style="margin-top:16px;padding-top:14px;border-top:2px dashed color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
                  <div style="font-size:14px;line-height:1.6;">${backRendered}</div>
                  <div style="margin-top:10px;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);display:flex;justify-content:space-between;">
                    <span>FSRS-6 State: S = ${(currentStudyCard.stability || 0).toFixed(2)}d · D = ${(currentStudyCard.difficulty || 5).toFixed(2)} · Reps = ${currentStudyCard.reps} · Lapses = ${currentStudyCard.lapses ?? 0}</span>
                    <span>Desired Retention: ${Math.round(anki.desiredRetention * 100)}%</span>
                  </div>
                  <div class="fks-rating-bar">
                    <button class="fks-rate-btn" data-ank-rate="1" style="border-color:#dc2626;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-danger-text);">${escapeHtml(previews[1].label)}</span>
                      <span>Again (1)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="2" style="border-color:#d97706;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-warn-text);">${escapeHtml(previews[2].label)}</span>
                      <span>Hard (2)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="3" style="border-color:#059669;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-ok-text);">${escapeHtml(previews[3].label)}</span>
                      <span>Good (3)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="4" style="border-color:#2563eb;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-info-text);">${escapeHtml(previews[4].label)}</span>
                      <span>Easy (4)</span>
                    </button>
                  </div>
                </div>`
          }
        </div>
      </div>`;
    }
  } else if (anki.subView === 'create') {
    const deckOptionsHtml = allDecks
      .map(
        (d) =>
          `<option value="${escapeHtml(d)}" ${d === (anki.selectedDeck === 'ALL' ? 'Research::Core Claims' : anki.selectedDeck) ? 'selected' : ''}>${escapeHtml(d)}</option>`
      )
      .join('');

    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:14px;">
      <!-- 1-Click Auto-Generate Deck from Library Paper -->
      <div style="padding:12px 14px;border-radius:8px;background:color-mix(in srgb,var(--q-link) 9%,var(--q-surface));border:1px solid color-mix(in srgb,var(--q-link) 35%,transparent);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <strong>⚡ 1-Click Auto-Generate FSRS Deck from Library Paper</strong>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Extracts anchored Reader highlights, abstract claims &amp; portal equations with live <code>↗ Open Source PDF</code> provenance.</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <select class="fks-select" id="ank-autogen-doc" style="max-width:280px;">
              ${
                ctx.docs.length === 0
                  ? `<option value="">No papers in Library yet</option>`
                  : ctx.docs
                      .map(
                        (d) =>
                          `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 40))}</option>`
                      )
                      .join('')
              }
            </select>
            <button class="fks-btn fks-btn-primary" id="ank-autogen-run">⚡ Generate Cards</button>
          </div>
        </div>
      </div>

      <!-- 4 Card Creators Tabs -->
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="fks-btn ${anki.creatorKind === 'basic' ? 'fks-btn-primary' : ''}" data-ank-creator="basic">1. Basic Card</button>
        <button class="fks-btn ${anki.creatorKind === 'bidirectional' ? 'fks-btn-primary' : ''}" data-ank-creator="bidirectional">2. Bidirectional (Forward + Reverse)</button>
        <button class="fks-btn ${anki.creatorKind === 'cloze' ? 'fks-btn-primary' : ''}" data-ank-creator="cloze">3. Cloze Deletion ({{c1::…}})</button>
        <button class="fks-btn ${anki.creatorKind === 'occlusion' ? 'fks-btn-primary' : ''}" data-ank-creator="occlusion">4. Visual Image / Formula Occlusion</button>
      </div>

      ${
        anki.creatorKind === 'occlusion'
          ? `<div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <label>Target Deck: <select class="fks-select" id="ank-occ-deck">${deckOptionsHtml}</select></label>
                <label>Diagram / Formula Canvas:
                  <select class="fks-select" id="ank-occ-preset">
                    <option value="iv_causal_dag" ${creatorOcclusionPreset === 'iv_causal_dag' ? 'selected' : ''}>Instrumental Variables Causal DAG</option>
                    <option value="transformer_attention" ${creatorOcclusionPreset === 'transformer_attention' ? 'selected' : ''}>Transformer Scaled Dot-Product Attention</option>
                    <option value="euler_bellman" ${creatorOcclusionPreset === 'euler_bellman' ? 'selected' : ''}>Bellman &amp; Stochastic Euler Equations</option>
                    <option value="prisma_flow" ${creatorOcclusionPreset === 'prisma_flow' ? 'selected' : ''}>PRISMA Systematic Review Flow</option>
                    <option value="custom_image" ${creatorOcclusionPreset === 'custom_image' ? 'selected' : ''}>Custom Uploaded Image</option>
                  </select>
                </label>
                <button class="fks-btn fks-btn-xs" id="ank-occ-upload">🖼️ Upload Image…</button>
                <label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;">
                  <input type="checkbox" id="ank-occ-hideall" ${creatorHideAllGuessOne ? 'checked' : ''} /> "Hide All, Guess One"
                </label>
              </div>
              <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">
                <b>Drag anywhere on the canvas below</b> to draw new occlusion mask rectangles over formulas or nodes:
              </div>
              <div class="fks-occlusion-stage" id="ank-occ-editor-stage" style="cursor:crosshair;">
                ${buildOcclusionBackdropSvg(creatorOcclusionPreset, creatorCustomImageUrl)}
                ${creatorOcclusionMasks
                  .map(
                    (m, i) => `<div style="position:absolute;left:${m.x}%;top:${m.y}%;width:${m.w}%;height:${m.h}%;background:rgba(234,88,12,0.82);color:#fff;border:2px solid #fff;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;pointer-events:none;">
                      #${i + 1}: ${escapeHtml(m.label)}
                    </div>`
                  )
                  .join('')}
                <div id="ank-occ-rubberband" style="display:none;position:absolute;border:2px dashed #ea580c;background:rgba(234,88,12,0.28);pointer-events:none;"></div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                ${creatorOcclusionMasks
                  .map(
                    (m, idx) => `<span class="fks-badge">Mask #${idx + 1}: <input class="fks-input" data-occ-mask-label="${escapeHtml(m.id)}" aria-label="Mask ${idx + 1} label" value="${escapeHtml(m.label)}" style="width:110px;padding:1px 4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin:0 4px;" /> <span data-occ-mask-del="${escapeHtml(m.id)}" style="cursor:pointer;">×</span></span>`
                  )
                  .join('')}
                <button class="fks-btn fks-btn-xs" id="ank-occ-add-box">+ Mask Box</button>
              </div>
              <input class="fks-input" id="ank-occ-prompt" value="Identify the highlighted masked component in the diagram:" placeholder="Prompt / Title" />
              <div style="display:flex;justify-content:flex-end;">
                <button class="fks-btn fks-btn-primary" id="ank-occ-save">Create ${creatorOcclusionMasks.length} Occlusion Card(s)</button>
              </div>
            </div>`
          : `<div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <label>Deck: <select class="fks-select" id="ank-new-deck">${deckOptionsHtml}</select></label>
                <label>Link @Paper:
                  <select class="fks-select" id="ank-new-doc">
                    <option value="">None</option>
                    ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 30))}</option>`).join('')}
                  </select>
                </label>
                <label>Page: <input type="number" class="fks-input" id="ank-new-page" value="1" min="1" style="width:58px;" /></label>
                <label>Tags: <input class="fks-input" id="ank-new-tags" placeholder="econometrics, theorem" style="width:140px;" /></label>
              </div>

              ${
                anki.creatorKind === 'cloze'
                  ? `<div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="font-weight:700;">Cloze Text (select phrase &amp; click Wrap Cloze):</span>
                      <div style="display:flex;gap:5px;">
                        <input class="fks-input" id="ank-cloze-hint" placeholder="Optional hint" style="width:115px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
                        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-wrap-cloze-btn">[Wrap Cloze {{c1::…}}]</button>
                      </div>
                    </div>`
                  : `<div style="font-weight:700;">${anki.creatorKind === 'bidirectional' ? 'Concept / Term (Side A — generates A→B and B→A):' : 'Front (Question / Equation Prompt):'}</div>`
              }
              <textarea class="fks-textarea" id="ank-new-front" rows="3" placeholder="${anki.creatorKind === 'cloze' ? 'The Gauss-Markov theorem establishes that OLS is {{c1::BLUE::optimality}} under spherical errors.' : 'Enter prompt with Markdown or $KaTeX$ math…'}"></textarea>

              <div style="font-weight:700;">${anki.creatorKind === 'cloze' ? 'Back Extra / Commentary:' : anki.creatorKind === 'bidirectional' ? 'Definition / Counterpart (Side B):' : 'Back (Answer & Proof):'}</div>
              <textarea class="fks-textarea" id="ank-new-back" rows="3" placeholder="Supporting explanation, citation, or $$display equation$$…"></textarea>

              <div style="display:flex;justify-content:flex-end;">
                <button class="fks-btn fks-btn-primary" id="ank-save-card-btn">
                  ${anki.creatorKind === 'bidirectional' ? '+ Add Forward & Reverse Cards (2)' : '+ Add Card to Deck'}
                </button>
              </div>
            </div>`
      }
    </div>`;
  } else if (anki.subView === 'browse') {
    const bq = anki.browserQuery.trim().toLowerCase();
    const filteredCards = anki.cards.filter((c) => {
      if (!cardBelongsToDeckFilter(c, anki.selectedDeck)) return false;
      const m = anki.cardMeta[c.id];
      if (anki.browserFilter === 'due' && !isCardDueToday(c, m)) return false;
      if (anki.browserFilter === 'new' && (c.reps ?? 0) > 0) return false;
      if (anki.browserFilter === 'leech' && (c.lapses ?? 0) < 4) return false;
      if (anki.browserFilter === 'suspended' && !m?.suspended) return false;
      if (anki.browserFilter === 'flagged' && (!m || m.flag === 'none')) return false;
      if (anki.browserFilter === 'cloze' && c.card_kind !== 'cloze') return false;
      if (anki.browserFilter === 'occlusion' && c.card_kind !== 'image_occlusion') return false;
      if (!bq) return true;
      return (
        c.front.toLowerCase().includes(bq) ||
        c.back.toLowerCase().includes(bq) ||
        (c.deck_id || '').toLowerCase().includes(bq) ||
        (m?.tags || []).some((t) => t.toLowerCase().includes(bq))
      );
    });

    mainSubHtml = `<div style="flex:1;overflow:auto;padding:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input class="fks-input" id="ank-browse-q" value="${escapeHtml(anki.browserQuery)}" placeholder="Search front, back, #tags…" style="width:210px;" />
          <select class="fks-select" id="ank-browse-filter">
            <option value="all" ${anki.browserFilter === 'all' ? 'selected' : ''}>All Cards (${anki.cards.length})</option>
            <option value="due" ${anki.browserFilter === 'due' ? 'selected' : ''}>Due Today</option>
            <option value="new" ${anki.browserFilter === 'new' ? 'selected' : ''}>New Unseen</option>
            <option value="leech" ${anki.browserFilter === 'leech' ? 'selected' : ''}>🩸 Leeches (lapses ≥ 4) (${leechCards.length})</option>
            <option value="suspended" ${anki.browserFilter === 'suspended' ? 'selected' : ''}>Suspended</option>
            <option value="flagged" ${anki.browserFilter === 'flagged' ? 'selected' : ''}>Flagged</option>
            <option value="cloze" ${anki.browserFilter === 'cloze' ? 'selected' : ''}>Cloze Only</option>
            <option value="occlusion" ${anki.browserFilter === 'occlusion' ? 'selected' : ''}>Occlusion Only</option>
          </select>
        </div>
        <span class="fks-badge">${filteredCards.length} matching cards</span>
      </div>
      <table class="fks-table">
        <thead>
          <tr>
            <th>Deck</th>
            <th>Kind</th>
            <th>Front Prompt</th>
            <th>FSRS (S / D / Lapses)</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${filteredCards
            .map((c) => {
              const m = anki.cardMeta[c.id];
              const leech = (c.lapses ?? 0) >= 4;
              return `<tr>
                <td>${escapeHtml(c.deck_id || 'Research::Core Claims')}</td>
                <td><span class="fks-badge">${escapeHtml(c.card_kind)}</span></td>
                <td style="max-width:300px;">${escapeHtml(c.front.slice(0, 95))}${c.front.length > 95 ? '…' : ''}</td>
                <td>S=${(c.stability || 0).toFixed(1)}d · D=${(c.difficulty || 5).toFixed(1)} · L=${c.lapses ?? 0} ${leech ? '<span class="fks-badge fks-badge-danger">🩸 Leech</span>' : ''}</td>
                <td>${m?.suspended ? '<span class="fks-badge fks-badge-warn">Suspended</span>' : isCardDueToday(c, m) ? '<span class="fks-badge fks-badge-ok">Due</span>' : 'Scheduled'}</td>
                <td style="white-space:nowrap;">
                  ${m?.docId ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(m.docId)}" data-fks-doc-page="${m.docPage ?? 1}">↗ PDF</button>` : ''}
                  <button class="fks-btn fks-btn-xs" data-ank-toggle-susp="${escapeHtml(c.id)}">${m?.suspended ? 'Unsuspend' : 'Suspend'}</button>
                  <button class="fks-btn fks-btn-xs" data-ank-del-card="${escapeHtml(c.id)}">×</button>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
  } else if (anki.subView === 'stats') {
    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px;">
      ${build365ReviewHeatmapHtml(anki.reviewHistoryByDay)}
      ${build30DayDueForecastSvgHtml(anki)}
      ${buildRetrievabilityCurveSvgHtml(anki)}
    </div>`;
  } else {
    // Export / Import & AnkiConnect (127.0.0.1:8765) Push ('sync')
    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:14px;">
      <div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
        <h3 style="margin-top:0;">📦 Anki Tab-Separated (.txt) &amp; JSON .apkg-Manifest Export / Import</h3>
        <p style="font-size:12px;color:var(--q-muted);">Export decks as standard Anki Desktop tab-separated files or full FSRS-6 + Occlusion <code>.apkg.json</code> manifests.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-primary" id="ank-export-tsv">⬇ Export Anki Tab-Separated (.txt)</button>
          <button class="fks-btn fks-btn-primary" id="ank-export-apkg">⬇ Export .apkg-Manifest (.apkg.json)</button>
          <button class="fks-btn" id="ank-import-tsv">⬆ Import TSV (.txt)</button>
          <button class="fks-btn" id="ank-import-apkg">⬆ Import .apkg-Manifest (.json)</button>
        </div>
      </div>

      <div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
        <h3 style="margin-top:0;">🔌 AnkiConnect (127.0.0.1:8765) Live JSON-RPC v6 Push</h3>
        <p style="font-size:12px;color:var(--q-muted);">Pushes cards in the selected deck directly to a local Anki Desktop instance running the AnkiConnect add-on (<code>2055492159</code>).</p>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input class="fks-input" id="ank-connect-url" aria-label="AnkiConnect address" value="${escapeHtml(anki.ankiConnectUrl)}" style="width:230px;" />
          <button class="fks-btn" id="ank-connect-ping">Ping AnkiConnect</button>
          <button class="fks-btn fks-btn-primary" id="ank-connect-push">🚀 Push "${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}" to Anki</button>
        </div>
        <pre style="margin-top:10px;padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--q-veryverydark) 8%,var(--q-surface));font-size:max(11px, calc(11.5px * var(--q-fs, 1)));white-space:pre-wrap;">${escapeHtml(anki.lastAnkiConnectLog)}</pre>
      </div>
    </div>`;
  }

  // Collect all unique card tags for Cram filter
  const allAnkiTags = Array.from(
    new Set(Object.values(anki.cardMeta).flatMap((m) => m.tags))
  ).sort();

  host.innerHTML = `
    <!-- Left Hierarchical Deck Explorer & FSRS Controls -->
    <aside class="fks-sidebar" style="width:272px;">
      <div class="fks-section-title">
        <span>🗂️ Deck Hierarchy</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-new-subdeck">+ Subdeck</button>
      </div>

      <!-- All Decks Root -->
      <div class="fks-note-item ${anki.selectedDeck === 'ALL' ? 'is-active' : ''}" data-ank-select-deck="ALL">
        <span>📚 All Decks</span>
        <span style="display:inline-flex;gap:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;">
          <span style="color:#2563eb;" title="New">${allCounts.newCnt}</span>
          <span style="color:#d97706;" title="Learning">${allCounts.learnCnt}</span>
          <span style="color:#059669;" title="Due">${allCounts.dueCnt}</span>
        </span>
      </div>

      <div style="display:flex;flex-direction:column;gap:2px;">
        ${allDecks
          .map((deckPath) => {
            const depth = deckPath.split('::').length - 1;
            const shortName = deckPath.split('::').pop() || deckPath;
            const c = computeDeckCounts(anki, deckPath);
            return `<div class="fks-note-item ${anki.selectedDeck === deckPath ? 'is-active' : ''}" data-ank-select-deck="${escapeHtml(deckPath)}" style="padding-left:${8 + depth * 14}px;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${depth > 0 ? '↳ ' : '📁 '}${escapeHtml(shortName)}</span>
              <span style="display:inline-flex;gap:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;">
                <span style="color:#2563eb;">${c.newCnt}</span>
                <span style="color:#d97706;">${c.learnCnt}</span>
                <span style="color:#059669;">${c.dueCnt}</span>
              </span>
            </div>`;
          })
          .join('')}
      </div>

      <!-- Desired Retention Slider (75% .. 97%) -->
      <div style="margin-top:6px;padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
        <div style="display:flex;justify-content:space-between;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:700;">
          <span>🎯 Desired Retention</span>
          <span style="color:var(--q-link);">${Math.round(anki.desiredRetention * 100)}%</span>
        </div>
        <input type="range" id="ank-retention-slider" aria-label="Desired retention (percent)" min="75" max="97" step="1" value="${Math.round(anki.desiredRetention * 100)}" style="width:100%;margin-top:4px;cursor:pointer;" />
        <div style="display:flex;justify-content:space-between;font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">
          <span>75% (Fewer reps)</span>
          <span>90% Default</span>
          <span>97% (Exam)</span>
        </div>
      </div>

      <!-- Custom Cram / Filtered Exam Mode -->
      <div style="padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);display:flex;flex-direction:column;gap:5px;">
        <div class="fks-section-title"><span>🔥 Custom Cram / Exam Mode</span></div>
        <select class="fks-select" id="ank-cram-tag" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));">
          <option value="">Any Tag</option>
          ${allAnkiTags.map((t) => `<option value="${escapeHtml(t)}" ${t === anki.cramTag ? 'selected' : ''}>#${escapeHtml(t)}</option>`).join('')}
        </select>
        <label style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));display:flex;align-items:center;gap:5px;cursor:pointer;">
          <input type="checkbox" id="ank-cram-leeches" ${anki.cramLeechesOnly ? 'checked' : ''} /> Leeches Only (${leechCards.length})
        </label>
        ${
          anki.cramActive
            ? `<button class="fks-btn fks-btn-xs" id="ank-stop-cram">⏹ Exit Cram Session</button>`
            : `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-start-cram">▶ Start Cram Regardless of Due</button>`
        }
      </div>
    </aside>

    <!-- Main Anki Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs ${anki.subView === 'study' ? 'fks-btn-primary' : ''}" data-ank-view="study">🧠 FSRS-6 Study (${activeQueue.length})</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'create' ? 'fks-btn-primary' : ''}" data-ank-view="create">✚ Create &amp; Occlusion (4)</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'browse' ? 'fks-btn-primary' : ''}" data-ank-view="browse">🔎 Browser &amp; Leeches</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'stats' ? 'fks-btn-primary' : ''}" data-ank-view="stats">📈 Heatmap &amp; Forecast</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'sync' ? 'fks-btn-primary' : ''}" data-ank-view="sync">🔌 Export &amp; AnkiConnect</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="fks-badge fks-badge-ok">🔥 Streak: ${computeAnkiStreakDays(anki.reviewHistoryByDay)}d</span>
          ${leechCards.length > 0 ? `<span class="fks-badge fks-badge-danger">🩸 ${leechCards.length} Leech${leechCards.length > 1 ? 'es' : ''}</span>` : ''}
        </div>
      </div>
      ${mainSubHtml}
    </section>
  `;

  // --- Wire Anki Studio Event Handlers & Keyboard Shortcuts ---

  if (cleanupWindowKeydown) {
    cleanupWindowKeydown();
    cleanupWindowKeydown = null;
  }

  if (anki.subView === 'study') {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!host.isConnected || state.activeSubSuite !== 'anki' || anki.subView !== 'study') return;
      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;

      if ((ev.key === ' ' || ev.key === 'Enter') && currentStudyCard && !isRevealed) {
        ev.preventDefault();
        studyAnswerRevealedCardId = currentStudyCard.id;
        rerender();
      } else if (isRevealed && ['1', '2', '3', '4'].includes(ev.key)) {
        ev.preventDefault();
        applyRatingToCurrentCard(parseInt(ev.key, 10) as FsrsRating);
      } else if (ev.key.toLowerCase() === 'z' && ankiUndoStack.length > 0) {
        ev.preventDefault();
        undoLastAnkiRating();
      } else if (ev.key.toLowerCase() === 'b' && currentStudyCard) {
        ev.preventDefault();
        host.querySelector<HTMLButtonElement>('#ank-bury-btn')?.click();
      } else if (ev.key.toLowerCase() === 's' && currentStudyCard) {
        ev.preventDefault();
        host.querySelector<HTMLButtonElement>('#ank-suspend-btn')?.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    cleanupWindowKeydown = () => window.removeEventListener('keydown', onKeyDown);
  }

  // Deck Tree & Sub-Views
  host.querySelectorAll<HTMLElement>('[data-ank-select-deck]').forEach((el) => {
    el.addEventListener('click', () => {
      anki.selectedDeck = el.dataset.ankSelectDeck || 'ALL';
      studyAnswerRevealedCardId = null;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#ank-new-subdeck')?.addEventListener('click', () => {
    const path = window.prompt(
      'Enter Deck or Hierarchical Subdeck Name (use Parent::Child):',
      'Research::Causal Inference::IV'
    );
    if (path?.trim()) {
      const clean = path.trim();
      if (!anki.decks.includes(clean)) anki.decks.push(clean);
      anki.selectedDeck = clean;
      saveSuiteState(state);
      ctx.onToast(`Created deck "${clean}"`);
      rerender();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-ank-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      anki.subView = btn.dataset.ankView as AnkiSubView;
      saveSuiteState(state);
      rerender();
    });
  });

  // Desired Retention Slider
  const retSlider = host.querySelector<HTMLInputElement>('#ank-retention-slider');
  retSlider?.addEventListener('change', () => {
    anki.desiredRetention = Math.max(0.75, Math.min(0.97, parseInt(retSlider.value, 10) / 100));
    saveSuiteState(state);
    rerender();
  });

  // Cram / Filtered Exam Mode
  const launchCramSession = () => {
    const tagSel = host.querySelector<HTMLSelectElement>('#ank-cram-tag')?.value ?? anki.cramTag;
    const leechOnly =
      host.querySelector<HTMLInputElement>('#ank-cram-leeches')?.checked ?? anki.cramLeechesOnly;
    anki.cramTag = tagSel;
    anki.cramLeechesOnly = leechOnly;

    const matching = anki.cards.filter((c) => {
      if (!cardBelongsToDeckFilter(c, anki.selectedDeck)) return false;
      const m = anki.cardMeta[c.id];
      if (leechOnly && (c.lapses ?? 0) < 4) return false;
      if (tagSel && !(m?.tags || []).includes(tagSel)) return false;
      return true;
    });

    if (matching.length === 0) {
      ctx.onToast('No cards match those Cram filters.');
      return;
    }
    anki.cramQueueIds = matching.map((c) => c.id);
    anki.cramActive = true;
    anki.subView = 'study';
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onToast(`Started Custom Cram Session with ${matching.length} card(s).`);
    rerender();
  };

  host.querySelector('#ank-start-cram')?.addEventListener('click', launchCramSession);
  host.querySelector('#ank-empty-start-cram')?.addEventListener('click', launchCramSession);
  host.querySelector('#ank-stop-cram')?.addEventListener('click', () => {
    anki.cramActive = false;
    anki.cramQueueIds = [];
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-empty-go-create')?.addEventListener('click', () => {
    anki.subView = 'create';
    saveSuiteState(state);
    rerender();
  });

  // Study Session Buttons
  host.querySelector('#ank-show-answer')?.addEventListener('click', () => {
    if (currentStudyCard) {
      studyAnswerRevealedCardId = currentStudyCard.id;
      rerender();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-ank-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = parseInt(btn.dataset.ankRate || '3', 10) as FsrsRating;
      applyRatingToCurrentCard(r);
    });
  });

  host.querySelector('#ank-undo-btn')?.addEventListener('click', undoLastAnkiRating);

  host.querySelector('#ank-bury-btn')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.buriedUntilDay = todayIsoDate();
    anki.cardMeta[currentStudyCard.id] = meta;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.filter((id) => id !== currentStudyCard.id);
    }
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onToast('Buried card until tomorrow.');
    rerender();
  });

  host.querySelector('#ank-suspend-btn')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.suspended = true;
    anki.cardMeta[currentStudyCard.id] = meta;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.filter((id) => id !== currentStudyCard.id);
    }
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onToast('Suspended card (can be unsuspended in Browser).');
    rerender();
  });

  host.querySelector<HTMLSelectElement>('#ank-flag-select')?.addEventListener('change', (ev) => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.flag = (ev.target as HTMLSelectElement).value as AnkiFlagColor;
    anki.cardMeta[currentStudyCard.id] = meta;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-open-source-pdf')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id];
    let docId = meta?.docId;
    let page = meta?.docPage;
    if (!docId && currentStudyCard.source_anchor_id) {
      const [dPart, pPart] = currentStudyCard.source_anchor_id.split('#p=');
      docId = dPart;
      page = pPart ? parseInt(pPart, 10) : undefined;
    }
    if (docId) ctx.onOpenDoc(docId, page);
  });

  // --- Card Creators & Auto-Generator ---
  host.querySelectorAll<HTMLElement>('[data-ank-creator]').forEach((btn) => {
    btn.addEventListener('click', () => {
      anki.creatorKind = btn.dataset.ankCreator as AnkiCreatorKind;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#ank-autogen-run')?.addEventListener('click', () => {
    const docId = host.querySelector<HTMLSelectElement>('#ank-autogen-doc')?.value || '';
    const doc = ctx.docs.find((d) => d.id === docId);
    if (!doc) {
      ctx.onToast('Select a library paper first.');
      return;
    }
    const highlights = ctx.getDocHighlights ? ctx.getDocHighlights(doc.id) : [];
    const generated = autoGenerateAnkiDeckFromDocHighlights(doc, highlights);
    ctx.onToast(
      `Auto-generated ${generated.length} new FSRS-6 card(s) from @${doc.citekey || doc.id.slice(0, 8)}!`
    );
  });

  // Wrap Cloze Button
  host.querySelector('#ank-wrap-cloze-btn')?.addEventListener('click', () => {
    const frontTa = host.querySelector<HTMLTextAreaElement>('#ank-new-front');
    const hintInp = host.querySelector<HTMLInputElement>('#ank-cloze-hint');
    if (!frontTa) return;
    const start = frontTa.selectionStart;
    const end = frontTa.selectionEnd;
    const selected = frontTa.value.slice(start, end) || 'answer';
    const existingNums = Array.from(frontTa.value.matchAll(/\{\{c(\d+)::/g)).map((m) =>
      parseInt(m[1], 10)
    );
    const nextIdx = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const hint = (hintInp?.value || '').trim();
    const wrapped = `{{c${nextIdx}::${selected}${hint ? `::${hint}` : ''}}}`;
    frontTa.value = frontTa.value.slice(0, start) + wrapped + frontTa.value.slice(end);
    frontTa.focus();
  });

  host.querySelector('#ank-save-card-btn')?.addEventListener('click', () => {
    const deck = host.querySelector<HTMLSelectElement>('#ank-new-deck')?.value || 'Research::Core Claims';
    const docId = host.querySelector<HTMLSelectElement>('#ank-new-doc')?.value || '';
    const docPage = parseInt(host.querySelector<HTMLInputElement>('#ank-new-page')?.value || '1', 10) || 1;
    const tags = (host.querySelector<HTMLInputElement>('#ank-new-tags')?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const front = (host.querySelector<HTMLTextAreaElement>('#ank-new-front')?.value || '').trim();
    const back = (host.querySelector<HTMLTextAreaElement>('#ank-new-back')?.value || '').trim();

    if (!front) {
      ctx.onToast('Card Front cannot be empty.');
      return;
    }

    const now = Date.now();
    const anchor = docId ? `${docId}#p=${docPage}` : null;
    const kind: SrsCardItem['card_kind'] =
      anki.creatorKind === 'cloze'
        ? 'cloze'
        : front.includes('$') || back.includes('$')
          ? 'math_formula'
          : 'basic';

    const c1Id = uid('srs');
    anki.cards.unshift({
      id: c1Id,
      deck_id: deck,
      source_anchor_id: anchor,
      card_kind: kind,
      source_label: docId ? `Paper p.${docPage}` : 'Manual Studio',
      front: anki.creatorKind === 'cloze' ? clozeifySentence(front) : front,
      back: back || '—',
      stability: 0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    });
    anki.cardMeta[c1Id] = {
      tags,
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      docId: docId || undefined,
      docPage: docId ? docPage : undefined,
      createdAtMs: now,
    };

    if (anki.creatorKind === 'bidirectional' && back) {
      const c2Id = uid('srs-rev');
      anki.cards.unshift({
        id: c2Id,
        deck_id: deck,
        source_anchor_id: anchor,
        card_kind: kind,
        source_label: 'Bidirectional Reverse',
        front: back,
        back: front,
        stability: 0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        state: 0,
        due_at_ms: now,
      });
      anki.cardMeta[c2Id] = {
        tags: [...tags, 'reverse'],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        docId: docId || undefined,
        docPage: docId ? docPage : undefined,
        createdAtMs: now,
      };
      ctx.onToast('Created both Forward and Reverse cards.');
    } else {
      ctx.onToast('Added card to FSRS-6 deck.');
    }

    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    rerender();
  });

  // Visual Image / Formula Occlusion Creator Interactive Drawing
  if (anki.subView === 'create' && anki.creatorKind === 'occlusion') {
    host.querySelector<HTMLSelectElement>('#ank-occ-preset')?.addEventListener('change', (ev) => {
      creatorOcclusionPreset = (ev.target as HTMLSelectElement).value as OcclusionDiagramPreset;
      rerender();
    });

    host.querySelector<HTMLInputElement>('#ank-occ-hideall')?.addEventListener('change', (ev) => {
      creatorHideAllGuessOne = (ev.target as HTMLInputElement).checked;
    });

    host.querySelector('#ank-occ-upload')?.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      inp.addEventListener('change', () => {
        const file = inp.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          creatorCustomImageUrl = String(reader.result || '');
          creatorOcclusionPreset = 'custom_image';
          rerender();
        };
        reader.readAsDataURL(file);
      });
      inp.click();
    });

    host.querySelector('#ank-occ-add-box')?.addEventListener('click', () => {
      creatorOcclusionMasks.push({
        id: uid('cmask'),
        x: 15 + (creatorOcclusionMasks.length * 12) % 55,
        y: 25 + (creatorOcclusionMasks.length * 10) % 45,
        w: 22,
        h: 18,
        label: `Region ${creatorOcclusionMasks.length + 1}`,
      });
      rerender();
    });

    host.querySelectorAll<HTMLInputElement>('[data-occ-mask-label]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const mask = creatorOcclusionMasks.find((m) => m.id === inp.dataset.occMaskLabel);
        if (mask) mask.label = inp.value;
      });
    });

    host.querySelectorAll<HTMLElement>('[data-occ-mask-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        creatorOcclusionMasks = creatorOcclusionMasks.filter(
          (m) => m.id !== btn.dataset.occMaskDel
        );
        rerender();
      });
    });

    // Rubber-band rectangle drawing on #ank-occ-editor-stage
    const occStage = host.querySelector<HTMLElement>('#ank-occ-editor-stage');
    const rubber = host.querySelector<HTMLElement>('#ank-occ-rubberband');
    let drawStart: { xPct: number; yPct: number } | null = null;

    occStage?.addEventListener('mousedown', (ev) => {
      const rect = occStage.getBoundingClientRect();
      drawStart = {
        xPct: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100,
        yPct: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100,
      };
      if (rubber) {
        rubber.style.display = 'block';
        rubber.style.left = `${drawStart.xPct}%`;
        rubber.style.top = `${drawStart.yPct}%`;
        rubber.style.width = '1%';
        rubber.style.height = '1%';
      }
    });

    occStage?.addEventListener('mousemove', (ev) => {
      if (!drawStart || !occStage || !rubber) return;
      const rect = occStage.getBoundingClientRect();
      const curX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const curY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      const x = Math.min(drawStart.xPct, curX);
      const y = Math.min(drawStart.yPct, curY);
      const w = Math.abs(curX - drawStart.xPct);
      const h = Math.abs(curY - drawStart.yPct);
      rubber.style.left = `${x}%`;
      rubber.style.top = `${y}%`;
      rubber.style.width = `${w}%`;
      rubber.style.height = `${h}%`;
    });

    const finishOccDraw = (ev: MouseEvent) => {
      if (!drawStart || !occStage) return;
      const rect = occStage.getBoundingClientRect();
      const curX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const curY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      const x = Math.round(Math.min(drawStart.xPct, curX));
      const y = Math.round(Math.min(drawStart.yPct, curY));
      const w = Math.round(Math.abs(curX - drawStart.xPct));
      const h = Math.round(Math.abs(curY - drawStart.yPct));
      drawStart = null;
      if (rubber) rubber.style.display = 'none';
      if (w >= 4 && h >= 4) {
        creatorOcclusionMasks.push({
          id: uid('cmask'),
          x,
          y,
          w,
          h,
          label: `Concept ${creatorOcclusionMasks.length + 1}`,
        });
        rerender();
      }
    };
    occStage?.addEventListener('mouseup', finishOccDraw);

    host.querySelector('#ank-occ-save')?.addEventListener('click', () => {
      if (creatorOcclusionMasks.length === 0) {
        ctx.onToast('Draw at least 1 mask rectangle on the diagram.');
        return;
      }
      const deck = host.querySelector<HTMLSelectElement>('#ank-occ-deck')?.value || 'Research::Definitions & Equations';
      const promptText =
        host.querySelector<HTMLInputElement>('#ank-occ-prompt')?.value ||
        'Identify the highlighted masked node:';
      const now = Date.now();
      const rectsCopy = creatorOcclusionMasks.map((m) => ({ ...m }));

      // Generate 1 card per mask ("Hide All, Guess One" or "Hide One, Guess One")
      for (const mask of rectsCopy) {
        const cid = uid('srs-occ');
        anki.cards.unshift({
          id: cid,
          deck_id: deck,
          source_anchor_id: null,
          card_kind: 'image_occlusion',
          source_label: 'Visual Occlusion',
          front: promptText,
          back: `**Answer**: ${mask.label}`,
          stability: 0,
          difficulty: 5.2,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
          occlusion_labels: rectsCopy.map((r) => r.label),
        });
        anki.cardMeta[cid] = {
          tags: ['image-occlusion', creatorOcclusionPreset],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          occlusionPreset: creatorOcclusionPreset,
          occlusionImageDataUrl:
            creatorOcclusionPreset === 'custom_image' ? creatorCustomImageUrl : undefined,
          occlusionRects: rectsCopy,
          activeMaskId: mask.id,
          hideAllGuessOne: creatorHideAllGuessOne,
          createdAtMs: now,
        };
      }

      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      ctx.onToast(`Generated ${rectsCopy.length} Visual Occlusion card(s).`);
      anki.subView = 'study';
      rerender();
    });
  }

  // Browser Controls
  const bqInput = host.querySelector<HTMLInputElement>('#ank-browse-q');
  bqInput?.addEventListener('input', () => {
    anki.browserQuery = bqInput.value;
    saveSuiteState(state);
    const pos = bqInput.selectionStart ?? bqInput.value.length;
    rerender();
    const next = host.querySelector<HTMLInputElement>('#ank-browse-q');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  host.querySelector<HTMLSelectElement>('#ank-browse-filter')?.addEventListener('change', (ev) => {
    anki.browserFilter = (ev.target as HTMLSelectElement).value as AnkiSuiteState['browserFilter'];
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLElement>('[data-ank-toggle-susp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ankToggleSusp || '';
      const meta = anki.cardMeta[id] ?? {
        tags: [],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        createdAtMs: Date.now(),
      };
      meta.suspended = !meta.suspended;
      anki.cardMeta[id] = meta;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-ank-del-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ankDelCard || '';
      anki.cards = anki.cards.filter((c) => c.id !== id);
      delete anki.cardMeta[id];
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const docId = btn.dataset.fksOpenDoc;
      const p = btn.dataset.fksDocPage ? parseInt(btn.dataset.fksDocPage, 10) : undefined;
      if (docId) ctx.onOpenDoc(docId, p);
    });
  });

  // --- Export / Import & AnkiConnect Push ---
  host.querySelector('#ank-export-tsv')?.addEventListener('click', () => {
    const cardsToExport = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const lines = [
      '#separator:tab',
      '#html:false',
      '#deck column:1',
      '#tags column:4',
      ...cardsToExport.map((c) => {
        const tags = (anki.cardMeta[c.id]?.tags || []).join(' ');
        const clean = (s: string) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
        return `${clean(c.deck_id || 'Research::Core Claims')}\t${clean(c.front)}\t${clean(c.back)}\t${clean(tags)}`;
      }),
    ];
    triggerTextDownload(`folio-anki-deck-${todayIsoDate()}.txt`, lines.join('\n'));
    ctx.onToast(`Exported ${cardsToExport.length} cards as Anki Tab-Separated .txt`);
  });

  host.querySelector('#ank-export-apkg')?.addEventListener('click', () => {
    const manifest = {
      format: 'folio-apkg-manifest-v1',
      exportedAt: new Date().toISOString(),
      desiredRetention: anki.desiredRetention,
      decks: anki.decks,
      cards: anki.cards,
      cardMeta: anki.cardMeta,
      reviewHistoryByDay: anki.reviewHistoryByDay,
    };
    triggerTextDownload(
      `folio-anki-package-${todayIsoDate()}.apkg.json`,
      JSON.stringify(manifest, null, 2),
      'application/json'
    );
    ctx.onToast('Exported JSON .apkg-manifest package.');
  });

  host.querySelector('#ank-import-tsv')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.txt,.tsv';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const lines = (await file.text()).split(/\r?\n/);
      let added = 0;
      const now = Date.now();
      for (const line of lines) {
        if (!line.trim() || line.startsWith('#')) continue;
        const cols = line.split('\t');
        if (cols.length < 2) continue;
        const hasDeckCol = cols.length >= 3;
        const deck = hasDeckCol ? cols[0].trim() : 'Research::Core Claims';
        const front = (hasDeckCol ? cols[1] : cols[0]).replace(/<br>/gi, '\n').trim();
        const back = (hasDeckCol ? cols[2] : cols[1]).replace(/<br>/gi, '\n').trim();
        const tags = (cols[3] || '').split(/\s+/).filter(Boolean);
        if (!anki.decks.includes(deck)) anki.decks.push(deck);
        const cid = uid('srs-imp');
        anki.cards.unshift({
          id: cid,
          deck_id: deck,
          source_anchor_id: null,
          card_kind: front.includes('{{c') ? 'cloze' : 'basic',
          source_label: file.name,
          front,
          back,
          stability: 0,
          difficulty: 5.0,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        });
        anki.cardMeta[cid] = {
          tags,
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          createdAtMs: now,
        };
        added++;
      }
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      ctx.onToast(`Imported ${added} TSV cards.`);
      rerender();
    });
    inp.click();
  });

  host.querySelector('#ank-import-apkg')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text()) as {
          decks?: string[];
          cards?: SrsCardItem[];
          cardMeta?: Record<string, AnkiCardExtraMeta>;
        };
        if (Array.isArray(parsed.decks)) {
          for (const d of parsed.decks) {
            if (!anki.decks.includes(d)) anki.decks.push(d);
          }
        }
        let added = 0;
        if (Array.isArray(parsed.cards)) {
          const existingIds = new Set(anki.cards.map((c) => c.id));
          for (const c of parsed.cards) {
            if (!existingIds.has(c.id)) {
              anki.cards.push(c);
              added++;
            }
          }
        }
        if (parsed.cardMeta) {
          Object.assign(anki.cardMeta, parsed.cardMeta);
        }
        saveSuiteState(state);
        ctx.onMutateSrsCards?.([...anki.cards]);
        ctx.onToast(`Imported ${added} card(s) from .apkg-manifest.`);
        rerender();
      } catch {
        ctx.onToast('Invalid .apkg.json manifest file.');
      }
    });
    inp.click();
  });

  // AnkiConnect (127.0.0.1:8765) JSON-RPC v6
  const urlInp = host.querySelector<HTMLInputElement>('#ank-connect-url');
  urlInp?.addEventListener('change', () => {
    anki.ankiConnectUrl = urlInp.value.trim() || 'http://127.0.0.1:8765';
    saveSuiteState(state);
  });

  host.querySelector('#ank-connect-ping')?.addEventListener('click', async () => {
    const endpoint = anki.ankiConnectUrl || 'http://127.0.0.1:8765';
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'version', version: 6 }),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await resp.json()) as { result?: number; error?: string | null };
      if (!resp.ok || data.error || typeof data.result !== 'number') {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      anki.lastAnkiConnectLog = `Connected to AnkiConnect at ${endpoint} (API version ${data.result}).`;
      ctx.onToast(anki.lastAnkiConnectLog);
    } catch (err) {
      anki.lastAnkiConnectLog = `AnkiConnect unreachable at ${endpoint} (${err instanceof Error ? err.message : 'offline'}). Ensure Anki Desktop + add-on 2055492159 is running.`;
      ctx.onToast('AnkiConnect offline (start Anki Desktop on 127.0.0.1:8765).');
    }
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-connect-push')?.addEventListener('click', async () => {
    const endpoint = anki.ankiConnectUrl || 'http://127.0.0.1:8765';
    const subset = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const uniqueDecks = Array.from(
      new Set(subset.map((c) => c.deck_id || 'Research::Core Claims'))
    );
    const notesPayload = subset.map((c) => ({
      deckName: c.deck_id || 'Research::Core Claims',
      modelName: c.card_kind === 'cloze' ? 'Cloze' : 'Basic',
      fields:
        c.card_kind === 'cloze'
          ? { Text: c.front, 'Back Extra': c.back }
          : { Front: c.front, Back: c.back },
      tags: anki.cardMeta[c.id]?.tags || ['folio-studio'],
      options: { allowDuplicate: false },
    }));

    try {
      for (const dk of uniqueDecks) {
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'createDeck', version: 6, params: { deck: dk } }),
          signal: AbortSignal.timeout(8000),
        });
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'addNotes', version: 6, params: { notes: notesPayload } }),
        signal: AbortSignal.timeout(15000),
      });
      const json = (await res.json()) as { result?: (number | null)[]; error?: string | null };
      if (json.error && !Array.isArray(json.result)) throw new Error(json.error);
      const createdCnt = (json.result || []).filter((x) => x !== null).length;
      const skipped = notesPayload.length - createdCnt;
      anki.lastAnkiConnectLog = `Sent ${notesPayload.length} card(s) in ${uniqueDecks.length} deck(s); Anki added ${createdCnt}${skipped ? ` and skipped ${skipped} (duplicates or errors)` : ''}.`;
      ctx.onToast(anki.lastAnkiConnectLog);
    } catch {
      anki.lastAnkiConnectLog = `Prepared ${notesPayload.length} JSON-RPC v6 note payload(s) for ${endpoint}, but local Anki Desktop is currently closed. Export as TSV/.apkg.json or launch Anki.`;
      ctx.onToast('Anki Desktop not running on 127.0.0.1:8765 — logged RPC payload.');
    }
    saveSuiteState(state);
    rerender();
  });
}

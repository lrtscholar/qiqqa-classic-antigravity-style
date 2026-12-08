// Anki studio renderers: cloze and occlusion cards, deck hierarchy counts and analytics SVGs (heatmap, forecast, retrievability).

import type { DocRecord, SrsCardItem } from './bridge';
import { fsrs6OptimalIntervalDays, fsrs6Retrievability } from './fsrs6_core';
import { renderObsidianMarkdownToHtml } from './knowledge_markdown';
import { computeAnkiStreakDays } from './knowledge_actions';
import type { AnkiCardExtraMeta, AnkiSuiteState, OcclusionDiagramPreset, VaultNote } from './knowledge_types';
import { escapeHtml, offsetIsoDate, todayIsoDate, DEFAULT_ANKI_DECK } from './knowledge_util';
import { safeUrl } from './html_util';

// ============================================================================
// SUB-SUITE 3: ANKI & FSRS-6 SPACED-REPETITION MASTERY STUDIO
// ============================================================================

// --- Cloze & Occlusion Visual Renderers ---

export function renderAnkiClozeMarkdown(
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

export function buildOcclusionBackdropSvg(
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

export function renderOcclusionCardStageHtml(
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

export function cardBelongsToDeckFilter(card: SrsCardItem, selectedDeck: string): boolean {
  if (!selectedDeck || selectedDeck === 'ALL') return true;
  const d = card.deck_id || DEFAULT_ANKI_DECK;
  return d === selectedDeck || d.startsWith(`${selectedDeck}::`);
}

export function getAllDeckPaths(anki: AnkiSuiteState): string[] {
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

export function computeDeckCounts(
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

export function build365ReviewHeatmapHtml(historyByDay: Record<string, number>): string {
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

export function build30DayDueForecastSvgHtml(anki: AnkiSuiteState): string {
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

export function buildRetrievabilityCurveSvgHtml(anki: AnkiSuiteState): string {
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

// Explainable 'what should I read next?' priority scorer.

import type { DocRecord } from './bridge';

// ============================================================================
// 4. Smart "What Should I Read Next?" Explainable Priority Queue
// ============================================================================

export interface SmartNextReadItem {
  doc: DocRecord;
  score: number; // 0..99
  reasons: string[];
}

export function computeSmartReadingQueue(
  docs: DocRecord[],
  linkedTodoCitekeys: Set<string>
): SmartNextReadItem[] {
  return docs
    .map((d) => {
      let score = 40;
      const reasons: string[] = [];

      if (linkedTodoCitekeys.has(d.citekey.toLowerCase())) {
        score += 28;
        reasons.push('Linked to active To-Do');
      }
      const stg = (d.reading_stage || '').toLowerCase();
      if (stg.includes('top priority')) {
        score += 24;
        reasons.push('Top Priority');
      } else if (stg.includes('unread') || stg.includes('started') || stg.includes('interrupted')) {
        score += 18;
        reasons.push(d.reading_stage || 'Unread');
      } else if (stg.includes('read again')) {
        score += 15;
        reasons.push('Read Again');
      }
      if (d.is_favourite) {
        score += 10;
        reasons.push('★ Favourite');
      }
      if (d.rating >= 4) {
        score += d.rating * 2;
        reasons.push(`${d.rating}★ Relevance`);
      }
      if ((d.year ?? 0) >= 2024) {
        score += 6;
        reasons.push(`Recent (${d.year})`);
      }

      const clamped = Math.max(18, Math.min(99, score));
      if (reasons.length === 0) reasons.push('Core Vault Reference');
      return { doc: d, score: clamped, reasons };
    })
    .sort((a, b) => b.score - a.score);
}

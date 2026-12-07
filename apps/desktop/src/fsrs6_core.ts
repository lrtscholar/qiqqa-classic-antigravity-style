/**
 * FSRS-6 spaced-repetition scheduling (default FSRS-6 weights), shared by the flashcard views.
 * Pure: no DOM, so it is unit-tested directly.
 */
export interface Fsrs6CardState {
  reps?: number;
  stability?: number;
  difficulty?: number;
  lapses?: number;
}

export const FSRS6_WEIGHTS: readonly number[] = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

export type FsrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export interface FsrsScheduleOutcome {
  nextStability: number;
  nextDifficulty: number;
  intervalDays: number; // < 1 means intraday learning minutes
  nextDueMs: number;
  nextState: number; // 1=Learning, 2=Review, 3=Relearning
  nextLapses: number;
  label: string;
}

export function fsrs6Retrievability(elapsedDays: number, stability: number): number {
  const w20 = FSRS6_WEIGHTS[20];
  const factor = Math.pow(0.9, -1 / w20) - 1;
  const s = Math.max(0.15, stability);
  const t = Math.max(0, elapsedDays);
  return Math.pow(1 + (factor * t) / s, -w20);
}

export function fsrs6OptimalIntervalDays(stability: number, desiredRetention: number): number {
  const w20 = FSRS6_WEIGHTS[20];
  const factor = Math.pow(0.9, -1 / w20) - 1;
  const r = Math.max(0.75, Math.min(0.97, desiredRetention));
  const raw = (Math.max(0.2, stability) / factor) * (Math.pow(r, -1 / w20) - 1);
  return Math.max(1, Math.round(raw));
}

export function formatIntervalBadge(days: number): string {
  if (days < 0.02) return '<10m';
  if (days < 1) return `${Math.max(10, Math.round(days * 1440))}m`;
  if (days >= 365) return `${(days / 365).toFixed(1)}y`;
  if (days >= 30) return `${(days / 30).toFixed(1)}mo`;
  return `${Math.round(days)}d`;
}

export function computeFsrs6PreviewAllRatings(
  card: Fsrs6CardState,
  meta: { lastReviewMs?: number | null } | undefined,
  desiredRetention: number
): Record<FsrsRating, FsrsScheduleOutcome> {
  const w = FSRS6_WEIGHTS;
  const now = Date.now();
  const isNew = (card.reps ?? 0) === 0 || (card.stability ?? 0) <= 0.05;
  const curD = Math.max(1, Math.min(10, card.difficulty || 5.0));
  const curS = Math.max(0.2, card.stability || 1.0);
  const curLapses = card.lapses ?? 0;

  const initD = (g: FsrsRating): number =>
    Math.max(1, Math.min(10, w[4] - Math.exp(w[5] * (g - 1)) + 1));

  if (isNew) {
    const sAgain = w[0];
    const sHard = w[1];
    const sGood = w[2];
    const sEasy = w[3];
    const dHard = Math.max(1, fsrs6OptimalIntervalDays(sHard, desiredRetention));
    const dGood = Math.max(dHard + 1, fsrs6OptimalIntervalDays(sGood, desiredRetention));
    const dEasy = Math.max(dGood + 2, fsrs6OptimalIntervalDays(sEasy, desiredRetention));

    return {
      1: {
        nextStability: +sAgain.toFixed(2),
        nextDifficulty: +initD(1).toFixed(2),
        intervalDays: 10 / 1440,
        nextDueMs: now + 10 * 60_000,
        nextState: 1,
        nextLapses: curLapses,
        label: '<10m',
      },
      2: {
        nextStability: +sHard.toFixed(2),
        nextDifficulty: +initD(2).toFixed(2),
        intervalDays: dHard,
        nextDueMs: now + dHard * 86_400_000,
        nextState: 2,
        nextLapses: curLapses,
        label: formatIntervalBadge(dHard),
      },
      3: {
        nextStability: +sGood.toFixed(2),
        nextDifficulty: +initD(3).toFixed(2),
        intervalDays: dGood,
        nextDueMs: now + dGood * 86_400_000,
        nextState: 2,
        nextLapses: curLapses,
        label: formatIntervalBadge(dGood),
      },
      4: {
        nextStability: +sEasy.toFixed(2),
        nextDifficulty: +initD(4).toFixed(2),
        intervalDays: dEasy,
        nextDueMs: now + dEasy * 86_400_000,
        nextState: 2,
        nextLapses: curLapses,
        label: formatIntervalBadge(dEasy),
      },
    };
  }

  const elapsedDays = meta?.lastReviewMs
    ? Math.max(0.25, (now - meta.lastReviewMs) / 86_400_000)
    : curS;
  const retr = fsrs6Retrievability(elapsedDays, curS);

  const nextDiff = (g: FsrsRating): number => {
    const delta = -w[6] * (g - 3);
    const damped = curD + (delta * (10 - curD)) / 9;
    const reverted = w[7] * initD(4) + (1 - w[7]) * damped;
    return +Math.max(1, Math.min(10, reverted)).toFixed(2);
  };

  // Post-lapse stability
  const sForget = Math.max(
    0.25,
    w[11] * Math.pow(curD, -w[12]) * (Math.pow(curS + 1, w[13]) - 1) * Math.exp(w[14] * (1 - retr))
  );

  const recallS = (g: 2 | 3 | 4): number => {
    const hardPen = g === 2 ? w[15] : 1;
    const easyBon = g === 4 ? w[16] : 1;
    const inc =
      Math.exp(w[8]) *
      (11 - curD) *
      Math.pow(curS, -w[9]) *
      (Math.exp(w[10] * (1 - retr)) - 1) *
      hardPen *
      easyBon;
    return Math.max(curS * (g === 2 ? 1.05 : 1.2), curS * (1 + inc));
  };

  const s2 = recallS(2);
  const s3 = Math.max(s2 + 0.6, recallS(3));
  const s4 = Math.max(s3 + 1.5, recallS(4));

  const i2 = Math.max(1, fsrs6OptimalIntervalDays(s2, desiredRetention));
  const i3 = Math.max(i2 + 1, fsrs6OptimalIntervalDays(s3, desiredRetention));
  const i4 = Math.max(i3 + 2, fsrs6OptimalIntervalDays(s4, desiredRetention));

  return {
    1: {
      nextStability: +sForget.toFixed(2),
      nextDifficulty: nextDiff(1),
      intervalDays: 10 / 1440,
      nextDueMs: now + 10 * 60_000,
      nextState: 3,
      nextLapses: curLapses + 1,
      label: '<10m',
    },
    2: {
      nextStability: +s2.toFixed(2),
      nextDifficulty: nextDiff(2),
      intervalDays: i2,
      nextDueMs: now + i2 * 86_400_000,
      nextState: 2,
      nextLapses: curLapses,
      label: formatIntervalBadge(i2),
    },
    3: {
      nextStability: +s3.toFixed(2),
      nextDifficulty: nextDiff(3),
      intervalDays: i3,
      nextDueMs: now + i3 * 86_400_000,
      nextState: 2,
      nextLapses: curLapses,
      label: formatIntervalBadge(i3),
    },
    4: {
      nextStability: +s4.toFixed(2),
      nextDifficulty: nextDiff(4),
      intervalDays: i4,
      nextDueMs: now + i4 * 86_400_000,
      nextState: 2,
      nextLapses: curLapses,
      label: formatIntervalBadge(i4),
    },
  };
}


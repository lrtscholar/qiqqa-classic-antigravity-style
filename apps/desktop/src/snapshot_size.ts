// Pure sizing rule for page snapshots stored on image-occlusion cards.
/** Longest side kept for an occlusion snapshot; larger pages are scaled down before encoding. */
export const MAX_SNAPSHOT_SIDE = 1600;

/** Size a page snapshot is stored at: unchanged when it fits, else scaled so the longest side is MAX_SNAPSHOT_SIDE. */
export function snapshotSize(width: number, height: number, maxSide = MAX_SNAPSHOT_SIDE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide || longest <= 0) return { width, height };
  const k = maxSide / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

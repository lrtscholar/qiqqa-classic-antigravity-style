// Wording for the sync status line when changes from another device wait for a paper that
// hasn't synced here yet (they apply when it arrives; after 20 syncs or 7 days the ones for that
// paper are skipped).

export function syncWaitNote(heldDevices: number, skippedOps: number): string {
  const parts: string[] = [];
  if (heldDevices > 0) {
    parts.push(
      `; some changes from ${heldDevices === 1 ? 'another device' : `${heldDevices} other devices`} wait for a paper that hasn't synced here yet and will apply when it arrives`
    );
  }
  if (skippedOps > 0) {
    parts.push(`; ${skippedOps} change${skippedOps === 1 ? '' : 's'} for a paper that never arrived ${skippedOps === 1 ? 'was' : 'were'} skipped`);
  }
  return parts.join('');
}

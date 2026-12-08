/**
 * Collision-free ids for user records (highlights, boxes). `Date.now()` plus a random number below
 * 1000 collided when one selection produced several records in the same millisecond.
 */
export function newId(prefix: string, sep = '-'): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return `${prefix}${sep}${c.randomUUID()}`;
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return `${prefix}${sep}${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

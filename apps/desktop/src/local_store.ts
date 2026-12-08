/**
 * Saving user data in localStorage without hiding failures. A full or blocked storage area used to
 * be swallowed by `catch { // ignore quota }`, so the app said "saved" while nothing was kept.
 * Every failure here reaches the listeners (the shell shows it in the status bar), and a key whose
 * stored data could not be read or backed up is locked, so samples never overwrite it.
 */
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const listeners = new Set<(message: string) => void>();
const lockedKeys = new Map<string, string>();
/** Messages raised before any listener was registered (for example during boot). */
const pending: string[] = [];

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Some sandboxes throw on the localStorage getter itself.
    return null;
  }
}

function describe(err: unknown): string {
  if (err instanceof Error && err.name === 'QuotaExceededError') return 'the storage area is full';
  const raw = err instanceof Error ? err.message : String(err);
  return (raw || 'unknown error').slice(0, 200);
}

function notify(message: string): void {
  if (listeners.size === 0) {
    pending.push(message);
    return;
  }
  for (const cb of listeners) cb(message);
}

/** Registers a listener for save problems. Returns a function that removes it. */
export function onLocalStoreProblem(cb: (message: string) => void): () => void {
  listeners.add(cb);
  for (const message of pending.splice(0)) cb(message);
  return () => listeners.delete(cb);
}

/**
 * Writes `text` under `key`. Returns false, and tells the listeners in plain words, when the
 * write failed or the key is locked because its stored data could not be read.
 */
export function saveLocal(key: string, text: string, what: string, storage: StorageLike | null = defaultStorage()): boolean {
  const locked = lockedKeys.get(key);
  if (locked) {
    notify(`Did not save ${what}: ${locked}`);
    return false;
  }
  if (!storage) {
    notify(`Could not save ${what}: this window has no local storage`);
    return false;
  }
  try {
    storage.setItem(key, text);
    return true;
  } catch (err) {
    notify(`Could not save ${what}: ${describe(err)}. Recent changes will be lost when the app closes.`);
    return false;
  }
}

/**
 * Writes without reporting, for a caller with its own fallback (for example a cache that trims
 * itself and retries through `saveLocalJson`). Returns whether the write succeeded.
 */
export function tryWriteLocal(key: string, text: string, storage: StorageLike | null = defaultStorage()): boolean {
  if (lockedKeys.has(key) || !storage) return false;
  try {
    storage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/** `saveLocal` for a JSON value. */
export function saveLocalJson(key: string, value: unknown, what: string, storage: StorageLike | null = defaultStorage()): boolean {
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch (err) {
    notify(`Could not save ${what}: ${describe(err)}`);
    return false;
  }
  return saveLocal(key, text, what, storage);
}

/**
 * Call when the data stored under `key` could not be read. Copies the raw text to a recovery key
 * before anything else may overwrite it. If that copy fails, the key is locked for this session:
 * later saves to it are refused, so the unreadable data stays as it was.
 */
export function preserveUnreadable(
  key: string,
  what: string,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now()
): { recoveryKey: string | null; locked: boolean } {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(key) ?? null;
  } catch (err) {
    lockedKeys.set(key, `the saved ${what} could not be read (${describe(err)}), so it is left untouched`);
    notify(`Could not read the saved ${what}: ${describe(err)}. It is left untouched and changes in this session will not be saved.`);
    return { recoveryKey: null, locked: true };
  }
  if (!raw) return { recoveryKey: null, locked: false };
  const recoveryKey = `${key}__unreadable_${now}`;
  try {
    storage!.setItem(recoveryKey, raw);
    notify(
      `Could not read the saved ${what}, so the starting content is shown. A copy of the unreadable data is kept under "${recoveryKey}"; restore a Vault backup to get it back.`
    );
    return { recoveryKey, locked: false };
  } catch (err) {
    lockedKeys.set(key, `the saved ${what} could not be read or backed up, so it is left untouched`);
    notify(
      `Could not read the saved ${what}, and could not back it up (${describe(err)}). It is left untouched and changes in this session will not be saved. Free some space or restore a Vault backup.`
    );
    return { recoveryKey: null, locked: true };
  }
}

/** Test hook: forget locks and listeners. */
export function resetLocalStoreForTests(): void {
  lockedKeys.clear();
  listeners.clear();
  pending.length = 0;
}

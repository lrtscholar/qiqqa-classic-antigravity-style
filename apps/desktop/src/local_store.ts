/**
 * Saving user data in localStorage without hiding failures. A full or blocked storage area used to
 * be swallowed by `catch { // ignore quota }`, so the app said "saved" while nothing was kept.
 * Every failure here reaches the listeners (the shell shows it in the status bar), and a key whose
 * stored data could not be read or backed up is locked, so samples never overwrite it.
 */
type StorageLike = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

const listeners = new Set<(message: string) => void>();
const lockedKeys = new Map<string, string>();
/** Messages raised before any listener was registered (for example during boot). */
const pending: string[] = [];
/** Raw text already preserved per key this session, so a loader called on every render copies it once. */
const preservedRaw = new Map<string, { raw: string; result: { recoveryKey: string | null; locked: boolean } }>();
/** Listeners told which key changed after every successful write or remove made here. */
const changeListeners = new Set<(key: string) => void>();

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

/** Reports a problem through the same listeners as a failed save (for callers outside this module). */
export function reportLocalStoreProblem(message: string): void {
  notify(message);
}

/**
 * Registers a listener called with the key after every successful write or remove made through
 * this module (the vault autosave uses it instead of patching Storage). Returns a remover.
 */
export function onLocalStoreChange(cb: (key: string) => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}

function changed(key: string): void {
  for (const cb of changeListeners) {
    try {
      cb(key);
    } catch (err) {
      notify(`A change listener failed for "${key}": ${describe(err)}`);
    }
  }
}

/** Registers a listener for save problems. Returns a function that removes it. */
export function onLocalStoreProblem(cb: (message: string) => void): () => void {
  listeners.add(cb);
  for (const message of pending.splice(0)) cb(message);
  return () => listeners.delete(cb);
}

// Some storage implementations acknowledge a write without retaining the value.
// Check the exact bytes before notifying listeners or releasing recovery data.
function writeAndVerify(storage: StorageLike, key: string, text: string): void {
  storage.setItem(key, text);
  if (storage.getItem(key) !== text) throw new Error('could not verify the saved value');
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
    writeAndVerify(storage, key, text);
    changed(key);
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
    writeAndVerify(storage, key, text);
    changed(key);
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
  const seen = preservedRaw.get(key);
  if (seen && seen.raw === raw) return seen.result;
  const recoveryKey = `${key}__unreadable_${now}`;
  try {
    writeAndVerify(storage!, recoveryKey, raw);
    changed(recoveryKey);
    notify(
      `Could not read the saved ${what}, so the starting content is shown. A copy of the unreadable data is kept under "${recoveryKey}"; restore a Vault backup to get it back.`
    );
    const result = { recoveryKey, locked: false };
    preservedRaw.set(key, { raw, result });
    return result;
  } catch (err) {
    lockedKeys.set(key, `the saved ${what} could not be read or backed up, so it is left untouched`);
    notify(
      `Could not read the saved ${what}, and could not back it up (${describe(err)}). It is left untouched and changes in this session will not be saved. Free some space or restore a Vault backup.`
    );
    const result = { recoveryKey: null, locked: true };
    preservedRaw.set(key, { raw, result });
    return result;
  }
}

/** Enumerate keys for a local recovery queue without reading unrelated values. */
export function localKeysWithPrefix(prefix: string, onFailure?: () => void): string[] {
  if (!prefix) return [];
  try {
    if (typeof localStorage === 'undefined' && typeof window === 'undefined') return [];
    const storage = localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys;
  } catch (error) {
    onFailure?.();
    notify(`Could not check for pending local changes. ${describe(error)}`);
    return [];
  }
}

/** A failed read must never let defaults overwrite bytes that we could not inspect. */
export function isLocalStoreLocked(key: string): boolean {
  return lockedKeys.has(key);
}

/** On an unavailable read, return null like a missing entry but lock the key and tell the user. */
export function readLocal(key: string, storage: StorageLike | null = defaultStorage(), what = key): string | null {
  try {
    if (!storage && typeof window !== 'undefined') throw new Error('this window has no local storage');
    return storage?.getItem(key) ?? null;
  } catch (error) {
    if (!lockedKeys.has(key)) {
      const reason = `the saved ${what} could not be read (${describe(error)})`;
      lockedKeys.set(key, `${reason}, so it is left untouched`);
      notify(`Could not read the saved ${what} (${describe(error)}). It is left untouched. Reopen the app to try again.`);
    }
    return null;
  }
}

/** Removes `key`, reporting a failure. A locked key (unreadable data kept on purpose) is left alone. */
export function removeLocal(key: string, what: string, storage: StorageLike | null = defaultStorage()): boolean {
  const locked = lockedKeys.get(key);
  if (locked) {
    notify(`Did not remove ${what}: ${locked}`);
    return false;
  }
  try {
    storage?.removeItem?.(key);
    if (storage?.getItem(key) !== null) throw new Error('the removal could not be verified');
    changed(key);
    return true;
  } catch (err) {
    notify(`Could not remove ${what}: ${describe(err)}`);
    return false;
  }
}

/**
 * Loads a JSON value saved under `key`. Nothing stored gives `fallback()`. Text that does not parse,
 * or that `validate` rejects (returns null), is preserved through `preserveUnreadable` (copied to a
 * recovery key, or the key is locked so it is never overwritten) and the user is told, before
 * `fallback()` is returned. Sample content therefore never silently replaces a user's data.
 */
export function loadLocalJson<T>(
  key: string,
  what: string,
  validate: (parsed: unknown) => T | null,
  fallback: () => T,
  storage: StorageLike | null = defaultStorage()
): T {
  // Never re-read after getItem throws. A transient error must still block a save of defaults.
  const raw = readLocal(key, storage, what);
  if (raw === null || raw === '') return fallback();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    preserveUnreadable(key, what, storage);
    return fallback();
  }
  let value: T | null = null;
  try {
    value = validate(parsed);
  } catch {
    value = null;
  }
  if (value === null) {
    preserveUnreadable(key, what, storage);
    return fallback();
  }
  return value;
}

/** Edits selected fields of the most recently saved object without replacing other tabs' data. */
export function editSavedLocalRecord(
  key: string,
  what: string,
  edit: (record: Record<string, unknown>) => boolean,
  options: { storage?: StorageLike | null; createIfMissing?: boolean } = {},
): boolean {
  const { storage = defaultStorage(), createIfMissing = false } = options;
  if (!storage) {
    notify(`Could not read the saved ${what}: this window has no local storage.`);
    return false;
  }
  let value: Record<string, unknown> | null;
  try {
    const raw = storage.getItem(key);
    if (raw === null && !createIfMissing) return true;
    value = raw === null ? {} : asRecord(JSON.parse(raw));
  } catch {
    value = null;
  }
  if (value === null) {
    preserveUnreadable(key, what, storage);
    return false;
  }
  return !edit(value) || saveLocalJson(key, value, what, storage);
}

/** Shape check helper for `loadLocalJson`: a plain object (not an array or null). */
export function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Test hook: forget locks and listeners. */
export function resetLocalStoreForTests(): void {
  lockedKeys.clear();
  preservedRaw.clear();
  listeners.clear();
  changeListeners.clear();
  pending.length = 0;
}

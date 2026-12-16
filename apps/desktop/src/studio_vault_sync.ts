// Desktop-vault hydration and save policy, kept free of DOM and Tauri imports so it is unit-testable.
//
// The rules that protect user data, while this window has not loaded the vault (load timed out or
// failed), because its storage may hold older values than the vault or lack suites entirely:
// - no save prunes (deletes vault suites missing here);
// - a save sends only the suites changed in this window, never everything it happens to hold;
// - the vault copies any value such a save replaces into suite-backups/overwritten-<ms>.json.
// Once the vault loads (even late) every rule lifts and saves are full snapshots again.

import { withRestoreRevisions } from './local_revision_lock';
import { KNOWLEDGE_KEY } from './knowledge_store_lock';
import { CLIP_STACK_KEY } from './clip_stack_store';
import { LEGACY_WORD_KEY, LEGACY_OFFICE_KEY, applyBundleToStore, collectSuiteEntries, restoredRevisions, type KeyValueStore, type StudioSuitesBundle } from './studio_vault_core';

export type HydrationState = 'pending' | 'ok' | 'timed-out' | 'failed';

export type VaultSaveResult = { ok: true; backups?: string[] } | { ok: false; error: string };

export interface VaultSyncDeps {
  store: KeyValueStore;
  /** Loads the vault snapshot; rejects on failure. */
  load: () => Promise<StudioSuitesBundle>;
  /**
   * Saves `entries`; `pruneMissing` deletes vault suites absent from `entries`; `backUpOverwritten`
   * makes the vault copy any stored value it replaces into a backup file first.
   */
  save: (entries: Record<string, string>, pruneMissing: boolean, backUpOverwritten: boolean) => Promise<VaultSaveResult>;
  /** Tells the user about a problem in plain words. */
  report: (message: string) => void;
  /** Tells the user about a good outcome they should know about (optional). */
  inform?: (message: string) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

function describe(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return (raw || 'unknown error').slice(0, 200);
}

type LoadOutcome = { bundle: StudioSuitesBundle } | { error: string };

export class SuiteVaultSync {
  hydration: HydrationState = 'pending';
  /** Resolves once a late load (after a timeout) has been handled; for tests and diagnostics. */
  lateLoad: Promise<void> | null = null;
  /** Suites changed in this window since start (through local_store). */
  readonly touched = new Set<string>();
  /**
   * Set when a late load kept this window's edit of a suite whose vault copy differed: the next full
   * save then asks the vault to back up the values it replaces, so that vault copy is not lost.
   */
  backUpNextFullSave = false;
  /** Suites whose vault copy a late load did not apply because this window had changed them. */
  keptOverVault: string[] = [];

  private deps: VaultSyncDeps;

  constructor(deps: VaultSyncDeps) {
    this.deps = deps;
  }

  /** Records that this window changed `key`, so a save before the vault loaded sends it. */
  markChanged(key: string): void {
    this.touched.add(key);
  }

  /** Pruning saves are allowed only after the vault was loaded into this window. */
  canPrune(): boolean {
    return this.hydration === 'ok';
  }

  /**
   * Loads the vault into the store (vault values win, as at every start). On timeout the load keeps
   * going in the background; if it then succeeds, every suite not changed in this window takes the
   * vault's value (suites changed here keep theirs) and full saves are allowed from then on.
   */
  async hydrate(timeoutMs: number): Promise<{ state: HydrationState; written: number }> {
    // Other windows can edit this storage even before our listener is installed.
    let starting: Record<string, string>;
    try {
      starting = collectSuiteEntries(this.deps.store);
    } catch {
      this.hydration = 'failed';
      this.deps.report('Cannot read saved work on this device. The desktop vault was left unchanged.');
      return { state: this.hydration, written: 0 };
    }
    const load: Promise<LoadOutcome> = this.deps.load().then(
      (bundle) => ({ bundle }),
      (err) => ({ error: describe(err) })
    );
    const setTimer = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const timeout = new Promise<null>((resolve) => setTimer(() => resolve(null), timeoutMs));
    const first = await Promise.race([load, timeout]);
    if (first === null) {
      this.hydration = 'timed-out';
      this.deps.report(
        'The desktop vault is taking a long time to load, so suites show what this window had saved. Nothing in the vault will be deleted until it has loaded.'
      );
      this.lateLoad = load.then((late) => this.finishLate(late, starting));
      return { state: this.hydration, written: 0 };
    }
    return this.finish(first, starting);
  }

  private async finish(outcome: LoadOutcome, starting: Record<string, string>): Promise<{ state: HydrationState; written: number }> {
    if ('error' in outcome) {
      this.hydration = 'failed';
      this.deps.report(
        `Could not load the desktop vault (${outcome.error}), so suites show what this window had saved. Nothing in the vault will be deleted; restart the app to try again.`
      );
      return { state: this.hydration, written: 0 };
    }
    const entries = outcome.bundle?.entries;
    if (!entries || typeof entries !== 'object') {
      this.hydration = 'failed';
      this.deps.report('The desktop vault answered without any suite data, so nothing in it will be deleted. Restart the app to try again.');
      return { state: this.hydration, written: 0 };
    }
    // A second window may arrive before a peer's clips, notes and Office edits reach
    // SQLite. Keep existing local data and snapshot any differing vault copy
    // on flush. Initial imports use the same writer as normal edits.
    const home = 'folio_home_hub_v10';
    const officeKeys = Object.keys(entries).filter((key) => key === 'folio_workbook_v8' ||
      [LEGACY_WORD_KEY, LEGACY_OFFICE_KEY].some((base) => key === base || key.startsWith(base + ':')));
    const guarded = new Set([CLIP_STACK_KEY, KNOWLEDGE_KEY, home, ...officeKeys]);
    // An import only fills a previously empty guarded key. Drop a key
    // permanently from this load if another window writes it while we wait.
    // Abort every staged receipt and prepare the remaining imports again.
    const skipped = new Set<string>();
    const hydrate = async (): Promise<{ written: number; error?: string }> => {
      const local = collectSuiteEntries(this.deps.store);
      const first = { ...local };
      for (const key of guarded) {
        if (entries[key] !== undefined && local[key] === undefined && starting[key] === undefined && !skipped.has(key) && !this.touched.has(key)) {
          first[key] = entries[key];
        }
      }
      const revisions = typeof window === 'undefined' ? [] : restoredRevisions(local, first);
      const apply = () => {
        const current = collectSuiteEntries(this.deps.store);
        const toApply = { ...entries };
        this.keptOverVault = [];
        for (const key of Object.keys(entries)) {
          // Re-read after acquiring the locks. Retain edits and removals made
          // while waiting. Never publish a receipt for a value we skipped.
          const skip = this.touched.has(key) || current[key] !== starting[key] ||
            (guarded.has(key) && (current[key] !== undefined || first[key] !== entries[key]));
          if (!skip) continue;
          delete toApply[key];
          if (current[key] !== entries[key]) this.keptOverVault.push(key);
        }
        if (this.keptOverVault.length) this.backUpNextFullSave = true;
        return applyBundleToStore(this.deps.store, { entries: toApply }, 'merge');
      };
      if (!revisions.length) return apply();
      const changed = () => {
        const omit = [...guarded].filter((key) => first[key] !== local[key] &&
          (this.deps.store.getItem(key) !== null || this.touched.has(key)));
        // These two files share a revision. If its other half changes, do not
        // commit a receipt computed from an earlier version of that half.
        const pair = [home, KNOWLEDGE_KEY];
        if (pair.some((key) => this.deps.store.getItem(key) !== (local[key] ?? null))) {
          for (const key of pair) if (first[key] !== local[key]) omit.push(key);
        }
        return omit;
      };
      let started = false;
      try {
        return await withRestoreRevisions(revisions, async (check) => {
          check();
          if (changed().length) throw new Error('Another window saved a newer local copy.');
          started = true;
          const result = apply();
          if (result.error) throw new Error(result.error);
          return result;
        });
      } catch (error) {
        // Never retry a partial write. Every retry removes at least one
        // reservation, so even continuous peer edits cannot loop forever.
        const omit = started ? [] : changed();
        if (!omit.length) throw error;
        for (const key of omit) skipped.add(key);
        return hydrate();
      }
    };
    const applied = await hydrate().catch((error: unknown) => ({ written: 0, error: describe(error) }));
    if (applied.error) {
      this.hydration = 'failed';
      this.deps.report(
        `Could not copy the desktop vault into this window (${applied.error}). Nothing in the vault will be deleted; free some space and restart the app.`
      );
      return { state: this.hydration, written: 0 };
    }
    this.hydration = 'ok';
    if (this.keptOverVault.length) {
      this.deps.inform?.(
        `The desktop vault held a different copy of ${this.keptOverVault.length} suite(s). Your local changes are kept. The next full save will back up the vault copy.`
      );
    }
    return { state: this.hydration, written: applied.written };
  }

  private async finishLate(outcome: LoadOutcome, starting: Record<string, string>): Promise<void> {
    const { state, written } = await this.finish(outcome, starting);
    if (state !== 'ok') return;
    if (written > 0) {
      this.deps.inform?.(
        `The desktop vault finished loading and updated ${written} suite(s) you had not changed in this window. Reopen them to see the saved data.`
      );
    }
  }

  /**
   * Saves to the vault. After the vault loaded (or with `forcePrune`, a full restore) this is a full
   * snapshot; `backUpOverwritten` (always used for restores) or a pending late-load conflict makes
   * the vault copy every value it replaces first. Before the vault loaded, only suites changed in
   * this window are sent, nothing is pruned, and the vault always backs up what it replaces; with
   * nothing changed, nothing is saved (`skipped`).
   */
  async flush(
    opts: { forcePrune?: boolean; backUpOverwritten?: boolean } = {}
  ): Promise<VaultSaveResult & { pruned: boolean; skipped?: boolean }> {
    const all = collectSuiteEntries(this.deps.store);
    if (opts.forcePrune === true || this.canPrune()) {
      const backUp = opts.backUpOverwritten === true || this.backUpNextFullSave;
      const res = await this.deps.save(all, true, backUp);
      if (res.ok && backUp) this.backUpNextFullSave = false;
      return { ...res, pruned: true };
    }
    const changed = Object.fromEntries(Object.entries(all).filter(([k]) => this.touched.has(k)));
    if (Object.keys(changed).length === 0) return { ok: true, pruned: false, skipped: true };
    const res = await this.deps.save(changed, false, true);
    return { ...res, pruned: false };
  }
}

/**
 * True once `sync` holds the vault's suites, so a save cannot overwrite vault data this window never
 * loaded. After a timeout it waits up to `waitMs` for the late load, then answers read-only (false).
 */
export async function waitForVaultWrites(
  sync: { hydration: HydrationState; lateLoad: Promise<void> | null },
  waitMs: number
): Promise<boolean> {
  if (sync.hydration === 'timed-out' && sync.lateLoad) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      // Only the wait matters here: finishLate reports a failed late load itself, and the answer below
      // stays read-only (false) unless hydration finished.
      sync.lateLoad.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
  }
  return sync.hydration === 'ok';
}

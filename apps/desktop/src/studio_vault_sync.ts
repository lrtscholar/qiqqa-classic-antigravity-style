// Desktop-vault hydration and save policy, kept free of DOM and Tauri imports so it is unit-testable.
//
// The rule that protects user data: a save may only prune (delete vault suites that are missing from
// this window's storage) after this window has loaded the vault successfully. If the load timed out
// or failed, this window's storage may simply be missing suites that the vault still holds, and a
// pruning save would delete them.

import { applyBundleToStore, collectSuiteEntries, type KeyValueStore, type StudioSuitesBundle } from './studio_vault_core';

export type HydrationState = 'pending' | 'ok' | 'timed-out' | 'failed';

export type VaultSaveResult = { ok: true } | { ok: false; error: string };

export interface VaultSyncDeps {
  store: KeyValueStore;
  /** Loads the vault snapshot; rejects on failure. */
  load: () => Promise<StudioSuitesBundle>;
  /** Saves `entries`; `pruneMissing` deletes vault suites absent from `entries`. */
  save: (entries: Record<string, string>, pruneMissing: boolean) => Promise<VaultSaveResult>;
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

  private deps: VaultSyncDeps;

  constructor(deps: VaultSyncDeps) {
    this.deps = deps;
  }

  /** Pruning saves are allowed only after the vault was loaded into this window. */
  canPrune(): boolean {
    return this.hydration === 'ok';
  }

  /**
   * Loads the vault into the store (vault values win, as at every start). On timeout the load keeps
   * going in the background; if it then succeeds, suites missing here are added (values edited in
   * this window are kept) and pruning is allowed from then on.
   */
  async hydrate(timeoutMs: number): Promise<{ state: HydrationState; written: number }> {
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
      this.lateLoad = load.then((late) => this.finishLate(late));
      return { state: this.hydration, written: 0 };
    }
    return this.finish(first, 'merge-all');
  }

  private finish(outcome: LoadOutcome, mode: 'merge-all' | 'missing-only'): { state: HydrationState; written: number } {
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
    let toApply = entries;
    if (mode === 'missing-only') {
      const here = collectSuiteEntries(this.deps.store);
      toApply = Object.fromEntries(Object.entries(entries).filter(([k]) => !(k in here)));
    }
    const applied = applyBundleToStore(this.deps.store, { entries: toApply }, 'merge');
    if (applied.error) {
      this.hydration = 'failed';
      this.deps.report(
        `Could not copy the desktop vault into this window (${applied.error}). Nothing in the vault will be deleted; free some space and restart the app.`
      );
      return { state: this.hydration, written: 0 };
    }
    this.hydration = 'ok';
    return { state: this.hydration, written: applied.written };
  }

  private finishLate(outcome: LoadOutcome): void {
    const { state, written } = this.finish(outcome, 'missing-only');
    if (state === 'ok' && written > 0) {
      this.deps.inform?.(
        `The desktop vault finished loading and added ${written} suite(s) this window did not have. Reopen them to see the data.`
      );
    }
  }

  /** Saves every syncable entry. Prunes only when the vault was loaded, or when `forcePrune` is set (a full restore). */
  async flush(opts: { forcePrune?: boolean } = {}): Promise<VaultSaveResult & { pruned: boolean }> {
    const prune = opts.forcePrune === true || this.canPrune();
    const res = await this.deps.save(collectSuiteEntries(this.deps.store), prune);
    return { ...res, pruned: prune };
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
      sync.lateLoad.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
  }
  return sync.hydration === 'ok';
}

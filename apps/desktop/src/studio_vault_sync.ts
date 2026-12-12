// Desktop-vault hydration and save policy, kept free of DOM and Tauri imports so it is unit-testable.
//
// The rules that protect user data, while this window has not loaded the vault (load timed out or
// failed), because its storage may hold older values than the vault or lack suites entirely:
// - no save prunes (deletes vault suites missing here);
// - a save sends only the suites changed in this window, never everything it happens to hold;
// - the vault copies any value such a save replaces into suite-backups/overwritten-<ms>.json.
// Once the vault loads (even late) every rule lifts and saves are full snapshots again.

import { localRevisionWrite } from './local_revision_lock';
import { stableHash } from './import_merge_core';
import { CLIP_STACK_KEY } from './clip_stack_store';
import { applyBundleToStore, collectSuiteEntries, type KeyValueStore, type StudioSuitesBundle } from './studio_vault_core';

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

  private async finish(outcome: LoadOutcome, mode: 'merge-all' | 'untouched-only'): Promise<{ state: HydrationState; written: number }> {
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
    if (mode === 'untouched-only') {
      toApply = Object.fromEntries(Object.entries(entries).filter(([k]) => !this.touched.has(k)));
      this.keptOverVault = [...this.touched].filter((k) => k in entries && entries[k] !== this.deps.store.getItem(k));
      if (this.keptOverVault.length > 0) this.backUpNextFullSave = true;
    }
    // The device copy is durable before the debounced desktop save. A second
    // window can start from a snapshot taken before that save reached the vault.
    // Import the first stack under the normal writer. When both versions exist,
    // keep this device's stack and back up any differing vault copy on flush.
    const readClip = () => this.deps.store.getItem(CLIP_STACK_KEY);
    const apply = () => {
      const device = readClip();
      if (CLIP_STACK_KEY in toApply && device !== null && device !== toApply[CLIP_STACK_KEY]) {
        toApply = { ...toApply };
        delete toApply[CLIP_STACK_KEY];
        this.backUpNextFullSave = true;
        this.keptOverVault.push(CLIP_STACK_KEY);
        if (mode === 'merge-all') {
          this.deps.inform?.('Kept the clips saved on this device. The next desktop save will back up the different clipboard in the vault.');
        }
      }
      return applyBundleToStore(this.deps.store, { entries: toApply }, 'merge');
    };
    const applied = CLIP_STACK_KEY in toApply && typeof window !== 'undefined' ?
      await localRevisionWrite({
        name: 'folio-clip-stack', subject: 'the clipboard stack', currentRevision: () => stableHash(readClip()),
      }, apply, { written: 0, removed: 0, error: 'A different window is editing the clipboard. Reopen Folio to try again.' })
      : apply();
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

  private async finishLate(outcome: LoadOutcome): Promise<void> {
    const { state, written } = await this.finish(outcome, 'untouched-only');
    if (state !== 'ok') return;
    if (written > 0) {
      this.deps.inform?.(
        `The desktop vault finished loading and updated ${written} suite(s) you had not changed in this window. Reopen them to see the saved data.`
      );
    }
    if (this.keptOverVault.length > 0) {
      this.deps.inform?.(
        `The desktop vault held a different copy of ${this.keptOverVault.length} suite(s) you changed in this window. Your changes are kept, and the vault's copy is saved as a backup you can restore from Vault & Backup.`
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

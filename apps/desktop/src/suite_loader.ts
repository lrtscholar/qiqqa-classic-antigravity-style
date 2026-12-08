// v1.1.0 code-split loader for the four heavy studio suites. Each suite becomes its own Vite chunk,
// loaded on first open (or prefetched during idle time after first paint), which keeps cold start
// fast and the production build free of >500 kB chunk warnings.

type ShelfMod = typeof import('./shelf3d_and_galaxy');
type CpuMod = typeof import('./cpu_semantic_llm_lab');
type KnowledgeMod = typeof import('./knowledge_productivity_suites');
type OfficeMod = typeof import('./academic_office_and_stats_lab');

export interface SuiteModules {
  shelf3d: ShelfMod;
  cpu: CpuMod;
  knowledge: KnowledgeMod;
  office: OfficeMod;
}

export type SuiteId = keyof SuiteModules;

const importers: { [K in SuiteId]: () => Promise<SuiteModules[K]> } = {
  shelf3d: () => import('./shelf3d_and_galaxy'),
  cpu: () => import('./cpu_semantic_llm_lab'),
  knowledge: () => import('./knowledge_productivity_suites'),
  office: () => import('./academic_office_and_stats_lab'),
};

const SUITE_LABELS: Record<SuiteId, string> = {
  shelf3d: '3D Shelf & Citation Galaxy',
  cpu: 'CPU Semantic AI Lab',
  knowledge: 'Obsidian · Notion · Anki suites',
  office: 'Writer · Calc · Slides · PRISMA lab',
};

const loaded: Partial<SuiteModules> = {};
const pending: Partial<{ [K in SuiteId]: Promise<SuiteModules[K]> }> = {};

export function getLoadedSuite<K extends SuiteId>(id: K): SuiteModules[K] | undefined {
  return loaded[id] as SuiteModules[K] | undefined;
}

export function loadSuite<K extends SuiteId>(id: K): Promise<SuiteModules[K]> {
  const have = loaded[id];
  if (have) return Promise.resolve(have as SuiteModules[K]);
  let p = pending[id] as Promise<SuiteModules[K]> | undefined;
  if (!p) {
    p = (importers[id] as () => Promise<SuiteModules[K]>)().then((mod) => {
      (loaded as Record<SuiteId, unknown>)[id] = mod;
      return mod;
    });
    p.catch(() => {
      delete pending[id];
    });
    (pending as Record<SuiteId, unknown>)[id] = p;
  }
  return p;
}

/** Runs `fn` with the suite module (synchronously when already loaded). */
export function withSuite<K extends SuiteId, R>(id: K, fn: (mod: SuiteModules[K]) => R): Promise<R> {
  const have = getLoadedSuite(id);
  if (have) return Promise.resolve(fn(have));
  return loadSuite(id).then(fn);
}

/**
 * Mounts a suite into `container`. When the chunk is not loaded yet a lightweight placeholder is
 * shown; if the container is re-rendered for another tab meanwhile, the stale mount is skipped.
 */
export function mountSuite<K extends SuiteId>(
  container: HTMLElement,
  id: K,
  mount: (mod: SuiteModules[K]) => void,
  onError?: (err: unknown) => void
) {
  const have = getLoadedSuite(id);
  if (have) {
    mount(have);
    return;
  }
  const token = `${id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  container.dataset.suiteMountToken = token;
  container.innerHTML = `<div class="suite-loading" role="status" aria-live="polite" style="display:flex;align-items:center;justify-content:center;height:100%;min-height:160px;color:var(--q-muted);font-size:13px;">Opening ${SUITE_LABELS[id]}…</div>`;
  loadSuite(id)
    .then((mod) => {
      if (!container.isConnected || container.dataset.suiteMountToken !== token) return;
      delete container.dataset.suiteMountToken;
      container.innerHTML = '';
      mount(mod);
    })
    .catch((err) => {
      if (container.dataset.suiteMountToken === token) {
        container.innerHTML = `<div role="alert" style="padding:16px;">Could not load ${SUITE_LABELS[id]}. ${String(err)}</div>`;
      }
      onError?.(err);
    });
}

/** Warms suite chunks during idle time so the first open feels instant. */
export function prefetchSuitesWhenIdle(ids: SuiteId[] = ['shelf3d', 'knowledge', 'office', 'cpu']) {
  const ric: (cb: () => void) => void =
    (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ??
    ((cb) => window.setTimeout(cb, 1200));
  let i = 0;
  const next = () => {
    const id = ids[i++];
    if (!id) return;
    // Background prefetch only: opening the suite loads it again and reports any failure.
    void loadSuite(id)
      .catch(() => undefined)
      .then(() => ric(next));
  };
  ric(next);
}

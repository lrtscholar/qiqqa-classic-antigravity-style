// v0.7.0 Universal Command, Option, Theme & Paper Finder (`Ctrl+K` / `Cmd+K`)
// Clean-sheet <2ms fzy-style subsequence + word-boundary + MRU scorer making every Qiqqa & Studio
// feature, hidden option, theme, sidebar control, tag, stage, and paper effortlessly discoverable!

import { html, setHtml } from './html_util';
import { cycleDialogFocus } from './ui_modal';
import type { DocRecord } from './bridge';
import { icon, type IconName } from './icons';
import { loadLocalJson, saveLocalJson } from './local_store';


export interface PaletteActionItem {
  id: string;
  category:
    | 'v1.1.0 Studio & Submission'
    | 'Research Suites'
    | 'Quick Navigation'
    | 'Reader & Split Views'
    | 'Research Power Tools'
    | 'Themes & Appearance'
    | 'Sidebars & Layout'
    | 'Library Papers';
  title: string;
  subtitle: string;
  keywords?: string;
  shortcut?: string;
  iconName: IconName;
  onExecute: (ev: { shiftKey: boolean; altKey: boolean }) => void;
}

const MRU_STORAGE_KEY = 'folio_palette_mru_v7';

function loadMruIds(): string[] {
  return loadLocalJson(
    MRU_STORAGE_KEY,
    'recently used commands',
    (v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null),
    () => []
  );
}

function recordMruId(id: string) {
  const prev = loadMruIds().filter((x) => x !== id);
  prev.unshift(id);
  saveLocalJson(MRU_STORAGE_KEY, prev.slice(0, 25), 'the recently used commands');
}

/**
 * Clean-sheet MIT/Apache-2.0 fzy-inspired subsequence + word-boundary scorer.
 */
export function scoreFuzzyCandidate(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = target.toLowerCase();
  const exactIdx = t.indexOf(q);
  if (exactIdx === 0) return 520 - Math.min(40, t.length);
  if (exactIdx > 0) {
    const prevCh = t[exactIdx - 1];
    const boundaryBonus = /[\s\-_/:(@.]/.test(prevCh) ? 75 : 0;
    return 400 + boundaryBonus - Math.min(45, exactIdx);
  }

  // Multi-token AND substring check (all query words appear intact!)
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tk) => t.includes(tk))) {
    const boundaryHits = tokens.filter((tk) => {
      const i = t.indexOf(tk);
      return i === 0 || (i > 0 && /[\s\-_/:(@.]/.test(t[i - 1]));
    }).length;
    return 310 + boundaryHits * 22;
  }

  // Subsequence match for short abbreviations (capped strictly below intact token matches!)
  if (q.includes(' ') || q.length > 12) return 0;
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += 6 + consecutive * 7;
      if (ti === 0 || /[\s\-_/:(@.]/.test(t[ti - 1])) score += 8;
      consecutive++;
      qi++;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? Math.min(95, Math.max(5, score - Math.floor(t.length * 0.15))) : 0;
}

export function openUniversalCommandPalette(opts: {
  actions: PaletteActionItem[];
  docs: DocRecord[];
  onOpenDoc: (docId: string, splitRight: boolean) => void;
  onCiteDoc: (doc: DocRecord) => void;
  onFilterTag: (tag: string) => void;
  initialQuery?: string;
}) {
  const existing = document.getElementById('qiqqa-command-palette-backdrop');
  if (existing) {
    // Use the same close path as Escape so the old key handler is removed.
    existing.dispatchEvent(new Event('folio:close-palette'));
    return;
  }
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const mru = loadMruIds();
  const mruBoost = new Map<string, number>();
  mru.forEach((id, idx) => mruBoost.set(id, Math.max(5, 35 - idx * 2)));

  // Collect unique tags across library for `#tag` quick-filtering
  const allTags = Array.from(new Set(opts.docs.flatMap((d) => [...d.tags, ...d.auto_tags]))).slice(
    0,
    40
  );

  const paperItems: PaletteActionItem[] = opts.docs.map((d) => ({
    id: `doc:${d.id}`,
    category: 'Library Papers',
    title: d.title,
    subtitle: `@${d.citekey} · ${d.authors_display} (${d.year ?? 'n.d.'}) · ${d.venue || d.doc_kind.toUpperCase()}`,
    keywords: `${d.citekey} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`,
    shortcut: 'Enter Open · ⇧Enter Split · ⌥Enter Cite',
    iconName: d.doc_kind.startsWith('epub') ? 'epub' : d.doc_kind === 'vanilla' ? 'vanilla' : 'pdf',
    onExecute: ({ shiftKey, altKey }) => {
      if (altKey) opts.onCiteDoc(d);
      else opts.onOpenDoc(d.id, shiftKey);
    },
  }));

  const tagItems: PaletteActionItem[] = allTags.map((t) => ({
    id: `tag:${t}`,
    category: 'Quick Navigation',
    title: `Filter Library by Tag: #${t}`,
    subtitle: 'Jump to Research Library filtered by this tag',
    keywords: `#${t} tag filter`,
    iconName: 'tag',
    onExecute: () => opts.onFilterTag(t),
  }));

  const allPool = [...opts.actions, ...paperItems, ...tagItems];

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-command-palette-backdrop';
  backdrop.className = 'qiqqa-modal-backdrop';
  backdrop.style.alignItems = 'flex-start';
  backdrop.style.paddingTop = '8vh';

  let query = opts.initialQuery ?? '';
  let activeIdx = 0;
  let currentMatches: PaletteActionItem[] = [];

  setHtml(backdrop, html`
    <div class="q-cmd-palette-win" role="dialog" aria-modal="true" aria-label="Universal Command, Option &amp; Paper Finder">
      <div class="q-cmd-input-row">
        ${icon('search', 17)}
        <input
          id="qcp-input"
          aria-label="Search commands, preferences, themes, papers and tags"
          value="${query}"
          placeholder="Search tools, themes, @papers or #tags"
          role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="qcp-results"
          autocomplete="off"
        />
        <span class="q-cmd-kbd-hint">ESC</span>
      </div>
      <div class="q-cmd-prefix-strip">
        <span class="q-cmd-filter-label">Search in</span>
        <button class="q-cmd-chip" data-qcp-pref="">All</button>
        <button class="q-cmd-chip" data-qcp-pref="@">@ Papers</button>
        <button class="q-cmd-chip" data-qcp-pref="theme ">${icon('palette', 13)} Themes</button>
        <button class="q-cmd-chip" data-qcp-pref="sidebar ">${icon('dock_left', 13)} Sidebars</button>
        <button class="q-cmd-chip" data-qcp-pref="split ">${icon('split', 13)} Splits</button>
        <button class="q-cmd-chip" data-qcp-pref="#"># Tags</button>
      </div>
      <div class="q-cmd-results" id="qcp-results" role="listbox" aria-label="Search results"></div>
      <div class="q-cmd-footer">
        <span class="q-cmd-keylist">
          <span><kbd>↑↓</kbd> Move</span><span><kbd>Enter</kbd> Open</span>
          <span><kbd>Shift+Enter</kbd> Split paper</span><span><kbd>Alt+Enter</kbd> Cite</span>
        </span>
        <span id="qcp-count" role="status"></span>
      </div>
    </div>
  `);

  const inputEl = backdrop.querySelector<HTMLInputElement>('#qcp-input')!;
  const resultsEl = backdrop.querySelector<HTMLElement>('#qcp-results')!;
  const countEl = backdrop.querySelector<HTMLElement>('#qcp-count')!;

  const computeMatches = () => {
    const raw = query.trim();
    let pool = allPool;
    let cleanQ = raw;
    if (raw.startsWith('@')) {
      pool = paperItems;
      cleanQ = raw.slice(1).trim();
    } else if (raw.startsWith('#')) {
      pool = tagItems;
      cleanQ = raw.slice(1).trim();
    } else if (raw.startsWith('>')) {
      pool = opts.actions;
      cleanQ = raw.slice(1).trim();
    }

    if (!cleanQ) {
      currentMatches = [...pool]
        .sort((a, b) => (mruBoost.get(b.id) ?? 0) - (mruBoost.get(a.id) ?? 0))
        .slice(0, 32);
    } else {
      currentMatches = rank(pool, cleanQ);
      // "Open Citation Galaxy" should find "Citation Galaxy & Litmaps" even if the title has no "Open".
      const withoutVerb = cleanQ.replace(/^(open|show|go to|launch)\s+/i, '');
      if (currentMatches.length === 0 && withoutVerb !== cleanQ && withoutVerb) currentMatches = rank(pool, withoutVerb);
    }
    if (activeIdx >= currentMatches.length) activeIdx = 0;
  };

  function rank(pool: typeof allPool, cleanQ: string) {
    return pool
      .map((item) => {
        const sTitle = scoreFuzzyCandidate(cleanQ, item.title) * 1.4;
        const sFull = scoreFuzzyCandidate(
          cleanQ,
          `${item.title} ${item.category} ${item.subtitle} ${item.keywords ?? ''}`
        );
        const best = Math.max(sTitle, sFull);
        const total = best > 0 ? best + (mruBoost.get(item.id) ?? 0) * 0.4 : 0;
        return { item, total };
      })
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 35)
      .map((x) => x.item);
  }

  const paintResults = () => {
    computeMatches();
    const n = currentMatches.length;
    countEl.textContent = `${n} ${n === 1 ? 'result' : 'results'}`;
    const prefix = query.trimStart().toLowerCase();
    const chips = Array.from(backdrop.querySelectorAll<HTMLButtonElement>('[data-qcp-pref]'));
    const active = chips.find(chip => chip.dataset.qcpPref && prefix.startsWith(chip.dataset.qcpPref));
    for (const chip of chips) {
      chip.setAttribute('aria-pressed', String(active ? chip === active : !chip.dataset.qcpPref));
    }
    if (currentMatches.length === 0) {
      inputEl.removeAttribute('aria-activedescendant');
      setHtml(resultsEl, html`<div role="option" aria-disabled="true" aria-selected="false" class="is-7016800">No matching commands, preferences, or papers for "${query}".</div>`);
      return;
    }

    setHtml(resultsEl, html`${currentMatches.map((it, idx) => html`
      <button
        class="q-cmd-row ${idx === activeIdx ? 'active' : ''}"
        data-qcp-idx="${idx}" id="qcp-row-${idx}" role="option" tabindex="-1"
        aria-selected="${String(idx === activeIdx)}"
        data-qcp-id="${it.id}"
      >
        <span class="q-cmd-row-icon">${icon(it.iconName, 16)}</span>
        <span class="q-cmd-row-main">
          <span class="q-cmd-row-title">${it.title}</span>
          <span class="q-cmd-row-sub">${it.category} · ${it.subtitle}</span>
        </span>
        ${it.shortcut ? html`<span class="q-cmd-row-kbd">${it.shortcut}</span>` : ''}
      </button>
    `)}`);

    resultsEl.querySelectorAll<HTMLButtonElement>('[data-qcp-idx]').forEach((btn) => {
      // Filtering and arrow keys rebuild the rows underneath a stationary
      // pointer. Only deliberate movement can change the keyboard choice.
      btn.addEventListener('pointermove', (ev) => {
        const index = Number(btn.dataset.qcpIdx);
        if (ev.pointerType === 'touch' || (!ev.movementX && !ev.movementY) || activeIdx === index) return;
        activeIdx = index;
        inputEl.setAttribute('aria-activedescendant', btn.id);
        resultsEl.querySelectorAll('.q-cmd-row').forEach((el, i) => {
          el.classList.toggle('active', i === activeIdx);
          el.setAttribute('aria-selected', String(i === activeIdx));
        });
      });
      btn.addEventListener('click', (ev) => {
        const chosen = currentMatches[Number(btn.dataset.qcpIdx)];
        if (!chosen) return;
        recordMruId(chosen.id);
        closePalette();
        chosen.onExecute({ shiftKey: ev.shiftKey, altKey: ev.altKey });
      });
    });

    const activeRow = resultsEl.querySelector<HTMLElement>(`[data-qcp-idx="${activeIdx}"]`);
    if (activeRow) inputEl.setAttribute('aria-activedescendant', activeRow.id);
    activeRow?.scrollIntoView({ block: 'nearest' });
  };

  const closePalette = () => {
    window.removeEventListener('keydown', onEscCapture, true);
    backdrop.remove();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  backdrop.addEventListener('folio:close-palette', closePalette, { once: true });
  const onEscCapture = (ev: KeyboardEvent) => {
    if (document.getElementById('cs-picker')) return;
    cycleDialogFocus(backdrop, ev);
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closePalette();
    }
  };
  window.addEventListener('keydown', onEscCapture, true);

  inputEl.addEventListener('input', () => {
    query = inputEl.value;
    activeIdx = 0;
    paintResults();
  });

  inputEl.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closePalette();
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (currentMatches.length > 0) {
        activeIdx = (activeIdx + 1) % currentMatches.length;
        paintResults();
      }
      return;
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (currentMatches.length > 0) {
        activeIdx = (activeIdx - 1 + currentMatches.length) % currentMatches.length;
        paintResults();
      }
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const chosen = currentMatches[activeIdx];
      if (!chosen) return;
      recordMruId(chosen.id);
      closePalette();
      chosen.onExecute({ shiftKey: ev.shiftKey, altKey: ev.altKey });
    }
  });

  backdrop.querySelectorAll<HTMLButtonElement>('[data-qcp-pref]').forEach((chip) =>
    chip.addEventListener('click', () => {
      query = chip.dataset.qcpPref ?? '';
      inputEl.value = query;
      activeIdx = 0;
      paintResults();
      inputEl.focus();
    })
  );

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closePalette();
  });

  document.body.appendChild(backdrop);
  paintResults();
  inputEl.focus();
  inputEl.setSelectionRange(query.length, query.length);
}

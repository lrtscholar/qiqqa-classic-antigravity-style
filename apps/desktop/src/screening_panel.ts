// Title/abstract screening card for the Review tab: Include / Maybe / Exclude with reasons,
// undo, Rayyan-style keyboard keys, and the Maybe pile to revisit.
import type { ScreeningDoc } from './bridge';
import { html, type SafeHtml } from './html_util';
import { SCREENING_REASONS, screeningKeyAction, summarizeScreening, type ScreeningDecision } from './screening_core';

export function renderScreeningCard(nextDoc: ScreeningDoc, canUndo: boolean): SafeHtml {
  return html`
    <div class="srs-card-box" id="screening-card" tabindex="0" data-screening-keys aria-label="Screening card. Keys work while it has focus: I include, M maybe, E exclude, 1 to 9 exclude with a reason, U undo.">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <span class="kind-chip kind-pdf">ELAS PRIORITY SCORE: ${(nextDoc.score * 100).toFixed(0)}%</span>
        <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">${nextDoc.venue} (${nextDoc.year || 'n.d.'})</span>
      </div>
      <h2 style="font-family:var(--font-serif);margin:0 0 6px;">${nextDoc.title}</h2>
      <div style="font-size:12px;color:var(--ink-muted);margin-bottom:12px;">${nextDoc.authors}</div>
      <p style="font-family:var(--font-serif);font-size:15px;line-height:1.65;">${nextDoc.abstract_text || 'No abstract extracted yet — inspect full PDF or enrich by DOI.'}</p>
      <div style="display:flex;gap:10px;margin-top:18px;">
        <button class="btn btn-primary" id="btn-screen-inc" style="flex:1;justify-content:center;padding:10px;" aria-keyshortcuts="I">✓ Include <kbd>I</kbd></button>
        <button class="btn" id="btn-screen-maybe" style="flex:1;justify-content:center;padding:10px;" aria-keyshortcuts="M">? Maybe <kbd>M</kbd></button>
        <button class="btn" id="btn-screen-exc" style="flex:1;justify-content:center;padding:10px;" aria-keyshortcuts="E">✕ Exclude <kbd>E</kbd></button>
      </div>
      <details style="margin-top:10px;">
        <summary style="cursor:pointer;font-size:12px;color:var(--ink-secondary);">Exclude with a reason (keys 1–9)</summary>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
          ${SCREENING_REASONS.map(
            (r, i) => html`<button class="btn" data-screen-reason="${r}" aria-keyshortcuts="${i + 1}"><kbd>${i + 1}</kbd> ${r}</button>`
          )}
        </div>
        <div style="display:flex;gap:6px;margin-top:6px;">
          <input class="select-ctrl" id="screen-reason-custom" style="flex:1;" placeholder="Other reason…" aria-label="Other exclusion reason" />
          <button class="btn" id="btn-screen-exc-custom">Exclude with this reason</button>
        </div>
      </details>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">
        <span>Keys: I include · M maybe · E exclude · 1–9 reason · U undo</span>
        <button class="btn" id="btn-screen-undo" ${canUndo ? '' : 'disabled'} aria-keyshortcuts="U">Undo last</button>
      </div>
    </div>`;
}

export function renderScreeningSidebar(pool: ScreeningDoc[]): SafeHtml {
  const t = summarizeScreening(pool);
  const maybes = pool.filter((d) => d.decision === 2);
  return html`
    <div class="inspector-section">
      <h4>Decisions</h4>
      <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
        Included ${t.included} · Maybe ${t.maybe} · Excluded ${t.excluded} · Left ${t.unscreened}
      </div>
      ${
        t.reasons.length
          ? html`<ul style="margin:6px 0 0 16px;padding:0;font-size:12px;">${t.reasons.map((r) => html`<li>${r.reason}: ${r.count}</li>`)}</ul>`
          : ''
      }
    </div>
    ${
      maybes.length
        ? html`<div class="inspector-section">
      <h4>Maybe pile (${maybes.length})</h4>
      ${maybes.slice(0, 20).map(
        (m) => html`<div style="padding:6px 0;border-bottom:1px solid var(--border-hairline);font-size:12px;">
          <div title="${m.title}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${m.title}</div>
          <div style="display:flex;gap:4px;margin-top:4px;">
            <button class="btn" data-maybe-doc="${m.id}" data-maybe-dec="1">Include</button>
            <button class="btn" data-maybe-doc="${m.id}" data-maybe-dec="-1">Exclude</button>
          </div>
        </div>`
      )}
    </div>`
        : ''
    }`;
}

export interface ScreeningWiring {
  nextDoc: ScreeningDoc | null;
  pool: ScreeningDoc[];
  decide: (doc: ScreeningDoc, decision: ScreeningDecision, reason: string) => Promise<void>;
  undo: () => Promise<void>;
}

/** Wires the card's buttons. Call after each render. */
export function wireScreeningCard(root: ParentNode, w: ScreeningWiring): void {
  const { nextDoc } = w;
  // Keep keyboard screening going across re-renders, and start it when nothing else has focus.
  const card = root.querySelector<HTMLElement>('#screening-card');
  if (card && (keysArmed || document.activeElement === document.body || !document.activeElement)) card.focus({ preventScroll: true });
  if (nextDoc) {
    root.querySelector('#btn-screen-inc')?.addEventListener('click', () => void w.decide(nextDoc, 1, ''));
    root.querySelector('#btn-screen-maybe')?.addEventListener('click', () => void w.decide(nextDoc, 2, ''));
    root.querySelector('#btn-screen-exc')?.addEventListener('click', () => void w.decide(nextDoc, -1, ''));
    root.querySelectorAll<HTMLButtonElement>('[data-screen-reason]').forEach((b) =>
      b.addEventListener('click', () => void w.decide(nextDoc, -1, b.dataset.screenReason ?? ''))
    );
    root.querySelector('#btn-screen-exc-custom')?.addEventListener('click', () => {
      const r = (root.querySelector<HTMLInputElement>('#screen-reason-custom')?.value ?? '').trim();
      void w.decide(nextDoc, -1, r);
    });
  }
  root.querySelector('#btn-screen-undo')?.addEventListener('click', () => void w.undo());
  root.querySelectorAll<HTMLButtonElement>('[data-maybe-doc]').forEach((b) =>
    b.addEventListener('click', () => {
      const doc = w.pool.find((d) => d.id === b.dataset.maybeDoc);
      if (doc) void w.decide(doc, Number(b.dataset.maybeDec) === 1 ? 1 : -1, '');
    })
  );
}

let keysInstalled = false;
/** True while the user is working in the screening card (focus last went there, not elsewhere). */
let keysArmed = false;
let currentWiring: (() => ScreeningWiring | null) | null = null;

/** Installs the screening keys once; `get` returns the live wiring while screening is on screen. */
export function installScreeningKeys(get: () => ScreeningWiring | null): void {
  currentWiring = get;
  if (keysInstalled) return;
  keysInstalled = true;
  document.addEventListener('focusin', (e) => {
    keysArmed = !!(e.target as HTMLElement | null)?.closest?.('[data-screening-keys]');
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    // Only keys pressed inside the screening card count, so editors with their own keys (Vim mode,
    // the reader) never trigger a decision.
    if (!t?.closest?.('[data-screening-keys]')) return;
    const w = currentWiring?.();
    if (!w) return;
    const act = screeningKeyAction(e.key);
    if (!act) return;
    e.preventDefault();
    if (act.kind === 'undo') void w.undo();
    else if (w.nextDoc) void w.decide(w.nextDoc, act.decision, act.reason ?? '');
  });
}

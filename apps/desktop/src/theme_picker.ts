// Theme Gallery picker: every theme grouped by family, with live previews, search and a light/dark filter.
// Used by the Quick Appearance drawer and the Configuration screen. Filtering hides cards in place, so the
// search box keeps focus while typing.

import { harmonizePaletteContrast } from './a11y_contrast';
import { html, type SafeHtml } from './html_util';
import { ALL_THEMES, themeGroups } from './theme_gallery';
import type { ThemeId, ThemePaletteTokens } from './theme_palettes';

export type ThemeSchemeFilter = 'all' | 'light' | 'dark';

/** Radius used in the preview's mini button, so each card hints at its skin's shape. */
const PREVIEW_RADIUS: Record<string, string> = {
  sketch: '12px 3px 10px 4px',
  sticker: '8px',
  soft: '7px',
  capsule: '999px',
  gloss: '999px',
  clay: '8px',
  neumorph: '6px',
  modern: '4px',
  glass: '5px',
  luna: '3px',
  scifi: '0 5px 0 5px',
};

function themeLabel(t: ThemePaletteTokens): string {
  return t.name.replace(/^\d+\.\s*/, '');
}

function searchText(t: ThemePaletteTokens): string {
  return [themeLabel(t), t.category, t.blurb, t.inspiredBy, t.skin, t.scheme].join(' ').toLowerCase();
}

function previewHtml(raw: ThemePaletteTokens): SafeHtml {
  const t = harmonizePaletteContrast(raw);
  const fill = raw.llMarker ?? raw.link;
  const radius = PREVIEW_RADIUS[raw.skin ?? ''] ?? (raw.looseleafStyle ? '5px 9px 4px 8px' : '0');
  const shadow = raw.skin === 'brutal' || raw.skin === 'pixel' ? `2px 2px 0 ${t.text}` : 'none';
  return html`<span class="q-tg-preview" aria-hidden="true" style="border-color:${t.veryverydark};font-family:${raw.fontStack ?? 'inherit'};">
    <span style="background:${t.base};"><em style="background:${t.text};"></em><em style="background:${t.muted};"></em></span>
    <span style="background:${t.surface};color:${t.text};"><b>Aa</b><i style="background:${fill};border-color:${t.text};border-radius:${radius};box-shadow:${shadow};"></i></span>
  </span>`;
}

/** Markup for the whole gallery. `dataAttr` names the click hook (e.g. "qad-theme" → data-qad-theme). */
export function renderThemeGallery(opts: {
  activeId: ThemeId;
  dataAttr: string;
  query?: string;
  scheme?: ThemeSchemeFilter;
  openGroups?: Set<string>;
}): SafeHtml {
  const groups = themeGroups();
  const activeGroup = ALL_THEMES.find((t) => t.id === opts.activeId)?.category;
  const scheme = opts.scheme ?? 'all';
  return html`<div class="q-tg" data-tg-root>
    <div class="q-tg-tools">
      <input type="search" data-tg-search aria-label="Search themes by name, style or source" placeholder="Search ${ALL_THEMES.length} themes: paper, retro, clay, dark…" value="${opts.query ?? ''}" />
      ${(['all', 'light', 'dark'] as const).map(
        (s) =>
          html`<button type="button" class="aug-small-btn ${scheme === s ? 'primary' : ''}" data-tg-scheme="${s}" aria-pressed="${scheme === s}">${s === 'all' ? 'All' : s === 'light' ? 'Light' : 'Dark'}</button>`
      )}
      <span class="q-tg-count" data-tg-count aria-live="polite"></span>
    </div>
    ${groups.map(
      (g) => html`<details class="q-tg-group" data-tg-group="${g.label}" ${g.label === activeGroup || opts.openGroups?.has(g.label) ? 'open' : ''}>
        <summary>${g.label.replace(/\s*\(\d+\)$/, '')} <span data-tg-group-count>(${g.themes.length})</span></summary>
        <div class="q-tg-grid">
          ${g.themes.map(
            (t) => html`<button type="button" class="q-theme-card-btn q-tg-card ${opts.activeId === t.id ? 'active' : ''}"
              data-${opts.dataAttr}="${t.id}" data-tg-text="${searchText(t)}" data-tg-scheme-of="${t.scheme}"
              aria-pressed="${opts.activeId === t.id}"
              title="${themeLabel(t)}${t.inspiredBy ? ` · inspired by ${t.inspiredBy}` : ''}">
              ${previewHtml(t)}
              <span class="q-theme-card-lbl">${themeLabel(t)}</span>
              ${t.blurb ? html`<span class="q-tg-blurb">${t.blurb}</span>` : ''}
            </button>`
          )}
        </div>
      </details>`
    )}
  </div>`;
}

/** Applies the search text and scheme filter to rendered cards and updates the counts. */
export function applyThemeGalleryFilter(root: ParentNode, query: string, scheme: ThemeSchemeFilter): void {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  let shown = 0;
  root.querySelectorAll<HTMLElement>('[data-tg-group]').forEach((group) => {
    let inGroup = 0;
    group.querySelectorAll<HTMLElement>('[data-tg-text]').forEach((card) => {
      const text = card.dataset.tgText ?? '';
      const ok = words.every((w) => text.includes(w)) && (scheme === 'all' || card.dataset.tgSchemeOf === scheme);
      card.hidden = !ok;
      if (ok) inGroup++;
    });
    group.hidden = inGroup === 0;
    const count = group.querySelector('[data-tg-group-count]');
    if (count) count.textContent = `(${inGroup})`;
    if (words.length && inGroup > 0) (group as HTMLDetailsElement).open = true;
    shown += inGroup;
  });
  const total = root.querySelector('[data-tg-count]');
  if (total) total.textContent = `${shown} of ${ALL_THEMES.length} themes`;
}

/**
 * Wires search, scheme buttons and group open state. `state` persists across re-renders of the host
 * (the drawer re-renders after each change), and `onPick` receives the chosen theme id.
 */
export function bindThemeGallery(
  root: ParentNode,
  dataAttr: string,
  state: { query: string; scheme: ThemeSchemeFilter; openGroups: Set<string> },
  onPick: (id: ThemeId) => void
): void {
  const gallery = root.querySelector<HTMLElement>('[data-tg-root]');
  if (!gallery) return;
  const refresh = () => applyThemeGalleryFilter(gallery, state.query, state.scheme);
  gallery.querySelector<HTMLInputElement>('[data-tg-search]')?.addEventListener('input', (e) => {
    state.query = (e.target as HTMLInputElement).value;
    refresh();
  });
  gallery.querySelectorAll<HTMLButtonElement>('[data-tg-scheme]').forEach((b) =>
    b.addEventListener('click', () => {
      state.scheme = b.dataset.tgScheme as ThemeSchemeFilter;
      gallery.querySelectorAll<HTMLButtonElement>('[data-tg-scheme]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('primary', on);
        x.setAttribute('aria-pressed', String(on));
      });
      refresh();
    })
  );
  gallery.querySelectorAll<HTMLDetailsElement>('[data-tg-group]').forEach((d) =>
    d.addEventListener('toggle', () => {
      const label = d.dataset.tgGroup ?? '';
      if (d.open) state.openGroups.add(label);
      else state.openGroups.delete(label);
    })
  );
  const attr = `data-${dataAttr}`;
  gallery.querySelectorAll<HTMLButtonElement>(`[${attr}]`).forEach((b) =>
    b.addEventListener('click', () => onPick(b.getAttribute(attr) as ThemeId))
  );
  refresh();
}

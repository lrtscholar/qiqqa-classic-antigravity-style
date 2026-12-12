// "Edit item" dialog: item type picker with the type's own fields, creator rows (role, family and
// given name or one-field name, move up/down, remove, add), full date and the extra fields.
// Fields the chosen type does not show but that hold a value are listed under "Other fields", so
// changing the type never hides data.

import type { DocRecord } from './bridge';
import {
  CREATOR_ROLES,
  DATE_FIELDS,
  ITEM_FIELDS,
  ITEM_TYPES,
  creatorsOf,
  fieldText,
  formatItemDate,
  itemTypeDef,
  setCreators,
  withField,
  withItemType,
  type Creator,
  type CreatorRole,
  type CslItem,
} from './csl_item';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';

const label = (k: string) => ITEM_FIELDS[k] ?? DATE_FIELDS[k] ?? k;

/** Fields shown under "Other fields": stored values the type does not list. */
export function otherFieldKeys(item: CslItem): string[] {
  const shown = new Set(itemTypeDef(item.type).fields);
  return [...Object.keys(ITEM_FIELDS), ...Object.keys(DATE_FIELDS)].filter((k) => !shown.has(k) && fieldText(item, k));
}

/** Moves a creator one place up (-1) or down (+1). */
export function moveCreator(list: Creator[], index: number, delta: -1 | 1): Creator[] {
  const j = index + delta;
  if (index < 0 || index >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[index], next[j]] = [next[j], next[index]];
  return next;
}

export function openItemEditor(doc: DocRecord, start: CslItem, onSave: (item: CslItem) => Promise<boolean>) {
  let item: CslItem = { ...start };
  let creators: Creator[] = creatorsOf(start);
  let formError = '';
  openStudioModal({
    id: 'lm-item-editor',
    title: `Edit item: ${doc.title.slice(0, 60)}`,
    width: '760px',
    render: (body, handle) => {
      const def = itemTypeDef(item.type);
      const fieldRow = (k: string) => {
        const isDate = k in DATE_FIELDS;
        const v = isDate ? formatItemDate(item[k] as CslItem['issued']) : fieldText(item, k);
        const multi = k === 'note' || k === 'abstract';
        return html`<label class="lm-ed-field">
          <span class="lm-ed-label">${label(k)}</span>
          ${multi
            ? html`<textarea class="lm-ed-input" rows="3" data-ed-field="${k}">${v}</textarea>`
            : html`<input type="text" class="lm-ed-input" data-ed-field="${k}" value="${v}" ${isDate ? html`placeholder="YYYY-MM-DD, YYYY-MM, YYYY, 2019/2020 or 1850~"` : ''} />`}
        </label>`;
      };
      const others = otherFieldKeys(item);
      setHtml(body, html`
        <form class="lm-ed" id="lm-ed-form">
          <label class="lm-ed-field"><span class="lm-ed-label">Item type</span>
            <select class="lm-ed-input" id="lm-ed-type">
              ${ITEM_TYPES.map((t) => html`<option value="${t.id}" ${t.id === def.id ? 'selected' : ''}>${t.label}</option>`)}
            </select>
          </label>
          ${fieldRow('title')}
          <fieldset class="lm-ed-creators">
            <legend>Creators</legend>
            ${creators.length === 0 ? html`<p class="lm-muted">No creators yet.</p>` : ''}
            ${creators.map((c, i) => {
              const one = Boolean(c.literal) || (c as Creator & { oneField?: boolean }).oneField;
              return html`<div class="lm-ed-creator" data-cr="${i}">
                <select class="lm-ed-role" data-cr-role="${i}" aria-label="Role of creator ${i + 1}">
                  ${CREATOR_ROLES.map((r) => html`<option value="${r.id}" ${r.id === c.role ? 'selected' : ''}>${r.label}</option>`)}
                </select>
                ${one
                  ? html`<input type="text" class="lm-ed-name lm-ed-wide" data-cr-literal="${i}" value="${c.literal ?? ''}" aria-label="Name (one field) of creator ${i + 1}" placeholder="Name (organisation or one-field name)" />`
                  : html`<input type="text" class="lm-ed-name" data-cr-family="${i}" value="${c.family}" aria-label="Last name of creator ${i + 1}" placeholder="Last name" />
                    <input type="text" class="lm-ed-name" data-cr-given="${i}" value="${c.given}" aria-label="First name of creator ${i + 1}" placeholder="First name" />`}
                <button type="button" class="aug-small-btn lm-ed-icon" data-cr-mode="${i}" title="${one ? 'Switch to two fields' : 'Switch to one field'}" aria-label="${one ? 'Switch to two fields' : 'Switch to one field'}">${one ? '⇆ 2' : '⇆ 1'}</button>
                <button type="button" class="aug-small-btn lm-ed-icon" data-cr-up="${i}" aria-label="Move creator ${i + 1} up" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="aug-small-btn lm-ed-icon" data-cr-down="${i}" aria-label="Move creator ${i + 1} down" ${i === creators.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" class="aug-small-btn lm-ed-icon" data-cr-del="${i}" aria-label="Remove creator ${i + 1}">✕</button>
              </div>`;
            })}
            <button type="button" class="aug-small-btn" id="lm-ed-add-creator">+ Add creator</button>
          </fieldset>
          <div class="lm-ed-grid">
            ${def.fields.filter((k) => k !== 'title' && k !== 'note').map(fieldRow)}
          </div>
          ${others.length
            ? html`<details class="lm-ed-other" open><summary>Other fields (${others.length}, not used by ${def.label.toLowerCase()})</summary>
                <div class="lm-ed-grid">${others.map(fieldRow)}</div></details>`
            : ''}
          ${fieldRow('note')}
          ${formError ? html`<p class="lm-error" role="alert">${formError}</p>` : ''}
          <div class="lm-actions">
            <button type="button" class="aug-small-btn" id="lm-ed-cancel">Cancel</button>
            <button type="submit" class="aug-small-btn primary">Save</button>
          </div>
        </form>`);
      const readInputs = () => {
        body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-ed-field]').forEach((el) => {
          item = withField(item, el.dataset.edField!, el.value);
        });
        creators = creators.map((c, i) => {
          const role = (body.querySelector<HTMLSelectElement>(`[data-cr-role="${i}"]`)?.value ?? c.role) as CreatorRole;
          const lit = body.querySelector<HTMLInputElement>(`[data-cr-literal="${i}"]`);
          if (lit) return { family: '', given: '', literal: lit.value, role, oneField: true } as Creator;
          return {
            family: body.querySelector<HTMLInputElement>(`[data-cr-family="${i}"]`)?.value ?? c.family,
            given: body.querySelector<HTMLInputElement>(`[data-cr-given="${i}"]`)?.value ?? c.given,
            role,
          };
        });
      };
      body.querySelector<HTMLSelectElement>('#lm-ed-type')!.addEventListener('change', (e) => {
        readInputs();
        item = withItemType(item, (e.target as HTMLSelectElement).value);
        handle.rerender();
      });
      body.querySelector('#lm-ed-add-creator')!.addEventListener('click', () => {
        readInputs();
        creators = [...creators, { family: '', given: '', role: 'author' }];
        handle.rerender();
        body.querySelector<HTMLInputElement>(`[data-cr-family="${creators.length - 1}"]`)?.focus();
      });
      const onIdx = (attr: string, fn: (i: number) => void) =>
        body.querySelectorAll<HTMLButtonElement>(`[${attr}]`).forEach((b) =>
          b.addEventListener('click', () => {
            readInputs();
            fn(Number(b.getAttribute(attr)));
            handle.rerender();
          })
        );
      onIdx('data-cr-up', (i) => (creators = moveCreator(creators, i, -1)));
      onIdx('data-cr-down', (i) => (creators = moveCreator(creators, i, 1)));
      onIdx('data-cr-del', (i) => (creators = creators.filter((_, j) => j !== i)));
      onIdx('data-cr-mode', (i) => {
        const c = creators[i];
        const one = Boolean(c.literal) || (c as Creator & { oneField?: boolean }).oneField;
        creators[i] = one
          ? (() => {
              const parts = (c.literal ?? '').trim().split(/\s+/);
              return { family: parts.length > 1 ? parts[parts.length - 1] : parts[0] ?? '', given: parts.slice(0, -1).join(' '), role: c.role };
            })()
          : ({ family: '', given: '', literal: [c.given, c.family].filter(Boolean).join(' '), role: c.role, oneField: true } as Creator);
      });
      body.querySelector('#lm-ed-cancel')!.addEventListener('click', () => handle.close());
      body.querySelector('#lm-ed-form')!.addEventListener('submit', async (e) => {
        e.preventDefault();
        readInputs();
        if (!fieldText(item, 'title').trim()) {
          formError = 'The item needs a title.';
          handle.rerender();
          return;
        }
        formError = '';
        const clean = creators.map(({ family, given, literal, role }) => ({ family, given, literal, role }));
        const saved = await onSave(setCreators(item, clean));
        if (saved) handle.close();
      });
    },
  });
}

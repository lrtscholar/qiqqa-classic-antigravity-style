// Typed note properties (Obsidian "Properties" view): user-defined frontmatter keys typed as
// text, list, number, checkbox or date, edited in a grid, written to YAML and queryable from
// Dataview. The built-in keys (title, status, citekey, tags, aliases) keep their own controls.
import type { VaultNote, VaultPropType, VaultPropValue } from './knowledge_types';
import { escapeHtml } from './knowledge_util';

export const RESERVED_PROP_KEYS = new Set(['title', 'status', 'citekey', 'tags', 'aliases']);
export const PROP_TYPES: { type: VaultPropType; label: string }[] = [
  { type: 'text', label: 'Text' },
  { type: 'list', label: 'List' },
  { type: 'number', label: 'Number' },
  { type: 'checkbox', label: 'Checkbox' },
  { type: 'date', label: 'Date' },
];

/** A YAML-safe key: letters, digits, _ and -, starting with a letter. */
export function cleanPropKey(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .replace(/^[^A-Za-z]+/, '');
}

export function propTypeOf(note: VaultNote, key: string): VaultPropType {
  const t = note.frontmatter.propTypes?.[key];
  if (t) return t;
  const v = note.frontmatter.props?.[key];
  if (Array.isArray(v)) return 'list';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'checkbox';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return 'date';
  return 'text';
}

/** Converts a value to `type`, keeping what can be kept (Obsidian does the same on a type change). */
export function coercePropValue(value: VaultPropValue | undefined, type: VaultPropType): VaultPropValue {
  const asText = Array.isArray(value) ? value.join(', ') : value === undefined ? '' : String(value);
  switch (type) {
    case 'list':
      return Array.isArray(value) ? value : asText.split(',').map((s) => s.trim()).filter(Boolean);
    case 'number': {
      const n = typeof value === 'number' ? value : parseFloat(asText);
      return Number.isFinite(n) ? n : 0;
    }
    case 'checkbox':
      return typeof value === 'boolean' ? value : /^(true|yes|1|x)$/i.test(asText.trim());
    case 'date':
      return /^\d{4}-\d{2}-\d{2}/.test(asText) ? asText.slice(0, 10) : '';
    default:
      return asText;
  }
}

/** Adds a property; returns an error message instead when the key is unusable. */
export function addNoteProp(note: VaultNote, rawKey: string, type: VaultPropType): string | null {
  const key = cleanPropKey(rawKey);
  if (!key) return 'Property names start with a letter and use letters, digits, - or _.';
  if (RESERVED_PROP_KEYS.has(key.toLowerCase())) return `"${key}" is a built-in property; edit it above.`;
  const props = (note.frontmatter.props ??= {});
  if (Object.keys(props).some((k) => k.toLowerCase() === key.toLowerCase())) return `"${key}" already exists on this note.`;
  props[key] = coercePropValue(undefined, type);
  (note.frontmatter.propTypes ??= {})[key] = type;
  return null;
}

export function setNotePropType(note: VaultNote, key: string, type: VaultPropType): void {
  const props = (note.frontmatter.props ??= {});
  props[key] = coercePropValue(props[key], type);
  (note.frontmatter.propTypes ??= {})[key] = type;
}

export function removeNoteProp(note: VaultNote, key: string): void {
  if (note.frontmatter.props) delete note.frontmatter.props[key];
  if (note.frontmatter.propTypes) delete note.frontmatter.propTypes[key];
}

function yamlScalar(v: string | number | boolean): string {
  if (typeof v !== 'string') return String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** YAML lines for the custom properties, in order. */
export function customPropsYaml(note: VaultNote): string {
  const props = note.frontmatter.props ?? {};
  return Object.entries(props)
    .map(([k, v]) => (Array.isArray(v) ? `${k}: [${v.map((x) => yamlScalar(x)).join(', ')}]` : `${k}: ${yamlScalar(v)}`))
    .join('\n');
}

/** Reads one YAML `key: value` line into a typed custom property (unknown keys only). */
export function readYamlPropLine(note: VaultNote, key: string, rawVal: string): void {
  const v = rawVal.trim();
  let value: VaultPropValue;
  let type: VaultPropType;
  if (/^\[.*\]$/.test(v)) {
    value = v
      .slice(1, -1)
      .split(',')
      .map((x) => x.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').replace(/\\(["\\])/g, '$1'))
      .filter(Boolean);
    type = 'list';
  } else if (/^(true|false)$/i.test(v)) {
    value = v.toLowerCase() === 'true';
    type = 'checkbox';
  } else if (/^-?\d+(\.\d+)?$/.test(v)) {
    value = parseFloat(v);
    type = 'number';
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    value = v;
    type = 'date';
  } else {
    value = /^".*"$/.test(v) ? v.slice(1, -1).replace(/\\(["\\])/g, '$1') : v.replace(/^'(.*)'$/, '$1');
    type = 'text';
  }
  (note.frontmatter.props ??= {})[key] = value;
  (note.frontmatter.propTypes ??= {})[key] = note.frontmatter.propTypes?.[key] ?? type;
}

/** The Properties grid under the built-in frontmatter controls. */
export function renderNotePropsGridHtml(note: VaultNote): string {
  const props = note.frontmatter.props ?? {};
  const rows = Object.keys(props).map((key) => {
    const type = propTypeOf(note, key);
    const v = props[key];
    const k = escapeHtml(key);
    let editor: string;
    if (type === 'checkbox') {
      editor = `<label class="q-chk-hit"><input type="checkbox" data-obs-prop-val="${k}" aria-label="${k}" ${v === true ? 'checked' : ''} /></label>`;
    } else if (type === 'date') {
      editor = `<input type="date" class="fks-input" data-obs-prop-val="${k}" aria-label="${k}" value="${escapeHtml(String(v ?? ''))}" />`;
    } else if (type === 'number') {
      editor = `<input type="number" step="any" class="fks-input" data-obs-prop-val="${k}" aria-label="${k}" value="${escapeHtml(String(v ?? 0))}" />`;
    } else {
      const text = Array.isArray(v) ? v.join(', ') : String(v ?? '');
      editor = `<input class="fks-input" data-obs-prop-val="${k}" aria-label="${k}" value="${escapeHtml(text)}" ${type === 'list' ? 'placeholder="item, item"' : ''} />`;
    }
    return `<div class="fks-prop-row">
      <span class="fks-prop-key" title="${k}">${k}</span>
      <select class="fks-select" data-obs-prop-type="${k}" aria-label="Type of ${k}">
        ${PROP_TYPES.map((t) => `<option value="${t.type}" ${t.type === type ? 'selected' : ''}>${t.label}</option>`).join('')}
      </select>
      <span>${editor}</span>
      <button class="fks-btn fks-btn-xs" data-obs-prop-del="${k}" aria-label="Remove property ${k}" title="Remove property ${k}">×</button>
    </div>`;
  });
  return `<div class="fks-fm-box fks-props-grid" role="group" aria-label="Note properties">
    ${rows.join('')}
    <div class="fks-prop-row fks-prop-add">
      <input class="fks-input" id="obs-prop-new-key" aria-label="New property name" placeholder="+ property name" />
      <select class="fks-select" id="obs-prop-new-type" aria-label="New property type">
        ${PROP_TYPES.map((t) => `<option value="${t.type}">${t.label}</option>`).join('')}
      </select>
      <button class="fks-btn fks-btn-xs" id="obs-prop-add">Add property</button>
    </div>
  </div>`;
}

/** Wires the Properties grid. `changed` saves and rerenders. */
export function wireNotePropsGrid(host: HTMLElement, note: VaultNote, changed: () => void, toast: (m: string) => void): void {
  const touch = () => {
    note.updatedAt = new Date().toISOString();
    changed();
  };
  host.querySelectorAll<HTMLInputElement>('[data-obs-prop-val]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const key = inp.dataset.obsPropVal!;
      const type = propTypeOf(note, key);
      const props = (note.frontmatter.props ??= {});
      props[key] = type === 'checkbox' ? inp.checked : coercePropValue(inp.value, type);
      touch();
    })
  );
  host.querySelectorAll<HTMLSelectElement>('[data-obs-prop-type]').forEach((sel) =>
    sel.addEventListener('change', () => {
      setNotePropType(note, sel.dataset.obsPropType!, sel.value as VaultPropType);
      touch();
    })
  );
  host.querySelectorAll<HTMLElement>('[data-obs-prop-del]').forEach((btn) =>
    btn.addEventListener('click', () => {
      removeNoteProp(note, btn.dataset.obsPropDel!);
      touch();
    })
  );
  const add = () => {
    const keyInp = host.querySelector<HTMLInputElement>('#obs-prop-new-key');
    const typeSel = host.querySelector<HTMLSelectElement>('#obs-prop-new-type');
    if (!keyInp || !typeSel || !keyInp.value.trim()) return;
    const err = addNoteProp(note, keyInp.value, typeSel.value as VaultPropType);
    if (err) {
      toast(err);
      return;
    }
    touch();
  };
  host.querySelector('#obs-prop-add')?.addEventListener('click', add);
  host.querySelector<HTMLInputElement>('#obs-prop-new-key')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      add();
    }
  });
}

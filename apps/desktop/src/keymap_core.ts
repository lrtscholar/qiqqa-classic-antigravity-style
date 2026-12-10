// v1.1.0 keyboard shortcut engine (pure, unit-tested): chord normalization, four presets
// (Classic Qiqqa, Vim/Sioyek reader, Obsidian/VS Code, Zotero), per-user overrides and conflict
// detection. The shell consults the resolved keymap for every global shortcut.

export type ShortcutActionId =
  | 'palette'
  | 'home'
  | 'config'
  | 'library'
  | 'quickCapture'
  | 'popupInCite'
  | 'sniffer'
  | 'closeTab'
  | 'find'
  | 'preset1'
  | 'preset2'
  | 'preset3'
  | 'preset4'
  | 'unifiedVault'
  | 'submissionDesk'
  | 'cycleToolbarMode'
  | 'customizeWorkspace'
  | 'saveNamedLayout'
  | 'clipAdd'
  | 'clipPicker'
  | 'clipPane'
  | 'quickCopyBibliography'
  | 'quickCopyCitation';

export type KeymapPresetId = 'classic' | 'vim' | 'obsidian' | 'zotero';

export type Keymap = Record<ShortcutActionId, string[]>;

export interface ShortcutActionMeta {
  id: ShortcutActionId;
  label: string;
  group: 'Classic Qiqqa' | 'Navigation' | 'Workspace' | 'Writing & Backup';
}

export const SHORTCUT_ACTIONS: ShortcutActionMeta[] = [
  { id: 'home', label: 'Home (F1)', group: 'Classic Qiqqa' },
  { id: 'config', label: 'Configuration (Shift+F1)', group: 'Classic Qiqqa' },
  { id: 'popupInCite', label: 'PopupInCite', group: 'Classic Qiqqa' },
  { id: 'sniffer', label: 'BibTeX Sniffer', group: 'Classic Qiqqa' },
  { id: 'palette', label: 'Command palette', group: 'Navigation' },
  { id: 'library', label: 'Open library', group: 'Navigation' },
  { id: 'find', label: 'Find in active pane', group: 'Navigation' },
  { id: 'closeTab', label: 'Close active tab', group: 'Navigation' },
  { id: 'quickCapture', label: 'Quick-Capture scratchpad', group: 'Writing & Backup' },
  { id: 'clipAdd', label: 'Add selection to Clipboard Stack', group: 'Writing & Backup' },
  { id: 'clipPicker', label: 'Paste from Clipboard Stack (picker)', group: 'Writing & Backup' },
  { id: 'clipPane', label: 'Open Clipboard Stack pane', group: 'Writing & Backup' },
  { id: 'quickCopyBibliography', label: 'Quick Copy: bibliography of selected papers', group: 'Writing & Backup' },
  { id: 'quickCopyCitation', label: 'Quick Copy: citation of selected papers', group: 'Writing & Backup' },
  { id: 'submissionDesk', label: 'Submission Desk', group: 'Writing & Backup' },
  { id: 'unifiedVault', label: 'Unified vault & backup', group: 'Writing & Backup' },
  { id: 'preset1', label: 'Workspace preset 1 · Balanced', group: 'Workspace' },
  { id: 'preset2', label: 'Workspace preset 2 · Zen reading', group: 'Workspace' },
  { id: 'preset3', label: 'Workspace preset 3 · Synthesis', group: 'Workspace' },
  { id: 'preset4', label: 'Workspace preset 4 · Drafting split', group: 'Workspace' },
  { id: 'saveNamedLayout', label: 'Save current split layout', group: 'Workspace' },
  { id: 'cycleToolbarMode', label: 'Cycle toolbar mode (Streamlined/Standard/Expert)', group: 'Workspace' },
  { id: 'customizeWorkspace', label: 'Customize toolbar, suites & shortcuts', group: 'Workspace' },
];

const CLASSIC: Keymap = {
  palette: ['Ctrl+K', 'Ctrl+Shift+P'],
  home: ['F1'],
  config: ['Shift+F1'],
  library: ['Alt+L'],
  quickCapture: ['Alt+N'],
  popupInCite: ['Ctrl+Shift+Z'],
  sniffer: ['Ctrl+B'],
  closeTab: ['Ctrl+W', 'Ctrl+F4'],
  find: ['Ctrl+F'],
  preset1: ['Alt+1'],
  preset2: ['Alt+2'],
  preset3: ['Alt+3'],
  preset4: ['Alt+4'],
  unifiedVault: ['Ctrl+Alt+B'],
  submissionDesk: ['Ctrl+Alt+J'],
  cycleToolbarMode: ['Ctrl+Alt+M'],
  customizeWorkspace: ['Ctrl+Alt+K'],
  saveNamedLayout: ['Ctrl+Alt+S'],
  clipAdd: ['Ctrl+Shift+C'],
  clipPicker: ['Ctrl+Shift+V'],
  clipPane: ['Ctrl+Alt+V'],
  quickCopyBibliography: ['Ctrl+Alt+Shift+C'],
  quickCopyCitation: ['Ctrl+Alt+Shift+A'],
};

export const KEYMAP_PRESETS: Record<KeymapPresetId, { label: string; description: string; keymap: Keymap }> = {
  classic: {
    label: 'Classic Qiqqa',
    description: 'F1 Home, Shift+F1 Configuration, Ctrl+Shift+Z PopupInCite, Ctrl+B Sniffer.',
    keymap: CLASSIC,
  },
  vim: {
    label: 'Vim / Sioyek reader',
    description: 'Adds bare-key : command line and / search (ignored while typing) on top of Classic.',
    keymap: {
      ...CLASSIC,
      palette: [':', 'Ctrl+K', 'Ctrl+Shift+P'],
      find: ['/', 'Ctrl+F'],
      library: ['Shift+L', 'Alt+L'],
      quickCapture: ['Shift+N', 'Alt+N'],
    },
  },
  obsidian: {
    label: 'Obsidian / VS Code',
    description: 'Ctrl+P palette, Ctrl+, settings, Ctrl+N new note, Ctrl+O open library.',
    keymap: {
      ...CLASSIC,
      palette: ['Ctrl+P', 'Ctrl+Shift+P', 'Ctrl+K'],
      config: ['Ctrl+,', 'Shift+F1'],
      quickCapture: ['Ctrl+N', 'Alt+N'],
      library: ['Ctrl+O', 'Alt+L'],
    },
  },
  zotero: {
    label: 'Zotero',
    description:
      'Ctrl+Shift+C copies a bibliography and Ctrl+Shift+A a citation of the selected papers (Quick Copy), Ctrl+Shift+Z PopupInCite, Ctrl+Alt+C adds a selection to the Clipboard Stack, Ctrl+Shift+L library, Ctrl+Shift+N new note.',
    keymap: {
      ...CLASSIC,
      // Zotero's own Quick Copy keys; the Clipboard Stack's add moves to Ctrl+Alt+C.
      quickCopyBibliography: ['Ctrl+Shift+C', 'Ctrl+Alt+Shift+C'],
      quickCopyCitation: ['Ctrl+Shift+A', 'Ctrl+Alt+Shift+A'],
      clipAdd: ['Ctrl+Alt+C'],
      popupInCite: ['Ctrl+Shift+Z'],
      library: ['Ctrl+Shift+L', 'Alt+L'],
      quickCapture: ['Ctrl+Shift+N', 'Alt+N'],
    },
  },
};

/** Chords the shell never binds because text editing or the OS owns them. */
export const RESERVED_CHORDS = new Set<string>([
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+X',
  'Ctrl+A',
  'Ctrl+Z',
  'Ctrl+Y',
  'Ctrl+Shift+Y',
  'Escape',
  'Tab',
  'Shift+Tab',
  'Enter',
  'Alt+F4',
  'Ctrl+Q',
]);

const KEY_ALIASES: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  del: 'Delete',
  delete: 'Delete',
  return: 'Enter',
  enter: 'Enter',
  tab: 'Tab',
  comma: ',',
  plus: '+',
};

function normalizeKeyName(key: string): string {
  const k = key.trim();
  const alias = KEY_ALIASES[k.toLowerCase()];
  if (alias) return alias;
  if (/^f\d{1,2}$/i.test(k)) return k.toUpperCase();
  if (k.length === 1) return k.toUpperCase() === k.toLowerCase() ? k : k.toUpperCase();
  return k.charAt(0).toUpperCase() + k.slice(1);
}

/**
 * Normalizes user-typed chords ("cmd+shift+p", "ctrl + k", "Shift+F1") into canonical
 * `Ctrl+Alt+Shift+Key` order. `Cmd`/`Meta` map to `Ctrl` so presets work on macOS too.
 */
export function normalizeChord(chord: string): string {
  const raw = chord.trim();
  if (!raw) return '';
  if (raw === '+') return '+';
  // "Ctrl++" is Ctrl with the plus key: the last "+" is the key, not a joiner.
  const plusKey = /\+\s*\+$/.test(raw);
  const parts = raw.split(/\s*\+\s*/).filter((p) => p.length > 0);
  if (plusKey) parts.push('+');
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = '';
  let keys = 0;
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === 'ctrl' || l === 'control' || l === 'cmd' || l === 'meta' || l === 'command' || l === 'mod') ctrl = true;
    else if (l === 'alt' || l === 'option' || l === 'opt') alt = true;
    else if (l === 'shift') shift = true;
    else {
      key = normalizeKeyName(p);
      keys++;
    }
  }
  // One key per chord: "Ctrl+Shft+F1" or "Ctrl+F1+F2" is a typo, not a shortcut for its last key.
  if (!key || keys > 1) return '';
  return [ctrl ? 'Ctrl' : '', alt ? 'Alt' : '', shift ? 'Shift' : '', key].filter(Boolean).join('+');
}

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** DOM KeyboardEvent.getModifierState, used to spot AltGr. */
  getModifierState?: (key: string) => boolean;
}

/** Converts a keyboard event into a canonical chord. Shifted punctuation (":" "?") keeps its glyph. */
export function eventToChord(e: KeyEventLike): string {
  let key = e.key;
  if (!key || key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta' || key === 'AltGraph') return '';
  // On Windows AltGr arrives as Ctrl+Alt: AltGr+C types "ć" on a Polish keyboard, so a Ctrl+Alt
  // chord pressed with AltGr is typing, not a shortcut.
  if (e.ctrlKey && e.altKey && e.getModifierState?.('AltGraph')) return '';
  // Alt+digit on macOS yields symbols; fall back to the physical key code.
  if (e.altKey && e.code && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
  if (e.altKey && e.code && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  const isPrintableSymbol = key.length === 1 && key.toUpperCase() === key.toLowerCase() && !/\d/.test(key);
  const shiftCounts = !(isPrintableSymbol && !e.ctrlKey && !e.metaKey && !e.altKey);
  return normalizeChord(
    [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey && shiftCounts ? 'Shift' : '', key]
      .filter(Boolean)
      .join('+')
  );
}

/**
 * Chords text fields use for editing that the shell may still bind outside them (Ctrl+Shift+Z is
 * Redo in a text field and PopupInCite elsewhere).
 */
export const TEXT_EDITING_CHORDS = new Set<string>(['Ctrl+Shift+Z', 'Ctrl+Backspace', 'Ctrl+Delete', 'Ctrl+Left', 'Ctrl+Right', 'Ctrl+Shift+Left', 'Ctrl+Shift+Right', 'Ctrl+Home', 'Ctrl+End']);

/** True when a chord must not fire while the user types in a text field. */
export function skipWhileTyping(chord: string): boolean {
  return isBareChord(chord) || TEXT_EDITING_CHORDS.has(chord);
}

/** True for chords without Ctrl/Alt (single keys like ":" or "Shift+L") that must not fire while typing. */
export function isBareChord(chord: string): boolean {
  return !chord.startsWith('Ctrl+') && !chord.includes('Alt+') && !/^F\d{1,2}$/.test(chord.replace(/^Shift\+/, ''));
}

export type KeymapOverrides = Partial<Record<ShortcutActionId, string[]>>;

/**
 * Between chords in a typed list: a comma, unless it is the key of a chord ("Ctrl+,"), or a space before a
 * new chord. A "+" that is itself a key ("Ctrl++", a bare "+") is followed by a separating comma.
 */
const CHORD_LIST_SEP = /(?<!(?<=[^+\s,]\s*)\+\s*),\s*|(?<![+\s])\s+(?=(?:ctrl|control|cmd|command|meta|mod|alt|option|opt|shift)\s*\+|f\d{1,2}\b)/i;

/**
 * A typed list of chords ("Ctrl+,, Shift+F1"): a comma right after "+" is the key itself, not a separator,
 * and a new chord can also start after a space ("Ctrl+, Ctrl+K", "F2 Shift+F1"). Pieces that are not a
 * chord ("Ctrl+Shift" with no key, as in the typo "Ctrl+Shift F1") come back in `unreadable`, so the
 * caller can refuse the list instead of quietly binding what is left (a bare F1).
 */
export function parseChordList(text: string): { chords: string[]; unreadable: string[] } {
  const chords: string[] = [];
  const unreadable: string[] = [];
  for (const piece of text.split(CHORD_LIST_SEP)) {
    const t = piece.trim();
    if (!t) continue;
    const c = normalizeChord(t);
    if (c) chords.push(c);
    else unreadable.push(t);
  }
  return { chords, unreadable };
}

/** A list of chords as the shortcut box shows it; the bare "+" and "," keys are spelled out so it reads back unchanged. */
export function formatChordList(chords: readonly string[]): string {
  return chords.map((c) => (c === '+' ? 'Plus' : c === ',' ? 'Comma' : c)).join(', ');
}

/** The chords of a typed list (see parseChordList); unreadable pieces are left out. */
export function splitChordList(text: string): string[] {
  return parseChordList(text).chords;
}

/**
 * Overrides from disk or a vault restore: only known actions with a list of chord strings are kept,
 * so a damaged file can never stop every shortcut (F1 and Shift+F1 included) from working.
 */
export function sanitizeKeymapOverrides(raw: unknown): KeymapOverrides {
  const out: KeymapOverrides = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  for (const a of SHORTCUT_ACTIONS) {
    const v = r[a.id];
    if (!Array.isArray(v)) continue;
    const chords = v.filter((x): x is string => typeof x === 'string').map(normalizeChord).filter(Boolean);
    // An empty list is a deliberate unbind; a list whose entries were all damaged keeps the preset's keys.
    if (chords.length > 0 || v.length === 0) out[a.id] = chords;
  }
  return out;
}

export function resolveKeymap(preset: KeymapPresetId, overrides: KeymapOverrides = {}): Keymap {
  const base = KEYMAP_PRESETS[preset]?.keymap ?? CLASSIC;
  const clean = sanitizeKeymapOverrides(overrides);
  const out = {} as Keymap;
  for (const a of SHORTCUT_ACTIONS) {
    const chosen = clean[a.id] ?? base[a.id] ?? [];
    out[a.id] = Array.from(new Set(chosen.map(normalizeChord).filter(Boolean)));
  }
  return out;
}

export interface KeymapConflict {
  chord: string;
  actions: ShortcutActionId[];
  reason: 'duplicate' | 'reserved';
}

export function findKeymapConflicts(keymap: Keymap): KeymapConflict[] {
  const byChord = new Map<string, ShortcutActionId[]>();
  for (const [action, chords] of Object.entries(keymap) as [ShortcutActionId, string[]][]) {
    for (const c of chords) {
      const list = byChord.get(c) ?? [];
      list.push(action);
      byChord.set(c, list);
    }
  }
  const out: KeymapConflict[] = [];
  for (const [chord, actions] of byChord) {
    if (RESERVED_CHORDS.has(chord)) out.push({ chord, actions, reason: 'reserved' });
    else if (actions.length > 1) out.push({ chord, actions, reason: 'duplicate' });
  }
  return out.sort((a, b) => a.chord.localeCompare(b.chord));
}

export function matchShortcut(keymap: Keymap, chord: string): ShortcutActionId | null {
  if (!chord) return null;
  for (const a of SHORTCUT_ACTIONS) {
    if (keymap[a.id]?.includes(chord)) return a.id;
  }
  return null;
}

export function formatChordsForDisplay(chords: string[]): string {
  return chords.length ? chords.join(' / ') : '—';
}

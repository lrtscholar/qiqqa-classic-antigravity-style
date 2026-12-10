// Installed CSL styles and locales: on desktop they live as files in the app data folder (checked
// by citationberg before saving); in the browser build they live in local storage. Also holds the
// citation preferences (default style, locale, Quick Copy).

import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { describeDesktopError } from './desktop_step';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import {
  BUILTIN_STYLES,
  parseCitePrefs,
  readCslLocaleLang,
  readCslStyleMeta,
  styleKeyFromId,
  type CitePrefs,
  type InstalledLocale,
  type InstalledStyle,
} from './csl_style_core';

const PREFS_KEY = 'folio_cite_prefs_v1';
const BROWSER_STYLES_KEY = 'folio_csl_styles_v1';

export function loadCitePrefs(): CitePrefs {
  return loadLocalJson(PREFS_KEY, 'citation preferences', (v) => parseCitePrefs(asRecord(v)), () => parseCitePrefs(null));
}

export function saveCitePrefs(p: CitePrefs): boolean {
  return saveLocalJson(PREFS_KEY, p, 'the citation preferences');
}

interface BrowserCslStore {
  styles: { key: string; xml: string }[];
  locales: { lang: string; xml: string }[];
}

function loadBrowserStore(): BrowserCslStore {
  return loadLocalJson<BrowserCslStore>(
    BROWSER_STYLES_KEY,
    'installed citation styles',
    (v) => {
      const o = asRecord(v);
      if (!o || !Array.isArray(o.styles) || !Array.isArray(o.locales)) return null;
      return {
        styles: o.styles.filter((s): s is { key: string; xml: string } => !!s && typeof s.key === 'string' && typeof s.xml === 'string'),
        locales: o.locales.filter((s): s is { lang: string; xml: string } => !!s && typeof s.lang === 'string' && typeof s.xml === 'string'),
      };
    },
    () => ({ styles: [], locales: [] })
  );
}

function saveBrowserStore(s: BrowserCslStore): boolean {
  return saveLocalJson(BROWSER_STYLES_KEY, s, 'the installed citation styles');
}

export interface CslLibrary {
  styles: InstalledStyle[];
  locales: InstalledLocale[];
  /** Files that could not be read (shown in the style manager). */
  problems: string[];
}

function toStyle(key: string, xml: string, problems: string[]): InstalledStyle | null {
  try {
    return { key, xml, meta: readCslStyleMeta(xml) };
  } catch (e) {
    problems.push(`${key}: ${describeDesktopError(e)}`);
    return null;
  }
}

/** Every installed style (built-ins first) and locale. */
export async function loadCslLibrary(): Promise<CslLibrary> {
  const problems: string[] = [];
  const styles: InstalledStyle[] = [...BUILTIN_STYLES];
  const locales: InstalledLocale[] = [];
  if (isTauriRuntime()) {
    try {
      const files = await invokeDesktopOrThrow<{ kind: string; key: string; xml: string }[]>('csl_store_list');
      for (const f of files) {
        if (f.kind === 'style') {
          const s = toStyle(f.key, f.xml, problems);
          if (s && !styles.some((x) => x.key === s.key)) styles.push(s);
        } else {
          try {
            locales.push({ lang: readCslLocaleLang(f.xml), xml: f.xml });
          } catch (e) {
            problems.push(`${f.key}: ${describeDesktopError(e)}`);
          }
        }
      }
    } catch (e) {
      problems.push(`Could not read the installed styles: ${describeDesktopError(e)}`);
    }
  } else {
    const st = loadBrowserStore();
    for (const s of st.styles) {
      const parsed = toStyle(s.key, s.xml, problems);
      if (parsed && !styles.some((x) => x.key === parsed.key)) styles.push(parsed);
    }
    for (const l of st.locales) locales.push(l);
  }
  return { styles, locales, problems };
}

export interface StyleCheck {
  style: InstalledStyle;
  warnings: string[];
}

/** Checks a style before installing: citationberg on desktop, the light reader in the browser. */
export async function checkStyleXml(xml: string): Promise<StyleCheck> {
  const meta = readCslStyleMeta(xml);
  let warnings: string[] = [];
  if (isTauriRuntime()) {
    const info = await invokeDesktopOrThrow<{ warnings: string[] }>('csl_inspect_style', { xml });
    warnings = info.warnings ?? [];
  }
  return { style: { key: styleKeyFromId(meta.id), xml, meta }, warnings };
}

async function saveStyleFile(s: InstalledStyle): Promise<void> {
  if (BUILTIN_STYLES.some((b) => b.key === s.key)) throw new Error(`"${s.meta.title}" has the same id as a built-in style`);
  if (isTauriRuntime()) {
    await invokeDesktopOrThrow('csl_store_save', { kind: 'style', key: s.key, xml: s.xml });
    return;
  }
  const st = loadBrowserStore();
  st.styles = [...st.styles.filter((x) => x.key !== s.key), { key: s.key, xml: s.xml }];
  if (!saveBrowserStore(st)) throw new Error('this browser could not store the style (storage full or blocked)');
}

/** Downloads a style or locale the user asked for (desktop only: through the Rust fetcher). */
export async function fetchCslSource(url: string): Promise<string> {
  if (!isTauriRuntime()) throw new Error('downloading styles needs the desktop app; in the browser, save the .csl file and add it from a file');
  return invokeDesktopOrThrow<string>('csl_fetch_source', { url });
}

export interface InstallOutcome {
  installed: InstalledStyle[];
  warnings: string[];
  /** Set when a dependent style's parent is not installed and could not be fetched. */
  parentMissing: string | null;
}

/**
 * Installs a style. A dependent style needs its parent: when the parent is not installed yet the
 * desktop app downloads it from the style repository (it is installed too); otherwise the outcome
 * names the missing parent.
 */
export async function installStyleXml(xml: string, current: InstalledStyle[]): Promise<InstallOutcome> {
  const { style, warnings } = await checkStyleXml(xml);
  const outcome: InstallOutcome = { installed: [], warnings: [...warnings], parentMissing: null };
  if (style.meta.isDependent && style.meta.parentId) {
    const parentKey = styleKeyFromId(style.meta.parentId);
    const have = current.some((s) => (s.key === parentKey || s.meta.id === style.meta.parentId) && !s.meta.isDependent);
    if (!have) {
      if (isTauriRuntime()) {
        try {
          const parentXml = await fetchCslSource(style.meta.parentId);
          const parent = await checkStyleXml(parentXml);
          if (parent.style.meta.isDependent) throw new Error('the parent is itself a dependent style');
          await saveStyleFile(parent.style);
          outcome.installed.push(parent.style);
          outcome.warnings.push(...parent.warnings);
        } catch (e) {
          outcome.parentMissing = `${style.meta.parentId} (${describeDesktopError(e)})`;
        }
      } else {
        outcome.parentMissing = style.meta.parentId;
      }
    }
  }
  await saveStyleFile(style);
  outcome.installed.push(style);
  return outcome;
}

export async function removeStyle(key: string): Promise<void> {
  if (BUILTIN_STYLES.some((b) => b.key === key)) throw new Error('built-in styles cannot be removed');
  if (isTauriRuntime()) {
    await invokeDesktopOrThrow('csl_store_remove', { kind: 'style', key });
    return;
  }
  const st = loadBrowserStore();
  st.styles = st.styles.filter((s) => s.key !== key);
  if (!saveBrowserStore(st)) throw new Error('this browser could not save the change');
}

/** Installs a CSL locale file; returns its language code. */
export async function installLocaleXml(xml: string): Promise<string> {
  const lang = readCslLocaleLang(xml);
  if (isTauriRuntime()) {
    await invokeDesktopOrThrow<string>('csl_inspect_locale', { xml });
    await invokeDesktopOrThrow('csl_store_save', { kind: 'locale', key: lang.toLowerCase(), xml });
    return lang;
  }
  const st = loadBrowserStore();
  st.locales = [...st.locales.filter((l) => l.lang !== lang), { lang, xml }];
  if (!saveBrowserStore(st)) throw new Error('this browser could not store the locale (storage full or blocked)');
  return lang;
}

export async function removeLocale(lang: string): Promise<void> {
  if (isTauriRuntime()) {
    await invokeDesktopOrThrow('csl_store_remove', { kind: 'locale', key: lang.toLowerCase() });
    return;
  }
  const st = loadBrowserStore();
  st.locales = st.locales.filter((l) => l.lang !== lang);
  if (!saveBrowserStore(st)) throw new Error('this browser could not save the change');
}

const ABBREV_KEY = 'folio_journal_abbrev_v1';

/** The user's journal abbreviation list ("Full Name = Abbrev." per line); empty by default. */
export function loadJournalAbbrevText(): string {
  return loadLocalJson(ABBREV_KEY, 'journal abbreviation list', (v) => (typeof v === 'string' ? v : null), () => '');
}

export function saveJournalAbbrevText(text: string): boolean {
  return saveLocalJson(ABBREV_KEY, text, 'the journal abbreviation list');
}

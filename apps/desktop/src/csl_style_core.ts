// Installed CSL styles and locales (pure, unit-tested): light metadata reading for the style
// manager, style keys, dependent-style parents, citation preferences and the built-in styles.
// Full validation runs in Rust (citationberg) on desktop; the browser build uses the light check.

export interface CslStyleMeta {
  id: string;
  title: string;
  /** 'in-text' | 'note' | '' (dependent styles take the parent's class). */
  styleClass: string;
  isDependent: boolean;
  parentId: string | null;
  defaultLocale: string | null;
  hasBibliography: boolean;
  cslVersion: string;
}

export interface InstalledStyle {
  /** File-safe key derived from the style id (e.g. "apa", "nature"). */
  key: string;
  xml: string;
  meta: CslStyleMeta;
  builtIn?: boolean;
}

export interface InstalledLocale {
  lang: string;
  xml: string;
}

export type CiteOutputMode = 'citations' | 'bibliography';
export type ExportFormatId = 'bibtex' | 'biblatex' | 'csljson' | 'ris';

export interface CitePrefs {
  /** Key of the default installed style. */
  defaultStyle: string;
  /** Locale code; '' uses the style's default locale. */
  locale: string;
  /** Quick Copy: "style:<key>" or "export:<format>". */
  quickCopy: string;
  /** Copy rich text (HTML) together with plain text. */
  copyAsHtml: boolean;
  /** Style the browser build uses (built-in TypeScript formatters). */
  browserStyle: BrowserStyleId;
}

export type BrowserStyleId = 'apa7' | 'chicago' | 'harvard' | 'ieee' | 'nature' | 'amj';

export const BROWSER_STYLES: { id: BrowserStyleId; label: string }[] = [
  { id: 'apa7', label: 'APA 7th (built-in formatter)' },
  { id: 'chicago', label: 'Chicago author-date (built-in formatter)' },
  { id: 'harvard', label: 'Harvard (built-in formatter)' },
  { id: 'ieee', label: 'IEEE (built-in formatter)' },
  { id: 'nature', label: 'Nature (built-in formatter)' },
  { id: 'amj', label: 'Academy of Management (built-in formatter)' },
];

export const EXPORT_FORMATS: { id: ExportFormatId; label: string; ext: string }[] = [
  { id: 'bibtex', label: 'BibTeX', ext: 'bib' },
  { id: 'biblatex', label: 'BibLaTeX', ext: 'bib' },
  { id: 'csljson', label: 'CSL-JSON', ext: 'json' },
  { id: 'ris', label: 'RIS', ext: 'ris' },
];

export const ZOTERO_STYLE_REPOSITORY = 'https://www.zotero.org/styles';

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? (m[2] ?? m[3] ?? '') : null;
}

function decodeXmlText(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

/**
 * Reads a CSL style's metadata without a full parse. Throws an Error with a plain message when
 * the text is not a CSL style. (The desktop app validates fully with citationberg as well.)
 */
export function readCslStyleMeta(xml: string): CslStyleMeta {
  const text = xml.replace(/^﻿/, '').trim();
  if (!text) throw new Error('the file is empty');
  const styleTag = /<style\b[^>]*>/.exec(text)?.[0];
  if (!styleTag || !/http:\/\/purl\.org\/net\/xbiblio\/csl/.test(styleTag)) {
    throw new Error('this is not a CSL style (no <style> element in the CSL namespace)');
  }
  if (!/<\/style>\s*$/.test(text)) throw new Error('the style is cut off (no closing </style>)');
  const info = /<info>([\s\S]*?)<\/info>/.exec(text)?.[1];
  if (!info) throw new Error('the style has no <info> block');
  const id = decodeXmlText(/<id>([\s\S]*?)<\/id>/.exec(info)?.[1] ?? '');
  const title = decodeXmlText(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/.exec(info)?.[1] ?? '');
  if (!id) throw new Error('the style has no <id>');
  if (!title) throw new Error('the style has no <title>');
  let parentId: string | null = null;
  for (const m of info.matchAll(/<link\b[^>]*>/g)) {
    if (attr(m[0], 'rel') === 'independent-parent') parentId = (attr(m[0], 'href') ?? '').trim() || null;
  }
  const hasCitation = /<citation\b/.test(text);
  const isDependent = !hasCitation && parentId !== null;
  if (!hasCitation && !isDependent) throw new Error('the style has neither a <citation> layout nor a parent style');
  return {
    id,
    title,
    styleClass: isDependent ? '' : (attr(styleTag, 'class') ?? ''),
    isDependent,
    parentId: isDependent ? parentId : null,
    defaultLocale: attr(styleTag, 'default-locale'),
    hasBibliography: /<bibliography\b/.test(text),
    cslVersion: attr(styleTag, 'version') ?? '',
  };
}

/** Reads a CSL locale file's language; throws when it is not a locale file. */
export function readCslLocaleLang(xml: string): string {
  const text = xml.replace(/^﻿/, '').trim();
  const tag = /<locale\b[^>]*>/.exec(text)?.[0];
  if (!tag) throw new Error('this is not a CSL locale file (no <locale> element)');
  const lang = attr(tag, 'xml:lang');
  if (!lang || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) throw new Error('the locale file has no valid xml:lang');
  return lang;
}

/** File-safe key from a style id: "http://www.zotero.org/styles/apa" → "apa". */
export function styleKeyFromId(id: string): string {
  const last = id.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? '';
  const key = last
    .replace(/\.csl$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 100);
  return key || 'style';
}

/** The style's key, or the parent's key for a dependent style (null when not installed). */
export function resolveRenderableStyle(styles: InstalledStyle[], key: string): InstalledStyle | null {
  const s = styles.find((x) => x.key === key);
  if (!s) return null;
  if (!s.meta.isDependent) return s;
  const parentKey = s.meta.parentId ? styleKeyFromId(s.meta.parentId) : '';
  const parent = styles.find((x) => x.key === parentKey || x.meta.id === s.meta.parentId);
  return parent && !parent.meta.isDependent ? parent : null;
}

/** Installed styles that depend on `key` (so removing it would break them). */
export function dependentsOf(styles: InstalledStyle[], key: string): InstalledStyle[] {
  const target = styles.find((s) => s.key === key);
  if (!target) return [];
  return styles.filter((s) => s.meta.isDependent && s.meta.parentId && (styleKeyFromId(s.meta.parentId) === key || s.meta.parentId === target.meta.id));
}

/** Sorted for the manager: built-ins first, then by title. */
export function sortStyles(styles: InstalledStyle[]): InstalledStyle[] {
  return [...styles].sort((a, b) => Number(!!b.builtIn) - Number(!!a.builtIn) || a.meta.title.localeCompare(b.meta.title));
}

/** Locale to render with: the chosen one, then a dependent style's, then the style's, then en-US. */
export function effectiveLocale(prefLocale: string, style: InstalledStyle | null, parent: InstalledStyle | null): string {
  return prefLocale || style?.meta.defaultLocale || parent?.meta.defaultLocale || 'en-US';
}

/** URL of the CSL locale file for a language code (official CSL locales repository). */
export function localeDownloadUrl(lang: string): string | null {
  const l = lang.trim();
  if (!/^[a-z]{2,3}-[A-Z]{2}$/.test(l)) return null;
  return `https://raw.githubusercontent.com/citation-style-language/locales/master/locales-${l}.xml`;
}

export const DEFAULT_CITE_PREFS: CitePrefs = {
  defaultStyle: 'folio-author-year',
  locale: '',
  quickCopy: 'style:folio-author-year',
  copyAsHtml: true,
  browserStyle: 'apa7',
};

/** Reads stored preferences, keeping defaults for anything missing or malformed. */
export function parseCitePrefs(v: unknown): CitePrefs {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const str = (k: keyof CitePrefs, fb: string) => (typeof o[k] === 'string' ? (o[k] as string) : fb);
  const browserStyle = BROWSER_STYLES.some((b) => b.id === o.browserStyle) ? (o.browserStyle as BrowserStyleId) : DEFAULT_CITE_PREFS.browserStyle;
  const quickCopy = str('quickCopy', DEFAULT_CITE_PREFS.quickCopy);
  return {
    defaultStyle: str('defaultStyle', DEFAULT_CITE_PREFS.defaultStyle) || DEFAULT_CITE_PREFS.defaultStyle,
    locale: str('locale', ''),
    quickCopy: /^(style:[a-z0-9._-]+|export:(bibtex|biblatex|csljson|ris))$/.test(quickCopy) ? quickCopy : DEFAULT_CITE_PREFS.quickCopy,
    copyAsHtml: typeof o.copyAsHtml === 'boolean' ? o.copyAsHtml : true,
    browserStyle,
  };
}

/** Splits the Quick Copy setting. */
export function parseQuickCopy(setting: string): { kind: 'style'; key: string } | { kind: 'export'; format: ExportFormatId } {
  if (setting.startsWith('export:')) {
    const f = setting.slice(7) as ExportFormatId;
    if (EXPORT_FORMATS.some((e) => e.id === f)) return { kind: 'export', format: f };
  }
  return { kind: 'style', key: setting.startsWith('style:') ? setting.slice(6) : DEFAULT_CITE_PREFS.defaultStyle };
}

// Clean-sheet MIT/Apache-2.0 styles shipped with Folio (same text as crates/folio-citations/src/styles.rs).
const AUTHOR_YEAR_XML = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Folio Author-Year</title>
    <id>http://folio-studio.local/styles/folio-author-year</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="(" suffix=")" delimiter="; ">
      <group delimiter=", ">
        <names variable="author"><name form="short" and="symbol"/></names>
        <date variable="issued"><date-part name="year"/></date>
      </group>
    </layout>
  </citation>
  <bibliography hanging-indent="true">
    <sort><key variable="author"/><key variable="issued"/></sort>
    <layout suffix=".">
      <group delimiter=". ">
        <names variable="author"><name name-as-sort-order="all" and="symbol" delimiter=", " initialize-with=". "/></names>
        <date variable="issued" prefix="(" suffix=")"><date-part name="year"/></date>
        <text variable="title"/>
        <group delimiter=", ">
          <text variable="container-title" font-style="italic"/>
          <text variable="volume" font-style="italic"/>
          <text variable="page"/>
        </group>
        <text variable="DOI" prefix="https://doi.org/"/>
      </group>
    </layout>
  </bibliography>
</style>`;

const NUMERIC_XML = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Folio Numeric</title>
    <id>http://folio-studio.local/styles/folio-numeric</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="[" suffix="]" delimiter=", ">
      <text variable="citation-number"/>
    </layout>
  </citation>
  <bibliography second-field-align="flush">
    <layout suffix=".">
      <text variable="citation-number" prefix="[" suffix="]"/>
      <group delimiter=", ">
        <names variable="author"><name delimiter=", " initialize-with=". "/></names>
        <text variable="title" quotes="true"/>
        <text variable="container-title" font-style="italic"/>
        <text variable="volume" prefix="vol. "/>
        <text variable="page" prefix="pp. "/>
        <date variable="issued"><date-part name="year"/></date>
      </group>
    </layout>
  </bibliography>
</style>`;

export const BUILTIN_STYLES: InstalledStyle[] = [AUTHOR_YEAR_XML, NUMERIC_XML].map((xml) => {
  const meta = readCslStyleMeta(xml);
  return { key: styleKeyFromId(meta.id), xml, meta, builtIn: true };
});

// Renders citations and bibliographies. Desktop: hayagriva (Rust) with any installed CSL style
// and locale. Browser build: the built-in TypeScript formatters (APA, Chicago, Harvard, IEEE,
// Nature, AMJ), because the CSL engine is not compiled to WebAssembly; the UI says so.

import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { BROWSER_STYLES, effectiveLocale, resolveRenderableStyle, type CitePrefs, type InstalledLocale, type InstalledStyle } from './csl_style_core';
import { citeIdOf, distinctCslItems, docToCslItem, type DocWithExtra } from './csl_items_core';
import { withNameParticles } from './csl_item';
import { html, rawHtml } from './html_util';

export interface CiteRef {
  id: string;
  locator?: string;
  label?: string;
}

export interface RenderedPiece {
  html: string;
  text: string;
}

export interface RenderedEntry extends RenderedPiece {
  id: string;
}

export interface RenderResult {
  engine: 'csl' | 'builtin';
  styleTitle: string;
  locale: string;
  citations: RenderedPiece[];
  entries: RenderedEntry[];
  hangingIndent: boolean;
  missingIds: string[];
}

export interface RenderJob {
  items: DocWithExtra[];
  styleKey: string;
  /** '' = the style's default locale. */
  locale: string;
  /** Citation clusters; empty = each item cited on its own. */
  clusters?: CiteRef[][];
  bibliography: boolean;
}

/** True when this build renders installed CSL styles (desktop); false in the browser build. */
export function cslEngineAvailable(): boolean {
  return isTauriRuntime();
}

export function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&ndash;/g, '–')
    .replace(/&amp;/g, '&');
}

function localeFilesFor(locales: InstalledLocale[], code: string): string[] {
  const base = code.split('-')[0].toLowerCase();
  return locales.filter((l) => l.lang === code || l.lang.split('-')[0].toLowerCase() === base).map((l) => l.xml);
}

async function renderWithCsl(job: RenderJob, styles: InstalledStyle[], locales: InstalledLocale[]): Promise<RenderResult> {
  const chosen = styles.find((s) => s.key === job.styleKey) ?? null;
  const renderable = resolveRenderableStyle(styles, job.styleKey);
  if (!chosen) throw new Error(`the style "${job.styleKey}" is not installed`);
  if (!renderable) throw new Error(`“${chosen.meta.title}” depends on a parent style that is not installed (${chosen.meta.parentId ?? 'unknown'})`);
  const locale = effectiveLocale(job.locale, chosen, renderable);
  const out = await invokeDesktopOrThrow<{
    citations: RenderedPiece[];
    bibliography: RenderedEntry[];
    hangingIndent: boolean;
    missingIds: string[];
  }>('render_csl_items', {
    request: {
      styleXml: renderable.xml,
      localeXmls: localeFilesFor(locales, locale),
      locale,
      items: job.items.map((i) => withNameParticles(docToCslItem(i.doc, i.extra, i.cslId))),
      clusters: job.clusters ?? [],
      bibliography: job.bibliography,
    },
  });
  return {
    engine: 'csl',
    styleTitle: chosen.meta.title,
    locale,
    citations: out.citations,
    entries: out.bibliography,
    hangingIndent: out.hangingIndent,
    missingIds: out.missingIds,
  };
}

async function renderWithBuiltin(job: RenderJob, prefs: CitePrefs): Promise<RenderResult> {
  const core = await import('./office_writer_core');
  const docs = job.items.map((i) => ({ ...i.doc, citekey: i.cslId ?? citeIdOf(i.doc) }));
  const style = prefs.browserStyle;
  const ids = docs.map((d) => d.citekey);
  const order = new Map(ids.map((k, i) => [k, i + 1] as [string, number]));
  const clusters = job.clusters && job.clusters.length ? job.clusters.map((c) => c.map((r) => r.id)) : ids.map((k) => [k]);
  const citations = clusters.map((keys) => {
    const html = core.formatInlineCitationCluster(keys, style, docs, order);
    return { html, text: stripTags(html) };
  });
  const numeric = style === 'ieee' || style === 'nature';
  const sorted = numeric ? docs : [...docs].sort((a, b) => (a.authors_display || a.title).localeCompare(b.authors_display || b.title) || (a.year ?? 0) - (b.year ?? 0));
  const entries = job.bibliography
    ? sorted.map((d) => {
        const html = core.formatBibliographyEntryHtml(core.resolveCitekeyEntry(d.citekey, docs), order.get(d.citekey) ?? 1, style);
        return { id: d.citekey, html, text: stripTags(html) };
      })
    : [];
  return {
    engine: 'builtin',
    styleTitle: BROWSER_STYLES.find((b) => b.id === style)?.label ?? style,
    locale: 'en-US',
    citations,
    entries,
    hangingIndent: !numeric,
    missingIds: [],
  };
}

/** Renders with the installed CSL style on desktop, or the built-in formatter in the browser. */
export async function renderCitations(job: RenderJob, styles: InstalledStyle[], locales: InstalledLocale[], prefs: CitePrefs): Promise<RenderResult> {
  const items = distinctCslItems(job.items);
  const ambiguous = new Set(job.items.flatMap(({ doc, cslId }, i) => {
    const key = cslId ?? citeIdOf(doc);
    return key === items[i].cslId ? [] : [key];
  }));
  const collision = job.clusters?.flat().find(({ id }) => ambiguous.has(id));
  if (collision) throw new Error(`Multiple papers use the citation key “${collision.id}”. Select the papers by record or assign unique keys.`);
  const prepared = { ...job, items };
  return cslEngineAvailable() ? renderWithCsl(prepared, styles, locales) : renderWithBuiltin(prepared, prefs);
}

/**
 * Rendered pieces as HTML for the clipboard and drag-and-drop. Word processors paste without the
 * app's stylesheet, so small caps get an inline font-variant and roman text inside italics an
 * inline font-style (this markup is never put into the app's own DOM, so the CSP does not apply to it).
 */
export function clipboardHtml(pieces: RenderedPiece[]): string {
  const markup = html`${pieces.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>`)}`.toString();
  const inline: Record<string, string> = { 'csl-sc': 'font-variant:small-caps', 'csl-roman': 'font-style:normal' };
  return markup.replace(/<span class="(csl-sc|csl-roman)">/g, (_m, cls: string) => html`<span class="${cls}" style="${inline[cls]}">`.toString());
}

/** A standalone HTML document for saving a bibliography (renderer output is already escaped). */
export function bibliographyHtmlDocument(title: string, pieces: RenderedPiece[], hangingIndent: boolean): string {
  const indent = hangingIndent ? 'padding-left:2em;text-indent:-2em;' : '';
  return html`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:Georgia,'Times New Roman',serif;font-size:12pt;line-height:1.6;max-width:46em;margin:2em auto;}
.csl-entry{margin:0 0 .6em;${indent}} .csl-sc{font-variant:small-caps;} .csl-roman{font-style:normal;}</style></head>
<body>
${pieces.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>
`)}
</body></html>
`.toString();
}

/** Converts rendered HTML (the small tag set the renderers produce) into an RTF document. */
export function bibliographyRtf(pieces: RenderedPiece[], hangingIndent: boolean): string {
  const rtfText = (html: string) => {
    let out = '';
    // Closing tags carry no class, so remember what each open span was.
    const spans: Array<'sc' | 'roman' | ''> = [];
    const re = /<(\/?)(i|em|b|strong|u|sup|sub|span|div|a)\b[^>]*>|([^<]+)/g;
    for (const m of html.matchAll(re)) {
      if (m[3] !== undefined) {
        const text = stripTags(m[3]);
        for (const ch of text) {
          const code = ch.codePointAt(0)!;
          if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
          else if (code > 127) {
            if (code > 0xffff) {
              const hi = Math.floor((code - 0x10000) / 0x400) + 0xd800;
              const lo = ((code - 0x10000) % 0x400) + 0xdc00;
              out += `\\u${hi - 65536}?\\u${lo - 65536}?`;
            } else out += `\\u${code > 32767 ? code - 65536 : code}?`;
          } else out += ch;
        }
        continue;
      }
      const close = m[1] === '/';
      const tag = m[2];
      const on: Record<string, string> = { i: '\\i ', em: '\\i ', b: '\\b ', strong: '\\b ', u: '\\ul ', sup: '\\super ', sub: '\\sub ' };
      const off: Record<string, string> = { i: '\\i0 ', em: '\\i0 ', b: '\\b0 ', strong: '\\b0 ', u: '\\ulnone ', sup: '\\nosupersub ', sub: '\\nosupersub ' };
      if (tag === 'span') {
        const kind = close ? spans.pop() ?? '' : /csl-sc/.test(m[0]) ? 'sc' : /csl-roman/.test(m[0]) ? 'roman' : '';
        if (!close) spans.push(kind);
        if (kind === 'sc') out += close ? '\\scaps0 ' : '\\scaps ';
        // Roman text inside italics: italics off, and back on after it.
        if (kind === 'roman') out += close ? '\\i ' : '\\i0 ';
      }
      else if (close && off[tag]) out += off[tag];
      else if (!close && on[tag]) out += on[tag];
    }
    return out;
  };
  const para = hangingIndent ? '\\pard\\fi-720\\li720\\sa120 ' : '\\pard\\sa120 ';
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\f0\\fs24\n${pieces.map((p) => `${para}${rtfText(p.html)}\\par`).join('\n')}\n}`;
}

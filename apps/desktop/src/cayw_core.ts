// Cite-as-you-write formatting (pure, unit-tested): turns picked references into the citation
// syntax an editor plugin asks for over GET /folio/cayw (Pandoc, LaTeX, BibLaTeX, natbib, Typst,
// MultiMarkdown and scannable cites).

export type CaywFormat = 'pandoc' | 'latex' | 'biblatex' | 'natbib' | 'typst' | 'mmd' | 'scannable-cite';

export const CAYW_FORMATS: { id: CaywFormat; label: string }[] = [
  { id: 'pandoc', label: 'Pandoc Markdown ([@key])' },
  { id: 'latex', label: 'LaTeX (\\cite{key})' },
  { id: 'biblatex', label: 'BibLaTeX (\\autocite{key})' },
  { id: 'natbib', label: 'natbib (\\citep{key})' },
  { id: 'typst', label: 'Typst (@key)' },
  { id: 'mmd', label: 'MultiMarkdown ([#key][])' },
  { id: 'scannable-cite', label: 'Scannable cite ({ | Author, Year | | |folio:key})' },
];

export const LOCATOR_LABELS: { id: string; short: string }[] = [
  { id: 'page', short: 'p.' },
  { id: 'chapter', short: 'chap.' },
  { id: 'section', short: 'sec.' },
  { id: 'paragraph', short: 'para.' },
  { id: 'figure', short: 'fig.' },
  { id: 'table', short: 'tbl.' },
  { id: 'volume', short: 'vol.' },
  { id: 'line', short: 'l.' },
  { id: 'note', short: 'n.' },
];

export interface CaywPick {
  citekey: string;
  /** "Smith", "Smith & Jones" or "Smith et al." for scannable cites. */
  shortAuthor?: string;
  year?: string;
  locator?: string;
  /** Locator label id (default page). */
  label?: string;
  prefix?: string;
  suffix?: string;
  suppressAuthor?: boolean;
}

export interface CaywOptions {
  /** Pandoc: wrap the citation in [ ] (default true). */
  brackets?: boolean;
  /** LaTeX family: the command name (cite, citep, parencite, autocite…). */
  command?: string;
}

/** "p. 12" / "pp. 12–14" / "chap. 3" for a locator. */
export function locatorText(locator: string, label = 'page'): string {
  const loc = locator.trim();
  if (!loc) return '';
  const l = LOCATOR_LABELS.find((x) => x.id === label) ?? LOCATOR_LABELS[0];
  const plural = l.id === 'page' && /[-–,&]/.test(loc);
  return `${plural ? 'pp.' : l.short} ${loc.replace(/--?/g, '–')}`;
}

function latexLocator(p: CaywPick): string {
  return locatorText(p.locator ?? '', p.label).replace(/ /, '~');
}

const has = (s?: string) => !!(s && s.trim());

function pandocItem(p: CaywPick): string {
  const parts = [`${has(p.prefix) ? `${p.prefix!.trim()} ` : ''}${p.suppressAuthor ? '-' : ''}@${p.citekey}`];
  const tail = [locatorText(p.locator ?? '', p.label), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
  return tail ? `${parts[0]}, ${tail}` : parts[0];
}

function latexOptional(p: CaywPick): string {
  const loc = [latexLocator(p), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
  if (has(p.prefix)) return `[${p.prefix!.trim()}][${loc}]`;
  return loc ? `[${loc}]` : '';
}

function typstLabel(key: string): string {
  return /^[A-Za-z0-9_][A-Za-z0-9_:.-]*$/.test(key) && !/[.:]$/.test(key) ? `@${key}` : `#cite(label("${key.replace(/["\\]/g, '')}"))`;
}

/** Formats the picks for an editor. Returns '' when nothing was picked. */
export function formatCayw(picks: CaywPick[], format: CaywFormat, opts: CaywOptions = {}): string {
  const items = picks.filter((p) => has(p.citekey));
  if (items.length === 0) return '';
  const command = (opts.command ?? '').replace(/[^A-Za-z*]/g, '');
  const anyExtras = items.some((p) => has(p.locator) || has(p.prefix) || has(p.suffix));
  switch (format) {
    case 'pandoc': {
      const body = items.map(pandocItem).join('; ');
      return opts.brackets === false ? body : `[${body}]`;
    }
    case 'latex':
    case 'natbib': {
      const cmd = command || (format === 'natbib' ? 'citep' : 'cite');
      if (!anyExtras) return `\\${cmd}{${items.map((p) => p.citekey).join(',')}}`;
      return items.map((p) => `\\${cmd}${latexOptional(p)}{${p.citekey}}`).join('; ');
    }
    case 'biblatex': {
      const cmd = command || 'autocite';
      if (!anyExtras) return `\\${cmd}{${items.map((p) => p.citekey).join(',')}}`;
      if (items.length === 1) return `\\${cmd}${latexOptional(items[0])}{${items[0].citekey}}`;
      // Multicite form: each key keeps its own pre- and postnote.
      const multi = /s$/.test(cmd) ? cmd : `${cmd}s`;
      return `\\${multi}${items
        .map((p) => {
          const post = [latexLocator(p), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
          return `[${(p.prefix ?? '').trim()}][${post}]{${p.citekey}}`;
        })
        .join('')}`;
    }
    case 'typst':
      return items
        .map((p) => {
          const supplement = [locatorText(p.locator ?? '', p.label), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
          const ref = typstLabel(p.citekey);
          const core = supplement ? (ref.startsWith('@') ? `${ref}[${supplement}]` : `#cite(label("${p.citekey}"), supplement: [${supplement}])`) : ref;
          return has(p.prefix) ? `${p.prefix!.trim()} ${core}` : core;
        })
        .join(' ');
    case 'mmd':
      return items
        .map((p) => {
          const loc = [locatorText(p.locator ?? '', p.label), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
          return `[${loc}][#${p.citekey}]`;
        })
        .join('');
    case 'scannable-cite':
      return items
        .map((p) => {
          const who = `${p.suppressAuthor ? '-' : ''}${p.shortAuthor || p.citekey}, ${p.year || 'n.d.'}`;
          return `{ ${(p.prefix ?? '').trim()} | ${who} | ${locatorText(p.locator ?? '', p.label)} | ${(p.suffix ?? '').trim()} |folio:${p.citekey}}`;
        })
        .join('');
  }
}

/** Ready-to-copy curl lines for the Settings help text. */
export function caywCurlExamples(token: string): string[] {
  const t = token || '<token>';
  return [
    `curl -s -H "X-Folio-Token: ${t}" "http://127.0.0.1:23119/folio/cayw?format=pandoc"`,
    `curl -s "http://127.0.0.1:23119/folio/cayw?format=biblatex&token=${t}"`,
    `curl -s -H "X-Folio-Token: ${t}" "http://127.0.0.1:23119/folio/export?format=bibtex" -o library.bib`,
    `curl -s -H "X-Folio-Token: ${t}" "http://127.0.0.1:23119/folio/export?format=csljson&collection=Thesis" -o thesis.json`,
    `curl -s -H "X-Folio-Token: ${t}" "http://127.0.0.1:23119/folio/export?format=biblatex&collection=Thesis&subcollections=1" -o thesis.bib`,
  ];
}

/**
 * How long the picker stays open. The desktop gives up on the editor's request 120 seconds
 * after the picker is shown (cmd_cite.rs CAYW_SHOWN_LIMIT); the picker closes a little earlier
 * so the editor gets a clear answer instead of a timeout.
 */
export const CAYW_PICKER_MS = 115_000;

/**
 * What to tell the user after a picker closes. `delivered` is whether the editor was still
 * waiting for the answer; when it was not, the citation goes to the clipboard instead.
 */
export function caywOutcome(text: string, delivered: boolean, reason: 'done' | 'expired' = 'done'): { copy: boolean; message: string | null } {
  if (!text) return { copy: false, message: reason === 'expired' ? 'The citation picker closed: your editor stops waiting after two minutes.' : null };
  if (reason === 'expired') return { copy: true, message: 'The citation picker closed after two minutes; the citation was copied to the clipboard.' };
  if (!delivered) return { copy: true, message: 'Your editor stopped waiting; the citation was copied to the clipboard.' };
  return { copy: false, message: 'Sent the citation to your editor.' };
}

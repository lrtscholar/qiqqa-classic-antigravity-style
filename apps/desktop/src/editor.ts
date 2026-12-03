import { EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import type { DocRecord } from './bridge';

export interface NoteEditorHandle {
  view: EditorView;
  destroy: () => void;
  insertText: (snippet: string) => void;
}

const folioEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--ink-primary)',
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
  },
  '.cm-scroller': {
    overflow: 'auto',
    padding: '16px 20px',
    lineHeight: '1.65',
  },
  '.cm-content': {
    caretColor: 'var(--accent-primary)',
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--accent-primary)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--bg-chrome)',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--accent-primary-soft) !important',
  },
  '.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-strong)',
    fontFamily: 'var(--font-sans)',
    fontSize: '12px',
  },
});

function buildWikilinkCompletion(docs: DocRecord[]) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const match = ctx.matchBefore(/\[\[[\w\-\s]*/);
    if (!match) return null;
    const prefix = match.text.slice(2).toLowerCase();
    const options = docs
      .filter(
        (d) =>
          !prefix ||
          d.citekey.toLowerCase().includes(prefix) ||
          d.title.toLowerCase().includes(prefix)
      )
      .map((d) => ({
        label: `[[${d.citekey}]]`,
        displayLabel: d.citekey,
        detail: `${d.year ?? 'n.d.'} · ${d.title.slice(0, 44)}`,
        type: 'variable',
      }));
    return {
      from: match.from,
      options,
    };
  };
}

export function mountNoteEditor(
  parent: HTMLElement,
  initialDoc: string,
  docs: DocRecord[],
  onChange: (nextText: string) => void
): NoteEditorHandle {
  const state = EditorState.create({
    doc: initialDoc,
    extensions: [
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdown(),
      autocompletion({
        override: [buildWikilinkCompletion(docs)],
      }),
      placeholder('Write Markdown notes, [[wikilinks]], block refs ((block)), and $LaTeX$ math...'),
      folioEditorTheme,
      EditorView.lineWrapping,
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          onChange(u.state.doc.toString());
        }
      }),
    ],
  });

  const view = new EditorView({ state, parent });
  return {
    view,
    destroy: () => view.destroy(),
    insertText: (snippet: string) => {
      const pos = view.state.selection.main.to;
      view.dispatch({
        changes: { from: pos, to: pos, insert: snippet },
        selection: { anchor: pos + snippet.length },
      });
      view.focus();
    },
  };
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderLatexSegment(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return `<code>${escapeHtml(expr)}</code>`;
  }
}

/// Renders Markdown notes with live KaTeX display (`$$...$$`) and inline (`$...$`) math,
/// clickable `[[wikilinks]]`, block quotes, and headings.
export function renderMarkdownWithKatex(md: string): string {
  // 1. Extract display math blocks first so line splitting preserves multi-line equations
  const mathTokens: string[] = [];
  let tokenized = md.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
    const id = mathTokens.length;
    mathTokens.push(`<div class="katex-block">${renderLatexSegment(expr, true)}</div>`);
    return `@@MATH_${id}@@`;
  });

  // 2. Extract inline math `$...$`
  tokenized = tokenized.replace(/\$([^$\n]+?)\$/g, (_m, expr: string) => {
    const id = mathTokens.length;
    mathTokens.push(`<span class="katex-inline">${renderLatexSegment(expr, false)}</span>`);
    return `@@MATH_${id}@@`;
  });

  const html = tokenized
    .split('\n')
    .map((line) => {
      const esc = escapeHtml(line)
        .replace(
          /\[\[([^\]]+)\]\]/g,
          '<span class="wikilink-chip" data-wikilink="$1">[[$1]]</span>'
        )
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
      if (esc.startsWith('# ')) return `<h1>${esc.slice(2)}</h1>`;
      if (esc.startsWith('## ')) return `<h2>${esc.slice(3)}</h2>`;
      if (esc.startsWith('### ')) return `<h3>${esc.slice(4)}</h3>`;
      if (esc.startsWith('&gt; ')) return `<blockquote>${esc.slice(5)}</blockquote>`;
      if (esc.startsWith('- ')) return `<li>${esc.slice(2)}</li>`;
      if (esc.trim() === '') return '<div style="height:8px"></div>';
      return `<p>${esc}</p>`;
    })
    .join('\n');

  return html.replace(/@@MATH_(\d+)@@/g, (_m, idx: string) => mathTokens[Number(idx)] ?? '');
}

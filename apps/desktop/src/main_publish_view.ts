// Publish view: CSL bibliography and Typst document export.
import { escapeHtml, setToast, state } from './app_state';
import type { AppState } from './app_state';
import { shell } from './app_shell';
import {
  base64ToBytes,
  desktopStep,
  invokeDesktop,
  invokeDesktopOrThrow,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  triggerBrowserDownload,
} from './bridge';
import type { CompiledTypstResult } from './bridge';
import { copyTextReporting } from './copy_text';
import { doiUrl } from './doi_url';

// ============================================================================
// Write & Publish (Editable Title/Author + @citekey Picker + Typst v0.15 + Real CSL)
// ============================================================================

export async function refreshRustCslBibliography() {
  if (!isTauriRuntime() || state.docs.length === 0) return;
  const libraryId = state.activeLibraryId;
  const res = await invokeDesktop<[string[], string[]]>('render_library_csl_preview', {
    libraryId,
    citekeys: state.docs.slice(0, 10).map((d) => d.citekey),
    numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
  });
  if (res && res[1].length > 0 && state.activeLibraryId === libraryId) {
    state.rustCslBibLines = res[1];
    if (state.tab === 'publish') shell.renderWorkspace();
  }
}

function buildFullTypstDocument(): string {
  return `#set page(paper: "a4", margin: 2.2cm)
#set text(size: 11pt)
#set heading(numbering: "1.1")

#align(center)[
  #text(size: 17pt, weight: "bold")[${state.manuscriptTitle}]
  #v(0.4em)
  #text(size: 11pt)[${state.manuscriptAuthor}]
]

${state.manuscriptBody}
`;
}

export function renderPublishView(container: HTMLElement) {
  const mdBody = state.manuscriptBody
    .replace(/^= (.+)$/gm, '## $1')
    .replace(/@([a-zA-Z0-9_-]+)/g, '[@$1]');
  const latexBody = state.manuscriptBody
    .replace(/^= (.+)$/gm, '\\section{$1}')
    .replace(/@([a-zA-Z0-9_-]+)/g, '\\cite{$1}');

  const fullTypstSource = buildFullTypstDocument();
  const outputByFormat: Record<AppState['publishFormat'], string> = {
    typst: fullTypstSource,
    pandoc: `---\ntitle: "${state.manuscriptTitle}"\nauthor: "${state.manuscriptAuthor}"\nbibliography: library.bib\ncsl: ${state.cslStyle}.csl\n---\n\n${mdBody}`,
    latex: `\\documentclass[11pt]{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage[backend=biber,style=${state.cslStyle === 'ieee' ? 'ieee' : 'authoryear'}]{biblatex}\n\\addbibresource{library.bib}\n\\title{${state.manuscriptTitle}}\n\\author{${state.manuscriptAuthor}}\n\\begin{document}\n\\maketitle\n\n${latexBody}\n\n\\printbibliography\n\\end{document}`,
    docx: `<!-- Folio Studio OOXML InCite Processor (word/document.xml) -->\n<!-- Replaces [@citekey] clusters with Hayagriva CSL 1.0.2 & appends References -->\n<w:body>\n  <w:p><w:r><w:t>${state.manuscriptTitle}</w:t></w:r></w:p>\n  <w:p><w:r><w:t>${mdBody.replace(/\n+/g, ' ')}</w:t></w:r></w:p>\n</w:body>`,
  };

  const renderedSource = outputByFormat[state.publishFormat];
  const formattedBib =
    state.rustCslBibLines.length > 0
      ? state.rustCslBibLines.join('\n\n')
      : state.docs
          .slice(0, 6)
          .map((d, idx) => {
            if (state.cslStyle === 'ieee' || state.cslStyle === 'nature') {
              return `[${idx + 1}] ${d.authors_display}, "${d.title}," ${d.venue}, ${d.year ?? 'n.d.'}.`;
            }
            return `${d.authors_display} (${d.year ?? 'n.d.'}). ${d.title}. ${d.venue}.${d.doi ? ` ${doiUrl(d.doi)}` : ''}`;
          })
          .join('\n\n');

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Write &amp; Publish — Embedded Typst v0.15 · CSL 1.0.2 · Word InCite</h1>
        <span class="workspace-subtitle">In-Process Pure-Rust Typst SVG &amp; PDF Compilation · Hayagriva + Citationberg · Annotation Reports</span>
      </div>
      <div class="toolbar">
        <select id="pub-format-select" class="select-ctrl">
          <option value="typst" ${state.publishFormat === 'typst' ? 'selected' : ''}>Typst (.typ)</option>
          <option value="pandoc" ${state.publishFormat === 'pandoc' ? 'selected' : ''}>Pandoc (.md)</option>
          <option value="latex" ${state.publishFormat === 'latex' ? 'selected' : ''}>LaTeX (.tex)</option>
          <option value="docx" ${state.publishFormat === 'docx' ? 'selected' : ''}>Word (.docx)</option>
        </select>
        <select id="csl-select" class="select-ctrl">
          <option value="apa" ${state.cslStyle === 'apa' ? 'selected' : ''}>CSL: APA 7th</option>
          <option value="ieee" ${state.cslStyle === 'ieee' ? 'selected' : ''}>CSL: IEEE</option>
          <option value="chicago" ${state.cslStyle === 'chicago' ? 'selected' : ''}>CSL: Chicago</option>
          <option value="nature" ${state.cslStyle === 'nature' ? 'selected' : ''}>CSL: Nature</option>
        </select>
        <button class="btn btn-primary" id="btn-compile-typst">Compile Typst (SVG + PDF)</button>
        ${state.compiledTypst ? `<button class="btn" id="btn-export-typst-pdf">Export PDF</button>` : ''}
        <button class="btn" id="btn-save-pub-file">Save Source</button>
        <button class="btn" id="btn-format-docx">Format .docx</button>
        <button class="btn" id="btn-gen-ann-rep">Annotation Report</button>
      </div>
    </div>

    <div class="split-2">
      <div class="pane" style="display:flex;flex-direction:column;">
        <div style="display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid var(--border-hairline);background:var(--bg-chrome);flex-wrap:wrap;">
          <input id="pub-title-input" class="enrich-input" style="flex:2;min-width:180px;" value="${escapeHtml(state.manuscriptTitle)}" placeholder="Manuscript Title" />
          <input id="pub-author-input" class="enrich-input" style="flex:1;min-width:130px;" value="${escapeHtml(state.manuscriptAuthor)}" placeholder="Author(s)" />
          <select id="pub-cite-picker" class="select-ctrl">
            <option value="">+ Insert @citekey…</option>
            ${state.docs
              .slice(0, 30)
              .map((d) => `<option value="${escapeHtml(d.citekey)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 28))}</option>`)
              .join('')}
          </select>
        </div>
        <textarea id="typst-editor" class="note-editor-area" spellcheck="false">${escapeHtml(state.manuscriptBody)}</textarea>
      </div>
      <div class="pane reader-stage">
        ${
          state.typstCompileError
            ? `<div class="portal-figure-card" style="margin:0 0 12px;border-color:#dc2626;color:#dc2626;"><strong>Typst Compile Diagnostic:</strong> ${escapeHtml(state.typstCompileError)}</div>`
            : ''
        }
        ${
          state.publishFormat === 'typst' && state.compiledTypst
            ? `
          <div class="typst-svg-stack">
            <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--accent-success);">
              Compiled in-process by embedded Rust Typst v0.15 · ${state.compiledTypst.page_count} page(s) · PDF ready
            </div>
            ${state.compiledTypst.svg_pages
              .map((svg) => `<div class="typst-svg-page">${svg}</div>`)
              .join('')}
          </div>
        `
            : `
          <div class="paper-sheet" style="max-width:100%;">
            <h2 style="text-align:center;margin-bottom:4px;">${escapeHtml(state.manuscriptTitle)}</h2>
            <div style="text-align:center;font-family:var(--font-sans);font-size:12px;color:var(--ink-muted);margin-bottom:20px;">
              ${escapeHtml(state.manuscriptAuthor)} · Target: ${state.publishFormat.toUpperCase()} · CSL: ${state.cslStyle.toUpperCase()}
            </div>
            <pre class="code-block" style="margin-bottom:18px;">${escapeHtml(renderedSource)}</pre>
            <h3 style="font-size:16px;margin-bottom:8px;">Formatted Bibliography (${state.cslStyle.toUpperCase()}${state.rustCslBibLines.length > 0 ? ' · Hayagriva Rust CSL' : ''})</h3>
            <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(formattedBib)}</div>
          </div>
        `
        }
      </div>
    </div>
  `;

  document.getElementById('pub-title-input')?.addEventListener('input', (e) => {
    state.manuscriptTitle = (e.target as HTMLInputElement).value;
  });
  document.getElementById('pub-author-input')?.addEventListener('input', (e) => {
    state.manuscriptAuthor = (e.target as HTMLInputElement).value;
  });
  document.getElementById('pub-cite-picker')?.addEventListener('change', (e) => {
    const sel = e.target as HTMLSelectElement;
    if (!sel.value) return;
    state.manuscriptBody += ` @${sel.value}`;
    sel.value = '';
    shell.renderWorkspace();
  });

  document.getElementById('pub-format-select')?.addEventListener('change', (e) => {
    state.publishFormat = (e.target as HTMLSelectElement).value as AppState['publishFormat'];
    shell.renderApp();
  });
  document.getElementById('csl-select')?.addEventListener('change', (e) => {
    state.cslStyle = (e.target as HTMLSelectElement).value as AppState['cslStyle'];
    void refreshRustCslBibliography();
    shell.renderApp();
  });
  document.getElementById('typst-editor')?.addEventListener('input', (e) => {
    state.manuscriptBody = (e.target as HTMLTextAreaElement).value;
  });

  document.getElementById('btn-compile-typst')?.addEventListener('click', async () => {
    const libraryId = state.activeLibraryId;
    state.publishFormat = 'typst';
    state.typstCompileError = null;
    if (isTauriRuntime()) {
      setToast('Compiling Typst v0.15 manuscript in-process (SVG + PDF)...');
      try {
        const res = await invokeDesktopOrThrow<CompiledTypstResult>('compile_typst_manuscript', {
          libraryId: state.activeLibraryId,
          typstSource: buildFullTypstDocument(),
        });
        if (libraryId !== state.activeLibraryId) return;
        state.compiledTypst = res;
        setToast(`Compiled ${res.page_count} page${res.page_count === 1 ? '' : 's'}. Click Export PDF to save.`);
      } catch (err) {
        if (libraryId !== state.activeLibraryId) return;
        state.typstCompileError = String(err);
        setToast(`Typst compile error: ${String(err)}`);
      }
      shell.renderWorkspace();
    } else {
      setToast('Embedded pure-Rust Typst v0.15 compiler runs live inside Tauri Desktop & folio-cli compile-typst');
    }
  });

  document.getElementById('btn-export-typst-pdf')?.addEventListener('click', async () => {
    const compiled = state.compiledTypst;
    if (!compiled) return;
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Save Compiled Typst PDF',
        defaultPath: 'manuscript.pdf',
        extensions: ['pdf'],
      });
      if (!outPath) return;
      const written = await desktopStep<number>(
        'write_base64_file',
        { outputPath: outPath, bytesBase64: compiled.pdf_base64 },
        'save the PDF',
        setToast
      );
      if (!written.ok) return;
      setToast(`Saved compiled Typst PDF (${written.value} bytes) to ${outPath}`);
    } else {
      triggerBrowserDownload(
        'manuscript.pdf',
        base64ToBytes(compiled.pdf_base64),
        'application/pdf'
      );
    }
  });

  document.getElementById('btn-save-pub-file')?.addEventListener('click', async () => {
    const ext =
      state.publishFormat === 'typst'
        ? 'typ'
        : state.publishFormat === 'latex'
          ? 'tex'
          : 'md';
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: `Save ${state.publishFormat.toUpperCase()} Source`,
        defaultPath: `manuscript.${ext}`,
        extensions: [ext],
      });
      if (!outPath) return;
      const wrote = await desktopStep<number>(
        'write_text_file',
        { outputPath: outPath, content: renderedSource },
        'save the file',
        setToast
      );
      if (!wrote.ok) return;
      setToast(`Saved manuscript source -> ${outPath}`);
    } else {
      triggerBrowserDownload(`manuscript.${ext}`, new TextEncoder().encode(renderedSource), 'text/plain');
      setToast(`Exported manuscript.${ext}`);
    }
  });

  document.getElementById('btn-format-docx')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Native .docx Hayagriva CSL citation formatter runs inside Tauri Desktop');
      return;
    }
    const picked = await pickNativeFiles({
      title: 'Select Word .docx Manuscript',
      multiple: false,
      extensions: ['docx'],
    });
    if (!picked || picked.length === 0) return;
    const outPath = await pickNativeSavePath({
      title: 'Save Formatted Word .docx',
      defaultPath: 'formatted-manuscript.docx',
      extensions: ['docx'],
    });
    if (!outPath) return;
    const count = await desktopStep<number>(
      'format_docx_file',
      {
        libraryId: state.activeLibraryId,
        inputPath: picked[0],
        outputPath: outPath,
        citekeys: state.docs.map((d) => d.citekey),
        numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
      },
      'format the Word file',
      setToast
    );
    if (!count.ok) return;
    setToast(`Formatted ${count.value} citations and added the reference list in ${outPath}`);
  });

  document.getElementById('btn-gen-ann-rep')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const rep = await invokeDesktopReporting<[number, string]>('generate_annotation_report_md', {
        libraryId: state.activeLibraryId,
        title: `${state.manuscriptTitle} — Annotation Report`,
      }, setToast);
      if (rep) {
        const outPath = await pickNativeSavePath({
          title: 'Save Markdown Annotation Report',
          defaultPath: 'annotation-report.md',
          extensions: ['md'],
        });
        if (outPath) {
          const wrote = await desktopStep<number>(
            'write_text_file',
            { outputPath: outPath, content: rep[1] },
            'save the file',
            setToast
          );
          if (!wrote.ok) return;
          setToast(`Saved Rust Annotation Report (${rep[0]} entries) -> ${outPath}`);
        } else {
          await copyTextReporting(rep[1], `Copied Rust Annotation Report (${rep[0]} entries) to clipboard`, setToast);
        }
        return;
      }
    }
    const report = state.docs
      .map(
        (d) =>
          `## ${d.title} (@${d.citekey})\n- Stage: ${d.reading_stage} | Rating: ${d.rating}/5\n- Key Excerpt: ${d.abstract_text}`
      )
      .join('\n\n');
    await copyTextReporting(report, `Copied Markdown Annotation Report across ${state.docs.length} documents`, setToast);
  });
}

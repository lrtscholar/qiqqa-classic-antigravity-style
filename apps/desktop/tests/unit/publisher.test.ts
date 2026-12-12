import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as citationKeys from '../../src/citation_keys';
import * as htmlUtil from '../../src/html_util';
import { runDesktopStep } from '../../src/desktop_step';
import { readZip } from '../../src/ooxml_zip';
import * as wordBrowser from '../../src/word_browser';
import * as writing from '../../src/writing_citations';
import * as ranges from '../../src/writing_ranges';
import { MiniElement, MiniNode, parseHtml } from './ext_mini_dom';

// Exercise the real rendered controls and handlers. Only desktop I/O and the
// document boundary are simulated, including deferred dialogs and compiler replies.
class Control extends MiniElement {
  handlers = new Map<string, () => unknown>();
  isConnected = true;
  focused = false;
  hidden = false;
  value = '';
  selectionEnd = 0;
  src = '';
  dataset: { library?: string; source?: string };
  classList = { toggle: () => {} };
  constructor(el: MiniElement) {
    super(el.localName, el.attrs);
    this.value = el.getAttribute('value') ?? '';
    this.dataset = { library: el.getAttribute('data-library') ?? undefined };
    this.hidden = el.hasAttribute('hidden');
    this.replace(el);
  }
  replace(el: MiniElement) {
    for (const old of this.descendants()) (old as Control).isConnected = false;
    this.childNodes = el.childNodes.map((n) => n instanceof MiniElement ? new Control(n) : n);
    for (const node of this.childNodes) node.parentElement = this;
  }
  set innerHTML(value: string) { this.replace(parseHtml(value)); }
  get textContent() { return super.textContent; }
  set textContent(text: string) { this.childNodes = [new MiniNode(text)]; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  addEventListener(name: string, cb: () => unknown) { this.handlers.set(name, cb); }
  focus() { this.focused = true; }
  setRangeText(text: string, start: number, end: number) {
    this.value = this.value.slice(0, start) + text + this.value.slice(end);
    this.selectionEnd = start + text.length;
  }
  async fire(name = 'click', value?: string) {
    if (value !== undefined) this.value = value;
    const cb = this.handlers.get(name);
    assert.ok(cb, this.getAttribute('id') ?? name);
    await cb();
  }
}

function deferred<T>() {
  let resolve!: (x: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

const compiled = (pdf: string) => ({
  page_count: 1, warnings: ['Check the page break.'], pdf_base64: pdf,
  svg_pages: ['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>unsafe()</script></svg>'],
});
const src = readFileSync(new URL('../../src/main_publish_view.ts', import.meta.url), 'utf8');
const script = new vm.Script(ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText);

function session(desktop = true) {
  const host = new Control(parseHtml('<main></main>').children[0]);
  const state = {
    docs: [{ id: 'p1', title: 'One & two', citekey: 'Paper:1' }, { id: 'p2', title: 'Unrelated paper', citekey: 'Other' }],
    activeLibraryId: 'my-library', manuscriptTitle: 'Original title', manuscriptAuthor: 'An author',
    manuscriptBody: '= Introduction\n\nOriginal text.', cslStyle: 'apa', publishFormat: 'typst',
    compiledTypst: null as null | ReturnType<typeof compiled>, typstCompileError: null as null | string,
    rustCslBibLines: ['Unrelated bibliography'],
  };
  const downloads: { name: string; bytes: Uint8Array; mime: string }[] = [];
  const toasts: string[] = [];
  const commands: { cmd: string; args: Record<string, string> }[] = [];
  const io = {
    compile: async () => compiled('first'),
    save: async (opts: {defaultPath: string}) => opts.defaultPath,
    bibliography: async () => [[], ['Library sample']],
  };
  const bridge = {
    isTauriRuntime: () => desktop,
    desktopStep: (cmd: string, args: Record<string, string>, what: string, report: (msg: string) => void) =>
      runDesktopStep(async () => {
        commands.push({ cmd, args });
        if (cmd === 'compile_typst_manuscript') return await io.compile();
        return 1;
      }, cmd, args, what, report),
    invokeDesktop: () => io.bibliography(),
    pickNativeSavePath: (opts: {defaultPath: string}) => io.save(opts),
    pickNativeFiles: async () => ['existing.docx'],
    triggerBrowserDownload: (name: string, bytes: Uint8Array, mime: string) => downloads.push({ name, bytes, mime }),
    bytesToBase64: (bytes: Uint8Array) => Buffer.from(bytes).toString('base64'),
  };
  const imports: Record<string, object> = {
    './app_state': { state, setToast: (text: string) => toasts.push(text) },
    './app_shell': { shell: {} }, './html_util': htmlUtil, './bridge': bridge, './word_browser': wordBrowser,
    './citation_keys': citationKeys, './writing_citations': writing, './writing_ranges': ranges,
  };
  const exports = {} as typeof import('../../src/main_publish_view');
  const released: string[] = [];
  script.runInNewContext({
    exports, require: (id: string) => imports[id], TextEncoder, Blob,
    URL: { createObjectURL: () => 'blob:page', revokeObjectURL: (url: string) => released.push(url) },
    document: { getElementById: (id: string) => host.querySelector('#' + id) },
  });
  const get = (id: string) => {
    const control = host.querySelector('#' + id);
    assert.ok(control instanceof Control, id);
    return control;
  };
  const render = () => exports.renderPublishView(host as unknown as HTMLElement);
  render();
  return { get, host, state, commands, downloads, toasts, io, render, released, refresh: exports.refreshRustCslBibliography };
}

test('Word formatting refuses to use a partial or failed native catalog', async () => {
  const { get, state, commands, toasts } = session();
  for (const nativeCatalogLoad of ['loading', 'error']) {
    Object.assign(state, { nativeCatalogLoad });
    await get('btn-format-docx').fire();
    assert.match(toasts.at(-1)!, /Finish loading the library/);
  }
  assert.equal(commands.length, 0);
});

test('live draft, source and browser files follow edits without remounting the editor', async () => {
  const { host, get, state, downloads } = session(false);
  const output = get('pub-output');
  const editor = get('typst-editor');
  assert.equal(host.querySelector('#btn-compile-typst'), null);
  assert.ok(host.querySelector('label[for="typst-editor"]'));
  for (const id of ['pub-title-input', 'pub-author-input', 'pub-cite-picker', 'pub-format-select', 'csl-select']) {
    assert.equal(get(id).parentElement?.localName, 'label');
  }
  assert.doesNotMatch(output.textContent, /Unrelated|#set page/);
  await get('pub-title-input').fire('input', 'Title #1 & "more"');
  await get('pub-author-input').fire('input', 'Ada @ Home');
  await editor.fire('input', '\n= Study\n\nText <script>alert(1)</script> @Paper:1 and me@example.org');
  assert.match(output.textContent, /Title #1 & "more"/);
  assert.match(output.textContent, /Ada @ Home/);
  assert.equal(output.querySelector('script'), null);
  await get('pub-toggle').fire();
  await editor.fire('input', state.manuscriptBody + '\nA later edit.');
  assert.equal(get('typst-editor'), editor);
  await get('btn-save-pub-file').fire();
  assert.equal(downloads[0].name, 'manuscript.typ');
  const source = new TextDecoder().decode(downloads[0].bytes);
  assert.equal(source, output.textContent);
  assert.match(source, /Title \\#1/);
  assert.match(source, /#bibliography\("library.bib", style: "apa"\)/);
  assert.match(source, /A later edit\./);
  await get('pub-format-select').fire('change', 'pandoc');
  await get('btn-save-pub-file').fire();
  assert.equal(downloads[1].name, 'manuscript.md');
  assert.match(output.textContent, /\[@Paper:1\] and me@example\.org/);
  assert.match(output.textContent, /title: "Title #1 & \\"more\\""/);
  await get('pub-format-select').fire('change', 'latex');
  await get('btn-save-pub-file').fire();
  assert.equal(downloads[2].name, 'manuscript.tex');
  assert.match(output.textContent, /\\cite\{Paper:1\} and me@example\.org/);
});

test('Word saves an independent DOCX with title, author, headings and editable markers in both runtimes', async () => {
  for (const desktop of [false, true]) {
    const { get, commands, downloads } = session(desktop);
    await get('pub-format-select').fire('change', 'docx');
    await get('pub-title-input').fire('input', 'A < B');
    await get('pub-author-input').fire('input', 'Chen & López');
    await get('typst-editor').fire('input', '= Methods\nA @Paper:1 and [@Other].');
    await get('btn-save-pub-file').fire();
    if (desktop) {
      assert.equal(commands[0].cmd, 'write_base64_file');
      assert.equal(commands[0].args.outputPath, 'manuscript.docx');
    } else {
      assert.equal(downloads[0].name, 'manuscript.docx');
      assert.match(downloads[0].mime, /wordprocessingml.document$/);
    }
    const bytes = desktop ? Buffer.from(commands[0].args.bytesBase64, 'base64') : downloads[0].bytes;
    const files = await readZip(bytes);
    const xml = new TextDecoder().decode(files.get('word/document.xml'));
    assert.ok(files.has('[Content_Types].xml'));
    assert.match(xml, /A &lt; B/);
    assert.match(xml, /Chen &amp; López/);
    assert.match(xml, /Heading1/);
    assert.match(xml, /Methods/);
    assert.match(xml, /A \[@Paper:1\] and \[@Other\]\./);
    assert.doesNotMatch(xml, /Unrelated bibliography/);
  }
});

test('only the current compile can offer a PDF, and SVG markup stays in an image', async () => {
  const { get, state, commands, released, render } = session();
  const [compile, save] = ['btn-compile-typst', 'btn-export-typst-pdf'];
  assert.ok(get(save).hidden);
  await get(compile).fire();
  const img = get('pub-output').querySelector('img') as Control;
  assert.equal(img.src, 'blob:page');
  assert.equal(get('pub-output').querySelector('svg, script'), null);
  await img.fire('load');
  assert.deepEqual(released, ['blob:page']);
  assert.match(get('pub-status').textContent, /PDF ready · 1 page[\s\S]*Check the page break/);
  assert.equal(get(save).hidden, false);
  await get(save).fire();
  assert.equal(commands.at(-1)?.args.bytesBase64, 'first');
  assert.equal(commands.at(-1)?.args.outputPath, 'manuscript.pdf');
  for (const [id, event, text] of [['pub-title-input', 'input', 'Changed'], ['pub-author-input', 'input', 'Sam'],
      ['typst-editor', 'input', 'Evidence.'], ['csl-select', 'change', 'ieee']]) {
    await get(id).fire(event, text);
    assert.ok(get(save).hidden);
    assert.equal(state.compiledTypst, null);
    assert.equal(get('pub-heading').textContent, 'Draft preview');
    await get(compile).fire();
  }
  const editor = get('typst-editor');
  editor.selectionEnd = 8;
  await get('pub-cite-picker').fire('change', 'Paper:1');
  assert.equal(state.manuscriptBody, 'Evidence @Paper:1.');
  assert.ok(editor.focused);
  assert.ok(get(save).hidden);
  await get(compile).fire();
  assert.match(commands.at(-1)!.args.typstSource, /#bibliography\("library.bib", style: "ieee"\)/);
  state.manuscriptBody += ' Appended by InCite.';
  render();
  assert.ok(get(save).hidden);
  assert.match(get('pub-output').textContent, /Appended by InCite/);
});

test('older results and diagnostics cannot replace a newer compile, even after undo and a dock redraw', async () => {
  for (const fails of [false, true]) {
    const { get, io, state, render, toasts } = session();
    const earlier = deferred<ReturnType<typeof compiled>>();
    io.compile = async () => {
      const output = await earlier.promise;
      if (fails) throw new Error('Superseded diagnostic.');
      return output;
    };
    const previous = get('btn-compile-typst').fire();
    assert.match(get('pub-status').textContent, /Compiling/);
    const before = state.manuscriptBody;
    await get('typst-editor').fire('input', 'Intervening edit');
    await get('typst-editor').fire('input', before);
    assert.equal(get('btn-compile-typst').getAttribute('aria-disabled'), 'false');
    const later = deferred<ReturnType<typeof compiled>>();
    io.compile = () => later.promise;
    const latest = get('btn-compile-typst').fire();
    render();
    later.resolve(compiled('newer'));
    await latest;
    earlier.resolve(compiled('older'));
    await previous;
    assert.equal(state.compiledTypst?.pdf_base64, 'newer');
    assert.equal(state.typstCompileError, null);
    assert.equal(get('btn-export-typst-pdf').hidden, false);
    assert.equal(toasts.length, 0);
    io.compile = async () => { throw new Error('Unclosed <tag>.'); };
    await get('btn-compile-typst').fire();
    assert.ok(get('btn-export-typst-pdf').hidden);
    assert.match(get('pub-status').textContent, /Unclosed <tag>/);
    assert.equal(get('pub-status').querySelector('tag'), null);
    await get('pub-author-input').fire('input', 'New author');
    assert.doesNotMatch(get('pub-status').textContent, /Unclosed/);
  }
});

test('a delayed compile cannot publish after changes from another pane or library', async () => {
  for (const cause of ['external body edit', 'library', 'fresh library snapshot', 'metadata', 'style']) {
    const { get, state, io } = session();
    await get('typst-editor').fire('input', 'Method @Paper:1');
    const pending = deferred<ReturnType<typeof compiled>>();
    io.compile = () => pending.promise;
    const job = get('btn-compile-typst').fire();
    if (cause === 'library') state.activeLibraryId = 'other-library';
    if (cause === 'fresh library snapshot') state.docs = [...state.docs];
    if (cause === 'metadata') state.docs[0].title = 'Corrected title';
    if (cause === 'external body edit') state.manuscriptBody += ' External content.';
    if (cause === 'style') state.cslStyle = 'nature';
    pending.resolve(compiled('obsolete'));
    await job;
    assert.equal(state.compiledTypst, null, cause);
    assert.ok(get('btn-export-typst-pdf').hidden);
  }
});

test('catalog hydration leaves the editor live, and a reassigned key needs a fresh selection', async () => {
  const { get, state, commands, toasts } = session();
  const root = get('pub-workspace');
  const picker = get('pub-cite-picker');
  const editor = get('typst-editor');
  state.docs = [...state.docs, { id: 'third', citekey: 'more', title: 'Another source' }];
  await root.fire('focusin');
  assert.match(picker.textContent, /Another source/);
  await editor.fire('input', 'Keep this');
  editor.selectionEnd = 9;
  state.docs[2] = { id: 'replacement', citekey: 'more', title: 'Different source' };
  await picker.fire('change', 'more');
  assert.match(toasts.at(-1)!, /paper or draft changed/);
  assert.equal(state.manuscriptBody, 'Keep this');
  assert.match(picker.textContent, /Different source/);
  await picker.fire('change', 'more');
  assert.equal(state.manuscriptBody, 'Keep this @more');
  await get('btn-compile-typst').fire();
  state.docs[2].title = 'Revised source title';
  await get('btn-export-typst-pdf').fire();
  assert.equal(commands.length, 1);
  assert.ok(get('btn-export-typst-pdf').hidden);
});

test('a second click during compilation and an incomplete native result cannot produce a PDF', async () => {
  const { get, io, commands } = session();
  const pending = deferred<ReturnType<typeof compiled>>();
  io.compile = () => pending.promise;
  const request = get('btn-compile-typst').fire();
  await get('btn-compile-typst').fire();
  assert.equal(commands.length, 1);
  assert.equal(get('btn-compile-typst').getAttribute('aria-disabled'), 'true');
  pending.resolve(compiled(''));
  await request;
  assert.match(get('pub-status').textContent, /did not return a complete set/);
  assert.ok(get('btn-export-typst-pdf').hidden);
});

test('native save dialogs cannot commit a stale PDF or source, or overwrite the original DOCX', async () => {
  for (const id of ['btn-export-typst-pdf', 'btn-save-pub-file']) {
    const { get, io, commands } = session();
    await get('btn-compile-typst').fire();
    const pending = deferred<string>();
    io.save = () => pending.promise;
    const request = get(id).fire();
    await get('typst-editor').fire('input', 'A later edit');
    pending.resolve('stale.file');
    await request;
    assert.deepEqual(commands.map((c) => c.cmd), ['compile_typst_manuscript']);
  }
  const { get, io, commands, toasts } = session();
  io.save = async () => 'EXISTING.docx';
  await get('btn-format-docx').fire();
  assert.equal(commands.length, 0);
  assert.match(toasts.at(-1)!, /different filename/);
  io.save = async () => 'copy.docx';
  await get('btn-format-docx').fire();
  assert.equal(commands[0].cmd, 'format_docx_file');
  assert.equal(commands[0].args.inputPath, 'existing.docx');
  assert.equal(commands[0].args.outputPath, 'copy.docx');
  assert.deepEqual(Array.from(commands[0].args.docIds), ['p1', 'p2']);
});

test('Word checks paper identities and source checks citation keys after the save dialog', async () => {
  for (const id of ['btn-format-docx', 'btn-save-pub-file']) {
    const { get, io, state, commands, toasts } = session();
    await get('typst-editor').fire('input', 'See @Paper:1.');
    io.save = async () => {
      if (id === 'btn-format-docx') state.docs[0] = { ...state.docs[0], id: 'p3' };
      else state.docs[0].citekey = 'renamed';
      return 'stale.file';
    };
    await get(id).fire();
    assert.equal(commands.length, 0, id);
    assert.match(toasts.at(-1)!, /library/);
  }
});

test('picked papers survive edits and redraws, and a reassigned key requires a new selection before export', async () => {
  for (const desktop of [false, true]) {
    const { get, state, io, commands, downloads, toasts, render } = session(desktop);
    const editor = get('typst-editor');
    await editor.fire('input', 'See');
    editor.selectionEnd = 3;
    await get('pub-cite-picker').fire('change', 'Paper:1');
    await editor.fire('input', 'Intro. ' + state.manuscriptBody);
    await editor.fire('input', state.manuscriptBody + '.');
    state.docs = [{ ...state.docs[0], id: 'p3', title: 'Replacement' }, state.docs[1]];
    render();
    let dialogs = 0;
    io.save = async (opts) => { dialogs++; return opts.defaultPath; };
    if (desktop) await get('btn-compile-typst').fire();
    for (const format of ['typst', 'docx', 'latex', 'pandoc']) {
      await get('pub-format-select').fire('change', format);
      await get('btn-save-pub-file').fire();
      assert.match(toasts.at(-1)!, /@Paper:1.*Delete this marker.*Insert citation/);
    }
    assert.equal(commands.length + downloads.length + dialogs, 0);
    await get('typst-editor').fire('input', 'See.');
    get('typst-editor').selectionEnd = 3;
    await get('pub-cite-picker').fire('change', 'Paper:1');
    await get('btn-save-pub-file').fire();
    assert.equal(commands.length + downloads.length, 1);
  }
});

test('whole-sentence edits preserve a picked dotted key only when the complete spelling survives', async () => {
  for (const key of ['foo.bar', 'foo.bar.extra', 'foo.bard', 'foo.baz']) {
    const { get, state, render, commands, toasts } = session();
    state.docs[0].citekey = 'foo.bar';
    render();
    const editor = get('typst-editor');
    await editor.fire('input', 'Study.');
    editor.selectionEnd = 5;
    await get('pub-cite-picker').fire('change', 'foo.bar');
    assert.equal(state.manuscriptBody, 'Study @foo.bar.');
    await editor.fire('input', `Look Study @${key}. More.`);
    await get('btn-compile-typst').fire();
    if (key === 'foo.bar') {
      assert.equal(commands.length, 1);
      state.docs[0].id = 'replacement';
      await get('btn-compile-typst').fire();
      assert.equal(commands.length, 1);
    } else {
      assert.equal(commands.length, 0, key);
    }
    assert.ok(toasts.at(-1)?.includes('@' + key), key);
  }
});

test('deleting one picked citation leaves the other occurrence bound to the original paper', async () => {
  const { get, state, commands, toasts } = session();
  const editor = get('typst-editor');
  await editor.fire('input', 'See');
  editor.selectionEnd = 3;
  await get('pub-cite-picker').fire('change', 'Paper:1');
  await get('pub-cite-picker').fire('change', 'Paper:1');
  await editor.fire('input', 'See @Paper:1');
  state.docs[0].id = 'replacement';
  await get('btn-compile-typst').fire();
  assert.equal(commands.length, 0);
  assert.match(toasts.at(-1)!, /@Paper:1/);
});

test('indented and quoted Typst citations request a bibliography and guard PDF freshness', async () => {
  for (const line of ['    Study @Paper:1.', '"Study @Paper:1."']) {
    const { get, state, commands } = session();
    await get('typst-editor').fire('input', line);
    await get('btn-compile-typst').fire();
    assert.match(commands[0].args.typstSource, /#bibliography\("library.bib"/);
    await get('typst-editor').fire('input', 'See @Other.\n' + line);
    await get('btn-compile-typst').fire();
    state.docs[0].title = 'Updated title';
    await get('btn-export-typst-pdf').fire();
    assert.equal(commands.length, 2);
    assert.ok(get('btn-export-typst-pdf').hidden);
  }
});

test('the Word formatting mode follows the chosen style', async () => {
  const { get } = session();
  assert.equal(get('pub-docx-mode').textContent, 'author–date');
  await get('csl-select').fire('change', 'nature');
  assert.equal(get('pub-docx-mode').textContent, 'numeric');
});

test('metadata changes in library.bib retire a compiled PDF even when the timestamp is unchanged', async () => {
  const { get, state, commands } = session();
  const paper = Object.assign(state.docs[0], { tags: ['first'], abstract_text: 'Before' });
  await get('typst-editor').fire('input', '#read("library.bib")');
  for (const edit of [() => paper.tags.push('second'), () => { paper.abstract_text = 'After'; }]) {
    await get('btn-compile-typst').fire();
    edit();
    await get('btn-export-typst-pdf').fire();
    assert.ok(get('btn-export-typst-pdf').hidden);
  }
  assert.deepEqual(commands.map((c) => c.cmd), ['compile_typst_manuscript', 'compile_typst_manuscript']);
});

test('Typst examples and comments do not suppress the real bibliography', async () => {
  const { get, commands } = session();
  const custom = '#bibliography("my-old.bib")';
  for (const example of ['// ' + custom, '/* ' + custom + ' */', '/* outer /* inner */ ' + custom + ' */',
      '`' + custom + '`', '```typ\n' + custom + '\n```', custom]) {
    await get('typst-editor').fire('input', example + '\nSee @Paper:1.');
    await get('btn-compile-typst').fire();
    const source = commands.at(-1)!.args.typstSource;
    assert.ok(source.includes(example));
    assert.equal(source.includes('#bibliography("library.bib"'), example !== custom, example);
  }
});

test('dotted keys retain a single pair of brackets and LaTeX escapes prose around active citations', async () => {
  const { get, downloads } = session(false);
  await get('typst-editor').fire('input', '= Main 50%\nSee [@foo.bar]. More @foo.bar. A & B_1 #2 {x} `@code`\nGroup [@foo.bar; @Other].');
  await get('csl-select').fire('change', 'nature');
  for (const format of ['docx', 'pandoc', 'latex']) {
    await get('pub-format-select').fire('change', format);
    await get('btn-save-pub-file').fire();
    const { bytes } = downloads.at(-1)!;
    const source = new TextDecoder().decode(format === 'docx' ? (await readZip(bytes)).get('word/document.xml') : bytes);
    if (format === 'latex') {
      assert.ok(source.includes('\\section{Main 50\\%}'));
      assert.ok(source.includes('See \\cite{foo.bar}. More \\cite{foo.bar}. A \\& B\\_1 \\#2 \\{x\\} `@code`'));
      assert.match(source, /style=nature\]/);
      assert.ok(source.includes('Group \\cite{foo.bar,Other}.'));
    } else {
      assert.ok(source.includes('See [@foo.bar]. More [@foo.bar].'), format);
      assert.ok(source.includes('Group [@foo.bar; @Other].'), format);
    }
  }
});

test('an old bibliography cannot supersede a style change or disturb the active editor', async () => {
  const { io, get, state, refresh } = session();
  const editor = get('typst-editor');
  const first = deferred<string[][]>();
  io.bibliography = () => first.promise;
  const request = refresh();
  state.cslStyle = 'nature';
  io.bibliography = async () => [[], ['New sample']];
  await refresh();
  first.resolve([[], ['Old sample']]);
  await request;
  assert.deepEqual(state.rustCslBibLines, ['New sample']);
  assert.equal(get('typst-editor'), editor);
  assert.doesNotMatch(get('pub-output').textContent, /New sample|Old sample/);
});

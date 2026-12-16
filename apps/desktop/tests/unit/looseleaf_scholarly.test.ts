import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { crossrefItemToCandidate, type ScholarlySniffCandidate } from '../../src/crossref_core';
import * as htmlUtil from '../../src/html_util';
import * as icons from '../../src/icons';
import { externalHttpUrl } from '../../src/open_external';
import { MiniElement, MiniNode, parseHtml } from './ext_mini_dom';

type BrowserModule = typeof import('../../src/qiqqa_web_browser');
type Response = { candidates: ScholarlySniffCandidate[]; error: string | null };
const source = readFileSync(new URL('../../src/qiqqa_web_browser.ts', import.meta.url), 'utf8');
const script = new vm.Script(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText);

// Bind actual markup and event handlers without loading PDF.js through the
// sniffer. Only the request, browser launch, print and library are simulated.
class Control extends MiniElement {
  handlers = new Map<string, (e: object) => void>();
  classList = { toggle() {} };
  isConnected = true;
  disabled = false;
  focused = false;
  value: string;
  hidden: boolean;
  checked: boolean;
  title = '';
  dataset: { webToggle?: string; webImport?: string };
  constructor(el: MiniElement) {
    super(el.localName, el.attrs);
    this.value = el.getAttribute('value') ?? '';
    this.hidden = el.hasAttribute('hidden');
    this.checked = el.hasAttribute('checked');
    this.dataset = { webToggle: el.getAttribute('data-web-toggle') ?? undefined,
      webImport: el.getAttribute('data-web-import') ?? undefined };
    this.replace(el);
  }
  replace(el: MiniElement) {
    this.replaceChildren();
    this.childNodes = el.childNodes.map((child) => child instanceof MiniElement ? new Control(child) : child);
    for (const child of this.childNodes) child.parentElement = this;
  }
  replaceChildren() {
    for (const old of this.descendants()) (old as Control).isConnected = false;
    this.childNodes = [];
  }
  set innerHTML(markup: string) { this.replace(parseHtml(markup)); }
  get textContent() { return super.textContent; }
  set textContent(value: string) { this.childNodes = [new MiniNode(value)]; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  set id(value: string) { this.setAttribute('id', value); }
  appendChild(child: Control) {
    child.parentElement = this;
    this.childNodes.push(child);
  }
  remove() {
    const parent = this.parentElement;
    if (parent) parent.childNodes = parent.childNodes.filter(node => node !== this);
    this.parentElement = null;
    this.isConnected = false;
  }
  addEventListener(name: string, cb: (e: object) => void) { this.handlers.set(name, cb); }
  focus() { this.focused = true; }
  fire(name = 'click', key = '') {
    const handler = this.handlers.get(name);
    assert.ok(handler, name);
    handler({ key, preventDefault() {} });
  }
  type(value: string) { this.value = value; this.fire('input'); }
}

function fixture(initial = '') {
  const requests: { query: string; resolve: (response: Response) => void }[] = [];
  const urls: string[] = [];
  const imports: ScholarlySniffCandidate[] = [];
  const actions: string[] = [];
  const dependencies: Record<string, object> = {
    './html_util': htmlUtil, './icons': icons,
    './open_external': { externalHttpUrl, openExternal: (url: string) => urls.push(url) },
    './qiqqa_sniffer': { searchCrossref: (query: string) => new Promise<Response>((resolve) => {
      requests.push({ query, resolve });
    }) },
  };
  const browser = {} as BrowserModule;
  const body = new Control(parseHtml('<body><main id="app"><aside>Private Reader annotation</aside><section id="web-host"></section></main></body>').children[0]);
  const host = body.querySelector('#web-host') as Control;
  const classes = new Set<string>();
  const print = {
    pages: [] as Control[], signals: true, failed: false, warnings: [] as string[],
    listeners: new Set<() => void>(), timers: [] as (() => void)[],
    inPrintMode: () => classes.has('sw-printing'),
  };
  const document = {
    body, getElementById: (id: string) => body.querySelector('#' + id),
    documentElement: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } },
    createElement: (tag: string) => new Control(new MiniElement(tag, new Map())),
  };
  script.runInNewContext({
    exports: browser, require: (id: string) => dependencies[id], URL, document,
    window: {
      addEventListener: (e: string, fn: () => void) => e === 'afterprint' && print.listeners.add(fn),
      removeEventListener: (e: string, fn: () => void) => e === 'afterprint' && print.listeners.delete(fn),
      setTimeout: (fn: () => void) => print.timers.push(fn),
      print() {
        actions.push('print');
        const page = document.getElementById('sw-print-root');
        if (page instanceof Control && page.parentElement === body && print.inPrintMode()) print.pages.push(page);
        if (print.failed) throw new Error('No print dialog');
        if (print.signals) for (const listener of print.listeners) listener();
      },
    },
  });
  const state = browser.createDefaultWebBrowserState(initial);
  const mount = () => browser.renderQiqqaWebBrowserView(host as unknown as HTMLElement, state,
    () => assert.fail('unexpected shell redraw'), (r) => imports.push(r),
    (ident) => actions.push(ident ?? 'review'), (msg) => print.failed ? print.warnings.push(msg) : assert.fail(msg));
  const get = (selector: string) => {
    const result = host.querySelector(selector);
    assert.ok(result instanceof Control, selector);
    return result;
  };
  mount();
  return { get, host, mount, state, requests, urls, imports, actions, document, print, browser };
}

test('query and address have distinct actions, a live destination and no automatic requests', () => {
  const { get, host, mount, requests, urls, actions } = fixture();
  get('label[for=web-q-input]');
  get('label[for=web-url-input]');
  get('#web-q-input').fire('keydown', 'Enter');
  assert.match(get('#web-status').textContent, /Enter a title/);
  get('#web-q-input').type('A & B / café');
  get('[data-web-tab=scholar]').fire();
  const generated = 'https://scholar.google.com/scholar?q=A%20%26%20B%20%2F%20caf%C3%A9';
  assert.equal(get('#web-url-input').value, generated);
  assert.equal(get('#web-target-host').title, generated);
  assert.equal(get('#web-reset').hidden, true);
  const custom = 'https://example.org/paper?q=1&lang=en';
  get('#web-url-input').type(custom);
  assert.equal(get('#web-target-name').textContent, 'Custom address');
  assert.equal(get('#web-target-host').textContent, 'example.org');
  assert.equal(get('#web-target-host').title, custom);
  mount();
  assert.equal(get('#web-url-input').value, custom);
  get('#web-url-input').fire('keydown', 'Enter');
  get('#web-open-ext').fire();
  for (const bad of ['', 'javascript:alert(1)', 'https://user:pass@example.org/']) {
    get('#web-url-input').type(bad);
    assert.equal(get('#web-open-ext').disabled, true);
    assert.equal(get('#web-target-host').textContent, '');
    get('#web-url-input').fire('keydown', 'Enter');
    get('#web-open-ext').fire();
  }
  assert.equal(host.querySelector('a[href]'), null);
  get('#web-reset').fire();
  assert.equal(get('#web-target-name').textContent, 'Google Scholar');
  get('#web-open-ext').fire();
  assert.deepEqual(urls, [custom, custom, generated]);
  get('#web-grab-doi').fire();
  assert.equal(get('#web-print').disabled, true);
  get('#web-print').fire();
  assert.deepEqual(actions, ['review']);
  assert.equal(requests.length, 0);
  get('#web-q-input').fire('keydown', 'Enter');
  assert.equal(requests[0].query, 'A & B / café');
  assert.match(get('#web-status').textContent, /Searching Crossref/);
});

test('provider tabs have one keyboard stop, labelled preferences and a recoverable empty list', () => {
  const { get, host, state, mount, urls, requests } = fixture('lookup');
  const check = (id: string) => {
    const tab = get('[aria-selected=true]');
    assert.equal(tab.getAttribute('data-web-tab'), id);
    assert.equal(tab.focused, true);
    assert.equal(host.querySelectorAll('[role=tab][tabindex=0]').length, 1);
    assert.equal(get('[role=tabpanel]').getAttribute('aria-labelledby'), tab.getAttribute('id'));
  };
  for (const [key, id] of [['ArrowRight', 'scholar'], ['ArrowUp', 'crossref'], ['ArrowLeft', 'prefs'],
    ['ArrowDown', 'crossref'], ['End', 'prefs'], ['Home', 'crossref'], ['End', 'prefs']]) {
    get('[aria-selected=true]').fire('keydown', key);
    check(id);
  }
  get('label[for=web-ezproxy]');
  for (const bad of ['javascript:', 'https://example.org']) {
    get('#web-ezproxy').type(bad);
    assert.equal(get('#web-ezproxy').getAttribute('aria-invalid'), 'true');
    get('[data-web-tab=pubmed]').fire();
    get('#web-open-ext').fire();
    assert.deepEqual(urls, []);
    get('[data-web-tab=prefs]').fire();
  }
  const prefix = 'https://example.org/login?url=';
  get('#web-ezproxy').type(prefix);
  for (const s of state.searchers) {
    get(`label[for=web-choice-${s.id}]`);
    const checkbox = get(`#web-choice-${s.id}`);
    assert.equal(checkbox.checked, s.enabled);
    checkbox.checked = false;
    checkbox.fire('change');
  }
  assert.equal(host.querySelectorAll('[role=tab]').length, 1);
  const choice = get('#web-choice-pubmed');
  choice.checked = true;
  choice.fire('change');
  get('[data-web-tab=pubmed]').fire();
  get('#web-open-ext').fire();
  assert.deepEqual(urls, [prefix + 'https://pubmed.ncbi.nlm.nih.gov/?term=lookup']);
  state.activeTabId = 'dict';
  mount();
  assert.match(get('#web-url-input').value, /wiktionary.org\/wiki\/lookup/);
  assert.equal(state.searchers.find((s) => s.id === 'dict')?.enabled, false);
  assert.equal(requests.length, 0);
});

test('late responses, detached import buttons and a Reader query change cannot substitute another record', async () => {
  const { get, host, state, mount, requests, imports } = fixture('alpha');
  const candidate = (title: string) => crossrefItemToCandidate({ title: [title] }, new Set());
  const first = candidate('A previous result');
  const second = candidate('A study <img src=x> & review');
  get('#web-run-live').fire();
  get('#web-q-input').fire('keydown', 'Enter');
  mount();
  assert.equal(requests.length, 1);
  get('#web-q-input').type('beta');
  get('#web-q-input').type('alpha');
  get('#web-run-live').fire();
  mount();
  requests[1].resolve({ candidates: [first, second], error: null });
  await Promise.resolve();
  requests[0].resolve({ candidates: [], error: 'offline' });
  await Promise.resolve();
  assert.equal(host.querySelector('img'), null);
  assert.ok(get('#web-records').textContent.includes(second.title));
  assert.match(get('#web-status').textContent, /2 records/);
  const old = get('[data-web-import=1]');
  old.fire();
  assert.deepEqual(imports, [second]);
  get('#web-q-input').type('omega');
  assert.equal(host.querySelector('[data-web-import]'), null);
  get('#web-run-live').fire();
  requests[2].resolve({ candidates: [second, first], error: null });
  await Promise.resolve();
  old.fire();
  assert.deepEqual(imports, [second]);
  state.searchQuery = 'Reader selection';
  get('[data-web-import=1]').fire();
  mount();
  assert.equal(host.querySelector('[data-web-import]'), null);
  assert.deepEqual(imports, [second]);
});

test('no results and network failures have distinct states and support a retry', async () => {
  const { get, requests, imports } = fixture('words');
  get('#web-run-live').fire();
  requests[0].resolve({ candidates: [], error: null });
  await Promise.resolve();
  assert.match(get('#web-status').textContent, /No matches/);
  assert.equal(get('#web-run-live').disabled, false);
  get('#web-run-live').fire();
  requests[1].resolve({ candidates: [], error: 'Crossref could not be reached' });
  await Promise.resolve();
  assert.match(get('#web-status').textContent, /could not be reached.*Try again/);
  assert.equal(get('#web-run-live').disabled, false);
  assert.deepEqual(imports, []);
});

test('repeated Reader commands restore the requested address while ordinary redraws retain edits', () => {
  const { get, state, browser, mount, urls, requests } = fixture();
  const lookup = () => {
    browser.startReaderWebLookup(state, 'same word', 'dict');
    mount();
  };
  lookup();
  const requested = 'https://en.wiktionary.org/wiki/same%20word';
  assert.equal(get('#web-url-input').value, requested);
  get('#web-url-input').type('https://example.org/unrelated');
  mount();
  assert.equal(get('#web-target-name').textContent, 'Custom address');
  assert.equal(get('#web-url-input').value, 'https://example.org/unrelated');
  lookup();
  assert.equal(get('#web-url-input').value, requested);
  assert.equal(get('#web-reset').hidden, true);
  get('#web-open-ext').fire();
  assert.deepEqual(urls, [requested]);
  assert.equal(requests.length, 0);
});

test('print snapshots contain only the displayed Crossref metadata and omit provisional citation keys', async () => {
  const { get, requests, document, print, imports, mount } = fixture('A & B <study>');
  get('#web-url-input').type('https://example.org/private');
  get('#web-run-live').fire();
  assert.equal(get('#web-print').disabled, true);
  const candidates = Array.from({ length: 6 }, (_, i) => crossrefItemToCandidate({
    title: [`${i + 1}. Research <img src=x> & ${'methods '.repeat(140)}`],
    author: [{ family: 'Researcher' }], 'container-title': ['Journal of Methods'],
  }, new Set()));
  requests[0].resolve({ candidates, error: null });
  await Promise.resolve();
  const button = get('#web-print');
  assert.equal(button.disabled, false);
  assert.doesNotMatch(get('#web-records').textContent, /@researcher/);
  button.fire();
  assert.equal(print.pages.length, 1);
  const page = print.pages[0];
  assert.match(page.textContent, /6 records for “A & B <study>”/);
  assert.equal(page.querySelectorAll('li').length, 6);
  assert.equal(page.querySelectorAll('h2').at(-1)?.textContent, candidates[5].title);
  assert.match(page.textContent, /Journal of Methods/);
  assert.doesNotMatch(page.textContent, /Private Reader|example.org|Web address|Add to library|@researcher/);
  assert.equal(page.querySelector('img, button, input, select'), null);
  assert.equal(document.getElementById('sw-print-root'), null);
  assert.equal(print.inPrintMode(), false);
  assert.equal(print.listeners.size, 0);
  assert.ok(document.body.textContent.includes('Private Reader annotation'));
  get('[data-web-import=5]').fire();
  assert.deepEqual(imports, [candidates[5]]);
  mount();
  button.fire();
  get('#web-q-input').type('next query');
  assert.equal(get('#web-print').disabled, true);
  get('#web-print').fire();
  assert.equal(print.pages.length, 1);
});

test('print cleanup handles a webview without afterprint and a failed print dialog', async () => {
  const { get, requests, document, print } = fixture('review');
  get('#web-run-live').fire();
  requests[0].resolve({ candidates: [crossrefItemToCandidate({ title: ['Study'] }, new Set())], error: null });
  await Promise.resolve();
  print.signals = false;
  get('#web-print').fire();
  assert.equal(print.inPrintMode(), true);
  get('#web-print').fire();
  assert.equal(print.pages.length, 1);
  print.timers.shift()!();
  assert.equal(document.getElementById('sw-print-root'), null);
  assert.equal(print.inPrintMode(), false);
  assert.equal(print.listeners.size, 0);
  print.failed = true;
  get('#web-print').fire();
  assert.match(print.warnings[0], /Could not open print preview/);
  assert.equal(document.getElementById('sw-print-root'), null);
  assert.equal(print.inPrintMode(), false);
  assert.equal(print.listeners.size, 0);
});

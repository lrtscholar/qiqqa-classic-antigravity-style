import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { DocRecord, SrsCardItem } from '../../src/bridge';
import { addCardsToStudio } from '../../src/knowledge_productivity_suites';
import { invalidateKnowledgeSuiteCache, loadSuiteState } from '../../src/knowledge_state';
import { KNOWLEDGE_KEY } from '../../src/knowledge_store_lock';
import { resetLocalStoreForTests } from '../../src/local_store';
import { mountPractice } from '../../src/research_practice';
import { activeProject, patchProject, researchLibrary, saveEvidencePatch, type Evidence } from '../../src/research_project';
import type { Studio } from '../../src/research_shared';
import { MiniElement, MiniNode, parseHtml } from './ext_mini_dom';

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  resetLocalStoreForTests();
  invalidateKnowledgeSuiteCache();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
});

// Bind the actual Practice handlers to their rendered markup. Only the small
// set of editing and focus operations used by this panel needs a DOM shim.
class Control extends MiniElement {
  handlers = new Map<string, () => unknown>();
  isConnected = true;
  focused = false;
  selected = '';
  value: string;
  hidden: boolean;
  dataset: { rating?: string };
  constructor(el: MiniElement) {
    super(el.localName, el.attrs);
    this.value = el.localName === 'textarea' ? el.textContent : '';
    this.hidden = el.hasAttribute('hidden');
    this.dataset = { rating: el.getAttribute('data-rating') ?? undefined };
    this.replace(el);
  }
  replace(el: MiniElement) {
    for (const old of this.descendants()) (old as Control).isConnected = false;
    this.childNodes = el.childNodes.map((child) => child instanceof MiniElement ? new Control(child) : child);
    for (const child of this.childNodes) child.parentElement = this;
  }
  set innerHTML(markup: string) { this.replace(parseHtml(markup)); }
  get textContent() { return super.textContent; }
  set textContent(value: string) { this.childNodes = [new MiniNode(value)]; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  addEventListener(name: string, cb: () => unknown) { this.handlers.set(name, cb); }
  focus() { this.focused = true; }
  select() { this.selected = this.value; }
  get(selector: string) {
    const control = this.querySelector(selector);
    assert.ok(control instanceof Control, selector);
    return control;
  }
  async fire(name = 'click') {
    const cb = this.handlers.get(name);
    assert.ok(cb, name);
    await cb();
  }
}

const card = (id: string, front: string, back: string, reps = 0): SrsCardItem => ({
  id, deck_id: 'Default', card_kind: 'basic', source_label: 'Practice', front, back, reps, stability: 0, difficulty: 5,
});
const answer = 'My first answer <keep> & copy';

async function practice(libraryId: string, waitForWriter = async () => {}) {
  const doc = { id: 'source', title: 'A study', citekey: 'Study' } as DocRecord;
  const entry: Evidence = {
    id: 'passage', docId: doc.id, title: doc.title, text: 'Initial text', claim: 'A claim',
    interpretation: '', stance: 'supports', checked: true, kind: 'Reading note', createdAt: '',
  };
  const read = () => activeProject(researchLibrary(libraryId));
  assert.ok(patchProject(libraryId, read(), saveEvidencePatch(read(), entry)).ok);
  const host = new Control(parseHtml('<main></main>').children[0]);
  const events = { refreshes: 0, ratings: 0, cards: 0, rejected: 0, opened: 0 };
  const studio: Studio = {
    project: read(), byId: new Map([[doc.id, doc]]),
    options: {
      libraryId, isCurrent: () => true, refreshSources: async () => {},
      sourceVerifier: (linked) => {
        const title = linked.get(doc.id)?.title;
        return async (commit) => title === doc.title && commit();
      },
      onOpen: () => { events.opened++; },
      onCard: async (_doc, front, back, id, verify) => {
        events.cards++;
        await waitForWriter();
        try {
          await addCardsToStudio([card('research-card-' + id, front, back)], ['research-studio'], verify);
        } catch (error) {
          assert.match(String(error), /latest evidence and source/);
          events.rejected++;
        }
      },
    } as Studio['options'],
    refresh: () => {
      events.refreshes++;
      studio.project = read();
      mountPractice(host as unknown as HTMLElement, studio);
      return studio;
    },
    save: async (patch, _ids, _preflight, verify) => {
      events.ratings++;
      await waitForWriter();
      assert.ok(verify);
      return verify(() => {
        const result = patchProject(libraryId, studio.project, patch);
        if (result.ok) studio.project = result.project;
        return result.ok;
      });
    },
  } as Studio;
  mountPractice(host as unknown as HTMLElement, studio);
  const field = host.get('[data-answer]');
  field.value = answer;
  await field.fire('input');
  await host.get('[data-show]').fire();
  const correct = () => {
    const shown = read();
    assert.ok(patchProject(libraryId, shown, saveEvidencePatch(shown, { ...entry, text: 'Corrected text' })).ok);
  };
  return { host, doc, field, read, correct, events };
}

test('Practice keeps the answer selectable when a peer corrected the passage before the rating click', async () => {
  const { host, field, events, correct, read } = await practice('before-click');
  correct();
  await host.get('button[data-rating=recalled]').fire();
  assert.equal(events.ratings, 0);
  assert.equal(events.refreshes, 0);
  assert.equal(host.get('[data-answer]'), field);
  assert.match(host.get('[role=alert]').textContent, /Could not save this rating/);
  assert.equal(host.get('[data-review-latest]').focused, true);
  await host.get('[data-select-answer]').fire();
  assert.equal(field.selected, answer);
  await host.get('[data-source]').fire();
  await host.get('[data-card]').fire();
  assert.equal(events.opened + events.cards + events.refreshes, 0);
  assert.deepEqual(read().reviews, []);
  await host.get('[data-review-latest]').fire();
  assert.equal(events.refreshes, 1);
  assert.equal(host.get('[data-answer]').value, '');
  assert.equal(host.get('[data-earlier-answer]').value, answer);
  await host.get('[data-show]').fire();
  assert.equal(host.get('.rs-passage').textContent, 'Corrected text');
  await host.get('button[data-rating=recalled]').fire();
  assert.equal(read().reviews[0].answer, '');
  assert.equal(read().reviews[0].rating, 'recalled');
});

test('Practice retains the answer if a correction wins while the rating waits for the project writer', async () => {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const { host, events, correct, read } = await practice('rating-wait', () => wait);
  const pending = host.get('button[data-rating=recalled]').fire();
  assert.equal(events.ratings, 1);
  correct();
  release();
  await pending;
  assert.equal(events.refreshes, 0);
  assert.deepEqual(read().reviews, []);
  assert.equal(host.get('[data-answer]').value, answer);
  assert.equal(host.get('[data-review-latest]').focused, true);
  assert.equal(host.get('[data-solution]').getAttribute('aria-busy'), null);
});

for (const change of ['passage', 'source']) {
  test('Practice rechecks a changed ' + change + ' inside the flashcard writer and a fresh retry preserves history', async () => {
    await addCardsToStudio([card('known', 'Earlier', 'Kept', 6)]);
    const before = storage.get(KNOWLEDGE_KEY);
    let queued!: () => void, resume!: () => void;
    const waiting = new Promise<void>((resolve) => { queued = resolve; });
    const held = new Promise<void>((resolve) => { resume = resolve; });
    const { host, doc, field, events, correct } = await practice('waiting-' + change, () => { queued(); return held; });
    const button = host.get('[data-card]');
    const pending = button.fire();
    await waiting;
    assert.equal(button.getAttribute('aria-busy'), 'true');
    await button.fire();
    await host.get('button[data-rating=recalled]').fire();
    if (change === 'passage') correct();
    else doc.title = 'Revised title';
    resume();
    await pending;
    assert.equal(button.getAttribute('aria-busy'), null);
    assert.equal(events.cards, 1);
    assert.equal(events.rejected, 1);
    assert.equal(events.refreshes + events.ratings, 0);
    assert.equal(storage.get(KNOWLEDGE_KEY), before);
    assert.match(host.get('[role=alert]').textContent, /Could not create a flashcard/);
    assert.equal(field.value, answer);
    await host.get('[data-review-latest]').fire();
    await host.get('[data-show]').fire();
    await host.get('[data-card]').fire();
    const stored = storage.get(KNOWLEDGE_KEY);
    const cards = loadSuiteState().anki.cards;
    assert.equal(cards.length, 2);
    assert.equal(cards[0].id, 'research-card-passage');
    if (change === 'passage') {
      assert.match(cards[0].back, /Corrected text/);
      assert.doesNotMatch(cards[0].back, /Initial text/);
    } else assert.match(cards[0].front, /Revised title/);
    assert.equal(cards[1].reps, 6);
    await host.get('[data-card]').fire();
    assert.equal(storage.get(KNOWLEDGE_KEY), stored);
  });
}

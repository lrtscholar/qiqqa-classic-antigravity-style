
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { EXT_DIR, loadExtension } from './ext_harness';
import { startWorker } from './ext_worker_harness';

const jobRequest = {
  type: 'FOLIO_START_JOB',
  job: {
    tabId: 7, adapterId: 'generic', pageUrl: 'https://example.org/results',
    target: { tags: [], collectionId: 'original' }, items: [{ key: 'first', title: 'First paper' }],
  },
};
const raw = { raw: { format: 'ris', text: 'TY  - JOUR\nTI  - First paper\nER  - \n' } };

test('the worker reserves the batch before fetching a publisher record', async () => {
  const order: string[] = [];
  const w = startWorker({
    storage: { folioToken: 't' },
    tab: () => {
      order.push('publisher');
      return raw;
    },
    desktop: (path, body) => {
      order.push(path);
      if (path === 'reserveSession') return { status: 200, json: { sessionID: body.sessionID } };
      if (path === 'saveItems') {
        assert.equal(body.reservedSession, true);
        return { status: 201, json: { items: [{ key: 'first', status: 'saved' }] } };
      }
      return undefined;
    },
  });
  assert.equal((await w.send(jobRequest)).ok, true);
  await w.until((s) => s.folioJob.items[0].docStatus === 'saved', 'the first record to save');
  assert.deepEqual(order.slice(0, 3), ['reserveSession', 'publisher', 'saveItems']);
});

test('a rejected reservation starts no job and a lost reservation pauses it', async () => {
  const rejected = startWorker({
    tab: () => raw,
    desktop: () => ({ status: 409, json: { error: 'Collection unavailable' } }),
  });
  assert.equal((await rejected.send(jobRequest)).error, 'Collection unavailable');
  assert.equal(rejected.store.folioJob, undefined);
  assert.deepEqual(rejected.tabMessages, []);

  const lost = startWorker({
    tab: () => raw,
    desktop: (path, body) => path === 'reserveSession'
      ? { status: 200, json: { sessionID: body.sessionID } }
      : { status: 409, json: { error: 'SESSION_NOT_FOUND' } },
  });
  assert.equal((await lost.send(jobRequest)).ok, true);
  await lost.until((s) => s.folioJob.status === 'paused', 'the missing desktop session to pause');
  assert.match(lost.store.folioJob.pauseReason, /no longer has this save session/);
  assert.equal(lost.store.folioJob.items[0].attempts, 0);
});

test('filing warnings survive progress and clear after successful same-target retarget', async () => {
  const FC = await loadExtension();
  const job = FC.Job.create({ ...jobRequest.job, id: 'job' });
  job.status = 'paused';
  job.reservedSession = true;
  const warned = { key: 'first', status: 'saved', filingError: 'Could not file the saved item.' };
  FC.Job.recordSaved(job, 0, warned);
  assert.equal(job.items[0].filingError, warned.filingError);
  // Raw items may only report the warning after the desktop binds them.
  FC.Job.recordSaved(job, 0, { status: 'pending' });
  FC.Job.applyProgress(job, { items: [warned] });
  assert.equal(job.items[0].docStatus, 'saved');
  assert.equal(job.items[0].filingError, warned.filingError);
  const w = startWorker({
    storage: { folioJob: job },
    tab: () => raw,
    desktop: (path, body) => path === 'updateSession'
      ? { status: 200, json: { target: body.target, items: [{ key: 'first', status: 'saved' }] } }
      : undefined,
  });
  assert.equal((await w.send({ type: 'FOLIO_JOB_CONTROL', action: 'retarget', target: job.target })).ok, true);
  assert.equal(w.store.folioJob.items[0].filingError, '');
  assert.equal(w.store.folioJob.items[0].docStatus, 'saved');
});

class PopupElement {
  children: (PopupElement | string)[] = [];
  attributes = new Map<string, string>();
  events = new Map<string, () => Promise<void>>();
  value = '';
  textContent = '';
  disabled = false;
  open = false;
  hidden = false;
  style = { width: '' };
  classList = { toggle: () => {} };

  addEventListener(name: string, handler: () => Promise<void>) {
    this.events.set(name, handler);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'value') this.value = value;
  }
  append(child: PopupElement | string) {
    this.children.push(child);
  }
  replaceChildren(...children: PopupElement[]) {
    this.children = children;
    this.value = children.find((el) => el.attributes.has('selected'))?.value ?? children[0]?.value ?? '';
  }
}

test('the popup only offers collections from its job and preserves the target on an older desktop', async () => {
  const FC = await loadExtension();
  const elements = new Map<string, PopupElement>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, new PopupElement());
    return elements.get(id)!;
  };
  const calls: string[] = [];
  const targets: { collectionId?: string }[] = [];
  let supportsScope = true;
  const ctx = vm.createContext({
    FolioCapture: FC,
    document: { getElementById: element, createElement: () => new PopupElement() },
    chrome: {
      storage: { onChanged: { addListener: () => {} }, local: { get: async () => ({ folioToken: 't' }) } },
      runtime: { sendMessage: async (msg: { target: { collectionId?: string } }) => {
        targets.push(msg.target);
        return { ok: true };
      } },
    },
    fetch: async (url: string) => {
      calls.push(url);
      const scoped = url.includes('?sessionID=') && supportsScope;
      const sessionId = new URL(url).searchParams.get('sessionID');
      return { ok: true, json: async () => ({
        collections: scoped
          ? [{ id: 'original', name: 'Original library' }, { id: 'new', name: 'New folder' }]
          : [{ id: 'other', name: 'Currently active library' }],
        sessionID: scoped ? sessionId : undefined,
      }) };
    },
  });
  // Keep the real rendering and event handlers without startup's unrelated browser setup.
  const source = readFileSync(join(EXT_DIR, 'popup.js'), 'utf8');
  assert.match(source, /\ninit\(\);\s*$/);
  vm.runInContext(source.replace(/\ninit\(\);\s*$/, ''), ctx);
  const job = FC.Job.create({ ...jobRequest.job, id: 'job' });
  await ctx.fillCollections(element('collection'));
  ctx.showProgress(job);
  await ctx.fillCollections(element('rt-collection'), 'original', job.sessionId);
  assert.deepEqual(element('rt-collection').children.map((el) => typeof el === 'string' ? el : el.value), ['', 'original', 'new']);
  assert.equal(element('rt-collection').disabled, false);
  assert.match(calls[1], /\/collections\?sessionID=job$/);

  supportsScope = false;
  const oldJob = FC.Job.create({ ...jobRequest.job, id: 'older' });
  ctx.showProgress(oldJob);
  await ctx.fillCollections(element('rt-collection'), 'original', oldJob.sessionId);
  assert.deepEqual(element('rt-collection').children.map((el) => typeof el === 'string' ? el : el.value), ['', 'original']);
  assert.equal(element('rt-collection').disabled, true);
  element('rt-collection').value = '';
  await element('rt-apply').events.get('click')!();
  assert.equal(targets.at(-1)?.collectionId, 'original');
});


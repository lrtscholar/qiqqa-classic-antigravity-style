import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { localYmd } from '../../src/date_local';
import {
  FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY, finishIfDue, focusWeek, idleTimer, initialFocusSessions,
  loadFocusRun, loadFocusSessions, millisecondsLeft, sameFocusRun, saveFocusRun, saveFocusSessions,
  startOrPause,
} from '../../src/focus_clock';
import { MUSIC_SAMPLE_RATE, renderFocusMusic } from '../../src/focus_music';
import { getFocusSoundscapeState, setFocusSoundscape, setFocusSoundscapeVolume, stopFocusSoundscape } from '../../src/focus_soundscape';
import { onLocalStoreProblem, resetLocalStoreForTests } from '../../src/local_store';
import { loadHomeHubState, saveHomeHubState } from '../../src/qiqqa_start_hub_state';

const legacy = () => ({ focusPresetMinutes: 25, focusMinutesLoggedToday: 0, focusSessionsCompleted: 0 });
const start = new Date(2026, 11, 10, 22, 0).getTime();
const date = localYmd(new Date(start));
let data: Map<string, string>;
let messages: string[];
let failWriteTo: string;

beforeEach(() => {
  data = new Map();
  messages = [];
  failWriteTo = '';
  resetLocalStoreForTests();
  onLocalStoreProblem((message) => messages.push(message));
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failWriteTo === key) throw new DOMException('full', 'QuotaExceededError');
        data.set(key, value);
      },
    },
  });
});

test('focus starts empty, preserves genuine legacy totals exactly once, and honors a custom preset', () => {
  assert.deepEqual(loadFocusSessions(legacy).days, {});
  const imported = loadFocusSessions(() => ({
    focusDateYmd: date, focusPresetMinutes: 50, focusMinutesLoggedToday: 65, focusSessionsCompleted: 3,
  }));
  assert.equal(imported.focusMinutes, 50);
  assert.deepEqual(imported.days[date], { minutes: 65, count: 3 });
  assert.equal(saveFocusSessions({ ...imported, focusMinutes: 72, volume: 0, dailyTarget: 0 }), true);
  const saved = loadFocusSessions(() => { throw new Error('legacy totals would be double counted'); });
  assert.equal(saved.volume, 0);
  assert.equal(saved.dailyTarget, 0);
  assert.equal(millisecondsLeft(idleTimer(), saved, start), 72 * 60_000);
  assert.equal(millisecondsLeft(idleTimer('break'), saved, start), 5 * 60_000);
});

test('late callbacks, pauses, restarts and changed preferences preserve the actual countdown', () => {
  const st = initialFocusSessions();
  const running = startOrPause(idleTimer(), st, start);
  const end = start + 25 * 60_000;
  assert.equal(running.session?.endsAt, end);
  assert.equal(millisecondsLeft(running, st, start - 60_000), 25 * 60_000);
  assert.equal(millisecondsLeft(running, st, start + 37_432), 25 * 60_000 - 37_432);
  saveFocusRun(running);
  const loaded = loadFocusRun();
  assert.ok(sameFocusRun(loaded, running));
  const paused = startOrPause(loaded, st, start + 37_432);
  assert.equal(paused.session?.endsAt, null);
  assert.equal(millisecondsLeft(paused, st, start + 5_000_000), 25 * 60_000 - 37_432);
  assert.ok(!sameFocusRun(paused, running));
  saveFocusRun(paused);
  const resumed = startOrPause(loadFocusRun(), { ...st, focusMinutes: 50 }, start + 100_000);
  assert.equal(resumed.session?.minutes, 25);
  assert.equal(resumed.session?.id, running.session?.id);
  assert.equal(resumed.session?.endsAt, end + 100_000 - 37_432);
  assert.equal(millisecondsLeft(resumed, st, end + 100_000), 0);
  assert.equal(startOrPause(resumed, st, end + 100_000), resumed);
  assert.ok(!sameFocusRun(idleTimer(), idleTimer('break')));
});

test('a Home edit after an upgrade retains the last legacy sprint on its recorded day', () => {
  const ymd = '2020-12-23';
  data.set('folio_home_hub_v10', JSON.stringify({
    focusDateYmd: ymd, focusPresetMinutes: 10, focusMinutesLoggedToday: 35, focusSessionsCompleted: 2,
  }));
  saveHomeHubState({ ...loadHomeHubState(), quoteIdx: 2 });
  const settings = loadFocusSessions(loadHomeHubState);
  assert.equal(settings.focusMinutes, 10);
  assert.deepEqual(settings.days, { [ymd]: { minutes: 35, count: 2 } });
});

test('a delayed finish credits the deadline date in local time and offers a break without running it', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  const dates: string[] = [];
  const record = (ymd: string) => dates.push(ymd);
  assert.equal(finishIfDue(run, st, start + 25 * 60_000 - 1, record).status, 'pending');
  assert.equal(data.size, 0);
  const nextMorning = start + 12 * 60 * 60_000;
  assert.equal(finishIfDue(run, st, nextMorning, record).status, 'completed');
  assert.deepEqual(loadFocusRun(), idleTimer('break'));
  const history = loadFocusSessions(legacy);
  assert.equal(history.days[date].minutes, 25);
  assert.equal(history.days[date].count, 1);
  assert.deepEqual(dates, [date]);
  assert.equal(finishIfDue(run, history, nextMorning, record).status, 'completed');
  assert.deepEqual(dates, [date]);
  const rest = startOrPause(loadFocusRun(), st, nextMorning);
  assert.equal(finishIfDue(rest, history, nextMorning + 5 * 60_000, record).status, 'completed');
  assert.deepEqual(loadFocusRun(), idleTimer());
  assert.deepEqual(loadFocusSessions(legacy), history);
  assert.deepEqual(dates, [date]);
});

test('a focus session that runs past midnight appears on the new day', () => {
  const st = initialFocusSessions();
  const late = new Date(2026, 11, 31, 23, 56).getTime();
  const run = startOrPause(idleTimer(), st, late);
  const at = late + 25 * 60_000;
  finishIfDue(run, st, at, () => {});
  assert.equal(loadFocusSessions(legacy).days['2027-01-01'].minutes, 25);
  const next = startOrPause(idleTimer(), st, at);
  finishIfDue(next, loadFocusSessions(legacy), at + 25 * 60_000, () => {});
  assert.equal(loadFocusSessions(legacy).days['2027-01-01'].minutes, 50);
  assert.equal(loadFocusSessions(legacy).days['2027-01-01'].count, 2);
});

test('quota failure before crediting the session leaves the clock retryable', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  saveFocusRun(run);
  failWriteTo = FOCUS_SESSIONS_KEY;
  const due = start + 25 * 60_000;
  assert.equal(finishIfDue(run, st, due, () => assert.fail('no credit yet')).status, 'unsaved');
  assert.deepEqual(loadFocusRun(), run);
  assert.deepEqual(loadFocusSessions(legacy).days, {});
  assert.match(messages[0], /storage area is full/);
  failWriteTo = '';
  assert.equal(finishIfDue(loadFocusRun(), st, due, () => {}).status, 'completed');
  assert.equal(loadFocusSessions(legacy).days[date].minutes, 25);
});

test('a failed clock reset never doubles the saved minutes or the activity pulse on retry', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  saveFocusRun(run);
  failWriteTo = FOCUS_RUN_KEY;
  const due = start + 25 * 60_000;
  let pulses = 0;
  assert.equal(finishIfDue(run, st, due, () => pulses++).status, 'unsaved');
  assert.deepEqual(loadFocusRun(), run);
  assert.equal(loadFocusSessions(legacy).days[date].count, 1);
  failWriteTo = '';
  assert.equal(finishIfDue(loadFocusRun(), loadFocusSessions(legacy), due, () => pulses++).status, 'completed');
  assert.equal(pulses, 1);
  assert.equal(loadFocusSessions(legacy).days[date].minutes, 25);
  assert.deepEqual(loadFocusRun(), idleTimer('break'));
});

test('a retry in a different time zone still recognizes the original completion', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  st.days['2026-12-11'] = { minutes: 25, count: 1, lastId: run.session!.id };
  saveFocusSessions(st);
  const done = finishIfDue(run, st, start + 30 * 60_000, () => assert.fail('already credited'));
  assert.equal(done.status, 'completed');
  assert.deepEqual(loadFocusSessions(legacy).days, st.days);
});

test('focus history shows seven consecutive local dates with actual minutes, including quiet days', () => {
  const st = initialFocusSessions();
  st.days['2026-03-08'] = { minutes: 50, count: 1 };
  st.days['2026-03-02'] = { minutes: 60, count: 2 };
  const week = focusWeek(st, new Date(2026, 2, 10, 0, 5));
  assert.deepEqual(week.map((d) => d.ymd), [4, 5, 6, 7, 8, 9, 10].map((d) => `2026-03-${String(d).padStart(2, '0')}`));
  assert.deepEqual(week.map((d) => d.value), [0, 0, 0, 0, 50, 0, 0]);
});

test('bad active sessions and invalid focus history are preserved and never create a false finish', () => {
  data.set(FOCUS_RUN_KEY, JSON.stringify({
    phase: 'focus', session: { minutes: 25, remainingMs: -1, id: 'bad', endsAt: 12 },
  }));
  data.set(FOCUS_SESSIONS_KEY, JSON.stringify({ ...initialFocusSessions(), days: { '2026-02-29': { count: 1, minutes: 90 } } }));
  assert.deepEqual(loadFocusRun(), idleTimer());
  assert.deepEqual(loadFocusSessions(legacy).days, {});
  assert.equal([...data.keys()].filter((key) => key.includes('__unreadable_')).length, 2);
  assert.equal(messages.length, 2);
});

test('volume reaches true silence, is clamped, and ignores non-finite inputs', () => {
  setFocusSoundscapeVolume(-1);
  assert.equal(getFocusSoundscapeState().volume, 0);
  setFocusSoundscapeVolume(Number.NaN);
  assert.equal(getFocusSoundscapeState().volume, 0);
  setFocusSoundscapeVolume(2);
  assert.equal(getFocusSoundscapeState().volume, 1);
  assert.equal(getFocusSoundscapeState().mode, 'off');
});

test('audio starts only on request, reaches zero gain, and releases suspended or stopped graphs', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const gain = { value: 1 };
  let state = 'suspended';
  let opened = 0;
  let stopped = 0;
  let disconnected = 0;
  let closed = 0;
  class TestAudio {
    constructor() { opened++; }
    get state() { return state; }
    createGain() { return { gain, connect() {}, disconnect() { disconnected++; } }; }
    createChannelMerger() { return { connect() {} }; }
    createOscillator() {
      return { frequency: { value: 0 }, connect() {}, start() {}, stop() { stopped++; } };
    }
    async resume() { /* The first resume request leaves the audio suspended. */ }
    async close() { closed++; }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: TestAudio } });
  try {
    setFocusSoundscapeVolume(0.25);
    assert.equal(opened, 0);
    assert.equal(await setFocusSoundscape('gamma_40hz'), false);
    assert.equal(getFocusSoundscapeState().mode, 'off');
    assert.equal(closed, 1);
    state = 'running';
    assert.equal(await setFocusSoundscape('gamma_40hz'), true);
    assert.equal(gain.value, 0.25 * 0.35);
    setFocusSoundscapeVolume(0);
    assert.equal(gain.value, 0);
    stopFocusSoundscape();
    stopFocusSoundscape();
    assert.deepEqual({ opened, stopped, disconnected, closed }, { opened: 2, stopped: 4, disconnected: 2, closed: 2 });
  } finally {
    stopFocusSoundscape();
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

for (const track of ['quiet_keys', 'low_tide'] as const) {
  test(`${track} renders a finite, audible, unclipped original loop without a seam`, () => {
    const buffer = renderFocusMusic(track);
    assert.ok(buffer.length >= 45 * MUSIC_SAMPLE_RATE);
    let peak = 0;
    let sum = 0;
    let maxStep = 0;
    let previous = buffer[buffer.length - 1];
    for (const sample of buffer) {
      peak = Math.max(peak, Math.abs(sample));
      sum += sample * sample;
      maxStep = Math.max(maxStep, Math.abs(sample - previous));
      previous = sample;
    }
    assert.ok(peak < 1 && Math.sqrt(sum / buffer.length) > 0.02);
    assert.ok(maxStep < 0.1);
    assert.ok(Math.abs(buffer[0] - previous) < 0.005);
  });
}

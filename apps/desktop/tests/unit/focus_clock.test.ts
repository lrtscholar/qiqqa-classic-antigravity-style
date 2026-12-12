import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { localYmd } from '../../src/date_local';
import { focusTimerRevision, FOCUS_TIMER_LOCK } from '../../src/focus_revision';
import { restoredRevisions } from '../../src/studio_vault_core';
import {
  FOCUS_PREFERENCES_KEY, FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY, finishIfDue, focusWeek, idleTimer, initialFocusSessions,
  loadFocusRun, loadFocusSessions, millisecondsLeft, sameFocusRun, saveFocusRun, saveFocusPreferences,
  startOrPause,
} from '../../src/focus_clock';
import { MUSIC_SAMPLE_RATE, renderFocusMusic } from '../../src/focus_music';
import {
  FOCUS_GOAL_KEY, FOCUS_PROD_KEY, FOCUS_SCRATCHPAD_KEY, loadFocusProductivityState,
  parkDistraction, readScratchpad, recordResearchActivityPulse, render365DayContributionHeatmapHtml,
  restoreParkedDistraction, unparkDistraction,
  saveFocusIntention, saveScratchpadDraft,
} from '../../src/focus_productivity';
import { getFocusSoundscapeState, setFocusSoundscape, setFocusSoundscapeVolume, stopFocusSoundscape } from '../../src/focus_soundscape';
import { onLocalStoreChange, onLocalStoreProblem, resetLocalStoreForTests } from '../../src/local_store';
import { loadHomeHubState, saveHomeHubState } from '../../src/qiqqa_start_hub_state';

const legacy = () => ({ focusPresetMinutes: 25, focusMinutesLoggedToday: 0, focusSessionsCompleted: 0 });
const start = new Date(2026, 11, 10, 22, 0).getTime();
const date = localYmd(new Date(start));
let data: Map<string, string>;
let messages: string[];
let failWriteTo: string;
let failReadFrom: string;
let beforeWrite: ((key: string) => void) | undefined;

beforeEach(() => {
  data = new Map();
  messages = [];
  failWriteTo = '';
  failReadFrom = '';
  beforeWrite = undefined;
  resetLocalStoreForTests();
  onLocalStoreProblem((message) => messages.push(message));
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => {
        if (key === failReadFrom) throw new Error('read unavailable');
        return data.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (failWriteTo === key) throw new DOMException('full', 'QuotaExceededError');
        beforeWrite?.(key);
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
  data.set(FOCUS_SESSIONS_KEY, JSON.stringify(imported));
  assert.equal(saveFocusPreferences({ focusMinutes: 72, volume: 0, dailyTarget: 0 }), true);
  const saved = loadFocusSessions(() => { throw new Error('legacy totals would be double counted'); });
  assert.equal(saved.volume, 0);
  assert.equal(saved.dailyTarget, 0);
  assert.equal(millisecondsLeft(idleTimer(), saved, start), 72 * 60_000);
  assert.equal(millisecondsLeft(idleTimer('break'), saved, start), 5 * 60_000);
});

for (const key of [FOCUS_SESSIONS_KEY, FOCUS_PREFERENCES_KEY]) {
  test(`a failed read of ${key} cannot reset a muted volume or erase the last readable totals`, () => {
    const initial = initialFocusSessions();
    initial.days[date] = { minutes: 50, count: 2 };
    if (key === FOCUS_SESSIONS_KEY) initial.volume = 0;
    else saveFocusPreferences({ volume: 0 });
    data.set(FOCUS_SESSIONS_KEY, JSON.stringify(initial));
    const shown = loadFocusSessions();
    failReadFrom = key;
    const next = loadFocusSessions(undefined, shown);
    assert.equal(next.volume, 0);
    assert.deepEqual(next.days[date], { minutes: 50, count: 2 });
    if (key === FOCUS_PREFERENCES_KEY) {
      const run = startOrPause(idleTimer(), next, start);
      saveFocusRun(run);
      assert.equal(finishIfDue(run, start + 25 * 60_000).status, 'completed');
      assert.equal(loadFocusSessions(undefined, next).days[date].minutes, 75);
    } else {
      assert.equal(saveFocusPreferences({ dailyTarget: 90 }), true);
      assert.equal(loadFocusSessions(undefined, next).dailyTarget, 90);
    }
  });
}

for (const interrupted of ['preference', 'completion']) {
  test(`overlapping ${interrupted} commit cannot erase settings, totals or activity points`, () => {
    const run = startOrPause(idleTimer(), initialFocusSessions(), start);
    saveFocusRun(run);
    const due = start + 25 * 60_000;
    const savePreference = () => saveFocusPreferences({ volume: 0, dailyTarget: 45 });
    const complete = () => finishIfDue(run, due).status === 'completed';
    const key = interrupted === 'preference' ? FOCUS_PREFERENCES_KEY : FOCUS_SESSIONS_KEY;
    let nested = false;
    beforeWrite = (writing) => {
      if (writing !== key) return;
      beforeWrite = undefined;
      nested = interrupted === 'preference' ? complete() : savePreference();
    };
    assert.equal(interrupted === 'preference' ? savePreference() : complete(), true);
    assert.equal(nested, true);
    const settings = loadFocusSessions();
    assert.equal(settings.volume, 0);
    assert.equal(settings.dailyTarget, 45);
    assert.equal(settings.days[date].minutes, 25);
    assert.equal(settings.days[date].count, 1);
    assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 3);
    assert.deepEqual(loadFocusRun(), idleTimer('break'));
    assert.deepEqual(JSON.parse(data.get(FOCUS_PREFERENCES_KEY)!), { volume: 0, dailyTarget: 45 });
  });
}

for (const key of ['folio_home_hub_v10', 'folio_home_hub_v7']) {
  test(`an unreadable ${key} defers migration without hiding history or losing the due session`, () => {
    if (key === 'folio_home_hub_v10') {
      data.set('folio_home_hub_v7', JSON.stringify({
        focusDateYmd: date, focusMinutesLoggedToday: 10, focusSessionsCompleted: 1,
      }));
    }
    const raw = JSON.stringify({
      focusDateYmd: date, focusMinutesLoggedToday: 50, focusSessionsCompleted: 2, focusPresetMinutes: 50,
    });
    data.set(key, raw);
    failReadFrom = key;
    const unavailable = loadHomeHubState();
    assert.equal(unavailable.focusHistoryUnavailable, true);
    assert.equal(saveHomeHubState({ ...unavailable, quoteIdx: 3 }), false);
    assert.deepEqual(loadFocusSessions(loadHomeHubState).days, {});
    assert.equal(saveFocusPreferences({ volume: 0.2 }), true);
    assert.equal(data.has(FOCUS_SESSIONS_KEY), false);
    const run = startOrPause(idleTimer(), initialFocusSessions(), start);
    saveFocusRun(run);
    const due = start + 25 * 60_000;
    assert.equal(finishIfDue(run, due, loadHomeHubState).status, 'unsaved');
    assert.deepEqual(loadFocusRun(), run);
    assert.equal(data.get(key), raw);
    assert.equal(data.has(FOCUS_SESSIONS_KEY), false);
    failReadFrom = '';
    resetLocalStoreForTests();
    assert.deepEqual(loadFocusSessions(loadHomeHubState).days[date], { minutes: 50, count: 2 });
    assert.equal(finishIfDue(loadFocusRun(), due, loadHomeHubState).status, 'completed');
    const migrated = loadFocusSessions(loadHomeHubState);
    assert.equal(migrated.days[date].minutes, 75);
    assert.equal(migrated.days[date].count, 3);
    assert.equal(migrated.focusMinutes, 50);
    assert.equal(migrated.volume, 0.2);
    assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 3);
  });
}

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

test('missing and invalid legacy dates remain outside daily totals, including after a Home edit', () => {
  for (const focusDateYmd of [undefined, '', '2026-02-30']) {
    data.clear();
    data.set('folio_home_hub_v10', JSON.stringify({ focusDateYmd, focusMinutesLoggedToday: 50, focusSessionsCompleted: 2 }));
    for (const afterEdit of [false, true]) {
      if (afterEdit) saveHomeHubState({ ...loadHomeHubState(), quoteIdx: 4 });
      const migrated = loadFocusSessions(loadHomeHubState);
      assert.deepEqual(migrated.undated, { minutes: 50, count: 2 });
      assert.deepEqual(migrated.days, {});
      assert.ok(focusWeek(migrated).every((day) => day.value === 0));
    }
    data.set(FOCUS_SESSIONS_KEY, JSON.stringify(loadFocusSessions(loadHomeHubState)));
    assert.deepEqual(loadFocusSessions().undated, { minutes: 50, count: 2 });
    assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, {});
  }
});

test('a delayed finish credits the deadline date in local time and offers a break without running it', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  saveFocusRun(run);
  assert.equal(finishIfDue(run, start + 25 * 60_000 - 1).status, 'pending');
  assert.equal(data.size, 1);
  const nextMorning = start + 12 * 60 * 60_000;
  assert.equal(finishIfDue(run, nextMorning).status, 'completed');
  assert.deepEqual(loadFocusRun(), idleTimer('break'));
  const history = loadFocusSessions(legacy);
  assert.equal(history.days[date].minutes, 25);
  assert.equal(history.days[date].count, 1);
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, { [date]: 3 });
  assert.equal(finishIfDue(run, nextMorning).status, 'pending');
  const rest = startOrPause(loadFocusRun(), st, nextMorning);
  saveFocusRun(rest);
  assert.equal(finishIfDue(rest, nextMorning + 5 * 60_000).status, 'completed');
  assert.deepEqual(loadFocusRun(), idleTimer());
  assert.deepEqual(loadFocusSessions(legacy), history);
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, { [date]: 3 });
});

test('a focus session that runs past midnight appears on the new day', () => {
  const st = initialFocusSessions();
  const late = new Date(2026, 11, 31, 23, 56).getTime();
  const run = startOrPause(idleTimer(), st, late);
  const at = late + 25 * 60_000;
  saveFocusRun(run);
  finishIfDue(run, at);
  assert.equal(loadFocusSessions(legacy).days['2027-01-01'].minutes, 25);
  const next = startOrPause(idleTimer(), st, at);
  saveFocusRun(next);
  finishIfDue(next, at + 25 * 60_000);
  assert.equal(loadFocusSessions(legacy).days['2027-01-01'].minutes, 50);
  assert.equal(loadFocusSessions(legacy).days['2027-01-01'].count, 2);
});

test('quota failure before crediting the session leaves the clock retryable', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  saveFocusRun(run);
  failWriteTo = FOCUS_SESSIONS_KEY;
  const due = start + 25 * 60_000;
  assert.equal(finishIfDue(run, due).status, 'unsaved');
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, {});
  assert.deepEqual(loadFocusRun(), run);
  assert.deepEqual(loadFocusSessions(legacy).days, {});
  assert.match(messages[0], /storage area is full/);
  failWriteTo = '';
  assert.equal(finishIfDue(loadFocusRun(), due).status, 'completed');
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, { [date]: 3 });
  assert.equal(loadFocusSessions(legacy).days[date].minutes, 25);
});

test('a failed clock reset never doubles the saved minutes or the activity pulse on retry', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  saveFocusRun(run);
  failWriteTo = FOCUS_RUN_KEY;
  const due = start + 25 * 60_000;
  assert.equal(finishIfDue(run, due).status, 'unsaved');
  assert.deepEqual(loadFocusRun(), run);
  assert.equal(loadFocusSessions(legacy).days[date].count, 1);
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, { [date]: 3 });
  failWriteTo = '';
  assert.equal(finishIfDue(loadFocusRun(), due).status, 'completed');
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, { [date]: 3 });
  assert.equal(loadFocusSessions(legacy).days[date].minutes, 25);
  assert.deepEqual(loadFocusRun(), idleTimer('break'));
});

test('a retry in a different time zone still recognizes the original completion', () => {
  const st = initialFocusSessions();
  const run = startOrPause(idleTimer(), st, start);
  st.days['2026-12-11'] = { minutes: 25, count: 1, lastId: run.session!.id };
  data.set(FOCUS_SESSIONS_KEY, JSON.stringify(st));
  saveFocusRun(run);
  const done = finishIfDue(run, start + 30 * 60_000);
  assert.equal(done.status, 'completed');
  assert.deepEqual(loadFocusSessions(legacy).days, st.days);
});

test('an unreadable productivity key protects the original goal, scratchpad and activity bytes', async () => {
  const original = JSON.stringify({
    quickScratchpad: 'Exact working text', sprintIntention: 'Finish paragraph',
    dailyActivityByYmd: { [date]: 5 }, activityRecordedOnly: true,
  });
  data.set(FOCUS_PROD_KEY, original);
  failReadFrom = FOCUS_PROD_KEY;
  const run = startOrPause(idleTimer(), initialFocusSessions(), start);
  saveFocusRun(run);
  assert.equal(finishIfDue(run, start + 25 * 60_000).status, 'completed');
  assert.equal(await recordResearchActivityPulse(2, date), false);
  assert.equal(saveFocusIntention('Finish paragraph', 'Changed').status, 'unsaved');
  assert.equal(saveScratchpadDraft('Exact working text', 'New draft').status, 'unsaved');
  assert.equal(data.get(FOCUS_PROD_KEY), original);
  assert.ok(messages.some((m) => m.includes('read unavailable') && m.includes('left untouched')));
  failReadFrom = '';
  const loaded = loadFocusProductivityState();
  assert.equal(loaded.quickScratchpad, 'Exact working text');
  assert.equal(loaded.sprintIntention, 'Finish paragraph');
  assert.deepEqual(loaded.dailyActivityByYmd, { [date]: 8 });
});

test('a read error on either live text field blocks writes even if setItem would succeed', () => {
  for (const [key, field] of [[FOCUS_GOAL_KEY, 'sprintIntention'], [FOCUS_SCRATCHPAD_KEY, 'quickScratchpad']] as const) {
    const original = JSON.stringify('Preserve this text');
    data.set(key, original);
    failReadFrom = key;
    if (field === 'sprintIntention') assert.equal(saveFocusIntention('Preserve this text', 'Different text').status, 'unsaved');
    else assert.equal(saveScratchpadDraft('Preserve this text', 'Different text').status, 'unsaved');
    assert.equal(data.get(key), original);
  }
});

test('failed and stale goal edits keep their original base until an explicit resolution', () => {
  data.set(FOCUS_PROD_KEY, JSON.stringify({ sprintIntention: 'Initial goal' }));
  failWriteTo = FOCUS_GOAL_KEY;
  assert.equal(saveFocusIntention('Initial goal', 'Draft').status, 'unsaved');
  failWriteTo = '';
  assert.equal(saveFocusIntention('Initial goal', 'Second').status, 'saved');
  assert.deepEqual(saveFocusIntention('Initial goal', 'Draft!'), { status: 'conflict', current: 'Second' });
  assert.equal(saveFocusIntention('Second', 'Third').status, 'saved');
  assert.deepEqual(saveFocusIntention('Second', 'Draft!'), { status: 'conflict', current: 'Third' });
  assert.deepEqual(saveFocusIntention('Second', 'Second'), { status: 'conflict', current: 'Third' });
  assert.equal(loadFocusProductivityState().sprintIntention, 'Third');
  assert.equal(saveFocusIntention('Third', 'Third · Draft!').status, 'saved');
  assert.equal(loadFocusProductivityState().sprintIntention, 'Third · Draft!');
  assert.equal(saveFocusIntention('Third · Draft!', '').status, 'saved');
  assert.deepEqual(saveFocusIntention('Third · Draft!', 'Fourth'), { status: 'conflict', current: '' });
});

test('a stale scratchpad draft and a stale resolution never overwrite a newer saved version', () => {
  data.set(FOCUS_PROD_KEY, JSON.stringify({ quickScratchpad: 'base' }));
  failWriteTo = FOCUS_SCRATCHPAD_KEY;
  assert.equal(saveScratchpadDraft('base', 'A').status, 'unsaved');
  failWriteTo = '';
  assert.equal(saveScratchpadDraft('base', 'B').status, 'saved');
  assert.deepEqual(saveScratchpadDraft('base', 'A'), { status: 'conflict', current: 'B' });
  assert.equal(readScratchpad(), 'B');
  assert.equal(saveScratchpadDraft('B', 'C').status, 'saved');
  assert.deepEqual(saveScratchpadDraft('B', 'B\n\nA'), { status: 'conflict', current: 'C' });
  assert.equal(readScratchpad(), 'C');
  assert.equal(saveScratchpadDraft('C', 'C\n\nA').status, 'saved');
  assert.equal(readScratchpad(), 'C\n\nA');
  assert.equal(saveScratchpadDraft('C\n\nA', '').status, 'saved');
  assert.deepEqual(saveScratchpadDraft('C\n\nA', 'A'), { status: 'conflict', current: '' });
  assert.equal(readScratchpad(), '');
});

test('a failed or interrupted activity-store write cannot lose or duplicate focus points', async () => {
  const original = JSON.stringify({ activityRecordedOnly: true, dailyActivityByYmd: { [date]: 8 } });
  data.set(FOCUS_PROD_KEY, original);
  const old = initialFocusSessions();
  old.days[date] = { minutes: 40, count: 2, lastId: 'old-id' };
  data.set(FOCUS_SESSIONS_KEY, JSON.stringify(old));
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 8);
  failWriteTo = FOCUS_PROD_KEY;
  const due = start + 25 * 60_000;
  const run = startOrPause(idleTimer(), old, start);
  saveFocusRun(run);
  assert.equal(finishIfDue(run, due).status, 'completed');
  assert.equal(data.get(FOCUS_PROD_KEY), original);
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 11);
  // Simulate a restart after saving totals but before clearing the active clock.
  saveFocusRun(run);
  assert.equal(finishIfDue(loadFocusRun(), due).status, 'completed');
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 11);
  failWriteTo = '';
  assert.equal(await recordResearchActivityPulse(1, date), true);
  assert.equal(await parkDistraction('Look up the appendix'), true);
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 12);
  assert.equal(JSON.parse(data.get(FOCUS_PROD_KEY)!).dailyActivityByYmd[date], 9);
});

test('only successful pulses add points and retries leave parking lot edits alone', async () => {
  assert.equal(await recordResearchActivityPulse(2, date), true);
  assert.equal(await parkDistraction('Compare measures'), true);
  assert.equal(await parkDistraction(' '), false);
  const item = loadFocusProductivityState().distractionPark[0];
  failWriteTo = FOCUS_PROD_KEY;
  assert.equal(await recordResearchActivityPulse(2, date), false);
  assert.equal(await unparkDistraction(item.id), null);
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 2);
  failWriteTo = '';
  assert.equal(await recordResearchActivityPulse(2, date), true);
  assert.deepEqual(await unparkDistraction(item.id), item);
  assert.equal(await recordResearchActivityPulse(0, date), false);
  assert.equal(await restoreParkedDistraction(item), true);
  assert.equal(await restoreParkedDistraction(item), true);
  assert.deepEqual(loadFocusProductivityState().distractionPark, [item]);
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[date], 4);
});

test('two pre-completion snapshots and interleaved text edits yield one durable credit', () => {
  data.set(FOCUS_PROD_KEY, JSON.stringify({ sprintIntention: 'Legacy goal', quickScratchpad: 'Legacy draft' }));
  const run = startOrPause(idleTimer(), initialFocusSessions(), start);
  saveFocusRun(run);
  const a = loadFocusRun();
  const b = loadFocusRun();
  const stop = onLocalStoreChange((key) => {
    if (key === FOCUS_SESSIONS_KEY) {
      saveFocusIntention('Legacy goal', 'Test the mechanism');
      saveScratchpadDraft('Legacy draft', 'New draft');
    }
  });
  const due = start + 25 * 60_000;
  assert.equal(finishIfDue(a, due).status, 'completed');
  assert.equal(finishIfDue(b, due).status, 'pending');
  stop();
  const loaded = loadFocusProductivityState();
  assert.equal(loaded.sprintIntention, 'Test the mechanism');
  assert.equal(loaded.quickScratchpad, 'New draft');
  assert.deepEqual(loaded.dailyActivityByYmd, { [date]: 3 });
  assert.equal(loadFocusSessions().days[date].minutes, 25);
  assert.equal(loadFocusSessions().days[date].count, 1);
  saveScratchpadDraft('New draft', '');
  saveFocusIntention('Test the mechanism', '');
  assert.equal(loadFocusProductivityState().quickScratchpad, '');
  assert.equal(loadFocusProductivityState().sprintIntention, '');
});

test('the heatmap, tooltips and accessible table label weighted activity points', () => {
  const markup = render365DayContributionHeatmapHtml({ [localYmd()]: 3 }).toString();
  assert.match(markup, /3 activity points from/);
  assert.match(markup, /title="[^"]+3 activity points"/);
  assert.match(markup, /<th scope="col">Activity points<\/th>/);
  assert.doesNotMatch(markup, /research actions/i);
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

test('timer restore shares the live writer receipt and excludes the device-local active run', () => {
  const run = JSON.stringify(startOrPause(idleTimer(), initialFocusSessions(), start));
  const prior = JSON.stringify({ volume: 0 });
  const next = JSON.stringify({ ...initialFocusSessions(), dailyTarget: 71 });
  const updated = JSON.stringify({ volume: 0.31 });
  assert.equal(focusTimerRevision(null, null, null), undefined);
  const previous = focusTimerRevision(run, null, prior);
  assert.notEqual(previous, focusTimerRevision(null, null, prior));
  assert.notEqual(previous, focusTimerRevision(run, next, prior));
  assert.notEqual(previous, focusTimerRevision(run, null, updated));
  const before = { [FOCUS_PREFERENCES_KEY]: prior };
  const after = { [FOCUS_SESSIONS_KEY]: next, [FOCUS_PREFERENCES_KEY]: updated };
  const revisions = restoredRevisions(before, after, run);
  assert.deepEqual(revisions, [{ name: FOCUS_TIMER_LOCK, before: previous, after: focusTimerRevision(run, next, updated) }]);
  assert.match(revisions[0].before!, /^[a-f0-9]{16}$/);
  assert.deepEqual(restoredRevisions(after, after, run), []);
});

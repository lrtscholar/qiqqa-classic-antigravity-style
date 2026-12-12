import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialFocusSessions } from '../../src/focus_clock';
import { describeMinutes, focusWindow } from '../../src/focus_insights';
import { FocusPlaylist, isAudioCandidate, musicTime } from '../../src/focus_playlist';
import { openTasks } from '../../src/focus_room';
import type { ResearchTodoItem } from '../../src/qiqqa_start_hub_state';

test('Home goal candidates have unambiguous IDs, readable labels and an explicit open state', () => {
  const task = (id: string, text: string, done = false): ResearchTodoItem => ({
    id, text, done, priority: 'medium', milestone: '', dueDate: '', linkedCitekeys: [], createdAt: '',
  });
  const valid = task('one', 'Review methods');
  const other = task('two', valid.text);
  const source = [valid, task('finished', 'Already done', true), task('blank', '  '), task('', 'No ID'),
    task('ambiguous', 'First'), task('ambiguous', 'Second', true), task('twice', 'A'), task('twice', 'B'), other];
  assert.deepEqual(openTasks(source), [valid, other]);
  assert.equal(source.length, 9);
});

test('the seven-day chart counts completed local sessions through today and excludes undated activity', () => {
  const state = initialFocusSessions();
  state.undated = { count: 12, minutes: 300 };
  state.days = {
    '2026-02-27': { count: 1, minutes: 25 }, // before the two windows
    '2026-02-28': { count: 1, minutes: 50 },
    '2026-03-06': { count: 1, minutes: 25 },
    '2026-03-07': { count: 1, minutes: 10 },
    '2026-03-08': { count: 2, minutes: 50 },
    '2026-03-13': { count: 1, minutes: 25 },
    '2026-03-14': { count: 1, minutes: 25 }, // tomorrow
  };
  const data = focusWindow(state, 7, new Date(2026, 2, 13, 0, 1));
  assert.deepEqual(data.current.map((day) => day.ymd), [
    '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13',
  ]);
  assert.deepEqual([data.minutes, data.count, data.previous, data.change, data.max], [85, 4, 75, 10, 50]);
  assert.deepEqual([describeMinutes(85), describeMinutes(60), describeMinutes(0)], ['1h 25m', '1h', '0 min']);
});

test('a rolling four-week chart has no skipped, duplicated or fabricated sessions', () => {
  for (const today of [new Date(2026, 10, 15, 23), new Date(2024, 2, 2), new Date(2026, 0, 12)]) {
    const data = focusWindow(initialFocusSessions(), 28, today);
    assert.equal(new Set(data.current.map((day) => day.ymd)).size, 28);
    assert.equal(data.current.at(-1)?.date.getDate(), today.getDate());
    assert.equal(data.current.at(-1)?.date.getFullYear(), today.getFullYear());
    assert.equal(data.max, 1);
    assert.equal(data.minutes + data.previous + data.count, 0);
  }
});

const track = (name: string, type = 'audio/mpeg') => new File(['sound'], name, { type });

test('local audio picker tolerates missing MIME types but rejects empty files, disguised text and unsupported extensions', () => {
  assert.ok(isAudioCandidate(track('Movement.MP3', '')));
  assert.ok(isAudioCandidate(track('listen.flac', 'application/octet-stream')));
  assert.ok(isAudioCandidate(track('piano.m4a', 'audio/mp4')));
  assert.ok(!isAudioCandidate(track('sound.wav', 'text/html')));
  assert.ok(!isAudioCandidate(track('sound.mp3.exe')));
  assert.ok(!isAudioCandidate(new File([], 'empty.ogg', { type: 'audio/ogg' })));
  assert.deepEqual([-1, NaN, Infinity, 59.9, 3609].map(musicTime), ['0:00', '0:00', '0:00', '0:59', '60:09']);
});

test('queue position, repeat and selection remain consistent on remove, append and clear', () => {
  const q = new FocusPlaylist();
  const a = track('a.mp3'), b = track('b.mp3');
  assert.equal(q.add([a, track('no.txt'), b]), 2);
  assert.equal(q.current, a);
  assert.ok(!q.move(-1));
  assert.ok(q.move(1));
  assert.ok(!q.move(1));
  assert.ok(!q.select(Number.NaN));
  assert.equal(q.current, b);
  q.repeat = true;
  assert.ok(q.move(1));
  assert.equal(q.current, a);
  q.remove(false);
  assert.equal(q.current, b);
  q.add([a]);
  assert.ok(q.move(-1));
  assert.equal(q.current, a);
  q.remove(false);
  assert.equal(q.index, 0);
  q.remove(true);
  assert.deepEqual([q.current, q.selected, q.index, q.repeat, q.tracks.length], [undefined, false, -1, false, 0]);
  assert.ok(!q.seek(1));
});

test('a stopped or replaced player cannot advance the queue and each URL is revoked exactly once', async (t) => {
  class Player {
    duration = NaN;
    currentTime = 0;
    readyState = 0;
    ended = false;
    src = '';
    onloadedmetadata?: () => void;
    onended?: () => void;
    onerror?: () => void;
    async play() {}
    pause() {}
    removeAttribute() {}
    load() {}
  }
  const savedAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  Object.defineProperty(globalThis, 'Audio', { value: Player, configurable: true });
  t.after(() => {
    if (savedAudio) Object.defineProperty(globalThis, 'Audio', savedAudio);
    else Reflect.deleteProperty(globalThis, 'Audio');
  });
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const players: Player[] = [];
  const ctx = { createMediaElementSource(el: Player) {
    players.push(el);
    return { connect() {} };
  } } as unknown as AudioContext;
  const q = new FocusPlaylist();
  q.add([track('a.mp3'), track('b.mp3')]);
  let callbacks = 0;
  const notify = () => { callbacks++; };
  const play = () => q.connect(ctx, {} as GainNode, notify, notify);
  const a = play();
  const ended = players[0].onended!, failed = players[0].onerror!;
  await a.start();
  assert.ok(!q.select(1));
  players[0].readyState = 1;
  players[0].duration = 102;
  assert.ok(q.seek(47));
  assert.ok(!q.seek(Number.NaN));
  a.release();
  assert.equal(q.position, 47);
  const pending = play();
  pending.release(); // paused before metadata arrived
  assert.equal(q.position, 47);
  const next = play();
  players[2].readyState = 1;
  players[2].onloadedmetadata?.();
  assert.equal(players[2].currentTime, 47);
  players[2].currentTime = 0;
  assert.equal(q.position, 0);
  a.release();
  failed();
  ended();
  assert.equal(callbacks, 0);
  next.release();
  assert.equal(revoke.mock.callCount(), 3);
  assert.equal(q.position, 0);
  assert.ok(q.move(1));
  assert.equal(q.duration, 0);
  assert.throws(() => q.connect({} as AudioContext, {} as GainNode, notify, notify));
  assert.equal(revoke.mock.callCount(), 4);
  assert.ok(q.select(0));
});

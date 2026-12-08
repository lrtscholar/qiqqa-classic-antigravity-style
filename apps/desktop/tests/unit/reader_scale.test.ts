import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STAGE_CHROME,
  MIN_MULTI_COLUMN_SCALE,
  fitColumnCount,
  widthScaleForColumns,
} from '../../src/qiqqa_reader_fit.ts';

const chrome = { padX: 32, gap: 12, sheetX: 2, headroom: 6 };

test('4-Up width scale leaves room for 3 gaps and 4 sheet borders', () => {
  const stageW = 1200;
  const s = widthScaleForColumns(stageW, 4, 612, chrome);
  const used = chrome.padX + chrome.headroom + 3 * chrome.gap + 4 * (Math.floor(612 * s) + chrome.sheetX);
  assert.ok(used <= stageW, `pages + chrome use ${used}px of ${stageW}px`);
});

test('4-Up keeps four columns when the pages stay legible', () => {
  assert.equal(fitColumnCount(1400, 4, 612, chrome), 4);
});

test('4-Up falls back to fewer columns instead of cutting the last page', () => {
  // Arthur's reader pane (about 520 css px) cannot show four Letter pages at a legible scale.
  const cols = fitColumnCount(520, 4, 612, chrome);
  assert.ok(cols < 4);
  assert.ok(widthScaleForColumns(520, cols, 612, chrome) >= MIN_MULTI_COLUMN_SCALE || cols === 1);
});

test('a single column is always allowed', () => {
  assert.equal(fitColumnCount(150, 2, 612, DEFAULT_STAGE_CHROME), 1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  carouselPlacement,
  coverRenderScale,
  coverTitlePx,
  shelfCoverDims,
  stageCoverDims,
  wallPlacement,
  wallRows,
} from '../../src/shelf3d_geometry.ts';

test('stage covers fill most of the stage height at 100 %', () => {
  const d = stageCoverDims(1440, 650, 100);
  assert.ok(d.h >= 650 * 0.55 && d.h <= 650 * 0.65, `cover height ${d.h}`);
  assert.ok(coverTitlePx(d.w) >= 20, 'title type at least 20 px on a 1440 x 900 screen');
});

test('the size setting scales covers both ways and stays readable when small', () => {
  const base = stageCoverDims(1440, 650, 100).w;
  assert.ok(stageCoverDims(1440, 650, 200).w > base * 1.9);
  assert.ok(stageCoverDims(1440, 650, 50).w < base * 0.6);
  assert.equal(coverTitlePx(60), 12);
  assert.equal(shelfCoverDims(100).w, 150);
  assert.equal(shelfCoverDims(200).w, 300);
});

test('covers render sharp for their displayed size', () => {
  assert.ok(coverRenderScale(300, 1, 612) * 612 >= 300);
  assert.ok(coverRenderScale(300, 2, 612) * 612 >= 600);
  assert.equal(coverRenderScale(300, 1, 612), coverRenderScale(290, 1, 612), 'similar sizes share a cached render');
});

test('carousel puts the active paper in front and hides papers behind the ring', () => {
  const front = carouselPlacement(0, 12, 240, 150);
  assert.equal(front.hidden, false);
  assert.match(front.transform, /rotateY\(0\.0deg\)/);
  assert.equal(carouselPlacement(6, 12, 240, 150).hidden, true);
});

test('gallery wall stacks rows and curves columns toward the viewer', () => {
  assert.equal(wallRows(800, 300), 2);
  assert.equal(wallRows(300, 300), 1);
  const left = wallPlacement(-1, 0, 2, 200, 270);
  const right = wallPlacement(1, 0, 2, 200, 270);
  assert.match(left.transform, /rotateY\(\d/);
  assert.match(right.transform, /rotateY\(-\d/);
  assert.equal(wallPlacement(30, 0, 2, 200, 270).hidden, true);
});

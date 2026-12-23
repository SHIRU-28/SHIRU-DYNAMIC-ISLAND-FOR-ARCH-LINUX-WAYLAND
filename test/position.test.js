// Unit tests for daemon/position.js - plain node:test, no electron needed.
// Pins the island placement math so lock/unlock or a display change cannot
// move the pill to a screen corner because of stale window geometry.
const test = require('node:test');
const assert = require('node:assert');
const { computePillPosition } = require('../daemon/position');

const display = { x: 0, y: 0, width: 1920, height: 1080 };

test('top-center (default) places the window centered on the display', () => {
  const pos = computePillPosition(display, 900, { position: 'top-center', marginX: 0, marginTop: 0 });
  assert.deepStrictEqual(pos, { x: 510, y: 0 }); // (1920-900)/2 = 510
});

test('default position is top-center when settings are missing', () => {
  const pos = computePillPosition(display, 900, {});
  assert.deepStrictEqual(pos, { x: 510, y: 0 });
});

test('marginTop (vertical offset) is applied', () => {
  const pos = computePillPosition(display, 900, { position: 'top-center', marginX: 0, marginTop: 12 });
  assert.deepStrictEqual(pos, { x: 510, y: 12 });
});

test('marginX nudges a centered island horizontally', () => {
  const pos = computePillPosition(display, 900, { position: 'top-center', marginX: 10, marginTop: 0 });
  assert.deepStrictEqual(pos, { x: 520, y: 0 });
});

test('top-left honors margins', () => {
  const pos = computePillPosition(display, 900, { position: 'top-left', marginX: 8, marginTop: 6 });
  assert.deepStrictEqual(pos, { x: 8, y: 6 });
});

test('top-right honors margins', () => {
  const pos = computePillPosition(display, 900, { position: 'top-right', marginX: 8, marginTop: 6 });
  assert.deepStrictEqual(pos, { x: 1012, y: 6 }); // 1920 - 900 - 8
});

test('odd window width rounds the centered x consistently', () => {
  const pos = computePillPosition({ x: 0, y: 0, width: 1919, height: 1080 }, 901, { position: 'top-center', marginX: 0, marginTop: 0 });
  // (1919 - 901) / 2 = 509
  assert.deepStrictEqual(pos, { x: 509, y: 0 });
});

test('multi-monitor: display origin offsets are preserved', () => {
  // Secondary display to the right of a 1920-wide primary.
  const right = { x: 1920, y: 0, width: 1920, height: 1080 };
  const pos = computePillPosition(right, 900, { position: 'top-center', marginX: 0, marginTop: 4 });
  assert.deepStrictEqual(pos, { x: 1920 + 510, y: 4 });
});

test('multi-monitor: display origin with negative x (left-of-primary) is preserved', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1080 };
  const pos = computePillPosition(left, 900, { position: 'top-center', marginX: 0, marginTop: 0 });
  assert.deepStrictEqual(pos, { x: -1410, y: 0 }); // -1920 + 510
});

test('unlock scenario: result depends only on display + settings, never on stale window geometry', () => {
  // After unlock the WM may have moved the window to a corner (0,0) or to the
  // right edge. The position function takes no previous position and no live
  // window bounds, so the same inputs always yield the configured placement.
  const isl = { position: 'top-center', marginX: 0, marginTop: 0 };
  const expected = { x: 510, y: 0 };
  // "Before unlock" / "after unlock" - identical inputs, identical result.
  assert.deepStrictEqual(computePillPosition(display, 900, isl), expected);
  assert.deepStrictEqual(computePillPosition(display, 900, isl), expected);
  // Even if a caller had a stale previous position (0,0) or (1020,0) lying
  // around, it cannot influence the computation: there is no such parameter.
  const staleLeftCorner = { x: 0, y: 0 };
  const staleRightCorner = { x: 1020, y: 0 };
  void staleLeftCorner; void staleRightCorner;
  assert.deepStrictEqual(computePillPosition(display, 900, isl), expected);
});

test('clamps out-of-range margins instead of producing NaN/negative positions', () => {
  const pos = computePillPosition(display, 900, { position: 'top-center', marginX: 999, marginTop: -5 });
  // marginX clamped to 40, marginTop clamped to 0
  assert.deepStrictEqual(pos, { x: 550, y: 0 });
});

test('non-finite / missing width falls back safely (no NaN)', () => {
  const a = computePillPosition(display, NaN, { position: 'top-center', marginX: 0, marginTop: 0 });
  const b = computePillPosition(display, undefined, { position: 'top-center', marginX: 0, marginTop: 0 });
  assert.deepStrictEqual(a, { x: 960, y: 0 }); // centers a 0-width: 1920/2
  assert.deepStrictEqual(b, { x: 960, y: 0 });
  assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
});

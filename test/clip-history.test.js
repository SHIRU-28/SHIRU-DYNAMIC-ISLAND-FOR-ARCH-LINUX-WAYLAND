// Unit tests for daemon/clip-history.js - plain node:test.
const test = require('node:test');
const assert = require('node:assert');
const { MAX, pushEntry } = require('../daemon/clip-history');

test('new entries go first and the default cap is MAX', () => {
  let list = [];
  for (let i = 0; i < MAX + 5; i++) list = pushEntry(list, 'entry ' + i, i, i).list;
  assert.strictEqual(list.length, MAX);
  assert.strictEqual(list[0].text, 'entry ' + (MAX + 4));
});

test('a custom cap from clip.maxItems is honoured', () => {
  let list = [];
  for (let i = 0; i < 10; i++) list = pushEntry(list, 'e' + i, i, i, 3).list;
  assert.strictEqual(list.length, 3);
  assert.deepStrictEqual(list.map((e) => e.text), ['e9', 'e8', 'e7']);
});

test('consecutive duplicates are folded, older copies move to the front', () => {
  let list = pushEntry([], 'a', 1, 1).list;
  list = pushEntry(list, 'b', 2, 2).list;
  const dup = pushEntry(list, 'a', 3, 3);
  assert.strictEqual(dup.id, 3);
  assert.deepStrictEqual(dup.list.map((e) => e.text), ['a', 'b']);
  const again = pushEntry(dup.list, 'a', 4, 4);
  assert.strictEqual(again.id, null);
  assert.deepStrictEqual(again.list.map((e) => e.text), ['a', 'b']);
});

test('empty text is ignored and absurd caps are clamped', () => {
  assert.deepStrictEqual(pushEntry([], '', 1, 1), { list: [], id: null });
  let list = [];
  for (let i = 0; i < 5; i++) list = pushEntry(list, 'x' + i, i, i, 0).list;
  assert.strictEqual(list.length, 1);   // cap 0 clamps to 1
  for (let i = 0; i < 100; i++) list = pushEntry(list, 'y' + i, i, i, 999).list;
  assert.strictEqual(list.length, 50);  // cap 999 clamps to 50
});

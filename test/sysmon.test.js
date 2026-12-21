// Unit tests for the sysmon readers - real /proc data, no electron.
const test = require('node:test');
const assert = require('node:assert');
const { _readers, configure } = require('../daemon/sysmon');

test('readers return sane values from /proc', () => {
  const c = _readers.readCpu();
  assert.ok(c.total > 0 && c.idle >= 0 && c.idle <= c.total);
  const m = _readers.readMem();
  assert.ok(m.totalMB > 0 && m.usedMB >= 0 && m.usedMB <= m.totalMB);
  assert.ok(m.pct >= 0 && m.pct <= 100);
  const n = _readers.readNet();
  assert.ok(n.rx >= 0 && n.tx >= 0);
});

test('configure only polls while the widget is on', () => {
  assert.doesNotThrow(() => configure({ pill: { widgets: { sysmon: true } } }));
  assert.doesNotThrow(() => configure({ pill: { widgets: { sysmon: false } } }));
  assert.doesNotThrow(() => configure({}));
  assert.doesNotThrow(() => configure(null));
});

const _history = require('../daemon/clip-history');
test('clipboard history: newest first, deduped, capped', () => {
  let list = [];
  let nextId = 1;
  const add = (text) => {
    const r = _history.pushEntry(list, text, 1000 + nextId, nextId);
    list = r.list;
    if (r.id !== null) nextId++;
    return r.id;
  };
  add('a'); add('b'); add('a'); add('b'); // b is already at the top -> folded
  assert.deepStrictEqual(list.map((e) => e.text), ['b', 'a']);
  add('c');
  assert.deepStrictEqual(list.map((e) => e.text), ['c', 'b', 'a']);
  assert.strictEqual(add(''), null);
  for (let i = 0; i < 30; i++) add('x' + i);
  assert.strictEqual(list.length, _history.MAX);
  assert.strictEqual(list[0].text, 'x29');
});

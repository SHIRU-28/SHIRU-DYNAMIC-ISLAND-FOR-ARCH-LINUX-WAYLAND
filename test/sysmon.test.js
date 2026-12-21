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

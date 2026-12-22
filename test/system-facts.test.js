// Unit tests for the System-panel facts in daemon/system.js - plain node:test.
// Only the pure readers run here; the D-Bus daemon itself needs a live session.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _readers } = require('../daemon/system');

function hwmonTree (files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shiru-hwmon-'));
  for (const [dir, entries] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    for (const [name, value] of Object.entries(entries)) fs.writeFileSync(path.join(root, dir, name), value);
  }
  return root;
}

test('readMaxTemp() picks the hottest sensor in Celsius', () => {
  const root = hwmonTree({
    hwmon0: { temp1_input: '45000\n', temp2_input: '60000\n', name: 'k10temp\n' },
    hwmon1: { temp1_input: '38000\n', temp1_label: 'edge\n' },
  });
  assert.strictEqual(_readers.readMaxTemp(root), 60);
});

test('readMaxTemp() ignores junk values and non-temperature files', () => {
  const root = hwmonTree({
    hwmon0: { temp1_input: 'nope\n', fan1_input: '1200\n', temp2_input: '-5000\n' },
  });
  assert.strictEqual(_readers.readMaxTemp(root), 0);
});

test('readMaxTemp() is 0 when there is no sensor tree at all', () => {
  assert.strictEqual(_readers.readMaxTemp('/nonexistent/hwmon'), 0);
});

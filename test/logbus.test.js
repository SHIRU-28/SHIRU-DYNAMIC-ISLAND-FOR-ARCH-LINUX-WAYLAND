// Unit tests for daemon/logbus.js - plain node:test.
const test = require('node:test');
const assert = require('node:assert');
const logbus = require('../daemon/logbus');

// Keep the terminal clean while still checking that lines are mirrored.
function quietly (fn) {
  const orig = console.log;
  const seen = [];
  console.log = (...a) => seen.push(a.join(' '));
  try {
    return { result: fn(), seen };
  } finally {
    console.log = orig;
  }
}

test('logLevel filters lines below the configured level', () => {
  logbus.stop();
  logbus.configure({ advanced: { logLevel: 'warn' } });
  const { result, seen } = quietly(() => {
    const dropped = logbus.write('info', 'ipc', 'hidden');
    const kept = logbus.write('error', 'ipc', 'shown');
    return { dropped, kept };
  });
  assert.strictEqual(result.dropped, null);
  assert.strictEqual(result.kept.level, 'error');
  assert.deepStrictEqual(logbus.get().map((l) => l.text), ['shown']);
  assert.strictEqual(seen.length, 1);
  logbus.stop();
});

test('unknown levels default to info', () => {
  logbus.stop();
  logbus.configure({ advanced: { logLevel: 'debug' } });
  quietly(() => {
    assert.strictEqual(logbus.write('loud', 'x', 'y').level, 'info');
  });
  logbus.stop();
});

test('the ring buffer keeps only the newest MAX_LINES', () => {
  logbus.stop();
  logbus.configure({ advanced: { logLevel: 'debug' } });
  quietly(() => {
    for (let i = 0; i < logbus.MAX_LINES + 25; i++) logbus.write('debug', 'ring', i);
  });
  const lines = logbus.get();
  assert.strictEqual(lines.length, logbus.MAX_LINES);
  assert.strictEqual(lines[0].text, '25');
  assert.strictEqual(lines[lines.length - 1].text, String(logbus.MAX_LINES + 24));
  logbus.clear();
  assert.deepStrictEqual(logbus.get(), []);
  logbus.stop();
});

test('values are formatted without throwing', () => {
  logbus.stop();
  logbus.configure({ advanced: { logLevel: 'debug' } });
  const err = new Error('bad');
  const { result } = quietly(() => logbus.write('warn', 'fmt', 'text', 42, { a: 1 }, err));
  assert.match(result.text, /text 42 \{"a":1\} Error: bad/);
  logbus.stop();
});

test('a bad logLevel setting keeps the previous level', () => {
  logbus.stop();
  logbus.configure({ advanced: { logLevel: 'debug' } });
  logbus.configure({ advanced: { logLevel: 'nope' } });
  quietly(() => logbus.write('debug', 'x', 'still kept'));
  assert.strictEqual(logbus.get().length, 1);
  logbus.stop();
});

// Unit tests for daemon/paths.js - plain node:test, no electron needed.
const test = require('node:test');
const assert = require('node:assert');
const { isInside } = require('../daemon/paths');

test('isInside accepts files below the directory', () => {
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Downloads/a.pdf'), true);
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Downloads/sub/a.pdf'), true);
  assert.strictEqual(isInside('/home/u/Downloads/', '/home/u/Downloads/a.pdf'), true);
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Downloads'), true);
});

test('isInside rejects everything else', () => {
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Downloads-evil/a.pdf'), false);
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Download/a.pdf'), false);
  assert.strictEqual(isInside('/home/u/Downloads', '/etc/passwd'), false);
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Downloads/../../etc/passwd'), false);
  assert.strictEqual(isInside('/home/u/Downloads', '/home/u/Downloads/../.ssh/id_rsa'), false);
  assert.strictEqual(isInside('/home/u/Downloads', ''), false);
  assert.strictEqual(isInside('', '/home/u/Downloads/a.pdf'), false);
  assert.strictEqual(isInside('/home/u/Downloads', null), false);
});

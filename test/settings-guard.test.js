// Unit tests for daemon/settings-guard.js - plain node:test, temp folders only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { normalize, atomicWrite } = require('../settings');
const guard = require('../daemon/settings-guard');

function tmp () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiru-guard-'));
  return { dir, file: path.join(dir, 'settings.json'), backups: path.join(dir, 'backups') };
}

test('merge() deep-merges objects and replaces scalars and arrays', () => {
  const out = guard.merge(
    { a: 1, b: { c: 2, d: 3 }, e: [1, 2] },
    { b: { d: 4, f: 5 }, e: [9] }
  );
  assert.deepStrictEqual(out, { a: 1, b: { c: 2, d: 4, f: 5 }, e: [9] });
});

test('merge() ignores non-object patches', () => {
  assert.deepStrictEqual(guard.merge({ a: 1 }, null), { a: 1 });
  assert.deepStrictEqual(guard.merge({ a: 1 }, [1, 2]), { a: 1 });
});

test('exportValue() pretty vs minified', () => {
  const v = { a: 1 };
  assert.strictEqual(guard.exportValue(v, 'json'), '{\n  "a": 1\n}\n');
  assert.strictEqual(guard.exportValue(v, 'minified'), '{"a":1}');
});

test('backup() copies the file and prunes to the newest N', () => {
  const { file, backups } = tmp();
  fs.writeFileSync(file, '{"first":true}');
  const first = guard.backup(file, backups, 2, 1000);
  assert.ok(first && fs.existsSync(first));
  fs.writeFileSync(file, '{"second":true}');
  const second = guard.backup(file, backups, 2, 2000);
  fs.writeFileSync(file, '{"third":true}');
  const third = guard.backup(file, backups, 2, 3000);
  const list = guard.list(backups);
  assert.strictEqual(list.length, 2);
  assert.deepStrictEqual(list.map((b) => b.path).sort(), [second, third].sort());
  assert.ok(!fs.existsSync(first));
});

test('backup() returns null when there is no settings file yet', () => {
  const { file, backups } = tmp();
  assert.strictEqual(guard.backup(file, backups, 3), null);
});

test('backups made in the same millisecond never overwrite each other', () => {
  const { file, backups } = tmp();
  fs.writeFileSync(file, '{"a":1}');
  const a = guard.backup(file, backups, 5, 5000);
  const b = guard.backup(file, backups, 5, 5000);
  assert.notStrictEqual(a, b);
  assert.strictEqual(guard.list(backups).length, 2);
});

test('restore() normalizes the backup and writes it atomically', () => {
  const { file, backups } = tmp();
  fs.mkdirSync(backups, { recursive: true });
  const bad = path.join(backups, 'settings-x.json');
  fs.writeFileSync(bad, JSON.stringify({ appearance: { glow: 9999 }, nope: true }));
  const { value, warnings } = guard.restore(file, bad, normalize, atomicWrite);
  assert.strictEqual(value.appearance.glow, 100); // clamped
  assert.ok(warnings.length > 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), value);
});

test('restore() throws on a corrupt backup and leaves the file untouched', () => {
  const { file, backups } = tmp();
  fs.mkdirSync(backups, { recursive: true });
  fs.writeFileSync(file, '{"keep":true}');
  const bad = path.join(backups, 'settings-bad.json');
  fs.writeFileSync(bad, '{nope');
  assert.throws(() => guard.restore(file, bad, normalize, atomicWrite));
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"keep":true}');
});

test('classifyExternalChange() never reloads a corrupt or non-settings file', () => {
  const mine = '{"a":1}\n';
  assert.strictEqual(guard.classifyExternalChange(mine, mine, false), 'ignore');          // our own write
  assert.strictEqual(guard.classifyExternalChange('{"a":2}', mine, true), 'ignore');      // safe mode owns it
  assert.strictEqual(guard.classifyExternalChange('{nope', mine, false), 'invalid');      // corrupt JSON
  assert.strictEqual(guard.classifyExternalChange('[1,2]', mine, false), 'invalid');      // not an object
  assert.strictEqual(guard.classifyExternalChange('null', mine, false), 'invalid');
  assert.strictEqual(guard.classifyExternalChange(undefined, mine, false), 'ignore');
  assert.strictEqual(guard.classifyExternalChange('{"a":3}', mine, false), 'reload');     // a real edit
});

test('watch() fires once per save burst and stops cleanly', async () => {
  const { file } = tmp();
  fs.writeFileSync(file, '{}');
  let calls = 0;
  let resolveFirst;
  const first = new Promise((r) => { resolveFirst = r; });
  // wait for the first callback instead of sleeping a fixed time (less flaky)
  const w = guard.watch(file, 10, () => { calls++; if (resolveFirst) { resolveFirst(); resolveFirst = null; } });
  await new Promise((r) => setTimeout(r, 50));
  fs.writeFileSync(file, '{"a":1}');
  fs.writeFileSync(file, '{"a":2}');   // same burst: debounced into one call
  await Promise.race([first, new Promise((r) => setTimeout(r, 2000))]);
  await new Promise((r) => setTimeout(r, 100));  // let a wrongly queued second call land
  assert.strictEqual(calls, 1);
  w.stop();
  fs.writeFileSync(file, '{"a":3}');
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(calls, 1);
});

test('watch() is a no-op for a missing directory', () => {
  const w = guard.watch('/nonexistent/dir/settings.json', 10, () => {});
  assert.strictEqual(typeof w.stop, 'function');
  w.stop();
});

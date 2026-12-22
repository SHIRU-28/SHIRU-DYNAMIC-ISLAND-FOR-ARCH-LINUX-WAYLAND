// Registry coverage: two checks the main registry suite
// (settings-registry.test.js) does not make - every registered default is
// actually accepted by the settings store, and every area a section draws
// from is a real DEFAULTS key. settings-registry.js grows section by section
// from other parts, so nothing here pins a count.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../settings');
const REG = require('../settings-registry');

const { DEFAULTS, normalize } = S;

function getAt(obj, pathStr) {
  return pathStr.split('.').reduce((a, k) => (a == null ? undefined : a[k]), obj);
}

function setAt(pathStr, value) {
  const parts = pathStr.split('.');
  const root = {};
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = cur[parts[i]] || {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
  return root;
}

function sections() {
  assert.ok(Array.isArray(REG.SECTIONS), 'the registry exposes a SECTIONS array');
  assert.ok(REG.SECTIONS.length > 0, 'at least one section is registered');
  return REG.SECTIONS;
}

test('every registered default is accepted by the settings store without a warning', () => {
  for (const sec of sections()) {
    assert.ok(Array.isArray(sec.settings) && sec.settings.length > 0, `section ${sec.id} is not empty`);
    for (const entry of sec.settings) {
      const where = `${sec.id}/${entry.id}`;
      const def = getAt(DEFAULTS, entry.id);
      assert.notStrictEqual(def, undefined, `${where}: path exists in DEFAULTS`);
      assert.deepStrictEqual(entry.default, def, `${where}: declared default matches DEFAULTS`);
      const { warnings } = normalize(setAt(entry.id, def));
      assert.ok(!warnings.some((w) => w.includes(entry.id)), `${where}: normalize accepts it (${warnings.join('; ')})`);
    }
  }
});

test('each registry section draws from real schema areas', () => {
  // Section ids are UI groupings and may alias a schema group ('faces' draws
  // from pill.faces, 'notif' from notifMedia) or combine two ('dock' holds
  // dock + shortcuts). What must hold: every area a section draws from is a
  // real DEFAULTS key.
  for (const sec of sections()) {
    assert.strictEqual(typeof sec.label, 'string', `${sec.id} has a label`);
    const roots = new Set(sec.settings.map((e) => e.id.split('.')[0]));
    for (const r of roots) assert.ok(r in DEFAULTS, `${sec.id} draws from a real DEFAULTS key (${r})`);
  }
});

// Schema invariants for every customization option.
//
// These tests never pin the exact option count: the deep-customization work
// lands section by section from other parts, so they assert the properties
// that must hold whatever the current schema holds - every section survives
// garbage, every leaf keeps its type, defaults round-trip losslessly, and the
// range metadata (when exported) clamps exactly.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../settings');

const { DEFAULTS, normalize } = S;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Every leaf path of a nested plain-object tree (arrays and empty objects are
// leaves).
function leaves(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? prefix + '.' + k : k;
    if (isPlainObject(v) && Object.keys(v).length) leaves(v, p, out);
    else out.push({ path: p, value: v });
  }
  return out;
}

// Object.isFrozen is shallow: every nested group must be frozen too.
function deepFrozen(obj, pathStr = 'DEFAULTS') {
  assert.ok(Object.isFrozen(obj), `${pathStr} is frozen`);
  if (isPlainObject(obj)) for (const [k, v] of Object.entries(obj)) deepFrozen(v, pathStr + '.' + k);
}

function getAt(obj, pathStr) {
  return pathStr.split('.').reduce((a, k) => (a == null ? undefined : a[k]), obj);
}

// Build a partial settings object shaped like { a: { b: value } } for a path.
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

const kindOf = (v) => (Array.isArray(v) ? 'array' : isPlainObject(v) ? 'object' : typeof v);

test('DEFAULTS is a deep-frozen, JSON-serializable schema', () => {
  deepFrozen(DEFAULTS);
  // comparing the JSON round-trip against the original catches values JSON
  // cannot carry (undefined, functions, NaN, class instances)
  assert.deepStrictEqual(JSON.parse(JSON.stringify(DEFAULTS)), DEFAULTS);
  for (const [group, value] of Object.entries(DEFAULTS)) {
    if (group === 'version') continue;
    assert.ok(isPlainObject(value), `${group} is a settings group`);
    assert.ok(Object.keys(value).length > 0, `${group} is not empty`);
  }
});

test('normalize(DEFAULTS) is lossless and warning-free', () => {
  const { value, warnings } = normalize(JSON.parse(JSON.stringify(DEFAULTS)));
  assert.deepStrictEqual(warnings, [], 'defaults produce no warnings');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(value)), JSON.parse(JSON.stringify(DEFAULTS)));
});

test('every leaf keeps its type under garbage input and never throws', () => {
  const garbage = ['not-a-value', -1e9, 1e9, null, {}, []];
  const all = [];
  for (const [group, value] of Object.entries(DEFAULTS)) {
    if (isPlainObject(value)) all.push(...leaves(value, group));
    else all.push({ path: group, value });
  }
  for (const { path, value: def } of all) {
    const want = kindOf(def);
    for (const bad of garbage) {
      let out;
      assert.doesNotThrow(() => { out = normalize(setAt(path, bad)); }, `${path} accepts ${JSON.stringify(bad)} without throwing`);
      const got = getAt(out.value, path);
      assert.strictEqual(kindOf(got), want, `${path} stays ${want} after ${JSON.stringify(bad)} (got ${JSON.stringify(got)})`);
      if (want === 'number') assert.ok(Number.isFinite(got), `${path} stays finite after ${JSON.stringify(bad)}`);
    }
  }
});

test('a wrong-typed section falls back without losing its keys', () => {
  for (const group of Object.keys(DEFAULTS)) {
    const { value } = normalize({ [group]: 'garbage' });
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(value[group])),
      JSON.parse(JSON.stringify(DEFAULTS[group])),
      `${group} falls back to its defaults`
    );
  }
});

test('unknown keys are dropped with a warning at the top level and nested', () => {
  const top = normalize({ backdoor: 1 });
  assert.ok(!('backdoor' in top.value));
  assert.ok(top.warnings.some((w) => /backdoor/.test(w)));
  const nested = normalize({ general: { evil: true } });
  assert.ok(!('evil' in nested.value.general));
  assert.ok(nested.warnings.some((w) => /general\.evil/.test(w)));
});

// When settings.js exports its range metadata, every declared bound is real:
// numbers clamp to it, enums accept exactly their list, booleans toggle.
test('SCHEMA ranges, enums and booleans match the schema', (t) => {
  const SCHEMA = S.SCHEMA;
  if (!SCHEMA) {
    t.diagnostic('settings.js does not export SCHEMA; range metadata is exercised through normalize only');
    return;
  }
  for (const [path, spec] of Object.entries(SCHEMA)) {
    assert.notStrictEqual(getAt(DEFAULTS, path), undefined, `${path} exists in DEFAULTS`);
    for (const [key, [lo, hi]] of Object.entries(spec.nums || {})) {
      const p = path + '.' + key;
      const def = getAt(DEFAULTS, p);
      assert.ok(typeof def === 'number' && def >= lo && def <= hi, `${p} default ${def} is inside ${lo}..${hi}`);
      assert.strictEqual(getAt(normalize(setAt(p, lo - 1000)).value, p), lo, `${p} clamps low to ${lo}`);
      assert.strictEqual(getAt(normalize(setAt(p, hi + 1000)).value, p), hi, `${p} clamps high to ${hi}`);
      assert.strictEqual(getAt(normalize(setAt(p, 'nope')).value, p), def, `${p} falls back on garbage`);
    }
    for (const key of spec.bools || []) {
      const p = path + '.' + key;
      const def = getAt(DEFAULTS, p);
      assert.strictEqual(typeof def, 'boolean', `${p} default is a boolean`);
      assert.strictEqual(getAt(normalize(setAt(p, !def)).value, p), !def, `${p} toggles`);
    }
    for (const [key, allowed] of Object.entries(spec.enums || {})) {
      const p = path + '.' + key;
      const def = getAt(DEFAULTS, p);
      assert.ok(allowed.includes(def), `${p} default ${JSON.stringify(def)} is one of ${allowed.join(', ')}`);
      for (const v of allowed) assert.strictEqual(getAt(normalize(setAt(p, v)).value, p), v, `${p} accepts ${v}`);
      assert.strictEqual(getAt(normalize(setAt(p, '__nope__')).value, p), def, `${p} falls back on an unknown value`);
    }
    for (const [key, extra] of Object.entries(spec.colors || {})) {
      const p = path + '.' + key;
      const def = getAt(DEFAULTS, p);
      const allowed = ['', ...(Array.isArray(extra) ? extra : [])];
      assert.ok(allowed.includes(def) || /^#[0-9a-f]{6}$/i.test(def), `${p} default is empty, #RRGGBB or one of ${allowed.join(', ')}`);
      assert.strictEqual(getAt(normalize(setAt(p, '#123456')).value, p).toLowerCase(), '#123456', `${p} accepts a hex colour`);
      for (const v of allowed.filter(Boolean)) assert.strictEqual(getAt(normalize(setAt(p, v)).value, p), v, `${p} accepts ${v}`);
      assert.strictEqual(getAt(normalize(setAt(p, 'red')).value, p), def, `${p} rejects a non-hex colour`);
    }
    for (const [key, meta] of Object.entries(spec.texts || {})) {
      const p = path + '.' + key;
      const def = getAt(DEFAULTS, p);
      assert.strictEqual(typeof def, 'string', `${p} default is text`);
      const max = Array.isArray(meta) ? meta[0] : typeof meta === 'number' ? meta : null;
      if (max) {
        const long = getAt(normalize(setAt(p, 'x'.repeat(max + 50))).value, p);
        assert.ok(long.length <= max, `${p} is capped at ${max} (got ${long.length})`);
      }
    }
  }
});

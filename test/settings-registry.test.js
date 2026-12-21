// Unit tests for settings-registry.js - plain node:test.
// The registry is the settings window's source of truth, so it must stay in
// sync with the schema in settings.js: every id is a real DEFAULTS leaf, every
// control type is one the window can render, and normalize() keeps each
// declared default's type and range.
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, normalize } = require('../settings');
const { TYPES, SECTIONS } = require('../settings-registry');

// Registry ids that intentionally do not exist in DEFAULTS (with the reason).
// Empty today: every setting in the window is a stored one.
const EXTRA_IDS = {};

const all = SECTIONS.flatMap((sec) => sec.settings.map((s) => ({ ...s, group: sec.id })));

function leaf(obj, id) {
  return id.split('.').reduce((o, k) => (o !== null && o !== undefined && typeof o === 'object' ? o[k] : undefined), obj);
}

test('sections and setting ids are unique and non-empty', () => {
  const secIds = SECTIONS.map((s) => s.id);
  assert.deepStrictEqual(secIds, [...new Set(secIds)]);
  const ids = all.map((s) => s.id);
  assert.deepStrictEqual(ids, [...new Set(ids)]);
  for (const sec of SECTIONS) {
    assert.ok(sec.id && sec.label && sec.icon, `section ${sec.id} needs id, label and icon`);
    assert.ok(sec.settings.length > 0, `section ${sec.id} is empty`);
    for (const s of sec.settings) assert.strictEqual(s.section, sec.id, `${s.id} section mismatch`);
  }
});

test('every registry id resolves to a DEFAULTS leaf (or the allowlist)', () => {
  for (const s of all) {
    const v = leaf(DEFAULTS, s.id);
    if (s.id in EXTRA_IDS) {
      assert.strictEqual(v, undefined, `${s.id} is allowlisted but exists in DEFAULTS - drop it from EXTRA_IDS`);
      continue;
    }
    assert.notStrictEqual(v, undefined, `${s.id} is not a leaf of DEFAULTS (add it there or to EXTRA_IDS)`);
  }
});

test('every setting has a known type and complete metadata', () => {
  for (const s of all) {
    assert.ok(TYPES.includes(s.type), `${s.id} has unknown type ${s.type}`);
    assert.ok(s.label, `${s.id} needs a label`);
    assert.strictEqual(typeof s.description, 'string', `${s.id} needs a description`);
    assert.notStrictEqual(s.default, undefined, `${s.id} needs a default`);
    if (s.type === 'slider') {
      assert.strictEqual(typeof s.min, 'number', `${s.id} slider needs a numeric min`);
      assert.strictEqual(typeof s.max, 'number', `${s.id} slider needs a numeric max`);
      assert.ok(s.min < s.max, `${s.id} slider needs min < max`);
      assert.ok(s.default >= s.min && s.default <= s.max, `${s.id} default is outside its range`);
      if (s.step !== undefined) assert.ok(s.step > 0, `${s.id} step must be positive`);
    } else {
      assert.strictEqual(s.min, undefined, `${s.id} is not a slider - drop min`);
      assert.strictEqual(s.max, undefined, `${s.id} is not a slider - drop max`);
    }
    if (s.type === 'select' || (s.type === 'color' && s.options)) {
      assert.ok(Array.isArray(s.options) && s.options.length > 0, `${s.id} needs options`);
      assert.ok(s.options.some((o) => String(o.value) === String(s.default)), `${s.id} default is not one of its options`);
    }
  }
});

test('normalize({}) gives each default back with the same type and range', () => {
  const { value } = normalize({});
  for (const s of all) {
    const v = leaf(value, s.id);
    assert.notStrictEqual(v, undefined, `${s.id} missing from normalize({})`);
    assert.strictEqual(typeof v, typeof s.default, `${s.id} normalized type differs from its default`);
    if (s.type === 'slider') assert.ok(v >= s.min && v <= s.max, `${s.id} normalized value out of range`);
    if (s.type === 'toggle') assert.strictEqual(typeof v, 'boolean', `${s.id} toggle must be boolean`);
    if (s.type === 'color' || s.type === 'text' || s.type === 'keybind') assert.strictEqual(typeof v, 'string', `${s.id} must normalize to a string`);
    if (s.type === 'select' && s.options) assert.ok(s.options.some((o) => String(o.value) === String(v)), `${s.id} normalized value is not an option`);
  }
});

// Unit tests for settings-registry.js - plain node:test, no electron.
// The registry is the settings window's source of truth, so it must cover
// every stored setting exactly once and agree with the schema in settings.js.
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS } = require('../settings');
const { SECTIONS, SETTINGS, get, bySection, checkRegistry } = require('../settings-registry');

const TYPES = ['toggle', 'slider', 'color', 'text', 'select', 'list'];
const sectionIds = new Set(SECTIONS.map((s) => s.id));

function leaf(obj, id) {
  return id.split('.').reduce((o, k) => (o !== null && o !== undefined && typeof o === 'object' ? o[k] : undefined), obj);
}

test('the registry covers DEFAULTS exactly: nothing missing, unknown or duplicated', () => {
  assert.deepStrictEqual(checkRegistry(DEFAULTS), { missing: [], unknown: [], duplicates: [] });
});

test('every entry has a label, a description, a known type and a known section', () => {
  for (const s of SETTINGS) {
    assert.ok(typeof s.label === 'string' && s.label.length > 0, `${s.id} needs a label`);
    assert.ok(typeof s.description === 'string' && s.description.length > 0, `${s.id} needs a description`);
    assert.ok(TYPES.includes(s.type), `${s.id} has unknown type ${s.type}`);
    assert.ok(sectionIds.has(s.section), `${s.id} uses unknown section ${s.section}`);
  }
});

test('every entry default matches the DEFAULTS leaf', () => {
  for (const s of SETTINGS) {
    assert.deepStrictEqual(s.default, leaf(DEFAULTS, s.id), `${s.id} default drifted from settings.js`);
  }
});

test('every slider declares a numeric range that contains its default', () => {
  for (const s of SETTINGS.filter((x) => x.type === 'slider')) {
    assert.strictEqual(typeof s.min, 'number', `${s.id} slider needs a numeric min`);
    assert.strictEqual(typeof s.max, 'number', `${s.id} slider needs a numeric max`);
    assert.ok(s.min < s.max, `${s.id} slider needs min < max`);
    assert.ok(s.min <= s.default && s.default <= s.max, `${s.id} default is outside ${s.min}..${s.max}`);
    if (s.step !== undefined) assert.ok(s.step > 0, `${s.id} step must be positive`);
  }
});

test('only sliders carry min/max', () => {
  for (const s of SETTINGS.filter((x) => x.type !== 'slider')) {
    assert.strictEqual(s.min, undefined, `${s.id} is not a slider - drop min`);
    assert.strictEqual(s.max, undefined, `${s.id} is not a slider - drop max`);
  }
});

test('section ids are unique and bySection groups the entries', () => {
  assert.deepStrictEqual(SECTIONS.map((s) => s.id), [...new Set(SECTIONS.map((s) => s.id))]);
  assert.ok(bySection('appearance').length > 0, 'appearance must have settings');
  for (const sec of SECTIONS) {
    for (const s of bySection(sec.id)) assert.strictEqual(s.section, sec.id, `${s.id} section mismatch`);
  }
  assert.deepStrictEqual(bySection('no-such-section'), []);
});

test('get returns the entry by id', () => {
  assert.strictEqual(get('appearance.glow').default, DEFAULTS.appearance.glow);
  assert.strictEqual(get('no.such.setting'), undefined);
});

test('checkRegistry flags missing and unknown ids', () => {
  const report = checkRegistry({ appearance: { glow: 35, brandNew: true } });
  assert.ok(report.missing.includes('appearance.brandNew'), 'a new DEFAULTS leaf must be reported missing');
  assert.ok(report.unknown.includes('appearance.accent'), 'entries absent from defaults must be reported unknown');
  assert.ok(!report.unknown.includes('appearance.glow'), 'a known id must not be reported unknown');
  assert.deepStrictEqual(report.duplicates, []);
});

// Unit tests for settings-registry.js - plain node:test.
// The registry is the settings window's source of truth, so it must stay in
// sync with settings.js: every id is a real DEFAULTS leaf (registered once),
// every control type is one the window can render, ranges and enum options
// match SCHEMA, and normalize() keeps each declared default's type and range.
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, SCHEMA, normalize } = require('../settings');
const { TYPES, SECTIONS, COMPOSITES, resolveComposite } = require('../settings-registry');

// Non-scalar DEFAULTS leaves that are custom editors in the window, not
// registry controls: the rail order/visibility lists and the saved layouts.
const CUSTOM_EDITORS = new Set([
  'table.layouts',
  'table.order',
  'table.hidden',
  'table.collapsed',
  'table.sections',
]);

// Scalar DEFAULTS leaves that are data, not user controls, so they stay out of
// the registry: the internal settings file version, and the epoch-ms mute
// timestamp (rendering it as a capped slider would discard the real mute time).
const NON_CONTROL = new Map([
  ['version', 'internal settings file version, not a user control'],
  ['notifications.mutedUntil', 'epoch-ms mute timestamp; a slider would corrupt it'],
]);

const all = SECTIONS.flatMap((sec) => sec.settings);

function leaf(obj, id) {
  return id.split('.').reduce((o, k) => (o !== null && o !== undefined && typeof o === 'object' ? o[k] : undefined), obj);
}

// Every scalar leaf of a DEFAULTS-like object ('a.b.c' paths; arrays count as
// leaves, plain objects are walked).
function scalarLeaves(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0) scalarLeaves(v, p, out);
    else out.push(p);
  }
  return out;
}

// The SCHEMA entry ('pill.look', 'island', ...) that describes an id, if any.
function schemaHit(id) {
  let best = null;
  for (const [groupPath, spec] of Object.entries(SCHEMA)) {
    if (!id.startsWith(groupPath + '.')) continue;
    const key = id.slice(groupPath.length + 1);
    if (key.includes('.')) continue;
    if (!best || groupPath.length > best.groupPath.length) best = { groupPath, spec, key };
  }
  return best;
}

test('sections and setting ids are unique and non-empty', () => {
  const secIds = SECTIONS.map((s) => s.id);
  assert.deepStrictEqual(secIds, [...new Set(secIds)]);
  const ids = all.map((s) => s.id);
  assert.deepStrictEqual(ids, [...new Set(ids)]);
  for (const sec of SECTIONS) {
    assert.ok(sec.id && sec.label && sec.icon, `section ${sec.id} needs id, label and icon`);
    assert.ok(typeof sec.description === 'string' && sec.description.length > 0, `section ${sec.id} needs a description`);
    assert.ok(sec.settings.length > 0, `section ${sec.id} is empty`);
    for (const s of sec.settings) assert.strictEqual(s.section, sec.id, `${s.id} section mismatch`);
  }
});

test('the registry has exactly the 13 expected sections in order', () => {
  const required = [
    ['appearance', 'Appearance & Themes'],
    ['pill', 'Pill'],
    ['faces', 'Pill Faces'],
    ['island', 'Floating Pill & Island'],
    ['modules', 'Pill Modules & Live Activities'],
    ['table', 'Dropdown Table'],
    ['dock', 'Dock & Shortcuts'],
    ['notif', 'Notifications & Media'],
    ['system', 'System & Daemons'],
    ['motion', 'Animations & Performance'],
    ['a11y', 'Accessibility'],
    ['advanced', 'Advanced, Backup & About'],
    ['sections', 'Sections'],
  ];
  assert.deepStrictEqual(SECTIONS.map((s) => [s.id, s.label]), required);
});

test('every registry id resolves to a DEFAULTS leaf with an identical default', () => {
  for (const s of all) {
    const v = leaf(DEFAULTS, s.id);
    assert.notStrictEqual(v, undefined, `${s.id} is not a leaf of DEFAULTS`);
    assert.deepStrictEqual(s.default, v, `${s.id} default does not match DEFAULTS`);
  }
});

test('every scalar DEFAULTS leaf is registered exactly once', () => {
  const counts = new Map();
  for (const s of all) counts.set(s.id, (counts.get(s.id) || 0) + 1);
  const expected = scalarLeaves(DEFAULTS).filter((p) => !CUSTOM_EDITORS.has(p) && !NON_CONTROL.has(p));
  for (const p of expected) assert.ok(counts.has(p), `${p} is a scalar DEFAULTS leaf but is not registered`);
  for (const [id, n] of counts) {
    assert.strictEqual(n, 1, `${id} is registered ${n} times`);
    assert.ok(expected.includes(id), `${id} is registered but is not a scalar DEFAULTS leaf`);
  }
  for (const p of CUSTOM_EDITORS) {
    assert.ok(!counts.has(p), `${p} is a custom editor and must not be a registry control`);
    assert.ok(scalarLeaves(DEFAULTS).includes(p), `${p} is no longer a DEFAULTS leaf - update CUSTOM_EDITORS`);
  }
  for (const [id, reason] of NON_CONTROL) {
    assert.ok(!counts.has(id), `${id} is data, not a control (${reason}) - keep it out of the registry`);
    assert.ok(scalarLeaves(DEFAULTS).includes(id), `${id} is no longer a DEFAULTS leaf - update NON_CONTROL`);
  }
});

test('every setting has a known type and complete metadata', () => {
  for (const s of all) {
    assert.ok(TYPES.includes(s.type), `${s.id} has unknown type ${s.type}`);
    assert.ok(s.label, `${s.id} needs a label`);
    assert.ok(typeof s.description === 'string' && s.description.length > 0, `${s.id} needs a description`);
    assert.ok(typeof s.keywords === 'string' && s.keywords.length > 0, `${s.id} needs search keywords`);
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

test('registry types, ranges and options match SCHEMA', () => {
  for (const s of all) {
    const hit = schemaHit(s.id);
    if (!hit) continue;
    const { spec, key } = hit;
    if (spec.nums && spec.nums[key]) {
      assert.strictEqual(s.type, 'slider', `${s.id} is a number in SCHEMA but not a slider`);
      assert.deepStrictEqual([s.min, s.max], spec.nums[key].slice(0, 2), `${s.id} min/max differ from SCHEMA`);
    }
    if (spec.bools && spec.bools.includes(key)) assert.strictEqual(s.type, 'toggle', `${s.id} is a bool in SCHEMA but not a toggle`);
    if (spec.enums && spec.enums[key]) {
      assert.strictEqual(s.type, 'select', `${s.id} is an enum in SCHEMA but not a select`);
      assert.deepStrictEqual(
        s.options.map((o) => String(o.value)),
        spec.enums[key].map(String),
        `${s.id} option values differ from SCHEMA`,
      );
    }
    if (spec.colors && key in spec.colors) assert.strictEqual(s.type, 'color', `${s.id} is a colour in SCHEMA but not a color control`);
    if (spec.texts && key in spec.texts) assert.strictEqual(s.type, 'text', `${s.id} is text in SCHEMA but not a text control`);
  }
});

test('every entry has a group and the section groups cover it', () => {
  for (const sec of SECTIONS) {
    assert.ok(Array.isArray(sec.groups) && sec.groups.length > 0, `section ${sec.id} needs a groups order array`);
    assert.deepStrictEqual(sec.groups, [...new Set(sec.groups)], `section ${sec.id} groups must be unique`);
    for (const s of sec.settings) {
      assert.ok(typeof s.group === 'string' && s.group.length > 0, `${s.id} needs a group`);
      assert.ok(sec.groups.includes(s.group), `${s.id} group "${s.group}" is not in ${sec.id}.groups`);
    }
    for (const g of sec.groups) {
      assert.ok(sec.settings.some((s) => s.group === g), `section ${sec.id} group "${g}" has no settings`);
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

const composites = Array.isArray(COMPOSITES) ? COMPOSITES : [];

function leafDef(id) {
  const hit = schemaHit(id);
  if (!hit) return null;
  const { spec, key } = hit;
  if (spec.nums && spec.nums[key]) return { kind: 'num', range: spec.nums[key] };
  if (spec.bools && spec.bools.includes(key)) return { kind: 'bool' };
  if (spec.enums && spec.enums[key]) return { kind: 'enum', options: spec.enums[key] };
  if (spec.colors && key in spec.colors) return { kind: 'color', named: spec.colors[key] || [] };
  if (spec.texts && key in spec.texts) return { kind: 'text', max: spec.texts[key] };
  return null;
}

function valueValidForLeaf(id, v) {
  const def = leafDef(id);
  const d = leaf(DEFAULTS, id);
  if (!def) {
    // sections.* leaves (and any other non-SCHEMA leaf) validate by default type.
    if (typeof d === 'boolean') return typeof v === 'boolean';
    if (typeof d === 'number') return typeof v === 'number' && Number.isFinite(v);
    if (typeof d === 'string') return typeof v === 'string';
    return false;
  }
  if (def.kind === 'bool') return typeof v === 'boolean';
  if (def.kind === 'num') return typeof v === 'number' && Number.isFinite(v) && v >= def.range[0] && v <= def.range[1];
  if (def.kind === 'enum') return typeof v === 'string' && def.options.includes(v);
  if (def.kind === 'color') return v === '' || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) || (def.named || []).includes(v);
  if (def.kind === 'text') return typeof v === 'string' && v.length <= def.max;
  return false;
}

test('composites are a small, well-formed presentation layer (10-20)', () => {
  assert.ok(composites.length >= 10 && composites.length <= 20, `expected 10-20 composites, got ${composites.length}`);
  const ids = composites.map((c) => c.id);
  assert.deepStrictEqual(ids, [...new Set(ids)], 'composite ids must be unique');
  for (const c of composites) {
    assert.strictEqual(c.kind, 'composite', `${c.id} kind`);
    assert.ok(typeof c.label === 'string' && c.label.length > 0, `${c.id} label`);
    assert.ok(typeof c.description === 'string' && c.description.length > 0, `${c.id} description`);
    assert.ok(typeof c.keywords === 'string' && c.keywords.length > 0, `${c.id} keywords`);
    assert.ok(Array.isArray(c.leaves) && c.leaves.length > 0, `${c.id} leaves`);
    assert.ok(Array.isArray(c.presets) && c.presets.length >= 2, `${c.id} presets`);
    assert.ok(typeof c.section === 'string' && c.section.length > 0, `${c.id} section`);
    assert.ok(typeof c.group === 'string' && c.group.length > 0, `${c.id} group`);
  }
});

test('every composite leaf exists in DEFAULTS and in the registry (no new schema)', () => {
  const regIds = new Set(all.map((s) => s.id));
  for (const c of composites) {
    for (const id of c.leaves) {
      assert.notStrictEqual(leaf(DEFAULTS, id), undefined, `${c.id} leaf ${id} missing from DEFAULTS`);
      assert.ok(regIds.has(id), `${c.id} leaf ${id} missing from registry`);
    }
  }
});

test('composite presets only write declared leaves and values are valid', () => {
  for (const c of composites) {
    const leafSet = new Set(c.leaves);
    assert.strictEqual(leafSet.size, c.leaves.length, `${c.id} declares duplicate leaves`);
    const seen = new Set();
    for (const p of c.presets) {
      assert.ok(typeof p.value === 'string' && p.value.length > 0, `${c.id} preset value`);
      assert.ok(typeof p.label === 'string' && p.label.length > 0, `${c.id} preset label`);
      assert.ok(p.sets && typeof p.sets === 'object' && !Array.isArray(p.sets), `${c.id} preset ${p.value} sets`);
      assert.ok(!seen.has(p.value), `${c.id} duplicate preset value ${p.value}`);
      seen.add(p.value);
      const keys = Object.keys(p.sets);
      assert.deepStrictEqual(keys.sort(), [...c.leaves].sort(), `${c.id} preset ${p.value} must write exactly its leaves`);
      for (const [k, v] of Object.entries(p.sets)) {
        assert.ok(leafSet.has(k), `${c.id} preset ${p.value} writes undeclared leaf ${k}`);
        assert.ok(valueValidForLeaf(k, v), `${c.id} preset ${p.value} has invalid value for ${k}: ${JSON.stringify(v)}`);
      }
    }
  }
});

test('no leaf is written by two composites', () => {
  const owner = new Map();
  for (const c of composites) {
    for (const id of c.leaves) {
      assert.ok(!owner.has(id), `leaf ${id} is written by both ${owner.get(id)} and ${c.id}`);
      owner.set(id, c.id);
    }
  }
});

test('resolveComposite derives a named preset or custom from defaults consistently', () => {
  assert.strictEqual(typeof resolveComposite, 'function', 'resolveComposite exported');
  for (const c of composites) {
    const v = resolveComposite(c, DEFAULTS);
    const names = c.presets.map((p) => p.value);
    assert.ok(v === 'custom' || names.includes(v), `${c.id} resolved to unexpected value ${v}`);
    // Consistent: resolving again yields the same answer.
    assert.strictEqual(resolveComposite(c, DEFAULTS), v, `${c.id} resolution not stable`);
  }
  // Sanity: a known cluster resolves to its shipped default preset.
  const byId = new Map(composites.map((c) => [c.id, c]));
  const notif = byId.get('sections.notif.display');
  assert.ok(notif, 'sections.notif.display exists');
  assert.strictEqual(resolveComposite(notif, DEFAULTS), 'full');
  const sys = byId.get('system.display');
  assert.ok(sys, 'system.display exists');
  assert.strictEqual(resolveComposite(sys, DEFAULTS), 'default');
  // A mutated source that matches no preset resolves to custom.
  const mutated = JSON.parse(JSON.stringify(DEFAULTS));
  mutated.sections.notif.showBody = false;
  mutated.sections.notif.showMeta = true;
  mutated.sections.notif.showActions = true;
  mutated.sections.notif.showUnreadDot = true;
  assert.strictEqual(resolveComposite(notif, mutated), 'custom');
});

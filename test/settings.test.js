// Unit tests for settings.js - plain node:test, temp folders only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULTS, SCHEMA, SECTION_IDS, normalize, atomicWrite, defaultPath, SettingsStore } = require('../settings');

function tmpSettings() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiru-settings-'));
  return { dir, file: path.join(dir, 'settings.json') };
}

test('first run creates the file with defaults', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  const v = s.load();
  assert.deepStrictEqual(v, JSON.parse(JSON.stringify(DEFAULTS)));
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(onDisk, v);
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
});

test('corrupt JSON falls back to defaults without throwing', () => {
  const { file } = tmpSettings();
  fs.writeFileSync(file, '{nope');
  const s = new SettingsStore(file);
  const v = s.load();
  assert.strictEqual(v.appearance.accent, DEFAULTS.appearance.accent);
  assert.ok(s.warnings.some((w) => /could not read settings/.test(w)));
});

test('values are validated and clamped', () => {
  const { value, warnings } = normalize({ appearance: { accent: '#38bdf8', glow: 250, pillOpacity: 5 } });
  assert.strictEqual(value.appearance.accent, '#38BDF8');
  assert.strictEqual(value.appearance.glow, 100);
  assert.strictEqual(value.appearance.pillOpacity, 60);
  assert.strictEqual(warnings.length, 2);

  const bad = normalize({ appearance: { accent: 'red', glow: 'loud' } });
  assert.strictEqual(bad.value.appearance.accent, DEFAULTS.appearance.accent);
  assert.strictEqual(bad.value.appearance.glow, DEFAULTS.appearance.glow);
  assert.strictEqual(bad.value.appearance.pillOpacity, DEFAULTS.appearance.pillOpacity);
});

test('unknown keys are dropped with a warning', () => {
  const { value, warnings } = normalize({ appearance: { accent: '#EF4444', evil: true }, backdoor: 1 });
  assert.deepStrictEqual(Object.keys(value.appearance).sort(), ['accent', 'edge', 'fontScale', 'glow', 'iconSize', 'look', 'pillColor', 'pillOpacity', 'radius', 'theme']);
  assert.ok(!('backdoor' in value));
  assert.strictEqual(warnings.filter((w) => /unknown setting/.test(w)).length, 2);
});

test('set() merges, persists and notifies once per change', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  const seen = [];
  const off = s.onChange((v) => seen.push(v.appearance.glow));
  const v = s.set({ appearance: { glow: 80 } });
  assert.strictEqual(v.appearance.glow, 80);
  assert.strictEqual(v.appearance.accent, DEFAULTS.appearance.accent);
  assert.deepStrictEqual(seen, [80]);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).appearance.glow, 80);
  off();
  s.set({ appearance: { glow: 10 } });
  assert.deepStrictEqual(seen, [80]);
});

test('reset() restores the defaults', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ appearance: { accent: '#EC4899', glow: 1 } });
  const v = s.reset();
  assert.deepStrictEqual(v, JSON.parse(JSON.stringify(DEFAULTS)));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), v);
});

test('export/import round-trips; bad import keeps the current value', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ appearance: { accent: '#A855F7', pillOpacity: 70 } });
  const json = s.export();
  s.reset();
  const v = s.import(json);
  assert.strictEqual(v.appearance.accent, '#A855F7');
  assert.strictEqual(v.appearance.pillOpacity, 70);
  assert.throws(() => s.import('{broken'), /not valid JSON/);
  assert.strictEqual(s.get().appearance.accent, '#A855F7');
});

test('atomic writes leave no temp files behind', () => {
  const { dir, file } = tmpSettings();
  atomicWrite(file, '{"a":1}\n');
  atomicWrite(file, '{"a":2}\n');
  assert.deepStrictEqual(fs.readdirSync(dir), ['settings.json']);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"a":2}\n');
});

test('defaultPath honours XDG_CONFIG_HOME', () => {
  assert.strictEqual(defaultPath({ XDG_CONFIG_HOME: '/tmp/xdg' }, '/home/u'), '/tmp/xdg/shiru-island/settings.json');
  assert.strictEqual(defaultPath({}, '/home/u'), '/home/u/.config/shiru-island/settings.json');
});

test('exotic values never throw (BigInt, cycles, inherited keys)', () => {
  const cyc = { appearance: { accent: 10n, glow: 20n } };
  cyc.self = cyc;
  assert.doesNotThrow(() => normalize(cyc));
  const { value, warnings } = normalize(cyc);
  assert.strictEqual(value.appearance.accent, DEFAULTS.appearance.accent);
  assert.strictEqual(value.appearance.glow, DEFAULTS.appearance.glow);
  // inherited Object.prototype names are not "known" schema keys
  assert.ok(warnings.some((w) => /unknown setting "self"/.test(w)));
  assert.ok(!warnings.some((w) => /toString/.test(w)));
});

test('import rejects non-object JSON', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  for (const bad of ['null', '[1,2]', '42', '"x"']) assert.throws(() => s.import(bad), /expected a settings object/);
});

test('a failed write leaves the stored value unchanged', { skip: process.getuid && process.getuid() === 0 }, () => {
  const { dir, file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ appearance: { glow: 40 } });
  fs.chmodSync(dir, 0o500);
  try {
    assert.throws(() => s.set({ appearance: { glow: 90 } }), /EACCES|EPERM/);
  } finally {
    fs.chmodSync(dir, 0o700);
  }
  assert.strictEqual(s.get().appearance.glow, 40);
  assert.deepStrictEqual(fs.readdirSync(dir), ['settings.json']);
});

test('general booleans are validated', () => {
  const { value, warnings } = normalize({ general: { h12: true, longDate: 'yes', reducedMotion: 1, highContrast: true, extra: 2 } });
  assert.strictEqual(value.general.h12, true);
  assert.strictEqual(value.general.longDate, false);
  assert.strictEqual(value.general.reducedMotion, false);
  assert.strictEqual(value.general.highContrast, true);
  assert.strictEqual(warnings.filter((w) => /not a boolean/.test(w)).length, 2);
  assert.ok(warnings.some((w) => /general.extra/.test(w)));
  // a broken group falls back without touching the others
  const mixed = normalize({ appearance: { glow: 90 }, general: 'nope' });
  assert.strictEqual(mixed.value.appearance.glow, 90);
  assert.deepStrictEqual(mixed.value.general, { h12: false, longDate: false, reducedMotion: false, highContrast: false });
});

test('notifications group is validated', () => {
  const { value } = normalize({ notifications: { dnd: true, mutedUntil: 1234567890.7 } });
  assert.strictEqual(value.notifications.dnd, true);
  assert.strictEqual(value.notifications.mutedUntil, 1234567890);
  const bad = normalize({ notifications: { dnd: 'yes', mutedUntil: -5 } });
  assert.strictEqual(bad.value.notifications.dnd, false);
  assert.strictEqual(bad.value.notifications.mutedUntil, 0);
  assert.strictEqual(bad.warnings.filter((w) => /notifications\./.test(w)).length, 2);
});

test('table layout lists are sanitized', () => {
  const { value, warnings } = normalize({ table: { order: ['bt', 'bt', 'notif', 42, ''], hidden: ['media'] } });
  assert.deepStrictEqual(value.table.order, ['bt', 'notif']);
  assert.deepStrictEqual(value.table.hidden, ['media']);
  assert.ok(warnings.length >= 2);
  const bad = normalize({ table: { order: 'nope' } });
  assert.deepStrictEqual(bad.value.table.order, []);
  assert.deepStrictEqual(bad.value.table.hidden, []);
});

test('partial groups merge instead of replacing their siblings', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ table: { order: ['bt', 'notif'], hidden: ['media'] } });
  const v = s.set({ table: { columns: 2 } });
  assert.deepStrictEqual(v.table.order, ['bt', 'notif']);
  assert.deepStrictEqual(v.table.hidden, ['media']);
  assert.strictEqual(v.table.columns, 2);
  assert.strictEqual(v.table.gap, 9);
});

test('table columns and gap are clamped', () => {
  const { value } = normalize({ table: { columns: 7.6, gap: 900 } });
  assert.strictEqual(value.table.columns, 2);
  assert.strictEqual(value.table.gap, 24);
  const low = normalize({ table: { columns: 0, gap: 1 } });
  assert.strictEqual(low.value.table.columns, 1);
  assert.strictEqual(low.value.table.gap, 4);
});

test('saved table layouts are validated', () => {
  const { value, warnings } = normalize({
    table: {
      layouts: {
        Compact: { order: ['bt', 'notif', 'bt'], hidden: ['media'], columns: 9, gap: 1 },
        '': { order: ['x'] },
        Bad: 'nope',
      },
    },
  });
  assert.deepStrictEqual(Object.keys(value.table.layouts), ['Compact']);
  assert.deepStrictEqual(value.table.layouts.Compact.order, ['bt', 'notif']);
  assert.strictEqual(value.table.layouts.Compact.columns, 2);
  assert.strictEqual(value.table.layouts.Compact.gap, 4);
  assert.ok(warnings.length >= 3);
  assert.deepStrictEqual(normalize({ table: { layouts: [] } }).value.table.layouts, {});
});

test('theme ids are validated as short strings', () => {
  assert.strictEqual(normalize({ appearance: { theme: 'blue' } }).value.appearance.theme, 'blue');
  assert.strictEqual(normalize({ appearance: { theme: 42 } }).value.appearance.theme, 'default');
  assert.strictEqual(normalize({ appearance: { theme: 'x'.repeat(25) } }).value.appearance.theme, 'default');
  assert.strictEqual(normalize({ appearance: { theme: '' } }).value.appearance.theme, 'default');
});

test('custom pill colour and radius are validated', () => {
  const { value } = normalize({ appearance: { pillColor: '#a1b2c3', radius: 99 } });
  assert.strictEqual(value.appearance.pillColor, '#A1B2C3');
  assert.strictEqual(value.appearance.radius, 30);
  const bad = normalize({ appearance: { pillColor: 'red', radius: 2 } });
  assert.strictEqual(bad.value.appearance.pillColor, '');
  assert.strictEqual(bad.value.appearance.radius, 14);
});

test('pill face is validated as a short string', () => {
  assert.strictEqual(normalize({ pill: { face: 'minimal' } }).value.pill.face, 'minimal');
  assert.strictEqual(normalize({ pill: { face: 3 } }).value.pill.face, 'full');
  assert.strictEqual(normalize({ pill: { face: '' } }).value.pill.face, 'full');
});

test('pill widget switches are validated', () => {
  const { value, warnings } = normalize({ pill: { widgets: { sysmon: true, evil: 1 } } });
  assert.strictEqual(value.pill.widgets.sysmon, true);
  assert.deepStrictEqual(Object.keys(value.pill.widgets), ['sysmon', 'clipboard']);
  assert.ok(warnings.some((w) => /pill\.widgets\.evil/.test(w)));
  const bad = normalize({ pill: { widgets: { sysmon: 'yes' } } });
  assert.strictEqual(bad.value.pill.widgets.sysmon, false);
  // partial group updates keep the other pill options
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ pill: { offsetY: 12 } });
  const v = s.set({ pill: { widgets: { sysmon: true } } });
  assert.strictEqual(v.pill.offsetY, 12);
  assert.strictEqual(v.pill.widgets.sysmon, true);
});

test('quiet hours are validated', () => {
  const { value, warnings } = normalize({ notifications: { quiet: { enabled: true, from: '23:30', to: '7:00' } } });
  assert.strictEqual(value.notifications.quiet.enabled, true);
  assert.strictEqual(value.notifications.quiet.from, '23:30');
  assert.strictEqual(value.notifications.quiet.to, '08:00'); // invalid -> default
  assert.ok(warnings.some((w) => /quiet\.to/.test(w)));
  const bad = normalize({ notifications: { quiet: 'nope' } });
  assert.strictEqual(bad.value.notifications.quiet.enabled, false);
});

test('shortcut accelerators are validated', () => {
  const { value, warnings } = normalize({ shortcuts: { enabled: false, mute: 'Control+Shift+X', table: '', focus: 42 } });
  assert.strictEqual(value.shortcuts.enabled, false);
  assert.strictEqual(value.shortcuts.mute, 'Control+Shift+X');
  assert.strictEqual(value.shortcuts.table, 'Control+Alt+I');
  assert.strictEqual(value.shortcuts.focus, 'Control+Alt+F');
  assert.strictEqual(warnings.filter((w) => /shortcuts\./.test(w)).length, 2);
});

test('pill look knobs (edge, icon size, font scale) are clamped', () => {
  const { value, warnings } = normalize({ appearance: { edge: 150, iconSize: 5, fontScale: 999 } });
  assert.strictEqual(value.appearance.edge, 100);
  assert.strictEqual(value.appearance.iconSize, 60);
  assert.strictEqual(value.appearance.fontScale, 130);
  assert.strictEqual(warnings.filter((w) => /appearance\.(edge|iconSize|fontScale)/.test(w)).length, 3);

  const low = normalize({ appearance: { edge: -4, iconSize: 90.6, fontScale: 1 } });
  assert.strictEqual(low.value.appearance.edge, 0);
  assert.strictEqual(low.value.appearance.iconSize, 91);
  assert.strictEqual(low.value.appearance.fontScale, 80);

  // NaN / null / garbage fall back to the defaults instead of leaking through
  const bad = normalize({ appearance: { edge: NaN, iconSize: null, fontScale: 'wide' } });
  assert.strictEqual(bad.value.appearance.edge, DEFAULTS.appearance.edge);
  assert.strictEqual(bad.value.appearance.iconSize, DEFAULTS.appearance.iconSize);
  assert.strictEqual(bad.value.appearance.fontScale, DEFAULTS.appearance.fontScale);
  assert.ok([bad.value.appearance.edge, bad.value.appearance.iconSize, bad.value.appearance.fontScale].every(Number.isFinite));
});

test('table row height and pager visibility are validated', () => {
  const { value } = normalize({ table: { rowHeight: 999, pager: false } });
  assert.strictEqual(value.table.rowHeight, 56);
  assert.strictEqual(value.table.pager, false);
  assert.strictEqual(normalize({ table: { rowHeight: 2 } }).value.table.rowHeight, 28);
  assert.strictEqual(normalize({ table: { rowHeight: '44' } }).value.table.rowHeight, 44);
  assert.strictEqual(normalize({ table: { pager: 'yes' } }).value.table.pager, true);
});

test('section list drops unknown ids and appends missing ones (migration)', () => {
  const { value, warnings } = normalize({ table: { sections: ['bt', 'nope', { id: 'notif', hidden: true }, { id: 'bt' }] } });
  const ids = value.table.sections.map((s) => s.id);
  assert.strictEqual(ids[0], 'bt');
  assert.strictEqual(ids[1], 'notif');
  assert.deepStrictEqual([...ids].sort(), [...SECTION_IDS].sort());
  assert.strictEqual(value.table.sections.find((s) => s.id === 'notif').hidden, true);
  assert.strictEqual(value.table.sections.find((s) => s.id === 'bt').hidden, false);
  assert.ok(warnings.some((w) => /unknown section/.test(w)));
  assert.ok(warnings.some((w) => /duplicate section/.test(w)));

  // an old stored list that predates a section gains it at the end
  const old = SECTION_IDS.slice(0, -1).map((id) => ({ id, hidden: id === 'media' }));
  const migrated = normalize({ table: { sections: old } }).value.table.sections;
  assert.strictEqual(migrated.length, SECTION_IDS.length);
  assert.strictEqual(migrated[migrated.length - 1].id, SECTION_IDS[SECTION_IDS.length - 1]);
  assert.strictEqual(migrated.find((s) => s.id === 'media').hidden, true);

  // a bad hidden flag shows the section; a non-list falls back to the default
  assert.strictEqual(normalize({ table: { sections: [{ id: 'sys', hidden: 'yes' }] } }).value.table.sections.find((s) => s.id === 'sys').hidden, false);
  assert.deepStrictEqual(normalize({ table: { sections: 'bt' } }).value.table.sections, []);
  assert.deepStrictEqual(normalize({}).value.table.sections, []);
});

test('new pill and table keys survive an export/import round-trip', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({
    appearance: { edge: 42, iconSize: 120, fontScale: 90 },
    table: { rowHeight: 48, pager: false, sections: [{ id: 'bt', hidden: true }, { id: 'notif' }] },
  });
  const json = s.export();
  s.reset();
  assert.strictEqual(s.get().appearance.edge, DEFAULTS.appearance.edge);
  const v = s.import(json);
  assert.strictEqual(v.appearance.edge, 42);
  assert.strictEqual(v.appearance.iconSize, 120);
  assert.strictEqual(v.appearance.fontScale, 90);
  assert.strictEqual(v.table.rowHeight, 48);
  assert.strictEqual(v.table.pager, false);
  assert.strictEqual(v.table.sections.length, SECTION_IDS.length);
  assert.strictEqual(v.table.sections[0].id, 'bt');
  assert.strictEqual(v.table.sections[0].hidden, true);
});

// Every Part 2 dropdown-shell option with its shipped default. Kept local so
// the test fails loudly when a key is dropped from DEFAULTS.table.
const SHELL_DEFAULTS = {
  radius: 40, padX: 18, padT: 18, padB: 14, maxW: 560, offsetY: 0, offsetX: 0,
  borderA: 9, shadow: 100, tint: 0, accentEdge: 0, headerH: 36, titleSize: 17, titleWeight: 650,
  headerTitle: true, headerDot: true, headerStatus: 'full', headerGear: true, gearSide: 'right',
  headerCustomize: true, headerCollapse: true, headerClose: true,
  navStyle: 'segmented', navIcons: true, navLabels: true, navWrap: false, navGap: 3, navPad: 3,
  navHeight: 28, navRadius: 14, navActive: 'white', navFont: 11.5, navKeys: true, navAutoscroll: false,
  navMarginT: 14, navMarginB: 12,
  dock: true, dockPos: 'bottom', dockFocus: true, dockMute: true, dockAlerts: true, dockSettings: true,
  dockLabels: false, dockSize: 38, dockGap: 4, dockPad: 5, dockRadius: 25, dockActive: 'white',
  dockBorder: true, dockShadow: true,
  scrollMax: 336, sectionAnim: true, animSpeed: 100, openAnim: 'slide', closeOutside: true,
  closeEscape: true, closeOnPill: true, rememberSection: true, scrollKeep: true, dockTooltips: true,
};

test('dropdown shell options all exist in DEFAULTS.table', () => {
  assert.strictEqual(Object.keys(SHELL_DEFAULTS).length, 60);
  for (const [key, def] of Object.entries(SHELL_DEFAULTS)) assert.strictEqual(DEFAULTS.table[key], def, `table.${key}`);
  const normalized = normalize({}).value.table;
  for (const [key, def] of Object.entries(SHELL_DEFAULTS)) assert.strictEqual(normalized[key], def, `normalize keeps table.${key}`);
});

test('dropdown shell numbers clamp and round to their step', () => {
  const { value, warnings } = normalize({
    table: {
      radius: 99, padX: 0, maxW: 999, offsetX: -999, borderA: 90, headerH: 3,
      titleWeight: 674, navFont: 14.26, dockSize: 999, scrollMax: 12, animSpeed: 999,
      navGap: 3.6,
    },
  });
  assert.strictEqual(value.table.radius, 48);
  assert.strictEqual(value.table.padX, 8);
  assert.strictEqual(value.table.maxW, 680);
  assert.strictEqual(value.table.offsetX, -80);
  assert.strictEqual(value.table.borderA, 40);
  assert.strictEqual(value.table.headerH, 28);
  assert.strictEqual(value.table.titleWeight, 650); // nearest 50
  assert.strictEqual(value.table.navFont, 14.5); // nearest 0.5
  assert.strictEqual(value.table.dockSize, 46);
  assert.strictEqual(value.table.scrollMax, 200);
  assert.strictEqual(value.table.animSpeed, 160);
  assert.strictEqual(value.table.navGap, 4); // integers round
  assert.ok(warnings.filter((w) => /table\./.test(w)).length >= 9);
  // in range values are only rounded, never clamped
  const fine = normalize({ table: { titleWeight: 676, navFont: 11.2 } }).value.table;
  assert.strictEqual(fine.titleWeight, 700);
  assert.strictEqual(fine.navFont, 11);
  // garbage falls back to the default
  const bad = normalize({ table: { radius: 'wide', navFont: null } }).value.table;
  assert.strictEqual(bad.radius, 40);
  assert.strictEqual(bad.navFont, 11.5);
});

test('dropdown shell enums and booleans fall back to their defaults', () => {
  const { value, warnings } = normalize({
    table: { navStyle: 'fancy', headerStatus: 3, gearSide: 'up', dockActive: 'loud', openAnim: 'zoom', headerTitle: 'yes', dock: 0, navKeys: null },
  });
  for (const key of ['navStyle', 'headerStatus', 'gearSide', 'dockActive', 'openAnim', 'headerTitle', 'dock', 'navKeys']) {
    assert.strictEqual(value.table[key], SHELL_DEFAULTS[key], `table.${key} falls back`);
  }
  assert.strictEqual(warnings.filter((w) => /table\.(navStyle|headerStatus|gearSide|dockActive|openAnim)/.test(w)).length, 5);
  assert.strictEqual(warnings.filter((w) => /not a boolean/.test(w)).length, 3);
  // valid values are kept
  const ok = normalize({
    table: { navStyle: 'pills', headerStatus: 'battery', gearSide: 'left', dockActive: 'accent', openAnim: 'fade', headerTitle: false, dock: false, navKeys: false },
  }).value.table;
  assert.strictEqual(ok.navStyle, 'pills');
  assert.strictEqual(ok.headerStatus, 'battery');
  assert.strictEqual(ok.gearSide, 'left');
  assert.strictEqual(ok.dockActive, 'accent');
  assert.strictEqual(ok.openAnim, 'fade');
  assert.strictEqual(ok.headerTitle, false);
  assert.strictEqual(ok.dock, false);
  assert.strictEqual(ok.navKeys, false);
});

test('dropdown shell partial set merges and round-trips through export/import', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ table: { navStyle: 'pills', dock: false } });
  const v = s.set({ table: { radius: 32, navFont: 12.3, titleWeight: 710 } });
  assert.strictEqual(v.table.navStyle, 'pills');
  assert.strictEqual(v.table.dock, false);
  assert.strictEqual(v.table.radius, 32);
  assert.strictEqual(v.table.navFont, 12.5);
  assert.strictEqual(v.table.titleWeight, 700);
  assert.strictEqual(v.table.width, DEFAULTS.table.width); // sibling table keys survive
  assert.strictEqual(v.table.headerStatus, 'full');
  const json = s.export();
  s.reset();
  assert.strictEqual(s.get().table.navStyle, DEFAULTS.table.navStyle);
  const r = s.import(json);
  assert.strictEqual(r.table.navStyle, 'pills');
  assert.strictEqual(r.table.dock, false);
  assert.strictEqual(r.table.radius, 32);
  assert.strictEqual(r.table.navFont, 12.5);
  assert.strictEqual(r.table.titleWeight, 700);
});

// ---- Part 1 customization surface (pill.look, table.look, island, ...) ----

function atPath(obj, p) {
  return p.split('.').reduce((o, k) => (o !== null && o !== undefined && typeof o === 'object' ? o[k] : undefined), obj);
}
// patchOf('pill.look', 'height', 36) -> { pill: { look: { height: 36 } } }
function patchOf(p, key, v) {
  const out = {};
  const parts = p.split('.');
  let o = out;
  for (const part of parts.slice(0, -1)) o = o[part] = {};
  o[parts[parts.length - 1]] = { [key]: v };
  return out;
}
const specKeys = (spec) => [...Object.keys(spec.nums), ...spec.bools, ...Object.keys(spec.enums), ...Object.keys(spec.colors || {}), ...Object.keys(spec.texts || {})];

test('every Part 1 default survives normalize({}) with the right type', () => {
  const { value, warnings } = normalize({});
  assert.deepStrictEqual(warnings, []);
  for (const p of ['pill.look', 'table.look', 'table.edit', 'appearance.look', 'pill.faces', 'island', 'modules', 'dock', 'notifMedia', 'system', 'motion', 'a11y', 'advanced']) assert.ok(SCHEMA[p], `${p} missing from SCHEMA`);
  for (const [p, spec] of Object.entries(SCHEMA)) {
    const group = atPath(value, p);
    assert.deepStrictEqual(group, atPath(DEFAULTS, p), `${p} normalized away from DEFAULTS`);
    assert.deepStrictEqual(Object.keys(group).sort(), specKeys(spec).sort(), `${p} keys differ from SCHEMA`);
    for (const [k, [lo, hi]] of Object.entries(spec.nums)) {
      assert.strictEqual(typeof group[k], 'number', `${p}.${k} is not a number`);
      assert.ok(group[k] >= lo && group[k] <= hi, `${p}.${k} default outside ${lo}..${hi}`);
    }
    for (const k of spec.bools) assert.strictEqual(typeof group[k], 'boolean', `${p}.${k} is not a boolean`);
    for (const k of Object.keys(spec.enums)) assert.strictEqual(typeof group[k], 'string', `${p}.${k} is not a string`);
    for (const k of Object.keys(spec.colors || {})) assert.strictEqual(typeof group[k], 'string', `${p}.${k} is not a colour string`);
  }
});

test('SCHEMA defaults are valid for their own rules', () => {
  for (const [p, spec] of Object.entries(SCHEMA)) {
    const def = atPath(DEFAULTS, p);
    for (const [k, [lo, hi]] of Object.entries(spec.nums)) assert.ok(def[k] >= lo && def[k] <= hi, `${p}.${k} default outside its range`);
    for (const [k, options] of Object.entries(spec.enums)) assert.ok(options.includes(def[k]), `${p}.${k} default is not one of its options`);
    for (const [k, named] of Object.entries(spec.colors || {})) {
      assert.ok(def[k] === '' || /^#[0-9A-F]{6}$/.test(def[k]) || (named || []).includes(def[k]), `${p}.${k} has an invalid default`);
    }
    for (const k of spec.bools) assert.strictEqual(typeof def[k], 'boolean', `${p}.${k} default is not a boolean`);
    for (const [k, max] of Object.entries(spec.texts || {})) assert.ok(typeof def[k] === 'string' && def[k].length <= max, `${p}.${k} has an invalid text default`);
  }
});

// One representative numeric key per group, clamped at both ends.
const CLAMP_KEYS = {
  'pill.look': 'height',
  'table.look': 'radius',
  'table.edit': 'maxHeight',
  'appearance.look': 'blur',
  'pill.faces': 'autoHold',
  island: 'hoverStrip',
  modules: 'maxVisible',
  dock: 'height',
  notifMedia: 'bannerDur',
  system: 'pollInterval',
  motion: 'speedScale',
  a11y: 'focusRing',
  advanced: 'backupCount',
};

test('each Part 1 group clamps at both ends', () => {
  for (const [p, k] of Object.entries(CLAMP_KEYS)) {
    const [lo, hi] = SCHEMA[p].nums[k];
    const high = normalize(patchOf(p, k, hi + 1000));
    assert.strictEqual(atPath(high.value, p)[k], hi, `${p}.${k} did not clamp high`);
    assert.ok(high.warnings.some((w) => w.includes(`${p}.${k}`) && /clamped/.test(w)), `${p}.${k} high clamp not warned`);
    const low = normalize(patchOf(p, k, lo - 1000));
    assert.strictEqual(atPath(low.value, p)[k], lo, `${p}.${k} did not clamp low`);
    assert.ok(low.warnings.some((w) => w.includes(`${p}.${k}`) && /clamped/.test(w)), `${p}.${k} low clamp not warned`);
  }
});

test('Part 1 numbers accept numeric strings and reject garbage', () => {
  assert.strictEqual(normalize(patchOf('system', 'pollInterval', '2000')).value.system.pollInterval, 2000);
  assert.strictEqual(normalize(patchOf('system', 'pollInterval', 'fast')).value.system.pollInterval, DEFAULTS.system.pollInterval);
  const bad = normalize(patchOf('notifMedia', 'bannerDur', NaN));
  assert.strictEqual(bad.value.notifMedia.bannerDur, DEFAULTS.notifMedia.bannerDur);
  assert.ok(bad.warnings.some((w) => /not a number/.test(w)));
});

test('Part 1 enums fall back to their default', () => {
  const bad = normalize({ pill: { look: { shape: 'triangle', moreStyle: 42 } }, island: { position: 'middle' }, a11y: { ariaLive: 'loud' } });
  assert.strictEqual(bad.value.pill.look.shape, 'capsule');
  assert.strictEqual(bad.value.pill.look.moreStyle, 'count');
  assert.strictEqual(bad.value.island.position, 'top-center');
  assert.strictEqual(bad.value.a11y.ariaLive, 'polite');
  assert.strictEqual(bad.warnings.filter((w) => /is not one of/.test(w)).length, 4);
  // numeric select ids are accepted as numbers or strings
  assert.strictEqual(normalize({ motion: { fpsCap: 120 } }).value.motion.fpsCap, '120');
  assert.strictEqual(normalize({ motion: { fpsCap: 'unlimited' } }).value.motion.fpsCap, 'unlimited');
});

test('Part 1 booleans fall back to their default', () => {
  const { value, warnings } = normalize({ pill: { look: { breathe: 'yes' } }, dock: { labels: true }, advanced: { safeMode: 1 } });
  assert.strictEqual(value.pill.look.breathe, true);
  assert.strictEqual(value.dock.labels, true);
  assert.strictEqual(value.advanced.safeMode, false);
  assert.strictEqual(warnings.filter((w) => /not a boolean/.test(w)).length, 2);
});

test('Part 1 colours are validated', () => {
  const { value } = normalize({ pill: { look: { glassTint: '#a1b2c3', textTint: 'red' } }, a11y: { focusColor: '#00ff00' } });
  assert.strictEqual(value.pill.look.glassTint, '#A1B2C3');
  assert.strictEqual(value.pill.look.textTint, '');
  assert.strictEqual(value.a11y.focusColor, '#00FF00');
  assert.strictEqual(normalize({ a11y: { focusColor: 'accent' } }).value.a11y.focusColor, 'accent');
  assert.strictEqual(normalize({ a11y: { focusColor: 'neon' } }).value.a11y.focusColor, 'accent');
});

test('unknown nested keys warn and are dropped', () => {
  const { value, warnings } = normalize({ pill: { look: { height: 36, evil: 1 }, faces: { evil: 2 } }, island: { evil: 3 } });
  assert.strictEqual(value.pill.look.height, 36);
  assert.ok(!('evil' in value.pill.look));
  assert.ok(warnings.some((w) => /pill\.look\.evil/.test(w)));
  assert.ok(warnings.some((w) => /pill\.faces\.evil/.test(w)));
  assert.ok(warnings.some((w) => /island\.evil/.test(w)));
  // a non-object group falls back without touching the others
  const mixed = normalize({ pill: { look: 'nope' }, island: { hoverStrip: 9 } });
  assert.deepStrictEqual(mixed.value.pill.look, DEFAULTS.pill.look);
  assert.strictEqual(mixed.value.island.hoverStrip, 9);
  assert.ok(mixed.warnings.some((w) => /pill\.look is not an object/.test(w)));
});

test('set() deep-merges nested groups and keeps every sibling', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ pill: { look: { height: 36 }, faces: { autoHold: 7 } } });
  const v = s.set({ pill: { look: { padX: 12 } } });
  assert.strictEqual(v.pill.look.height, 36);
  assert.strictEqual(v.pill.look.padX, 12);
  assert.strictEqual(v.pill.look.clockSize, DEFAULTS.pill.look.clockSize);
  assert.strictEqual(v.pill.faces.autoHold, 7);
  assert.strictEqual(v.pill.face, DEFAULTS.pill.face);
  assert.strictEqual(v.pill.widgets.sysmon, false);
  // a top-level group with no sub-group keeps its other leaves
  const w = s.set({ island: { position: 'top-left' } });
  assert.strictEqual(w.island.position, 'top-left');
  assert.strictEqual(w.island.hoverStrip, DEFAULTS.island.hoverStrip);
  // the merged value is also what was persisted
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).pill.look.height, 36);
  // arrays and non-plain values replace instead of merging
  s.set({ table: { order: ['bt', 'notif'] } });
  const arr = s.set({ table: { order: ['media'] } });
  assert.deepStrictEqual(arr.table.order, ['media']);
  const nul = s.set({ table: { layouts: null } });
  assert.deepStrictEqual(nul.table.layouts, {});
});

test('Part 1 numbers round to their schema step', () => {
  const { value } = normalize({
    pill: { look: { height: 35.7, clockSize: '13.4', clockTracking: 0.25, mediaTitle: 11.7 } },
    table: { look: { radius: 21.4, kickerSize: 9.7 } },
    notifMedia: { bannerDur: 4.7 },
    a11y: { letterSpacing: 0.04 },
  });
  assert.strictEqual(value.pill.look.height, 36); // whole-number slider still rounds
  assert.strictEqual(value.pill.look.clockSize, 13); // numeric string is rounded too
  assert.strictEqual(value.pill.look.clockTracking, 0.3); // step .1 from 0
  assert.strictEqual(value.pill.look.mediaTitle, 11.5); // step .5 from 10
  assert.strictEqual(value.table.look.radius, 21);
  assert.strictEqual(value.table.look.kickerSize, 9.5); // step .5 from 8
  assert.strictEqual(value.notifMedia.bannerDur, 4.5); // step .5 from 2
  assert.strictEqual(value.a11y.letterSpacing, 0); // step .1 from 0
});

test('pill defaults match the shipped look', () => {
  const shipped = {
    'pill.look.height': 44,
    'pill.look.shadowOpacity': 0,
    'pill.look.entryDur': 380,
    'pill.faces.transition': 200,
  };
  for (const [p, want] of Object.entries(shipped)) {
    assert.strictEqual(atPath(DEFAULTS, p), want, `DEFAULTS.${p} drifted from the shipped look`);
    assert.strictEqual(atPath(normalize({}).value, p), want, `normalize keeps ${p} at ${want}`);
  }
});

test('normalize is idempotent', () => {
  const raw = {
    appearance: { accent: '#abc', glow: '140', look: { blur: -3, accentMode: 'nope', gradientAccent: 'yes', surfaceTint: '#fff' } },
    pill: { face: 3, offsetY: 99, look: { height: 35.7, shape: 'triangle', glassTint: '#a1b2c3' }, faces: { cycleOrder: 'media', autoHold: 12 } },
    table: { order: ['bt', 'bt', 'nope'], columns: 7, look: { radius: 99, dockPos: 'left' }, sections: ['bt', { id: 'notif', hidden: 'yes' }] },
    island: { position: 'middle', hoverStrip: 999 },
    modules: { maxVisible: 0, media: 'yes' },
    dock: { height: 999, position: 'up' },
    notifMedia: { bannerDur: 4.7, stack: 0 },
    system: { pollInterval: '2000', tempUnit: 'K' },
    motion: { fpsCap: 120, easing: 'nope' },
    a11y: { focusColor: 'neon', ariaLive: 'loud' },
    advanced: { backupCount: 0.5, logLevel: 'NOPE' },
  };
  const once = normalize(raw).value;
  const twice = normalize(once).value;
  /* table.layouts is a null-prototype map on purpose (prototype-pollution
     guard in settings.js), so compare serialised values: idempotency is about
     what persists, not about the object's prototype. */
  const plain = (v) => JSON.parse(JSON.stringify(v));
  assert.deepStrictEqual(plain(twice), plain(once));
  assert.deepStrictEqual(plain(normalize(twice).value), plain(once));
});

test('look values survive an export/import round-trip', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({
    pill: { look: { height: 36, shape: 'rounded', glassTint: '#a1b2c3' } },
    table: { look: { kickerSize: 10.5 } },
    appearance: { look: { accentMode: 'duotone', followAccent: false } },
  });
  const json = s.export();
  s.reset();
  assert.strictEqual(s.get().pill.look.height, DEFAULTS.pill.look.height);
  const v = s.import(json);
  assert.strictEqual(v.pill.look.height, 36);
  assert.strictEqual(v.pill.look.shape, 'rounded');
  assert.strictEqual(v.pill.look.glassTint, '#A1B2C3');
  assert.strictEqual(v.table.look.kickerSize, 10.5);
  assert.strictEqual(v.appearance.look.accentMode, 'duotone');
  assert.strictEqual(v.appearance.look.followAccent, false);
});

test('set() replaces table.layouts instead of merging saved presets', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ table: { layouts: { A: { columns: 1, gap: 4 }, B: { columns: 2, gap: 9 } }, look: { radius: 20 } } });
  const v = s.set({ table: { layouts: { A: { columns: 1, gap: 4 } }, look: { padX: 12 } } });
  assert.deepStrictEqual(Object.keys(v.table.layouts), ['A']); // deleted preset B stays deleted
  assert.strictEqual(v.table.look.radius, 20); // sibling table.look keys still merge
  assert.strictEqual(v.table.look.padX, 12);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).table.layouts.B, undefined);
});

// ---- Part 4 edit canvas (table.edit) and the generic SCHEMA groups ----

test('table.edit defaults survive normalize', () => {
  assert.deepStrictEqual(normalize({}).value.table.edit, DEFAULTS.table.edit);
});

test('table.edit numbers clamp and round as ints', () => {
  const { value, warnings } = normalize({ table: { edit: { columns: 9, cardMin: -5, maxHeight: 999, pageSize: 9 } } });
  assert.strictEqual(value.table.edit.columns, 3);
  assert.strictEqual(value.table.edit.cardMin, 0);
  assert.strictEqual(value.table.edit.maxHeight, 520);
  assert.strictEqual(value.table.edit.pageSize, 6);
  assert.strictEqual(normalize({ table: { edit: { columns: 2.7 } } }).value.table.edit.columns, 3); // 'int' rounds after clamping
  assert.strictEqual(warnings.filter((w) => /table\.edit\./.test(w)).length, 4);
});

test('table.edit bad values fall back with a warning', () => {
  const { value, warnings } = normalize({ table: { edit: { density: 'huge', preview: 'yes', bogus: 1 } } });
  assert.strictEqual(value.table.edit.density, 'comfy');
  assert.strictEqual(value.table.edit.preview, true);
  assert.ok(!('bogus' in value.table.edit));
  assert.ok(warnings.some((w) => /table\.edit\.density .*is not one of/.test(w)));
  assert.ok(warnings.some((w) => /table\.edit\.preview .*is not a boolean/.test(w)));
  assert.ok(warnings.some((w) => /ignoring unknown setting "table\.edit\.bogus"/.test(w)));
});

test('table.edit defaultLayout is a short free string', () => {
  assert.strictEqual(normalize({ table: { edit: { defaultLayout: 'Compact' } } }).value.table.edit.defaultLayout, 'Compact');
  assert.strictEqual(normalize({ table: { edit: { defaultLayout: 'x'.repeat(25) } } }).value.table.edit.defaultLayout, '');
  assert.strictEqual(normalize({ table: { edit: { defaultLayout: 7 } } }).value.table.edit.defaultLayout, '');
});

test('generic look group persists and clamps from SCHEMA', () => {
  const { value, warnings } = normalize({ pill: { look: { height: 100, breathe: false, shape: 'nope', glassTint: '#123456', bogus: 1 } } });
  assert.strictEqual(value.pill.look.height, 44);
  assert.strictEqual(value.pill.look.breathe, false);
  assert.strictEqual(value.pill.look.shape, 'capsule');
  assert.strictEqual(value.pill.look.glassTint, '#123456');
  assert.ok(!('bogus' in value.pill.look));
  assert.ok(warnings.some((w) => /pill\.look\.shape/.test(w)));
  assert.ok(warnings.some((w) => /pill\.look\.bogus/.test(w)));
  assert.deepStrictEqual(normalize({}).value.pill.look, DEFAULTS.pill.look);
});

test('appearance.look and island persist and clamp from SCHEMA', () => {
  assert.strictEqual(normalize({ appearance: { look: { blur: 999 } } }).value.appearance.look.blur, 30);
  const { value, warnings } = normalize({ island: { clickThrough: false, position: 'nope' } });
  assert.strictEqual(value.island.clickThrough, false);
  assert.strictEqual(value.island.position, 'top-center');
  assert.ok(warnings.some((w) => /island\.position/.test(w)));
});

test('table.edit values survive a store round-trip', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ table: { edit: { columns: 3 } } });
  assert.deepStrictEqual(s.warnings, []);
  const json = s.export();
  s.reset();
  assert.strictEqual(s.get().table.edit.columns, 0);
  const v = s.import(json);
  assert.strictEqual(v.table.edit.columns, 3);
  assert.strictEqual(v.table.edit.density, DEFAULTS.table.edit.density);
});

test('normalize warns on null but stays silent on undefined', () => {
  assert.deepStrictEqual(normalize(undefined).warnings, []);
  const n = normalize(null);
  assert.deepStrictEqual(n.warnings, ['settings is not an object; using defaults']);
  assert.deepStrictEqual(n.value, JSON.parse(JSON.stringify(DEFAULTS)));
});

test('table.layouts rejects dangerous names and stays a plain map', () => {
  const raw = JSON.parse('{"table":{"layouts":{"__proto__":{"columns":2},"constructor":{"gap":4},"Mine":{"columns":2,"gap":9}}}}');
  const { value, warnings } = normalize(raw);
  assert.deepStrictEqual(Object.keys(value.table.layouts), ['Mine']);
  assert.strictEqual(Object.getPrototypeOf(value.table.layouts), Object.prototype);
  assert.ok(!Object.prototype.hasOwnProperty.call(value.table.layouts, '__proto__'));
  assert.ok(warnings.some((w) => /dangerous layout name "__proto__"/.test(w)));
  assert.ok(warnings.some((w) => /dangerous layout name "constructor"/.test(w)));
  assert.deepStrictEqual(value.table.layouts.Mine, { order: [], hidden: [], columns: 2, gap: 9 });
});

test('table id lists drop unknown section ids', () => {
  const { value, warnings } = normalize({ table: { order: ['bt', 'nope'], hidden: ['media', 'bogus'], collapsed: ['sys'] } });
  assert.deepStrictEqual(value.table.order, ['bt']);
  assert.deepStrictEqual(value.table.hidden, ['media']);
  assert.deepStrictEqual(value.table.collapsed, ['sys']);
  assert.ok(warnings.some((w) => /table\.order: ignoring unknown section "nope"/.test(w)));
  assert.ok(warnings.some((w) => /table\.hidden: ignoring unknown section "bogus"/.test(w)));
});

test('set() and import() never pollute Object.prototype', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  const patch = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"polluted":2},"pill":{"__proto__":{"polluted":3},"look":{"constructor":{"polluted":4},"prototype":{"polluted":5}}}}');
  s.set(patch);
  s.import('{"__proto__":{"polluted":6},"advanced":{"prototype":{"polluted":7}}}');
  assert.strictEqual(Object.prototype.polluted, undefined);
  assert.strictEqual({}.polluted, undefined);
  assert.ok(!Object.prototype.hasOwnProperty.call(s.get().pill.look, 'constructor'));
  assert.ok(!Object.prototype.hasOwnProperty.call(s.get().pill.look, 'prototype'));
  assert.deepStrictEqual(s.get().pill.look, JSON.parse(JSON.stringify(DEFAULTS.pill.look)));
});

test('set() does not mutate the previously stored value', () => {
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  const prev = s.get();
  const snapshot = JSON.stringify(prev);
  const seen = [];
  const off = s.onChange((v) => seen.push(v));
  s.set({ pill: { look: { height: 40 }, widgets: { sysmon: true } }, table: { order: ['bt'] } });
  off();
  assert.strictEqual(JSON.stringify(prev), snapshot);
  assert.strictEqual(prev.pill.look.height, DEFAULTS.pill.look.height);
  assert.deepStrictEqual(prev.pill.widgets, DEFAULTS.pill.widgets);
  // the emitted snapshot is a copy too, not the live stored object
  assert.strictEqual(seen.length, 1);
  s.set({ pill: { look: { height: 30 } } });
  assert.strictEqual(seen[0].pill.look.height, 40);
});
test('per-section display options are validated, clamped and round-trip', () => {
  assert.strictEqual(DEFAULTS.sections.common.radius, 24);
  assert.strictEqual(DEFAULTS.sections.media.artSize, 64);
  assert.strictEqual(DEFAULTS.sections.notif.maxItems, 0);

  const { value, warnings } = normalize({
    sections: {
      common: { radius: 99, gap: -5, textScale: 10, density: 'compact', chipStyle: 'neon', showChips: false, hover: 'yes' },
      media: { showArt: false, artSize: 200 },
      notif: { maxItems: 99 },
      nope: { x: 1 },
      agenda: { clock24: true, bogus: 2 },
    },
  });
  assert.strictEqual(value.sections.common.radius, 32);
  assert.strictEqual(value.sections.common.gap, 0);
  assert.strictEqual(value.sections.common.textScale, 85);
  assert.strictEqual(value.sections.common.density, 'compact');
  assert.strictEqual(value.sections.common.chipStyle, 'soft');
  assert.strictEqual(value.sections.common.showChips, false);
  assert.strictEqual(value.sections.common.hover, true);
  assert.strictEqual(value.sections.media.showArt, false);
  assert.strictEqual(value.sections.media.artSize, 88);
  assert.strictEqual(value.sections.notif.maxItems, 20);
  assert.strictEqual(value.sections.agenda.clock24, true);
  for (const re of [/sections\.common\.radius/, /sections\.common\.gap/, /sections\.common\.textScale/, /sections\.common\.chipStyle/, /sections\.common\.hover/, /sections\.media\.artSize/, /sections\.notif\.maxItems/, /sections\.agenda\.bogus/, /sections\.nope/]) {
    assert.ok(warnings.some((w) => re.test(w)), 'missing warning ' + re);
  }

  // every option survives a store round-trip and untouched options keep defaults
  const { file } = tmpSettings();
  const s = new SettingsStore(file);
  s.load();
  s.set({ sections: { common: { chipStyle: 'outline', motion: 'off' }, clip: { clampLines: 4, mono: false } } });
  const v = s.import(s.export());
  assert.strictEqual(v.sections.common.chipStyle, 'outline');
  assert.strictEqual(v.sections.common.motion, 'off');
  assert.strictEqual(v.sections.clip.clampLines, 4);
  assert.strictEqual(v.sections.clip.mono, false);
  assert.strictEqual(v.sections.common.radius, 24);

  // a partial section update keeps its sibling options (two-level merge)
  s.set({ sections: { common: { radius: 30 } } });
  s.set({ sections: { common: { chipStyle: 'solid' } } });
  assert.strictEqual(s.get().sections.common.radius, 30);
  assert.strictEqual(s.get().sections.common.chipStyle, 'solid');
});

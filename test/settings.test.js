// Unit tests for settings.js - plain node:test, temp folders only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULTS, SECTION_IDS, normalize, atomicWrite, defaultPath, SettingsStore } = require('../settings');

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
  assert.deepStrictEqual(Object.keys(value.appearance).sort(), ['accent', 'edge', 'fontScale', 'glow', 'iconSize', 'pillColor', 'pillOpacity', 'radius', 'theme']);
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

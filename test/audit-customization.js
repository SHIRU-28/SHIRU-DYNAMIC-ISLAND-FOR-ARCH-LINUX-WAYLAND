#!/usr/bin/env node
// Customization audit: verifies the deep-customization quantities from the
// loop spec (Pill 50+, Dropdown table 50+, every other Settings area 20+) and
// reports how much of the schema the settings registry exposes.
//
// Report mode (default) always exits 0 and prints the table; --strict exits 1
// when a required area is below its floor. The counts grow as the owning parts
// land, so this is a verification tool, not a fixed snapshot.
//
//   node test/audit-customization.js [--strict]
'use strict';
const path = require('path');
const S = require(path.join(__dirname, '..', 'settings'));
const REG = require(path.join(__dirname, '..', 'settings-registry'));

const { DEFAULTS } = S;
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Arrays and empty objects count as one option; plain objects are walked.
function leaves(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? prefix + '.' + k : k;
    if (isPlainObject(v) && Object.keys(v).length) leaves(v, p, out);
    else out.push(p);
  }
  return out;
}

function getAt(obj, pathStr) {
  return pathStr.split('.').reduce((a, k) => (a == null ? undefined : a[k]), obj);
}

// Stored UI state, not user-facing customization: excluded from option counts.
const INTERNAL = new Set([
  'table.order', 'table.hidden', 'table.collapsed', 'table.sections',
  'table.layouts', 'table.lastSection',
]);

function pathsUnder(group) {
  const v = getAt(DEFAULTS, group);
  if (isPlainObject(v)) return leaves(v, group);
  return v === undefined ? [] : [group];
}

function optionPaths(include, exclude = []) {
  const ex = new Set(exclude.flatMap(pathsUnder));
  return include.flatMap(pathsUnder).filter((p) => !ex.has(p) && !INTERNAL.has(p));
}

// The spec's named customization areas -> the schema groups that carry them.
// include/exclude are dotted group paths; registry is the real section id.
const REQUIRED = [
  ['Pill customization', 50, ['pill'], ['pill.faces'], 'pill'],
  ['Dropdown table customization', 50, ['table'], [], 'table'],
  ['Appearance & Themes', 20, ['appearance'], [], 'appearance'],
  ['Pill Faces', 20, ['pill.faces'], [], 'faces'],
  ['Floating Pill & Island Behavior', 20, ['island'], [], 'island'],
  ['Pill Modules / Live Activities', 20, ['modules'], [], 'modules'],
  ['Dock & Shortcuts', 20, ['dock', 'shortcuts'], [], 'dock'],
  ['Notifications & Media', 20, ['notifMedia', 'notifications', 'calendar'], [], 'notif'],
  ['System & Daemons', 20, ['system'], [], 'system'],
  ['Animations & Performance', 20, ['motion'], [], 'motion'],
  ['Accessibility', 20, ['a11y'], [], 'a11y'],
  ['Advanced / Backup / About', 20, ['advanced'], [], 'advanced'],
];

const registryPaths = new Set();
for (const sec of REG.SECTIONS) for (const e of sec.settings) registryPaths.add(e.id);

const rows = [];
let gaps = 0;
for (const [label, floor, include, exclude, registrySection] of REQUIRED) {
  const paths = optionPaths(include, exclude);
  const registered = paths.filter((p) => registryPaths.has(p)).length;
  const ok = paths.length >= floor;
  if (!ok) gaps++;
  const exposed = REG.SECTIONS.some((s) => s.id === registrySection);
  rows.push({ label, count: paths.length, floor, ok, registered, exposed });
}

const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);
console.log('Customization audit  (' + rows.length + ' spec areas, floors 50/50/20)');
console.log(pad('area', 32) + lpad('options', 8) + lpad('floor', 6) + '  ' + pad('status', 6) + '  ' + pad('registry', 12) + 'section');
for (const r of rows) {
  console.log(pad(r.label, 32) + lpad(r.count, 8) + lpad(r.floor, 6) + '  ' + pad(r.ok ? 'ok' : 'GAP', 6) + '  ' + pad(r.registered + ' covered', 12) + (r.exposed ? 'yes' : 'NO'));
}

const allPaths = Object.keys(DEFAULTS).filter((g) => g !== 'version').flatMap((g) => pathsUnder(g));
const internal = allPaths.filter((p) => INTERNAL.has(p));
const registeredTotal = [...registryPaths].filter((p) => getAt(DEFAULTS, p) !== undefined).length;
console.log('');
console.log(`Option leaves: ${allPaths.length - internal.length} (+${internal.length} internal state)   registry entries: ${registryPaths.size}   resolving: ${registeredTotal}`);
console.log(`Registry sections: ${REG.SECTIONS.map((s) => s.id + '(' + s.settings.length + ')').join(' ')}`);
/* Derive group->section mapping from the registry (a group resolves if any
   registry entry's path starts with `${group}.` or equals the group). */
const GROUP_SECTIONS = {};
for (const g of Object.keys(DEFAULTS).filter((x) => x !== 'version')) {
  GROUP_SECTIONS[g] = REG.SECTIONS.filter((sec) => sec.settings.some((e) => e.id === g || e.id.startsWith(g + '.'))).map((s) => s.id);
}
const unregisteredGroups = Object.keys(GROUP_SECTIONS).filter((g) => GROUP_SECTIONS[g].length === 0);
if (unregisteredGroups.length) console.log(`Groups with no matching registry section: ${unregisteredGroups.join(', ')}`);
else console.log('Every settings group maps to a registry section (derived from registry).');
console.log(gaps ? `${gaps} area(s) below the spec floor - see PROGRESS.md for the owning-part gaps` : 'every spec area meets its floor');

if (process.argv.includes('--strict') && (gaps || unregisteredGroups.length)) process.exitCode = 1;

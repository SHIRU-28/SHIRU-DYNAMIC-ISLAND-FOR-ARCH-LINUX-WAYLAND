// Settings store for the Shiru Dynamic Island (main process).
// Deliberately free of electron imports so it can be unit-tested with plain
// node: `node --test test/settings.test.js`.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = 1;

// Section ids the dropdown rail knows, in built-in order. Keep in sync with
// TABLE_SECS in renderer/index.html: table.sections is normalized against this
// list so a stored rail layout survives sections being added or removed.
const SECTION_IDS = Object.freeze(['overview', 'notif', 'media', 'agenda', 'sto', 'sys', 'bt', 'priv', 'xf', 'focus', 'clip', 'set']);

/* Per-section display options for the dropdown bodies (Part 3).
   One declarative table is the schema for DEFAULTS, normalize() and the
   settings registry: [kind, default, ...extra]
     b  boolean
     n  number  (min, max)   - clamped and rounded
     s  select  (allowed values)
   Every default reproduces the shipped look, so the options are opt-in. */
const SECTION_OPTIONS = Object.freeze({
  common: Object.freeze({
    density: ['s', 'comfortable', ['comfortable', 'compact']],
    radius: ['n', 24, 0, 32],
    gap: ['n', 8, 0, 20],
    textScale: ['n', 100, 85, 130],
    showChips: ['b', true],
    showTimes: ['b', true],
    emptyHints: ['b', true],
    stagger: ['b', true],
    hover: ['b', true],
    dividers: ['b', false],
    chipStyle: ['s', 'soft', ['soft', 'outline', 'solid']],
    motion: ['s', 'full', ['full', 'subtle', 'off']],
  }),
  overview: Object.freeze({ showMedia: ['b', true], showAgenda: ['b', true], showSystem: ['b', true], showStorage: ['b', true], showFocus: ['b', true] }),
  media: Object.freeze({ showArt: ['b', true], artSize: ['n', 64, 48, 88], showArtist: ['b', true], showTimeline: ['b', true], showTransport: ['b', true], showKicker: ['b', true] }),
  notif: Object.freeze({ groupRuns: ['b', true], showBody: ['b', true], showActions: ['b', true], showUnreadDot: ['b', true], showMeta: ['b', true], maxItems: ['n', 0, 0, 20] }),
  agenda: Object.freeze({ maxEvents: ['n', 6, 1, 10], hidePast: ['b', true], showHero: ['b', true], showDay: ['b', true], clock24: ['b', false] }),
  bt: Object.freeze({ showHero: ['b', true], connectedFirst: ['b', false], showBattery: ['b', true], showSignal: ['b', true], showDetails: ['b', true] }),
  sys: Object.freeze({ showBattery: ['b', true], showWifi: ['b', true], showVpn: ['b', true], showSysmon: ['b', true], showMeter: ['b', true] }),
  sto: Object.freeze({ showAggregate: ['b', true], showDevices: ['b', true], showMount: ['b', true], showActivity: ['b', true] }),
  xf: Object.freeze({ showOverflow: ['b', true], showProgress: ['b', true], maxRows: ['n', 0, 0, 12], showCancel: ['b', true] }),
  priv: Object.freeze({ showHero: ['b', true], showSource: ['b', true], showDuration: ['b', true], showIcons: ['b', true] }),
  focus: Object.freeze({ showPresets: ['b', true], showProgress: ['b', true], showHeld: ['b', true], bigDisplay: ['b', true] }),
  clip: Object.freeze({ maxItems: ['n', 0, 0, 12], showChars: ['b', true], showTime: ['b', true], mono: ['b', true], clampLines: ['n', 2, 1, 4] }),
  set: Object.freeze({ showAccent: ['b', true], showTheme: ['b', true], showPill: ['b', true], showSections: ['b', true] }),
});

function sectionDefaults() {
  const out = {};
  for (const [sec, defs] of Object.entries(SECTION_OPTIONS)) {
    const group = {};
    for (const [key, d] of Object.entries(defs)) group[key] = d[1];
    out[sec] = Object.freeze(group);
  }
  return out;
}

// Safe defaults. Every key here is guaranteed to exist in the stored value.
const DEFAULTS = Object.freeze({
  version: VERSION,
  appearance: Object.freeze({
    accent: '#00D100', // neon green, the shipped look
    glow: 35, // 0..100 glow intensity
    pillOpacity: 100, // 60..100 pill background opacity
    theme: 'default', // island surface theme id (renderer knows the list)
    pillColor: '', // custom pill surface #RRGGBB ('' = theme colour)
    radius: 22, // 14..30 px pill corner radius
    edge: 100, // 0..100 edge/outline visibility (%)
    iconSize: 100, // 60..140 % icon size in the pill
    fontScale: 100, // 80..130 % pill text scale
  }),
  general: Object.freeze({
    h12: false, // 12-hour clock
    longDate: false, // weekday + month spelled out
    reducedMotion: false, // no animations
    highContrast: false, // brighter secondary text and clearer card edges
  }),
  notifications: Object.freeze({
    dnd: false, // do not disturb
    mutedUntil: 0, // epoch ms; 0 with dnd = muted until turned off
    quiet: Object.freeze({
      enabled: false, // silence banners during a daily time range
      from: '22:00', // HH:MM local
      to: '08:00',
    }),
  }),
  calendar: Object.freeze({
    icsPath: '', // local .ics file for the agenda card ('' = not configured)
  }),
  shortcuts: Object.freeze({
    enabled: true, // register the global shortcuts below
    mute: 'Control+Alt+M', // toggle notification mute
    table: 'Control+Alt+I', // open the table
    focus: 'Control+Alt+F', // start/stop a 25 min focus session
  }),
  pill: Object.freeze({
    face: 'full', // full | minimal | media | auto (renderer knows the list)
    offsetY: 0, // -20..40 px from the top edge
    hideDelay: 1000, // 500..5000 ms before the pill auto-hides
    widgets: Object.freeze({ sysmon: false, clipboard: false }), // extra pill widgets / opt-in features
  }),
  table: Object.freeze({
    order: Object.freeze([]), // section ids, first shown first; [] = built-in order
    hidden: Object.freeze([]), // section ids hidden from the table
    collapsed: Object.freeze([]), // section ids shown but folded to their header
    columns: 1, // 1..2 card columns
    gap: 9, // 4..24 px between cards
    width: 860, // 400..860 px wide table panel (V2 default: a big command table)
    perPage: 0, // 0 = all sections on one page, 2..6 = sections per page
    layouts: Object.freeze({}), // saved presets: name -> { order, hidden, columns, gap }
    lastSection: '', // section id the rail was last on ('' = first section)
    keepOpen: false, // keep the dropdown open while the settings window is in use
    rowHeight: 40, // 28..56 px row height in the table
    pager: true, // show the page dots when the table is paged
    sections: Object.freeze([]), // [{ id, hidden }] rail order + visibility; [] = built-in order
  }),
  sections: Object.freeze(sectionDefaults()), // per-section display options (Part 3)
});

const ACCENT_RE = /^#[0-9a-f]{6}$/i;

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}
function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
// JSON.stringify throws on BigInt and circular values (possible over IPC)
function show(v) {
  try {
    return JSON.stringify(v);
  } catch (_) {
    return String(v);
  }
}

// Validate one raw settings object against the schema. Never throws:
// bad values fall back to the default and are reported as warnings.
// Returns { value, warnings } where value always contains every key.
function normalize(raw) {
  const warnings = [];
  const value = clone(DEFAULTS);
  if (raw === undefined || raw === null) return { value, warnings };
  if (!isObject(raw)) {
    warnings.push('settings is not an object; using defaults');
    return { value, warnings };
  }
  if (raw.version !== undefined && raw.version !== VERSION) {
    warnings.push(`unsupported settings version ${show(raw.version)}; reading known fields only`);
  }
  for (const key of Object.keys(raw)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) warnings.push(`ignoring unknown setting "${key}"`);
  }
  // one object per settings group; unknown keys inside a group are dropped
  const group = (key) => {
    if (raw[key] === undefined) return {};
    if (!isObject(raw[key])) {
      warnings.push(`${key} is not an object; using defaults`);
      return {};
    }
    for (const k of Object.keys(raw[key])) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS[key], k)) warnings.push(`ignoring unknown setting "${key}.${k}"`);
    }
    return raw[key];
  };
  const a = group('appearance');

  if (a.accent !== undefined) {
    if (typeof a.accent === 'string' && ACCENT_RE.test(a.accent)) value.appearance.accent = a.accent.toUpperCase();
    else warnings.push(`appearance.accent ${show(a.accent)} is not a #RRGGBB colour; using default`);
  }

  const num = (v, lo, hi, name) => {
    if (v === undefined) return undefined;
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!Number.isFinite(n)) {
      warnings.push(`${name} ${show(v)} is not a number; using default`);
      return undefined;
    }
    const c = clamp(n, lo, hi);
    if (c !== n) warnings.push(`${name} ${n} out of range ${lo}..${hi}; clamped to ${c}`);
    return c;
  };
  const bool = (v, name) => {
    if (v === undefined) return undefined;
    if (typeof v === 'boolean') return v;
    warnings.push(`${name} ${show(v)} is not a boolean; using default`);
    return undefined;
  };
  const glow = num(a.glow, 0, 100, 'appearance.glow');
  if (glow !== undefined) value.appearance.glow = glow;
  const pill = num(a.pillOpacity, 60, 100, 'appearance.pillOpacity');
  if (pill !== undefined) value.appearance.pillOpacity = pill;
  if (a.theme !== undefined) {
    if (typeof a.theme === 'string' && a.theme.length > 0 && a.theme.length <= 24) value.appearance.theme = a.theme;
    else warnings.push(`appearance.theme ${show(a.theme)} is not a theme id; using default`);
  }
  if (a.pillColor !== undefined) {
    if (a.pillColor === '') value.appearance.pillColor = '';
    else if (typeof a.pillColor === 'string' && ACCENT_RE.test(a.pillColor)) value.appearance.pillColor = a.pillColor.toUpperCase();
    else warnings.push(`appearance.pillColor ${show(a.pillColor)} is not a #RRGGBB colour; using theme colour`);
  }
  const radius = num(a.radius, 14, 30, 'appearance.radius');
  if (radius !== undefined) value.appearance.radius = Math.round(radius);
  const edge = num(a.edge, 0, 100, 'appearance.edge');
  if (edge !== undefined) value.appearance.edge = Math.round(edge);
  const iconSize = num(a.iconSize, 60, 140, 'appearance.iconSize');
  if (iconSize !== undefined) value.appearance.iconSize = Math.round(iconSize);
  const fontScale = num(a.fontScale, 80, 130, 'appearance.fontScale');
  if (fontScale !== undefined) value.appearance.fontScale = Math.round(fontScale);

  const g = group('general');
  for (const key of ['h12', 'longDate', 'reducedMotion', 'highContrast']) {
    const b = bool(g[key], 'general.' + key);
    if (b !== undefined) value.general[key] = b;
  }

  const cal = group('calendar');
  if (cal.icsPath !== undefined) {
    if (typeof cal.icsPath === 'string' && cal.icsPath.length <= 500) value.calendar.icsPath = cal.icsPath;
    else warnings.push(`calendar.icsPath ${show(cal.icsPath)} is not a path; using default`);
  }

  const sc = group('shortcuts');
  for (const key of ['enabled']) {
    const b = bool(sc[key], 'shortcuts.' + key);
    if (b !== undefined) value.shortcuts[key] = b;
  }
  for (const key of ['mute', 'table', 'focus']) {
    if (sc[key] === undefined) continue;
    if (typeof sc[key] === 'string' && sc[key].length > 0 && sc[key].length <= 40) value.shortcuts[key] = sc[key];
    else warnings.push(`shortcuts.${key} ${show(sc[key])} is not an accelerator; using default`);
  }

  const pl = group('pill');
  if (pl.face !== undefined) {
    if (typeof pl.face === 'string' && pl.face.length > 0 && pl.face.length <= 24) value.pill.face = pl.face;
    else warnings.push(`pill.face ${show(pl.face)} is not a face id; using default`);
  }
  const offY = num(pl.offsetY, -20, 40, 'pill.offsetY');
  if (offY !== undefined) value.pill.offsetY = Math.round(offY);
  const hideDelay = num(pl.hideDelay, 500, 5000, 'pill.hideDelay');
  if (hideDelay !== undefined) value.pill.hideDelay = Math.round(hideDelay);
  if (pl.widgets !== undefined && !isObject(pl.widgets)) warnings.push('pill.widgets is not an object; using defaults');
  const wg = isObject(pl.widgets) ? pl.widgets : {};
  for (const key of Object.keys(wg)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS.pill.widgets, key)) warnings.push(`ignoring unknown setting "pill.widgets.${key}"`);
  }
  for (const key of Object.keys(DEFAULTS.pill.widgets)) {
    const bv = bool(wg[key], 'pill.widgets.' + key);
    if (bv !== undefined) value.pill.widgets[key] = bv;
  }

  const tb = group('table');
  const idList = (v, name) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) {
      warnings.push(`${name} is not a list; using default`);
      return undefined;
    }
    const out = [];
    for (const x of v) {
      if (typeof x !== 'string' || !x || x.length > 40) warnings.push(`${name}: ignoring ${show(x)}`);
      else if (!out.includes(x)) out.push(x);
    }
    if (out.length > 40) warnings.push(`${name} has too many entries; keeping 40`);
    return out.slice(0, 40);
  };
  const order = idList(tb.order, 'table.order');
  if (order !== undefined) value.table.order = order;
  const hidden = idList(tb.hidden, 'table.hidden');
  if (hidden !== undefined) value.table.hidden = hidden;
  const collapsed = idList(tb.collapsed, 'table.collapsed');
  if (collapsed !== undefined) value.table.collapsed = collapsed;
  const columns = num(tb.columns, 1, 2, 'table.columns');
  if (columns !== undefined) value.table.columns = Math.round(columns);
  const gap = num(tb.gap, 4, 24, 'table.gap');
  if (gap !== undefined) value.table.gap = Math.round(gap);
  const width = num(tb.width, 400, 860, 'table.width');
  if (width !== undefined) value.table.width = Math.round(width);
  const perPage = num(tb.perPage, 0, 6, 'table.perPage');
  if (perPage !== undefined) value.table.perPage = Math.round(perPage) === 1 ? 0 : Math.round(perPage);
  if (tb.layouts !== undefined) {
    if (!isObject(tb.layouts)) warnings.push('table.layouts is not an object; using default');
    else {
      const out = {};
      let kept = 0;
      for (const [name, l] of Object.entries(tb.layouts)) {
        if (kept >= 12) { warnings.push('table.layouts has too many layouts; keeping 12'); break; }
        if (typeof name !== 'string' || !name || name.length > 24) { warnings.push(`table.layouts: ignoring layout name ${show(name)}`); continue; }
        if (!isObject(l)) { warnings.push(`table.layouts.${name} is not an object; ignored`); continue; }
        const c = num(l.columns, 1, 2, `table.layouts.${name}.columns`);
        const g = num(l.gap, 4, 24, `table.layouts.${name}.gap`);
        out[name] = {
          order: idList(l.order, `table.layouts.${name}.order`) || [],
          hidden: idList(l.hidden, `table.layouts.${name}.hidden`) || [],
          columns: c === undefined ? 1 : Math.round(c),
          gap: g === undefined ? 9 : Math.round(g),
        };
        kept++;
      }
      value.table.layouts = out;
    }
  }
  if (tb.lastSection !== undefined) {
    if (typeof tb.lastSection === 'string' && tb.lastSection.length <= 24) value.table.lastSection = tb.lastSection;
    else warnings.push(`table.lastSection ${show(tb.lastSection)} is not a section id; using default`);
  }
  const keepOpen = bool(tb.keepOpen, 'table.keepOpen');
  if (keepOpen !== undefined) value.table.keepOpen = keepOpen;
  const rowHeight = num(tb.rowHeight, 28, 56, 'table.rowHeight');
  if (rowHeight !== undefined) value.table.rowHeight = Math.round(rowHeight);
  const pager = bool(tb.pager, 'table.pager');
  if (pager !== undefined) value.table.pager = pager;
  /* Rail section list: [{ id, hidden }] in rail order. Unknown and duplicate
     ids are dropped and every known section missing from a stored list is
     appended, so a list saved before a section existed migrates instead of
     losing it. Plain id strings are accepted as { id, hidden: false }. */
  if (tb.sections !== undefined) {
    if (!Array.isArray(tb.sections)) warnings.push('table.sections is not a list; using default');
    else if (!tb.sections.length) value.table.sections = [];
    else {
      const out = [];
      for (const x of tb.sections) {
        const id = typeof x === 'string' ? x : isObject(x) ? x.id : undefined;
        if (typeof id !== 'string' || !SECTION_IDS.includes(id)) {
          warnings.push(`table.sections: ignoring unknown section ${show(id === undefined ? x : id)}`);
          continue;
        }
        if (out.some((s) => s.id === id)) {
          warnings.push(`table.sections: ignoring duplicate section "${id}"`);
          continue;
        }
        let hidden = false;
        if (isObject(x) && x.hidden !== undefined) {
          if (typeof x.hidden === 'boolean') hidden = x.hidden;
          else warnings.push(`table.sections.${id}.hidden ${show(x.hidden)} is not a boolean; showing it`);
        }
        out.push({ id, hidden });
      }
      for (const id of SECTION_IDS) if (!out.some((s) => s.id === id)) out.push({ id, hidden: false });
      value.table.sections = out;
    }
  }

  const nt = group('notifications');
  const dnd = bool(nt.dnd, 'notifications.dnd');
  if (dnd !== undefined) value.notifications.dnd = dnd;
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (nt.quiet !== undefined) {
    if (!isObject(nt.quiet)) warnings.push('notifications.quiet is not an object; using defaults');
    else {
      for (const key of Object.keys(nt.quiet)) {
        if (!Object.prototype.hasOwnProperty.call(DEFAULTS.notifications.quiet, key)) warnings.push(`ignoring unknown setting "notifications.quiet.${key}"`);
      }
      const q = nt.quiet;
      const en = bool(q.enabled, 'notifications.quiet.enabled');
      if (en !== undefined) value.notifications.quiet.enabled = en;
      for (const key of ['from', 'to']) {
        if (q[key] === undefined) continue;
        if (typeof q[key] === 'string' && TIME_RE.test(q[key])) value.notifications.quiet[key] = q[key];
        else warnings.push(`notifications.quiet.${key} ${show(q[key])} is not HH:MM; using default`);
      }
    }
  }
  if (nt.mutedUntil !== undefined) {
    const n = typeof nt.mutedUntil === 'number' ? nt.mutedUntil : NaN;
    if (!Number.isFinite(n) || n < 0) warnings.push(`notifications.mutedUntil ${show(nt.mutedUntil)} is not a timestamp; using default`);
    else value.notifications.mutedUntil = Math.floor(n);
  }

  /* Per-section display options: every value is validated against
     SECTION_OPTIONS; unknown sections/keys are dropped with a warning and a
     bad value falls back to its default. */
  const ss = group('sections');
  if (raw.sections !== undefined) {
    for (const [sec, val] of Object.entries(ss)) {
      if (!Object.prototype.hasOwnProperty.call(SECTION_OPTIONS, sec)) continue; // group() warned
      if (!isObject(val)) {
        warnings.push(`sections.${sec} is not an object; using defaults`);
        continue;
      }
      for (const [key, x] of Object.entries(val)) {
        const d = Object.prototype.hasOwnProperty.call(SECTION_OPTIONS[sec], key) ? SECTION_OPTIONS[sec][key] : null;
        const name = `sections.${sec}.${key}`;
        if (!d) {
          warnings.push(`ignoring unknown setting "${name}"`);
          continue;
        }
        if (d[0] === 'b') {
          if (typeof x === 'boolean') value.sections[sec][key] = x;
          else warnings.push(`${name} ${show(x)} is not a boolean; using default`);
        } else if (d[0] === 'n') {
          const n = num(x, d[2], d[3], name);
          if (n !== undefined) value.sections[sec][key] = Math.round(n);
        } else if (d[0] === 's') {
          if (typeof x === 'string' && d[2].includes(x)) value.sections[sec][key] = x;
          else warnings.push(`${name} ${show(x)} is not one of ${d[2].join(', ')}; using default`);
        }
      }
    }
  }

  return { value, warnings };
}

// Atomic write: a temp file in the same directory, fsync, then rename over
// the target - a crash never leaves a half-written settings.json.
function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
  try {
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch (_) {}
    throw err;
  }
}

// ~/.config/shiru-island/settings.json (XDG aware)
function defaultPath(env = process.env, home = os.homedir()) {
  const base = env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'shiru-island', 'settings.json');
}

class SettingsStore {
  constructor(file) {
    this.file = file || defaultPath();
    this.value = clone(DEFAULTS);
    this.warnings = [];
    this.listeners = new Set();
  }

  // Reads the file (creating it with defaults on first run).
  load() {
    let raw;
    let exists = true;
    const readWarnings = [];
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') exists = false;
      else readWarnings.push(`could not read settings: ${err.message}; using defaults`);
    }
    const { value, warnings } = normalize(raw);
    this.value = value;
    this.warnings = readWarnings.concat(warnings);
    if (!exists) this.save();
    return this.get();
  }

  get() {
    return clone(this.value);
  }

  // Persists first, then swaps the in-memory value: a failed write (e.g.
  // read-only config dir) throws and leaves the store exactly as it was.
  commit(value, warnings) {
    atomicWrite(this.file, JSON.stringify(value, null, 2) + '\n');
    this.value = value;
    this.warnings = warnings;
    this.emit();
  }

  // Deep-merges a partial update, validates, persists and notifies.
  set(partial) {
    if (!isObject(partial)) throw new Error('settings.set expects an object');
    const merged = Object.assign(clone(this.value), partial);
    /* partial groups are merged, not replaced: setting table.columns must not
       wipe table.order */
    for (const key of Object.keys(partial)) {
      if (isObject(partial[key]) && isObject(merged[key])) merged[key] = Object.assign(clone(this.value[key]), partial[key]);
    }
    /* `sections` is two levels deep: a partial section (e.g. only
       sections.common.chipStyle) must not wipe its sibling options. */
    if (isObject(partial.sections)) {
      const groups = {};
      for (const [g, val] of Object.entries(partial.sections)) {
        groups[g] = isObject(val) && isObject(this.value.sections[g]) ? Object.assign(clone(this.value.sections[g]), val) : val;
      }
      merged.sections = Object.assign(clone(this.value.sections), groups);
    }
    const { value, warnings } = normalize(merged);
    this.commit(value, warnings);
    return this.get();
  }

  reset() {
    this.commit(clone(DEFAULTS), []);
    return this.get();
  }

  export() {
    return JSON.stringify(this.value, null, 2) + '\n';
  }

  // Imports a JSON string (export format). Invalid JSON throws and leaves the
  // current settings untouched; bad fields fall back to defaults.
  import(json) {
    let parsed;
    try {
      parsed = typeof json === 'string' ? JSON.parse(json) : json;
    } catch (_) {
      throw new Error('import: not valid JSON');
    }
    if (!isObject(parsed)) throw new Error('import: expected a settings object');
    const { value, warnings } = normalize(parsed);
    this.commit(value, warnings);
    return this.get();
  }

  save() {
    atomicWrite(this.file, this.export());
  }

  // cb(settings, warnings) on every change; returns an unsubscribe function.
  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit() {
    const snapshot = this.get();
    const warnings = this.warnings.slice();
    for (const cb of this.listeners) {
      try {
        cb(snapshot, warnings);
      } catch (_) {}
    }
  }
}

module.exports = { VERSION, SECTION_IDS, DEFAULTS, normalize, atomicWrite, defaultPath, SettingsStore };

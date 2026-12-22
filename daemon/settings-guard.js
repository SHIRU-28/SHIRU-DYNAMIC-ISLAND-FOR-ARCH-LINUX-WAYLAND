// Settings persistence helpers for main.js (electron-free, unit-testable):
// rotating backups, restore, dry-run validation, import merging, export
// formatting and an external-change watcher.
//
// The SettingsStore itself (settings.js) owns atomic writes and validation;
// this module only reads/writes files around it.
'use strict';
const fs = require('fs');
const path = require('path');

function isObject (v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Recursive merge used by import-with-merge: objects merge key by key,
// scalars and arrays replace.
function merge (base, patch) {
  const out = isObject(base) ? JSON.parse(JSON.stringify(base)) : {};
  if (!isObject(patch)) return out;
  for (const key of Object.keys(patch)) {
    out[key] = isObject(patch[key]) && isObject(out[key]) ? merge(out[key], patch[key]) : patch[key];
  }
  return out;
}

// Pretty (default) or minified export text.
function exportValue (value, format) {
  return format === 'minified' ? JSON.stringify(value) : JSON.stringify(value, null, 2) + '\n';
}

// One backup of `file` into `dir`, then prune to the newest `keep`.
// Returns the backup path, or null when there is nothing to back up.
function backup (file, dir, keep, now) {
  if (!file || !dir) return null;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date(now === undefined ? Date.now() : now).toISOString().replace(/[:.]/g, '-');
  let dest = path.join(dir, 'settings-' + stamp + '.json');
  // Two backups in the same millisecond must not overwrite each other.
  for (let i = 2; fs.existsSync(dest); i++) dest = path.join(dir, 'settings-' + stamp + '-' + i + '.json');
  fs.writeFileSync(dest, text, { mode: 0o600 });
  prune(dir, keep);
  return dest;
}

// Newest first.
function list (dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (_) {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!/^settings-.*\.json$/.test(name)) continue;
    const p = path.join(dir, name);
    try {
      const st = fs.statSync(p);
      if (st.isFile()) out.push({ name, path: p, mtime: st.mtimeMs, size: st.size });
    } catch (_) {}
  }
  return out.sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name));
}

// Keeps the newest `keep` backups (at least one).
function prune (dir, keep) {
  const n = Math.max(1, Math.round(Number(keep)) || 1);
  for (const b of list(dir).slice(n)) {
    try { fs.unlinkSync(b.path); } catch (_) {}
  }
}

// Restores a backup through the store's normalizer: invalid fields fall back
// to defaults with warnings, the file is written atomically.
function restore (file, backupPath, normalize, atomicWrite) {
  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const { value, warnings } = normalize(raw);
  atomicWrite(file, JSON.stringify(value, null, 2) + '\n');
  return { value, warnings };
}

// Decides what an external settings-file event means:
//   'ignore'  - our own write, or safe mode owns the in-memory value
//   'reload'  - a valid external edit worth loading
//   'invalid' - not a settings object; never replace memory with defaults for it
// (SettingsStore.load() normalizes instead of throwing, so the caller must
// classify BEFORE loading - a corrupt file would otherwise silently reset
// every setting to its default.)
function classifyExternalChange (diskText, currentExport, safeMode) {
  if (safeMode) return 'ignore';
  if (typeof diskText !== 'string') return 'ignore';
  if (diskText === currentExport) return 'ignore';
  let parsed;
  try {
    parsed = JSON.parse(diskText);
  } catch (_) {
    return 'invalid';
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return 'invalid';
  return 'reload';
}

// Watches `file` for changes made outside this process (editor, `shiru` CLI,
// another window). Debounced by `intervalMs` so one save is one callback.
// Returns { stop } - always safe to call.
function watch (file, intervalMs, onChange) {
  if (!file) return { stop () {} };
  let timer = null;
  let watcher = null;
  const wait = Math.max(0, Math.min(60000, Math.round(Number(intervalMs) || 0)));
  const fire = () => {
    timer = null;
    try { onChange(); } catch (_) {}
  };
  try {
    watcher = fs.watch(path.dirname(file), (ev, name) => {
      if (name && name !== path.basename(file)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(fire, wait);
    });
    watcher.on('error', () => {});
  } catch (_) {
    return { stop () {} };
  }
  return {
    stop () {
      if (timer) { clearTimeout(timer); timer = null; }
      if (watcher) { try { watcher.close(); } catch (_) {} watcher = null; }
    },
  };
}

module.exports = { merge, exportValue, backup, list, prune, restore, watch, classifyExternalChange };

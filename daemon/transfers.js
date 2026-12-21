// Transfer jobs for the Shiru island (Phase 4E-2d Part A, extended in 4G).
//
// Two sources:
//  - KDE KIO job views via org.kde.kuiserver / JobViewServerV2 (proxying is
//    partly defunct on Plasma 6, so this stays tolerant and best-effort)
//  - ~/Downloads watcher (fs.watch): partial files (*.part, *.crdownload,
//    *.download, *.tmp) show up as download jobs with their size; completion
//    is the rename to the final name.
const dbus = require('dbus-next');
const { ipcMain, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isInside } = require('./paths');

const KS_NAME = 'org.kde.JobViewServer';
const KS_PATH = '/JobViewServer';
const KS_IFACE = 'org.kde.kuiserver';
const PROPS = 'org.freedesktop.DBus.Properties';

let wc = null;
let started = false;
let bus = null;
let ks = null;
let lastHash = '';
let nextId = 1;
let syncTimer = null;

const jobs = new Map();   // "name path" -> { id, kind, name, pct, st, error, name0, path }

function log (...args) { console.log('[transfers]', ...args); }

const unwrap = (v) => {
  while (v && typeof v === 'object' && 'signature' in v && 'value' in v) v = v.value;
  return v;
};

function pushState () {
  const list = [...jobs.values()].map(j => ({ id: j.id, kind: j.kind, name: j.name, pct: j.pct, st: j.st, sizeMB: j.sizeMB, ...(j.dl ? { dl: true, file: j.path } : {}) }));
  const h = JSON.stringify(list);
  if (h === lastHash) return;
  lastHash = h;
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:transfers-state', { jobs: list });
  } catch (e) {
    log('send failed:', e.message);
  }
}

/* Walk an object tree for JobView paths (Introspectable based, depth-limited). */
async function walk (name, path, depth = 0, out = []) {
  if (depth > 6 || !bus) return out;
  try {
    const obj = await bus.getProxyObject(name, path);
    const intro = obj.getInterface('org.freedesktop.DBus.Introspectable');
    const xml = await intro.Introspect();
    if (/org\.kde\.JobView/.test(xml)) out.push(path);
    const nodes = [...xml.matchAll(/<node name="([^"]+)"/g)].map(m => m[1]);
    for (const n of nodes) {
      const child = (path === '/' ? '' : path) + '/' + n;
      await walk(name, child, depth + 1, out);
    }
  } catch (e) { /* not introspectable / vanished */ }
  return out;
}

async function discover () {
  const found = new Map();   // "name path" -> { name, path }
  if (!ks || !bus) return found;
  try {
    if (typeof ks.jobUrls === 'function') {
      for (const p of await ks.jobUrls()) found.set(KS_NAME + ' ' + String(p), { name: KS_NAME, path: String(p) });
    }
  } catch (e) { /* method may not exist on this Plasma */ }
  try {
    const contacts = await ks.registeredJobContacts();
    for (const c of contacts || []) {
      const name = String(c);
      for (const p of await walk(name, '/')) found.set(name + ' ' + p, { name, path: p });
    }
  } catch (e) { /* ignore */ }
  return found;
}

async function readJob (name, path) {
  if (!bus) throw new Error('bus not ready');
  const obj = await bus.getProxyObject(name, path);
  const props = obj.getInterface(PROPS);
  let o = {};
  let ifaceName = 'org.kde.JobViewV2';
  try {
    o = await props.GetAll('org.kde.JobViewV2');
  } catch (e) {
    ifaceName = 'org.kde.JobView';
    o = await props.GetAll('org.kde.JobView').catch(() => ({}));
  }
  const plain = {};
  for (const k of Object.keys(o)) plain[k] = unwrap(o[k]);
  return { obj, props, o: plain, ifaceName };
}

function pctOf (o) {
  let p = Number(o.percent);
  if (!Number.isFinite(p) && o.processedAmount != null && o.totalAmount) p = Number(o.processedAmount) / Number(o.totalAmount) * 100;
  return Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : 0;
}

async function track (name, path) {
  const key = name + ' ' + path;
  if (jobs.has(key)) return;
  try {
    const { obj, props, o, ifaceName } = await readJob(name, path);
    const desc = String(o.description || o.infoMessage || 'Transfer');
    const rec = {
      id: nextId++,
      kind: /download/i.test(desc) ? 'dl' : 'ft',
      name: desc,
      pct: pctOf(o),
      st: 'run',
      error: o.error || 0,
      name0: name,
      path,
      ifaceName,
      props,   // kept so stop() can drop the PropertiesChanged listener
      meta: { percent: o.percent, processedAmount: o.processedAmount, totalAmount: o.totalAmount }
    };
    jobs.set(key, rec);
    props.on('PropertiesChanged', (iface, changed) => {
      try {
        const cur = jobs.get(key);
        if (!cur || !changed) return;
        const get = (k) => changed[k] !== undefined ? unwrap(changed[k]) : undefined;
        if (get('description') !== undefined) cur.name = String(get('description'));
        for (const k of ['percent', 'processedAmount', 'totalAmount']) {
          const v = get(k);
          if (v !== undefined) cur.meta[k] = v;
        }
        cur.pct = pctOf(cur.meta);
        if (get('error') !== undefined) cur.error = get('error');
        pushState();
      } catch (e) {
        log('job signal failed:', e.message);
      }
    });
    log('tracking job', key, desc, rec.pct + '%');
    pushState();
  } catch (e) {
    log('cannot track', key, '-', e.message);
  }
}

function finish (key) {
  const j = jobs.get(key);
  if (!j) return;
  j.st = (j.error && j.error !== 0) ? 'fail' : 'done';
  j.pct = j.st === 'done' ? 100 : j.pct;
  pushState();
  setTimeout(() => {
    try { jobs.delete(key); pushState(); } catch (e) { log('finish cleanup failed:', e.message); }
  }, 1000);
}

async function sync () {
  if (!ks || !bus) return;
  let found;
  try {
    found = await discover();
  } catch (e) {
    log('discover failed:', e.message);
    return;
  }
  for (const [key, v] of found) {
    if (!jobs.has(key)) await track(v.name, v.path);
  }
  for (const key of [...jobs.keys()]) {
    const j = jobs.get(key);
    if (!j || j.dl) continue;
    if (!found.has(key) && j.st === 'run') finish(key);
  }
}

async function setup () {
  try {
    bus = dbus.sessionBus();
  } catch (e) {
    log('session bus unavailable:', e.message);
    pushState();
    return;
  }
  bus.on('error', e => log('bus error:', e && e.message));
  try {
    const obj = await bus.getProxyObject(KS_NAME, KS_PATH);
    ks = obj.getInterface(KS_IFACE);
  } catch (e) {
    log('kuiserver interface not found -', e.message);
    ks = null;
    pushState();
    return;
  }
  try { ks.on('jobUrlsChanged', () => sync().catch(e => log('sync failed:', e.message))); } catch (e) {}
  try { ks.on('registeredJobContactsChanged', () => sync().catch(e => log('sync failed:', e.message))); } catch (e) {}
  await sync();
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => sync().catch(e => log('sync failed:', e.message)), 5000);
  if (syncTimer.unref) syncTimer.unref();
  log('kuiserver wired');
}

async function cancel (id) {
  const entry = [...jobs.entries()].find(([, j]) => j.id === id);
  if (!entry) return;
  const [key, j] = entry;
  if (j.dl) return log('cancel ignored for a local download (not started by us):', j.name);
  if (!bus) return log('cancel ignored, bus not ready:', key);
  try {
    const obj = await bus.getProxyObject(j.name0, j.path);
    for (const ifn of ['org.kde.JobViewV2', 'org.kde.JobView']) {
      try {
        const iface = obj.getInterface(ifn);
        const fn = iface.cancel || iface.kill;
        if (fn) { await fn.call(iface); log('cancelled', key); return; }
      } catch (e) { /* try next */ }
    }
    log('no cancel method on', key);
  } catch (e) {
    log('cancel failed', key, '-', e.message);
  }
}

/* ── ~/Downloads watcher ─────────────────────────────────────────────────── */
const DL_DIR = path.join(os.homedir(), 'Downloads');

/* Open a download with the default app. Refuses anything outside ~/Downloads
   (and anything that does not exist) - no arbitrary command execution. */
async function openFile (id) {
  const j = [...jobs.values()].find((x) => x.id === id);
  if (!j || !j.dl || !j.path) return log('open: no such download', id);
  if (!isInside(DL_DIR, j.path)) return log('open refused, outside Downloads:', j.path);
  try {
    if (!fs.existsSync(j.path)) return log('open: file is gone', j.path);
    const err = await shell.openPath(j.path);
    log(err ? 'open failed: ' + err : 'opened ' + j.path);
  } catch (e) {
    log('open failed:', e.message);
  }
}
const PARTIAL_RE = /\.(part|crdownload|download|tmp)$/i;
const dlActive = new Set();   // full paths of partial files seen last scan
let dlTimer = null;
let dlWatcher = null;
const loggedOnce = new Set();
function logOnce (key, ...args) { if (loggedOnce.has(key)) return; loggedOnce.add(key); log(...args); }

function stopDownloads () {
  if (dlWatcher) {
    try { dlWatcher.close(); } catch (e) {}
    dlWatcher = null;
  }
  if (dlTimer) {
    clearInterval(dlTimer);
    dlTimer = null;
  }
}

/* The watched directory disappeared or the watcher errored: tear the watcher
   down and drop download jobs so the island does not keep stale rows. */
function onDownloadsGone (reason) {
  log('Downloads watcher stopped:', reason);
  stopDownloads();
  dlActive.clear();
  for (const key of [...jobs.keys()]) {
    const j = jobs.get(key);
    if (j && j.dl) jobs.delete(key);
  }
  pushState();
}

function dlScan () {
  let files;
  try {
    files = fs.readdirSync(DL_DIR);
  } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) onDownloadsGone('directory removed');
    else logOnce('dl-readdir', 'Downloads scan failed:', e && e.message);
    return;
  }
  const partials = new Set(files.filter(f => PARTIAL_RE.test(f)));
  for (const f of partials) {
    const full = path.join(DL_DIR, f);
    let size = 0;
    try { size = fs.statSync(full).size; } catch (e) { continue; }
    const key = 'dl ' + full;
    const prev = jobs.get(key);
    const sizeMB = +(size / 1048576).toFixed(1);
    if (prev && prev.sizeMB === sizeMB) continue;
    jobs.set(key, {
      id: prev ? prev.id : nextId++,
      kind: 'dl',
      name: f.replace(PARTIAL_RE, ''),
      pct: null,
      st: 'run',
      sizeMB,
      dl: true,
      path: full
    });
    dlActive.add(full);
    pushState();
    log('download', f, sizeMB + ' MB');
  }
  /* partials that vanished: done when the final file exists, otherwise failed */
  for (const full of [...dlActive]) {
    if (partials.has(path.basename(full))) continue;
    dlActive.delete(full);
    const key = 'dl ' + full;
    const j = jobs.get(key);
    if (!j) continue;
    const base = path.basename(full).replace(PARTIAL_RE, '');
    let done = false;
    try { done = fs.readdirSync(DL_DIR).includes(base); } catch (e) {}
    j.st = done ? 'done' : 'fail';
    if (done) { j.pct = 100; j.path = path.join(DL_DIR, base); }
    pushState();
    log('download', done ? 'finished' : 'failed', base);
    setTimeout(() => {
      try { jobs.delete(key); pushState(); } catch (e) { log('download cleanup failed:', e.message); }
    }, 1000);
  }
}

function startDownloads () {
  if (!fs.existsSync(DL_DIR)) { log('no ~/Downloads directory - watcher disabled'); return; }
  try {
    dlWatcher = fs.watch(DL_DIR, { persistent: false }, () => {
      try { dlScan(); } catch (e) { log('Downloads scan failed:', e && e.message); }
    });
    dlWatcher.on('error', (e) => onDownloadsGone('watcher error: ' + (e && e.message)));
  } catch (e) {
    log('Downloads watcher failed:', e.message);
    dlWatcher = null;
    return;
  }
  dlTimer = setInterval(() => {
    try { dlScan(); } catch (e) { log('Downloads scan failed:', e && e.message); }
  }, 1000);
  if (dlTimer.unref) dlTimer.unref();
  try { dlScan(); } catch (e) { log('Downloads scan failed:', e && e.message); }
  log('watching', DL_DIR);
}

function init (webContents) {
  wc = webContents;
  if (started) {
    lastHash = '';
    pushState();
    return;
  }
  started = true;
  ipcMain.on('shiru:transfer-command', (event, msg) => {
    if (event.sender !== wc) return;
    const { cmd, id } = msg || {};
    if (cmd === 'cancel') cancel(Number(id)).catch(e => log('cancel failed:', e && e.message));
    if (cmd === 'open') openFile(Number(id)).catch(e => log('open failed:', e && e.message));
  });
  setup().catch(e => { log('setup failed:', e.message); pushState(); });
  startDownloads();
}

/* Shutdown cleanup (idempotent): stop the Downloads watcher/poll, the kuiserver
   sync poll, drop job + interface listeners and close the session bus. Pending
   1s "finished job" timeouts are harmless one-shots. */
function stop () {
  stopDownloads();
  if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  try { if (ks) ks.removeAllListeners(); } catch (e) {}
  for (const j of jobs.values()) {
    try { if (j.props) j.props.removeAllListeners('PropertiesChanged'); } catch (e) {}
  }
  jobs.clear();
  try {
    if (bus && typeof bus.disconnect === 'function') bus.disconnect();
  } catch (e) {
    log('stop failed:', e.message);
  }
  bus = null;
  ks = null;
}

module.exports = { init, stop };

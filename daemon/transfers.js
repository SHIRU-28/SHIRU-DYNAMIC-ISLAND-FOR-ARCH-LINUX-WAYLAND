// Transfer jobs for the Shiru island (Phase 4E-2d Part A, extended in 4G).
//
// Two sources:
//  - KDE KIO job views via org.kde.kuiserver / JobViewServerV2 (proxying is
//    partly defunct on Plasma 6, so this stays tolerant and best-effort)
//  - ~/Downloads watcher (fs.watch): partial files (*.part, *.crdownload,
//    *.download, *.tmp) show up as download jobs with their size; completion
//    is the rename to the final name.
const dbus = require('dbus-next');
const { ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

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

const jobs = new Map();   // "name path" -> { id, kind, name, pct, st, error, name0, path }

function log (...args) { console.log('[transfers]', ...args); }

const unwrap = (v) => {
  while (v && typeof v === 'object' && 'signature' in v && 'value' in v) v = v.value;
  return v;
};

function pushState () {
  const list = [...jobs.values()].map(j => ({ id: j.id, kind: j.kind, name: j.name, pct: j.pct, st: j.st, sizeMB: j.sizeMB }));
  const h = JSON.stringify(list);
  if (h === lastHash) return;
  lastHash = h;
  if (wc && !wc.isDestroyed()) wc.send('shiru:transfers-state', { jobs: list });
}

/* Walk an object tree for JobView paths (Introspectable based, depth-limited). */
async function walk (name, path, depth = 0, out = []) {
  if (depth > 6) return out;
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
      meta: { percent: o.percent, processedAmount: o.processedAmount, totalAmount: o.totalAmount }
    };
    jobs.set(key, rec);
    props.on('PropertiesChanged', (iface, changed) => {
      const cur = jobs.get(key);
      if (!cur) return;
      const get = (k) => changed[k] !== undefined ? unwrap(changed[k]) : undefined;
      if (get('description') !== undefined) cur.name = String(get('description'));
      for (const k of ['percent', 'processedAmount', 'totalAmount']) {
        const v = get(k);
        if (v !== undefined) cur.meta[k] = v;
      }
      cur.pct = pctOf(cur.meta);
      if (get('error') !== undefined) cur.error = get('error');
      pushState();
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
  setTimeout(() => { jobs.delete(key); pushState(); }, 1000);
}

async function sync () {
  const found = await discover();
  for (const [key, v] of found) {
    if (!jobs.has(key)) await track(v.name, v.path);
  }
  for (const key of [...jobs.keys()]) {
    if (jobs.get(key).dl) continue;
    if (!found.has(key) && jobs.get(key).st === 'run') finish(key);
  }
}

async function setup () {
  bus = dbus.sessionBus();
  bus.on('error', e => log('bus error:', e.message));
  try {
    const obj = await bus.getProxyObject(KS_NAME, KS_PATH);
    ks = obj.getInterface(KS_IFACE);
  } catch (e) {
    log('kuiserver interface not found -', e.message);
    pushState();
    return;
  }
  try { ks.on('jobUrlsChanged', () => sync().catch(e => log('sync failed:', e.message))); } catch (e) {}
  try { ks.on('registeredJobContactsChanged', () => sync().catch(e => log('sync failed:', e.message))); } catch (e) {}
  await sync();
  setInterval(() => sync().catch(e => log('sync failed:', e.message)), 5000);
  log('kuiserver wired');
}

async function cancel (id) {
  const entry = [...jobs.entries()].find(([, j]) => j.id === id);
  if (!entry) return;
  const [key, j] = entry;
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
const PARTIAL_RE = /\.(part|crdownload|download|tmp)$/i;
const dlActive = new Set();   // full paths of partial files seen last scan
let dlTimer = null;

function dlScan () {
  let files = [];
  try { files = fs.readdirSync(DL_DIR); } catch (e) { return; }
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
      dl: true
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
    if (done) j.pct = 100;
    pushState();
    log('download', done ? 'finished' : 'failed', base);
    setTimeout(() => { jobs.delete(key); pushState(); }, 1000);
  }
}

function startDownloads () {
  if (!fs.existsSync(DL_DIR)) { log('no ~/Downloads directory - watcher disabled'); return; }
  try {
    fs.watch(DL_DIR, { persistent: false }, () => dlScan());
    dlTimer = setInterval(dlScan, 1000);
    if (dlTimer.unref) dlTimer.unref();
    dlScan();
    log('watching', DL_DIR);
  } catch (e) {
    log('Downloads watcher failed:', e.message);
  }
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
    if (cmd === 'cancel') cancel(Number(id)).catch(() => {});
  });
  setup().catch(e => log('setup failed:', e.message));
  startDownloads();
}

module.exports = { init };

// Storage feed for the Shiru island (Phase 4E-2c, revised in 2c-FIX-2).
//
// Shells out to `df` and keeps its numbers verbatim, including the Use% column,
// so the panel/ring percentage matches `df -h` exactly instead of recomputing
// from rounded GB values. Small partitions (< 2 GB, e.g. /boot) are dropped.
// Read-only; polled every 10s.
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileP = promisify(execFile);

const SKIP_FS = new Set([
  'proc', 'sysfs', 'devpts', 'tmpfs', 'devtmpfs', 'squashfs', 'overlay', 'pstore',
  'bpf', 'autofs', 'debugfs', 'tracefs', 'securityfs', 'hugetlbfs', 'mqueue',
  'fusectl', 'configfs', 'ramfs', 'rpc_pipefs', 'nsfs'
]);
const SKIP_MP = [/^\/run\/user\//, /^\/snap\//, /^\/var\/lib\/docker\//, /^\/boot\/efi$/, /^\/efi$/];
const MIN_TOTAL = 2e9;   // drop /boot (512 MB), /efi and similar

let wc = null;
let started = false;
let timer = null;
let mountTimer = null;
let busy = false;        // avoid overlapping df runs
let lastHash = '';
let lastVolumes = null;

function log (...args) { console.log('[storage]', ...args); }

function prettyName (mp) {
  if (mp === '/') return 'System';
  if (mp === '/boot') return 'Boot';
  if (mp === '/home') return 'Home';
  if (mp.startsWith('/mnt/')) {
    const seg = mp.slice(5).split('/').filter(Boolean)[0] || 'mnt';
    return seg[0].toUpperCase() + seg.slice(1);
  }
  if (mp.startsWith('/run/media/')) {
    const parts = mp.split('/').filter(Boolean);
    return parts[parts.length - 1];
  }
  const seg = mp.split('/').filter(Boolean).pop() || mp;
  return seg[0].toUpperCase() + seg.slice(1);
}

/* One df line: source fstype target size used avail pcent (all 1B blocks).
   Targets with spaces are escaped by df as \040. */
function parseDf (stdout) {
  const rows = [];
  for (const line of stdout.split('\n').slice(1)) {
    const tok = line.trim().split(/\s+/);
    if (tok.length < 7) continue;
    const [source, fstype, target, sizeS, usedS, availS, pcentS] = tok;
    const mp = target.replace(/\\040/g, ' ');
    const size = Number(sizeS);
    const avail = Number(availS);
    if (!Number.isFinite(size) || !Number.isFinite(avail)) continue;
    /* Same numbers KDE's Dolphin shows (Solid): binary units, free = Avail
       (bavail), used = size - Avail (reserved blocks count as used). */
    const GIB = 1024 ** 3;
    const totGib = size / GIB;
    const availGib = avail / GIB;
    const usedGib = totGib - availGib;
    const pct = totGib > 0 ? Math.round(usedGib / totGib * 100) : 0;
    rows.push({
      id: mp,
      n: prettyName(mp),
      m: mp,
      t: fstype,
      dev: source.replace(/^\/dev\//, ''),
      tot: +totGib.toFixed(2),
      used: +usedGib.toFixed(2),
      avail: +availGib.toFixed(2),
      pct: Number.isFinite(pct) ? pct : 0,
      on: true,
      act: false,
      w: false,
      _src: source,
      _depth: mp.split('/').filter(Boolean).length
    });
  }
  return rows;
}

async function snapshot () {
  /* df exits 1 when any mount in the table is unreadable (stale FUSE mounts,
     disconnected network shares) but still prints every readable row - keep
     those rows instead of dropping the whole storage feed. */
  const { stdout } = await execFileP('df', ['-B1', '--output=source,fstype,target,size,used,avail,pcent'], {
    env: { ...process.env, LC_ALL: 'C' },
    timeout: 5000,
    killSignal: 'SIGKILL'
  }).catch(e => {
    /* A killed/timed-out df may only have partial output: treat as failure. */
    if (e && e.killed) throw e;
    if (e && e.stdout) return { stdout: e.stdout };
    throw e;
  });
  const rows = parseDf(stdout).filter(v => {
    if (SKIP_FS.has(v.t) && !v.m.startsWith('/run/media/')) return false;
    if (SKIP_MP.some(r => r.test(v.m))) return false;
    if ((v.tot * 1e9) < MIN_TOTAL) return false;
    return true;
  });
  /* /home is commonly the same filesystem as / : keep one row per device,
     the shallowest mountpoint. */
  rows.sort((a, b) => (a.m === '/' ? -1 : b.m === '/' ? 1 : a._depth - b._depth || a.m.localeCompare(b.m)));
  const seen = new Set();
  const out = [];
  for (const v of rows) {
    if (seen.has(v._src)) continue;
    seen.add(v._src);
    delete v._src;
    delete v._depth;
    out.push(v);
  }
  return out;
}

function pushVolumes (volumes) {
  const h = JSON.stringify(volumes);
  if (h === lastHash) return;
  lastHash = h;
  lastVolumes = volumes;
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:storage-state', { volumes });
  } catch (e) {
    log('send failed:', e.message);
  }
}

async function tick () {
  if (busy) return;
  busy = true;
  try {
    const volumes = await snapshot();
    pushVolumes(volumes);
    log('pushed', volumes.map(v => `${v.n}:${v.used}/${v.tot}GB ${v.pct}%`).join(' '));
  } catch (e) {
    log('df failed:', e.message);
    /* Never keep the previous volumes around when df cannot be read. */
    lastVolumes = [];
    pushVolumes([]);
  } finally {
    busy = false;
  }
}

function init (webContents) {
  wc = webContents;
  if (started) {
    /* renderer reloaded: replay the last pushed state */
    if (lastVolumes) {
      try {
        if (wc && !wc.isDestroyed()) wc.send('shiru:storage-state', { volumes: lastVolumes });
      } catch (e) { log('send failed:', e.message); }
    }
    return;
  }
  started = true;
  tick();
  timer = setInterval(tick, 10000);          // usage-only changes
  if (timer.unref) timer.unref();
  /* mounts change rarely: read the tiny mount table every second and run df
     as soon as it differs, so plug/unplug shows up in ~1s. */
  let lastMounts = '';
  mountTimer = setInterval(() => {
    let cur = '';
    try { cur = fs.readFileSync('/proc/mounts', 'utf8'); } catch (e) { return; }
    if (cur !== lastMounts) {
      lastMounts = cur;
      tick();
    }
  }, 1000);
  if (mountTimer.unref) mountTimer.unref();
}

/* Shutdown cleanup (idempotent): stop both polls. An in-flight `df` child is
   bounded by its 5s timeout and dies with the app. */
function stop () {
  if (timer) { clearInterval(timer); timer = null; }
  if (mountTimer) { clearInterval(mountTimer); mountTimer = null; }
}

module.exports = { init, stop };

// Availability snapshot for every optional data source the island can show.
//
// The UI must never fake data: when a source is missing (no battery, no
// Bluetooth adapter, no calendar file, no session bus) it renders an
// unavailable state from this snapshot instead of zeros. Probes are cheap,
// synchronous filesystem/env checks only - no subprocesses, no D-Bus calls -
// so probing can never block the UI or wake a device.
//
// init/configure/stop follow the daemon convention main.js uses; the pure
// probe table is exported as _snapshot so it is unit-testable with plain node.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const BIN_DIRS = ['/usr/local/bin', '/usr/bin', '/bin', '/usr/local/sbin', '/usr/sbin', '/sbin'];

function ok (detail) { return { state: 'ok', detail: detail || '' }; }
function unavailable (detail) { return { state: 'unavailable', detail: detail || '' }; }
function error (detail) { return { state: 'error', detail: detail || '' }; }

// Finds an executable on PATH plus the usual system bin dirs. Never spawns it.
function which (bin, env = process.env) {
  const dirs = String(env.PATH || '').split(':').filter(Boolean).concat(BIN_DIRS);
  for (const dir of dirs) {
    const p = path.join(dir, bin);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch (_) {}
  }
  return '';
}

// Default probe context: real filesystem and environment. Tests pass a fake
// one (see test/status.test.js) so every branch is covered without hardware.
function defaultContext () {
  return {
    env: process.env,
    uid: typeof process.getuid === 'function' ? process.getuid() : 0,
    homedir: os.homedir(),
    exists: (p) => { try { return fs.existsSync(p); } catch (_) { return false; } },
    isDir: (p) => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } },
    list: (p) => { try { return fs.readdirSync(p); } catch (_) { return []; } },
    read: (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return ''; } },
    which: (bin) => which(bin),
  };
}

/* One probe per data source. Each returns { state, detail }:
   ok          - the source is present and can deliver real data
   unavailable - the source does not exist on this machine (hidden, not faked)
   error       - the source exists but cannot be read right now */
const SOURCES = {
  sessionBus: (c) => {
    if (c.env.DBUS_SESSION_BUS_ADDRESS) return ok('session bus address is set');
    if (c.exists('/run/user/' + c.uid + '/bus')) return ok('session bus socket found');
    return unavailable('no session D-Bus - notifications, media and Bluetooth stay off');
  },
  battery: (c) => {
    const has = c.list('/sys/class/power_supply').some((n) => c.read('/sys/class/power_supply/' + n + '/type').trim() === 'Battery');
    return has ? ok('battery present') : unavailable('no battery - the battery indicator stays hidden');
  },
  power: (c) => {
    if (c.exists('/sys/class/power_supply')) return ok('power supply class present');
    if (c.which('upower')) return ok('upower installed');
    return unavailable('no power supply data (UPower)');
  },
  wifi: (c) => {
    const ifaces = c.list('/sys/class/net');
    const has = ifaces.some((n) => c.exists('/sys/class/net/' + n + '/wireless') || c.exists('/sys/class/net/' + n + '/phy80211'));
    return has ? ok('wireless interface present') : unavailable('no Wi-Fi interface');
  },
  network: (c) => {
    const ifaces = c.list('/sys/class/net').filter((n) => n !== 'lo');
    return ifaces.length ? ok(ifaces.length + ' network interface(s)') : unavailable('no network interface');
  },
  bluetooth: (c) => {
    const adapters = c.list('/sys/class/bluetooth');
    return adapters.length ? ok(adapters.length + ' Bluetooth adapter(s)') : unavailable('no Bluetooth adapter');
  },
  audio: (c) => {
    if (c.which('pactl')) return ok('PipeWire/PulseAudio (pactl)');
    if (c.which('wpctl')) return ok('PipeWire (wpctl)');
    return unavailable('no audio control (pactl or wpctl)');
  },
  microphone: (c) => {
    if (c.exists('/proc/asound/cards') && c.read('/proc/asound/cards').trim()) return ok('sound card present');
    if (c.which('pactl') || c.which('wpctl')) return ok('audio control present');
    return unavailable('no microphone/sound card');
  },
  camera: (c) => {
    const dev = c.list('/dev').filter((n) => /^video\d+$/.test(n));
    return dev.length ? ok(dev.length + ' camera device(s)') : unavailable('no camera device');
  },
  sensors: (c) => {
    for (const h of c.list('/sys/class/hwmon')) {
      const files = c.list('/sys/class/hwmon/' + h);
      if (files.some((f) => /^temp\d+_input$/.test(f))) return ok('temperature sensors present');
    }
    return unavailable('no temperature sensors (hwmon)');
  },
  storage: (c) => {
    const mounts = c.read('/proc/mounts');
    if (!mounts) return error('/proc/mounts is not readable');
    const real = mounts.split('\n').filter((l) => l.startsWith('/dev/'));
    return real.length ? ok(real.length + ' mounted device(s)') : unavailable('no mounted devices');
  },
  clipboard: (c) => {
    if (c.env.DISPLAY) return ok('X clipboard via Electron (XWayland)');
    return unavailable('no X display - clipboard history needs XWayland');
  },
  calendar: (c, s) => {
    const file = (s.calendar && typeof s.calendar.icsPath === 'string') ? s.calendar.icsPath.trim() : '';
    if (!file) return unavailable('no calendar file configured');
    return c.exists(file) ? ok('reading ' + file) : error('calendar file not found: ' + file);
  },
  updates: (c) => {
    if (c.which('checkupdates')) return ok('pacman-contrib (checkupdates)');
    if (c.which('pacman')) return unavailable('pacman found, but pacman-contrib (checkupdates) is missing');
    return unavailable('no pacman on this system');
  },
  vpn: (c) => {
    if (c.which('nmcli')) return ok('NetworkManager (nmcli)');
    if (c.which('wg')) return ok('WireGuard (wg)');
    return unavailable('no VPN control (nmcli or wg)');
  },
  gpu: (c) => (c.exists('/dev/dri') ? ok('GPU device present') : unavailable('no /dev/dri - software rendering')),
};

const SOURCE_NAMES = Object.freeze(Object.keys(SOURCES));

/* Which availability source gates which settings group. The settings window
   can grey a control out (with the probe's detail) instead of pretending its
   data source exists. Groups not listed here are pure UI (always available). */
const GROUP_SOURCES = Object.freeze({
  media: 'sessionBus',
  notifications: 'sessionBus',
  privacy: 'sessionBus',
  bluetooth: 'bluetooth',
  wifi: 'wifi',
  battery: 'battery',
  vpn: 'vpn',
  microphone: 'microphone',
  camera: 'camera',
  updates: 'updates',
  calendar: 'calendar',
  storage: 'storage',
  clipboard: 'clipboard',
  sysmon: 'sensors',
});

// Pure snapshot: every probe is isolated, a throwing probe becomes 'error'
// for that source only. Reports (from other daemons/main) are merged last and
// may override a probe (e.g. the real daemon error instead of a guess).
function snapshot (settings, ctx, reports) {
  const c = ctx || defaultContext();
  const s = settings || {};
  const sources = {};
  for (const [name, probe] of Object.entries(SOURCES)) {
    try {
      sources[name] = probe(c, s);
    } catch (e) {
      sources[name] = error(e && e.message ? e.message : String(e));
    }
  }
  for (const [name, r] of Object.entries(reports || {})) {
    if (!r || typeof r !== 'object') continue;
    sources[name] = { state: r.state || 'error', detail: String(r.detail || '') };
  }
  const states = Object.values(sources).map((r) => r.state);
  const okCount = states.filter((x) => x === 'ok').length;
  return {
    at: Date.now(),
    overall: okCount === states.length ? 'ok' : okCount ? 'partial' : 'unavailable',
    sources,
  };
}

/* ── daemon wiring ───────────────────────────────────────────────────────── */
let wc = null;
let current = null;      // last pushed snapshot
let reports = {};        // overlay entries from other daemons / main
let lastSettings = null;
let ipcReady = false;

const log = (...a) => console.log('[status]', ...a);

function pushState () {
  // the timestamp always changes: hash the payload without it
  const h = JSON.stringify(current && { ...current, at: 0 });
  if (h === pushState.lastHash) return;
  pushState.lastHash = h;
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:status-state', current);
  } catch (e) {
    log('send failed:', e.message);
  }
}
pushState.lastHash = '';

function refresh (settings) {
  lastSettings = settings || lastSettings || {};
  current = snapshot(lastSettings, defaultContext(), reports);
  pushState();
  return current;
}

// Other daemons (or main) report a real failure/availability for one source:
// report('mpris', 'error', 'player vanished'). 'ok' clears the overlay.
function report (name, state, detail) {
  if (typeof name !== 'string' || !name) return;
  if (state === 'ok') delete reports[name];
  else reports[name] = { state: state === 'unavailable' ? 'unavailable' : 'error', detail: String(detail || '') };
  if (lastSettings) refresh(lastSettings);
}

function get () {
  if (!current) refresh(lastSettings || {});
  return current;
}

function init (webContents) {
  wc = webContents;
  if (ipcReady) return;
  ipcReady = true;
  const { ipcMain } = require('electron');
  ipcMain.handle('shiru:status-get', (event) => {
    if (event.sender !== wc) return null;
    return get();
  });
  ipcMain.on('shiru:status-refresh', (event) => {
    if (event.sender !== wc) return;
    refresh();
  });
}

function configure (settings) {
  refresh(settings);
}

function stop () {
  wc = null;
  current = null;
  reports = {};
  lastSettings = null;
  pushState.lastHash = '';
}

module.exports = {
  SOURCE_NAMES,
  GROUP_SOURCES,
  init, configure, stop, get, refresh, report,
  _snapshot: snapshot,
  _sources: SOURCES,
};

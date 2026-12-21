// BlueZ Bluetooth feed for the Shiru island (Phase 4E-2c Part A).
//
// Reads the adapter + devices + per-device battery from the system bus
// ObjectManager, follows InterfacesAdded/Removed and PropertiesChanged, and
// pushes a short-key device list to the renderer. Connect/disconnect/adapter
// commands are forwarded from the renderer. BlueZ errors are logged, never fatal.
const dbus = require('dbus-next');
const { ipcMain } = require('electron');

const BLUEZ = 'org.bluez';
const OM_IFACE = 'org.freedesktop.DBus.ObjectManager';
const PROPS_IFACE = 'org.freedesktop.DBus.Properties';
const ADAPTER_IFACE = 'org.bluez.Adapter1';
const DEVICE_IFACE = 'org.bluez.Device1';
const BATTERY_IFACE = 'org.bluez.Battery1';

let wc = null;
let started = false;
let bus = null;
let omIface = null;
let adapterPath = null;
let adapterOn = false;
const devices = new Map();   // object path -> { addr, alias, icon, rssi, fw, connected, battery, since }
const tracked = new Map();   // object path -> { props, handler } for PropertiesChanged
let lastHash = '';
let lastState = null;
let refreshPromise = null;   // coalesce overlapping refreshes
let refreshAgain = false;

function log (...args) { console.log('[bluetooth]', ...args); }

const unwrap = (v) => {
  while (v && typeof v === 'object' && 'signature' in v && 'value' in v) v = v.value;
  return v;
};

function typeFromIcon (icon) {
  switch (icon) {
    case 'audio-headset': return 'headphones';
    case 'audio-headphones': return 'earbuds';
    case 'input-mouse': return 'mouse';
    case 'input-keyboard': return 'keyboard';
    case 'input-gaming': return 'gamepad';
    case 'audio-card':
    case 'audio-speakers': return 'speaker';
    default: return 'unknown';
  }
}

function pushState () {
  const list = [...devices.values()].map(d => ({
    id: d.addr,
    n: d.alias,
    t: typeFromIcon(d.icon),
    b: d.battery,
    l: -1, r: -1, c: -1,
    codec: '',
    fw: d.fw,
    rssi: d.rssi,
    since: d.since,
    mac: d.addr,
    connected: d.connected
  })).sort((a, b) => a.n.localeCompare(b.n));
  const state = { adapterOn, devices: list };
  const h = JSON.stringify(state);
  if (h === lastHash) return;
  lastHash = h;
  lastState = state;
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:bt-state', state);
  } catch (e) {
    log('send failed:', e.message);
  }
  log('pushed', list.length, 'device(s), adapter', adapterOn);
}

/* Drop every cached device + listener. Used when the adapter/BlueZ vanishes so
   the renderer clears instead of showing stale devices. */
function clearAll () {
  for (const path of [...tracked.keys()]) untrackPath(path);
  devices.clear();
  adapterPath = null;
  adapterOn = false;
}

function pushEmpty () {
  clearAll();
  pushState();
}

function untrackPath (path) {
  const t = tracked.get(path);
  if (!t) return;
  tracked.delete(path);
  try {
    /* Removing the last PropertiesChanged listener also drops dbus-next's
       match rule for this proxy. */
    if (t.props && t.handler) t.props.removeListener('PropertiesChanged', t.handler);
  } catch (e) {
    log('cannot untrack', path, '-', e.message);
  }
}

async function trackPath (path) {
  if (tracked.has(path)) return;
  try {
    const obj = await bus.getProxyObject(BLUEZ, path);
    /* The path may have disappeared while we were resolving the proxy. */
    if (path !== adapterPath && !devices.has(path)) return;
    const props = obj.getInterface(PROPS_IFACE);
    const handler = (iface) => {
      if (iface === DEVICE_IFACE || iface === BATTERY_IFACE || iface === ADAPTER_IFACE) {
        refresh().catch(e => log('refresh after signal failed:', e.message));
      }
    };
    props.on('PropertiesChanged', handler);
    tracked.set(path, { props, handler });
  } catch (e) {
    /* Never leave a failed path marked tracked. */
    tracked.delete(path);
    log('cannot track', path, '-', e.message);
  }
}

async function doRefresh () {
  if (!omIface || !bus) { pushEmpty(); return; }
  let mo;
  try {
    mo = await omIface.GetManagedObjects();
  } catch (e) {
    log('GetManagedObjects failed:', e.message);
    pushEmpty();
    return;
  }
  if (!mo || typeof mo !== 'object') { pushEmpty(); return; }

  let nextAdapterPath = null;
  let nextAdapterOn = false;
  for (const [path, ifaces] of Object.entries(mo)) {
    if (ifaces && ifaces[ADAPTER_IFACE]) {
      nextAdapterPath = path;
      nextAdapterOn = !!unwrap(ifaces[ADAPTER_IFACE].Powered);
      break;
    }
  }
  /* No adapter -> nothing can be connected: clear instead of keeping stale rows. */
  if (!nextAdapterPath) { pushEmpty(); return; }

  adapterPath = nextAdapterPath;
  adapterOn = nextAdapterOn;

  const seen = new Set();
  for (const [path, ifaces] of Object.entries(mo)) {
    if (!ifaces || !ifaces[DEVICE_IFACE]) continue;
    seen.add(path);
    const d = ifaces[DEVICE_IFACE];
    const prev = devices.get(path) || { connected: false, since: 0 };
    const connected = !!unwrap(d.Connected);
    devices.set(path, {
      addr: String(unwrap(d.Address) || ''),
      alias: String(unwrap(d.Alias) || unwrap(d.Name) || unwrap(d.Address) || ''),
      icon: String(unwrap(d.Icon) || ''),
      rssi: Number(unwrap(d.RSSI)) || 0,
      fw: String(unwrap(d.FirmwareRevision) || ''),
      connected,
      battery: ifaces[BATTERY_IFACE] ? (Number(unwrap(ifaces[BATTERY_IFACE].Percentage)) || 0) : 0,
      since: connected ? (prev.connected ? prev.since : Date.now()) : 0
    });
    trackPath(path);
  }
  for (const path of [...devices.keys()]) {
    if (!seen.has(path)) { devices.delete(path); untrackPath(path); }
  }
  trackPath(adapterPath);
  /* Drop listeners for paths that are no longer the adapter or a device. */
  for (const path of [...tracked.keys()]) {
    if (path !== adapterPath && !seen.has(path)) untrackPath(path);
  }
  pushState();
}

/* Coalesce overlapping refreshes: concurrent callers share one run, and a
   signal that arrives mid-run schedules at most one follow-up pass. */
function refresh () {
  if (refreshPromise) { refreshAgain = true; return refreshPromise; }
  refreshPromise = doRefresh()
    .catch(e => { log('refresh failed:', e.message); pushEmpty(); })
    .finally(() => {
      refreshPromise = null;
      if (refreshAgain) {
        refreshAgain = false;
        refresh().catch(e => log('refresh retry failed:', e.message));
      }
    });
  return refreshPromise;
}

async function setup () {
  try {
    bus = dbus.systemBus();
  } catch (e) {
    log('system bus unavailable:', e.message);
    pushEmpty();
    return;
  }
  bus.on('error', e => log('bus error:', e && e.message));

  let obj;
  try {
    obj = await bus.getProxyObject(BLUEZ, '/');
    omIface = obj.getInterface(OM_IFACE);
  } catch (e) {
    log('BlueZ unavailable:', e.message);
    omIface = null;
    pushEmpty();
    return;
  }

  omIface.on('InterfacesAdded', () => refresh().catch(e => log('refresh failed:', e.message)));
  omIface.on('InterfacesRemoved', () => refresh().catch(e => log('refresh failed:', e.message)));

  await refresh();
  log('ready; adapter', adapterPath, 'powered', adapterOn, '| devices', devices.size);
}

const findPath = (id) => {
  for (const [path, d] of devices) if (d.addr === id || path === id) return path;
  return null;
};

function init (webContents) {
  wc = webContents;
  if (started) {
    /* renderer reloaded: replay last state, or clear if we never got one */
    if (lastState) {
      try {
        if (wc && !wc.isDestroyed()) wc.send('shiru:bt-state', lastState);
      } catch (e) { log('send failed:', e.message); }
    } else {
      pushEmpty();
    }
    return;
  }
  started = true;

  ipcMain.on('shiru:bt-command', async (event, msg) => {
    if (event.sender !== wc) return;
    const { cmd, id, value } = msg || {};
    try {
      if (!bus) return log('command ignored, bus not ready:', cmd);
      if (cmd === 'connect' || cmd === 'disconnect') {
        const path = findPath(id);
        if (!path) return log('unknown device', id);
        const obj = await bus.getProxyObject(BLUEZ, path);
        const dev = obj.getInterface(DEVICE_IFACE);
        await (cmd === 'connect' ? dev.Connect() : dev.Disconnect());
        log(cmd, id, 'ok');
      } else if (cmd === 'adapter' && adapterPath) {
        const obj = await bus.getProxyObject(BLUEZ, adapterPath);
        const props = obj.getInterface(PROPS_IFACE);
        await props.Set(ADAPTER_IFACE, 'Powered', new dbus.Variant('b', !!value));
        log('adapter powered ->', !!value);
      }
    } catch (e) {
      log('command failed', cmd, '-', e.message);
    }
  });

  setup().catch(e => {
    log('setup failed:', e.message);
    pushEmpty();
  });
}

/* Shutdown cleanup (idempotent): untrack every device/adapter listener and
   close the system bus. */
function stop () {
  for (const path of [...tracked.keys()]) untrackPath(path);
  try {
    if (omIface) omIface.removeAllListeners();
  } catch (e) {
    log('stop failed:', e.message);
  }
  try {
    if (bus && typeof bus.disconnect === 'function') bus.disconnect();
  } catch (e) {
    log('stop failed:', e.message);
  }
  bus = null;
  omIface = null;
  devices.clear();
  adapterPath = null;
  adapterOn = false;
}

module.exports = { init, stop };

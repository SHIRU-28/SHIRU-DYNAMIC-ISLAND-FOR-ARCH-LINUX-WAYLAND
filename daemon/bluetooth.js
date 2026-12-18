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
const tracked = new Set();   // object paths already subscribed to PropertiesChanged
let lastHash = '';
let lastState = null;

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
  if (wc && !wc.isDestroyed()) wc.send('shiru:bt-state', state);
  log('pushed', list.length, 'device(s), adapter', adapterOn);
}

async function trackPath (path) {
  if (tracked.has(path)) return;
  tracked.add(path);
  try {
    const obj = await bus.getProxyObject(BLUEZ, path);
    const props = obj.getInterface(PROPS_IFACE);
    props.on('PropertiesChanged', (iface) => {
      if (iface === DEVICE_IFACE || iface === BATTERY_IFACE || iface === ADAPTER_IFACE) {
        refresh().catch(e => log('refresh after signal failed:', e.message));
      }
    });
  } catch (e) {
    log('cannot track', path, '-', e.message);
  }
}

async function refresh () {
  if (!omIface) return;
  const mo = await omIface.GetManagedObjects();
  const seen = new Set();
  adapterPath = null;
  adapterOn = false;
  for (const [path, ifaces] of Object.entries(mo)) {
    if (ifaces[ADAPTER_IFACE]) {
      adapterPath = path;
      adapterOn = !!unwrap(ifaces[ADAPTER_IFACE].Powered);
      trackPath(path);
    }
    if (!ifaces[DEVICE_IFACE]) continue;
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
    if (!seen.has(path)) { devices.delete(path); tracked.delete(path); }
  }
  pushState();
}

async function setup () {
  bus = dbus.systemBus();
  bus.on('error', e => log('bus error:', e.message));

  const obj = await bus.getProxyObject(BLUEZ, '/');
  omIface = obj.getInterface(OM_IFACE);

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
    if (lastState && wc && !wc.isDestroyed()) wc.send('shiru:bt-state', lastState);
    return;
  }
  started = true;

  ipcMain.on('shiru:bt-command', async (event, msg) => {
    if (event.sender !== wc) return;
    const { cmd, id, value } = msg || {};
    try {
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

  setup().catch(e => log('setup failed:', e.message));
}

module.exports = { init };

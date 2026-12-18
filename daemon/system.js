// System feed for the Shiru island (Phase 4E-2c Part B, revised in 4F).
//
// Battery: UPower on the system bus (no battery on this machine -> hasBattery
// false), pushed from PropertiesChanged with a slow fallback poll.
// Wi-Fi/VPN: NetworkManager D-Bus signals trigger an immediate nmcli query
// (plus a 30s fallback poll), instead of polling every few seconds.
// Audio/volume is intentionally not part of the island any more.
const dbus = require('dbus-next');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileP = promisify(execFile);
const ENV = { ...process.env, LC_ALL: 'C' };
const NM_NAME = 'org.freedesktop.NetworkManager';
const NM_PATH = '/org/freedesktop/NetworkManager';

const state = {
  hasBattery: false,
  batteryPercentage: 0,
  charging: false,
  wifiConnected: false,
  wifiSsid: '',
  wifiSignal: 0,
  vpnConnected: false,
  vpnName: ''
};

let wc = null;
let started = false;
let lastHash = '';
let bus = null;
let upower = null;
let batteryPath = null;
let tickCount = 0;
let nmDebounce = 0;
const loggedOnce = new Set();

function log (...args) { console.log('[system]', ...args); }
function logOnce (key, ...args) { if (loggedOnce.has(key)) return; loggedOnce.add(key); log(...args); }

function pushState () {
  const h = JSON.stringify(state);
  if (h === lastHash) return;
  lastHash = h;
  if (wc && !wc.isDestroyed()) wc.send('shiru:sys-state', { ...state });
}

/* ── UPower battery ──────────────────────────────────────────────────────── */
async function readBattery () {
  if (!upower) return;
  if (!batteryPath) {
    state.hasBattery = false;
    state.batteryPercentage = 0;
    state.charging = false;
    return;
  }
  try {
    const obj = await bus.getProxyObject('org.freedesktop.UPower', batteryPath);
    const dev = obj.getInterface('org.freedesktop.UPower.Device');
    const pct = Number(await dev.Percentage);
    const st = Number(await dev.State);
    state.hasBattery = true;
    state.batteryPercentage = Number.isFinite(pct) ? pct : 0;
    state.charging = st === 1 || st === 4;   // charging or fully charged
  } catch (e) {
    logOnce('battery-read', 'battery read failed:', e.message);
  }
}

async function setupUPower () {
  const obj = await bus.getProxyObject('org.freedesktop.UPower', '/org/freedesktop/UPower');
  upower = obj.getInterface('org.freedesktop.UPower');

  async function enumerate () {
    batteryPath = null;
    try {
      const paths = await upower.EnumerateDevices();
      for (const p of paths) {
        const o = await bus.getProxyObject('org.freedesktop.UPower', p);
        const dev = o.getInterface('org.freedesktop.UPower.Device');
        const type = Number(await dev.Type);
        const supply = !!(await dev.PowerSupply);
        if (type === 2 && supply) {   // Type 2 = Battery, and it is a real power supply
          batteryPath = p;
          const props = o.getInterface('org.freedesktop.DBus.Properties');
          props.on('PropertiesChanged', (iface) => {
            if (iface === 'org.freedesktop.UPower.Device') {
              readBattery().then(pushState).catch(() => {});
            }
          });
          break;
        }
      }
    } catch (e) {
      logOnce('enumerate', 'UPower enumerate failed:', e.message);
    }
    await readBattery();
    log('battery:', batteryPath ? `${batteryPath} (${state.batteryPercentage}%, charging ${state.charging})` : 'none (AC only)');
    pushState();
  }

  upower.on('DeviceAdded', () => enumerate().catch(() => {}));
  upower.on('DeviceRemoved', () => enumerate().catch(() => {}));
  await enumerate();
}

/* ── nmcli Wi-Fi / VPN (queried on NetworkManager signals) ──────────────── */
async function readNetwork () {
  try {
    const [{ stdout: wifi }, { stdout: conns }] = await Promise.all([
      execFileP('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL', 'device', 'wifi', 'list', '--rescan', 'no'], { env: ENV }),
      execFileP('nmcli', ['-t', '-f', 'TYPE,STATE,NAME', 'connection', 'show', '--active'], { env: ENV })
    ]);
    const active = wifi.split('\n').find(l => l.startsWith('*:'));
    if (active) {
      const parts = active.split(':');
      parts.shift();                 // IN-USE marker
      const signal = parts.pop();     // last field is SIGNAL
      state.wifiConnected = true;
      state.wifiSsid = parts.join(':');   // SSIDs may contain ':'
      state.wifiSignal = Number(signal) || 0;
    } else {
      state.wifiConnected = false;
      state.wifiSsid = '';
      state.wifiSignal = 0;
    }
    let vpn = null;
    for (const l of conns.split('\n')) {
      const [type] = l.split(':');
      if (type === 'vpn' || type === 'wireguard') {
        const rest = l.split(':').slice(2);
        vpn = rest.join(':') || l.split(':')[1];
      }
    }
    state.vpnConnected = !!vpn;
    state.vpnName = vpn || '';
  } catch (e) {
    logOnce('nmcli', 'nmcli failed:', e.message);
  }
}

function scheduleNetwork (reason) {
  clearTimeout(nmDebounce);
  nmDebounce = setTimeout(() => {
    const t0 = Date.now();
    readNetwork().then(() => {
      pushState();
      log('network updated from', reason, 'in', Date.now() - t0, 'ms');
    }).catch(() => {});
  }, 100);
}

async function setupNetwork () {
  try {
    const nmObj = await bus.getProxyObject(NM_NAME, NM_PATH);
    const props = nmObj.getInterface('org.freedesktop.DBus.Properties');
    props.on('PropertiesChanged', (iface) => {
      if (iface === NM_NAME || iface.startsWith('org.freedesktop.NetworkManager')) scheduleNetwork('NM ' + iface.split('.').pop() + ' signal');
    });
    log('NetworkManager signals wired');
  } catch (e) {
    logOnce('nm', 'NetworkManager D-Bus unavailable - falling back to polling:', e.message);
  }
}

async function tick () {
  tickCount++;
  if (tickCount % 15 === 0) await readNetwork();        // 30s fallback (signals are the fast path)
  if (tickCount % 8 === 0) await readBattery();         // 16s fallback (PropertiesChanged is immediate)
  pushState();
}

function init (webContents) {
  wc = webContents;
  if (started) {
    lastHash = '';
    pushState();
    return;
  }
  started = true;

  bus = dbus.systemBus();
  bus.on('error', e => logOnce('bus', 'system bus error:', e.message));

  setupUPower().catch(e => logOnce('upower', 'UPower setup failed:', e.message));
  setupNetwork().catch(() => {});
  readNetwork().then(pushState).catch(() => {});

  const t = setInterval(() => { tick().catch(() => {}); }, 2000);
  if (t.unref) t.unref();
  tick().catch(() => {});
}

module.exports = { init };

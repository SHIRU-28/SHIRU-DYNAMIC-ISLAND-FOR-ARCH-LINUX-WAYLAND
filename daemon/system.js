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
  etaSec: 0, // seconds until empty (or full while charging); 0 = unknown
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
let batteryProps = null;     // Properties proxy for the current battery
let batteryHandler = null;   // its PropertiesChanged listener (removed on re-enumerate)
let tickCount = 0;
let nmDebounce = 0;
let tickTimer = null;       // 2s fallback poll (cleared on shutdown)
let nmProps = null;         // NetworkManager Properties proxy (cleared on shutdown)
let ticking = false;
let enumerating = false;
const loggedOnce = new Set();

function log (...args) { console.log('[system]', ...args); }
function logOnce (key, ...args) { if (loggedOnce.has(key)) return; loggedOnce.add(key); log(...args); }

function pushState () {
  const h = JSON.stringify(state);
  if (h === lastHash) return;
  lastHash = h;
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:sys-state', { ...state });
  } catch (e) {
    log('send failed:', e.message);
  }
}

function clearBattery () {
  state.hasBattery = false;
  state.batteryPercentage = 0;
  state.etaSec = 0;
  state.charging = false;
}

function clearNetwork () {
  state.wifiConnected = false;
  state.wifiSsid = '';
  state.wifiSignal = 0;
  state.vpnConnected = false;
  state.vpnName = '';
}

/* ── UPower battery ──────────────────────────────────────────────────────── */
function removeBatteryListener () {
  if (batteryProps && batteryHandler) {
    try { batteryProps.removeListener('PropertiesChanged', batteryHandler); } catch (e) {}
  }
  batteryProps = null;
  batteryHandler = null;
}

async function readBattery () {
  if (!upower || !bus) { clearBattery(); return; }
  if (!batteryPath) {
    clearBattery();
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
    /* UPower's own estimate instead of a percentage heuristic */
    const eta = Number(state.charging ? await dev.TimeToFull : await dev.TimeToEmpty);
    state.etaSec = Number.isFinite(eta) && eta > 0 ? Math.round(eta) : 0;
  } catch (e) {
    logOnce('battery-read', 'battery read failed:', e.message);
    /* Source may be gone: clear fields, keep the path so the next tick retries. */
    clearBattery();
  }
}

async function enumerateBattery () {
  if (!upower || !bus || enumerating) return;
  enumerating = true;
  try {
    removeBatteryListener();
    batteryPath = null;
    const paths = await upower.EnumerateDevices();
    for (const p of paths || []) {
      try {
        const o = await bus.getProxyObject('org.freedesktop.UPower', p);
        const dev = o.getInterface('org.freedesktop.UPower.Device');
        const type = Number(await dev.Type);
        const supply = !!(await dev.PowerSupply);
        if (type === 2 && supply) {   // Type 2 = Battery, and it is a real power supply
          batteryPath = p;
          const props = o.getInterface('org.freedesktop.DBus.Properties');
          batteryHandler = (iface) => {
            if (iface === 'org.freedesktop.UPower.Device') {
              readBattery().then(pushState).catch(() => {});
            }
          };
          props.on('PropertiesChanged', batteryHandler);
          batteryProps = props;
          break;
        }
      } catch (e) {
        logOnce('enum-dev', 'battery device read failed:', e.message);
      }
    }
  } catch (e) {
    logOnce('enumerate', 'UPower enumerate failed:', e.message);
    batteryPath = null;
  } finally {
    enumerating = false;
  }
  await readBattery();
  log('battery:', batteryPath ? `${batteryPath} (${state.batteryPercentage}%, charging ${state.charging})` : 'none (AC only)');
  pushState();
}

async function setupUPower () {
  if (!bus) { clearBattery(); pushState(); return; }
  const obj = await bus.getProxyObject('org.freedesktop.UPower', '/org/freedesktop/UPower');
  upower = obj.getInterface('org.freedesktop.UPower');

  try {
    upower.on('DeviceAdded', () => enumerateBattery().catch(e => logOnce('enum', 'enumerate failed:', e.message)));
    upower.on('DeviceRemoved', () => enumerateBattery().catch(e => logOnce('enum', 'enumerate failed:', e.message)));
  } catch (e) {
    logOnce('upower-signals', 'cannot watch UPower devices:', e.message);
  }
  await enumerateBattery();
}

/* ── nmcli Wi-Fi / VPN (queried on NetworkManager signals) ──────────────── */
async function readNetwork () {
  try {
    const [{ stdout: wifi }, { stdout: conns }] = await Promise.all([
      execFileP('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL', 'device', 'wifi', 'list', '--rescan', 'no'], { env: ENV, timeout: 5000, killSignal: 'SIGKILL' }),
      execFileP('nmcli', ['-t', '-f', 'TYPE,STATE,NAME', 'connection', 'show', '--active'], { env: ENV, timeout: 5000, killSignal: 'SIGKILL' })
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
    /* Source unavailable: clear instead of leaving stale Wi-Fi/VPN state. */
    clearNetwork();
  }
}

function scheduleNetwork (reason) {
  clearTimeout(nmDebounce);
  nmDebounce = setTimeout(() => {
    try {
      const t0 = Date.now();
      readNetwork().then(() => {
        pushState();
        log('network updated from', reason, 'in', Date.now() - t0, 'ms');
      }).catch(e => log('network update failed:', e && e.message));
    } catch (e) {
      log('scheduled network update failed:', e.message);
    }
  }, 100);
}

async function setupNetwork () {
  try {
    if (!bus) return;
    const nmObj = await bus.getProxyObject(NM_NAME, NM_PATH);
    const props = nmObj.getInterface('org.freedesktop.DBus.Properties');
    nmProps = props;
    props.on('PropertiesChanged', (iface) => {
      try {
        if (typeof iface !== 'string') return;
        if (iface === NM_NAME || iface.startsWith('org.freedesktop.NetworkManager')) scheduleNetwork('NM ' + iface.split('.').pop() + ' signal');
      } catch (e) {
        logOnce('nm-signal', 'NetworkManager signal failed:', e.message);
      }
    });
    log('NetworkManager signals wired');
  } catch (e) {
    logOnce('nm', 'NetworkManager D-Bus unavailable - falling back to polling:', e.message);
  }
}

async function tick () {
  if (ticking) return;
  ticking = true;
  try {
    tickCount++;
    if (tickCount % 15 === 0) await readNetwork();        // 30s fallback (signals are the fast path)
    if (tickCount % 8 === 0) {
      if (upower && !batteryPath) await enumerateBattery(); // best-effort retry after a missing/failed source
      else await readBattery();                             // 16s fallback (PropertiesChanged is immediate)
    }
    pushState();
  } catch (e) {
    logOnce('tick', 'tick failed:', e && e.message);
  } finally {
    ticking = false;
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

  try {
    bus = dbus.systemBus();
  } catch (e) {
    logOnce('bus', 'system bus unavailable:', e.message);
    pushState();   // defaults: no battery, no wifi/vpn
    return;
  }
  bus.on('error', e => logOnce('bus', 'system bus error:', e && e.message));

  setupUPower().catch(e => {
    logOnce('upower', 'UPower setup failed:', e.message);
    clearBattery();
    pushState();
  });
  setupNetwork().catch(e => logOnce('nm', 'NetworkManager setup failed:', e && e.message));
  readNetwork().then(pushState).catch(e => {
    logOnce('nmcli', 'initial nmcli failed:', e && e.message);
    clearNetwork();
    pushState();
  });

  tickTimer = setInterval(() => { tick().catch(e => logOnce('tick', 'tick failed:', e && e.message)); }, 2000);
  if (tickTimer.unref) tickTimer.unref();
  tick().catch(e => logOnce('tick', 'tick failed:', e && e.message));
}

/* Shutdown cleanup (idempotent): stop the poll + debounce, drop every bus
   listener we own and close the system bus. In-flight nmcli children are
   bounded by their 5s timeout and die with the app. */
function stop () {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  clearTimeout(nmDebounce);
  nmDebounce = 0;
  removeBatteryListener();
  try { if (upower) upower.removeAllListeners(); } catch (e) {}
  try { if (nmProps) nmProps.removeAllListeners(); } catch (e) {}
  try {
    if (bus && typeof bus.disconnect === 'function') bus.disconnect();
  } catch (e) {
    log('stop failed:', e.message);
  }
  bus = null;
  upower = null;
  nmProps = null;
}

module.exports = { init, stop };

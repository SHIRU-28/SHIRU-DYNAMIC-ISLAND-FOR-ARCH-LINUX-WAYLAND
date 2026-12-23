// Screen lock state for the Shiru island (Phase 4E-2d Part D).
//
// Reads logind's LockedHint for this session and pushes { locked } whenever it
// changes, so the renderer can hide the island while the screen is locked.
const dbus = require('dbus-next');

let wc = null;
let started = false;
let bus = null;
let sess = null;    // login1 Session proxy (cleared on shutdown)
let props = null;   // its Properties proxy (cleared on shutdown)
let lastLocked = null;
let lastSent = null;
const listeners = new Set();

function log (...args) { console.log('[lock]', ...args); }

const unwrap = (v) => {
  while (v && typeof v === 'object' && 'signature' in v && 'value' in v) v = v.value;
  return v;
};

function push (locked) {
  try {
    locked = !!locked;
    if (locked === lastLocked) return;
    lastLocked = locked;
    lastSent = locked;
    if (wc && !wc.isDestroyed()) wc.send('shiru:lock-state', { locked });
    for (const fn of listeners) {
      try { fn(locked); } catch (e) { log('listener failed:', e.message); }
    }
    log('locked:', locked);
  } catch (e) {
    log('push failed:', e.message);
  }
}

async function setup () {
  try {
    bus = dbus.systemBus();
  } catch (e) {
    log('cannot create system bus:', e.message);
    return;
  }
  bus.on('error', e => log('bus error:', (e && e.message) || e));

  const mgrObj = await bus.getProxyObject('org.freedesktop.login1', '/org/freedesktop/login1');
  const mgr = mgrObj.getInterface('org.freedesktop.login1.Manager');
  /* GetSessionByPID fails when logind cannot read the caller's /proc entries
     (sandboxed namespaces); fall back to the session id from the environment. */
  let sessionPath = null;
  try {
    sessionPath = String(await mgr.GetSessionByPID(process.pid));
  } catch (e) {
    const sid = process.env.XDG_SESSION_ID;
    log('GetSessionByPID failed (' + e.message + '), using XDG_SESSION_ID=' + sid);
    if (sid) {
      try {
        sessionPath = String(await mgr.GetSession(sid));
      } catch (e2) {
        log('GetSession failed:', e2.message);
      }
    }
  }
  if (!sessionPath) { log('no login session found'); return; }
  log('session:', sessionPath);

  const sObj = await bus.getProxyObject('org.freedesktop.login1', sessionPath);
  sess = sObj.getInterface('org.freedesktop.login1.Session');
  props = sObj.getInterface('org.freedesktop.DBus.Properties');

  props.on('PropertiesChanged', (iface, changed) => {
    try {
      if (iface !== 'org.freedesktop.login1.Session') return;
      if (changed && changed.LockedHint !== undefined) push(unwrap(changed.LockedHint));
    } catch (e) {
      log('PropertiesChanged failed:', e.message);
    }
  });
  /* Lock/Unlock signals are hints only - re-read the authoritative LockedHint
     (kscreenlocker can emit an Unlock while the session is still locked). */
  const reread = async () => {
    try {
      push(unwrap(await props.Get('org.freedesktop.login1.Session', 'LockedHint')));
    } catch (e) {
      log('LockedHint read failed:', e.message);
    }
  };
  const onSignal = () => { reread().catch(e => log('reread failed:', e && e.message)); };
  try { sess.on('Lock', onSignal); } catch (e) { log('Lock listen failed:', e.message); }
  try { sess.on('Unlock', onSignal); } catch (e) { log('Unlock listen failed:', e.message); }

  await reread();
}

function init (webContents) {
  wc = webContents;
  if (started) {
    if (lastSent !== null) {
      const locked = lastSent;
      lastLocked = null;
      push(locked);
    }
    return;
  }
  started = true;
  setup().catch(e => log('setup failed:', (e && e.message) || e));
}

function onChange (fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  // Replay the last known state so late subscribers don't miss it.
  if (lastSent !== null) {
    try { fn(lastSent); } catch (e) { log('listener failed:', e.message); }
  }
  return () => listeners.delete(fn);
}

/* Shutdown cleanup (idempotent): drop session/properties listeners and close
   the system bus. */
function stop () {
  try { if (props) props.removeAllListeners('PropertiesChanged'); } catch (e) {}
  try { if (sess) sess.removeAllListeners(); } catch (e) {}
  try {
    if (bus && typeof bus.disconnect === 'function') bus.disconnect();
  } catch (e) {
    log('stop failed:', e.message);
  }
  bus = null;
  sess = null;
  props = null;
  listeners.clear();
}

module.exports = { init, stop, onChange };

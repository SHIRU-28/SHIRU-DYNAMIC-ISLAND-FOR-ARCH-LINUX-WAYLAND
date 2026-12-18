// Screen lock state for the Shiru island (Phase 4E-2d Part D).
//
// Reads logind's LockedHint for this session and pushes { locked } whenever it
// changes, so the renderer can hide the island while the screen is locked.
const dbus = require('dbus-next');

let wc = null;
let started = false;
let bus = null;
let lastLocked = null;
let lastSent = null;

function log (...args) { console.log('[lock]', ...args); }

const unwrap = (v) => {
  while (v && typeof v === 'object' && 'signature' in v && 'value' in v) v = v.value;
  return v;
};

function push (locked) {
  locked = !!locked;
  if (locked === lastLocked) return;
  lastLocked = locked;
  lastSent = locked;
  if (wc && !wc.isDestroyed()) wc.send('shiru:lock-state', { locked });
  log('locked:', locked);
}

async function setup () {
  bus = dbus.systemBus();
  bus.on('error', e => log('bus error:', e.message));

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
    if (sid) sessionPath = String(await mgr.GetSession(sid));
  }
  if (!sessionPath) throw new Error('no login session found');
  log('session:', sessionPath);

  const sObj = await bus.getProxyObject('org.freedesktop.login1', sessionPath);
  const sess = sObj.getInterface('org.freedesktop.login1.Session');
  const props = sObj.getInterface('org.freedesktop.DBus.Properties');

  props.on('PropertiesChanged', (iface, changed) => {
    if (iface !== 'org.freedesktop.login1.Session') return;
    if (changed.LockedHint !== undefined) push(unwrap(changed.LockedHint));
  });
  /* Lock/Unlock signals are hints only - re-read the authoritative LockedHint
     (kscreenlocker can emit an Unlock while the session is still locked). */
  const reread = async () => {
    try { push(unwrap(await props.Get('org.freedesktop.login1.Session', 'LockedHint'))); } catch (e) {}
  };
  try { sess.on('Lock', reread); } catch (e) {}
  try { sess.on('Unlock', reread); } catch (e) {}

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
  setup().catch(e => log('setup failed:', e.message));
}

module.exports = { init };

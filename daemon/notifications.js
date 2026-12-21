// org.freedesktop.Notifications server for the Shiru island (Phase 4E-2a).
//
// Claims the well-known notification name when it is free (Plasma owns it by
// default), forwards incoming notifications to the renderer over IPC, and
// relays renderer dismiss/action commands back onto the bus as the spec
// requires (ActionInvoked followed by NotificationClosed).
//
// Ownership is never forced: if another process owns the name we log it and
// wait for NameOwnerChanged to retry when it is released.
const dbus = require('dbus-next');
const { ipcMain } = require('electron');

const { Interface } = dbus.interface;

const NAME = 'org.freedesktop.Notifications';
const PATH = '/org/freedesktop/Notifications';
const IFACE = 'org.freedesktop.Notifications';

let wc = null;          // target webContents; updated when the renderer reloads
let started = false;    // ipc handlers + bus setup happen once
let bus = null;
let iface = null;
let exported = false;

const notifications = new Map();   // dbusId -> { app, title, body, u, actions, hasDefaultAction }
let nextId = 1;

function send (channel, payload) {
  try {
    if (wc && !wc.isDestroyed()) wc.send(channel, payload);
  } catch (e) {
    log('send failed:', e.message);
  }
}

function log (...args) { console.log('[notifications]', ...args); }

/* hints values are Variants; unwrap defensively (some senders nest them) */
function urgencyOf (hints) {
  let raw = hints && hints.urgency;
  while (raw && typeof raw === 'object' && 'value' in raw) raw = raw.value;
  if (typeof raw !== 'number') return 'normal';
  return raw === 0 ? 'low' : raw === 2 ? 'critical' : 'normal';
}

class NotificationsInterface extends Interface {
  constructor () {
    super(IFACE);
  }

  Notify (app_name, replaces_id, app_icon, summary, body, actions, hints, expire_timeout) {
    try {
      let id = Number(replaces_id) || 0;
      if (!(id > 0 && notifications.has(id))) id = nextId++;
      const acts = [];
      let hasDefaultAction = false;
      for (let i = 0; i + 1 < (actions || []).length; i += 2) {
        const key = String(actions[i]);
        const label = String(actions[i + 1]);
        if (key === 'default') hasDefaultAction = true;
        else acts.push({ id: key, label });
      }
      const n = {
        app: String(app_name || ''),
        title: String(summary || ''),
        body: String(body || ''),
        u: urgencyOf(hints),
        actions: acts,
        hasDefaultAction
      };
      notifications.set(id, n);
      send('shiru:notify', { dbusId: id, ...n });
      log('Notify', JSON.stringify({ id, app: n.app, title: n.title, u: n.u, actions: acts.length, hasDefaultAction }));
      return id;
    } catch (e) {
      log('Notify failed:', e.message);
      return 0;
    }
  }

  CloseNotification (id) {
    try {
      id = Number(id);
      notifications.delete(id);
      this.NotificationClosed(id, 3);
      send('shiru:notify-close', { dbusId: id, reason: 3 });
      log('CloseNotification', id);
    } catch (e) {
      log('CloseNotification failed:', e.message);
    }
  }

  GetCapabilities () {
    try {
      return ['body', 'body-markup', 'actions', 'persistence'];
    } catch (e) {
      log('GetCapabilities failed:', e.message);
      return [];
    }
  }

  GetServerInformation () {
    try {
      return ['Shiru Island', 'shiru', '0.1.0', '1.2'];
    } catch (e) {
      log('GetServerInformation failed:', e.message);
      return ['Shiru Island', 'shiru', '0.1.0', '1.2'];
    }
  }

  NotificationClosed (id, reason) {
    try {
      return [Number(id) || 0, Number(reason) || 0];
    } catch (e) {
      log('NotificationClosed failed:', e.message);
      return [0, 0];
    }
  }

  ActionInvoked (id, action) {
    try {
      return [Number(id) || 0, String(action || '')];
    } catch (e) {
      log('ActionInvoked failed:', e.message);
      return [0, ''];
    }
  }
}
NotificationsInterface.configureMembers({
  methods: {
    Notify: { inSignature: 'susssasa{sv}i', outSignature: 'u' },
    CloseNotification: { inSignature: 'u', outSignature: '' },
    GetCapabilities: { inSignature: '', outSignature: 'as' },
    GetServerInformation: { inSignature: '', outSignature: 'ssss' }
  },
  signals: {
    NotificationClosed: { signature: 'uu' },
    ActionInvoked: { signature: 'us' }
  }
});

function exportOnce () {
  if (exported) return;
  try {
    bus.export(PATH, iface);
    exported = true;
    log('exported', PATH);
  } catch (e) {
    log('export failed:', e.message);
  }
}

let dbusIface = null;
async function claimName () {
  if (!bus || !iface || !dbusIface) return;
  try {
    let owner = null;
    try { owner = await dbusIface.GetNameOwner(NAME); } catch (e) { owner = null; }
    log('claimName', JSON.stringify({ owner, ours: bus.name, exported }));
    /* Already ours (e.g. the bus granted a queued request when the previous
       owner released) - just export. */
    if (owner && owner === bus.name) {
      exportOnce();
      log('claimed', NAME);
      return;
    }
    /* Export the object BEFORE taking the name: otherwise clients that react
       to the name change (plasmashell queries GetServerInformation) can hit
       the object while it does not exist yet. */
    exportOnce();
    const ret = await bus.requestName(NAME, 0);
    if (ret === dbus.RequestNameReply.PRIMARY_OWNER) {
      log('claimed', NAME);
    } else if (ret === dbus.RequestNameReply.EXISTS || ret === dbus.RequestNameReply.IN_QUEUE) {
      log(`${NAME} is owned by ${owner || 'another process'} (requestName=${ret}) - will retry on release`);
    } else {
      log('requestName returned', ret);
    }
  } catch (e) {
    log('requestName failed:', e.message);
  }
}

async function setup () {
  try {
    bus = dbus.sessionBus();
  } catch (e) {
    log('cannot create session bus:', e.message);
    return;
  }
  log('bus unique name', bus.name || '(pending)');
  iface = new NotificationsInterface();
  bus.on('error', e => log('bus error:', (e && e.message) || e));

  const dobj = await bus.getProxyObject('org.freedesktop.DBus', '/org/freedesktop/DBus');
  dbusIface = dobj.getInterface('org.freedesktop.DBus');

  dbusIface.on('NameOwnerChanged', (name, oldOwner, newOwner) => {
    try {
      if (name !== NAME) return;
      log('NameOwnerChanged', JSON.stringify({ oldOwner, newOwner }));
      if (newOwner === '' || newOwner === bus.name) {
        claimName().catch(e => log('claimName failed:', (e && e.message) || e));
      }
    } catch (e) {
      log('NameOwnerChanged failed:', e.message);
    }
  });

  try {
    const owner = await dbusIface.GetNameOwner(NAME);
    log('current owner of', NAME, 'is', owner);
  } catch (e) {
    log('no current owner of', NAME);
  }
  await claimName();
}

function init (webContents) {
  wc = webContents;
  if (started) return;
  started = true;

  ipcMain.on('shiru:notify-dismiss', (event, dbusId) => {
    try {
      if (event.sender !== wc || !iface) return;
      const id = Number(dbusId);
      notifications.delete(id);
      iface.NotificationClosed(id, 2);
      send('shiru:notify-close', { dbusId: id, reason: 2 });
      log('dismissed', id);
    } catch (e) {
      log('dismiss failed:', e.message);
    }
  });

  ipcMain.on('shiru:notify-action', (event, payload) => {
    try {
      if (event.sender !== wc || !iface) return;
      const id = Number(payload && payload.dbusId);
      const actionId = String((payload && payload.actionId) || '');
      iface.ActionInvoked(id, actionId);
      notifications.delete(id);
      iface.NotificationClosed(id, 2);
      send('shiru:notify-close', { dbusId: id, reason: 2 });
      log('action', actionId, 'on', id);
    } catch (e) {
      log('action failed:', e.message);
    }
  });

  ipcMain.on('shiru:notify-clear-all', (event) => {
    try {
      if (event.sender !== wc || !iface) return;
      for (const id of notifications.keys()) iface.NotificationClosed(id, 2);
      log('cleared', notifications.size, 'notification(s)');
      notifications.clear();
    } catch (e) {
      log('clear-all failed:', e.message);
    }
  });

  setup().catch(e => log('setup failed:', (e && e.message) || e));
}

/* Shutdown cleanup (idempotent): drop the NameOwnerChanged subscription and
   close the session bus. ipcMain handlers live for the process lifetime. */
function stop () {
  if (!bus && !dbusIface) return;
  try {
    if (dbusIface) dbusIface.removeAllListeners('NameOwnerChanged');
  } catch (e) {
    log('stop failed:', e.message);
  }
  try {
    if (bus && typeof bus.disconnect === 'function') bus.disconnect();
  } catch (e) {
    log('stop failed:', e.message);
  }
  bus = null;
  iface = null;
  dbusIface = null;
  exported = false;
  notifications.clear();
}

module.exports = { init, stop };

// MPRIS media tracker for the Shiru island (Phase 4E-2b).
//
// Tracks org.mpris.MediaPlayer2.* players on the session bus, picks the
// active one (prefer Playing, else most recently changed), and pushes a small
// state object to the renderer. Transport commands from the renderer are
// forwarded to the active player. No player -> empty state (the island shows
// no media pill).
const dbus = require('dbus-next');
const { ipcMain } = require('electron');

const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYER_PATH = '/org/mpris/MediaPlayer2';
const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const PROPS_IFACE = 'org.freedesktop.DBus.Properties';

/* Some players (notably Brave) answer Introspect with an empty <node></node>,
   which leaves the proxy object without interfaces and makes getInterface()
   throw "interface not found in proxy object". Pass the minimal introspection
   XML for the members we use instead; dbus-next still resolves the name owner
   when XML is provided. */
const PLAYER_XML = `<!DOCTYPE node PUBLIC "-//freedesktop//DTD D-BUS Object Introspection 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">
<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Play"/>
    <method name="Pause"/>
    <method name="Next"/>
    <method name="Previous"/>
    <method name="Stop"/>
    <method name="SetPosition">
      <arg name="TrackId" type="o" direction="in"/>
      <arg name="Position" type="x" direction="in"/>
    </method>
    <signal name="Seeked">
      <arg name="Position" type="x"/>
    </signal>
  </interface>
  <interface name="org.freedesktop.DBus.Properties">
    <method name="Get">
      <arg name="interface_name" type="s" direction="in"/>
      <arg name="property_name" type="s" direction="in"/>
      <arg name="value" type="v" direction="out"/>
    </method>
    <method name="GetAll">
      <arg name="interface_name" type="s" direction="in"/>
      <arg name="props" type="a{sv}" direction="out"/>
    </method>
    <method name="Set">
      <arg name="interface_name" type="s" direction="in"/>
      <arg name="property_name" type="s" direction="in"/>
      <arg name="value" type="v" direction="in"/>
    </method>
    <signal name="PropertiesChanged">
      <arg name="interface_name" type="s"/>
      <arg name="changed_properties" type="a{sv}"/>
      <arg name="invalidated_properties" type="as"/>
    </signal>
  </interface>
</node>`;

let wc = null;
let started = false;
let bus = null;
const players = new Map();    // bus name -> player record
const pending = new Set();    // names whose proxy setup is in flight
const cancelled = new Set();  // names removed while proxy setup was in flight
let lastHash = '';
let pollT = null;
let stopped = false;

function log (...args) { console.log('[mpris]', ...args); }

/* D-Bus values arrive wrapped in Variants (and int64s as Long when
   bigIntCompat is off) - normalize them to plain JS values. */
function unwrap (v) {
  while (v && typeof v === 'object' && 'signature' in v && 'value' in v) v = v.value;
  return v;
}
function num (v) {
  v = unwrap(v);
  if (v && typeof v === 'object' && typeof v.toNumber === 'function') return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/* Cover art URL (mpris:artUrl): file://, http(s):// or data:. Only a plain
   string is usable by the renderer; cap it so a huge data: URI cannot bloat
   every state push and hash. */
function artOf (v) {
  v = unwrap(v);
  return typeof v === 'string' ? v.slice(0, 2048) : '';
}

function metaOf (pl) {
  const m = pl.meta || {};
  const artistRaw = unwrap(m['xesam:artist']);
  return {
    title: String(unwrap(m['xesam:title']) || ''),
    artist: Array.isArray(artistRaw) ? String(artistRaw[0] || '') : String(artistRaw || ''),
    art: artOf(m['mpris:artUrl']),
    dur: num(m['mpris:length']) / 1000,
    trackid: unwrap(m['mpris:trackid'])
  };
}

function activePlayer () {
  /* Prefer a playing player. With several playing, the one that STARTED
     playing most recently wins (stable: a player that merely emits metadata
     updates must not steal focus from the one the user just started). */
  let playing = null;
  let recent = null;
  for (const pl of players.values()) {
    if (pl.status === 'Playing' &&
        (!playing || pl.playingSince > playing.playingSince ||
         (pl.playingSince === playing.playingSince && pl.name < playing.name))) playing = pl;
    if (!recent || pl.lastChange > recent.lastChange) recent = pl;
  }
  return playing || recent;
}

function emptyState () {
  return { title: '', artist: '', art: '', dur: 0, pos: 0, playing: false, canSeek: false };
}

let lastActiveName = null;
function pushState (force) {
  let state;
  try {
    const pl = activePlayer();
    const an = pl ? pl.name : null;
    if (an !== lastActiveName) { lastActiveName = an; log('active player:', an); }
    if (pl) {
      const m = metaOf(pl);
      state = {
        title: m.title,
        artist: m.artist,
        art: m.art,
        dur: Math.round(m.dur),
        // MPRIS Position is microseconds; send milliseconds so dur and pos match units
        pos: Math.round(pl.pos / 1000 || 0),
        playing: pl.status === 'Playing',
        canSeek: !!pl.canSeek
      };
    } else {
      state = emptyState();
    }
  } catch (e) {
    log('state build failed:', e.message);
    state = emptyState();
  }
  try {
    const h = [state.title, state.artist, state.art, state.playing ? 1 : 0, Math.round(state.dur), Math.round(state.pos / 1000)].join('|');
    if (!force && h === lastHash) return;
    lastHash = h;
    if (wc && !wc.isDestroyed()) wc.send('shiru:media-state', state);
  } catch (e) {
    log('push failed:', e.message);
  }
}

async function readPlayer (pl) {
  try {
    const props = pl.props;
    const [status, meta, pos, canSeek] = await Promise.all([
      props.Get(PLAYER_IFACE, 'PlaybackStatus').then(unwrap).catch(() => 'Stopped'),
      props.Get(PLAYER_IFACE, 'Metadata').then(unwrap).catch(() => ({})),
      props.Get(PLAYER_IFACE, 'Position').then(num).catch(() => 0),
      props.Get(PLAYER_IFACE, 'CanSeek').then(v => !!unwrap(v)).catch(() => false)
    ]);
    pl.status = String(status || 'Stopped');
    pl.meta = meta || {};
    pl.pos = pos;
    pl.canSeek = canSeek;
  } catch (e) {
    log('read failed for', pl.name, '-', e.message);
  }
}

async function addPlayer (name) {
  if (!bus || players.has(name) || pending.has(name)) return;
  pending.add(name);
  cancelled.delete(name);
  try {
    const obj = await bus.getProxyObject(name, PLAYER_PATH, PLAYER_XML);
    /* With explicit XML dbus-next skips Introspect and only resolves the name
       owner; a name that already has no owner resolves anyway. Do not track it. */
    if (bus._nameOwners && !bus._nameOwners[name]) {
      log('no bus owner for', name, '- skipping');
      return;
    }
    /* The player may have vanished while we were awaiting the proxy. */
    if (cancelled.has(name)) { log('player vanished during setup:', name); return; }
    const iface = obj.getInterface(PLAYER_IFACE);
    const props = obj.getInterface(PROPS_IFACE);
    const pl = { name, iface, props, status: 'Stopped', meta: {}, pos: 0, canSeek: false, lastChange: Date.now(), playingSince: 0 };
    players.set(name, pl);

    props.on('PropertiesChanged', (ifaceName, changed) => {
      try {
        if (players.get(name) !== pl) return;
        if (ifaceName !== PLAYER_IFACE) return;
        if (changed.PlaybackStatus !== undefined) {
          const next = String(unwrap(changed.PlaybackStatus));
          if (next === 'Playing' && pl.status !== 'Playing') pl.playingSince = Date.now();
          pl.status = next;
        }
        if (changed.Metadata !== undefined) pl.meta = unwrap(changed.Metadata) || {};
        if (changed.Position !== undefined) pl.pos = num(changed.Position);
        if (changed.CanSeek !== undefined) pl.canSeek = !!unwrap(changed.CanSeek);
        pl.lastChange = Date.now();
        pushState();
      } catch (e) {
        log('PropertiesChanged failed for', name, '-', e.message);
      }
    });
    iface.on('Seeked', (pos) => {
      try {
        if (players.get(name) !== pl) return;
        pl.pos = num(pos);
        pl.lastChange = Date.now();
        pushState();
      } catch (e) {
        log('Seeked failed for', name, '-', e.message);
      }
    });

    await readPlayer(pl);
    if (!players.has(name)) return;   // removed while reading properties

    startPolling();
    log('tracking', name, 'status', pl.status);
    pushState();
  } catch (e) {
    log('cannot track', name, '-', e.message);
    /* Nothing else to show: make sure the renderer does not keep a stale pill. */
    if (players.size === 0) pushState(true);
  } finally {
    pending.delete(name);
    cancelled.delete(name);
  }
}

function removePlayer (name) {
  if (pending.has(name)) cancelled.add(name);
  const pl = players.get(name);
  const had = !!pl;
  players.delete(name);
  /* Drop signal listeners so dbus match rules and proxy listeners do not
     accumulate across player add/remove cycles. */
  if (pl) {
    try { pl.props.removeAllListeners(); } catch (e) {}
    try { pl.iface.removeAllListeners(); } catch (e) {}
  }
  if (had) log('removed', name);
  if (players.size === 0) stopPolling();
  /* Always push on removal: the last player disappearing must clear the pill
     even when the diff hash would otherwise suppress the empty state. */
  pushState(true);
}

function startPolling () {
  if (stopped || pollT || players.size === 0) return;
  /* Poll every player, not just the active one: a player can appear as
     Stopped and flip to Playing before our PropertiesChanged listener is
     attached (Brave does exactly this at startup), which would leave its
     state stale forever. Re-reading PlaybackStatus is cheap and self-heals. */
  pollT = setInterval(() => {
    try {
      for (const pl of players.values()) {
        if (pl.busy) continue;
        pl.busy = true;
        const reads = [
          Promise.resolve(pl.props.Get(PLAYER_IFACE, 'PlaybackStatus')).then(unwrap).catch(() => null)
        ];
        if (pl.status === 'Playing') {
          reads.push(Promise.resolve(pl.props.Get(PLAYER_IFACE, 'Position')).then(num).catch(() => null));
        }
        Promise.all(reads)
          .then(async ([status, pos]) => {
            if (players.get(pl.name) !== pl) return;
            if (status !== null) {
              const next = String(status);
              if (next === 'Playing' && pl.status !== 'Playing') {
                pl.playingSince = Date.now();
                pl.status = next;
                await readPlayer(pl);   // metadata usually changes with the transition
              } else {
                pl.status = next;
              }
            }
            if (pos !== null) pl.pos = pos;
            if (players.get(pl.name) === pl) pushState();
          })
          .catch(() => { /* player vanished mid-poll; NameOwnerChanged handles it */ })
          .finally(() => { pl.busy = false; });
      }
    } catch (e) {
      log('poll failed:', e.message);
    }
  }, 1000);
}

function stopPolling () {
  if (!pollT) return;
  clearInterval(pollT);
  pollT = null;
}

async function command (cmd, value) {
  try {
    const pl = activePlayer();
    if (!pl) return;
    const p = pl.iface;
    switch (cmd) {
      case 'playpause': await (pl.status === 'Playing' ? p.Pause() : p.Play()); break;
      case 'play': await p.Play(); break;
      case 'pause': await p.Pause(); break;
      case 'next': await p.Next(); break;
      case 'prev': await p.Previous(); break;
      case 'stop':
        try { await p.Stop(); } catch (e) { await p.Pause(); }
        break;
      case 'seek': {
        const m = metaOf(pl);
        if (m.trackid && pl.canSeek !== false) await p.SetPosition(m.trackid, Math.round(value * 1000));
        break;
      }
      default: log('unknown command', cmd);
    }
  } catch (e) {
    log('command failed', cmd, '-', e.message);
  }
}

async function setup () {
  bus = dbus.sessionBus();
  bus.on('error', e => log('bus error:', (e && e.message) || e));

  const dobj = await bus.getProxyObject('org.freedesktop.DBus', '/org/freedesktop/DBus');
  const dIf = dobj.getInterface('org.freedesktop.DBus');

  dIf.on('NameOwnerChanged', (name, oldOwner, newOwner) => {
    try {
      if (!name || !String(name).startsWith(MPRIS_PREFIX)) return;
      if (newOwner) {
        addPlayer(name).catch(e => log('add failed:', e && e.message));
      } else {
        removePlayer(name);
      }
    } catch (e) {
      log('NameOwnerChanged failed:', e && e.message);
    }
  });

  const names = await dIf.ListNames();
  for (const n of names) if (n.startsWith(MPRIS_PREFIX)) await addPlayer(n);
  log('players at startup:', [...players.keys()].join(', ') || '(none)');
  if (players.size) startPolling();
}

function init (webContents) {
  wc = webContents;
  if (started) {
    lastHash = '';
    pushState(true);
    return;
  }
  started = true;

  ipcMain.on('shiru:media-command', (event, msg) => {
    try {
      if (event.sender !== wc) return;
      command(msg && msg.cmd, msg && msg.value).catch(e => log('command failed:', e && e.message));
    } catch (e) {
      log('ipc failed:', e && e.message);
    }
  });

  setup().catch(e => {
    log('setup failed:', (e && e.message) || e);
    /* Keep the renderer from showing a stale media pill after a bus failure. */
    pushState(true);
  });
}

/* Shutdown cleanup (idempotent): stop the poll (it is not unref'd, so it would
   otherwise keep the process alive), drop player listeners and the bus. */
function stop () {
  stopped = true;
  stopPolling();
  for (const pl of players.values()) {
    try { pl.props.removeAllListeners(); } catch (e) {}
    try { pl.iface.removeAllListeners(); } catch (e) {}
  }
  players.clear();
  pending.clear();
  cancelled.clear();
  try {
    if (bus && typeof bus.disconnect === 'function') bus.disconnect();
  } catch (e) {
    log('stop failed:', e.message);
  }
  bus = null;
}

module.exports = { init, stop };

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

let wc = null;
let started = false;
let bus = null;
const players = new Map();   // bus name -> player record
let lastHash = '';
let pollT = null;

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

function metaOf (pl) {
  const m = pl.meta || {};
  const artistRaw = unwrap(m['xesam:artist']);
  return {
    title: String(unwrap(m['xesam:title']) || ''),
    artist: Array.isArray(artistRaw) ? String(artistRaw[0] || '') : String(artistRaw || ''),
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

let lastActiveName = null;
function pushState () {
  const pl = activePlayer();
  const an = pl ? pl.name : null;
  if (an !== lastActiveName) { lastActiveName = an; log('active player:', an); }
  let state;
  if (pl) {
    const m = metaOf(pl);
    state = {
      title: m.title,
      artist: m.artist,
      dur: Math.round(m.dur),
      pos: Math.round(pl.pos || 0),
      playing: pl.status === 'Playing',
      canSeek: !!pl.canSeek
    };
  } else {
    state = { title: '', artist: '', dur: 0, pos: 0, playing: false, canSeek: false };
  }
  const h = [state.title, state.artist, state.playing ? 1 : 0, Math.round(state.dur), Math.round(state.pos / 1000)].join('|');
  if (h === lastHash) return;
  lastHash = h;
  if (wc && !wc.isDestroyed()) wc.send('shiru:media-state', state);
}

async function readPlayer (pl) {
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
}

async function addPlayer (name) {
  if (players.has(name)) return;
  try {
    const obj = await bus.getProxyObject(name, PLAYER_PATH);
    const iface = obj.getInterface(PLAYER_IFACE);
    const props = obj.getInterface(PROPS_IFACE);
    const pl = { name, iface, props, status: 'Stopped', meta: {}, pos: 0, canSeek: false, lastChange: Date.now(), playingSince: 0 };
    players.set(name, pl);
    await readPlayer(pl);

    props.on('PropertiesChanged', (ifaceName, changed) => {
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
    });
    iface.on('Seeked', (pos) => {
      pl.pos = num(pos);
      pl.lastChange = Date.now();
      pushState();
    });

    log('tracking', name, 'status', pl.status);
    pushState();
  } catch (e) {
    log('cannot track', name, '-', e.message);
  }
}

function removePlayer (name) {
  if (!players.has(name)) return;
  players.delete(name);
  log('removed', name);
  pushState();
}

function startPolling () {
  if (pollT) return;
  pollT = setInterval(async () => {
    const pl = activePlayer();
    if (!pl || pl.status !== 'Playing') return;
    try {
      pl.pos = await pl.props.Get(PLAYER_IFACE, 'Position').then(num);
      pushState();
    } catch (e) { /* player vanished mid-poll; NameOwnerChanged handles it */ }
  }, 1000);
}

async function command (cmd, value) {
  const pl = activePlayer();
  if (!pl) return;
  const p = pl.iface;
  try {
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
  bus.on('error', e => log('bus error:', e.message));

  const dobj = await bus.getProxyObject('org.freedesktop.DBus', '/org/freedesktop/DBus');
  const dIf = dobj.getInterface('org.freedesktop.DBus');

  dIf.on('NameOwnerChanged', (name, oldOwner, newOwner) => {
    if (!name.startsWith(MPRIS_PREFIX)) return;
    if (newOwner) addPlayer(name);
    else removePlayer(name);
  });

  const names = await dIf.ListNames();
  for (const n of names) if (n.startsWith(MPRIS_PREFIX)) await addPlayer(n);
  log('players at startup:', [...players.keys()].join(', ') || '(none)');
  startPolling();
}

function init (webContents) {
  wc = webContents;
  if (started) {
    lastHash = '';
    pushState();
    return;
  }
  started = true;

  ipcMain.on('shiru:media-command', (event, msg) => {
    if (event.sender !== wc) return;
    command(msg && msg.cmd, msg && msg.value);
  });

  setup().catch(e => log('setup failed:', e.message));
}

module.exports = { init };

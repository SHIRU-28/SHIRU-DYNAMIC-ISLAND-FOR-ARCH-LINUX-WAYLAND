// Available system updates for the Shiru island (Phase 4E-2d Part B).
//
// Runs `checkupdates` (pacman-contrib) on startup and every 30 minutes and
// pushes { count, hash } to the renderer. The hash identifies the update set so
// the UI can decide whether a snooze still applies. Missing checkupdates is not
// fatal: it logs once and pushes count 0.
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');
const { ipcMain } = require('electron');

const execFileP = promisify(execFile);
const DEFAULT_POLL_MS = 30 * 60 * 1000;
let pollMs = DEFAULT_POLL_MS;   // system.updateCheck (hours), wired by configure()
let channel = 'stable';         // advanced.updateChannel: stable = repos, beta = repos + AUR

let wc = null;
let started = false;
let inFlight = false;
let lastPush = '';
let loggedMissing = false;
let lastState = { count: 0, hash: '' };
let timer = null;

function log (...args) { console.log('[updates]', ...args); }

function push (state) {
  try {
    const h = JSON.stringify(state);
    if (h === lastPush) return;
    lastPush = h;
    lastState = state;
    try {
      if (wc && !wc.isDestroyed()) wc.send('shiru:updates-state', state);
    } catch (e) {
      lastPush = '';   // allow a retry on the next push
      log('send failed:', e.message);
    }
  } catch (e) {
    log('push failed:', e.message);
  }
}

/* The beta channel also counts AUR updates through an installed helper.
   Returns null when no helper exists (the UI gets a note, never fake rows). */
async function aurUpdates () {
  for (const helper of ['paru', 'yay']) {
    try {
      const { stdout } = await execFileP(helper, ['-Qua'], { timeout: 60000, env: { ...process.env, LC_ALL: 'C' } });
      return stdout.split('\n').map(l => l.trim()).filter(Boolean);
    } catch (e) {
      if (e && e.code === 'ENOENT') continue;
      const out = String((e && e.stdout) || '').split('\n').map(l => l.trim()).filter(Boolean);
      if (out.length) return out;
      return [];
    }
  }
  return null;
}

async function check () {
  if (inFlight) return;
  inFlight = true;
  try {
    const { stdout } = await execFileP('checkupdates', [], { timeout: 60000, env: { ...process.env, LC_ALL: 'C' } });
    let lines = stdout.split('\n').map(l => l.trim()).filter(Boolean);
    let note = '';
    if (channel === 'beta') {
      const aur = await aurUpdates();
      if (aur) lines = lines.concat(aur.map(l => 'aur:' + l));
      else note = 'no AUR helper (paru/yay) for the beta channel';
    }
    lines.sort();
    const hash = lines.length ? crypto.createHash('md5').update(lines.join('\n')).digest('hex') : '';
    push({ count: lines.length, hash, channel, error: note });
    log('updates:', lines.length, hash ? hash.slice(0, 8) : '(none)', channel);
  } catch (e) {
    try {
      if (e && e.code === 'ENOENT') {
        if (!loggedMissing) { loggedMissing = true; log('checkupdates unavailable - install pacman-contrib (`sudo pacman -S pacman-contrib`)'); }
      } else {
        /* checkupdates exits non-zero when there is nothing new in some versions;
           a non-empty stdout still means updates. */
        const lines = String((e && e.stdout) || '').split('\n').map(l => l.trim()).filter(Boolean).sort();
        if (lines.length) {
          const hash = crypto.createHash('md5').update(lines.join('\n')).digest('hex');
          push({ count: lines.length, hash });
          log('updates (exit ' + (e && e.code) + '):', lines.length, hash.slice(0, 8));
        } else {
          /* An honest error state instead of a fake "0 updates": the UI can
             show 'update check unavailable' and the next success clears it. */
          push({ count: 0, hash: '', channel, error: String((e && e.message) || e).slice(0, 120) });
          log('checkupdates: no updates (' + String((e && e.message) || e).slice(0, 80) + ')');
        }
      }
    } catch (e2) {
      log('check failed:', (e2 && e2.message) || e2);
    }
    /* A failed check must never leave a stale count on screen. */
    if (e && e.code === 'ENOENT') push({ count: 0, hash: '', channel, error: 'checkupdates unavailable' });
  } finally {
    inFlight = false;
  }
}

function startTimer () {
  if (timer) return;
  timer = setInterval(() => {
    check().catch(e => log('check failed:', (e && e.message) || e));
  }, pollMs);
  if (timer.unref) timer.unref();
}

// Called by main with the current settings (start + every settings change).
// system.updateCheck is in hours (1..168) and now drives the poll; its declared
// default of 24h replaces the old hardcoded 30 min (DEFAULT_POLL_MS is only the
// fallback for a missing/invalid value).
function configure (settings) {
  const raw = settings && settings.system && Number(settings.system.updateCheck);
  const next = Number.isFinite(raw) && raw > 0 ? Math.round(raw * 60 * 60 * 1000) : DEFAULT_POLL_MS;
  const ch = settings && settings.advanced && settings.advanced.updateChannel;
  const nextChannel = ch === 'beta' ? 'beta' : 'stable';
  if (next === pollMs && nextChannel === channel) return;
  pollMs = next;
  const channelChanged = nextChannel !== channel;
  channel = nextChannel;
  if (timer) { clearInterval(timer); timer = null; startTimer(); }
  // a channel switch re-checks right away instead of waiting for the next poll
  if (channelChanged && started) check().catch(e => log('check failed:', (e && e.message) || e));
}

function init (webContents) {
  wc = webContents;
  if (started) {
    try {
      if (wc && !wc.isDestroyed()) wc.send('shiru:updates-state', lastState);
    } catch (e) {
      log('send failed:', e.message);
    }
    startTimer();
    return;
  }
  started = true;
  ipcMain.on('shiru:open-updates', (event) => {
    try {
      if (event.sender !== wc) return;
      /* Same destination as the Plasma updates widget: Discover on its
         Updates page. detached + unref so the island is not the parent. */
      const child = spawn('plasma-discover', ['--mode', 'Update'], { detached: true, stdio: 'ignore' });
      child.on('error', e => log('cannot open update manager:', e.message));
      child.unref();
      log('opened update manager (plasma-discover --mode Update)');
    } catch (e) {
      log('cannot open update manager:', e.message);
    }
  });
  check().catch(e => log('check failed:', (e && e.message) || e));
  startTimer();
}

/* Shutdown cleanup (idempotent): stop the 30min poll. An in-flight
   checkupdates child is bounded by its 60s timeout and dies with the app. */
function stop () {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { init, configure, stop };

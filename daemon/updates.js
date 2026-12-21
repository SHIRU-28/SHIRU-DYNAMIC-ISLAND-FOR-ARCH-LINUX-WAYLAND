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
const POLL_MS = 30 * 60 * 1000;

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

async function check () {
  if (inFlight) return;
  inFlight = true;
  try {
    const { stdout } = await execFileP('checkupdates', [], { timeout: 60000, env: { ...process.env, LC_ALL: 'C' } });
    const lines = stdout.split('\n').map(l => l.trim()).filter(Boolean).sort();
    const hash = lines.length ? crypto.createHash('md5').update(lines.join('\n')).digest('hex') : '';
    push({ count: lines.length, hash });
    log('updates:', lines.length, hash ? hash.slice(0, 8) : '(none)');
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
          push({ count: 0, hash: '' });
          log('checkupdates: no updates (' + String((e && e.message) || e).slice(0, 80) + ')');
        }
      }
    } catch (e2) {
      log('check failed:', (e2 && e2.message) || e2);
    }
    /* A failed check must never leave a stale count on screen. */
    if (e && e.code === 'ENOENT') push({ count: 0, hash: '' });
  } finally {
    inFlight = false;
  }
}

function startTimer () {
  if (timer) return;
  timer = setInterval(() => {
    check().catch(e => log('check failed:', (e && e.message) || e));
  }, POLL_MS);
  if (timer.unref) timer.unref();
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

module.exports = { init, stop };

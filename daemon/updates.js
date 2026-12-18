// Available system updates for the Shiru island (Phase 4E-2d Part B).
//
// Runs `checkupdates` (pacman-contrib) on startup and every 30 minutes and
// pushes { count, hash } to the renderer. The hash identifies the update set so
// the UI can decide whether a snooze still applies. Missing checkupdates is not
// fatal: it logs once and pushes count 0.
const { execFile } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');

const execFileP = promisify(execFile);
const POLL_MS = 30 * 60 * 1000;

let wc = null;
let started = false;
let inFlight = false;
let lastPush = '';
let loggedMissing = false;
let lastState = { count: 0, hash: '' };

function log (...args) { console.log('[updates]', ...args); }

function push (state) {
  const h = JSON.stringify(state);
  if (h === lastPush) return;
  lastPush = h;
  lastState = state;
  if (wc && !wc.isDestroyed()) wc.send('shiru:updates-state', state);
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
    if (e.code === 'ENOENT') {
      if (!loggedMissing) { loggedMissing = true; log('checkupdates unavailable - install pacman-contrib (`sudo pacman -S pacman-contrib`)'); }
    } else {
      /* checkupdates exits non-zero when there is nothing new in some versions;
         a non-empty stdout still means updates. */
      const lines = String(e.stdout || '').split('\n').map(l => l.trim()).filter(Boolean).sort();
      if (lines.length) {
        const hash = crypto.createHash('md5').update(lines.join('\n')).digest('hex');
        push({ count: lines.length, hash });
        log('updates (exit ' + e.code + '):', lines.length, hash.slice(0, 8));
      } else {
        push({ count: 0, hash: '' });
        log('checkupdates: no updates (' + String(e.message).slice(0, 80) + ')');
      }
    }
    if (e.code === 'ENOENT') push({ count: 0, hash: '' });
  } finally {
    inFlight = false;
  }
}

function init (webContents) {
  wc = webContents;
  if (started) {
    if (wc && !wc.isDestroyed()) wc.send('shiru:updates-state', lastState);
    return;
  }
  started = true;
  check();
  const t = setInterval(check, POLL_MS);
  if (t.unref) t.unref();
}

module.exports = { init };

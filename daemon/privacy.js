// Privacy indicators for the Shiru island (Phase 4E-2d Part C).
//
// Polls microphone captures (pactl source-outputs), camera devices in use
// (/dev/video* file descriptors) and screen sharing (PipeWire Video/Source
// nodes) and pushes only when something changes. Every probe is best-effort:
// failures mean "not active", never a crash.
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');

const execFileP = promisify(execFile);
const ENV = { ...process.env, LC_ALL: 'C' };
const POLL_MS = 1000;
const SCR_EVERY = 10;   // pw-dump is heavier: every ~10s (tick x 1s)

let wc = null;
let started = false;
let timer = null;   // 1s poll (cleared on shutdown)
let tick = 0;
let lastPush = '';
let busy = false;
let scrCache = { active: false, source: '' };

const state = {
  mic: { active: false, source: '', since: 0 },
  cam: { active: false, source: '', since: 0 },
  scr: { active: false, source: '', since: 0 }
};

function log (...args) { console.log('[privacy]', ...args); }

function apply (k, res) {
  const cur = state[k];
  const active = !!res.active;
  if (active && !cur.active) cur.since = Date.now();
  if (!active) cur.since = 0;
  cur.active = active;
  cur.source = active ? (res.source || '') : '';
}

function push () {
  try {
    const h = JSON.stringify(state);
    if (h === lastPush) return;
    lastPush = h;
    try {
      if (wc && !wc.isDestroyed()) wc.send('shiru:privacy-state', JSON.parse(h));
    } catch (e) {
      lastPush = '';   // retry on the next tick after a send failure
      log('send failed:', e.message);
    }
    log('state', ['mic', 'cam', 'scr'].map(k => `${k}:${state[k].active ? state[k].source : 'off'}`).join(' '));
  } catch (e) {
    log('push failed:', e.message);
  }
}

async function readMic () {
  try {
    const { stdout } = await execFileP('pactl', ['list', 'source-outputs'], { timeout: 3000, env: ENV });
    for (const block of stdout.split(/Source Output #/).slice(1)) {
      if (!/Corked:\s*no/.test(block)) continue;
      const m = /application\.name = "([^"]*)"/.exec(block) ||
                /application\.process\.binary = "([^"]*)"/.exec(block) ||
                /media\.name = "([^"]*)"/.exec(block);
      return { active: true, source: m ? m[1] : 'Unknown app' };
    }
  } catch (e) { /* pactl missing/failed */ }
  return { active: false };
}

function pidComm (pid) {
  try { return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim(); } catch (e) { return ''; }
}

async function readCam () {
  /* lsof when available, then fuser, then a /proc fd scan */
  try {
    const { stdout } = await execFileP('lsof', ['-t', '/dev/video0'], { timeout: 2000 });
    const pid = stdout.trim().split('\n')[0];
    if (pid) return { active: true, source: pidComm(pid) || ('pid ' + pid) };
  } catch (e) { /* lsof missing or nothing open */ }
  try {
    /* fuser prints "USER PID ACCESS COMMAND" on stderr (or "/dev/video0: PID" on stdout) */
    const { stdout, stderr } = await execFileP('fuser', ['/dev/video0'], { timeout: 2000 });
    const m = /(\d{2,})/.exec(String(stdout) + ' ' + String(stderr));
    const pid = m ? m[1] : null;
    if (pid) return { active: true, source: pidComm(pid) || ('pid ' + pid) };
  } catch (e) { /* fuser missing or nothing open */ }
  try {
    for (const pid of fs.readdirSync('/proc').filter(d => /^\d+$/.test(d))) {
      let fds = [];
      try { fds = fs.readdirSync(`/proc/${pid}/fd`); } catch (e) { continue; }
      for (const fd of fds) {
        let link = '';
        try { link = fs.readlinkSync(`/proc/${pid}/fd/${fd}`); } catch (e) { continue; }
        if (link.startsWith('/dev/video')) return { active: true, source: pidComm(pid) || ('pid ' + pid) };
      }
    }
  } catch (e) { /* /proc unreadable */ }
  return { active: false };
}

async function readScr () {
  try {
    const { stdout } = await execFileP('pw-dump', [], { timeout: 5000, maxBuffer: 32 * 1024 * 1024 });
    const data = JSON.parse(stdout);
    for (const o of data) {
      if (o.type !== 'PipeWire:Interface:Node') continue;
      const props = (o.info && o.info.props) || {};
      if (props['media.class'] !== 'Video/Source') continue;
      const name = `${props['node.name'] || ''} ${props['node.description'] || ''}`;
      if (props['media.role'] === 'Screen' || props['stream.capture.sink'] === true || /screencast|screen/i.test(name)) {
        return { active: true, source: props['application.name'] || 'Screen share' };
      }
    }
  } catch (e) { /* pw-dump missing/failed */ }
  return { active: false };
}

async function tickOnce () {
  if (busy) return;          // never overlap a slow pw-dump with the next tick
  busy = true;
  try {
    tick++;
    let mic = { active: false };
    let cam = { active: false };
    try { mic = await readMic(); } catch (e) { log('mic probe failed:', e.message); }
    try { cam = await readCam(); } catch (e) { log('cam probe failed:', e.message); }
    if (tick % SCR_EVERY === 1) {
      try {
        scrCache = await readScr();
      } catch (e) {
        log('screen probe failed:', e.message);
        scrCache = { active: false, source: '' };
      }
    }
    /* apply() always runs, even after a probe failure: stale indicators must
       clear when the source disappears. */
    apply('mic', mic);
    apply('cam', cam);
    apply('scr', scrCache);
    push();
  } catch (e) {
    log('tick failed:', e.message);
  } finally {
    busy = false;
  }
}

function init (webContents) {
  wc = webContents;
  if (started) {
    lastPush = '';
    push();
    return;
  }
  started = true;
  timer = setInterval(() => {
    tickOnce().catch(e => log('tick failed:', e && e.message));
  }, POLL_MS);
  if (timer.unref) timer.unref();
  tickOnce().catch(e => log('tick failed:', e && e.message));
}

/* Shutdown cleanup (idempotent): stop the poll. In-flight probes are bounded
   by their own timeouts and die with the app. */
function stop () {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { init, stop };

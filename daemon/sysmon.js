// System monitor for the Shiru island: CPU load, memory use and network
// throughput straight from /proc, pushed to the renderer as
// 'shiru:sysmon-state'. It only polls while the pill widget is switched on
// (main calls configure() with the current settings on start and on change).
const fs = require('fs');

let wc = null;
let timer = null;
let enabled = false;
let lastCpu = null;
let lastNet = null;

const log = (...a) => console.log('[sysmon]', ...a);

function readCpu() {
  const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0];
  const p = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = (p[3] || 0) + (p[4] || 0); // idle + iowait
  const total = p.reduce((a, b) => a + b, 0);
  return { idle, total };
}

function readMem() {
  const m = {};
  for (const l of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) {
    const i = l.indexOf(':');
    if (i > 0) m[l.slice(0, i)] = parseInt(l.slice(i + 1), 10) || 0;
  }
  const total = m.MemTotal || 0;
  const avail = m.MemAvailable || 0;
  return {
    pct: total ? Math.round(((total - avail) / total) * 100) : 0,
    usedMB: Math.round((total - avail) / 1024),
    totalMB: Math.round(total / 1024),
  };
}

function readNet() {
  let rx = 0, tx = 0;
  const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
  for (const l of lines) {
    const i = l.indexOf(':');
    if (i < 0) continue;
    if (l.slice(0, i).trim() === 'lo') continue;
    const p = l.slice(i + 1).trim().split(/\s+/).map(Number);
    rx += p[0] || 0;
    tx += p[8] || 0;
  }
  return { rx, tx };
}

function tick() {
  const ts = Date.now();
  const c = readCpu();
  let cpu = 0;
  if (lastCpu) {
    const dt = c.total - lastCpu.total;
    const di = c.idle - lastCpu.idle;
    cpu = dt > 0 ? Math.max(0, Math.min(100, Math.round((1 - di / dt) * 100))) : 0;
  }
  lastCpu = c;
  const mem = readMem();
  const net = readNet();
  let rx = 0, tx = 0;
  if (lastNet) {
    const dt = (ts - lastNet.ts) / 1000;
    if (dt > 0) {
      rx = Math.max(0, Math.round((net.rx - lastNet.rx) / dt));
      tx = Math.max(0, Math.round((net.tx - lastNet.tx) / dt));
    }
  }
  lastNet = { ...net, ts };
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:sysmon-state', { cpu, mem: mem.pct, usedMB: mem.usedMB, totalMB: mem.totalMB, rx, tx });
  } catch (e) {
    log('send failed:', e.message);
  }
}

function startPolling() {
  if (timer) return;
  lastCpu = readCpu();
  lastNet = { ...readNet(), ts: Date.now() };
  timer = setInterval(tick, 2000);
  if (timer.unref) timer.unref();
}

function stopPolling() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  lastCpu = null;
  lastNet = null;
}

// Called by main with the current settings (start + every settings change).
function configure(settings) {
  const on = !!(settings && settings.pill && settings.pill.widgets && settings.pill.widgets.sysmon);
  if (on === enabled) return;
  enabled = on;
  if (enabled) startPolling();
  else stopPolling();
  log(enabled ? 'polling' : 'stopped');
}

function init(webContents) {
  wc = webContents;
}

function stop() {
  stopPolling();
  wc = null;
  enabled = false;
}

module.exports = { init, configure, stop, _readers: { readCpu, readMem, readNet } };

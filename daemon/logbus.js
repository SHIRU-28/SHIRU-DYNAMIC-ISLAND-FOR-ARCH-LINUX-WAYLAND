// In-app log stream for the island.
//
// Backend lines routed through here give the `advanced.logLevel` setting a
// real effect: lines below the configured level are dropped, the newest 200
// are kept in memory and forwarded to the renderer ('shiru:log-line') for a
// developer overlay. It also mirrors to the terminal so nothing is lost when
// no UI is attached. (Daemons that still use console.log directly are not
// filtered - only lines written through logbus are.)
//
// Levels, most to least severe: error > warn > info > debug.
'use strict';

const LEVELS = Object.freeze({ error: 0, warn: 1, info: 2, debug: 3 });
const MAX_LINES = 200;

let wc = null;
let level = 'info';
let lines = [];
let nextId = 1;

function show (v) {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return v.stack || v.message || String(v);
  try {
    return JSON.stringify(v);
  } catch (_) {
    return String(v);
  }
}

function write (lvl, scope, ...args) {
  const l = LEVELS[lvl] === undefined ? 'info' : lvl;
  if (LEVELS[l] > LEVELS[level]) return null;
  const line = {
    id: nextId++,
    at: Date.now(),
    level: l,
    scope: String(scope || 'app'),
    text: args.map(show).join(' '),
  };
  lines.push(line);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  console.log('[' + line.scope + ']', ...args);
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:log-line', line);
  } catch (_) {}
  return line;
}

function get () {
  return lines.slice();
}

function clear () {
  lines = [];
}

function init (webContents) {
  wc = webContents;
}

// Called by main with the current settings on start and on every change.
function configure (settings) {
  const l = settings && settings.advanced && settings.advanced.logLevel;
  if (typeof l === 'string' && LEVELS[l] !== undefined) level = l;
}

function stop () {
  wc = null;
  lines = [];
}

module.exports = { LEVELS, MAX_LINES, init, configure, write, get, clear, stop };

// Clipboard history for the Shiru island (opt-in, stays on this PC).
// Reads the X11 clipboard through Electron (XWayland bridges Wayland copies),
// keeps the last entries in memory only and pushes them to the renderer as
// 'shiru:clipboard-state'. Polling only runs while the feature is enabled.
const { clipboard, ipcMain } = require('electron');
const { pushEntry, MAX } = require('./clip-history');

const POLL_MS = 1000;

let wc = null;
let timer = null;
let enabled = false;
let entries = []; // [{ id, text, ts }] newest first
let nextId = 1;
let lastSeen = '';

const log = (...a) => console.log('[clipboard]', ...a);

function pushState() {
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:clipboard-state', { entries });
  } catch (e) {
    log('send failed:', e.message);
  }
}

function poll() {
  let text = '';
  try {
    text = clipboard.readText();
  } catch (e) {
    return;
  }
  if (typeof text !== 'string' || !text || text === lastSeen) return;
  lastSeen = text;
  const r = pushEntry(entries, text, Date.now(), nextId);
  entries = r.list;
  if (r.id !== null) {
    nextId++;
    log('captured entry', r.id, '(' + text.length + ' chars)');
    pushState();
  }
}

function startPolling() {
  if (timer) return;
  lastSeen = '';
  timer = setInterval(poll, POLL_MS);
  if (timer.unref) timer.unref();
}

function stopPolling() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  lastSeen = '';
}

// Called by main with the current settings (start + every settings change).
function configure(settings) {
  const on = !!(settings && settings.pill && settings.pill.widgets && settings.pill.widgets.clipboard);
  if (on === enabled) return;
  enabled = on;
  if (enabled) startPolling();
  else stopPolling();
  if (!enabled) {
    entries = [];
    pushState();
  }
  log(enabled ? 'watching (memory only)' : 'stopped');
}

function init(webContents) {
  wc = webContents;
  ipcMain.on('shiru:clipboard-command', (event, msg) => {
    if (!wc || event.sender !== wc) return;
    const { cmd, id, text } = msg || {};
    if (cmd === 'copy') {
      const entry = entries.find((e) => e.id === id) || (text ? { text } : null);
      if (!entry) return;
      try {
        clipboard.writeText(entry.text);
        lastSeen = entry.text;
      } catch (e) {
        log('copy failed:', e.message);
      }
    } else if (cmd === 'clear') {
      entries = [];
      pushState();
    } else if (cmd === 'remove') {
      entries = entries.filter((e) => e.id !== id);
      pushState();
    }
  });
}

function stop() {
  stopPolling();
  wc = null;
  enabled = false;
  entries = [];
}

module.exports = { init, configure, stop };

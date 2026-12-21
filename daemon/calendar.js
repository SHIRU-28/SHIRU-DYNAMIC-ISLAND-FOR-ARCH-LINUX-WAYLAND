// Agenda for the Shiru island: reads a local iCalendar (.ics) file and pushes
// the upcoming events to the renderer ('shiru:calendar-state'). Re-reads when
// the file changes; no polling.
const fs = require('fs');
const path = require('path');
const { upcoming } = require('./ics');

let wc = null;
let watcher = null;
let file = '';
let lastHash = '';

const log = (...a) => console.log('[calendar]', ...a);

function pushState (events, error) {
  const state = { path: file, error: error || '', events };
  const h = JSON.stringify(state);
  if (h === lastHash) return;
  lastHash = h;
  try {
    if (wc && !wc.isDestroyed()) wc.send('shiru:calendar-state', state);
  } catch (e) {
    log('send failed:', e.message);
  }
}

function read () {
  if (!file) return pushState([], '');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    pushState([], e.code === 'ENOENT' ? 'Calendar file not found' : e.message);
    return;
  }
  pushState(upcoming(text, Date.now() - 60 * 60 * 1000, 20), '');
}

function stopWatch () {
  if (watcher) {
    try { watcher.close(); } catch (e) {}
    watcher = null;
  }
}

function watch () {
  stopWatch();
  if (!file) return;
  try {
    /* watch the directory: editors replace files instead of editing them */
    watcher = fs.watch(path.dirname(file), (ev, name) => {
      if (!name || name === path.basename(file)) read();
    });
    watcher.on('error', (e) => log('watcher error:', e.message));
  } catch (e) {
    log('watch failed:', e.message);
  }
}

// Called by main with the current settings (start + every settings change).
function configure (settings) {
  const next = (settings && settings.calendar && typeof settings.calendar.icsPath === 'string') ? settings.calendar.icsPath.trim() : '';
  if (next === file) return;
  file = next;
  lastHash = '';
  watch();
  read();
  log(file ? 'reading ' + file : 'no calendar file configured');
}

function init (webContents) {
  wc = webContents;
}

function stop () {
  stopWatch();
  wc = null;
  file = '';
}

module.exports = { init, configure, stop };

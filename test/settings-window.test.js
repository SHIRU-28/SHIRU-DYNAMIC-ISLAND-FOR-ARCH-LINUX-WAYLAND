// Unit tests for daemon/settings-window.js - plain node:test, no electron needed.
// Pins the "normal application window" contract for the Settings window so it
// cannot regress to a frameless/always-on-top/skip-taskbar utility window.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sw = require('../daemon/settings-window');

const PRELOAD = '/app/preload.js';
const WORK = { x: 0, y: 0, width: 1920, height: 1080 };

test('default size is 880x640 and centered on the work area', () => {
  const opts = sw.buildSettingsWindowOptions(WORK, null, PRELOAD);
  assert.equal(opts.width, 880);
  assert.equal(opts.height, 640);
  // centered: (1920-880)/2 = 520, (1080-640)/2 = 220
  assert.equal(opts.x, 520);
  assert.equal(opts.y, 220);
});

test('normal window flags: frameless custom-titlebar, taskbar, not always-on-top, not transparent', () => {
  const opts = sw.buildSettingsWindowOptions(WORK, null, PRELOAD);
  assert.equal(opts.frame, false);
  assert.equal(opts.resizable, true);
  assert.equal(opts.minimizable, true);
  assert.equal(opts.maximizable, true);
  assert.equal(opts.fullscreenable, true);
  assert.equal(opts.skipTaskbar, false);
  assert.equal(opts.alwaysOnTop, false);
  assert.equal(opts.transparent, false);
  assert.equal(opts.backgroundColor, '#05080a');
  assert.equal(opts.autoHideMenuBar, true);
  assert.equal(opts.minWidth, 880);
  assert.equal(opts.minHeight, 640);
});

test('preload path is wired through and isolation stays on', () => {
  const opts = sw.buildSettingsWindowOptions(WORK, null, PRELOAD);
  assert.equal(opts.webPreferences.preload, PRELOAD);
  assert.equal(opts.webPreferences.contextIsolation, true);
  assert.equal(opts.webPreferences.nodeIntegration, false);
});

test('saved bounds are restored when they fit the work area', () => {
  const saved = { x: 100, y: 200, width: 1000, height: 700 };
  const opts = sw.buildSettingsWindowOptions(WORK, saved, PRELOAD);
  assert.equal(opts.x, 100);
  assert.equal(opts.y, 200);
  assert.equal(opts.width, 1000);
  assert.equal(opts.height, 700);
});

test('saved bounds are clamped into the work area (partially off-screen)', () => {
  // Pushed far to the bottom-right: should be clamped back so it fits.
  const saved = { x: 1800, y: 900, width: 1000, height: 700 };
  const opts = sw.buildSettingsWindowOptions(WORK, saved, PRELOAD);
  assert.equal(opts.width, 1000);
  assert.equal(opts.height, 700);
  assert.equal(opts.x, 1920 - 1000); // clamped to right edge
  assert.equal(opts.y, 1080 - 700);  // clamped to bottom edge
  // fully inside the work area
  assert.ok(opts.x >= WORK.x);
  assert.ok(opts.y >= WORK.y);
  assert.ok(opts.x + opts.width <= WORK.x + WORK.width);
  assert.ok(opts.y + opts.height <= WORK.y + WORK.height);
});

test('off-screen saved bounds fall back to centered', () => {
  // Completely off-screen on the left.
  const saved = { x: -5000, y: 100, width: 1000, height: 700 };
  const opts = sw.buildSettingsWindowOptions(WORK, saved, PRELOAD);
  // centered for the saved size
  assert.equal(opts.width, 1000);
  assert.equal(opts.height, 700);
  assert.equal(opts.x, Math.round((1920 - 1000) / 2));
  assert.equal(opts.y, Math.round((1080 - 700) / 2));
});

test('off-screen saved bounds on a different display fall back to centered on current work area', () => {
  // Saved on a monitor that no longer exists (far right).
  const saved = { x: 4000, y: 200, width: 900, height: 700 };
  const opts = sw.buildSettingsWindowOptions(WORK, saved, PRELOAD);
  assert.equal(opts.x, 510); // (1920-900)/2
  assert.equal(opts.y, 190); // (1080-700)/2
});

test('too-small saved bounds are rejected and default size is used', () => {
  const saved = { x: 50, y: 50, width: 400, height: 300 };
  const opts = sw.buildSettingsWindowOptions(WORK, saved, PRELOAD);
  assert.equal(opts.width, 880);
  assert.equal(opts.height, 640);
  assert.ok(opts.width >= sw.MIN_WIDTH);
  assert.ok(opts.height >= sw.MIN_HEIGHT);
});

test('saved size larger than work area is clamped down', () => {
  const smallWork = { x: 0, y: 0, width: 1000, height: 800 };
  const saved = { x: 0, y: 0, width: 1600, height: 1200 };
  const opts = sw.buildSettingsWindowOptions(smallWork, saved, PRELOAD);
  assert.equal(opts.width, 1000);
  assert.equal(opts.height, 800);
  assert.equal(opts.x, 0);
  assert.equal(opts.y, 0);
});

test('negative work area origin (left-of-primary monitor) is respected', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1080 };
  const opts = sw.buildSettingsWindowOptions(left, null, PRELOAD);
  assert.equal(opts.x, -1920 + 520);
  assert.equal(opts.y, 220);
});

test('sanitizeBounds rejects junk', () => {
  assert.equal(sw.sanitizeBounds(null), null);
  assert.equal(sw.sanitizeBounds(undefined), null);
  assert.equal(sw.sanitizeBounds('nope'), null);
  assert.equal(sw.sanitizeBounds({}), null);
  assert.equal(sw.sanitizeBounds({ x: 0, y: 0, width: 100, height: 100 }), null); // too small
  assert.deepStrictEqual(sw.sanitizeBounds({ x: 10, y: 20, width: 900, height: 700 }), { x: 10, y: 20, width: 900, height: 700 });
});

test('read/write saved bounds round-trips through a config dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiru-win-'));
  try {
    assert.equal(sw.readSavedBounds(dir), null);
    const ok = sw.writeSavedBounds(dir, { x: 33, y: 44, width: 901, height: 641 });
    assert.equal(ok, true);
    assert.deepStrictEqual(sw.readSavedBounds(dir), { x: 33, y: 44, width: 901, height: 641 });
    // junk on disk is ignored
    fs.writeFileSync(sw.boundsFilePath(dir), 'not json', 'utf8');
    assert.equal(sw.readSavedBounds(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeSavedBounds refuses invalid bounds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiru-win-'));
  try {
    assert.equal(sw.writeSavedBounds(dir, { x: 0, y: 0, width: 10, height: 10 }), false);
    assert.equal(fs.existsSync(sw.boundsFilePath(dir)), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CONTROL_IPC exposes the frameless window control channels', () => {
  assert.deepStrictEqual(sw.CONTROL_IPC, Object.freeze({
    minimize: 'win:minimize',
    maximizeToggle: 'win:maximize-toggle',
    close: 'win:close',
    isMaximized: 'win:is-maximized',
    maximizedChanged: 'win:maximized-changed',
  }));
  // frozen contract (no accidental renames at runtime)
  assert.equal(Object.isFrozen(sw.CONTROL_IPC), true);
});

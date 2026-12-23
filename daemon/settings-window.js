// Pure window-options math for the Settings window (no Electron).
// Extracted so the "normal window" contract and bounds persistence rules can be
// unit-tested without a display. main.js owns the BrowserWindow + IO.

const fs = require('fs');
const path = require('path');

const DEFAULT_WIDTH = 880;
const DEFAULT_HEIGHT = 640;
const MIN_WIDTH = 880;
const MIN_HEIGHT = 640;
const BACKGROUND_COLOR = '#05080a';

function toInt (v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

// Accept only a sane bounds object {x,y,width,height} with finite numbers.
// Returns null when the input cannot be trusted at all.
function sanitizeBounds (raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = toInt(raw.x);
  const y = toInt(raw.y);
  const width = toInt(raw.width);
  const height = toInt(raw.height);
  if (x === null || y === null || width === null || height === null) return null;
  if (width < MIN_WIDTH || height < MIN_HEIGHT) {
    // Size is unusable; position alone is not worth keeping.
    return null;
  }
  return { x, y, width, height };
}

function clampSize (bounds, workArea) {
  const maxW = Math.max(MIN_WIDTH, (toInt(workArea && workArea.width) || DEFAULT_WIDTH));
  const maxH = Math.max(MIN_HEIGHT, (toInt(workArea && workArea.height) || DEFAULT_HEIGHT));
  const width = Math.max(MIN_WIDTH, Math.min(bounds.width, maxW));
  const height = Math.max(MIN_HEIGHT, Math.min(bounds.height, maxH));
  return { width, height };
}

function centerBounds (size, workArea) {
  const wa = {
    x: toInt(workArea && workArea.x) || 0,
    y: toInt(workArea && workArea.y) || 0,
    width: Math.max(MIN_WIDTH, toInt(workArea && workArea.width) || DEFAULT_WIDTH),
    height: Math.max(MIN_HEIGHT, toInt(workArea && workArea.height) || DEFAULT_HEIGHT),
  };
  const width = Math.max(MIN_WIDTH, Math.min(size.width, wa.width));
  const height = Math.max(MIN_HEIGHT, Math.min(size.height, wa.height));
  return {
    x: wa.x + Math.round((wa.width - width) / 2),
    y: wa.y + Math.round((wa.height - height) / 2),
    width,
    height,
  };
}

// True when at least MIN_VISIBLE pixels of the window are reachable on each
// axis so the user can grab the titlebar and drag it back.
const MIN_VISIBLE = 64;

// IPC channels for the frameless settings window controls (handled in main.js,
// exposed via preload). Kept here so the contract is unit-testable.
const CONTROL_IPC = Object.freeze({
  minimize: 'win:minimize',
  maximizeToggle: 'win:maximize-toggle',
  close: 'win:close',
  isMaximized: 'win:is-maximized',
  maximizedChanged: 'win:maximized-changed',
});
function isReachable (bounds, workArea) {
  const wa = workArea && typeof workArea === 'object' ? workArea : null;
  if (!wa) return true; // no work area to judge against: keep it
  const ax = toInt(wa.x) || 0;
  const ay = toInt(wa.y) || 0;
  const aw = Math.max(0, toInt(wa.width) || 0);
  const ah = Math.max(0, toInt(wa.height) || 0);
  if (aw === 0 || ah === 0) return true;
  const horizontallyVisible = bounds.x + bounds.width > ax + MIN_VISIBLE && bounds.x < ax + aw - MIN_VISIBLE;
  const verticallyVisible = bounds.y + MIN_VISIBLE < ay + ah && bounds.y > ay; // titlebar must be on-screen
  return horizontallyVisible && verticallyVisible;
}

function clamp (v, lo, hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

// Resolve saved bounds against a display work area. Returns a bounds object
// (x,y,width,height) that is on-screen and >= minimum size, or a centered
// default when the saved bounds are missing/invalid/off-screen.
function resolveBounds (savedBounds, workArea) {
  const sane = sanitizeBounds(savedBounds);
  if (!sane) return centerBounds({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT }, workArea);
  const size = clampSize(sane, workArea);
  const candidate = { x: sane.x, y: sane.y, width: size.width, height: size.height };
  if (!isReachable(candidate, workArea)) {
    // Completely off-screen / unreachable: fall back to centered at the saved
    // size (clamped to the work area).
    return centerBounds(size, workArea);
  }
  // Partially visible: clamp position so the whole window fits the work area.
  const wa = {
    x: toInt(workArea && workArea.x) || 0,
    y: toInt(workArea && workArea.y) || 0,
    width: Math.max(MIN_WIDTH, toInt(workArea && workArea.width) || DEFAULT_WIDTH),
    height: Math.max(MIN_HEIGHT, toInt(workArea && workArea.height) || DEFAULT_HEIGHT),
  };
  const maxX = wa.x + Math.max(0, wa.width - candidate.width);
  const maxY = wa.y + Math.max(0, wa.height - candidate.height);
  return {
    x: clamp(candidate.x, wa.x, maxX),
    y: clamp(candidate.y, wa.y, maxY),
    width: candidate.width,
    height: candidate.height,
  };
}

/**
 * Build BrowserWindow options for the Settings window.
 *
 * Frameless but otherwise a normal desktop window: custom in-app titlebar
 * owns minimize/maximize/close, the window is resizable/movable by the WM,
 * shows in taskbar/Alt-Tab, and is never always-on-top or transparent.
 *
 * @param {{x:number,y:number,width:number,height:number}|null} workArea
 *   The target display workArea (screen.getDisplayNearestPoint(...).workArea).
 * @param {object|null} savedBounds  Previously persisted {x,y,width,height}.
 * @param {string} preloadPath        Absolute path to preload.js.
 * @returns {object} BrowserWindow constructor options.
 */
function buildSettingsWindowOptions (workArea, savedBounds, preloadPath) {
  const b = resolveBounds(savedBounds, workArea);
  return {
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    resizable: true,
    minimizable: true,
    maximizable: true,
    fullscreenable: true,
    skipTaskbar: false,
    alwaysOnTop: false,
    transparent: false,
    title: 'Shiru Island Settings',
    backgroundColor: BACKGROUND_COLOR,
    autoHideMenuBar: true,
    show: false, // caller shows once ready-to-show to avoid focus/paint flash
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  };
}

function boundsFilePath (configDir) {
  return path.join(configDir, 'settings-window.json');
}

function readSavedBounds (configDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(boundsFilePath(configDir), 'utf8'));
    return sanitizeBounds(raw);
  } catch (_) {
    return null;
  }
}

function writeSavedBounds (configDir, bounds) {
  const sane = sanitizeBounds(bounds);
  if (!sane) return false;
  const file = boundsFilePath(configDir);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(sane, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (_) {
    try { fs.unlinkSync(file + '.tmp'); } catch (_) {}
    return false;
  }
}

module.exports = {
  DEFAULT_WIDTH,
  DEFAULT_HEIGHT,
  MIN_WIDTH,
  MIN_HEIGHT,
  BACKGROUND_COLOR,
  MIN_VISIBLE,
  CONTROL_IPC,
  sanitizeBounds,
  clampSize,
  centerBounds,
  isReachable,
  resolveBounds,
  buildSettingsWindowOptions,
  boundsFilePath,
  readSavedBounds,
  writeSavedBounds,
};

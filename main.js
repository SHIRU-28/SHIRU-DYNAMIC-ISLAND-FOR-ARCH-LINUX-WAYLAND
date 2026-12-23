const { app, BrowserWindow, screen, ipcMain, globalShortcut, shell } = require('electron');
const path = require('path');
const { computePillPosition } = require('./daemon/position');

// Fixed island window size (creation + position math). Kept as constants so
// lock/unlock repositioning never reads stale live window geometry.
const WINDOW_W = 900;
const WINDOW_H = 700;

/* Phase 7: log-only global guards. A rejected D-Bus/subprocess/async call or a
   stray exception must never take down the island (or hide the reason in a
   silently dead process). Do not exit/recover here — just make it visible. */
process.on('unhandledRejection', (reason) => {
    console.error('[main] unhandledRejection:', reason && reason.stack ? reason.stack : reason);
    recordDiagnostic('unhandledRejection', reason && reason.stack ? reason.stack : reason);
});
process.on('uncaughtException', (err) => {
    console.error('[main] uncaughtException:', err && err.stack ? err.stack : err);
    recordDiagnostic('uncaughtException', err && err.stack ? err.stack : err);
});

// Wayland-hostile APIs (setPosition, setAlwaysOnTop, setIgnoreMouseEvents) need XWayland.
// package.json "start" script already passes --ozone-platform-hint=x11.
// If running on native Wayland (--ozone-platform=wayland), some of these will be no-ops.

// Stable identifiers for KWin window-rule matching (Phase 4E-1 blur test).
app.setName('shiru-island-electron');

// Phase 4E-1.9-PRE B1: keep GPU compositing/rasterization on even on machines
// where Chromium's GPU blocklist would otherwise disable it.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

ipcMain.handle('shiru:ping', () => 'pong');

// Settings store (main process): ~/.config/shiru-island/settings.json.
// Validated, atomically written, applied live by broadcasting to every window.
const { SettingsStore, defaultPath, normalize, atomicWrite } = require('./settings');
const settingsGuard = require('./daemon/settings-guard');
const logbus = require('./daemon/logbus');
const settingsWindow = require('./daemon/settings-window');
const fsTop = require('fs');
const settings = new SettingsStore(defaultPath());
try {
  settings.load();
} catch (err) {
  console.log('[settings] could not load settings (' + err.message + '); using defaults');
}
if (settings.warnings.length) console.log('[settings] ' + settings.warnings.join('; '));

/* Part 6 - persistence knobs from the advanced group.
   Backups are written BEFORE a change, so the previous good state survives a
   bad save. Safe mode starts the island from defaults and refuses writes until
   the user exits it, so a broken stored config can never lock the UI; the
   stored file is never touched while it is on. */
const settingsDir = path.dirname(settings.file);
const backupDir = path.join(settingsDir, 'backups');
let safeMode = !!(settings.get().advanced && settings.get().advanced.safeMode);
if (safeMode) {
  settings.value = normalize({ advanced: { safeMode: true } }).value;   // in memory only
  console.log('[settings] safe mode is on: using defaults, the stored file is untouched');
}
/* advanced.crashReports: LOCAL-ONLY crash log next to settings.json, capped at
   64 KB. Nothing is ever sent anywhere. Safe before settings exist (TDZ is
   caught): an early crash must not crash the guard itself. */
function recordDiagnostic (kind, detail) {
  try {
    const adv = settings.get().advanced || {};
    if (!adv.crashReports) return;
    const fsx = require('fs');
    const file = path.join(path.dirname(settings.file), 'crash.log');
    const line = new Date().toISOString() + ' [' + kind + '] ' + String(detail).split('\n').slice(0, 12).join('\n  ') + '\n';
    let text = '';
    try { text = fsx.readFileSync(file, 'utf8'); } catch (_) {}
    if (text.length > 64 * 1024) text = text.slice(-32 * 1024);
    fsx.writeFileSync(file, text + line, { mode: 0o600 });
  } catch (_) {}
}
/* Mutating settings channels are only accepted from the island window or the
   settings window - overlay renderers share the preload but have no business
   writing settings. */
function trustedSettingsSender(event) {
  if (win && !win.isDestroyed() && event.sender === win.webContents) return true;
  if (settingsWin && !settingsWin.isDestroyed() && event.sender === settingsWin.webContents) return true;
  return false;
}
function guardSettingsChannel(fn) {
  return (event, ...args) => {
    if (!trustedSettingsSender(event)) throw new Error('untrusted sender');
    return fn(event, ...args);
  };
}
function backupBefore() {
  const adv = settings.get().advanced || {};
  if (!adv.autoBackup) return null;
  try {
    return settingsGuard.backup(settings.file, backupDir, adv.backupCount);
  } catch (e) {
    logbus.write('warn', 'settings', 'backup failed:', e.message);
    return null;
  }
}
let settingsWatch = null;
let settingsWatchKey = '';
// advanced.configWatch / watchInterval: reload when the file is edited outside
// this process (editor, CLI). Our own writes are recognised by content.
// Rebuilt only when the two settings actually change (not on every slider).
function applySettingsWatch(value) {
  const adv = (value && value.advanced) || {};
  const key = (adv.configWatch ? '1' : '0') + ':' + (adv.watchInterval || 0);
  if (key === settingsWatchKey) return;
  settingsWatchKey = key;
  if (settingsWatch) { settingsWatch.stop(); settingsWatch = null; }
  if (!adv.configWatch) return;
  settingsWatch = settingsGuard.watch(settings.file, (adv.watchInterval || 0) * 1000, () => {
    let disk = '';
    try { disk = fsTop.readFileSync(settings.file, 'utf8'); } catch (_) { return; }
    const verdict = settingsGuard.classifyExternalChange(disk, settings.export(), safeMode);
    if (verdict === 'ignore') return;   // our own write, or safe mode owns the value
    if (verdict === 'invalid') {
      // load() would silently normalize a corrupt file to defaults: never do that
      logbus.write('warn', 'settings', 'external edit is not a settings object; keeping the current values');
      return;
    }
    try {
      settings.load();
      settings.emit();
      logbus.write('info', 'settings', 'reloaded after an external change');
    } catch (e) {
      logbus.write('warn', 'settings', 'reload failed:', e.message);
    }
  });
}
applySettingsWatch(settings.get());
settings.onChange((value) => {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('shiru:settings-changed', value);
  }
  logbus.configure(value);
  applySettingsWatch(value);
});
/* advanced.ipcTrace: wrap IPC registration once; the wrapper logs one line per
   call while the setting is on (installed before the daemons register). */
(function instrumentIpc() {
  const rawOn = ipcMain.on.bind(ipcMain);
  const rawHandle = ipcMain.handle.bind(ipcMain);
  const trace = (kind, channel, args) => {
    const adv = settings.get().advanced || {};
    if (!adv.ipcTrace) return;
    let size = -1;
    try { size = JSON.stringify(args).length; } catch (_) {}
    logbus.write('info', 'ipc', kind + ' ' + channel + (size >= 0 ? ' (' + size + ' bytes)' : ''));
  };
  ipcMain.on = (channel, listener) => rawOn(channel, (event, ...args) => { trace('on', channel, args); return listener(event, ...args); });
  ipcMain.handle = (channel, listener) => rawHandle(channel, (event, ...args) => { trace('invoke', channel, args); return listener(event, ...args); });
})();
ipcMain.handle('shiru:settings-get', () => settings.get());
ipcMain.handle('shiru:settings-set', guardSettingsChannel((_e, partial) => {
  if (safeMode) throw new Error('safe mode is on - exit it first');
  backupBefore();
  return settings.set(partial);
}));
ipcMain.handle('shiru:settings-reset', guardSettingsChannel(() => {
  if (safeMode) throw new Error('safe mode is on - exit it first');
  backupBefore();
  return settings.reset();
}));
ipcMain.handle('shiru:settings-export', () => {
  const adv = settings.get().advanced || {};
  return settingsGuard.exportValue(settings.get(), adv.exportFormat);
});
ipcMain.handle('shiru:settings-import', guardSettingsChannel((_e, json) => {
  if (safeMode) throw new Error('safe mode is on - exit it first');
  backupBefore();
  const adv = settings.get().advanced || {};
  if (adv.importMerge) {
    let parsed;
    try { parsed = typeof json === 'string' ? JSON.parse(json) : json; } catch (_) { throw new Error('import: not valid JSON'); }
    return settings.set(settingsGuard.merge(settings.get(), parsed));
  }
  return settings.import(json);
}));
// Dry-run validation and the defaults: the settings window can show what a
// value would become (clamped/rounded) without writing anything.
ipcMain.handle('shiru:settings-defaults', () => normalize({}).value);
ipcMain.handle('shiru:settings-validate', (_e, raw) => {
  try { return normalize(raw); } catch (e) { return { value: normalize({}).value, warnings: [String(e && e.message || e)] }; }
});
// Rotating backups next to settings.json (advanced.autoBackup / backupCount).
ipcMain.handle('shiru:settings-backup', guardSettingsChannel(() => {
  try {
    const adv = settings.get().advanced || {};
    const p = settingsGuard.backup(settings.file, backupDir, adv.backupCount);
    return p ? { ok: true, path: p } : { ok: false, error: 'nothing to back up yet' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}));
ipcMain.handle('shiru:settings-backups', () => settingsGuard.list(backupDir));
ipcMain.handle('shiru:settings-restore', guardSettingsChannel((_e, name) => {
  if (safeMode) throw new Error('safe mode is on - exit it first');
  const entry = settingsGuard.list(backupDir).find((b) => b.name === name);
  if (!entry) throw new Error('unknown backup: ' + String(name));
  backupBefore();
  const r = settingsGuard.restore(settings.file, entry.path, normalize, atomicWrite);
  settings.load();
  settings.emit();
  return { ok: true, warnings: r.warnings };
}));
ipcMain.handle('shiru:safe-state', () => ({ active: safeMode, file: settings.file }));
ipcMain.handle('shiru:safe-exit', guardSettingsChannel(() => {
  if (!safeMode) return { active: false };
  /* The stored file may be the corrupt one safe mode rescued us from: keep a
     copy before load()+set() replaces it. */
  let backup = null;
  try {
    const keep = (settings.get().advanced || {}).backupCount || 5;
    backup = settingsGuard.backup(settings.file, backupDir, keep);
  } catch (e) {
    logbus.write('warn', 'settings', 'safe-exit backup failed:', e.message);
  }
  settings.load();                        // bring the stored file back
  settings.set({ advanced: { safeMode: false } });
  safeMode = false;
  return { active: false, backup };
}));
// App/file facts for the About panel and the developer log view.
ipcMain.handle('shiru:app-info', () => ({
  name: app.getName(),
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  settingsFile: settings.file,
  configDir: settingsDir,
  backupDir,
}));
ipcMain.handle('shiru:registry-get', () => require('./settings-registry'));
ipcMain.handle('shiru:log-get', () => logbus.get());
ipcMain.handle('shiru:log-clear', guardSettingsChannel(() => { logbus.clear(); return true; }));

// About actions from the settings window: reveal settings.json's folder, or
// restart the island (systemd Restart=always brings it back; other windows
// close with this process).
ipcMain.handle('shiru:open-config', async () => {
  const fs = require('fs');
  let dir = path.dirname(settings.file);
  if (!fs.existsSync(dir)) dir = path.dirname(dir);
  const error = await shell.openPath(dir);
  return error ? { ok: false, error } : { ok: true };
});
ipcMain.handle('shiru:restart-island', () => {
  app.relaunch();
  app.exit(0);
  return { ok: true };
});

// Settings window: a normal application window (frameless, custom titlebar,
// taskbar, Alt-Tab). Window controls are exposed to the renderer via IPC so the
// in-app traffic-light buttons work; the renderer owns the unsaved-changes guard.
let settingsWin = null;
function isSettingsSender(event) {
  return !!(settingsWin && !settingsWin.isDestroyed() && event.sender === settingsWin.webContents);
}
function sendSettingsMaximizedState() {
  if (!settingsWin || settingsWin.isDestroyed()) return;
  const maximized = settingsWin.isMaximized();
  settingsWin.webContents.send(settingsWindow.CONTROL_IPC.maximizedChanged, maximized);
}
function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const workArea = (display && display.workArea) ? display.workArea : null;
  const saved = settingsWindow.readSavedBounds(settingsDir);
  const opts = settingsWindow.buildSettingsWindowOptions(
    workArea,
    saved,
    path.join(__dirname, 'preload.js')
  );
  settingsWin = new BrowserWindow(opts);
  settingsWin.loadFile(path.join(__dirname, 'settings-window', 'index.html'));
  settingsWin.once('ready-to-show', () => {
    if (!settingsWin || settingsWin.isDestroyed()) return;
    settingsWin.show();
    settingsWin.focus();
  });
  if (settings.get().advanced && settings.get().advanced.devTools) {
    settingsWin.webContents.openDevTools({ mode: 'detach' });
  }
  const saveBounds = () => {
    if (!settingsWin || settingsWin.isDestroyed()) return;
    if (settingsWin.isMinimized() || settingsWin.isFullScreen() || settingsWin.isMaximized()) return;
    const b = settingsWin.getBounds();
    settingsWindow.writeSavedBounds(settingsDir, b);
  };
  settingsWin.on('close', saveBounds);
  settingsWin.on('maximize', sendSettingsMaximizedState);
  settingsWin.on('unmaximize', sendSettingsMaximizedState);
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}
ipcMain.on('shiru:open-settings', () => openSettingsWindow());

// Frameless settings-window controls (renderer checks unsaved changes before close).
ipcMain.handle(settingsWindow.CONTROL_IPC.minimize, (event) => {
  if (!isSettingsSender(event) || !settingsWin || settingsWin.isDestroyed()) return false;
  settingsWin.minimize();
  return true;
});
ipcMain.handle(settingsWindow.CONTROL_IPC.maximizeToggle, (event) => {
  if (!isSettingsSender(event) || !settingsWin || settingsWin.isDestroyed()) return false;
  if (settingsWin.isMaximized()) settingsWin.unmaximize();
  else settingsWin.maximize();
  return settingsWin.isMaximized();
});
ipcMain.handle(settingsWindow.CONTROL_IPC.close, (event) => {
  if (!isSettingsSender(event) || !settingsWin || settingsWin.isDestroyed()) return false;
  // Renderer has already applied the unsaved-changes guard; close the window.
  settingsWin.close();
  return true;
});
ipcMain.handle(settingsWindow.CONTROL_IPC.isMaximized, (event) => {
  if (!isSettingsSender(event) || !settingsWin || settingsWin.isDestroyed()) return false;
  return settingsWin.isMaximized();
});



let win = null;
let currentDisplayId = null;
let currentDisplay = null;          // set at startup + on display changes (for poll rate)
let restartCursorPoll = () => {};   // replaced in window setup; restarts poll at new display's rate
let refreshPanelBounds = () => {};  // replaced in window setup; re-applies all-displays fullscreen on hotplug

/* Single-instance guard: the island normally runs as one systemd --user
   service, so a stray second launch must hand off to the running instance
   instead of fighting over org.freedesktop.Notifications. Acquire the lock
   before any window or daemon is created; if it is not acquired, quit and do
   nothing else (CommonJS top-level return ends this module). */
if (!app.requestSingleInstanceLock()) {
    console.log('[main] another instance is already running - quitting');
    app.quit();
    return;
}

// A second launch was redirected to us: reveal the existing island.
app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
});

function pickDisplay() {
    const displays = screen.getAllDisplays();
    // HDMI-A-1 is primary per Phase 1 audit. getPrimaryDisplay handles HDMI→eDP fallback.
    const primary = screen.getPrimaryDisplay();
    console.log('[main] displays:', displays.map(d => `${d.id}@${d.bounds.x},${d.bounds.y} ${d.bounds.width}x${d.bounds.height}@${d.displayFrequency}Hz${d.id === primary.id ? ' (primary)' : ''}`).join(' | '));
    return primary;
}

function positionIsland(display, w) {
    // Use the configured/fixed window width for placement. Never derive
    // position from live window geometry (stale after lock/unlock or hide).
    const width = (typeof w === 'number' && Number.isFinite(w) && w > 0) ? w : WINDOW_W;
    const pos = computePillPosition(display && display.bounds, width, settings.get().island);
    return [pos.x, pos.y];
}
// Kept for callers that only want the default placement.
function positionTopCenter(display, w) {
    return positionIsland(display, w);
}

function handleDisplayChange() {
    const d = pickDisplay();
    currentDisplay = d;
    restartCursorPoll();   // poll rate follows the (new) primary display's refresh
    if (win && !win.isDestroyed()) {
        const displayChanged = d.id !== currentDisplayId;
        currentDisplayId = d.id;
        // Always re-apply the configured position (never stale window geometry).
        // On lock/unlock the compositor may move the dock window or fire a
        // display-metrics-changed event with the same display id; both cases
        // must snap the island back to its configured placement.
        const [nx, ny] = positionTopCenter(d, WINDOW_W);
        const b = win.getBounds();
        if (displayChanged || b.x !== nx || b.y !== ny) {
            win.setPosition(nx, ny);
            console.log('[main] repositioned window to', nx, ny, 'on display', d.id, displayChanged ? '(display changed)' : '(position drift)');
        }
    }
    refreshPanelBounds();  // rebuild overlays around the island's current position
}

// 'screen' module can't be used before app ready (Electron 33 throws) — register inside.
app.whenReady().then(() => {
    screen.on('display-added', handleDisplayChange);
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-metrics-changed', handleDisplayChange);
});

// ── 4E-1.9-PRE diagnostics: GPU feature status + device ───────────────────────
app.whenReady().then(async () => {
    try {
        console.log('[GPU]', JSON.stringify(app.getGPUFeatureStatus()));
        const gi = await app.getGPUInfo('complete');
        console.log('[GPU device]', JSON.stringify(gi.gpuDevice));
        console.log('[GPU aux]', JSON.stringify(gi.auxAttributes));
        // GPU process initializes after the first window; sample steady state too.
        setTimeout(async () => {
            console.log('[GPU steady]', JSON.stringify(app.getGPUFeatureStatus()));
            try {
                const g2 = await app.getGPUInfo('complete');
                console.log('[GPU steady device]', JSON.stringify(g2.gpuDevice));
                console.log('[GPU steady aux]', JSON.stringify(g2.auxAttributes));
            } catch (e) { console.log('[GPU steady] failed:', e.message); }
        }, 6000);
    } catch (e) {
        console.log('[GPU] diagnostics failed:', e.message);
    }
});

app.whenReady().then(() => {
    const display = pickDisplay();
    currentDisplayId = display.id;
    currentDisplay = display;

    const fs = require('fs');
    const { spawn, execFile, spawnSync } = require('child_process');
    const W = 900, H = 700;
    const [winX, winY] = positionTopCenter(display, W);

    /* Phase 7: X11 input-shape control (Linux/XWayland). The X server only
       updates XQueryPointer / delivers pointer events while the pointer is over
       a real X11 input region; when the island window is click-through and the
       desktop below is native Wayland, XQueryPointer freezes and hovering the
       hidden strip stops working. Instead, keep the full window bounding box
       for rendering, and set only ShapeInput to the union of the renderer's
       reported capturable rects (strip when hidden, island zone when visible,
       full window while a panel/banner is open). Outside those rects clicks and
       hover pass through natively, without cursor polling. */
    const shapeHelperBin = path.join(__dirname, 'xinputregion');
    const skipHelperBin = path.join(__dirname, 'x11skip');
    let shapeMode = fs.existsSync(shapeHelperBin);
    let appClosing = false;
    let inputShapeBusy = false;
    let inputShapePending = null;
    let capturableRects = [];      // [{ x, y, width, height }] in WINDOW-LOCAL coordinates
    let isCapturing = false;       // current state of setIgnoreMouseEvents (cursor-poll fallback only)
    let panelOpen = false;         // panel/banner open -> full-window shape/capture + overlays

    function nativeXid() {
        if (!win || win.isDestroyed()) return null;
        try {
            const h = win.getNativeWindowHandle();
            if (!h || h.length < 4) return null;
            const xid = h.readUInt32LE(0);
            return xid || null;
        } catch (e) { return null; }
    }
    /* Phase 7: a dock window is out of the Overview but still carries no
       SKIP_TASKBAR state, so the Plasma task manager lists it as an
       "electron / Dynamic Island" app. Merge the skip atoms in directly
       (Electron's setSkipTaskbar does not stick for dock windows). */
    function applySkipStates(w) {
        if (!skipHelperBin || !fs.existsSync(skipHelperBin) || !w || w.isDestroyed()) return;
        try {
            const h = w.getNativeWindowHandle();
            if (!h || h.length < 4) return;
            const xid = h.readUInt32LE(0);
            if (!xid) return;
            spawnSync(skipHelperBin, [String(xid)], { timeout: 1500, stdio: 'ignore' });
        } catch (e) {
            console.log('[main] x11skip failed:', e.message);
        }
    }
    function shapeArgs(rects) {
        const xid = nativeXid();
        if (!xid) return null;
        const args = [String(xid)];
        for (const r of (Array.isArray(rects) ? rects : [])) {
            if (!r) continue;
            const x = Math.round(Number(r.x) || 0);
            const y = Math.round(Number(r.y) || 0);
            const w = Math.min(65535, Math.round(Number(r.width) || 0));
            const h = Math.min(65535, Math.round(Number(r.height) || 0));
            if (w <= 0 || h <= 0) continue;
            args.push(String(x), String(y), String(w), String(h));
        }
        return args;
    }
    function applyInputShapeSync(rects) {
        const args = shapeArgs(rects);
        if (!args) return false;
        try {
            const r = spawnSync(shapeHelperBin, args, { timeout: 1500, stdio: 'ignore' });
            if (r.error) { console.log('[main] input-shape helper error:', r.error.message); return false; }
            if (r.status !== 0) { console.log('[main] input-shape helper exit', r.status); return false; }
            return true;
        } catch (e) {
            console.log('[main] input-shape helper failed:', e.message);
            return false;
        }
    }
    function pumpInputShape() {
        if (!shapeMode || inputShapeBusy || inputShapePending === null) return;
        const rects = inputShapePending;
        inputShapePending = null;
        const args = shapeArgs(rects);
        if (!args) return;
        inputShapeBusy = true;
        execFile(shapeHelperBin, args, { timeout: 2000 }, (err) => {
            inputShapeBusy = false;
            if (err && shapeMode && !appClosing && win && !win.isDestroyed()) {
                console.log('[main] input-shape helper failed:', err.message);
                fallbackToCursorPolling();
                return;
            }
            pumpInputShape();
        });
    }
    function applyInputShape(rects) {
        if (!shapeMode) return;
        inputShapePending = Array.isArray(rects)
            ? rects.map(r => ({ x: r.x, y: r.y, width: r.width, height: r.height }))
            : [];
        pumpInputShape();
    }
    function fallbackToCursorPolling() {
        if (!shapeMode) return;
        shapeMode = false;
        inputShapePending = null;
        console.log('[main] input-shape helper unavailable — falling back to cursor polling');
        try { if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(true, { forward: false }); } catch (e) {}
        isCapturing = false;
        startCursorHelper();
        startCursorPoll();
        pollCursor();
    }

    win = new BrowserWindow({
        x: winX, y: winY,
        width: W, height: H,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        resizable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        focusable: true,
        show: false,
        title: 'shiru-island',
        /* Phase 7: a system widget, not an app window. _NET_WM_WINDOW_TYPE_DOCK
           is what KDE panels/plasmoids use: KWin keeps it out of the Overview,
           the task switcher and the pager, while clicks/hover/focus still work.
           (Verified live: type DOCK keeps bell clicks, focus and Escape.) */
        type: 'dock',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
        },
    });
    const islandAlwaysOnTop = () => (settings.get().island || {}).alwaysOnTop !== false;
    win.setAlwaysOnTop(islandAlwaysOnTop(), 'screen-saver');
    win.setTitle('shiru-island');
    /* KDE Wayland can ignore the constructor's skipTaskbar/alwaysOnTop; re-apply
       once the window exists and make it a persistent widget on every workspace. */
    win.once('ready-to-show', () => {
        win.setSkipTaskbar(true);
        win.setAlwaysOnTop(islandAlwaysOnTop(), 'screen-saver');
        try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) { console.log('[main] setVisibleOnAllWorkspaces failed:', e.message); }
        /* Apply the initial input region BEFORE showing: nothing but the
           renderer's first reported hover/capturable rects may ever capture. */
        if (shapeMode && !applyInputShapeSync(capturableRects)) {
            fallbackToCursorPolling();
        }
        if (!shapeMode) {
            try { win.setIgnoreMouseEvents(true, { forward: false }); } catch (e) {}
        }
        /* show without taking keyboard focus: the island is a widget, not an app.
           Clicking it still focuses it (focusable stays true for panels/Escape). */
        win.showInactive();
        applySkipStates(win);
        /* KWin/Electron can rewrite _NET_WM_STATE right after mapping: re-apply once. */
        setTimeout(() => applySkipStates(win), 800);
        console.log('[main] window ready: skipTaskbar re-applied, shown inactive, input mode:', shapeMode ? 'x11-shape' : 'cursor-poll');
    });

    win.webContents.on('did-fail-load', (e, code, desc) => {
        console.error('[main] did-fail-load', code, desc);
    });
    win.webContents.on('console-message', (e, level, message) => {
        console.log('[renderer]', message);
    });

    console.log(`[main] window ${W}x${H} at ${winX},${winY} on display ${display.id} (${display.bounds.width}x${display.bounds.height})`);
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

    // ── System daemons (Phase 4E-2a/2b) ─────────────────────────────────────
    // Notifications (org.freedesktop.Notifications server) and MPRIS media
    // tracking run in the main process and talk to the renderer over IPC.
    // init() is idempotent: a renderer reload only refreshes the target
    // webContents, it never re-registers ipcMain handlers.
    const DAEMONS = ['status', 'notifications', 'mpris', 'bluetooth', 'storage', 'system', 'transfers', 'updates', 'privacy', 'lock', 'sysmon', 'clipboard', 'calendar'];
    let daemonsStopped = false;
    // Real shutdown only (window closed / app quit): each daemon's stop() is
    // idempotent and clears its own timers, watchers, D-Bus listeners and
    // child-friendly state. Never called on hide/reload/restart paths.
    function stopDaemons() {
        if (daemonsStopped) return;
        daemonsStopped = true;
        for (const name of DAEMONS) {
            try {
                const d = require('./daemon/' + name);
                if (typeof d.stop === 'function') d.stop();
            } catch (e) {
                console.error('[main] daemon stop failed:', name, '-', e && e.stack ? e.stack : e);
            }
        }
    }
    app.on('before-quit', stopDaemons);
app.on('will-quit', () => {
    try { globalShortcut.unregisterAll(); } catch (e) {}
    if (settingsWatch) { settingsWatch.stop(); settingsWatch = null; }
    /* advanced.telemetry: LOCAL session log only - the in-app log stream is
       written next to settings.json on quit. Nothing leaves this machine. */
    try {
        if (settings.get().advanced.telemetry) {
            const text = logbus.get().map(l => new Date(l.at).toISOString() + ' ' + l.level + ' [' + l.scope + '] ' + l.text).join('\n') + '\n';
            fsTop.writeFileSync(path.join(settingsDir, 'session.log'), text, { mode: 0o600 });
        }
    } catch (_) {}
    logbus.stop();
});
    win.webContents.on('did-finish-load', () => {
        logbus.init(win.webContents);
        logbus.configure(settings.get());
        /* system.daemonRetries: a daemon whose init throws is retried with a
           short backoff before it is reported as failed. init() is idempotent,
           so a retry never double-registers handlers. */
        const maxRetries = Math.max(0, Math.min(5, Number(settings.get().system && settings.get().system.daemonRetries) || 0));
        const startDaemon = (name, tries, retried) => {
            try {
                require('./daemon/' + name).init(win.webContents);
                if (retried) {
                    // configure() already ran for the failed attempt: apply it again
                    const d = require('./daemon/' + name);
                    if (typeof d.configure === 'function') d.configure(settings.get());
                }
                return true;
            } catch (e) {
                if (tries > 0 && win && !win.isDestroyed()) {
                    console.error('[main] daemon init failed:', name, '- retrying:', e && e.message);
                    setTimeout(() => startDaemon(name, tries - 1, true), 500);
                    return false;
                }
                console.error('[main] daemon init failed:', name, '-', e && e.stack ? e.stack : e);
                try { require('./daemon/status').report(name, 'error', (e && e.message) || String(e)); } catch (_) {}
                return false;
            }
        };
        for (const name of DAEMONS) startDaemon(name, maxRetries);
        /* daemons that poll only while a feature is on get the current settings
           now and again on every change */
        const configureDaemons = (value) => {
            for (const name of DAEMONS) {
                try {
                    const d = require('./daemon/' + name);
                    if (typeof d.configure === 'function') d.configure(value);
                } catch (e) {}
            }
        };
        configureDaemons(settings.get());
        settings.onChange(configureDaemons);
        /* global shortcuts: re-registered on every settings change */
        const registerShortcuts = (value) => {
            try { globalShortcut.unregisterAll(); } catch (e) {}
            const sc = (value && value.shortcuts) || {};
            if (!sc.enabled) return;
            for (const action of ['mute', 'table', 'focus']) {
                const acc = sc[action];
                if (!acc) continue;
                try {
                    const ok = globalShortcut.register(acc, () => {
                        if (win && !win.isDestroyed()) win.webContents.send('shiru:shortcut', { action });
                    });
                    if (!ok) console.log('[main] shortcut not available:', action, acc);
                } catch (e) {
                    console.log('[main] shortcut failed:', action, acc, '-', e.message);
                }
            }
            console.log('[main] shortcuts registered:', globalShortcut.getAccelerators ? JSON.stringify(Object.keys(globalShortcut.getAccelerators())) : '');
        };
        registerShortcuts(settings.get());
        settings.onChange(registerShortcuts);
    });

    // ── Click-through (Phase 4E-1.7, input-shape fix in Phase 7) ─────────────
    // The 900x700 transparent window must only capture clicks inside the island
    // pill (visible) or the hover strip (hidden). Everything else passes through
    // to apps behind. Preferred path: ShapeInput is restricted to the renderer's
    // capturable rects via the xinputregion helper (also keeps hover working
    // when the desktop below is native Wayland). Fallback: poll the physical
    // cursor and toggle setIgnoreMouseEvents (cursorpos helper, XQueryPointer).
    // `forward: true` is a no-op on Linux and is not relied on.
    // Tradeoff: click-outside-to-close no longer reaches the island — panels
    // close via the same anchor icon (toggle), the × button, or Escape.
    if (!shapeMode) win.setIgnoreMouseEvents(true, { forward: false });

    // Cursor position source (fallback only): Electron's screen.getCursorScreenPoint()
    // is FROZEN on Linux while the window ignores mouse events (it only updates
    // from pointer events the app itself receives — chicken-and-egg). Poll the
    // live X11 pointer via the cursorpos helper (XQueryPointer) instead. Note
    // that XQueryPointer itself is stale over native Wayland surfaces when no
    // X11 input region is under the cursor — which is why input-shaping is the
    // primary mechanism and this path is only a compatibility fallback.
    let cursorPos = null;
    let cursorPosAt = 0;         // last helper sample timestamp; stale data must never freeze capture
    let cursorHelper = null;
    let cursorRespawnT = null;
    const helperBin = path.join(__dirname, 'cursorpos');
    function startCursorHelper() {
        if (cursorHelper || appClosing || !fs.existsSync(helperBin)) return;
        try {
            cursorHelper = spawn(helperBin, [], { stdio: ['ignore', 'pipe', 'inherit'] });
            let buf = '';
            cursorHelper.stdout.setEncoding('utf8');
            cursorHelper.stdout.on('data', (chunk) => {
                buf += chunk;
                let nl;
                while ((nl = buf.indexOf('\n')) >= 0) {
                    const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
                    const m = line.match(/^(-?\d+) (-?\d+)$/);
                    if (m) { cursorPos = { x: parseInt(m[1], 10), y: parseInt(m[2], 10) }; cursorPosAt = Date.now(); }
                }
            });
            cursorHelper.on('error', (e) => { console.log('[main] cursorpos helper error:', e.message); });
            cursorHelper.on('exit', () => {
                console.log('[main] cursorpos helper exited — respawning; screen API meanwhile');
                cursorHelper = null;
                cursorPos = null;
                if (!appClosing && win && !win.isDestroyed()) {
                    clearTimeout(cursorRespawnT);
                    cursorRespawnT = setTimeout(startCursorHelper, 1000);
                }
            });
            console.log('[main] cursorpos helper started');
        } catch (e) {
            console.log('[main] cursorpos helper spawn failed, using screen API:', e.message);
            cursorHelper = null;
        }
    }
    if (!shapeMode) {
        if (fs.existsSync(helperBin)) startCursorHelper();
        else console.log('[main] cursorpos helper missing — using screen API (cursor poll may stall on Wayland)');
    } else {
        console.log('[main] input-shape input region active via xinputregion helper');
    }

    // Listen for bounds from renderer (primary window only — overlays ignored).
    // Renderer sends { rects: [...], hidden } so the pill and toast can each
    // capture independently without unioning into a big dead zone.
    ipcMain.on('shiru:click-bounds', (event, bounds) => {
        if (event.sender !== win.webContents) return;
        capturableRects = Array.isArray(bounds && bounds.rects) ? bounds.rects : (bounds ? [bounds] : []);
        console.log('[main] click-bounds', JSON.stringify(capturableRects));
        if (shapeMode && !panelOpen) applyInputShape(capturableRects);
    });

    // Poll cursor at the current display's frame interval (120Hz -> 8ms,
    // 60Hz -> 17ms; 50ms fallback if frequency unknown) — toggle
    // ignoreMouseEvents based on whether cursor is inside any capturable rect.
    // Poll rate follows hotplug/mode changes via restartCursorPoll().
    let cursorPoll = null;
    let outsideSince = 0;
    function setIgnoreMouse (ignore) {
        try {
            if (!win || win.isDestroyed()) return;
            if (ignore) win.setIgnoreMouseEvents(true, { forward: false });
            else win.setIgnoreMouseEvents(false);
        } catch (e) { console.log('[main] setIgnoreMouseEvents failed:', e.message); }
    }
    function pollCursor() {
        if (shapeMode) return;   // X11 input region handles click-through + hover
        if (panelOpen) return;   // modal overlay: whole window captures, poll resumes after close
        if (!win || win.isDestroyed()) return;
        if (!capturableRects.length) {
            if (isCapturing) {
                isCapturing = false;
                setIgnoreMouse(true);
            }
            return;
        }
        /* A dead/stalled helper used to leave cursorPos frozen forever, so the
           poll never saw the cursor reach the island and every click fell
           through. Restart it when samples stop; use the screen API meanwhile. */
        if (cursorHelper && cursorPosAt && Date.now() - cursorPosAt > 1000) {
            console.log('[main] cursorpos stale — restarting helper');
            const dead = cursorHelper;
            cursorHelper = null;
            cursorPos = null;
            cursorPosAt = 0;
            try { dead.kill(); } catch (e) {}
        }
        const fresh = cursorPos && Date.now() - cursorPosAt < 1000;
        const pt = fresh ? cursorPos : screen.getCursorScreenPoint();   // { x, y } screen coords (helper preferred)
        const wb = win.getBounds();                         // { x, y, width, height } in screen coordinates
        // Cursor in window-local coords
        const lx = pt.x - wb.x;
        const ly = pt.y - wb.y;
        // Is cursor inside any capturable rect (viewport-relative == window-local since renderer fills window)?
        const inside = capturableRects.some(r =>
            lx >= r.x && lx <= r.x + r.width &&
            ly >= r.y && ly <= r.y + r.height
        );
        /* Hysteresis: engage capture immediately, but only disengage after the
           cursor has been outside for a few polls. Prevents a one-frame miss
           (morph, poll jitter, stale helper sample) from making the island
           click-through right when the user aims at an icon. */
        if (inside) {
            outsideSince = 0;
            if (!isCapturing) {
                isCapturing = true;
                console.log('[main] cursor inside -> capture ON', JSON.stringify({lx, ly, capturableRects}));
                setIgnoreMouse(false);
            }
        } else {
            if (!outsideSince) outsideSince = Date.now();
            if (isCapturing && Date.now() - outsideSince > 150) {
                isCapturing = false;
                console.log('[main] cursor outside -> click-through ON', JSON.stringify({lx, ly, capturableRects}));
                setIgnoreMouse(true);
            }
        }
    }
    function startCursorPoll() {
        if (shapeMode) return;
        if (cursorPoll) clearInterval(cursorPoll);
        const hz = currentDisplay && currentDisplay.displayFrequency;
        const ms = hz > 0 ? Math.max(4, Math.round(1000 / hz)) : 50;
        cursorPoll = setInterval(pollCursor, ms);
        console.log(`[main] cursor poll every ${ms}ms (display ${hz ? hz.toFixed(2) : '?'}Hz)`);
    }
    restartCursorPoll = () => { if (!shapeMode) startCursorPoll(); };
    if (!shapeMode) startCursorPoll();

    // ── Panel/banner open: per-display overlay windows + forced capture (Phase 4E-1.9) ──
    // Revised approach (resize-to-fullscreen caused a ~1s stretched-buffer
    // artifact: during XWayland reconfigure the old 900px buffer was presented
    // unscaled at the new origin, shifting the pill ~500px until the new frame
    // arrived). The island window therefore NEVER resizes. While a panel/banner
    // is open:
    //  - primary window forces capture over its 900x700 rect (clicks outside
    //    the pill hit the document pointerdown handler and close the panel)
    //  - on the primary display, transparent click-catchers are placed in the
    //    strips AROUND the island window, leaving a hole exactly over it. They
    //    never overlap the panel, so controls stay clickable regardless of
    //    stacking order.
    //  - other displays get one full-screen click-catcher each.
    // A click on a catcher forwards close to the primary renderer (modal
    // tradeoff: the closing click is swallowed everywhere).
    // IPC from non-primary (overlay) renderers is ignored via sender guards.
    let overlayWins = [];
    let closeTimer = null;
    function destroyOverlays() {
        for (const o of overlayWins) { if (!o.isDestroyed()) o.destroy(); }
        overlayWins = [];
    }
    function createOverlays() {
        destroyOverlays();
        /* island.multiMonitor = false keeps the click-catcher overlays on the
           island's own display only. */
        const multi = (settings.get().island || {}).multiMonitor !== false;
        const displays = multi ? screen.getAllDisplays() : [currentDisplay || screen.getPrimaryDisplay()];
        const island = (win && !win.isDestroyed()) ? win.getBounds() : null;

        function makeOverlay(x, y, w, h) {
            if (w <= 0 || h <= 0) return;
            const o = new BrowserWindow({
                x, y, width: w, height: h,
                frame: false, transparent: true, backgroundColor: '#00000000',
                hasShadow: false, resizable: false, skipTaskbar: true,
                alwaysOnTop: true, focusable: false, show: false,
                type: 'dock',   // never listed as an app window (Phase 7)
                webPreferences: {
                    preload: path.join(__dirname, 'preload.js'),
                    contextIsolation: true,
                    nodeIntegration: false,
                    backgroundThrottling: false,
                },
            });
            // Above normal apps but NOT over the island window: on the primary
            // display these are strips around the island (a hole over it), so
            // panel controls stay clickable. Secondary displays get a full cover.
            o.setAlwaysOnTop(true, 'floating');
            o.setIgnoreMouseEvents(true, { forward: false });
            applySkipStates(o);   // never listed as an app window (Phase 7)
            o.__ready = false;          // page loaded, safe to show
            o.__showWhenReady = false;  // panel opened while the page was loading
            // Dedicated transparent click-catcher: no island UI, no simulation,
            // no timers, and no chance of a duplicate pill/toast on this display.
            o.loadFile(path.join(__dirname, 'renderer', 'overlay.html'));
            o.webContents.on('did-finish-load', () => {
                if (o.isDestroyed()) return;
                o.__ready = true;
                if (o.__showWhenReady || panelOpen) {
                    o.__showWhenReady = false;
                    o.setIgnoreMouseEvents(false);
                    o.showInactive();
                }
            });
            overlayWins.push(o);
        }

        for (const d of displays) {
            const db = d.bounds;
            // Hole = intersection of the island window with this display.
            let hole = null;
            if (island) {
                const x1 = Math.max(db.x, island.x);
                const y1 = Math.max(db.y, island.y);
                const x2 = Math.min(db.x + db.width, island.x + island.width);
                const y2 = Math.min(db.y + db.height, island.y + island.height);
                if (x2 > x1 && y2 > y1) hole = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
            }
            if (!hole) {
                // No island window on this display: one full-screen click-catcher.
                makeOverlay(db.x, db.y, db.width, db.height);
                continue;
            }
            // Left/right strips run the full display height; top/bottom fill the
            // hole's width. Together they cover everything except the island.
            const right = db.x + db.width, bottom = db.y + db.height;
            makeOverlay(db.x, db.y, hole.x - db.x, db.height);
            makeOverlay(hole.x + hole.width, db.y, right - (hole.x + hole.width), db.height);
            makeOverlay(hole.x, db.y, hole.width, hole.y - db.y);
            makeOverlay(hole.x, hole.y + hole.height, hole.width, bottom - (hole.y + hole.height));
        }
        console.log('[main] overlays ready:', overlayWins.length, 'window(s) for', displays.length, 'display(s):', displays.map(d => d.id).join(','));
    }
    function setOverlaysCapturing(on) {
        for (const o of overlayWins) {
            if (o.isDestroyed()) continue;
            if (on) {
                // Never show a catcher before its click-catcher page has loaded,
                // otherwise clicks can fall through during the first frames.
                if (o.__ready) { o.setIgnoreMouseEvents(false); o.showInactive(); }
                else o.__showWhenReady = true;
            } else {
                o.__showWhenReady = false;
                o.setIgnoreMouseEvents(true, { forward: false });
                o.hide();
            }
        }
    }
    createOverlays();
    // Rebuild overlays on hotplug; re-apply capture if a panel is currently open
    refreshPanelBounds = () => { createOverlays(); if (panelOpen) setOverlaysCapturing(true); };

    /* island.* knobs that belong to the main process: position/margins,
       always-on-top, click-through and multi-monitor overlays. Applied on
       start and on every settings change (cheap no-ops are guarded). */
    let lastIslandPos = '';
    let lastAlwaysOnTop = null;
    let lastMultiMonitor = (settings.get().island || {}).multiMonitor !== false;
    function applyIslandSettings () {
        if (!win || win.isDestroyed()) return;
        const isl = settings.get().island || {};
        const d = currentDisplay || screen.getPrimaryDisplay();
        const [nx, ny] = positionIsland(d, WINDOW_W);
        const posKey = nx + ',' + ny;
        if (posKey !== lastIslandPos) {
            lastIslandPos = posKey;
            win.setPosition(nx, ny);
        }
        const onTop = isl.alwaysOnTop !== false;
        if (onTop !== lastAlwaysOnTop) {
            lastAlwaysOnTop = onTop;
            win.setAlwaysOnTop(onTop, 'screen-saver');
        }
        /* clickThrough=false means the whole window is interactive again:
           the transparent area then captures too (the user asked for it). */
        if (isl.clickThrough === false) {
            // the whole window captures again (no click-through)
            if (shapeMode) applyInputShape([{ x: 0, y: 0, width: W, height: H }]);
            else setIgnoreMouse(false);
        } else if (!panelOpen) {
            if (shapeMode) applyInputShape(capturableRects);
            else pollCursor();
        }
        const multi = isl.multiMonitor !== false;
        if (multi !== lastMultiMonitor) {
            lastMultiMonitor = multi;
            createOverlays();
            if (panelOpen) setOverlaysCapturing(true);
        }
    }
    settings.onChange(applyIslandSettings);
    applyIslandSettings();

    // Re-assert position on unlock: the compositor can move the dock window
    // while the session is locked (KWin/XWayland), and no display-id change
    // may fire. Position is computed from settings + current display bounds
    // (never stale window geometry).
    try {
        const lockd = require('./daemon/lock');
        if (typeof lockd.onChange === 'function') {
            lockd.onChange((locked) => {
                if (locked || !win || win.isDestroyed()) return;
                const d = currentDisplay || pickDisplay();
                const [nx, ny] = positionTopCenter(d, WINDOW_W);
                const b = win.getBounds();
                if (b.x !== nx || b.y !== ny) {
                    win.setPosition(nx, ny);
                    console.log('[main] repositioned window after unlock to', nx, ny, 'on display', d.id);
                }
                refreshPanelBounds();
            });
        }
    } catch (e) { console.log('[main] lock position hook failed:', e.message); }

    ipcMain.on('shiru:overlay-click', (event) => {
        if (!overlayWins.some(o => !o.isDestroyed() && o.webContents === event.sender)) return;
        console.log('[main] overlay click -> closing panel/banner');
        if (win && !win.isDestroyed()) {
            win.webContents.executeJavaScript(`if(S.panel)closePanel(); else if(S.banner)dismissBanner(); 'closed-via-overlay'`).catch(() => {});
        }
    });

    ipcMain.on('shiru:panel-state', (event, open) => {
        if (event.sender !== win.webContents) return;   // ignore overlay renderers
        if (open) {
            clearTimeout(closeTimer); closeTimer = null;
            if (!panelOpen) {
                panelOpen = true;
                // Full input region while a panel/banner is open: clicks outside
                // the pill hit the document pointerdown handler (or an overlay).
                if (shapeMode) {
                    applyInputShape([{ x: 0, y: 0, width: W, height: H }]);
                } else {
                    // Keep the poll's state in sync with the forced capture. Without
                    // this, a panel opened while isCapturing=false would never be
                    // released on close (poll sees false, assumes click-through is
                    // already on, and the whole window keeps eating clicks).
                    isCapturing = true;
                    setIgnoreMouse(false);
                }
                setOverlaysCapturing(true);
                console.log('[main] panel-open -> forced capture + overlays on (' + overlayWins.length + ')');
            }
        } else {
            if (panelOpen && !closeTimer) {
                // Wait for panel slide-out animation (400ms) before releasing.
                // Guard: never re-arm an already-pending timer (repeated false
                // sends must not starve the release).
                closeTimer = setTimeout(() => {
                    closeTimer = null;
                    panelOpen = false;
                    setOverlaysCapturing(false);
                    if (shapeMode) applyInputShape(capturableRects);
                    // Fallback: release immediately when the cursor is already
                    // outside the pill instead of waiting for the next poll tick.
                    else pollCursor();
                    console.log('[main] panel closed -> overlays off, input region/cursor poll restored');
                }, 450);
            }
        }
    });

    win.on('closed', () => {
        appClosing = true;
        clearInterval(cursorPoll); cursorPoll = null;
        clearTimeout(cursorRespawnT);
        clearTimeout(closeTimer);
        inputShapePending = null;
        if (cursorHelper) { try { cursorHelper.kill(); } catch (e) {} cursorHelper = null; }
        destroyOverlays();
        stopDaemons();
    });

    win.on('closed', () => { win = null; });
});

app.on('window-all-closed', () => {
    app.quit();
});

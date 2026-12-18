const { app, BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');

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

let win = null;
let currentDisplayId = null;
let currentDisplay = null;          // set at startup + on display changes (for poll rate)
let restartCursorPoll = () => {};   // replaced in window setup; restarts poll at new display's rate
let refreshPanelBounds = () => {};  // replaced in window setup; re-applies all-displays fullscreen on hotplug

function pickDisplay() {
    const displays = screen.getAllDisplays();
    // HDMI-A-1 is primary per Phase 1 audit. getPrimaryDisplay handles HDMI→eDP fallback.
    const primary = screen.getPrimaryDisplay();
    console.log('[main] displays:', displays.map(d => `${d.id}@${d.bounds.x},${d.bounds.y} ${d.bounds.width}x${d.bounds.height}@${d.displayFrequency}Hz${d.id === primary.id ? ' (primary)' : ''}`).join(' | '));
    return primary;
}

function positionTopCenter(display, w) {
    const nx = display.bounds.x + Math.round((display.bounds.width - w) / 2);
    const ny = display.bounds.y; // top edge of display
    return [nx, ny];
}

function handleDisplayChange() {
    const d = pickDisplay();
    currentDisplay = d;
    restartCursorPoll();   // poll rate follows the (new) primary display's refresh
    if (win && d.id !== currentDisplayId) {
        currentDisplayId = d.id;
        const [nx, ny] = positionTopCenter(d, win.getBounds().width);
        win.setPosition(nx, ny);
        console.log('[main] display changed -> moved window to', nx, ny, 'on display', d.id);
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

    const W = 900, H = 700;
    const [winX, winY] = positionTopCenter(display, W);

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
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
        },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setTitle('shiru-island');
    /* KDE Wayland can ignore the constructor's skipTaskbar/alwaysOnTop; re-apply
       once the window exists and make it a persistent widget on every workspace. */
    win.once('ready-to-show', () => {
        win.setSkipTaskbar(true);
        win.setAlwaysOnTop(true, 'screen-saver');
        try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) { console.log('[main] setVisibleOnAllWorkspaces failed:', e.message); }
        /* show without taking keyboard focus: the island is a widget, not an app.
           Clicking it still focuses it (focusable stays true for panels/Escape). */
        win.showInactive();
        console.log('[main] window ready: skipTaskbar re-applied, shown inactive');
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
    win.webContents.on('did-finish-load', () => {
        require('./daemon/notifications').init(win.webContents);
        require('./daemon/mpris').init(win.webContents);
        require('./daemon/bluetooth').init(win.webContents);
        require('./daemon/storage').init(win.webContents);
        require('./daemon/system').init(win.webContents);
        require('./daemon/transfers').init(win.webContents);
        require('./daemon/updates').init(win.webContents);
        require('./daemon/privacy').init(win.webContents);
        require('./daemon/lock').init(win.webContents);
    });

    // ── Click-through (Phase 4E-1.7) ──────────────────────────────────────────
    // The 900x700 transparent window must only capture clicks inside the island
    // pill (visible) or the hover strip (hidden). Everything else passes through
    // to apps behind. Renderer reports the capturable rect over IPC; main polls
    // the physical cursor (50ms) and toggles setIgnoreMouseEvents. Note:
    // `forward: true` is a no-op on Linux and is not relied on.
    // Tradeoff: click-outside-to-close no longer reaches the island — panels
    // close via the same anchor icon (toggle), the × button, or Escape.
    win.setIgnoreMouseEvents(true, { forward: false });

    // Cursor position source: Electron's screen.getCursorScreenPoint() is FROZEN
    // on Linux while the window ignores mouse events (it only updates from
    // pointer events the app itself receives — chicken-and-egg, verified in
    // Phase 4E-1.7 testing). Poll the live X11 pointer via the cursorpos helper
    // (XQueryPointer, follows the real cursor through XWayland) instead.
    // Falls back to the Electron API if the helper is missing/crashes.
    const { spawn } = require('child_process');
    const fs = require('fs');
    let cursorPos = null;
    let cursorPosAt = 0;         // last helper sample timestamp; stale data must never freeze capture
    let cursorHelper = null;
    let cursorRespawnT = null;
    let appClosing = false;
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
    if (fs.existsSync(helperBin)) startCursorHelper();
    else console.log('[main] cursorpos helper missing — using screen API (cursor poll may stall on Wayland)');

    let capturableRects = [];      // [{ x, y, width, height }] in WINDOW-LOCAL coordinates
    let isCapturing = false;       // current state of setIgnoreMouseEvents
    let panelOpen = false;         // panel/banner open -> forced capture + overlays (4E-1.9)

    // Listen for bounds from renderer (primary window only — overlays ignored).
    // Renderer sends { rects: [...] } so the pill and toast can each capture
    // independently without unioning into a big dead zone.
    ipcMain.on('shiru:click-bounds', (event, bounds) => {
        if (event.sender !== win.webContents) return;
        capturableRects = Array.isArray(bounds && bounds.rects) ? bounds.rects : (bounds ? [bounds] : []);
        console.log('[main] click-bounds', JSON.stringify(capturableRects));
    });

    // Poll cursor at the current display's frame interval (120Hz -> 8ms,
    // 60Hz -> 17ms; 50ms fallback if frequency unknown) — toggle
    // ignoreMouseEvents based on whether cursor is inside any capturable rect.
    // Poll rate follows hotplug/mode changes via restartCursorPoll().
    let cursorPoll = null;
    let outsideSince = 0;
    function pollCursor() {
        if (panelOpen) return;   // modal overlay: whole window captures, poll resumes after close
        if (!win || win.isDestroyed()) return;
        if (!capturableRects.length) {
            if (isCapturing) {
                isCapturing = false;
                win.setIgnoreMouseEvents(true, { forward: false });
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
                win.setIgnoreMouseEvents(false);
            }
        } else {
            if (!outsideSince) outsideSince = Date.now();
            if (isCapturing && Date.now() - outsideSince > 150) {
                isCapturing = false;
                console.log('[main] cursor outside -> click-through ON', JSON.stringify({lx, ly, capturableRects}));
                win.setIgnoreMouseEvents(true, { forward: false });
            }
        }
    }
    function startCursorPoll() {
        if (cursorPoll) clearInterval(cursorPoll);
        const hz = currentDisplay && currentDisplay.displayFrequency;
        const ms = hz > 0 ? Math.max(4, Math.round(1000 / hz)) : 50;
        cursorPoll = setInterval(pollCursor, ms);
        console.log(`[main] cursor poll every ${ms}ms (display ${hz ? hz.toFixed(2) : '?'}Hz)`);
    }
    restartCursorPoll = startCursorPoll;
    startCursorPoll();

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
        const displays = screen.getAllDisplays();
        const island = (win && !win.isDestroyed()) ? win.getBounds() : null;

        function makeOverlay(x, y, w, h) {
            if (w <= 0 || h <= 0) return;
            const o = new BrowserWindow({
                x, y, width: w, height: h,
                frame: false, transparent: true, backgroundColor: '#00000000',
                hasShadow: false, resizable: false, skipTaskbar: true,
                alwaysOnTop: true, focusable: false, show: false,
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
                // Keep the poll's state in sync with the forced capture. Without
                // this, a panel opened while isCapturing=false would never be
                // released on close (poll sees false, assumes click-through is
                // already on, and the whole window keeps eating clicks).
                isCapturing = true;
                win.setIgnoreMouseEvents(false);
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
                    // Release immediately when the cursor is already outside the
                    // pill instead of waiting for the next poll tick.
                    pollCursor();
                    console.log('[main] panel closed -> overlays off, cursor poll resumes');
                }, 450);
            }
        }
    });

    win.on('closed', () => { appClosing = true; clearInterval(cursorPoll); clearTimeout(cursorRespawnT); if (cursorHelper) cursorHelper.kill(); destroyOverlays(); });

    win.on('closed', () => { win = null; });
});

app.on('window-all-closed', () => {
    app.quit();
});

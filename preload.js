const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shiru', {
    // Click-through bounds (Phase 4E-1.7): renderer reports its capturable rect
    reportClickBounds: (bounds) => ipcRenderer.send('shiru:click-bounds', bounds),
    // Panel/banner open state (Phase 4E-1.9): overlay windows + forced capture
    reportPanelState: (open) => ipcRenderer.send('shiru:panel-state', open),
    // Overlay windows (non-primary displays) forward clicks here (4E-1.9 revised)
    reportOverlayClick: () => ipcRenderer.send('shiru:overlay-click'),
    // Notifications (Phase 4E-2a): daemon pushes, renderer commands
    onNotify: (cb) => ipcRenderer.on('shiru:notify', (_e, n) => cb(n)),
    onNotifyClose: (cb) => ipcRenderer.on('shiru:notify-close', (_e, msg) => cb(msg)),
    notifyDismiss: (dbusId) => ipcRenderer.send('shiru:notify-dismiss', dbusId),
    notifyAction: (dbusId, actionId) => ipcRenderer.send('shiru:notify-action', { dbusId, actionId }),
    notifyClearAll: () => ipcRenderer.send('shiru:notify-clear-all'),
    // Media (Phase 4E-2b): MPRIS state pushes + transport commands
    onMediaState: (cb) => ipcRenderer.on('shiru:media-state', (_e, state) => cb(state)),
    mediaCommand: (cmd, value) => ipcRenderer.send('shiru:media-command', { cmd, value }),
    // Bluetooth / storage / system (Phase 4E-2c)
    onBtState: (cb) => ipcRenderer.on('shiru:bt-state', (_e, state) => cb(state)),
    btCommand: (cmd) => ipcRenderer.send('shiru:bt-command', cmd),
    onStorageState: (cb) => ipcRenderer.on('shiru:storage-state', (_e, state) => cb(state)),
    onSysState: (cb) => ipcRenderer.on('shiru:sys-state', (_e, state) => cb(state)),
    onSysmonState: (cb) => ipcRenderer.on('shiru:sysmon-state', (_e, state) => cb(state)),
    onClipboardState: (cb) => ipcRenderer.on('shiru:clipboard-state', (_e, state) => cb(state)),
    onCalendarState: (cb) => ipcRenderer.on('shiru:calendar-state', (_e, state) => cb(state)),
    clipboardCommand: (cmd) => ipcRenderer.send('shiru:clipboard-command', cmd),
    // Transfers / updates / privacy / lock (Phase 4E-2d)
    onTransfersState: (cb) => ipcRenderer.on('shiru:transfers-state', (_e, s) => cb(s)),
    transferCommand: (cmd) => ipcRenderer.send('shiru:transfer-command', cmd),
    onUpdatesState: (cb) => ipcRenderer.on('shiru:updates-state', (_e, s) => cb(s)),
    openUpdates: () => ipcRenderer.send('shiru:open-updates'),
    onPrivacyState: (cb) => ipcRenderer.on('shiru:privacy-state', (_e, s) => cb(s)),
    onLockState: (cb) => ipcRenderer.on('shiru:lock-state', (_e, s) => cb(s)),
    // Settings store (main process): get/set/reset/import/export + live changes
    getSettings: () => ipcRenderer.invoke('shiru:settings-get'),
    setSettings: (partial) => ipcRenderer.invoke('shiru:settings-set', partial),
    resetSettings: () => ipcRenderer.invoke('shiru:settings-reset'),
    exportSettings: () => ipcRenderer.invoke('shiru:settings-export'),
    importSettings: (json) => ipcRenderer.invoke('shiru:settings-import', json),
    onSettingsChanged: (cb) => ipcRenderer.on('shiru:settings-changed', (_e, s) => cb(s)),
    // Registry metadata, defaults and dry-run validation (Part 6): the
    // settings window renders from the registry and can preview a value
    // (clamped/rounded) without writing it.
    getRegistry: () => ipcRenderer.invoke('shiru:registry-get'),
    getDefaults: () => ipcRenderer.invoke('shiru:settings-defaults'),
    validateSettings: (raw) => ipcRenderer.invoke('shiru:settings-validate', raw),
    // Rotating backups + restore, and app/file facts for About.
    backupSettings: () => ipcRenderer.invoke('shiru:settings-backup'),
    listBackups: () => ipcRenderer.invoke('shiru:settings-backups'),
    restoreBackup: (name) => ipcRenderer.invoke('shiru:settings-restore', name),
    getAppInfo: () => ipcRenderer.invoke('shiru:app-info'),
    safeState: () => ipcRenderer.invoke('shiru:safe-state'),
    exitSafeMode: () => ipcRenderer.invoke('shiru:safe-exit'),
    // Data-source availability: honest unavailable states, never fake data.
    onStatusState: (cb) => ipcRenderer.on('shiru:status-state', (_e, s) => cb(s)),
    getStatus: () => ipcRenderer.invoke('shiru:status-get'),
    refreshStatus: () => ipcRenderer.send('shiru:status-refresh'),
    // In-app log stream (advanced.logLevel filters it, ipcTrace feeds it).
    onLogLine: (cb) => ipcRenderer.on('shiru:log-line', (_e, l) => cb(l)),
    getLog: () => ipcRenderer.invoke('shiru:log-get'),
    clearLog: () => ipcRenderer.invoke('shiru:log-clear'),
    openSettings: () => ipcRenderer.send('shiru:open-settings'),
    // About actions: open the settings folder / restart the island
    openConfigFolder: () => ipcRenderer.invoke('shiru:open-config'),
    restartIsland: () => ipcRenderer.invoke('shiru:restart-island'),
    // Frameless settings window controls (custom titlebar). No-ops when there is
    // no settings window; main process validates the sender.
    windowControls: {
        minimize: () => ipcRenderer.invoke('win:minimize'),
        maximize: () => ipcRenderer.invoke('win:maximize-toggle'),
        close: () => ipcRenderer.invoke('win:close'),
        isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
        onMaximizeChange: (cb) => {
            const handler = (_e, maximized) => cb(!!maximized);
            ipcRenderer.on('win:maximized-changed', handler);
            return () => ipcRenderer.removeListener('win:maximized-changed', handler);
        },
    },
    onShortcut: (cb) => ipcRenderer.on('shiru:shortcut', (_e, s) => cb(s)),
    _mock_ping: () => ipcRenderer.invoke('shiru:ping'),
});

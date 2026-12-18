<p align="center"><img src="assets/icon-192.png" width="112" alt="Shiru Dynamic Island icon"></p>

# Shiru Dynamic Island

**A Dynamic Island for Linux** - a top-center system widget for **Arch Linux + KDE Plasma 6 + Wayland**
(running through XWayland). Notifications, media (MPRIS), Bluetooth, storage, battery/Wi-Fi,
updates, privacy indicators and a focus timer - all in one solid dark pill with a breathing
neon-green outline. No app window: it runs as a systemd user service and behaves like a panel
widget, not an application.

[![Arch Linux](https://img.shields.io/badge/Arch%20Linux-AUR-1793d1?logo=archlinux&logoColor=white)](https://aur.archlinux.org/packages/shiru-island-git)
[![KDE Plasma 6](https://img.shields.io/badge/KDE%20Plasma-6-1d99f3?logo=kde&logoColor=white)](https://kde.org/plasma-desktop/)
[![Wayland](https://img.shields.io/badge/Wayland-XWayland-ffb000)](https://wayland.freedesktop.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-00D100.svg)](LICENSE)

![Peek](docs/screenshots/peek.png)

## Features

- 🔔 **Notification daemon** — owns `org.freedesktop.Notifications`; replaces Plasma popups with a banner + history panel, grouping, critical urgency, actions, per-row dismiss
- 🎵 **Media** — MPRIS pill: artwork color, timeline, seek, play/pause, prev/next
- 🔵 **Bluetooth** — connected devices, battery, connect/disconnect
- 💾 **Storage** — live `df`-accurate usage, per-volume bars, low-space warnings
- ⚡ **System** — battery/AC (UPower), Wi-Fi/VPN (NetworkManager) — no volume UI (KDE's OSD handles that)
- 📥 **Transfers** — `~/Downloads` watcher for partial downloads
- 🆕 **Updates** — `checkupdates` pill with snooze
- 🎙️ **Privacy** — mic (PipeWire), camera (fd scan), screen-share heuristic
- 🔒 **Lock** — hides on logind lock, resumes on unlock
- ⏱️ **Focus timer** — countdown pill, held notifications
- 🖥️ **Click-through** — only the visible pill captures clicks; everything else passes through
- 🚀 **Autostart** — systemd user service with `Restart=always`

## Screenshots

| Peek | Two-row | Panel | Critical banner |
|---|---|---|---|
| ![](docs/screenshots/peek.png) | ![](docs/screenshots/two-row.png) | ![](docs/screenshots/panel.png) | ![](docs/screenshots/banner-critical.png) |

## Installation (AUR)

    yay -S shiru-island-git

Then once:

    shiru-island-setup

- Status: `systemctl --user status shiru-island`
- Logs: `journalctl --user -u shiru-island -f`
- Restart: `systemctl --user restart shiru-island`
- Revert notifications to Plasma: `systemctl --user stop shiru-island && systemctl --user restart plasma-plasmashell`
- Uninstall: `systemctl --user disable --now shiru-island && sudo pacman -Rns shiru-island-git`

## Manual install from source

    git clone https://github.com/SHIRU-28/SHIRU-DYNAMIC-ISLAND-FOR-ARCH-LINUX-WAYLAND.git
    cd SHIRU-DYNAMIC-ISLAND-FOR-ARCH-LINUX-WAYLAND
    npm install
    gcc -O2 -o cursorpos cursorpos.c -lX11
    gcc -O2 -o xinputregion xinputregion.c -lX11 -lXext
    npm start

## Architecture

- **Electron** shell — transparent frameless window mapped as an X11 dock (`_NET_WM_WINDOW_TYPE_DOCK`), so KDE treats it as a system widget (no app entry in the Overview, task switcher or pager); click-through and hover via an X11 `ShapeInput` region (`xinputregion` helper, only the pill/hint-strip captures), with the legacy `XQueryPointer` cursor polling (`cursorpos`) as fallback
- **Renderer** — single HTML file ported from a browser prototype (CSS animations, states, panels, banners)
- **Daemons** (`daemon/`) — Node.js + `dbus-next`:
  - `notifications.js` — Freedesktop Notification server
  - `mpris.js` — media player tracker
  - `bluetooth.js` — BlueZ ObjectManager
  - `storage.js` — `df` parser
  - `system.js` — UPower + NetworkManager signals
  - `transfers.js` — `~/Downloads` watcher
  - `updates.js` — `checkupdates` poll
  - `privacy.js` — mic/cam/screen-share probes
  - `lock.js` — logind `LockedHint`

## Requirements

- Arch Linux with KDE Plasma 6 on Wayland (the app runs through XWayland)
- `electron`, `dbus-next` (installed by npm), `libx11`, `libxext`
- Optional runtime tools used when present: `pacman-contrib` (updates), `bluez`/`bluez-utils` (Bluetooth), `networkmanager` (Wi-Fi/VPN), `upower` (battery), `pipewire-pulse`/`pactl` (mic indicator)

## Known limitations

- Transfers: `org.kde.kuiserver` is defunct on current Plasma — only the `~/Downloads` watcher works
- Screen-share privacy detection is heuristic (untested live)
- USB mount transient is implemented but untested (no USB drive at test time)
- Electron 44 on the test machine ran software rendering; `electron39` keeps GPU compositing if animations feel choppy

## License

MIT — see [LICENSE](LICENSE).

## Credits

Research started with Quickshell, pivoted to Electron. Built with
[dbus-next](https://github.com/dbusjs/node-dbus-next) around a browser prototype that was
ported to QML first, then to Electron.

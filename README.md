<p align="center"><img src="assets/icon-192.png" width="112" alt="Shiru Dynamic Island icon"></p>

# Shiru Dynamic Island

**A Dynamic Island for Linux** - a top-center system widget for **Arch Linux + KDE Plasma 6 + Wayland**
(running through XWayland). Notifications, media (MPRIS), Bluetooth, storage, battery/Wi-Fi,
updates, privacy indicators and a focus timer - all in one solid dark pill with a breathing
neon-green outline (accent color and pill opacity are adjustable). No app window: it runs
as a systemd user service and behaves like a panel widget, not an application.

[![Arch Linux](https://img.shields.io/badge/Arch%20Linux-AUR-1793d1?logo=archlinux&logoColor=white)](https://aur.archlinux.org/packages/shiru-island-git)
[![KDE Plasma 6](https://img.shields.io/badge/KDE%20Plasma-6-1d99f3?logo=kde&logoColor=white)](https://kde.org/plasma-desktop/)
[![Wayland](https://img.shields.io/badge/Wayland-XWayland-ffb000)](https://wayland.freedesktop.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-00D100.svg)](LICENSE)

![Shiru Dynamic Island on KDE Plasma - top-center pill with media and notification pills](docs/screenshots/peek.png)

## What is a Dynamic Island for Linux?

A **Dynamic Island** is the pill-shaped, always-visible status area at the top of the
screen that expands into notifications, media controls and live activities. Shiru
Dynamic Island brings that idea to the Linux desktop: it is a top-center
**KDE Plasma widget** for **Arch Linux** that replaces the Plasma notification popup,
shows the current **MPRIS** media player, Bluetooth devices, storage, battery,
Wi-Fi/VPN, available **updates**, privacy indicators and a focus timer. It runs
through **XWayland** on **Wayland** and behaves like a panel/dock - not like an app.

## Features

- 🔔 **Notification daemon** — owns `org.freedesktop.Notifications`; replaces Plasma popups with a banner + history panel, grouping, critical urgency, actions, per-row dismiss; long bodies scroll with the wheel, Delete/Backspace dismisses a focused entry
- 🎵 **Media** — MPRIS pill: album artwork from `artUrl` (hashed-color fallback), timeline, seek, play/pause, prev/next
- 🔵 **Bluetooth** — connected devices, battery, connect/disconnect
- 💾 **Storage** — live `df`-accurate usage, per-volume bars, low-space warnings
- ⚡ **System** — battery/AC (UPower), Wi-Fi/VPN (NetworkManager) — no volume UI (KDE's OSD handles that)
- 📥 **Transfers** — `~/Downloads` watcher for partial downloads
- 🆕 **Updates** — `checkupdates` pill with snooze
- 🎙️ **Privacy** — mic (PipeWire), camera (fd scan), screen-share heuristic
- 🔒 **Lock** — hides on logind lock, resumes on unlock
- ⏱️ **Focus timer** — countdown pill, held notifications
- 🖥️ **Click-through** — only the visible pill captures clicks; everything else passes through
- 🎨 **Appearance** — gear in the pill opens a panel with accent color (6 swatches), glow intensity and pill opacity sliders, persisted in `~/.config/shiru-island/settings.json`
- 🚀 **Autostart** — systemd user service with `Restart=always`

## Screenshots

| Peek | Two-row | Panel | Critical banner |
|---|---|---|---|
| ![Island peek with media pill](docs/screenshots/peek.png) | ![Two-row island with transient pills](docs/screenshots/two-row.png) | ![Notification panel](docs/screenshots/panel.png) | ![Critical notification banner](docs/screenshots/banner-critical.png) |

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
    gcc -O2 -o x11skip x11skip.c -lX11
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

## FAQ

**Is this the same as the iPhone Dynamic Island?**
It is inspired by it. The iPhone version is a hardware cutout; this is a
software widget for the Linux desktop that expands from a pill into panels.

**Does it work on GNOME, Hyprland or other desktops?**
It is built and tested for KDE Plasma 6 on Wayland (through XWayland). Other
desktops are untested - the notification daemon and MPRIS parts are portable,
the window/input handling assumes KWin/Wayland.

**Is it a Wayland app?**
The island is an Electron/XWayland window because X11 input shaping gives exact
click-through regions; your desktop stays Wayland.

**Does it replace the Plasma notification popups?**
Yes - it owns `org.freedesktop.Notifications` while running. Stopping the
service returns notifications to Plasma.

**Where do updates come from?**
`checkupdates` (pacman-contrib). Clicking the updates pill opens Discover's
Update page.

**How do I hide it from the task bar?**
It already hides itself: the window is an X11 dock with skip-taskbar/switcher
states, so it never appears in the Overview, task bar or Alt-Tab.

## Known limitations

- Transfers: `org.kde.kuiserver` is defunct on current Plasma — only the `~/Downloads` watcher works
- Screen-share privacy detection is heuristic (untested live)
- USB mount transient is implemented but untested (no USB drive at test time)
- If animations feel choppy the GPU may be falling back to software rendering (check the `[GPU]` lines in the journal): the app requests GPU compositing, but some drivers still force software rendering

## License

MIT — see [LICENSE](LICENSE).

## Credits

Research started with Quickshell, pivoted to Electron. Built with
[dbus-next](https://github.com/dbusjs/node-dbus-next) around a browser prototype that was
ported to QML first, then to Electron.

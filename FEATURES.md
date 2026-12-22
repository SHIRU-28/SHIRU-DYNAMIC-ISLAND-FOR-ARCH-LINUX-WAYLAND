# FEATURES

Every user-facing feature of the island and how to check it. Check the list
before each commit - the project only goes up.

`npm test` = settings unit tests + visual harness states: `idle`, `banner`,
`panel-notifications`, `panel-appearance`, `panel-system` (offscreen
screenshots vs test/baseline). `manual:` = needs a real desktop session.

## Pill faces
- Full / Minimal / Media / Auto face, picked in the settings window's Pill section or by scrolling over the pill, persisted (`pill.face`). `npm test` (pill-minimal, pill-media + DOM checks) / manual
- Auto follows activity: the media face while something plays, full otherwise.
- Minimal hides the icon row and the date (the pill itself still opens the table); Media shows the current track title instead of the date.

## Pill and window
- Vertical offset (-20..40 px from the top edge) and auto-hide delay (0.5-5 s) in the settings window's Pill section; persisted (`pill.offsetY`, `pill.hideDelay`) and applied live. `npm test` (DOM check) / manual
- Top-center pill with clock/date, bell, storage ring, gear, battery, Bluetooth; breathing glow. `npm test` (idle)
- Hover reveal (hint strip, 120ms dwell) and auto-hide 1s after the last event. manual
- Transient pill row (media, transfers, updates, timer, status) with `+N` overflow. manual
- Privacy cluster (mic/cam/screen icons) - click opens Privacy. manual
- Storage ring turns red >90%, scan while busy. manual
- Battery glyph (charging green, low red), Wi-Fi-independent AC icon. `npm test` (panel-system)
- Bluetooth icon (blue connected, red dot low battery). manual
- Click-through: only the pill/strip/toast captures input (X11 ShapeInput). manual: click beside the pill
- Dock window: no Overview, task bar, pager or Alt-Tab entry, always on top, all workspaces. manual
- Multi-display overlays close panels on outside click; repositions on display hotplug. manual
- Single-instance guard (second launch focuses the running one). manual: `npm start` twice
- Keyboard: Tab/arrows navigate, Esc closes the panel, focus returns to the opener. manual (screen reader)

## Notifications (banner + panel)
- Owns org.freedesktop.Notifications while free (waits for Plasma to release it). manual: `notify-send hi there`
- Banner with avatar, title, body, 5s countdown; hover pauses, critical stays. `npm test` (banner)
- Banner actions + default action; X dismiss; drag >30px to dismiss; long body scrolls with the wheel. manual
- Grouping of same-app notifications within 3s, queue max 3 + "and N more". manual
- Notification center: history (100), actions, per-row X, Delete/Backspace on focused row, clear all + Undo, relative times refresh live. `npm test` (panel-notifications + DOM check)
- Mute/DND (15m, 1h, 8h or indefinite), bell middle-click; history still updates. manual
- Quiet hours: a daily time range (crossing midnight allowed) with no banners - history still fills and the bell shows the moon. In the settings window's Notifications section, persisted (`notifications.quiet`). `npm test` (DOM check) / manual
- Unread badge (caps 9+), clears 1s after opening the panel. `npm test` / manual
- Close reasons: dismissed/app-closed removed, expired kept in history. manual

## Media (MPRIS)
- Media pill: artwork (artUrl, colour fallback), equalizer, mini controls, progress. manual
- Media panel: large art, title/artist, seek bar (drag), prev / play-pause / next, LIVE badge. manual
- Tracks all MPRIS players, prefers the playing one, re-reads status every second. manual: play music
- Transport commands forwarded to the active player. manual

## Drop-down table (one table for everything)
- V2: every pill icon (and the pill itself) opens the ONE dropdown - icons select their section inside it, never a separate panel. `npm test` (DOM check)
- Inside the dropdown an icon rail switches one section at a time, in place. `npm test` (rail DOM check) / manual
- Overview section (first): now-playing and agenda cards side by side. `npm test` (table) / manual
- The dropdown is a big command table by default (860 px wide, 430 px body, clamped to the window) with a bottom dock of section shortcuts + Settings. `npm test` (table, table-wide) / manual
- `Customize` still opens the all-sections canvas for reordering/removing/adding, layouts, columns, spacing, width and pages. `npm test` (table-edit, table-columns, table-pages...)
- Left click on the pill opens ONE table with every section together (notifications, media, storage, system, Bluetooth, privacy, transfers, appearance). `npm test` (table)
- Section icons open their own section panel (as before); only a left click on the pill opens the table. Clicking the pill again (or Esc / an outside click) closes it. `npm test` (icons-vs-pill DOM check) / manual
- Small settings (gear) button at the top-left of the table opens the settings window (Appearance panel in the browser preview). manual
- Customize (edit mode): drag cards to reorder, remove a section with its red badge, re-add hidden ones from the widget icon row (ticked = shown), round cancel (reverts everything) and confirm buttons. `npm test` (table-edit + DOM checks) / manual
- Fold a section from its card header (click or Enter/Space); the folded state survives restarts (`table.collapsed`). `npm test` (DOM check) / manual
- Saved layouts in edit mode: name + save the current layout, apply or delete a saved one, reset to the default layout. `npm test` (DOM check) / manual
- Table layout (order, hidden sections, columns, card spacing, saved layouts) is persisted in the settings store. `node --test test/settings.test.js` / manual: restart
- Columns (1-2), card spacing (4-24 px) and table width (400-640 px) in the settings window's Table section; applied live. `npm test` (table-columns, table-wide + DOM checks, settings-window-table) / manual
- Media controls, notification actions and middle-click mute still work inside it. manual
- Dropdown shell customization (60 opt-in options, persisted in the table settings group): sheet surface (radius, padding, width, offsets, border, shadow, tint, accent edge, header/title type), header composition (title, dot, status cluster, gear side/visibility, Customize, collapse, close), nav rail (style, icons, labels, wrap, metrics, active tone, font, keyboard keys, autoscroll, margins), dock (visibility, placement, quick actions, labels, size, spacing, radius, tone, border, shadow, tooltips) and behaviour (scroll height, section animation, speed, open style, outside/Escape/pill close, remember section, scroll keep). `npm test` (harness DOM checks) / manual
- The settings window controls for those 60 options are pending the settings-window part; the registry already carries every id, range, label and search keyword. manual
- Table look options (56 in the `table.look` group) are applied by the shell: surface (radius/padding/border/shadow/backdrop), header, nav metrics and alignment, cards, typography, chips/meters/scrollbar/dots, motion (open/close, stagger, press, hover), toggles (zebra, compact rows, dividers, accent rail, kicker/meta) and behaviour (hover open, focus trap, close/scroll precedence with the matching shell options). `npm test` (harness DOM checks) / manual

## Panels (single-section views, still available)
- Media, Notifications, Storage, System, Transfers, Privacy, Bluetooth, Appearance.
  `npm test` covers notifications/appearance/system; others manual
- Animated page flip, height/width glide, Esc/×/same icon closes. manual
- Storage panel: per-volume card, % bar (red >90%), total free. manual: compare `df -h`
- System panel: battery/charging, UPower time-to-empty/full (heuristic fallback when UPower has no estimate), Wi-Fi SSID/signal, VPN. `npm test` (panel-system + DOM check)
- Bluetooth panel: connected + paired-but-disconnected devices, Connect/Disconnect per row, adapter on/off toggle, expandable details. `npm test` (panel-bt) / manual for real hardware
- Appearance panel: 6 accent swatches, glow, pill opacity, reset. `npm test` (panel-appearance)
- Privacy panel: active mic/cam/screen rows with app + start time. manual
- Transfers panel: KIO jobs with progress and Cancel, finished downloads with Open (launches the file from ~/Downloads only; path guard in daemon/paths.js), no Cancel for downloads we did not start. `npm test` (panel-transfers + DOM check) / manual: real download

## Pill widgets
- System monitor widget (off by default): CPU %, RAM % and network up/down speed from daemon/sysmon.js, shown as a pill-row chip and as cards in the System panel; click the chip to open it. Enabled in the settings window's Pill section. `npm test` (panel-system-sysmon + DOM check) / manual
- The sysmon daemon only polls (/proc every 2 s) while the widget is switched on; switching it off stops the timer.
- Clipboard history (off by default): the last 20 copies in a Clipboard section of the table, Copy/Remove/Clear all per entry; enabled in the settings window. Kept in memory only - nothing on disk, gone on restart. `npm test` (table-clipboard + DOM check) / manual: copy text in any app
- The clipboard daemon reads the clipboard once a second only while the feature is on, and never logs contents.

## Agenda / calendar
- Agenda card (own section + dock/rail entry) fed by a local `.ics` file: upcoming events with day/time and title, all-day events, empty and error states. Set the file in Settings → Notifications. `npm test` (table-agenda + DOM check) / manual with a real .ics
- daemon/calendar.js watches the file (no polling); daemon/ics.js parses VEVENTs (unit-tested). TZIDs are read as local wall-clock time.

## System widgets
- Storage: df-accurate volumes, 10s poll + mount-table watch. manual
- System: UPower battery, NetworkManager Wi-Fi/VPN (signal-driven + fallback polls). `npm test` / manual
- Transient status messages (BT connected/low, USB mount, storage low, battery, VPN...). manual
- Updates: checkupdates every 30 min, pill with snooze, click opens Discover updates. manual
- Privacy indicators: mic (pactl), camera (/dev/video*), screen share (pw-dump heuristic), 1s poll. manual
- Lock: hides while locked, returns on unlock. manual: loginctl lock-session

## Settings
- Island themes: Default, Deep blue, Green, Pure black, Liquid glass - picked from the Appearance panel or the settings window; a theme also sets its accent (swatches still win afterwards). `npm test` (theme-blue, settings-window DOM check) / manual
- Note: real desktop blur is not available to this XWayland window, so "Liquid glass" is a translucent lit surface, not backdrop blur.
- Custom pill colour (colour picker, wins over the theme) and pill radius (14-30 px) in the Appearance panel and the settings window. `npm test` (theme-custom, settings-window DOM check) / manual
- Settings window: Escape clears the search (or closes the window when it is empty). `npm test` (DOM check) / manual
- Settings window: separate, normal, resizable window (sidebar, search, live preview of the pill, import/export/reset). `npm test` (settings-window, settings-window-appearance, settings-window-search); live apply manual
- General preferences: 12-hour clock, long date, reduced motion - in the settings window, applied live to the island. `npm test` (settings-window) / manual
- Appearance (accent, glow, pill opacity) applies live and persists through the main-process settings store. `node --test test/settings.test.js` + manual
- Settings file: `~/.config/shiru-island/settings.json`, defaults, validation/clamping, atomic writes, reset, import/export, change events. `node --test test/settings.test.js`
- Mute/DND survives island restarts (persisted in the settings store); it is island-local, not system DND. `node --test test/settings.test.js` / manual

## Shortcuts
- Global shortcuts (on by default): mute notifications, open the table, start/stop a 25 min focus session. Editable accelerators in the settings window's Shortcuts section, persisted (`shortcuts`). `npm test` (action handling) / manual: press the keys
- A shortcut the desktop already owns will not register - the island log says so.

## Daemons & integrations
- systemd user service (Restart=always) - installed copy only; the loop never touches it. manual
- Setup script, KWin window rule, AUR packaging. manual
- KIO transfer job tracking; `~/Downloads` watcher. manual
- Lock handling via logind. manual

## Focus timer
- Focus card in the table: start 15/25/50 min, live countdown + progress, End button. `npm test` (table-focus) / manual
- Countdown transient pill in the pill row; the pill click ends the session. manual
- Notifications are held while focusing (critical still breaks through); a summary notification fires at the end. manual

## Known gaps (dead controls, not yet features)
These exist in code but nothing in the UI reaches them - the loop fixes them
before they can be listed as features:
- Notification history row click sends the app's default action only when the app provides one; otherwise it just logs.
- Transfers "Open" only logs; Cancel does nothing for `~/Downloads` rows.
- Dead toggles in code with no UI: share mode, debug strip.
- Bluetooth connect / adapter on-off are supported by the daemon but no button exposes them.
- Mute is island-local (does not set the system-wide DND), though it now survives restarts.
- System panel "time left" falls back to a percentage heuristic when UPower reports no estimate (shown as "est.").

# NEEDS-CHECK - things only a real desktop session can verify

The automated harness (`npm test`) renders `renderer/index.html` offscreen with
mock data. Everything below needs you to try it on the real island.

## Current
- Table look / shell options (Part 2 follow-up): with the real desktop, enable `Open on hover`, lock the session and confirm the dropdown does not open; try `Backdrop blur` (expected to have no visible effect on XWayland - documented platform limit); check the zebra and accent-rail toggles in the Light theme.
- Dropdown shell options (Part 2): open the table, change a few (e.g. nav style, dock labels, sheet radius) from the settings window once its controls exist, and confirm they apply live and survive a restart. Also check the dropdown at 1366x768: no clipping, and click-through outside the pill still reaches the desktop with the dropdown open and closed.
- Settings window actions (9bed861): click "Open config folder" (should open ~/.config/shiru-island in your file manager) and "Restart Island" (the island should relaunch and come back through systemd). The harness never invokes them.
- Global shortcuts: press Ctrl+Alt+M / I / F on the real desktop (and after changing one in the settings window). If a combination is taken by KDE, the island log shows "shortcut not available".
- Clipboard history: turn it on, copy text in a Wayland app and an X11 app, open the table's Clipboard section and copy an entry back; confirm it is empty after an island restart.
- Themes: pick each theme from the island's Appearance section and the settings window, confirm the pill tint/edge/accent update live and survive a restart.
- Table layout: open the table, Customize, drag a section, remove one, re-add it, then restart the island and confirm the layout came back.
- Battery ETA: on a laptop, check the System panel shows UPower's time left (and "Full in …" while charging); this desktop has no battery so the daemon path was not exercised here.
- Mute persistence: mute for 15 min, restart the island (systemctl --user restart shiru-island) and confirm it stays muted and unmutes when the time is up; mute indefinitely, restart, confirm it is still muted.
- Transfers Open: with a finished download in ~/Downloads, click Open and confirm the default app opens the file (the daemon only ever opens paths inside ~/Downloads).
- General preferences + seek arrows: flip 12-hour clock / long date / reduced motion in the settings window and confirm the island updates live and keeps them after a restart; with the media panel focused on the seek slider, press ArrowLeft/Right and confirm the player actually seeks.
- Focus timer (table card): start a session, check the countdown pill and the table countdown tick live, that notifications are held meanwhile (critical ones still show), and that the completion summary fires when it ends. Also try clicking a history row for an app with a default action.
- Settings store (b3f74bf): the main-process side is verified headless (the app
  creates ~/.config/shiru-island/settings.json with defaults), and the module is
  unit-tested, but the IPC round trip and live apply need the real app: open the
  Appearance panel, change accent/glow/opacity, restart the island and confirm
  the values come back; then edit ~/.config/shiru-island/settings.json by hand
  while it runs and confirm the change applies live.
- Accessibility (a11y commit f752301): with a screen reader, open a panel and
  close it with Esc - does focus return to the button that opened it? Are
  banner notifications announced (critical ones assertively)? Is the toast
  announced? Is the panel announced as a dialog with its title?
- Real dock window behaviour (click-through outside the pill, hover strip,
  task bar hiding) is unchanged this cycle but is never covered by the harness.

## How to check the visual baseline yourself
    cd <repo> && npm test          # compares against test/baseline/*.png
    npm run test:update           # accept the current look as the new baseline

If a check fails it writes `test/output/<state>.actual.png` and
`<state>.expected.png` so you can compare them side by side.

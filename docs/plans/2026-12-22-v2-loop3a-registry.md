# Plan - V2 Loop 3a: interaction ruling + settings registry

Controller: autonomous loop, branch `autonomous/cycle-2` in
`/home/SHIRU_28/Documents/SHIRU-DYNAMIC-ISLAND-FOR-ARCH-LINUX-WAYLAND/.autonomous/worktree`.
Stack: Electron, vanilla JS, CommonJS modules. Settings store: `settings.js`
(main process, `~/.config/shiru-island/settings.json`). UI: `renderer/index.html`
(island) and `settings-window/index.html` (settings window). Tests:
`npm test` = `node --test test/settings.test.js test/paths.test.js test/sysmon.test.js test/ics.test.js`
plus the offscreen visual harness `test/run-tests.js` (screenshots + DOM checks).
Never push. Commit on the current branch.

## Task 0 - V2 interaction ruling (renderer/index.html)
V2 prompt section 2 rule 3 is binding: clicking ANY icon on the collapsed pill must
open the unified dropdown, never that icon's own panel.
- Change the action map so bell/set/bt/priv/more/sto/sys call
  `togglePanel('table', b, '<section>')` (bell->notif, set->set, bt->bt, priv->priv,
  more->xf, sto->sto, sys->sys).
- The transient pill clicks (media/xf/vol) and the banner "more" click open the
  same dropdown with their section: `togglePanel('table', null, 'media'|'xf'|'sys')`
  and `togglePanel('table', null, 'notif')`.
- The pill itself keeps opening the dropdown (`togglePanel('table')`).
- Keep middle-click mute, the media mini play/pause button and all `data-a`
  buttons inside the dropdown working as buttons.
- Update the harness DOM check in `test/run-tests.js` ("pill icons open the one
  dropdown...") if needed and regenerate affected baselines: delete the affected
  `test/baseline/*.png` files and re-run the harness so they are recreated.
  Never use `--update` blindly.

## Task 1 - settings registry (new file `settings-registry.js` + settings window)
Goal: controls are generated from a registry instead of being hardcoded one by one.
- New `settings-registry.js` (CommonJS, NO electron imports): exports
  `SECTIONS` = array of `{ id, label, icon, settings: [...] }` where each setting is
  `{ id, label, description, type, default, min?, max?, step?, section, requiresRestart?, keywords? }`.
  - `type` is one of: `toggle`, `slider`, `color`, `select`, `text`, `keybind`.
  - Cover AT LEAST the settings that already have controls in the settings window:
    general (h12, longDate, reducedMotion), appearance (accent, glow, pillOpacity,
    theme, pillColor, radius), pill (face, offsetY, hideDelay, widgets.sysmon,
    widgets.clipboard), table (width, perPage, columns, gap), notifications
    (quiet.enabled/from/to), shortcuts (enabled/mute/table/focus), calendar (icsPath).
  - Setting ids are dotted paths into the settings object (`pill.offsetY`,
    `notifications.quiet.from`, ...).
- `settings-window/index.html` renders the Appearance and Pill sections' controls
  from the registry (a small renderer per `type`). Keep every existing control's
  behaviour and `data-search` keywords; the window must still pass the harness
  liveness check (6 accent swatches, 6 theme buttons, 3 general toggles, 8 nav
  entries) - if a control is now registry-generated make sure the same DOM hooks
  (classes/ids the harness counts) still exist.
- New unit test `test/settings-registry.test.js` (add it to the npm test script):
  - every registry `id` resolves to an existing leaf in `DEFAULTS` from settings.js
    (or is listed in an `EXTRA_IDS` allowlist with a comment why),
  - every `type` is known and every slider has numeric min < max,
  - `normalize({})` output validates against each `default` (same type/range).

## Acceptance
- `npm test` passes (unit + visual + DOM checks), the worktree is clean after committing.
- Commit both tasks (one or two commits) on `autonomous/cycle-2`; never push.
- Report file: `.autonomous/worktree/.superpowers/sdd/task-report-loop3a.md`
  (write the full report there; return only status, commit hashes, one-line test
  summary and concerns).

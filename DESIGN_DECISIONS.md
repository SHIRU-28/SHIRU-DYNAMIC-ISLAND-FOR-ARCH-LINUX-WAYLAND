## Ruling: Settings window owns bridge consumption
The Settings window is the single place that consumes the backend bridge
(status, registry, validation, backups, safe mode, log stream, config watch)
and renders the registry-driven controls. Other windows keep their existing
IPC surface. Cost if wrong: duplicate controls would surface elsewhere.
# DESIGN DECISIONS

Ambiguous choices in this project and why they went the way they did.

## Part 7 - testing in a shared, in-flight worktree (2026-12-22)
- **Invariant tests over fixed counts.** Other parts keep rewriting settings.js
  and settings-registry.js, so the test part asserts properties that hold for
  any valid schema (types survive garbage, defaults round-trip, SCHEMA bounds
  clamp) instead of pinning option counts that would flap between commits.
- **The quantity audit is a report tool, not a red test.** The spec floors
  (50/50/20) belong to the implementing parts; a hard floor in `npm test`
  would wedge a branch that cannot ship those features itself. The audit
  prints the matrix and `--strict` gates on demand.
- **No baseline regeneration while another part edits the renderer.** New
  states were captured only for sections not under active edit; the existing
  theme-blue/theme-custom baselines stay stale until the renderer owner
  refreshes them (recorded in PROGRESS.md).
- **Committing from a shared worktree.** Concurrent sessions write the same
  tree (one overwrote test/clip-history.test.js), so this part edits only
  test/* files it can re-verify, and commits only its own paths - never
  another session's dirty files.

## Part 4 - edit canvas, paging & layouts (2026-12-22)
- **table.edit defaults preserve the old canvas exactly:** `columns: 0` follows
  `table.columns`, `cardMin: 0` means no minimum and `pagerPos: 'top'` is the
  old in-toolbar pager, so every option is opt-in and the shipped look is
  unchanged until a setting is touched.
- **EEDIT is separate from TSET:** the edit-canvas options live in their own
  object, so a wholesale TSET replacement (tests, `applyTable`) never wipes
  them; they persist as `table.edit`.
- **Effective page size:** while editing, `table.edit.pageSize` overrides
  `table.perPage`; outside edit mode `table.perPage` is untouched, so paging
  elsewhere keeps its own setting.
- **Depth via the shared schema, not duplicate features:** the customization
  requirement was met by exposing every SCHEMA leaf in the registry (owned by
  the settings-window loop) instead of inventing parallel features in other
  parts' domains. Verified after it landed: 340/340 leaves, no default or range
  mismatch. Cost if wrong: a renamed section in the settings window.

## V2 interaction model
- **Pill icons open the unified dropdown, not individual panels.** An earlier
  user request had icons open their own section and only the pill open the
  table; the V2 prompt explicitly overrules that ("Clicking an icon on the
  collapsed pill must not open that icon's individual panel"). The icon click
  opens the same dropdown with that section selected inside it, which keeps
  the icon's meaning without opening a separate panel.
- **The dropdown's internal rail shows one section at a time.** The previous
  all-sections table stays available as the *edit* view (Customize): it is the
  canvas where sections are dragged, removed and re-added and where layouts
  are saved, so no existing customization was lost.
- **Settings is a separate window.** The gear in the dropdown's top-left opens
  it (it is never only a tab inside the dropdown).

## Ruling: V2 wins over the later icon request
- An earlier request asked for pill icons to open their own section and only the
  pill to open the table; V2 section 2 rule 3 says the opposite and is binding.
  The user re-sent V2 explicitly, so icon clicks open the unified dropdown with
  that section selected inside it. Cost if wrong: one small renderer change.

## Branch and packaging
- The loop works on `autonomous/cycle-N` branches: git cannot hold both
  `autonomous` and an existing `autonomous/cycle-1` ref.
- Nothing is pushed to the remote and `main` is never merged into, per the
  loop rules.

## Search in the settings window
- The search filter also matches the text content of a control, not only its
  `data-search` keywords. That is why searching "glow" can show the Backup
  section (the exported JSON contains the word) - it is intentional: any
  control whose visible text matches stays visible.

## Dropdown design system (V2 loop 2p redesign)
- **Hierarchy, one focus per view:** compact header (identity + context actions)
  > rail (navigation spine) > content (one primary block, then secondary
  tiles/rows) > dock (quick actions). No view shows two competing heroes.
- **Spacing scale:** 4/8/12/16/24 px (base 8). Blocks use 12 px inner padding,
  8 px between siblings, 16 px shell padding; header 30 px, rail row 28 px,
  dock 30 px.
- **Type scale:** 9.5 px rail/dock labels, 10 px caps eyebrow (700, .14 em),
  11 px metadata, 12 px secondary, 13 px body, 15 px block title, 19 px hero
  title, 26 px display number (focus). Times/percentages use tabular numerals.
- **Colour roles:** `--t1` primary, `--t2` secondary, `--t3` muted; the accent
  marks active/primary only (rail indicator, primary button, progress);
  `#38BDF8` is media/info, `#EF4444` critical. Surfaces are three translucency
  tiers (shell .024, block .045, raised .07) with 1 px .07/.12 borders.
- **Depth:** each elevation is a gradient + one inset top highlight + one soft
  shadow; "glass" is a translucent lit surface, never backdrop blur (XWayland).
- **Rail:** icon + label rows, active = accent bar + tinted row + white label.
- **Dock:** pill quick actions with icon chip + label; toggles expose
  `aria-pressed` and tint when on.
- **Overview:** full-width media hero, agenda + system side by side, storage
  strip; empty states are compact rows, never hollow boxes.
- **Sections:** every body follows the same anatomy - primary block (hero),
  secondary grid, then list rows - and the same card anatomy (leading chip,
  title + meta, trailing action).

## macOS capsule redesign (from-scratch dropdown)
- **Direction:** the open dropdown is a black capsule inspired by the macOS
  Dynamic Island: pure-black sheet with its own scoped dark tokens, compact
  header with circular glass buttons, segmented horizontal navigation and a
  floating circular dock under the scrolling content.
- **Navigation:** `.di-nav` is a real tablist (tab/tabpanel, aria-selected,
  roving tabindex, Home/End + arrows). The active tab is a white pill.
- **Sheet scope:** `.di-sheet` keeps white-on-black type in every theme; the
  Light theme only keeps its light surface for the collapsed pill. Panel
  states render the pill transparent so the capsule is edge-to-edge.
- **Overview:** media hero full width, then Agenda / System / Storage / Focus
  compact tiles with `.di-go` navigation - compact embeds never nest a hero
  or repeat a label.
- **Width:** the panel width morph targets the real table width
  (`TSET.width`), not the 440 px generic panel width.
- **Section anatomy:** every body uses the shared `.sx-*` primitives (hero,
  flat rows, chips, meters, compact empty rows); Focus keeps a big countdown
  hero and preset tiles, Bluetooth an adapter hero with device rows.
- **Edit canvas:** Customize is a tile grid of section cards (grip, icon
  chip, state chip, collapse) plus a capsule layout toolbar, palette and
  saved-layouts block; all legacy hooks kept.
- **Contrast:** `--t3` is `.56` alpha so 11 px text on `--surf2` reaches
  WCAG AA; the Light theme overrides surface/border tokens with dark tints.

## Dropdown shell customization (Part 2)
- **All 60 shell/header/nav/dock options live in the `table` settings group.**
  They describe the dropdown, which is the table view, and `table` is already the
  group the renderer persists as one unit (`saveTable` sends the whole group).
- **Defaults must reproduce the shipped look exactly.** Every option is opt-in,
  which is why the visual baselines did not move.
- **Gear side:** the V2 interaction notes say the settings gear is top-left, but
  the shipped capsule header places it in the right-hand action cluster.
  `gearSide` defaults to `right` so nothing regresses; `left` is the opt-in that
  matches the note.
- **Dock radius is a pixel value (25 default), not 999px.** At the default 38px
  buttons + 5px padding that is the same capsule, and a slider can express it.
- **Nav radius applies to the tabs (14 = capsule at the default 28px height).**
  The nav container keeps its own capsule radius.
- **navAutoscroll defaults off.** At the default width the rail overflows, so an
  auto-scrolling default would have changed the shipped screenshots. When it is
  on it runs after the focus restore, so restoring focus cannot undo it.
- **navLabels/navIcons fall back:** when both are off the label is shown, so a
  tab is never empty.
- **Header status modes** keep `#pnlTitle` in the DOM even when the title is
  hidden, because the tabpanel's aria-labelledby points at it.

## Dropdown shell merge + table.look precedence (Part 2 follow-up)
- **One resolved value per concept.** `table.look.*` is the fine-grained look
  schema (Part 1); `table.*` is the shell's composition/behaviour schema
  (Part 2). Both stay persisted and live: for overlapping concepts (radius,
  padX/padY, headerTitle, navItemH, navLabel, maxH, borderOpacity,
  openDur/closeDur, rememberScroll, escClose, outsideClose) a non-default
  `table.look` value wins, otherwise the `table.*` value applies. One helper
  (`LB()`) resolves it and one CSS variable or behaviour reads it, so neither
  schema is dropped and the precedence is visible to the user.
- **Every look rule is class-gated.** An always-applied look rule overrode
  component defaults by source order (`.di-sheet .card` padding beat
  `.di-sheet .sx-lead`), so a rule may only match while its knob is non-default.
- **navGap is not a table.look key** - only `table.navGap` exists, so it is not
  an overlap despite an early spec draft listing it.
- **navSide means nav alignment** (left/right justify): the V2 nav is the
  horizontal segmented bar, not the old vertical rail the key was designed for.
- **backdropBlur/blurBg are platform-limited**: XWayland gives this window no
  real backdrop blur. They are wired to backdrop-filter and documented like the
  existing "Liquid glass is not backdrop blur" note.
- **Accepted review findings (no code change):** dimOpacity loses to the
  high-contrast `--t3` override on purpose (accessibility wins); the stagger
  knob covers the shipped four-card stagger pattern; classes for
  default-true toggles are emitted when the toggle is off; pressScale and
  hoverAlpha are pseudo-state effects, evidenced by class + variable.
  Deferred minors (re-review notes, not blocking): the zebra row token is
  shadowed by the sheet-local `--card-hover` declaration, so zebra stays dark
  in the Light theme, and `.di-tab.on::after` in the accent-rail-off rule is
  dead CSS.
- **Baselines:** regenerated only for states that actually failed. The ten
  pre-existing failures were drift from other parts' committed renderer
  changes (noted "in flight" by Part 5), not regressions from this merge; the
  rest of the `--update` rewrites were reverted, settings-window* included.

## Test harness
- `test/run-tests.js` runs the renderer offscreen with the real HTML/CSS and
  mock data (no `window.shiru`), freezes the clock, seeded random, CSS
  animations, repeating timers and WAAPI so screenshots are deterministic, and
  stubs `Element.prototype.animate`.
- Visual baselines are snapshots of the current look; behaviour is asserted
  separately with DOM checks, because a page with a JS error still renders a
  stable (blank) screenshot.

## Part 6 - daemons, IPC and the backend of the customization surface
- **No registry/schema edits while another part owns those files.** Part 1's
  session was actively writing settings.js/settings-registry.js in the shared
  worktree; the backend therefore delivers IPC, persistence and data wiring,
  and the registry expansion stays with its writer. Cost if wrong: a few
  backend-only settings wait one cycle for their control.
- **Availability is probed, never assumed.** `daemon/status.js` only checks
  filesystem/env facts (no subprocess, no D-Bus call) and reports
  ok/unavailable/error with a reason; a daemon can override a probe with a
  real error. Cost if wrong: a source may look available until its daemon
  reports the truth.
- **Safe mode = defaults in memory, stored file untouched, writes refused.**
  The stored config cannot lock the UI; `shiru:safe-exit` reloads the file and
  clears the flag. Cost if wrong: the settings UI has to offer the exit action
  (it gets the state from `shiru:safe-state`).
- **`crashReports` and `telemetry` are local-only.** They write crash.log /
  session.log next to settings.json and never send anything anywhere.
  Cost if wrong: users expecting remote reporting get local files instead.
- **`updateChannel` beta means "repos + AUR"** through an installed paru/yay;
  without a helper the state carries a note instead of invented rows. Cost if
  wrong: beta users without an AUR helper see the same count as stable.
- **Declared defaults now actually apply.** system.pollInterval (1000 ms)
  replaces the hardcoded 2 s fallback poll and system.updateCheck (24 h)
  replaces the hardcoded 30 min update check. Both were already user-facing
  settings that nothing read; no feature changed otherwise. Cost if wrong:
  slightly different refresh cadence than before.

## Part 1 - pill customization defaults & shared-worktree verification (2026-12-23)
- **The shipped CSS is the authority for defaults, not the contract.**
  The first contract draft guessed pill values (height 30, clock 13px, an outer
  shadow) that differed from the shipped look (44, 14px, inset only). Every
  new option defaults to the current look, so the CSS literals won and the
  contract was corrected. Cost if wrong: a pill that changes size/type on
  first launch with default settings.
- **The harness only proves defaults if it runs the engines.** It loads the
  renderer without a settings bridge, so 0.000% baselines only validated the
  CSS fallbacks. The fix added DOM checks that call the apply functions
  directly with DEFAULTS and compare against the pre-probe snapshot.
- **Verify in an isolated copy when the worktree is shared.** Concurrent
  sessions rewrite renderer/index.html, settings.js and baselines mid-run, so
  final harness runs execute in a /tmp snapshot of the tree (same files, no
  interference) and the shared tree is only edited afterwards with targeted
  anchors.
- **One owner per concept.** pill.look duplicates of shell-owned table keys
  (headerH, navGap, dockPos) and pill.look.showAlbumArt (vs
  pill.faces.showMediaArt) were removed rather than kept as twin controls.
  Cost if wrong: one of the twins had a subtle behaviour the survivor lacks.
- **Null-prototype table.layouts is a security choice.** The idempotency test
  compares serialised values instead of object prototypes, so a layout named
  "__proto__" stays impossible without making normalize() non-idempotent.
  Cost if wrong: prototype-level equality is not asserted.

## Settings window (Part 5)
- **The window renders from the registry, never per control.** One renderer per
  control type (toggle/slider/select/color/text/keybind) and one card per
  registry `group`; adding a setting is a registry entry, not window code.
- **Draft model, not write-on-every-input.** Edits go to a draft that drives the
  preview; Apply persists, Cancel reverts, Reset section/all restore registry
  defaults. This makes multi-control edits atomic and gives Cancel meaning.
  Cost if wrong: a user expecting instant persistence must click Apply.
- **Step-aware rounding wins over the integer-default heuristic.** A SCHEMA
  range may carry a third element (the slider step); normalize() then rounds to
  that step anchored at the minimum (e.g. clockTracking 0.25 -> 0.3 on a .1
  step), even when the default is an integer. Ruling made while the pill and
  settings work ran concurrently; the alternative would have silently snapped
  sub-pixel letter spacing to whole pixels.
- **Two data leaves are not controls.** `version` and
  `notifications.mutedUntil` are stored values, not user options (the mute
  timestamp is epoch ms - a slider would clamp it to 2^31-1 and destroy the
  real time). The registry coverage test keeps an explicit NON_CONTROL
  allowlist with the reason, so coverage stays honest.
- **Preview mapping is best effort and honest.** ~135 setting ids drive the
  #mini/#tprev CSS variables; unmapped settings still persist, search and
  reset, and the window never claims a preview that no CSS consumes.
- **Import is pre-parsed in the window.** Invalid JSON shows the error before
  anything is written; the store then normalizes field by field. Its warnings
  go to the main-process log, because the preload bridge only returns the
  normalized value (no bridge change in this part).
- **The window owns settings-window* baselines only.** Harness baseline updates
  are done with a backup/restore so other parts' screenshots are never
  regenerated from an in-flight renderer.
- **Shared-worktree coordination.** This part owns settings.js,
  settings-registry.js and settings-window/index.html, but other autonomous
  parts share the same worktree and may touch settings.js (table.edit) or the
  harness. Conflicts are reconciled by keeping the union of their work and
  re-running the full suite, never by reverting theirs.
## Part 3 - per-section display options
- **One `sections` group, not new keys on `table`.** Section display is a
  separate concern from the dropdown shell layout (`table`): it gets its own
  validated group and can be reset/exported independently.
- **Schema-driven defaults and validation.** SECTION_OPTIONS is the single
  source in settings.js; normalize walks it, so adding an option is one row
  and validation can never drift from the default. The renderer keeps a
  small copy because index.html is standalone (the same reason APPEARANCE
  duplicates DEFAULTS); the registry test cross-checks registry ids against
  DEFAULTS.
- **Defaults are the shipped look.** Every option is opt-in and the CSS uses
  `var(--sx-*, <old value>)`; the visual harness stays byte-identical at
  defaults, which is the regression proof.
- **Controls live in the Appearance section.** settings-window/index.html is
  owned by another part and its baselines must not change from this loop, so
  the dropdown's own Appearance body is the control surface: scope chips
  pick a section, then each option renders as a toggle, segmented select or
  slider and writes the full SECT object through the settings bridge
  (localStorage fallback in a plain browser).
- **Text scale scales tokens, not selectors.** A `.di-sheet .sx-rowbody b`
  font-size rule out-specified tile-specific sizes and shifted baselines; the
  fix scopes `--fs-*` overrides to `.di-sheet` instead.

## Settings composite-control layer (2026-12-23, phase A)
- **Goal.** Reduce redundant per-toggle scanning in the settings UI by adding a
  composite/preset layer over genuine clusters. Composites are a presentation
  layer only: they are NOT persisted, they never rename or remove a leaf, and
  `settings.json` schema stays identical. The UI (future phase) can render one
  composite control with a "Custom" expansion that reveals the underlying
  leaves.
- **Shape (registry).** `composite(id, label, presets, { leaves, description,
  keywords })` returns a `{ kind: 'composite', id, label, presets, leaves,
  description, keywords }` entry. Each preset is
  `{ value, label, sets: { '<leafId>': <value>, ... } }` and `sets` keys are
  exactly the composite's `leaves` set. Composites live in a per-card/section
  `composites` array and are exported as a flat `COMPOSITES` list; they are NOT
  placed in the leaf `settings` arrays (so existing leaf-coverage tests and the
  500-leaf audit remain exact).
- **Active preset derivation (pure).** `resolveComposite(composite, source)`
  returns the matching preset `value`, or `'custom'` when no preset matches.
  `source` is either a flat map keyed by leaf id or a nested settings object
  (resolved by dotted path) so it works with both `DEFAULTS` and a live store
  snapshot. A preset matches when every leaf's current value strictly equals
  its `sets` value. This is deterministic and makes "deriving the preset from
  default values yields a valid preset or 'Custom'" testable.
- **No leaf overlap.** No leaf is written by two composites. This keeps preset
  application unambiguous (a single control owns a leaf's preset meaning).
  Clusters were chosen so each leaf belongs to one concept.
- **Count.** 14 composites total (within the 10-20 target), one per genuine
  cluster. They do not add/rename DEFAULTS leaves; the audit's "500 leaves
  resolving" stays unchanged.

Cluster table (composite -> leaves -> presets):

| composite id | label | leaves (written) | presets (value: effect) |
|---|---|---|---|
| sections.common.densityPreset | Section density | sections.common.density, sections.common.gap, sections.common.textScale, sections.common.radius | comfortable: comfortable/8/100/24 (shipped); compact: compact/4/92/16; roomy: comfortable/14/108/28 |
| sections.notif.display | Notification display | sections.notif.showBody, sections.notif.showMeta, sections.notif.showActions, sections.notif.showUnreadDot | full: all on; minimal: body+meta on, actions+unread dot off; titles: body/meta/actions off, unread dot on |
| sections.media.display | Media card content | sections.media.showArt, sections.media.showArtist, sections.media.showTimeline, sections.media.showTransport, sections.media.showKicker | full: all on; compact: art+kicker off, rest on; essential: art+artist+transport on, timeline+kicker off |
| sections.sys.display | System rows | sections.sys.showBattery, sections.sys.showWifi, sections.sys.showVpn, sections.sys.showSysmon, sections.sys.showMeter | full: all on; essential: battery+wifi+meter on, vpn+sysmon off; minimal: battery+wifi on, rest off |
| sections.agenda.display | Agenda display | sections.agenda.showHero, sections.agenda.showDay, sections.agenda.hidePast | full: hero+day+hidePast on; simple: hero off, day+hidePast on; all: hero+day on, hidePast off |
| sections.bt.display | Bluetooth details | sections.bt.showHero, sections.bt.showBattery, sections.bt.showSignal, sections.bt.showDetails | full: all on; compact: hero+battery on, signal+details off; minimal: hero/signal/details off, battery on |
| sections.sto.display | Storage display | sections.sto.showAggregate, sections.sto.showDevices, sections.sto.showMount, sections.sto.showActivity | full: all on; summary: aggregate on, rest off; devices: aggregate+devices on, mount+activity off |
| sections.xf.display | Transfer details | sections.xf.showOverflow, sections.xf.showProgress, sections.xf.showCancel | full: all on; minimal: overflow+cancel off, progress on |
| sections.priv.display | Privacy details | sections.priv.showHero, sections.priv.showSource, sections.priv.showDuration, sections.priv.showIcons | full: all on; compact: hero+source+icons on, duration off; minimal: hero/duration/icons off, source on |
| sections.focus.display | Focus display | sections.focus.showPresets, sections.focus.showProgress, sections.focus.showHeld, sections.focus.bigDisplay | full: all on; minimal: bigDisplay on, rest off |
| sections.clip.display | Clipboard details | sections.clip.showChars, sections.clip.showTime, sections.clip.mono | full: all on; minimal: all off; text: mono on, chars+time off |
| pill.look.content | Pill content | pill.look.showDate, pill.look.seconds, pill.look.dateUppercase, pill.look.monoClock | default: date on, rest off (shipped); detailed: date+seconds on, rest off; minimal: all off |
| pill.faces.content | Face content | pill.faces.showDateFull, pill.faces.showDateMinimal, pill.faces.showMediaTitle, pill.faces.showMediaArtist, pill.faces.showMediaProgress, pill.faces.showMediaArt | full: dateFull+all media on, dateMinimal off; minimal: media title only; media: all media on, both date flags off |
| system.display | System details shown | system.showKernel, system.showUptime, system.showLoad, system.showTemp, system.showSwap, system.showNetSpeed | default: matches shipped defaults (load off, rest on); full: all on; minimal: uptime on, rest off |

- **Derivation note.** Each cluster's "default/full" preset is chosen so the
  shipped DEFAULTS resolve to a named preset (not 'custom') wherever the
  defaults form a coherent bundle; where defaults are intentionally mixed the
  "default" preset mirrors them exactly. Verified by tests.

## Lock/unlock position re-assert (2026-12-23)
- Island placement is computed by a pure function `computePillPosition(workArea, winSize, islandSettings)` in `daemon/position.js`. It takes only the target display rect + configured settings + the fixed window width; it never reads or accepts previous window geometry. This makes the "snap back to configured position" rule unit-testable and prevents stale/zero bounds after lock/unlock from influencing placement.
- main.js re-applies the computed position on every display-metrics-changed/added/removed event (even when the display id is unchanged) and also on session unlock via `daemon/lock.onChange`. Both paths use the fixed `WINDOW_W` constant, not `win.getBounds().width`.
- The unlock hook is a small subscriber API on `daemon/lock.js` (no new IPC channel, no renderer change).

## Dropdown open/close motion ownership (2026-12-24)
- The table capsule open/close has one geometry owner: `#pnl` fold (`--pn-open-dur`/`--pn-close-dur`, `--e-morph`) plus the compositor width morph. `.pw` no longer fades or `dropdownIn`s; content stays opaque so the accent glow/desktop cannot show through.
- Close holds the open capsule with `.pnh` (visual-only mirror of `.pn`: hidden top/bot, transparent pill, radius 40, glow on sheet) while `.pn/.tbl` are already removed, then clears `#pnc`, restores focus and removes `.pnh` after the fold/morph completes. The hold is tokenized so a rapid reopen cancels cleanup; reduced motion and hidden paths clean up synchronously.
- Width morph is baked as 24 linear WAAPI keyframes with the fold easing sampled up front. `#inner` uses the exact inverse `1/k` of the pill's `scaleX(k)` (not a separate eased interpolation), so content does not zoom or pan mid-flight. Completion follows `animation.finished` with a generation token + generous fallback rather than cancelling after an arbitrary wall-clock timer.
- `scrollSec` scrolls only its section's `.di-scroll`/`.pb` container; never `#pnc`. Glow has no eager post-render sync: it resyncs at morph start/finish and from the ResizeObserver (full at rest, y-only during `.wm`).
- `--pn-open-dur` defaults to `var(--pnD)` and is overridden by `html.dilk-open-dur` when `table.look.openDur` is set; close default `calc(var(--m-base) * var(--mo-pn-close-k,1))` is overridden by `html.dilk-close-dur`. `animSpeed`, `openAnim`, `sectionAnim`, stagger and reduced-motion gates keep their prior meaning.

## Unified CSS open/close with staged exit (2026-12-24)
- Panel open/close is owned by CSS transitions on one clock, not JS springs or WAAPI width morphs: `#isl` width/height, `#pnl` grid rows + negative overlay margin, and `#top/#bot` opacity/visibility transition together. This removes all per-frame JS layout reads and keeps the compositor/layout work coherent.
- `#top/#bot` use opacity+visibility rather than `display:none` so closing the pill row cannot snap layout; `#isl.pn #pnl` overlays them at `-(pill height + --top-h)`.
- The sheet is always opaque: content animations are transform-only and the fold clip is the sole reveal (an opacity fade on `.pw` exposed the glow/desktop behind the sheet).
- Open and close have separate easing/duration tokens (`--e-open`, `--e-close`, `--pn-open-dur`, `--pn-close-dur`) with `table.look.openDur`/`closeDur` overrides via `html.dilk-open-dur`/`dilk-close-dur`; close staggers content exit (`#pnl:not(.on) .di-sheet>*` at `.42 * closeDur`) before the pill icons return (`.5 * closeDur` delay), so nothing pops simultaneously.

## Unified morph clock supersedes staged exit (2026-12-26)
- Open and close share a single CSS clock again (`var(--m-morph)` / `--e-morph` on `#isl`, `#pnl`, `#ban`, `#bot/#top`); the dedicated `--e-open`/`--e-close` split and the `#pnl:not(.on) .di-sheet>*` content-exit fade from 5dd768d are removed. The sheet stays fully opaque for the whole transition — the fold clip is the only reveal/conceal mechanism, which removes the blank/pop frames.
- Glow measurement is deferred while a morph is active (`glowMorphing`/`glowDirty` + rAF coalescing, `.glowhold` hides the static halo during flight) and re-synced once at settle, so glow geometry is always measured at rest size.

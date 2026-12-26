## Settings composite layer - phase A (2026-12-23)
14 composites added on top of existing leaves (never replacing them):
section displays (common density, notif, media, agenda, bt, sys, sto, xf,
priv, focus, clip), pill content, face content, system details. Presets
write leaves atomically; resolveComposite derives the active preset or
'custom'. Registry tests cover shape, leaf existence, no double ownership,
valid preset values and derivation. Audit unchanged: 500/500 resolve.
The settings window renders them in the redesign phase.
## Final integration - Part 7 final test gate (2026-12-23)
Fully integrated tree: unit suite `node --test test/*.test.js` = 112/112
pass; visual/behavioural harness = 255/255 checks PASS on a clean tree
(and twice before this gate). No remaining failures to classify. The
customization audit (test/audit-customization.js) reports every spec area
at or above its floor: 500 option leaves + 6 internal state keys, 500
registry entries, 500 resolving. V2 contract assertions (one dropdown from
pill/icons, in-place tabs, gear opens settings, close paths, click-through
restored) are present and green. Final screenshots copied to
docs/screenshots/agent-loop-final/. Branch clean, not pushed, main untouched.

## Final integration - Part 5 bridge consumption (2026-12-23)
Settings window now consumes Part 6's bridge: live data-source status panel
(getStatus/onStatusState), validateSettings preflight on Apply/import plus a
Validate draft button, backups (create/list/restore), safe mode restart/exit,
a logLevel-filtered live log panel (getLog/onLogLine/clear), and the existing
config-watch path surfaces corrupt external edits in the status bar/log while
keeping memory state. The merged registry is fully rendered, including the
`sections` and `table` sections and the `clip.maxItems` control.
Verified: 112 unit tests pass; harness 255/255 PASS twice, no baseline changes.

## Final integration - Part 6 already integrated (2026-12-23)
`daf0569` is already an ancestor of cycle-2 (it landed through the Part 4
chain), so no merge commit was needed. Verified in the integrated tree:
daemon/status.js, settings-guard.js and logbus.js exist; preload exposes
getStatus, getRegistry, validateSettings, backups and the log stream; the
Part 6 unit files (status, logbus, settings-guard, system-facts) pass 26/26.

## Final integration - Part 3 merge (2026-12-23)
Merged autonomous/part3-sections (2d18c98) into cycle-2. 8 files resolved,
no conflict markers, no unmerged paths. Harness on the merged tree initially
reported 254/255 with one stale test literal (`navs === 12`, now 13 sections
after the sections registry landed) - corrected to registry equality
(navs === sections, >= 12); 255/255 PASS afterwards. Unit suite on the
merged tree: 74/74.

# PROGRESS

One entry per loop. The long-form working notes live in the autonomous-notes
directory; this file is the project history.

## Part 2 follow-up - merge into cycle-2 + table.look handoff (2026-12-23)
Merged `autonomous/part2-shell` (18f9bcc) into the cycle-2 line and closed Part
1's `table.look` handoff in the dropdown shell.
- Conflicts (settings.js, settings-registry.js, renderer/index.html,
  test/run-tests.js, test/settings.test.js, PROGRESS.md) resolved as unions:
  every part's schema entries and behaviour were kept. HEAD's registry already
  carried all 60 `table.*` shell entries; the four drifted steps/units were
  reconciled to the Part 2 contract.
- `table.look` (56 keys) is now wired into the shell: one resolved value per
  concept (a non-default `table.look` value wins over the matching `table.*`
  option - see DESIGN_DECISIONS), every look rule class-gated so the default
  capsule is pixel-identical, sanitized in `applyTable` and persisted with the
  table group. Behaviour keys: `outsideClose`/`escClose`/`rememberScroll`
  precedence, `focusTrap`, `hoverOpen` (lock- and visibility-guarded).
- Baselines: 10 states were already stale on cycle-2 before this merge (Part 5
  recorded them as "in flight") and the new `table-shell-custom` state was
  regenerated for the merged harness sequence; every other `--update` rewrite
  was reverted, including all settings-window baselines (Part 5 owns them).
  The harness is deterministic over two runs.
- Counts: Part 2 contributes exactly 60 dropdown options (target 50-60);
  Part 1's Pill surface is 57 and every other settings section is 20-25 per
  the Part 5 report.
- Reviews: adversarial review of the look wiring -> APPROVE WITH CHANGES (1
  major: hoverOpen lock guard; minors: null/array sanitizer, zebra token,
  backdropOpacity composition, accentRail semantics) -> fixed and probe-
  verified. Accepted without change and documented: dimOpacity under high
  contrast is an a11y override, stagger covers the shipped 4-card pattern,
  default-true toggle classes are applied when off, and navGap is not a
  table.look key.

## Part 5 - Settings window (2026-12-23, autonomous loop)
The separate Settings window is now the single place where every customization
from Parts 1-4 is exposed, searchable, previewable, persisted and resettable -
rendered from the registry instead of hand-coded controls.

Store (settings.js): generic schema-driven normalization for every group
(appearance/pill/table `.look`, pill faces, island, modules, dock, notifMedia,
system, motion, a11y, advanced, table.edit) driven by SCHEMA - numeric ranges
with optional fractional steps, enums, booleans, colours, unknown-key warnings,
never throws. Recursive deep merge in set() (arrays replace, dangerous keys
skipped), section-id validation for rail lists, prototype-safe layout maps,
null input warned, directory fsync after the atomic rename.

Registry (settings-registry.js): 431 entries covering every scalar DEFAULTS
leaf exactly once, in 12 sections with sub-card groups. Control types:
toggle, slider (range/step/unit from SCHEMA), select (enum options), color
(swatches + picker), text, keybind. Pill 57, Dropdown table 145, every other
section 20-25. Two data leaves (settings version, notification mute timestamp)
are deliberately not controls.

Window (settings-window/index.html): registry-driven nav (12 tabs, arrow-key
tablist), 431 controls grouped in cards, global search with Esc, sticky preview
strip (#mini pill + #tprev table, ~135 mapped CSS vars), draft model
(Apply/Cancel/Reset section/Reset all, dirty indicator, unload guard),
Export/Import JSON, two-step Restore safe defaults, and editors for themes,
faces, modules, the dropdown rail, dock items, quiet hours, shortcuts, motion/
performance and advanced/backup/about. Accessible labels, focus-visible rings,
reduced motion honoured (media query + setting).

Tests: 81 unit tests (settings, registry, paths, sysmon, ics, schema
invariants, registry coverage) and the harness settings-window block (27
checks, 4 baselines at 0.000% diff, deterministic over two runs). The 10
remaining harness failures are other parts' renderer/panel baselines in flight.

## Part 1 - Pill customization (2026-12-23, autonomous loop)
Deep customization surface for the collapsed pill, built on one generic engine
instead of per-control code.

Schema (settings.js): +316 stored options with generic per-group validation
(SCHEMA: numeric ranges with optional fractional steps, enums, booleans,
colours, unknown-key warnings, never throws) and recursive deep merge in
set() with replace semantics kept for table.layouts:
- pill.look 55: geometry, type, media pill, indicators, glow, shadow, motion
  and 14 boolean / 6 enum style switches (shape, outline, clock tone, ...).
- pill.faces 20: auto-hold, transition, cycle order, hover/media/focus faces,
  which clock/media parts each face shows, remember/invert behaviour.
- table.look 56 + the pre-existing table shell keys: dropdown sheet, rail,
  header, cards, dock, paging, motion.
- appearance.look 20, island 20, modules 21, dock 20, notifMedia 20,
  system 20, motion 20, a11y 20, advanced 20.
- 12-hour/long-date/reduced-motion/high-contrast stay in general.

Registry (settings-registry.js): every option declared with label,
description, type, range from SCHEMA, options, unit and search keywords, in
12 sections (Pill, Dropdown table, Appearance & Themes, Pill Faces via the
pill section, Floating Pill & Island Behavior, Pill Modules / Live
Activities, Dock & Shortcuts, Notifications & Media, System & Daemons,
Animations & Performance, Accessibility, Advanced / Backup / About).
437 entries cover every scalar DEFAULTS leaf.

Renderer (renderer/index.html, pill area): look engines map every option to
CSS custom properties (--pl-*, --f-*, --md-*, --mo-*, --a-*, --al-*, --isl-*)
or data attributes, defaulting to the shipped literals so the default look is
byte-identical. Wired live: all pill.look knobs, face behaviour
(scroll/double-click cycle, auto-hold, hover, remember, focus/notification/
privacy faces), appearance.look, motion (duration scale, spring, disable
switches, reduced-motion interaction), a11y (focus ring, text scale,
contrast, targets, cursor, aria-live), module indicator filtering/order/cap
and the renderer-side island behaviour (hover strip, peek, hover delay,
double-tap window, peek on notification, sticky on open, reveal animation,
scroll action). Main-process-owned island keys (position, margins,
click-through, always-on-top, fullscreen, screensaver, multi-monitor,
follow-cursor, edge snap, drag to move) are listed in code for main.js.
Click-through, the V2 one-dropdown interaction model and reduced motion are
unchanged.

Tests: settings unit tests (step-aware rounding, shipped defaults,
deep-merge/layouts replace, schema-vs-defaults) and 6 harness DOM checks
driving the real engines (pill.look numerics and booleans/enums, face cycle
gating, minimal date, a11y focus ring/text scale, motion scale and rm gate).
Verified in an isolated copy of the tree: every Part 1 harness check
(pill.look numerics/booleans, face cycle gating, minimal date, a11y focus
ring + text scale, motion scale + rm gate) passes; unit suites green.
Note on baselines: pill-minimal (0.058%) and pill-media (0.140%) show the
same pixel drift on pristine HEAD, so it predates this loop (environmental
AA / a stale baseline, not a Part 1 regression); the table/theme/panel
baselines are being regenerated by the concurrent dropdown redesign.

## Part 7 - test infrastructure for deep customization (2026-12-22)
Invariant-based coverage that survives the schema growing section by section
(no fixed counts, no weakened existing assertions):
- `test/customization-schema.test.js`: DEFAULTS is deep-frozen and
  JSON-serializable; `normalize(DEFAULTS)` is lossless and warning-free; every
  leaf keeps its type under garbage input (-1e9, 1e9, null, {}, []) and stays
  finite; a wrong-typed section falls back to its defaults; unknown keys are
  dropped with a warning at the top level and nested; and - when SCHEMA is
  exported - every numeric bound clamps exactly, every enum accepts exactly
  its list and rejects unknowns, booleans toggle, colours accept hex/tokens
  and reject garbage, texts are capped at their max length.
- `test/registry-coverage.test.js`: the two checks the main registry suite
  does not make - every registered default is accepted by normalize without a
  warning, and every schema area a section draws from is a real DEFAULTS key.
- `test/audit-customization.js` (`npm run audit:customization`): counts option
  leaves per spec area against the 50/50/20 floors and reports registry
  exposure; `--strict` exits 1 on a gap. Current tree: every area meets its
  floor - Pill 61, Dropdown table 150, Appearance 29, Faces 20, Island 20,
  Modules 21, Dock & Shortcuts 24, Notifications & Media 26, System 20,
  Motion 20, A11y 20, Advanced 20; 435 option leaves + 6 internal state keys;
  437 registry entries, all resolving; 12 registry sections. No dead options.
  `general`, `notifications`, `calendar`, `shortcuts` and `notifMedia` have no
  registry section id of their own - their controls fold into motion, a11y,
  notif, system and dock, so nothing is unexposed.
- `test/run-tests.js`: 12-hour clock + long date change the pill text; the
  input shape follows the dropdown (capture expands while open and returns to
  pill-only after the delayed teardown, verified by polling not fixed sleeps);
  all four close paths (close button, Escape, outside click, pill re-click);
  the gear is a labelled header button; every dropdown section renders real
  content (no undefined/NaN/[object Object]); and the determinism preload
  still freezes the clock at 15 Jun 2026 10:24, seeds random, disables
  repeating timers and stubs WAAPI. Four new baseline states: table-media,
  table-focus-idle, table-settings, table-clipboard-off (screenshots copied to
  docs/screenshots/agent-loop-part7/).

Open items for other parts: the theme-blue and theme-custom baselines are
stale after renderer changes (Focus pill state differs) - the renderer owner
should refresh them once the UI is stable; the harness's pill.look, pill.faces
and a11y checks were failing mid-flight when this loop ended (their owning
parts' work was still in progress).

## Part 4 - edit canvas, paging & layouts (2026-12-22)
Deep customization of the Customize canvas from Settings: `table.edit` (24
clamped options) - grid columns/layout, card min width, density, body preview,
grip/state/remove badges, drag-handle-only reordering, confirm keep/revert,
animation, zebra, sticky toolbar, canvas max height; pager styles
(dots/numbers/labels) with top/bottom/both positions, prev/next with wrap,
per-edit page size, wheel paging at the scroll edge and a remembered page;
layout presets sorted saved/name/recent with section-count meta, a default
layout for Reset and once-per-session auto-apply.
`normalize()` now validates every SCHEMA-described group (integer ranges round
after clamping; unknown keys warn instead of being dropped silently), so the
existing schema actually persists instead of falling back to defaults.
The registry (owned by the settings-window loop) now declares 437 settings in
12 sections covering every SCHEMA leaf - cross-checked here: 0 missing, 0
default mismatches, 0 slider-range mismatches, 8/8 registry tests pass.
Edit-canvas baselines regenerated (table-edit, table-pages, table-columns,
table-wide) plus new table-edit-dense/-pager/-list; all at 0.000% diff on two
consecutive harness runs, with ten new DOM checks for the edit options.
Review round 1 (independent code review + requirements-gap audit) found 2
MAJOR and 6 MINOR issues: real drags always blocked by dragHandleOnly, the
pager unreachable when table.pager was off, 3-column clipping, layout
snapshot aliasing that defeated Cancel, a stale edit session on close,
tapply not persisted, wheel/scroll polish and a11y gaps. Fixed in 4867127
(plus a SCHEMA-guard fix ce6db94): pointerdown-origin gating, pager
reachability, per-column min clamped to the measured canvas (never
overflows), deep-copied snapshot incl. lastSection, edit session cleared on
close, persisted apply, page-change scroll reset, aria-pressed/group and a
keyboard reorder path on the grip. All 7 edit baselines 0.000% and every
Part 4 DOM check green after the fixes.

## Part 2 - dropdown shell / nav / dock customization (2026-12-22)
Sixty opt-in settings on the unified dropdown shell, every default reproducing
the shipped look: sheet surface (radius, padding, max width, offsets, border
alpha, shadow, surface tint, accent edge, header height, title size/weight),
header composition (title, accent dot, status cluster mode, gear visibility and
side, Customize, collapse, close), the segmented navigation (visual style,
icons, labels, wrap, gap/padding/height/radius, active tone, font size,
Arrow/Home/End keys, autoscroll, margins), the dock (visibility, top/bottom
placement, which quick actions, labels, size, gap, padding, radius, active tone,
border, shadow, tooltips) and behaviour (scroll height, section animation,
animation speed, open animation, outside-click/Escape/pill closes, remember
section, keep scroll).
- Schema: 60 keys in the `table` group of settings.js with clamps, enum
  fallbacks and boolean validation; 60 registry entries (ids, labels,
  descriptions, ranges, options and search keywords) in settings-registry.js.
- Renderer: SHELL_DEFAULTS mirror (a missing payload key falls back), the
  applyTable clamps, saveTable persists the whole table group, setTableLook
  drives the --di-* root variables, shellClasses() gates the CSS variants, and
  tableBody/renderPanel/patchPanel plus the click, Escape and outside-pointer
  handlers honour the composition and behaviour options.
- Settings window handoff (Part 5 owner): settings-window/index.html does not
  render the table registry section yet; it only renders the appearance and pill
  sections from settings-registry.js. To expose the 60 shell options:
  add a mount inside the Table section and render only the new `table.*`
  registry ids (skip columns/perPage/width/gap - already hard-coded rows);
  fix `controlHTML` for hookless entries (the select branch dereferences
  `s.hook.attr` - 7 table selects have no hook - and sliders share
  `data-v=""`, so namespace the value keys as `table.<key>`); add a paint
  function from `s.table` in `applyAll()` and one delegated input/change
  listener writing `bridge.setSettings({table:{<key>:value}})` (the store
  deep-merges, so siblings survive); add a shell reset using each registry
  entry's `default` (`#tablelookreset` only covers columns/gap/rowHeight/
  pager/sections), and teach the no-bridge `#doreset` fallback the new keys.
  Import/export/reset already round-trip every key through the store.
- Ruling: the V2 notes say the gear is top-left, but the shipped capsule header
  places it on the right. `gearSide` defaults to right (no regression) and left
  is an option. Recorded in DESIGN_DECISIONS.md.
- Tests: settings/registry unit tests, harness DOM checks for every option,
  harness visual states unchanged, and a throwaway 60-option probe.

## Coordination note (2026-12-22, Part 2 loop)
While this loop ran, other sessions wrote uncommitted work into the shared
`.autonomous/worktree`. None of it was committed here: the loop continued in
its own worktree `.autonomous/worktree-p2` on branch `autonomous/part2-shell`
(after the project's one-writer-per-worktree rule). The foreign settings
schema that had landed in settings.js/settings.test.js was preserved at
`/tmp/opencode/settings-combined.{js,patch}` and
`/tmp/opencode/settings.test.combined.js` before it was separated out.
## Part 3 - dropdown sections: per-section display options (2026-12-23)
Every dropdown body (Overview, Media, Notifications, Agenda, Bluetooth,
System, Storage, Transfers, Privacy, Focus, Clipboard, Appearance) is now
driven by a persisted `sections` settings group: 69 opt-in options whose
defaults reproduce the shipped look exactly.

- settings.js: one declarative SECTION_OPTIONS table (b boolean, n number
  with min/max, s select) builds DEFAULTS.sections and drives normalize():
  values are clamped, enums checked, unknown sections/keys dropped with a
  warning, every bad value falls back to its default. Numeric options use
  0 = no limit, so no list is truncated by default. `set()` merges the
  sections group one level deeper, so a partial update cannot reset the
  sibling options of the same section.
- settings-registry.js: a new `sections` registry section declares all 69
  options (id/label/description/type/default/min/max/keywords), so the
  settings window can render them once its owner wires the section; the
  registry test keeps them honest against DEFAULTS.
- renderer/index.html: SECT_SCHEMA/SECT state, applySectionOpts() from the
  settings store (skipping the echo re-render while a range is dragged),
  applySectionCSS() (root CSS vars + body classes), and per-branch gating in
  secBody/stoBody/devRow/notifList. The Appearance section gained a Sections
  group with scope chips and live controls for every option (toggles,
  segmented selects, sliders); hidden groups keep a one-click "Show" chip.
  Defaults keep every existing baseline byte-identical.
- Covered: density, radius, spacing, text scale, chips, timestamps, empty
  hints, stagger, hover, dividers, chip style, motion; per-section hero /
  row / list limits for all twelve sections.
- Tests: settings normalization, clamping, warnings and round-trip (incl.
  sibling preservation); harness DOM checks for the bodies and the
  Appearance controls. 40 unit tests, 83/83 visual checks.
- Cross-part note for the settings-window owner: the new `sections` registry
  entries are not rendered yet by settings-window/index.html (it renders
  only the appearance and pill registry sections). Pill / appearance buckets
  stay with Parts 1/2/5 - adding controls there from this loop would create
  dead controls and change baselines this worktree does not own.
- Worked in .autonomous/worktree-p3 (branch autonomous/part3-sections)
  because the shared worktree had a concurrent writer.

## macOS capsule redesign + dropdown quality pass (2026-12-22)
From-scratch dropdown redesign inspired by the macOS Dynamic Island:
design spec (62fbc53 in DESIGN_DECISIONS.md), black capsule shell with
segmented .di-nav, floating dock and compact header (fff2805), every
section on the shared .sx-* anatomy with compact Overview tiles
(94889a6), Customize edit canvas on capsule tokens + dead CSS removed
(d5ea60c), design record (aa85d17).

Quality pass (user: "some bugs and kind of laggy"): measured render
4-7 ms/section and a 0.06 ms patch tick; batched sync() layout reads and
guarded no-op chrome writes (052df74); paused hidden infinite animations
and trimmed will-change (2064db8); fixed a stale remembered section and an
unclamped S.tpage (31fd85d); full control audit found no further bugs.
Glow fixes: even 4px halo, radius = capsule radius + inset, fully inside
the window, morph math derived from the real inset/pill radius
(188c6f2, 599d5a8). Reviews ran on big-pickle (when its free quota
allowed) and iceman.

## Small verified fixes after Loop 2f (2026-12-22)
- a11y: the dropdown rail is a real tablist (`role=tab`, `aria-selected`,
  `aria-controls` pointing at the single tabpanel) and arrow keys move and
  activate its tabs; the active dock item carries `aria-current="page"`.
- fix(settings): the search ignores the exported JSON in the Backup textarea
  (it used to match every setting name).
- Each was covered by a harness DOM check; npm test green after every step.

## V2 Loop 2i - CSS unification + rail a11y assertions (2026-12-22)
Following Big Pickle's recommendation: folded the V2 redesign overrides into
the base rule blocks (no rendering change - table/theme/idle/banner/pill
baselines byte-identical), scoped the panel-header divider to `#isl.tbl`,
unified the gear label to "Open settings", dropped the dead `.mini`
box-shadow, honored prefers-reduced-motion in the settings window, and added
behavioural tablist/tab/aria-selected/tabpanel/overview-card assertions.
31 unit tests pass, visual harness 59/59 PASS twice.

## V2 Loop 2j - review #2 fixes (2026-12-22)
Big Pickle reviewed 2f4bc88: APPROVE WITH CHANGES (shell was denied for the
reviewer, so it inspected statically). Resolved in this commit:
- settings window reduced-motion now disables animations as well as
  transitions (section fade-in, preview breathe, toggles, scroll).
- both settings gears carry the same aria-label AND title.
- the rail a11y test restores TSET.lastSection (no order side effect).
- documented: scoping the header divider to #isl.tbl intentionally
  regenerated the six non-table panel baselines (panel-notifications,
  panel-appearance, panel-system, panel-system-sysmon, panel-transfers,
  panel-bt); the divider is a dropdown-command-table element. All other
  baselines stayed byte-identical.
- wording: the residual V2 block holds genuinely-new AND specificity
  overrides (press motions), not base-rule folds.
Decision: keep the divider scoped to the table dropdown.

## V2 Loop 2k - review #3 fixes (2026-12-22)
Big Pickle reviewed 14416e5: FAIL (static inspection only - shell denied).
Resolved in this commit:
- settings window in-app rm now also kills pseudo-element motion.
- pill height morph tokenised (--m-morph / --e-morph) and documented as a
  deliberate bounded, RM-gated exception to the compositor-only rule;
  the width-morph borderRadius animation is documented the same way.
- dead duplicate keyframes removed (pout x2, cin, pwin x2 - later
  definitions were already the ones winning).
- reduced-motion test names no longer overclaim ("sampled").

## V2 Loop 2l - settings: pill look + table/section customization (2026-12-22)
New persisted, clamped settings: appearance.edge (0..100), iconSize (60..140),
fontScale (80..130); table.rowHeight (28..56), pager (bool), sections
([{id,hidden}] with migration: unknown ids dropped, missing known ids
appended). Settings window gained pill-look sliders, a table preview,
row-height/pager controls and a section editor (reorder/hide); search finds
them; per-group reset; import/export round-trips. Renderer applies via root
CSS vars (--pill-edge-k, --icon-k, --font-k, --row-h) and the rail follows
the section list. Baselines regenerated: settings-window-appearance, -table,
-search (intended UI additions). 35 unit tests pass; harness 68/68 PASS twice.

## V2 Loop 2m - review #4 fixes (2026-12-22)
Big Pickle reviewed 15fc20a: FAIL (static only). Resolved in this commit:
- MAJOR: table.perPage was persisted and editable but never applied or
  saved by the renderer. applyTable now clamps/applies it (1 means all),
  saveTable persists it again, and a wiring-level DOM check feeds a
  settings-shaped payload through applyTable and asserts real paging.
- rememberSection now resolves to a visible section before persisting
  (never stores a hidden id as lastSection).
- the no-bridge reset fallback now resets every table default
  (width, perPage, keepOpen included).
35 unit tests pass; harness 69/69 PASS.

## V2 Loop 2n - other island features (2026-12-22)
Dead controls: seek mapping was a no-op, .prog made every read-only bar look
clickable, MPRIS pos (us) was treated as ms and seek sent ms where seconds
are expected, canSeek was never read, dock toggles had no aria-pressed.
Fixed: seek cursor scoped, real seek both paths, canSeek gating + full slider
ARIA, dock aria-pressed. Notifications group consecutive same-app runs with
a count badge and the header action is now Dismiss all. Five baselines
refreshed (the table canvas previews the notification section). New DOM
checks: grouping + dismiss all, seek ARIA/canSeek, dock aria-pressed.
35 unit tests, harness PASS twice.

## V2 Loop 2o - review #5 fixes (2026-12-22)
Big Pickle reviewed 46fd2af..ab4f8c6: APPROVE WITH CHANGES. Fixed here:
- keyboard seek (ArrowLeft/Right) now respects canSeek, like the pointer.
- arrow seek stepped 5 ms (pos is ms) - now 5 seconds (5000 ms); the DOM
  check asserts the step and that no seek happens when canSeek is false.
- the clear-all toast now says "Notifications dismissed" to match the
  Dismiss all label.
Noted as deliberate: grouping only merges contiguous same-app runs.
35 unit tests pass; harness PASS.

## Big Pickle review loop (2026-12-22)
Reviewer: subagent `code-reviewer` on model `opencode/big-pickle`, dispatched
after every design step. First review verdict: FAIL.
- Fixed (b24c678): double active indicator in the settings sidebar.
- Open minors for the next loop: dead duplicate `box-shadow` on `.mini`;
  redesign CSS layered as overrides instead of folded into the original rules;
  gear button label differs between rail and edit mode; `#pnc .ph` divider
  also affects non-table panels; settings window ignores reduced-motion;
  missing semantic assertions for the rail (roles/aria-selected/tabpanel) and
  overview card structure.
Next design step per the reviewer: unify the duplicated dropdown/settings
CSS into single-source rules and add the a11y assertion pass.

## V2 Loop 2h - dock and card redesign (2026-12-22)
- The dock now holds quick actions only (Focus, Mute, Settings - sharing the
  global shortcut handlers), since the rail already switches sections and the
  old dock duplicated it (Focus even appeared twice).
- Cards got a layered surface (gradient + inner highlight + soft shadow),
  tighter uppercase headers with a glowing accent dot and a compact empty
  state, so Overview no longer shows big hollow boxes.
- Baselines regenerated; npm test green twice. A dock-action DOM check covers
  focus/mute, and it saves/restores the running focus timer like the other
  state-mutating checks.

## V2 Loop 2g - dropdown layout fix (2026-12-22)
- User-reported broken layout: the dock was nested inside the frame (a
  malformed closing-tag replacement) and the tabpanel had 0 width (flex
  sizing), squeezing the Overview cards to a sliver.
- The rail view was rewritten: grid frame (rail | content), correct closing
  tags, dock sticky at the bottom, duplicate section title removed, card
  fills its column. Baselines regenerated; npm test green twice.

## V2 Loop 2f - settings window Escape (2026-12-22)
- Escape clears the settings search, or closes the window when the search is
  already empty. DOM check in the harness; npm test green (31 unit tests).

## V2 Loop 2e - harness message fix (2026-12-22)
- `checkState` claimed "updated" even for freshly created baselines (it checked
  existence after writing). Now it records existence first.
- Full verification pass: npm test green (31 unit tests, all visual + DOM
  checks).

**Next loop plan (Loop 3, settings foundation):**
1. settings registry (schema objects with id/label/type/default/min/max/section)
   driving the settings window controls.
2. Settings tabs from the registry + search across tabs.
3. Theme editor: duplicate/rename/delete/import/export custom themes.
4. Per-setting requiresRestart handling with a "Restart Island" banner.

## V2 Loop 2d - Overview quick controls (2026-12-22)
- Overview now also carries the System and Storage cards under the media and
  agenda cards (read-only summaries with working buttons), all in the same
  2-column grid. `npm test` passes with the existing baselines.

## V2 Loop 2c - Overview / command center (2026-12-22)
**Goal:** the reference image's default layout - media and agenda side by side (V2 3.3).

**Done**
- New Overview section, first in the rail/dock and the default view: a
  2-column card grid with the now-playing card (artwork, title, progress,
  controls) and the agenda card. Empty states come from each card.
- In the edit canvas the Overview card is a plain summary so no element ids
  are duplicated while every section is rendered at once.
- Harness assertions updated for the extra section; table/theme baselines
  regenerated, two runs identical.

**Next:** quick controls in Overview, then the V2 Loop 3 settings registry.

## V2 Loop 2b - agenda card and calendar source (2026-12-22)
**Goal:** the reference's agenda card needs real calendar data (V2 3.3).

**Done**
- `daemon/ics.js`: small iCalendar reader (unfold, VEVENT, DTSTART/DTEND/
  SUMMARY, all-day, sorted upcoming) - unit-tested.
- `daemon/calendar.js`: reads the `.ics` path from settings, watches its
  directory (no polling), pushes upcoming events (or a clear error state) to
  the island; reconfigured on every settings change.
- Settings: `calendar.icsPath` (validated string) with a path field in the
  settings window's Notifications section.
- Renderer: Agenda section (rail + dock), showing today/upcoming events,
  hides past ones, empty state explains how to configure it.
- Bug fixed: deep-linking into a section while the dropdown was already open
  did not switch the rail (S.tsection was only set when opening).

**Tests:** `npm test` - 31 unit tests, agenda DOM check (2 rows, past event
filtered), all baselines deterministic over two runs.

**Known issues / next**
- TZIDs are ignored (local wall-clock); agenda is a single local file.

## V2 Loop 2 - dropdown table and default layout (2026-12-22)
**Goal:** the dropdown shell as a big command table with a dock (prompt V2 3.1-3.5).

**Done**
- Default dropdown geometry is now wide and tall: table.width default 860 px
  (clamped by the window) and a 430 px body, so the header and gear stay put
  while the content scrolls.
- Bottom dock in the rail view: one item per visible section plus Settings,
  each with icon + label, active state and hover lift; horizontal scroll when
  it overflows. All items do something real (switch section / open settings).
- Card hover highlight and a dock hover animation.
- Settings window width slider follows the new 400-860 range.

**Tests:** `npm test` - 29 unit tests, all DOM checks, every table/theme
baseline regenerated for the new geometry, two consecutive runs identical.

**Known issues / next**
- The reference's side-by-side media + agenda cards need an agenda data
  source (local .ics) - next.
- Dock items are section shortcuts for now; app launchers and custom actions
  come with the module registry (Loop 4).

## V2 Loop 1 - new interaction model (2026-12-22)
**Goal:** one unified dropdown instead of per-icon panels (prompt V2 section 2).

**Done**
- Every pill icon, the pill itself, the transient pills and the banner's
  "more" all open the same dropdown; icons select their section inside it.
- The dropdown has an internal vertical icon rail: exactly one section is
  visible at a time and switching happens in place (slide/fade), never a
  separate panel or window.
- Gear in the dropdown's top-left opens the separate settings window.
- Close via pill toggle, Esc, outside click or the header close button.
- Edit mode (Customize) keeps the previous all-sections canvas: drag order,
  remove/re-add, layouts, columns, spacing, width, pages.
- Also committed the pending table paging work (`table.perPage`, page dots,
  settings slider).

**Tests:** `npm test` - 29 unit tests, all visual baselines deterministic over
two runs, plus DOM checks for icon-to-dropdown, rail switching, paging,
folding, layouts, edit cancel, bluetooth, transfers, clipboard, quiet hours,
shortcuts, sysmon, relative times, and the settings window liveness/theme.

**Known issues / next**
- The dropdown is still the old card look inside; V2 Loop 2 is the big
  reference-style layout (media + agenda cards, dock, ~860x560 geometry).
- Settings window is still the one-section-per-page style; V2 Loop 3 wants the
  schema registry + tabs + theme editor.
- Real-session checks are in NEEDS-CHECK.md.

## Part 6 - daemons & IPC backend for the customization surface (2026-12-22)
**Goal:** every new customization option gets real backend data, a persisted
setting and an honest unavailable state - no fake data, no blocking UI.

**Done**
- `daemon/status.js` (new, 15 probes): one availability snapshot per data
  source (session bus, battery, power, Wi-Fi, network, Bluetooth, audio,
  microphone, camera, sensors, storage, clipboard, calendar, updates, VPN,
  GPU) as `ok | unavailable | error` with a reason. Cheap fs/env probes only;
  daemons can `report()` a real failure over a probe guess. `GROUP_SOURCES`
  maps a settings group to the source that gates it. Pushes
  `shiru:status-state`; `shiru:status-get` / `shiru:status-refresh`.
- `daemon/settings-guard.js` (new): rotating backups, list/prune, validated
  restore, import merge, export formatting, debounced external-change watch.
- `daemon/logbus.js` (new): `advanced.logLevel`-filtered log stream (ring
  buffer 200) forwarded as `shiru:log-line` for the developer view.
- `main.js` persistence wiring: pre-write backups (`advanced.autoBackup`,
  `backupCount`), safe mode with a write guard and `shiru:safe-exit`,
  external reload (`configWatch`, `watchInterval`), `importMerge`,
  `exportFormat`, IPC tracing (`ipcTrace`), daemon retries (`daemonRetries`),
  `devTools`, local-only `crashReports`/`telemetry` logs.
- `main.js` island wiring: `island.position`, `marginX`, `marginTop`,
  `alwaysOnTop`, `clickThrough`, `multiMonitor` now drive the real window.
- `daemon/system.js`: `system.pollInterval` applies; real kernel, uptime,
  load, swap and CPU temperature in the pushed state (`showKernel`,
  `showUptime`, `showLoad`, `showSwap`, `showTemp`, `tempUnit`).
- `daemon/updates.js`: `system.updateCheck` hours apply; `updateChannel`
  beta also counts AUR updates via paru/yay; failed checks push an `error`
  instead of a fake zero.
- `daemon/clipboard.js` + `clip-history.js`: `clip.maxItems` applies live.
- New tests: status, logbus, settings-guard, clip-history, system-facts
  (30 tests) - 107 unit tests pass in total.
- Independent review found and this loop fixed: the external watcher could
  reset memory to defaults on a corrupt external write (now classified before
  loading), safe-exit now backs the stored file up before replacing it,
  clipboard registers its IPC handler once across reloads, /proc facts survive
  a missing system bus, status dedupes by payload (not timestamp), and
  mutating settings channels only accept the island/settings windows.

**For the settings window owner (new `window.shiru` methods, all in
preload.js):** `getRegistry()`, `getDefaults()`, `validateSettings(raw)` ->
`{ value, warnings }` (dry run), `backupSettings()`, `listBackups()`,
`restoreBackup(name)`, `getAppInfo()`, `safeState()`, `exitSafeMode()`,
`onStatusState(cb)`, `getStatus()`, `refreshStatus()`, `onLogLine(cb)`,
`getLog()`, `clearLog()`.
Gap found while wiring: `clip.maxItems` is a real stored setting with a live
daemon consumer but has no registry entry yet (registry owner: add one under
the pill/clipboard card).

**Tests:** `node --test test/*.test.js` - 107 pass. Headless app smoke run
(clean HOME, dead session bus): starts, runs, no unhandled rejections, writes
a valid settings file. Integration: safe mode leaves settings.json
byte-identical; an external edit while running logs "reloaded after an
external change" and is not overwritten. Visual harness not run in this loop
(renderer/index.html was being edited by another part at the same time).

**Known issues / next**
- The renderer still has to consume the new channels (status/log/safe mode);
  the settings window can render registry controls generically.
- `electron test/run-tests.js` needs a quiet tree - run it when the renderer
  parts have landed.

### Found outside Part 6 (for the renderer/settings-window owner)
The visual harness was not green when this part ran, and a pristine HEAD
checkout (`git archive HEAD` + the same node_modules, 00177b7) already fails
101/105 checks by itself:
- FAIL input shape follows the dropdown (capture never expands while open)
- FAIL theme-blue (8.150% diff)
- FAIL theme-custom (8.023% diff)
- FAIL panel-transfers (8.835% diff)
The uncommitted renderer/settings-window work in the tree adds further
failures (table-settings, table-clipboard-off, settings-window: a
`Cannot read properties of null (reading 'click')` in the window script).
None of these touch Part 6's files; they are left to their owner.

Follow-ups for other owners from Part 1 (not fixed here - outside this part's files):
- Settings window: its preview map still references removed ids `table.look.headerH` / `table.look.navGap`; use `table.headerH` / `table.navGap` (the shell owns those concepts).
- Dropdown owner (Parts 2-4): `table.look.*` (56 options) and `dock.*` (20) are stored and registered but not consumed by the real dropdown yet; the settings window previews them. Wire them in `setTableLook()`/dock rendering, or drop them.
- Pill Modules: `modules.clipboard` has no pill indicator (stored only); `wifi/vpn/dnd/microphone/camera` map to transient pills, the bell moon and privacy dots rather than standalone slots.

## Part 1 follow-up - commit & verify (2026-12-23)
The shared Part 1 + Part 5 worktree work was committed as ONE combined commit
(4b473e4, amended with this note): 13 files, +2599/-911.
Verification on the committed tree:
- Unit suite: 100/100 pass (settings, registry, paths, sysmon, ics, status,
  logbus, settings-guard, clip-history).
- Harness: 120/130 pass. The 10 failures match pristine HEAD exactly
  (pill-media 0.140%, theme-light, table-agenda/clipboard/media/focus-idle/
  settings/clipboard-off, panel-transfers, panel-bt) - pre-existing
  environmental or in-progress baseline drift, not a regression; HEAD also
  fails the a11y check, which this tree fixes.
- V2 interaction checks pass: pill icons open the one dropdown, segmented
  nav, wheel face cycle, reduced motion, gear keep-open, input shape
  returns to pill-only on close.
- Persistence is covered by the settings store round-trip tests; a desktop
  restart and multi-resolution check cannot run in this headless sandbox.
Screenshots: docs/screenshots/agent-loop-part1-followup/.
Handoff: table.look.* (56 options) and dock.* (20) are stored and registered
but the dropdown shell belongs to Parts 2-4 - the shell owner must wire them
in setTableLook()/dock rendering or drop them. The Settings window preview
map still references removed ids table.look.headerH/navGap (use
table.headerH/navGap).

## Integration review fixes (SubQ Savant follow-up, 2026-12-23)
- settings-window: bound IPC listeners once in `loadBridge()` (guard flag) so
  restoreBackup()/exitSafeMode() no longer register duplicate onSettingsChanged/
  onLogLine/onStatusState handlers; made getRegistry() consumption real by
  comparing bridge vs embedded section ids and warning on mismatch.
- settings-window: restoreBackup() now requires a confirm() step before replacing
  settings.
- renderer: removed the duplicate "N more not shown" note in the xf section
  (kept the single secLimitNote() copy).
- renderer: hid the bluetooth device chevron when `sections.bt.showDetails` is
  off (header toggle was already gated).
- renderer: dropped identity prettyKey mappings (Max items/Chip style/Text scale)
  and added px/% units to numeric section-option chips (radius/gap/artSize/textScale).
- tests: pinned the settings-window nav count to exactly 13; derived
  audit-customization GROUP_SECTIONS from the registry at runtime and assert every
  group resolves to >=1 section.

**Deferred (do not attempt here):** three copies of the option schema
(renderer SECT_SCHEMA, settings-window registry-driven controls, settings-registry)
need a shared schema module across renderer/settings/registry - bigger refactor,
parked for a dedicated part.

## Lock/unlock position jump fix (2026-12-23)

**Task (dev A):** island jumps to left/right screen corner after screen lock/unlock; must return to configured position (top-center by default, honoring offset/margins/multi-monitor).

**Root cause (stated before fixing):**
- `main.js` computed placement in `positionIsland()` (now a thin wrapper) from `display.bounds` + settings, which is correct math, but it was only re-applied in two cases: (1) `handleDisplayChange()` (`main.js`, display-metrics-changed/added/removed handler) which re-positioned ONLY when the display id changed (`if (win && d.id !== currentDisplayId) { ... win.setPosition(...) }`), and (2) `applyIslandSettings()` on settings changes. On a lock/unlock the compositor (KWin/XWayland) can move the dock window; the subsequent display-metrics-changed event often reports the SAME display id, so the old code skipped repositioning and left the window at the compositor-imposed corner. There was also no main-process hook for unlock (daemon/lock.js only pushed `shiru:lock-state` to the renderer).
- Secondary risk: position callers passed `win.getBounds().width` (live window geometry). The window width is fixed (900) but the rule for this fix is to never derive placement from stale window geometry.

**Fix (minimal):**
- Extracted pure `computePillPosition(workArea, winSize, islandSettings) -> {x,y}` into `daemon/position.js` (no Electron). It computes x/y from the display rect + configured `position`/`marginX`/`marginTop` only; it takes no previous window position, so stale geometry cannot influence it.
- `main.js` `positionIsland()` now delegates to `computePillPosition()` and falls back to the fixed `WINDOW_W` (900) instead of live window width.
- `handleDisplayChange()` now ALWAYS re-applies the configured position for the current display (same id or not) and only calls `setPosition` when x/y actually differ; it uses `WINDOW_W`, not `win.getBounds().width`. This covers display-metrics-changed after unlock.
- `applyIslandSettings()` now uses `WINDOW_W` for positioning.
- `daemon/lock.js` gained a small `onChange(fn)` subscriber (compatible; replays last known state; cleared on stop). `main.js` subscribes and, on unlock (`locked === false`), re-asserts the configured position from `currentDisplay.bounds` + settings + `WINDOW_W`, then refreshes panel bounds. This covers unlocks where no display event fires.
- `main.js` also defines module-level `WINDOW_W/H` constants (900x700) as the single source for placement.

**Files changed (owned):** `daemon/position.js` (new, pure), `main.js`, `daemon/lock.js`, `test/position.test.js` (new), `PROGRESS.md`.

**Tests:** `test/position.test.js` (12 tests) covers normal top-center, default when settings missing, marginTop (vertical offset), marginX, top-left/right with margins, odd width rounding, multi-monitor display-origin offsets (positive and negative x), the unlock scenario (same inputs => same configured position; no previous-position parameter, so stale corner coordinates cannot affect result), out-of-range margin clamping, and non-finite/missing width fallback (no NaN). 
- `export XDG_RUNTIME_DIR=/run/user/1000; node --test test/*.test.js` => 129 pass, 0 fail (includes the 12 new position tests).
- `export XDG_RUNTIME_DIR=/run/user/1000; electron test/run-tests.js --ozone-platform=headless` => `264/264 visual checks passed`, `RESULT: PASS` (all diffs 0.000%, no baseline changes).

**Honest limitation:** a real screen lock/unlock cannot be reproduced in this headless/no-display environment, so the fix is proven by the pure placement unit tests and by the code path (display-metrics-changed + explicit unlock hook both re-apply computed position). The actual on-desktop lock/unlock behaviour must be verified by the user on their KDE/Wayland session.

## Dropdown table open/close animation polish (2026-12-24)

**Task:** the table dropdown opening/closing felt laggy and buggy; make the motion smooth without changing the V2 dropdown contract or motion knobs.

**Root causes found with offscreen frame probes:**
- `renderPanel`'s wrapper called `syncGlow()` synchronously after replacing `#pnc`, before `#pnl.on` / `.pn` / `.tbl` were applied. That forced a full style/layout of the new 12KB table (probe: 94-142ms before first paint) and started `.pw` from its folded style.
- `scrollSec()` used `scrollIntoView`, which scrolled overflow-hidden ancestor `#pnc` (~80-90px) on open, moving the sheet upward then back.
- Close removed `.pn`/`.tbl` at t=0 via `refresh()`, so `#bot/#top` reappeared while the panel was still tall (`#pnl` y 16->60, pill height 420->464), and `.pw` faded opacity 1->0, exposing the glow/desktop behind the opaque sheet.
- Width morph animated `#pill scaleX(k)` and `#inner scaleX(1/k)` with independent eased interpolations; their product was not 1 mid-flight (visible content zoom/pan ~25%).
- `setTimeout(finish, dur+20)` cancelled WAAPI mid-flight when the first frame started late; a 560ms jelly `scale` animation also stacked on the panel morph.
- Fold (~400/240ms), width morph (460/340ms) and content clear (fixed 400ms) used different clocks.

**Fix (renderer/index.html):**
- Motion tokens `--pn-open-dur:var(--pnD)` and `--pn-close-dur:calc(var(--m-base) * var(--mo-pn-close-k,1))`; `#pnl` fold uses those and `--e-morph`. `html.dilk-open-dur` (set by `setTableLook`) lets `look.openDur` win; `look.closeDur` keeps its computed override.
- Close hold `.pnh` on `#isl`: `closePanel()` adds it before `refresh()` and removes `.pn`/`.tbl`; CSS extends the `.pn` visual rules (transparent/no-shadow pill, radius 40, hidden ring, glow follow, hidden `#top/#bot`) plus compact min-height 44/64. The old panel DOM stays until the fold/morph finishes, then `finishPanelClose()` clears `#pnc`, drops `.pnh`, restores trigger focus and syncs glow. Tokenized (`closeSeq`) with fallback timer; rapid reopen cancels it; reduced motion hidden paths clean up synchronously.
- Removed the `.pw` opacity/transform fade and `dropdownIn` (sheet stays fully opaque); kept `.pw.psw` pwin and `.bn` banner fold rules.
- `scrollSec()` now scrolls only the section's `.di-scroll`/`.pb` container, never `#pnc`.
- Removed eager `syncGlow` from the render wrapper and periodic panel sync from the jelly wrapper; RO whole-syncs at rest, y-only during `.wm`; jelly skips panel-slot-only changes and is gated by `motionRM()`.
- Width morph: baked 24 linear keyframes with a cubic-bezier/`linear()` easing sampler, exact inverse `scaleX(1/k)` for `#inner`, matched radius/glow compensation; panel morph duration/easing read the live fold values. Completion uses `Promise.all(animation.finished)` + generation token + generous safety timer (stub-safe). Hidden/RM branches skip the morph and clean the hold.
- `renderPanel(first)` skips the unused `#pill.offsetHeight` read on first open; existing scroll/focus/nav autoscroll behavior preserved.

**Tests:** `test/run-tests.js` adds five checks: synchronous close hold + async cleanup, duration/timing tokens (0.4/0.24s, look 0.48/0.5s, morph curve), rapid reopen cancels cleanup, `scrollSec` never scrolls `#pnc`, reduced-motion close cleans up synchronously. `node --test test/*.test.js` = 143/143. Headless harness = 273/273 twice (`RESULT: PASS`), including prior openAnim/sectionAnim/animSpeed/openDur/closeDur/auto-hide/scrollbar/glow checks.

**Independent probe:** `/tmp/opencode/verify-anim-fix.js` observed 0% inverse-scale error, scrollTop 0, opacity 1, no close jump (top stays 16, `.pnh` holds, height non-increasing), cleanup/focus restored. Wall-clock settle in software offscreen is slower than theoretical thresholds due to offscreen frame latency; GPU live feel requires user confirmation after reinstall.

## Final open/close animation polish (2026-12-24, commits bea1e51 → 07ab4da → 5dd768d)
- Replaced the islandMorph rAF spring and the JS WAAPI width morph with ONE coordinated CSS transition for island↔dropdown open/close: `#isl` width/height, `#pnl` grid-template-rows + overlay margin-top, and `#top/#bot` opacity/visibility all share one clock.
- `#bot/#top` now fade via opacity/visibility instead of `display:none`, avoiding layout snaps; while open `#pnl` overlays them with a negative margin-top equal to pill height + top row height (`--top-h`, `.two` 34px).
- Opaque sheet during reveal: `diIn`/`diInScale`/`diInFade` are transform-only (no opacity ramp), folded `.bn` stays opaque; the grid fold clip is the only reveal.
- Dedicated open/close easings and durations on top of the unified transition: `--e-open:cubic-bezier(.22,1,.36,1)`, `--e-close:cubic-bezier(.4,0,.7,.2)`, `--pn-open-dur:var(--pnD)` (400ms default), `--pn-close-dur:calc(var(--m-base) * var(--mo-pn-close-k,1))` (240ms default); `html.dilk-open-dur` / `html.dilk-close-dur` let `table.look.openDur` / `closeDur` win.
- Staged exit: `#top/#bot` fade/delay at `calc(var(--pn-close-dur)*.5)`, `#pnl:not(.on) .di-sheet>*` fades + translateY(-5px) over `calc(var(--pn-close-dur)*.42)` — content clears first, pill icons return after, no simultaneous pop.
- Reduced-motion (app `.rm`, `.rm2` lowPower/system, media query), hidden-scrollbar-with-wheel, auto-hide, V2 single dropdown and all customization knobs preserved.
- Verification: `node --test test/*.test.js` = 143/143; `electron test/run-tests.js --ozone-platform=headless` = 274/274 twice consecutively (`RESULT: PASS`, no baseline regen). New checks: open/close timing curves, staged close ordering, closeDur override 0.24s→0.5s.

## Unified morph clock release pass (2026-12-26, commit 36542f9)
- Other-session changes found uncommitted in this same worktree (`renderer/index.html`, `test/run-tests.js`) were verified before release: chrome-wrapper glow-deferral scope checked, inline scripts pass `node --check`, unit tests 143/143, headless harness 287/287 (`RESULT: PASS`).
- Architecture: panel open/close returned to ONE clock — `#isl` width/height, `#pnl`/`#ban` grid rows + overlay margin, `#bot/#top` opacity all transition `var(--m-morph)` / `--e-morph` (`cubic-bezier(.32,.72,.24,1)`) in both directions. The staged content-exit fade (`#pnl:not(.on) .di-sheet>*`) was removed: sheet content stays opaque and is revealed/clipped by the fold only.
- Glow sync is deferred during morphs (`glowDirty`/`glowRaf`/`glowMorphing`/`glowTrailing`, `.glowhold` hides the static glow while the morph inline styles are active) and re-synced at settle, so the halo never measures a scaled/clipped rect.
- Banner dismiss clears `#banc` after the parsed close duration (`max(T.banD, closeDur+40)`); hover recovery works with panel/banner open for `stickyOnOpen=false`; `togglePanel` force-reveals (`S.vis=true`) to bypass the reveal gap.

# PROGRESS

One entry per loop. The long-form working notes live in the autonomous-notes
directory; this file is the project history.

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

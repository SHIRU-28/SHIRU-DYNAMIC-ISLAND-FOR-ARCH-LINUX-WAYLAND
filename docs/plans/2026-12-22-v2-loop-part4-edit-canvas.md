# Plan - Part 4: edit canvas, paging & layouts (deep customization)

Controller: autonomous loop, branch `autonomous/cycle-2` in
`/home/SHIRU_28/Documents/SHIRU-DYNAMIC-ISLAND-FOR-ARCH-LINUX-WAYLAND/.autonomous/worktree`.
Base HEAD: 851fa0c (clean).

## Goal

Deeply customize the dropdown edit canvas, paging and layout presets from Settings,
and expose the whole settings schema in the settings registry so every Settings
section is deeply customizable. The V2 interaction contract must not regress:
left-click opens one unified dropdown, tabs switch sections in place, the gear
opens the separate Settings window, and the pill never expands per-icon.

## Rulings (made by the controller, recorded in the ledger)

- R1 - Registry depth: the project schema already holds the required option
  depth (pill 81 leaves, table 131, each other group 20). This loop exposes
  every SCHEMA-described leaf in `settings-registry.js` instead of inventing
  duplicate features in other parts' domains (scope discipline). The counts in
  the prompt are treated as minimums per section.
- R2 - Settings window: `settings-window/index.html` is owned by Part 5 and is
  not touched. New registry sections are documented in PROGRESS.md for its owner.
- R3 - Persistence: `normalize()` in settings.js currently validates only a
  hand-written subset of the groups, so most schema options could never be
  persisted. A generic SCHEMA-driven validator is added so every declared option
  round-trips; defaults and current behaviour are unchanged.
- R4 - Edit canvas defaults preserve today's exact look: `columns: 0` follows
  `table.columns`, `cardMin: 0` means no minimum, `pagerPos: 'top'` matches the
  current in-toolbar pager.
- R5 - No dead controls: the settings window renders registry sections
  `appearance` and `pill` with no generic hook wiring, so adding new options
  there would render inert controls that this loop cannot fix (Part 5 owns the
  window). New look options live in companion sections `appearanceLook` and
  `pillLook` instead, and every unrendered section is documented in PROGRESS.md
  for the Part 5 owner. Cost if wrong: Part 5 renames/merges two sections.

## Task 1 - schema: table.edit + generic SCHEMA normalization (developer-a)

Files owned: `settings.js`, `test/settings.test.js`.

`table.edit` (DEFAULTS), all clamped in `normalize()` and described in SCHEMA:

| key | default | range / enum |
| --- | --- | --- |
| columns | 0 | 0..3 (0 = follow table.columns) |
| cardMin | 0 | 0..320 px (0 = no minimum) |
| density | 'comfy' | comfy / compact |
| layout | 'grid' | grid / list |
| preview | true | bool - show the section body preview in edit cards |
| grip | true | bool - show the drag grip |
| removeBadge | true | bool - show the remove badge |
| stateChip | true | bool - show the Visible/Hidden chip |
| dragHandleOnly | false | bool - drag only from the grip |
| confirm | 'keep' | keep / revert - what toggling edit mode off does |
| animate | true | bool - card entry/reorder animation |
| zebra | false | bool |
| stickyBar | false | bool - toolbar sticky while scrolling |
| maxHeight | 340 | 200..520 px |
| pagerStyle | 'dots' | dots / numbers / labels |
| pagerPos | 'top' | top / bottom / both |
| pageWrap | false | bool |
| rememberPage | false | bool |
| pageSize | 0 | 0..6 (0 = table.perPage) |
| wheelPage | false | bool |
| layoutSort | 'saved' | saved / name / recent |
| layoutMeta | false | bool |
| defaultLayout | '' | text (a saved layout name) |
| autoApply | false | bool |

Also: generic validation for every SCHEMA group (nums/bools/enums/colors) with
unknown-key warnings; unit tests for table.edit and the look groups.

## Task 2 - edit canvas wiring (developer-b)

Files owned: `renderer/index.html` (edit canvas branch only), `test/run-tests.js`,
`test/baseline/table-edit*.png`, `test/baseline/table-pages*.png`.

- `EEDIT` object (defaults exactly as the table above), loaded from
  `table.edit` in `applyTable()`, saved in `saveTable()`.
- Edit canvas applies: columns/cardMin/layout/density/preview/grip/removeBadge/
  stateChip/dragHandleOnly/animate/zebra/stickyBar/maxHeight.
- Pager: dots/numbers/labels, top/bottom/both, prev/next with optional wrap,
  page-size override while editing, wheel paging at the scroll edge,
  remember-page across edit sessions.
- Layout presets: sort (saved/name/recent), meta line, default layout for Reset,
  auto-apply once per session.
- Confirm mode: toggling edit off keeps or reverts.
- DOM checks + baselines (`table-edit-dense`, `table-edit-pager`, `table-edit-list`)
  and regeneration of the existing edit-canvas baselines the new toolbar changes.
- Reduced motion: every new animation is gated by the existing `.rm` rules.

## Task 3 - registry expansion (developer-a, after Task 1)

File owned: `settings-registry.js`, `test/settings-registry.test.js`.

Expose every SCHEMA leaf (and the scalar table/pill core settings) in exactly one
registry section: Pill customization, Dropdown table customization, Appearance &
Themes, Pill Faces, Floating Pill & Island Behavior, Pill Modules / Live
Activities, Dock & Shortcuts, Notifications & Media, System & Daemons,
Animations & Performance, Accessibility, Advanced / Backup / About, General.
Every entry: id/label/description/type/default/section/keywords, slider min/max
from SCHEMA, select options for enums. Tests assert: default equals the DEFAULTS
leaf, slider range agrees with SCHEMA, every SCHEMA leaf is covered, section
minimums, unique ids.

## Task 4 - verification and review (qa-tester, code-reviewer)

- `node --test test/settings.test.js test/settings-registry.test.js test/paths.test.js test/sysmon.test.js test/ics.test.js`
- `npm test` (same + `electron test/run-tests.js --ozone-platform=headless`) twice.
- App start check, V2 contract checks, screenshot collection.

## Acceptance

- Full suite green twice, worktree committed and clean, no regressions outside
  the intended edit-canvas baselines, PROGRESS.md / DESIGN_DECISIONS.md updated.

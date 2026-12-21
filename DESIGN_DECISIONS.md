# DESIGN DECISIONS

Ambiguous choices in this project and why they went the way they did.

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

## Test harness
- `test/run-tests.js` runs the renderer offscreen with the real HTML/CSS and
  mock data (no `window.shiru`), freezes the clock, seeded random, CSS
  animations, repeating timers and WAAPI so screenshots are deterministic, and
  stubs `Element.prototype.animate`.
- Visual baselines are snapshots of the current look; behaviour is asserted
  separately with DOM checks, because a page with a JS error still renders a
  stable (blank) screenshot.

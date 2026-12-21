// Settings registry for the Shiru Dynamic Island (V2 prompt section 4.3).
// One declarative entry per stored setting - id, label, description, control
// type, section and default - so the settings window renders every control from
// data instead of hardcoded markup. Pure data, like settings.js: no electron and
// no DOM, so main, the windows and plain node can all load it.
// test/settings-registry.test.js keeps the ids honest against DEFAULTS.
'use strict';

// Settings window sections, in navigation order. Entries are grouped under
// these ids by their `section` field; SECTIONS itself only names them.
const SECTIONS = [
  { id: 'appearance', label: 'Appearance & Themes' },
  { id: 'faces', label: 'Pill Faces' },
  { id: 'floating', label: 'Floating Pill & Island Behavior' },
  { id: 'modules', label: 'Pill Modules / Live Activities' },
  { id: 'dropdown', label: 'Dropdown Menu' },
  { id: 'dock', label: 'Dock & Shortcuts' },
  { id: 'notifications', label: 'Notifications & Media' },
  { id: 'system', label: 'System & Daemons' },
  { id: 'animations', label: 'Animations & Performance' },
  { id: 'accessibility', label: 'Accessibility' },
  { id: 'advanced', label: 'Advanced / Backup / About' },
];

// One entry per leaf of DEFAULTS in settings.js, in DEFAULTS order, plus the
// stored schema version. table.layouts is dynamic (saved presets) and skipped.
// `type` is one of: toggle | slider | color | text | select | list.
// `default` mirrors settings.js - the unit tests re-check every value.
// Sliders carry min/max (and usually step) matching normalize()'s ranges.
const SETTINGS = [
  // appearance.* - the island's look
  {
    id: 'appearance.accent', label: 'Accent colour', description: 'Highlight colour used across the island',
    type: 'color', section: 'appearance', default: '#00D100',
  },
  {
    id: 'appearance.glow', label: 'Glow intensity', description: 'Halo brightness around the pill',
    type: 'slider', section: 'appearance', default: 35, min: 0, max: 100, step: 1,
  },
  {
    id: 'appearance.pillOpacity', label: 'Pill opacity', description: 'Opacity of the pill background',
    type: 'slider', section: 'appearance', default: 100, min: 60, max: 100, step: 1,
  },
  {
    id: 'appearance.theme', label: 'Theme', description: 'Island surface theme',
    type: 'text', section: 'appearance', default: 'default',
  },
  {
    id: 'appearance.pillColor', label: 'Custom pill colour', description: 'Pill background colour (#RRGGBB, empty = theme colour)',
    type: 'color', section: 'appearance', default: '',
  },
  {
    id: 'appearance.radius', label: 'Pill radius', description: 'Corner radius of the pill in pixels',
    type: 'slider', section: 'appearance', default: 22, min: 14, max: 30, step: 1,
  },
  // general.* - clock and motion preferences
  {
    id: 'general.h12', label: '12-hour clock', description: 'Show 10:24 PM instead of 22:24',
    type: 'toggle', section: 'appearance', default: false,
  },
  {
    id: 'general.longDate', label: 'Long date', description: 'Spell out the weekday and month',
    type: 'toggle', section: 'appearance', default: false,
  },
  {
    id: 'general.reducedMotion', label: 'Reduced motion', description: 'Turn off animations and transitions',
    type: 'toggle', section: 'appearance', default: false,
  },
  // notifications.* - banners, DND and quiet hours
  {
    id: 'notifications.dnd', label: 'Do not disturb', description: 'Silence notification banners',
    type: 'toggle', section: 'notifications', default: false,
  },
  {
    id: 'notifications.mutedUntil', label: 'Muted until', description: 'Epoch ms until banners stay muted (0 = until DND is turned off)',
    type: 'text', section: 'notifications', default: 0,
  },
  {
    id: 'notifications.quiet.enabled', label: 'Quiet hours', description: 'Silence banners during a daily time range',
    type: 'toggle', section: 'notifications', default: false,
  },
  {
    id: 'notifications.quiet.from', label: 'Quiet hours start', description: 'Start of the silent range (HH:MM)',
    type: 'text', section: 'notifications', default: '22:00',
  },
  {
    id: 'notifications.quiet.to', label: 'Quiet hours end', description: 'End of the silent range (HH:MM)',
    type: 'text', section: 'notifications', default: '08:00',
  },
  // calendar.*
  {
    id: 'calendar.icsPath', label: 'Calendar file (.ics)', description: 'Local .ics file for the agenda card (empty = not configured)',
    type: 'text', section: 'system', default: '',
  },
  // shortcuts.* - global hotkeys
  {
    id: 'shortcuts.enabled', label: 'Global shortcuts', description: 'Register the desktop-wide shortcuts below',
    type: 'toggle', section: 'dock', default: true,
  },
  {
    id: 'shortcuts.mute', label: 'Mute notifications', description: 'Shortcut that toggles notification mute',
    type: 'text', section: 'dock', default: 'Control+Alt+M',
  },
  {
    id: 'shortcuts.table', label: 'Open the table', description: 'Shortcut that shows or hides the table',
    type: 'text', section: 'dock', default: 'Control+Alt+I',
  },
  {
    id: 'shortcuts.focus', label: 'Start/stop focus', description: 'Shortcut for a 25 minute focus session',
    type: 'text', section: 'dock', default: 'Control+Alt+F',
  },
  // pill.* - the floating island itself
  {
    id: 'pill.face', label: 'Pill face', description: 'Which part of the pill is shown (full, minimal, media, auto)',
    type: 'text', section: 'faces', default: 'full',
  },
  {
    id: 'pill.offsetY', label: 'Vertical offset', description: 'Distance from the top edge in pixels',
    type: 'slider', section: 'floating', default: 0, min: -20, max: 40, step: 1,
  },
  {
    id: 'pill.hideDelay', label: 'Auto-hide delay', description: 'Milliseconds before the pill hides again',
    type: 'slider', section: 'floating', default: 1000, min: 500, max: 5000, step: 100,
  },
  {
    id: 'pill.widgets.sysmon', label: 'System monitor widget', description: 'CPU, RAM and network speed in the pill',
    type: 'toggle', section: 'modules', default: false,
  },
  {
    id: 'pill.widgets.clipboard', label: 'Clipboard history', description: 'Keep the last copies in memory on this PC only',
    type: 'toggle', section: 'modules', default: false,
  },
  // table.* - the dropdown table
  {
    id: 'table.order', label: 'Section order', description: 'Section ids, first shown first (empty = built-in order)',
    type: 'list', section: 'dropdown', default: [],
  },
  {
    id: 'table.hidden', label: 'Hidden sections', description: 'Section ids hidden from the table',
    type: 'list', section: 'dropdown', default: [],
  },
  {
    id: 'table.collapsed', label: 'Collapsed sections', description: 'Section ids shown but folded to their header',
    type: 'list', section: 'dropdown', default: [],
  },
  {
    id: 'table.columns', label: 'Columns', description: 'Card columns side by side',
    type: 'slider', section: 'dropdown', default: 1, min: 1, max: 2, step: 1,
  },
  {
    id: 'table.gap', label: 'Card spacing', description: 'Space between cards in pixels',
    type: 'slider', section: 'dropdown', default: 9, min: 4, max: 24, step: 1,
  },
  {
    id: 'table.width', label: 'Table width', description: 'Width of the table panel in pixels',
    type: 'slider', section: 'dropdown', default: 860, min: 400, max: 860, step: 10,
  },
  {
    id: 'table.perPage', label: 'Sections per page', description: '0 shows every section on one page',
    type: 'slider', section: 'dropdown', default: 0, min: 0, max: 6, step: 1,
  },
  // stored schema version (written by the app, shown for completeness)
  {
    id: 'version', label: 'Settings version', description: 'Schema version of the stored settings file, managed by the app',
    type: 'text', section: 'advanced', default: 1,
  },
];

/* The current settings window still reads SECTIONS[].settings; keep it fed from
   the flat list until the V2 window is built on bySection(). */
for (const s of SETTINGS) {
  const sec = SECTIONS.find((x) => x.id === s.section);
  if (!sec) continue;
  (sec.settings = sec.settings || []).push(s);
}

// Entry for one setting id, or undefined.
function get(id) {
  return SETTINGS.find((s) => s.id === id);
}

// Every entry of one section ([] for an unknown section).
function bySection(sectionId) {
  return SETTINGS.filter((s) => s.section === sectionId);
}

// Compares the registry with a defaults object (normally DEFAULTS):
//   missing    - leaf ids in defaults that have no registry entry
//   unknown    - entry ids that are not leaves of defaults
//   duplicates - entry ids listed more than once
// `skip` prunes subtrees that are not fixed settings (table.layouts = presets).
function checkRegistry(defaults, skip = ['table.layouts']) {
  const ids = [];
  const walk = (obj, prefix) => {
    for (const key of Object.keys(obj)) {
      const id = prefix ? `${prefix}.${key}` : key;
      if (skip.includes(id)) continue;
      const v = obj[key];
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) walk(v, id);
      else ids.push(id);
    }
  };
  if (defaults !== null && typeof defaults === 'object') walk(defaults, '');
  const registryIds = SETTINGS.map((s) => s.id);
  const missing = ids.filter((id) => !registryIds.includes(id));
  const unknown = registryIds.filter((id) => !ids.includes(id));
  const duplicates = registryIds.filter((id, i) => registryIds.indexOf(id) !== i);
  return { missing, unknown, duplicates: [...new Set(duplicates)] };
}

const REGISTRY = { SECTIONS, SETTINGS, get, bySection, checkRegistry };

/* CommonJS for main/unit tests, a plain global for the settings window (it is
   loaded with a <script> tag there, where `module` does not exist). */
if (typeof module !== 'undefined' && module.exports) module.exports = REGISTRY;
else if (typeof window !== 'undefined') window.SettingsRegistry = REGISTRY;

// Settings registry for the Shiru Dynamic Island.
// One declarative list of every user-facing setting: the settings window renders
// its controls from it and test/settings-registry.test.js keeps the ids honest
// against DEFAULTS in settings.js.
// Pure data - no electron, no DOM - so main, the windows and plain node can use it.
'use strict';

// Control types the settings window knows how to render.
const TYPES = ['toggle', 'slider', 'color', 'select', 'text', 'keybind'];

// Core setting fields: id, label, description, type, default, section plus the
// optional min/max/step (slider), requiresRestart and keywords.
// Extra fields this UI uses on top of that:
//   options  [{ value, label }] for a select, or the preset palette of a colour
//   unit     suffix of the slider value label ('px', '%', 's', ...)
//   hook     { attr, key? } dataset hook the settings window wires live edits to
//   hint     extra helper line under the control
const SECTIONS = [
  {
    id: 'general',
    label: 'General',
    icon: 'sliders',
    settings: [
      {
        id: 'general.h12', label: '12-hour clock', description: 'Show 10:24 PM instead of 22:24',
        type: 'toggle', default: false, section: 'general',
        keywords: '12-hour clock time format h12',
      },
      {
        id: 'general.longDate', label: 'Long date', description: 'Monday, June 15 instead of Mon, Jun 15',
        type: 'toggle', default: false, section: 'general',
        keywords: 'long date weekday month',
      },
      {
        id: 'general.reducedMotion', label: 'Reduced motion', description: 'Turn off animations and transitions',
        type: 'toggle', default: false, section: 'general',
        keywords: 'reduced motion animation accessibility',
      },
    ],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    icon: 'sliders',
    settings: [
      {
        id: 'appearance.accent', label: 'Accent color', description: 'Highlight colour used across the island',
        type: 'color', default: '#00D100', section: 'appearance',
        keywords: 'accent color theme swatch',
        options: [
          { value: '#00D100', label: 'Neon Green' },
          { value: '#38BDF8', label: 'Sky' },
          { value: '#A855F7', label: 'Violet' },
          { value: '#EC4899', label: 'Pink' },
          { value: '#F97316', label: 'Orange' },
          { value: '#EF4444', label: 'Red' },
        ],
        hook: { attr: 'data-c' },
      },
      {
        id: 'appearance.theme', label: 'Theme', description: 'Island surface style',
        type: 'select', default: 'default', section: 'appearance',
        keywords: 'theme style look surface',
        options: [
          { value: 'default', label: 'Default' },
          { value: 'blue', label: 'Deep blue' },
          { value: 'forest', label: 'Green' },
          { value: 'black', label: 'Pure black' },
          { value: 'glass', label: 'Liquid glass' },
          { value: 'light', label: 'Light' },
        ],
        hook: { attr: 'data-thm' },
      },
      {
        id: 'appearance.pillColor', label: 'Custom pill colour', description: 'Pill background colour (#RRGGBB)',
        type: 'color', default: '', section: 'appearance',
        keywords: 'custom pill colour color surface',
      },
      {
        id: 'appearance.radius', label: 'Pill radius', description: 'Corner radius of the pill',
        type: 'slider', default: 22, min: 14, max: 30, step: 1, unit: 'px', section: 'appearance',
        keywords: 'radius corners round',
        hook: { attr: 'data-t', key: 'radius' },
      },
      {
        id: 'appearance.glow', label: 'Glow intensity', description: 'Halo brightness around the pill',
        type: 'slider', default: 35, min: 0, max: 100, step: 1, unit: '', section: 'appearance',
        keywords: 'glow intensity brightness',
        hook: { attr: 'data-k', key: 'glow' },
      },
      {
        id: 'appearance.pillOpacity', label: 'Pill opacity', description: 'Transparency of the pill background',
        type: 'slider', default: 100, min: 60, max: 100, step: 1, unit: '%', section: 'appearance',
        keywords: 'pill opacity transparency background',
        hook: { attr: 'data-k', key: 'pill' },
      },
    ],
  },
  {
    id: 'pill',
    label: 'Pill',
    icon: 'bell',
    settings: [
      {
        id: 'pill.face', label: 'Pill face', description: 'Which part of the pill is shown',
        type: 'select', default: 'full', section: 'pill',
        keywords: 'pill face layout minimal media clock',
        options: [
          { value: 'full', label: 'Full' },
          { value: 'minimal', label: 'Minimal' },
          { value: 'media', label: 'Media' },
          { value: 'auto', label: 'Auto' },
        ],
        hint: 'Minimal hides the icon row; Media shows the current track instead of the date; Auto follows playback. Scroll over the pill to cycle them.',
        hook: { attr: 'data-face' },
      },
      {
        id: 'pill.offsetY', label: 'Vertical offset', description: 'Distance of the pill from the top edge',
        type: 'slider', default: 0, min: -20, max: 40, step: 1, unit: 'px', section: 'pill',
        keywords: 'offset position top margin move',
        hook: { attr: 'data-p', key: 'offsetY' },
      },
      {
        id: 'pill.widgets.sysmon', label: 'System monitor widget', description: 'CPU, RAM and network speed in the pill and the System panel',
        type: 'toggle', default: false, section: 'pill',
        keywords: 'widget system monitor cpu ram network speed',
        hook: { attr: 'data-w', key: 'sysmon' },
      },
      {
        id: 'pill.widgets.clipboard', label: 'Clipboard history', description: 'Keeps the last 20 copies in memory on this PC only (cleared on restart)',
        type: 'toggle', default: false, section: 'pill',
        keywords: 'clipboard history copy paste privacy',
        hook: { attr: 'data-w', key: 'clipboard' },
      },
      {
        id: 'pill.hideDelay', label: 'Auto-hide delay', description: 'How long the pill stays before it hides again',
        type: 'slider', default: 1000, min: 500, max: 5000, step: 100, unit: 's', section: 'pill',
        keywords: 'hide delay timeout auto hide',
        hook: { attr: 'data-p', key: 'hideDelay' },
      },
    ],
  },
  {
    id: 'table',
    label: 'Table',
    icon: 'home',
    settings: [
      {
        id: 'table.columns', label: 'Columns', description: 'Cards side by side',
        type: 'select', default: 1, section: 'table',
        keywords: 'columns layout grid',
        options: [
          { value: '1', label: '1 column' },
          { value: '2', label: '2 columns' },
        ],
      },
      {
        id: 'table.perPage', label: 'Sections per page', description: '0 shows every section on one page',
        type: 'slider', default: 0, min: 0, max: 6, step: 1, unit: '', section: 'table',
        keywords: 'pages paging sections per page',
      },
      {
        id: 'table.width', label: 'Table width', description: 'Width of the table panel',
        type: 'slider', default: 860, min: 400, max: 860, step: 10, unit: 'px', section: 'table',
        keywords: 'width size panel wide',
      },
      {
        id: 'table.gap', label: 'Card spacing', description: 'Space between cards',
        type: 'slider', default: 9, min: 4, max: 24, step: 1, unit: 'px', section: 'table',
        keywords: 'spacing gap between cards',
      },
    ],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    icon: 'bell',
    settings: [
      {
        id: 'notifications.quiet.enabled', label: 'Quiet hours', description: 'No notification banners during a daily range - the history still fills',
        type: 'toggle', default: false, section: 'notifications',
        keywords: 'quiet hours silence schedule night do not disturb',
      },
      {
        id: 'notifications.quiet.from', label: 'Quiet hours start', description: 'Start of the silent range (HH:MM)',
        type: 'text', default: '22:00', section: 'notifications',
        keywords: 'quiet hours from start time',
      },
      {
        id: 'notifications.quiet.to', label: 'Quiet hours end', description: 'End of the silent range (HH:MM)',
        type: 'text', default: '08:00', section: 'notifications',
        keywords: 'quiet hours to end time',
      },
    ],
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    icon: 'timer',
    settings: [
      {
        id: 'shortcuts.enabled', label: 'Global shortcuts', description: 'Work anywhere on the desktop',
        type: 'toggle', default: true, section: 'shortcuts',
        keywords: 'shortcuts keys global hotkey enable',
      },
      {
        id: 'shortcuts.mute', label: 'Mute notifications', description: 'Toggle notification mute',
        type: 'keybind', default: 'Control+Alt+M', section: 'shortcuts',
        keywords: 'mute shortcut key do not disturb',
      },
      {
        id: 'shortcuts.table', label: 'Open the table', description: 'Show or hide the dropdown table',
        type: 'keybind', default: 'Control+Alt+I', section: 'shortcuts',
        keywords: 'table shortcut key open',
      },
      {
        id: 'shortcuts.focus', label: 'Start/stop focus', description: 'Start or end a 25 min focus session',
        type: 'keybind', default: 'Control+Alt+F', section: 'shortcuts',
        keywords: 'focus shortcut key timer',
      },
    ],
  },
  {
    id: 'calendar',
    label: 'Calendar',
    icon: 'cal',
    settings: [
      {
        id: 'calendar.icsPath', label: 'Calendar file (.ics)', description: 'Local .ics file for the agenda card (empty = not configured)',
        type: 'text', default: '', section: 'calendar',
        keywords: 'calendar agenda ics file path',
      },
    ],
  },
];

const REGISTRY = { TYPES, SECTIONS };

/* CommonJS for main/unit tests, a plain global for the settings window (it is
   loaded with a <script> tag there, where `module` does not exist). */
if (typeof module !== 'undefined' && module.exports) module.exports = REGISTRY;
else if (typeof window !== 'undefined') window.SettingsRegistry = REGISTRY;

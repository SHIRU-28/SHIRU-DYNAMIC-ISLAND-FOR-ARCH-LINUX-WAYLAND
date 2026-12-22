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
/* Part 3: per-section display options of the dropdown bodies. Compact helpers
   keep the declarative list readable; each entry is an ordinary setting. */
const secOpt = (sec, key, label, desc, type, def, extra = {}) => ({
  id: `sections.${sec}.${key}`, label, description: desc, type, default: def,
  section: 'sections', keywords: `${sec} section display ${key} ${label}`, ...extra,
});
const secBool = (sec, key, label, desc, def) => secOpt(sec, key, label, desc, 'toggle', def);
const secNum = (sec, key, label, desc, def, min, max, unit = '') =>
  secOpt(sec, key, label, desc, 'slider', def, { min, max, step: 1, unit });
const secPick = (sec, key, label, desc, def, options) =>
  secOpt(sec, key, label, desc, 'select', def, { options: options.map(([value, l]) => ({ value, label: l })) });
const SEC_OPTS = [
  secPick('common', 'density', 'Section density', 'Comfortable or compact spacing in every section body', 'comfortable', [['comfortable', 'Comfortable'], ['compact', 'Compact']]),
  secNum('common', 'radius', 'Section corner radius', 'Corner radius of cards, blocks and empty states', 24, 0, 32, 'px'),
  secNum('common', 'gap', 'Section spacing', 'Space between rows and blocks inside a section', 8, 0, 20, 'px'),
  secNum('common', 'textScale', 'Section text scale', 'Size of titles and row text in the sections', 100, 85, 130, '%'),
  secBool('common', 'showChips', 'Status chips', 'Show the small status chips in section rows', true),
  secBool('common', 'showTimes', 'Timestamps', 'Show relative times on rows that have one', true),
  secBool('common', 'emptyHints', 'Empty-state hints', 'Explain what an empty section will show', true),
  secBool('common', 'stagger', 'Row entrance stagger', 'Rows fade in one after another', true),
  secBool('common', 'hover', 'Row hover highlight', 'Brighten a row under the pointer', true),
  secBool('common', 'dividers', 'Row dividers', 'Separate stacked rows with a hairline', false),
  secPick('common', 'chipStyle', 'Chip style', 'Surface style of the status chips', 'soft', [['soft', 'Soft'], ['outline', 'Outline'], ['solid', 'Solid']]),
  secPick('common', 'motion', 'Section motion', 'How much the section bodies animate', 'full', [['full', 'Full'], ['subtle', 'Subtle'], ['off', 'Off']]),

  secBool('overview', 'showMedia', 'Media card', 'Now playing in the Overview hero', true),
  secBool('overview', 'showAgenda', 'Agenda card', 'Upcoming events tile in Overview', true),
  secBool('overview', 'showSystem', 'System card', 'Battery and Wi-Fi tile in Overview', true),
  secBool('overview', 'showStorage', 'Storage card', 'Disk usage tile in Overview', true),
  secBool('overview', 'showFocus', 'Focus card', 'Focus timer tile in Overview', true),

  secBool('media', 'showArt', 'Album art', 'Artwork in the media hero', true),
  secNum('media', 'artSize', 'Artwork size', 'Size of the artwork in the media hero', 64, 48, 88, 'px'),
  secBool('media', 'showArtist', 'Artist line', 'Artist under the track title', true),
  secBool('media', 'showTimeline', 'Progress timeline', 'Elapsed, progress and duration', true),
  secBool('media', 'showTransport', 'Transport controls', 'Previous, play/pause and next', true),
  secBool('media', 'showKicker', 'Now playing label', 'Small "Now playing" eyebrow', true),

  secBool('notif', 'groupRuns', 'Group by app', 'Consecutive notifications from one app share a group', true),
  secBool('notif', 'showBody', 'Notification body', 'The message text under each title', true),
  secBool('notif', 'showActions', 'Action buttons', 'Inline actions a notification provides', true),
  secBool('notif', 'showUnreadDot', 'Unread dot', 'Mark the newest unread notification', true),
  secBool('notif', 'showMeta', 'App and time line', 'App name and relative time above the title', true),
  secNum('notif', 'maxItems', 'Rows shown', 'Maximum notifications listed (0 = all)', 0, 0, 20),

  secNum('agenda', 'maxEvents', 'Events shown', 'Maximum events listed', 6, 1, 10),
  secBool('agenda', 'hidePast', 'Hide past events', 'Only show events that are still ahead', true),
  secBool('agenda', 'showHero', 'Next-event hero', 'Highlight the next event on its own card', true),
  secBool('agenda', 'showDay', 'Day labels', 'Show the weekday or date next to the time', true),
  secBool('agenda', 'clock24', '24-hour times', 'Show 18:00 instead of 6:00 PM', false),

  secBool('bt', 'showHero', 'Adapter summary', 'Connected and paired counts at the top', true),
  secBool('bt', 'connectedFirst', 'Connected devices first', 'Sort connected devices above the rest', false),
  secBool('bt', 'showBattery', 'Battery levels', 'Battery in device rows and details', true),
  secBool('bt', 'showSignal', 'Signal strength', 'RSSI in the expanded device details', true),
  secBool('bt', 'showDetails', 'Device details', 'Expandable per-device detail block', true),

  secBool('sys', 'showBattery', 'Battery row', 'Battery percentage, state and estimate', true),
  secBool('sys', 'showWifi', 'Wi-Fi row', 'Network name, signal and VPN', true),
  secBool('sys', 'showVpn', 'VPN name', 'Name of the connected VPN, when one is up', true),
  secBool('sys', 'showSysmon', 'System monitor stats', 'CPU, RAM and network speed when the widget is on', true),
  secBool('sys', 'showMeter', 'Battery and signal meters', 'Small bars next to the values', true),

  secBool('sto', 'showAggregate', 'Combined usage', 'Free space and one bar across all volumes', true),
  secBool('sto', 'showDevices', 'Volume rows', 'One row per mounted volume', true),
  secBool('sto', 'showMount', 'Mount and device info', 'Mount point, device type and disk name', true),
  secBool('sto', 'showActivity', 'Activity dot', 'Pulse while a volume is busy', true),

  secBool('xf', 'showOverflow', 'Other activity rows', 'Compact rows for other pill activity', true),
  secBool('xf', 'showProgress', 'Progress bars', 'Per-transfer progress', true),
  secNum('xf', 'maxRows', 'Transfer rows', 'Maximum transfers listed (0 = all)', 0, 0, 12),
  secBool('xf', 'showCancel', 'Cancel button', 'Cancel a running job from its row', true),

  secBool('priv', 'showHero', 'Active-source summary', 'One line summarising active sources', true),
  secBool('priv', 'showSource', 'Source names', 'Which app is using the source', true),
  secBool('priv', 'showDuration', 'Active duration', 'How long the source has been active', true),
  secBool('priv', 'showIcons', 'Source icons', 'Microphone, camera and screen glyphs', true),

  secBool('focus', 'showPresets', 'Preset buttons', '15, 25 and 50 minute starters', true),
  secBool('focus', 'showProgress', 'Session progress bar', 'Progress through the running session', true),
  secBool('focus', 'showHeld', 'Held notifications', 'Count of notifications held by focus', true),
  secBool('focus', 'bigDisplay', 'Large countdown', 'Big remaining-time number', true),

  secNum('clip', 'maxItems', 'Entries shown', 'Maximum clipboard entries listed (0 = all)', 0, 0, 12),
  secBool('clip', 'showChars', 'Character count', 'Length of each copied entry', true),
  secBool('clip', 'showTime', 'Copy time', 'Relative time of each copy', true),
  secBool('clip', 'mono', 'Monospace text', 'Render copied text in a monospace face', true),
  secNum('clip', 'clampLines', 'Text lines', 'Lines of copied text shown before ellipsis', 2, 1, 4),

  secBool('set', 'showAccent', 'Accent group', 'Accent swatches in the Appearance section', true),
  secBool('set', 'showTheme', 'Theme group', 'Theme choices in the Appearance section', true),
  secBool('set', 'showPill', 'Pill look group', 'Pill colour, radius, glow and opacity', true),
  secBool('set', 'showSections', 'Sections group', 'Per-section display options', true),
];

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
  {
    id: 'sections',
    label: 'Sections',
    icon: 'sliders',
    settings: SEC_OPTS,
  },
];

const REGISTRY = { TYPES, SECTIONS };

/* CommonJS for main/unit tests, a plain global for the settings window (it is
   loaded with a <script> tag there, where `module` does not exist). */
if (typeof module !== 'undefined' && module.exports) module.exports = REGISTRY;
else if (typeof window !== 'undefined') window.SettingsRegistry = REGISTRY;

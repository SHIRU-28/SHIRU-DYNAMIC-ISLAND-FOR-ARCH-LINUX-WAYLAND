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
      { id: 'table.radius', label: 'Sheet radius', description: 'Corner radius of the dropdown sheet', type: 'slider', default: 40, section: 'table', min: 28, max: 48, step: 1, unit: 'px', keywords: 'radius corners round sheet dropdown shell' },
      { id: 'table.padX', label: 'Sheet side padding', description: 'Horizontal padding inside the sheet', type: 'slider', default: 18, section: 'table', min: 8, max: 28, step: 1, unit: 'px', keywords: 'padding horizontal sides sheet spacing' },
      { id: 'table.padT', label: 'Sheet top padding', description: 'Padding above the header', type: 'slider', default: 18, section: 'table', min: 8, max: 28, step: 1, unit: 'px', keywords: 'padding top sheet spacing' },
      { id: 'table.padB', label: 'Sheet bottom padding', description: 'Padding below the dock', type: 'slider', default: 14, section: 'table', min: 8, max: 28, step: 1, unit: 'px', keywords: 'padding bottom sheet spacing' },
      { id: 'table.maxW', label: 'Sheet max width', description: 'Widest the dropdown sheet can grow', type: 'slider', default: 560, section: 'table', min: 420, max: 680, step: 10, unit: 'px', keywords: 'max width size sheet wide' },
      { id: 'table.offsetY', label: 'Sheet vertical offset', description: 'Gap between the pill and the sheet', type: 'slider', default: 0, section: 'table', min: 0, max: 40, step: 1, unit: 'px', keywords: 'offset vertical gap pill position' },
      { id: 'table.offsetX', label: 'Sheet horizontal offset', description: 'Shifts the sheet left or right', type: 'slider', default: 0, section: 'table', min: -80, max: 80, step: 1, unit: 'px', keywords: 'offset horizontal shift position move' },
      { id: 'table.borderA', label: 'Sheet border alpha', description: 'Opacity of the sheet border', type: 'slider', default: 9, section: 'table', min: 0, max: 40, step: 1, unit: '%', keywords: 'border alpha opacity outline sheet' },
      { id: 'table.shadow', label: 'Sheet shadow', description: 'Drop shadow and inner highlight strength', type: 'slider', default: 100, section: 'table', min: 0, max: 100, step: 1, unit: '%', keywords: 'shadow drop highlight depth sheet' },
      { id: 'table.tint', label: 'Surface tint', description: 'White lift over the sheet gradient', type: 'slider', default: 0, section: 'table', min: 0, max: 100, step: 1, unit: '%', keywords: 'tint surface lift white gradient' },
      { id: 'table.accentEdge', label: 'Accent border', description: 'Mixes the accent colour into the sheet border', type: 'slider', default: 0, section: 'table', min: 0, max: 100, step: 1, unit: '%', keywords: 'accent border edge colour outline' },
      { id: 'table.headerH', label: 'Header height', description: 'Minimum height of the header row', type: 'slider', default: 36, section: 'table', min: 28, max: 48, step: 1, unit: 'px', keywords: 'header height row top' },
      { id: 'table.titleSize', label: 'Header title size', description: 'Font size of the header title', type: 'slider', default: 17, section: 'table', min: 12, max: 20, step: 1, unit: 'px', keywords: 'title font size header text' },
      { id: 'table.titleWeight', label: 'Header title weight', description: 'Font weight of the header title', type: 'slider', default: 650, section: 'table', min: 500, max: 800, step: 50, keywords: 'title weight font bold header' },
      { id: 'table.headerTitle', label: 'Header title', description: 'Show the title in the dropdown header (hidden visually only when off)', type: 'toggle', default: true, section: 'table', keywords: 'header title heading text show' },
      { id: 'table.headerDot', label: 'Header dot', description: 'Show the accent dot before the header title', type: 'toggle', default: true, section: 'table', keywords: 'header dot accent indicator' },
      { id: 'table.headerStatus', label: 'Header status', description: 'What the header status cluster shows', type: 'select', default: "full", section: 'table', options: [{"value":"full","label":"Clock + battery"},{"value":"time","label":"Clock only"},{"value":"battery","label":"Battery only"},{"value":"off","label":"Hidden"}], keywords: 'header status clock time battery icons' },
      { id: 'table.headerGear', label: 'Settings gear', description: 'Show the settings gear in the header', type: 'toggle', default: true, section: 'table', keywords: 'header gear settings button' },
      { id: 'table.gearSide', label: 'Gear position', description: 'Place the gear after the header actions (right) or before the title (left)', type: 'select', default: "right", section: 'table', options: [{"value":"right","label":"Right"},{"value":"left","label":"Left"}], keywords: 'gear side position left right header' },
      { id: 'table.headerCustomize', label: 'Customize button', description: 'Show the Customize button in the header', type: 'toggle', default: true, section: 'table', keywords: 'header customize edit button' },
      { id: 'table.headerCollapse', label: 'Collapse button', description: 'Show the collapse toggle in the header', type: 'toggle', default: true, section: 'table', keywords: 'header collapse fold toggle' },
      { id: 'table.headerClose', label: 'Close button', description: 'Show the close button in the header', type: 'toggle', default: true, section: 'table', keywords: 'header close dismiss button' },
      { id: 'table.navStyle', label: 'Nav style', description: 'Visual language of the section tabs', type: 'select', default: "segmented", section: 'table', options: [{"value":"segmented","label":"Segmented"},{"value":"underline","label":"Underline"},{"value":"minimal","label":"Minimal"},{"value":"pills","label":"Pills"}], keywords: 'nav style tabs segmented underline minimal pills' },
      { id: 'table.navIcons', label: 'Nav icons', description: 'Show icons in the section tabs', type: 'toggle', default: true, section: 'table', keywords: 'nav icons tabs symbols' },
      { id: 'table.navLabels', label: 'Nav labels', description: 'Show labels in the section tabs (labels stay when icons are off)', type: 'toggle', default: true, section: 'table', keywords: 'nav labels tabs text' },
      { id: 'table.navWrap', label: 'Wrap tabs', description: 'Wrap tabs onto multiple lines instead of horizontal scroll', type: 'toggle', default: false, section: 'table', keywords: 'nav wrap tabs lines scroll' },
      { id: 'table.navGap', label: 'Tab gap', description: 'Space between tabs', type: 'slider', default: 3, section: 'table', min: 0, max: 12, step: 1, unit: 'px', keywords: 'nav gap tabs spacing' },
      { id: 'table.navPad', label: 'Nav padding', description: 'Padding inside the nav container', type: 'slider', default: 3, section: 'table', min: 0, max: 10, step: 1, unit: 'px', keywords: 'nav padding tabs container' },
      { id: 'table.navHeight', label: 'Tab height', description: 'Height of each tab', type: 'slider', default: 28, section: 'table', min: 22, max: 40, step: 1, unit: 'px', keywords: 'nav height tab size' },
      { id: 'table.navRadius', label: 'Tab radius', description: 'Corner radius of the tabs (14 is a pill at the default height)', type: 'slider', default: 14, section: 'table', min: 4, max: 20, step: 1, unit: 'px', keywords: 'nav radius tab corners round pill' },
      { id: 'table.navActive', label: 'Active tab tone', description: 'Tone of the selected tab', type: 'select', default: "white", section: 'table', options: [{"value":"white","label":"White"},{"value":"accent","label":"Accent"},{"value":"soft","label":"Soft"},{"value":"outline","label":"Outline"}], keywords: 'nav active tab tone selected' },
      { id: 'table.navFont', label: 'Tab font size', description: 'Font size of the tab labels', type: 'slider', default: 11.5, section: 'table', min: 9, max: 15, step: 0.5, unit: 'px', keywords: 'nav font size tab text' },
      { id: 'table.navKeys', label: 'Keyboard tabs', description: 'Arrow, Home and End keys move and activate tabs', type: 'toggle', default: true, section: 'table', keywords: 'nav keys keyboard arrows home end accessibility' },
      { id: 'table.navAutoscroll', label: 'Keep active tab visible', description: 'Scroll the active tab into view', type: 'toggle', default: false, section: 'table', keywords: 'nav autoscroll active tab scroll' },
      { id: 'table.navMarginT', label: 'Nav top margin', description: 'Space above the nav', type: 'slider', default: 14, section: 'table', min: 0, max: 24, step: 1, unit: 'px', keywords: 'nav margin top space' },
      { id: 'table.navMarginB', label: 'Nav bottom margin', description: 'Space below the nav', type: 'slider', default: 12, section: 'table', min: 0, max: 24, step: 1, unit: 'px', keywords: 'nav margin bottom space' },
      { id: 'table.dock', label: 'Show dock', description: 'Show the bottom action dock', type: 'toggle', default: true, section: 'table', keywords: 'dock actions bar show' },
      { id: 'table.dockPos', label: 'Dock position', description: 'Under the content (bottom) or under the header (top)', type: 'select', default: "bottom", section: 'table', options: [{"value":"bottom","label":"Bottom"},{"value":"top","label":"Top"}], keywords: 'dock position bottom top placement' },
      { id: 'table.dockFocus', label: 'Focus action', description: 'Show the Focus quick action', type: 'toggle', default: true, section: 'table', keywords: 'dock focus action timer' },
      { id: 'table.dockMute', label: 'Mute action', description: 'Show the Mute quick action', type: 'toggle', default: true, section: 'table', keywords: 'dock mute action notifications' },
      { id: 'table.dockAlerts', label: 'Alerts action', description: 'Show the Alerts quick action', type: 'toggle', default: true, section: 'table', keywords: 'dock alerts action notifications' },
      { id: 'table.dockSettings', label: 'Settings action', description: 'Show the Settings quick action', type: 'toggle', default: true, section: 'table', keywords: 'dock settings action gear' },
      { id: 'table.dockLabels', label: 'Dock labels', description: 'Text label next to each dock icon', type: 'toggle', default: false, section: 'table', keywords: 'dock labels text icon' },
      { id: 'table.dockSize', label: 'Dock button size', description: 'Size of each dock button', type: 'slider', default: 38, section: 'table', min: 28, max: 46, step: 1, unit: 'px', keywords: 'dock size button icon' },
      { id: 'table.dockGap', label: 'Dock gap', description: 'Space between dock buttons', type: 'slider', default: 4, section: 'table', min: 0, max: 10, step: 1, unit: 'px', keywords: 'dock gap spacing buttons' },
      { id: 'table.dockPad', label: 'Dock padding', description: 'Padding inside the dock container', type: 'slider', default: 5, section: 'table', min: 0, max: 10, step: 1, unit: 'px', keywords: 'dock padding container' },
      { id: 'table.dockRadius', label: 'Dock radius', description: 'Corner radius of the dock (25 is a pill at the default height)', type: 'slider', default: 25, section: 'table', min: 8, max: 30, step: 1, unit: 'px', keywords: 'dock radius corners round pill' },
      { id: 'table.dockActive', label: 'Active dock tone', description: 'Tone of an active or pressed dock button', type: 'select', default: "white", section: 'table', options: [{"value":"white","label":"White"},{"value":"accent","label":"Accent"},{"value":"soft","label":"Soft"}], keywords: 'dock active tone pressed button' },
      { id: 'table.dockBorder', label: 'Dock border', description: 'Show the dock container border', type: 'toggle', default: true, section: 'table', keywords: 'dock border outline container' },
      { id: 'table.dockShadow', label: 'Dock highlight', description: 'Show the dock container inset highlight', type: 'toggle', default: true, section: 'table', keywords: 'dock shadow highlight inset' },
      { id: 'table.dockTooltips', label: 'Dock tooltips', description: 'Native title tooltips on dock buttons', type: 'toggle', default: true, section: 'table', keywords: 'dock tooltips title hints' },
      { id: 'table.scrollMax', label: 'Content max height', description: 'Tallest the section content grows before it scrolls', type: 'slider', default: 336, section: 'table', min: 200, max: 520, step: 4, unit: 'px', keywords: 'content scroll max height section' },
      { id: 'table.sectionAnim', label: 'Section animation', description: 'Animate sections when they enter', type: 'toggle', default: true, section: 'table', keywords: 'section animation enter motion' },
      { id: 'table.animSpeed', label: 'Animation speed', description: 'Scales the motion durations inside the sheet', type: 'slider', default: 100, section: 'table', min: 60, max: 160, step: 5, unit: '%', keywords: 'animation speed motion duration scale' },
      { id: 'table.openAnim', label: 'Section entry style', description: 'How sections appear: slide is the current rise-in', type: 'select', default: "slide", section: 'table', options: [{"value":"slide","label":"Slide"},{"value":"scale","label":"Scale"},{"value":"fade","label":"Fade"},{"value":"none","label":"None"}], keywords: 'open animation entry slide scale fade none' },
      { id: 'table.closeOutside', label: 'Close on outside click', description: 'Clicking outside the dropdown closes it', type: 'toggle', default: true, section: 'table', keywords: 'close outside click dismiss' },
      { id: 'table.closeEscape', label: 'Close on Escape', description: 'Pressing Escape closes the dropdown', type: 'toggle', default: true, section: 'table', keywords: 'close escape key dismiss' },
      { id: 'table.closeOnPill', label: 'Close on pill click', description: 'Clicking the pill again closes the dropdown', type: 'toggle', default: true, section: 'table', keywords: 'close pill click toggle dismiss' },
      { id: 'table.rememberSection', label: 'Remember section', description: 'Reopen on the last-used section', type: 'toggle', default: true, section: 'table', keywords: 'remember section last used reopen' },
      { id: 'table.scrollKeep', label: 'Keep scroll position', description: 'Keep the scroll position when switching sections', type: 'toggle', default: true, section: 'table', keywords: 'scroll keep position sections' },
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

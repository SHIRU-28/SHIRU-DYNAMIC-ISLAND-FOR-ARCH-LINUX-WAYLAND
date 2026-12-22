// Settings store for the Shiru Dynamic Island (main process).
// Deliberately free of electron imports so it can be unit-tested with plain
// node: `node --test test/settings.test.js`.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = 1;

// Section ids the dropdown rail knows, in built-in order. Keep in sync with
// TABLE_SECS in renderer/index.html: table.sections is normalized against this
// list so a stored rail layout survives sections being added or removed.
const SECTION_IDS = Object.freeze(['overview', 'notif', 'media', 'agenda', 'sto', 'sys', 'bt', 'priv', 'xf', 'focus', 'clip', 'set']);

/* Per-section display options for the dropdown bodies (Part 3).
   One declarative table is the schema for DEFAULTS, normalize() and the
   settings registry: [kind, default, ...extra]
     b  boolean
     n  number  (min, max)   - clamped and rounded
     s  select  (allowed values)
   Every default reproduces the shipped look, so the options are opt-in. */
const SECTION_OPTIONS = Object.freeze({
  common: Object.freeze({
    density: ['s', 'comfortable', ['comfortable', 'compact']],
    radius: ['n', 24, 0, 32],
    gap: ['n', 8, 0, 20],
    textScale: ['n', 100, 85, 130],
    showChips: ['b', true],
    showTimes: ['b', true],
    emptyHints: ['b', true],
    stagger: ['b', true],
    hover: ['b', true],
    dividers: ['b', false],
    chipStyle: ['s', 'soft', ['soft', 'outline', 'solid']],
    motion: ['s', 'full', ['full', 'subtle', 'off']],
  }),
  overview: Object.freeze({ showMedia: ['b', true], showAgenda: ['b', true], showSystem: ['b', true], showStorage: ['b', true], showFocus: ['b', true] }),
  media: Object.freeze({ showArt: ['b', true], artSize: ['n', 64, 48, 88], showArtist: ['b', true], showTimeline: ['b', true], showTransport: ['b', true], showKicker: ['b', true] }),
  notif: Object.freeze({ groupRuns: ['b', true], showBody: ['b', true], showActions: ['b', true], showUnreadDot: ['b', true], showMeta: ['b', true], maxItems: ['n', 0, 0, 20] }),
  agenda: Object.freeze({ maxEvents: ['n', 6, 1, 10], hidePast: ['b', true], showHero: ['b', true], showDay: ['b', true], clock24: ['b', false] }),
  bt: Object.freeze({ showHero: ['b', true], connectedFirst: ['b', false], showBattery: ['b', true], showSignal: ['b', true], showDetails: ['b', true] }),
  sys: Object.freeze({ showBattery: ['b', true], showWifi: ['b', true], showVpn: ['b', true], showSysmon: ['b', true], showMeter: ['b', true] }),
  sto: Object.freeze({ showAggregate: ['b', true], showDevices: ['b', true], showMount: ['b', true], showActivity: ['b', true] }),
  xf: Object.freeze({ showOverflow: ['b', true], showProgress: ['b', true], maxRows: ['n', 0, 0, 12], showCancel: ['b', true] }),
  priv: Object.freeze({ showHero: ['b', true], showSource: ['b', true], showDuration: ['b', true], showIcons: ['b', true] }),
  focus: Object.freeze({ showPresets: ['b', true], showProgress: ['b', true], showHeld: ['b', true], bigDisplay: ['b', true] }),
  clip: Object.freeze({ maxItems: ['n', 0, 0, 12], showChars: ['b', true], showTime: ['b', true], mono: ['b', true], clampLines: ['n', 2, 1, 4] }),
  set: Object.freeze({ showAccent: ['b', true], showTheme: ['b', true], showPill: ['b', true], showSections: ['b', true] }),
});

function sectionDefaults() {
  const out = {};
  for (const [sec, defs] of Object.entries(SECTION_OPTIONS)) {
    const group = {};
    for (const [key, d] of Object.entries(defs)) group[key] = d[1];
    out[sec] = Object.freeze(group);
  }
  return out;
}

// Safe defaults. Every key here is guaranteed to exist in the stored value.
const DEFAULTS = Object.freeze({
  version: VERSION,
  appearance: Object.freeze({
    accent: '#00D100', // neon green, the shipped look
    glow: 35, // 0..100 glow intensity
    pillOpacity: 100, // 60..100 pill background opacity
    theme: 'default', // island surface theme id (renderer knows the list)
    pillColor: '', // custom pill surface #RRGGBB ('' = theme colour)
    radius: 22, // 14..30 px pill corner radius
    edge: 100, // 0..100 edge/outline visibility (%)
    iconSize: 100, // 60..140 % icon size in the pill
    fontScale: 100, // 80..130 % pill text scale
    look: Object.freeze({
      blur: 12,
      tintOpacity: 100,
      borderAlpha: 12,
      innerGlow: 60,
      glassNoise: 0,
      cornerSmooth: 0,
      cardAlpha: 100,
      accentStrength: 100,
      dimStrength: 56,
      iconWeight: 100,
      pillShadow: 100,
      surfaceTint: 0,
      followAccent: true,
      autoContrast: true,
      frostPanels: true,
      animateTheme: true,
      gradientAccent: false,
      glowOnHover: true,
      accentMode: 'solid',
      themeTransition: 'fade',
    }),
  }),
  general: Object.freeze({
    h12: false, // 12-hour clock
    longDate: false, // weekday + month spelled out
    reducedMotion: false, // no animations
    highContrast: false, // brighter secondary text and clearer card edges
  }),
  notifications: Object.freeze({
    dnd: false, // do not disturb
    mutedUntil: 0, // epoch ms; 0 with dnd = muted until turned off
    quiet: Object.freeze({
      enabled: false, // silence banners during a daily time range
      from: '22:00', // HH:MM local
      to: '08:00',
    }),
  }),
  calendar: Object.freeze({
    icsPath: '', // local .ics file for the agenda card ('' = not configured)
  }),
  shortcuts: Object.freeze({
    enabled: true, // register the global shortcuts below
    mute: 'Control+Alt+M', // toggle notification mute
    table: 'Control+Alt+I', // open the table
    focus: 'Control+Alt+F', // start/stop a 25 min focus session
  }),
  pill: Object.freeze({
    face: 'full', // full | minimal | media | auto (renderer knows the list)
    offsetY: 0, // -20..40 px from the top edge
    hideDelay: 1000, // 500..5000 ms before the pill auto-hides
    widgets: Object.freeze({ sysmon: false, clipboard: false }), // extra pill widgets / opt-in features
    look: Object.freeze({
      height: 44, // pill box height
      padX: 12, // horizontal padding inside the pill
      iconGap: 4, // gap between indicator icons
      clockSize: 14,
      clockWeight: 600,
      clockTracking: 0, // letter-spacing, step .1 (SCHEMA range [0, 2, 0.1])
      dateSize: 12,
      dateWeight: 500,
      mediaArt: 24,
      mediaTitle: 11.5,
      mediaSub: 11.5,
      barHeight: 2, // media progress bar
      barRadius: 0,
      dotSize: 6, // unread/indicator dot
      dotGap: 4,
      maxDots: 4, // indicator dots before the more-count
      dividerOpacity: 100,
      highlight: 100, // inner top highlight
      shadowY: 0,
      shadowBlur: 0,
      shadowOpacity: 0,
      borderW: 1,
      borderOpacity: 100,
      glowBlur: 10,
      glowInset: 4,
      glowSpeed: 4, // breathe period
      glowSpread: 35, // glow opacity
      idleScale: 100,
      hoverScale: 104,
      pressScale: 96,
      hoverLift: 0,
      entryDur: 380,
      exitDur: 260,
      marqueeSpeed: 8,
      breathe: true, // glow breathing animation
      pulseOnNotify: true, // one-shot pulse on a new notification
      mediaMarquee: false,
      showMoreCount: true,
      showDate: true,
      seconds: false, // clock seconds
      dateUppercase: false,
      monoClock: false,
      monoIcons: false,
      accentIndicators: true,
      compactOnIdle: false,
      pinOnHover: true, // keep the pill open while hovered
      hoverReveal: false, // reveal icons on hover
      shape: 'capsule',
      outline: 'solid',
      clockTone: 'default',
      indicatorStyle: 'dot',
      iconOrder: 'default',
      moreStyle: 'count',
      glassTint: '', // extra tint over the pill surface
      textTint: '', // clock/date text colour override
    }),
    faces: Object.freeze({
      autoHold: 3,
      transition: 200,
      marqueeGap: 32,
      mediaPriority: 0,
      scrollCycle: true,
      doubleClickCycle: true,
      showDateFull: true,
      showDateMinimal: false,
      showMediaTitle: true,
      showMediaArtist: true,
      showMediaProgress: true,
      showMediaArt: true,
      mediaPriorityOn: true,
      focusFace: false,
      notificationFace: true,
      privacyFace: true,
      rememberFace: false,
      faceOnHover: false,
      cycleOrder: 'full',
      hoverFace: 'minimal',
    }),
  }),
  table: Object.freeze({
    order: Object.freeze([]), // section ids, first shown first; [] = built-in order
    hidden: Object.freeze([]), // section ids hidden from the table
    collapsed: Object.freeze([]), // section ids shown but folded to their header
    columns: 1, // 1..2 card columns
    gap: 9, // 4..24 px between cards
    width: 860, // 400..860 px wide table panel (V2 default: a big command table)
    perPage: 0, // 0 = all sections on one page, 2..6 = sections per page
    layouts: Object.freeze({}), // saved presets: name -> { order, hidden, columns, gap }
    lastSection: '', // section id the rail was last on ('' = first section)
    keepOpen: false, // keep the dropdown open while the settings window is in use
    rowHeight: 40, // 28..56 px row height in the table
    pager: true, // show the page dots when the table is paged
    sections: Object.freeze([]), // [{ id, hidden }] rail order + visibility; [] = built-in order
    /* Dropdown shell, header, nav, dock and behaviour knobs. Opt-in: the
       defaults reproduce the shipped look exactly. */
    radius: 40, // 28..48 px sheet corner radius
    padX: 18, // 8..28 px sheet horizontal padding
    padT: 18, // 8..28 px sheet top padding
    padB: 14, // 8..28 px sheet bottom padding
    maxW: 560, // 420..680 px sheet max width
    offsetY: 0, // 0..40 px gap under the pill
    offsetX: 0, // -80..80 px sheet shift
    borderA: 9, // 0..40 % sheet border alpha
    shadow: 100, // 0..100 % sheet drop-shadow strength
    tint: 0, // 0..100 % white surface lift
    accentEdge: 0, // 0..100 % accent mixed into the border
    headerH: 36, // 28..48 px header min height
    titleSize: 17, // 12..20 px header title
    titleWeight: 650, // 500..800, step 50
    headerTitle: true, // show the header title (kept for aria when false)
    headerDot: true, // accent dot before the title
    headerStatus: 'full', // full | time | battery | off
    headerGear: true,
    gearSide: 'right', // right | left
    headerCustomize: true,
    headerCollapse: true,
    headerClose: true,
    navStyle: 'segmented', // segmented | underline | minimal | pills
    navIcons: true,
    navLabels: true,
    navWrap: false, // wrap tabs instead of scrolling
    navGap: 3, // 0..12 px
    navPad: 3, // 0..10 px
    navHeight: 28, // 22..40 px
    navRadius: 14, // 4..20 px
    navActive: 'white', // white | accent | soft | outline
    navFont: 11.5, // 9..15 px, step .5
    navKeys: true, // arrow/home/end move + activate tabs
    navAutoscroll: false, // keep the active tab in view
    navMarginT: 14, // 0..24 px
    navMarginB: 12, // 0..24 px
    dock: true, // show the bottom dock
    dockPos: 'bottom', // bottom | top
    dockFocus: true,
    dockMute: true,
    dockAlerts: true,
    dockSettings: true,
    dockLabels: false,
    dockSize: 38, // 28..46 px
    dockGap: 4, // 0..10 px
    dockPad: 5, // 0..10 px
    dockRadius: 25, // 8..30 px
    dockActive: 'white', // white | accent | soft
    dockBorder: true,
    dockShadow: true,
    scrollMax: 336, // 200..520 px
    sectionAnim: true,
    animSpeed: 100, // 60..160 %
    openAnim: 'slide', // slide | scale | fade | none
    closeOutside: true,
    closeEscape: true,
    closeOnPill: true,
    rememberSection: true,
    scrollKeep: true,
    dockTooltips: true,
    look: Object.freeze({
      radius: 22,
      padX: 16,
      padY: 14,
      headerTitle: 15,
      headerSub: 11,
      navW: 112,
      navItemH: 32,
      navIcon: 16,
      navLabel: 11,
      cardRadius: 14,
      cardPad: 10,
      cardGap: 9,
      sectionTitle: 20,
      kickerSize: 9.5, // step .5
      bodySize: 13,
      rowGap: 6,
      chipH: 20,
      chipRadius: 9,
      meterH: 4,
      scrollW: 8,
      scrollOpacity: 100,
      backdropBlur: 12,
      backdropOpacity: 100,
      borderW: 1,
      borderOpacity: 100,
      shadowBlur: 30,
      shadowOpacity: 100,
      openDur: 240,
      closeDur: 200,
      stagger: 0, // per-card reveal delay
      pressScale: 94,
      hoverAlpha: 8, // hover background
      maxH: 560,
      dotSize: 6, // page dots
      dotGap: 4,
      dimOpacity: 56, // secondary text
      emptySize: 13,
      mediaArt: 40,
      tileMin: 210, // overview tile min width
      heroTitle: 20,
      heroSub: 13,
      kvKeyW: 92,
      blurBg: true,
      rememberScroll: true,
      escClose: true,
      outsideClose: true,
      hoverOpen: false, // open on pill hover
      focusTrap: true,
      showKicker: true,
      showMeta: true,
      compactRows: false,
      zebra: false,
      dividers: true,
      accentRail: true,
      headerAlign: 'left',
      navSide: 'left',
    }),
    /* Edit canvas: card layout, paging and layout presets for Customize.
       Every default reproduces the shipped canvas exactly. */
    edit: Object.freeze({
      columns: 0, // 0 = follow table.columns
      cardMin: 0, // 0 = no minimum card width
      density: 'comfy',
      layout: 'grid',
      preview: true, // show the section body preview in edit cards
      grip: true, // show the drag grip
      removeBadge: true, // show the remove badge
      stateChip: true, // show the Visible/Hidden chip
      dragHandleOnly: false, // drag only from the grip
      confirm: 'keep', // keep | revert - what toggling edit mode off does
      animate: true, // card entry/reorder animation
      zebra: false,
      stickyBar: false, // toolbar sticky while scrolling
      maxHeight: 340, // 200..520 px edit canvas max height
      pagerStyle: 'dots', // dots | numbers | labels
      pagerPos: 'top', // top | bottom | both
      pageWrap: false,
      rememberPage: false,
      pageSize: 0, // 0 = table.perPage
      wheelPage: false,
      layoutSort: 'saved', // saved | name | recent
      layoutMeta: false,
      defaultLayout: '', // saved layout name Reset applies ('' = full default)
      autoApply: false, // apply defaultLayout once per session
    }),
  }),
  island: Object.freeze({
    marginX: 0,
    marginTop: 0,
    hoverStrip: 6,
    peekHeight: 14,
    hoverDelay: 0,
    doubleTapWindow: 280,
    autoHide: true,
    hideOnFullscreen: true,
    alwaysOnTop: true,
    clickThrough: true,
    followCursor: false,
    edgeSnap: false,
    dragToMove: false,
    peekOnNotification: true,
    stickyOnOpen: true,
    hideInScreensaver: true,
    multiMonitor: true,
    position: 'top-center',
    scrollAction: 'face',
    animation: 'slide',
  }),
  modules: Object.freeze({
    maxVisible: 4,
    media: true,
    notifications: true,
    privacy: true,
    bluetooth: true,
    battery: true,
    wifi: true,
    storage: true,
    updates: true,
    transfers: true,
    focus: true,
    clipboard: true,
    calendar: true,
    sysmon: true,
    dnd: true,
    vpn: true,
    microphone: true,
    camera: true,
    downloads: true,
    order: 'default',
    emptyStyle: 'hide',
  }),
  dock: Object.freeze({
    height: 36,
    icon: 16,
    gap: 6,
    radius: 12,
    opacity: 100,
    hoverScale: 110,
    activeScale: 105,
    doubleTapWindow: 300,
    labels: false,
    magnet: true,
    shortcutHints: true,
    showFocus: true,
    showMute: true,
    showSettings: true,
    showTable: true,
    globalFeedback: true,
    conflictWarn: true,
    keyRepeatGuard: true,
    position: 'bottom',
    hintStyle: 'keys',
  }),
  notifMedia: Object.freeze({
    bannerDur: 4.5,
    bannerWidth: 360,
    bannerRadius: 14,
    bannerOpacity: 100,
    bannerIcon: 20,
    stack: 3,
    historyMax: 50,
    groupWindow: 5,
    artSize: 40,
    titleSize: 12,
    bannerActions: true,
    bannerProgress: true,
    bannerAccent: true,
    showAppName: true,
    showTime: true,
    criticalAlways: true,
    groupSimilar: true,
    mediaProgress: true,
    mediaControls: true,
    bannerPos: 'top',
  }),
  system: Object.freeze({
    pollInterval: 1000,
    batteryWarn: 20,
    batteryCrit: 5,
    cpuWarn: 85,
    memWarn: 85,
    diskWarn: 90,
    tempWarn: 80,
    historyPoints: 60,
    chartRefresh: 500,
    updateCheck: 24,
    processCount: 6,
    daemonRetries: 2,
    showKernel: true,
    showUptime: true,
    showLoad: false,
    showTemp: true,
    showSwap: true,
    showNetSpeed: true,
    tempUnit: 'C',
    netUnit: 'auto',
  }),
  motion: Object.freeze({
    speedScale: 100,
    springStrength: 50,
    pillMorph: 340,
    panelOpen: 240,
    panelClose: 200,
    bannerIn: 260,
    bannerOut: 220,
    hover: 140,
    press: 90,
    stagger: 0,
    respectReducedMotion: true,
    followSystemMotion: true,
    disableBlur: false,
    disableShadows: false,
    disableGlow: false,
    lowPower: false,
    animationDebug: false,
    fpsCap: '60',
    entry: 'spring',
    easing: 'smooth',
  }),
  a11y: Object.freeze({
    focusRing: 2,
    focusOffset: 2,
    textScale: 100,
    contrast: 50,
    letterSpacing: 0,
    lineHeight: 130,
    minTarget: 24,
    cursorSize: 100,
    underlineLinks: false,
    reduceTransparency: false,
    forceHighContrast: false,
    bigTargets: false,
    keyboardHints: false,
    boldText: false,
    colorBlindSafe: false,
    verboseLabels: false,
    skipAnimationOnKeys: false,
    ariaLive: 'polite',
    cursorStyle: 'normal',
    focusColor: 'accent',
  }),
  advanced: Object.freeze({
    backupCount: 5,
    watchInterval: 5,
    ipcTimeout: 5000,
    debugOverlay: false,
    showFps: false,
    showLayoutBounds: false,
    experimentalPill: false,
    experimentalTable: false,
    configWatch: true,
    autoBackup: false,
    importMerge: false,
    safeMode: false,
    devTools: false,
    ipcTrace: false,
    perfMarks: false,
    crashReports: false,
    telemetry: false,
    logLevel: 'info',
    updateChannel: 'stable',
    exportFormat: 'json',
  }),
  sections: Object.freeze(sectionDefaults()), // per-section display options (Part 3)
});

// Validation rules for the Part 1 customization groups: nums are [min, max] or
// [min, max, step] ('int' = whole numbers, a number = slider step),
// enums the allowed options and colors the extra named values a colour may
// take (#RRGGBB and '' are always valid). Exported so tests can keep DEFAULTS,
// SCHEMA and settings-registry.js in sync.
const SCHEMA = Object.freeze({
  'pill.look': Object.freeze({
    nums: {
      height: [24, 44], // pill box height
      padX: [4, 20], // horizontal padding inside the pill
      iconGap: [2, 12], // gap between indicator icons
      clockSize: [10, 18],
      clockWeight: [300, 800],
      clockTracking: [0, 2, 0.1], // letter-spacing, step .1
      dateSize: [9, 15],
      dateWeight: [300, 800],
      mediaArt: [12, 28],
      mediaTitle: [10, 16, 0.5],
      mediaSub: [9, 14, 0.5],
      barHeight: [2, 8], // media progress bar
      barRadius: [0, 4],
      dotSize: [3, 10], // unread/indicator dot
      dotGap: [2, 10],
      maxDots: [1, 8], // indicator dots before the more-count
      dividerOpacity: [0, 100],
      highlight: [0, 100], // inner top highlight
      shadowY: [0, 20],
      shadowBlur: [0, 40],
      shadowOpacity: [0, 100],
      borderW: [0, 3],
      borderOpacity: [0, 100],
      glowBlur: [0, 30],
      glowInset: [0, 10],
      glowSpeed: [1, 12], // breathe period
      glowSpread: [0, 100], // glow opacity
      idleScale: [80, 100],
      hoverScale: [100, 120],
      pressScale: [85, 100],
      hoverLift: [0, 8],
      entryDur: [100, 800],
      exitDur: [100, 800],
      marqueeSpeed: [4, 20],
    },
    bools: ['breathe', 'pulseOnNotify', 'mediaMarquee', 'showMoreCount', 'showDate', 'seconds', 'dateUppercase', 'monoClock', 'monoIcons', 'accentIndicators', 'compactOnIdle', 'pinOnHover', 'hoverReveal'],
    enums: {
      shape: ['capsule', 'rounded', 'pill', 'square'],
      outline: ['solid', 'double', 'dashed', 'dotted'],
      clockTone: ['default', 'dim', 'accent'],
      indicatorStyle: ['dot', 'bar', 'number'],
      iconOrder: ['default', 'reversed', 'media-first'],
      moreStyle: ['count', 'dots', 'chevron'],
    },
    colors: { glassTint: null, textTint: null },
  }),
  'table.look': Object.freeze({
    nums: {
      radius: [10, 30],
      padX: [8, 32],
      padY: [6, 28],
      headerTitle: [12, 22],
      headerSub: [9, 14],
      navW: [72, 160],
      navItemH: [24, 48],
      navIcon: [12, 22],
      navLabel: [9, 14],
      cardRadius: [8, 24],
      cardPad: [6, 20],
      cardGap: [4, 24],
      sectionTitle: [14, 26],
      kickerSize: [8, 13, 0.5], // step .5
      bodySize: [10, 15],
      rowGap: [2, 16],
      chipH: [16, 32],
      chipRadius: [4, 16],
      meterH: [3, 10],
      scrollW: [2, 14],
      scrollOpacity: [0, 100],
      backdropBlur: [0, 30],
      backdropOpacity: [40, 100],
      borderW: [0, 3],
      borderOpacity: [0, 100],
      shadowBlur: [0, 60],
      shadowOpacity: [0, 100],
      openDur: [80, 600],
      closeDur: [80, 600],
      stagger: [0, 40], // per-card reveal delay
      pressScale: [85, 100],
      hoverAlpha: [0, 100], // hover background
      maxH: [300, 720],
      dotSize: [4, 12], // page dots
      dotGap: [2, 10],
      dimOpacity: [30, 80], // secondary text
      emptySize: [11, 16],
      mediaArt: [28, 64],
      tileMin: [140, 280], // overview tile min width
      heroTitle: [16, 30],
      heroSub: [10, 15],
      kvKeyW: [60, 140],
    },
    bools: ['blurBg', 'rememberScroll', 'escClose', 'outsideClose', 'hoverOpen', 'focusTrap', 'showKicker', 'showMeta', 'compactRows', 'zebra', 'dividers', 'accentRail'],
    enums: {
      headerAlign: ['left', 'center'],
      navSide: ['left', 'right'],
    },
  }),
  'table.edit': Object.freeze({
    nums: {
      columns: [0, 3, 'int'], // 0 = follow table.columns
      cardMin: [0, 320, 'int'], // 0 = no minimum
      maxHeight: [200, 520, 'int'],
      pageSize: [0, 6, 'int'], // 0 = table.perPage
    },
    bools: ['preview', 'grip', 'removeBadge', 'stateChip', 'dragHandleOnly', 'animate', 'zebra', 'stickyBar', 'pageWrap', 'rememberPage', 'wheelPage', 'layoutMeta', 'autoApply'],
    enums: {
      density: ['comfy', 'compact'],
      layout: ['grid', 'list'],
      confirm: ['keep', 'revert'],
      pagerStyle: ['dots', 'numbers', 'labels'],
      pagerPos: ['top', 'bottom', 'both'],
      layoutSort: ['saved', 'name', 'recent'],
    },
    texts: { defaultLayout: 24 }, // saved layout name
  }),
  'appearance.look': Object.freeze({
    nums: {
      blur: [0, 30],
      tintOpacity: [0, 100],
      borderAlpha: [0, 100],
      innerGlow: [0, 100],
      glassNoise: [0, 100],
      cornerSmooth: [0, 100],
      cardAlpha: [0, 100],
      accentStrength: [0, 100],
      dimStrength: [0, 100],
      iconWeight: [0, 100],
      pillShadow: [0, 100],
      surfaceTint: [0, 100],
    },
    bools: ['followAccent', 'autoContrast', 'frostPanels', 'animateTheme', 'gradientAccent', 'glowOnHover'],
    enums: {
      accentMode: ['solid', 'gradient', 'duotone'],
      themeTransition: ['fade', 'morph', 'none'],
    },
  }),
  'pill.faces': Object.freeze({
    nums: {
      autoHold: [0, 10],
      transition: [100, 800],
      marqueeGap: [10, 80],
      mediaPriority: [0, 3],
    },
    bools: ['scrollCycle', 'doubleClickCycle', 'showDateFull', 'showDateMinimal', 'showMediaTitle', 'showMediaArtist', 'showMediaProgress', 'showMediaArt', 'mediaPriorityOn', 'focusFace', 'notificationFace', 'privacyFace', 'rememberFace', 'faceOnHover'],
    enums: {
      cycleOrder: ['full', 'minimal', 'media', 'auto'],
      hoverFace: ['full', 'minimal', 'media'],
    },
  }),
  island: Object.freeze({
    nums: {
      marginX: [0, 40],
      marginTop: [0, 40],
      hoverStrip: [2, 20],
      peekHeight: [4, 40],
      hoverDelay: [0, 500],
      doubleTapWindow: [150, 500],
    },
    bools: ['autoHide', 'hideOnFullscreen', 'alwaysOnTop', 'clickThrough', 'followCursor', 'edgeSnap', 'dragToMove', 'peekOnNotification', 'stickyOnOpen', 'hideInScreensaver', 'multiMonitor'],
    enums: {
      position: ['top-center', 'top-left', 'top-right'],
      scrollAction: ['none', 'face', 'sections'],
      animation: ['slide', 'fade', 'scale'],
    },
  }),
  modules: Object.freeze({
    nums: {
      maxVisible: [1, 8],
    },
    bools: ['media', 'notifications', 'privacy', 'bluetooth', 'battery', 'wifi', 'storage', 'updates', 'transfers', 'focus', 'clipboard', 'calendar', 'sysmon', 'dnd', 'vpn', 'microphone', 'camera', 'downloads'],
    enums: {
      order: ['default', 'priority', 'custom'],
      emptyStyle: ['hide', 'dot', 'placeholder'],
    },
  }),
  dock: Object.freeze({
    nums: {
      height: [28, 56],
      icon: [12, 26],
      gap: [2, 16],
      radius: [8, 22],
      opacity: [40, 100],
      hoverScale: [100, 130],
      activeScale: [100, 125],
      doubleTapWindow: [150, 500],
    },
    bools: ['labels', 'magnet', 'shortcutHints', 'showFocus', 'showMute', 'showSettings', 'showTable', 'globalFeedback', 'conflictWarn', 'keyRepeatGuard'],
    enums: {
      position: ['bottom', 'top', 'left', 'right'],
      hintStyle: ['keys', 'names', 'hidden'],
    },
  }),
  notifMedia: Object.freeze({
    nums: {
      bannerDur: [2, 12, 0.5],
      bannerWidth: [280, 480],
      bannerRadius: [8, 24],
      bannerOpacity: [40, 100],
      bannerIcon: [14, 32],
      stack: [1, 5],
      historyMax: [10, 200],
      groupWindow: [0, 60],
      artSize: [28, 64],
      titleSize: [10, 16],
    },
    bools: ['bannerActions', 'bannerProgress', 'bannerAccent', 'showAppName', 'showTime', 'criticalAlways', 'groupSimilar', 'mediaProgress', 'mediaControls'],
    enums: {
      bannerPos: ['top', 'bottom'],
    },
  }),
  system: Object.freeze({
    nums: {
      pollInterval: [500, 5000],
      batteryWarn: [5, 50],
      batteryCrit: [1, 15],
      cpuWarn: [50, 100],
      memWarn: [50, 100],
      diskWarn: [50, 100],
      tempWarn: [40, 100],
      historyPoints: [10, 120],
      chartRefresh: [200, 2000],
      updateCheck: [1, 168],
      processCount: [3, 20],
      daemonRetries: [0, 5],
    },
    bools: ['showKernel', 'showUptime', 'showLoad', 'showTemp', 'showSwap', 'showNetSpeed'],
    enums: {
      tempUnit: ['C', 'F'],
      netUnit: ['auto', 'B', 'kB', 'MB'],
    },
  }),
  motion: Object.freeze({
    nums: {
      speedScale: [50, 200],
      springStrength: [0, 100],
      pillMorph: [100, 700],
      panelOpen: [80, 600],
      panelClose: [80, 600],
      bannerIn: [100, 600],
      bannerOut: [100, 600],
      hover: [40, 300],
      press: [40, 200],
      stagger: [0, 60],
    },
    bools: ['respectReducedMotion', 'followSystemMotion', 'disableBlur', 'disableShadows', 'disableGlow', 'lowPower', 'animationDebug'],
    enums: {
      fpsCap: ['30', '60', '120', 'unlimited'],
      entry: ['fade', 'slide', 'scale', 'spring'],
      easing: ['smooth', 'snappy', 'spring', 'linear'],
    },
  }),
  a11y: Object.freeze({
    nums: {
      focusRing: [1, 5],
      focusOffset: [0, 6],
      textScale: [80, 160],
      contrast: [0, 100],
      letterSpacing: [0, 2, 0.1],
      lineHeight: [100, 200],
      minTarget: [16, 48],
      cursorSize: [100, 200],
    },
    bools: ['underlineLinks', 'reduceTransparency', 'forceHighContrast', 'bigTargets', 'keyboardHints', 'boldText', 'colorBlindSafe', 'verboseLabels', 'skipAnimationOnKeys'],
    enums: {
      ariaLive: ['off', 'polite', 'assertive'],
      cursorStyle: ['normal', 'large', 'high-contrast'],
    },
    colors: { focusColor: ['accent'] },
  }),
  advanced: Object.freeze({
    nums: {
      backupCount: [1, 20],
      watchInterval: [0, 60],
      ipcTimeout: [1000, 10000],
    },
    bools: ['debugOverlay', 'showFps', 'showLayoutBounds', 'experimentalPill', 'experimentalTable', 'configWatch', 'autoBackup', 'importMerge', 'safeMode', 'devTools', 'ipcTrace', 'perfMarks', 'crashReports', 'telemetry'],
    enums: {
      logLevel: ['error', 'warn', 'info', 'debug'],
      updateChannel: ['stable', 'beta'],
      exportFormat: ['json', 'minified'],
    },
  }),
});

// Slider steps for the fractional numeric settings ('group.key' -> step),
// derived from SCHEMA so a slider's step and normalize()'s rounding can never
// drift apart (settings-registry.js mirrors these in its entries).
const STEPS = Object.freeze(
  Object.fromEntries(
    Object.entries(SCHEMA).flatMap(([groupPath, spec]) =>
      Object.entries(spec.nums || {})
        .filter(([, range]) => typeof range[2] === 'number')
        .map(([key, range]) => [`${groupPath}.${key}`, range[2]]),
    ),
  ),
);

const ACCENT_RE = /^#[0-9a-f]{6}$/i;

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}
function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
// Reads a dotted path ('pill.look') out of a settings object.
function at(obj, p) {
  return p.split('.').reduce((o, k) => (isObject(o) ? o[k] : undefined), obj);
}
function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
// Round n to the nearest step anchored at lo: 11.7 on [10, 16] step .5 -> 11.5.
// The value is scaled to integer units first so float noise (0.1 * 3 =
// 0.30000000000000004) never leaks into the stored setting.
function roundStep(n, lo, hi, step) {
  const decimals = (String(step).split('.')[1] || '').length;
  const scale = 10 ** decimals;
  const units = Math.round(step * scale);
  const v = lo + (Math.round(((n - lo) * scale) / units) * units) / scale;
  return Number(clamp(v, lo, hi).toFixed(decimals));
}
// JSON.stringify throws on BigInt and circular values (possible over IPC)
function show(v) {
  try {
    return JSON.stringify(v);
  } catch (_) {
    return String(v);
  }
}
// Free-form maps owned by the caller: set() replaces these wholesale so
// deleting an entry (e.g. a saved table layout preset) actually persists.
const REPLACE_PATHS = Object.freeze(['table.layouts']);
// Keys that would walk into the prototype chain of a merged object: an
// imported or IPC-supplied patch must never be able to set a prototype.
const UNSAFE_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);

// Recursive merge used by SettingsStore.set(): objects merge key by key,
// scalars and arrays replace, REPLACE_PATHS replace whole subtrees and
// UNSAFE_KEYS are skipped.
function deepMerge(base, patch, prefix = '') {
  const out = isObject(base) ? clone(base) : {};
  for (const key of Object.keys(patch)) {
    if (UNSAFE_KEYS.includes(key)) continue;
    const p = prefix ? `${prefix}.${key}` : key;
    const merge = isObject(patch[key]) && isObject(out[key]) && !REPLACE_PATHS.includes(p);
    out[key] = merge ? deepMerge(out[key], patch[key], p) : patch[key];
  }
  return out;
}

// Validate one raw settings object against the schema. Never throws:
// bad values fall back to the default and are reported as warnings.
// Returns { value, warnings } where value always contains every key.
function normalize(raw) {
  const warnings = [];
  const value = clone(DEFAULTS);
  if (raw === undefined) return { value, warnings };
  if (!isObject(raw)) {
    warnings.push('settings is not an object; using defaults');
    return { value, warnings };
  }
  if (raw.version !== undefined && raw.version !== VERSION) {
    warnings.push(`unsupported settings version ${show(raw.version)}; reading known fields only`);
  }
  for (const key of Object.keys(raw)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) warnings.push(`ignoring unknown setting "${key}"`);
  }
  // one object per settings group; unknown keys inside a group are dropped
  const group = (key) => {
    if (raw[key] === undefined) return {};
    if (!isObject(raw[key])) {
      warnings.push(`${key} is not an object; using defaults`);
      return {};
    }
    for (const k of Object.keys(raw[key])) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS[key], k)) warnings.push(`ignoring unknown setting "${key}.${k}"`);
    }
    return raw[key];
  };
  const a = group('appearance');

  if (a.accent !== undefined) {
    if (typeof a.accent === 'string' && ACCENT_RE.test(a.accent)) value.appearance.accent = a.accent.toUpperCase();
    else warnings.push(`appearance.accent ${show(a.accent)} is not a #RRGGBB colour; using default`);
  }

  const num = (v, lo, hi, name) => {
    if (v === undefined) return undefined;
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!Number.isFinite(n)) {
      warnings.push(`${name} ${show(v)} is not a number; using default`);
      return undefined;
    }
    const c = clamp(n, lo, hi);
    if (c !== n) warnings.push(`${name} ${n} out of range ${lo}..${hi}; clamped to ${c}`);
    return c;
  };
  const bool = (v, name) => {
    if (v === undefined) return undefined;
    if (typeof v === 'boolean') return v;
    warnings.push(`${name} ${show(v)} is not a boolean; using default`);
    return undefined;
  };
  const glow = num(a.glow, 0, 100, 'appearance.glow');
  if (glow !== undefined) value.appearance.glow = glow;
  const pill = num(a.pillOpacity, 60, 100, 'appearance.pillOpacity');
  if (pill !== undefined) value.appearance.pillOpacity = pill;
  if (a.theme !== undefined) {
    if (typeof a.theme === 'string' && a.theme.length > 0 && a.theme.length <= 24) value.appearance.theme = a.theme;
    else warnings.push(`appearance.theme ${show(a.theme)} is not a theme id; using default`);
  }
  if (a.pillColor !== undefined) {
    if (a.pillColor === '') value.appearance.pillColor = '';
    else if (typeof a.pillColor === 'string' && ACCENT_RE.test(a.pillColor)) value.appearance.pillColor = a.pillColor.toUpperCase();
    else warnings.push(`appearance.pillColor ${show(a.pillColor)} is not a #RRGGBB colour; using theme colour`);
  }
  const radius = num(a.radius, 14, 30, 'appearance.radius');
  if (radius !== undefined) value.appearance.radius = Math.round(radius);
  const edge = num(a.edge, 0, 100, 'appearance.edge');
  if (edge !== undefined) value.appearance.edge = Math.round(edge);
  const iconSize = num(a.iconSize, 60, 140, 'appearance.iconSize');
  if (iconSize !== undefined) value.appearance.iconSize = Math.round(iconSize);
  const fontScale = num(a.fontScale, 80, 130, 'appearance.fontScale');
  if (fontScale !== undefined) value.appearance.fontScale = Math.round(fontScale);

  const g = group('general');
  for (const key of ['h12', 'longDate', 'reducedMotion', 'highContrast']) {
    const b = bool(g[key], 'general.' + key);
    if (b !== undefined) value.general[key] = b;
  }

  const cal = group('calendar');
  if (cal.icsPath !== undefined) {
    if (typeof cal.icsPath === 'string' && cal.icsPath.length <= 500) value.calendar.icsPath = cal.icsPath;
    else warnings.push(`calendar.icsPath ${show(cal.icsPath)} is not a path; using default`);
  }

  const sc = group('shortcuts');
  for (const key of ['enabled']) {
    const b = bool(sc[key], 'shortcuts.' + key);
    if (b !== undefined) value.shortcuts[key] = b;
  }
  for (const key of ['mute', 'table', 'focus']) {
    if (sc[key] === undefined) continue;
    if (typeof sc[key] === 'string' && sc[key].length > 0 && sc[key].length <= 40) value.shortcuts[key] = sc[key];
    else warnings.push(`shortcuts.${key} ${show(sc[key])} is not an accelerator; using default`);
  }

  const pl = group('pill');
  if (pl.face !== undefined) {
    if (typeof pl.face === 'string' && pl.face.length > 0 && pl.face.length <= 24) value.pill.face = pl.face;
    else warnings.push(`pill.face ${show(pl.face)} is not a face id; using default`);
  }
  const offY = num(pl.offsetY, -20, 40, 'pill.offsetY');
  if (offY !== undefined) value.pill.offsetY = Math.round(offY);
  const hideDelay = num(pl.hideDelay, 500, 5000, 'pill.hideDelay');
  if (hideDelay !== undefined) value.pill.hideDelay = Math.round(hideDelay);
  if (pl.widgets !== undefined && !isObject(pl.widgets)) warnings.push('pill.widgets is not an object; using defaults');
  const wg = isObject(pl.widgets) ? pl.widgets : {};
  for (const key of Object.keys(wg)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS.pill.widgets, key)) warnings.push(`ignoring unknown setting "pill.widgets.${key}"`);
  }
  for (const key of Object.keys(DEFAULTS.pill.widgets)) {
    const bv = bool(wg[key], 'pill.widgets.' + key);
    if (bv !== undefined) value.pill.widgets[key] = bv;
  }

  const tb = group('table');
  const idList = (v, name) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) {
      warnings.push(`${name} is not a list; using default`);
      return undefined;
    }
    const out = [];
    for (const x of v) {
      if (typeof x !== 'string' || !x || x.length > 40) warnings.push(`${name}: ignoring ${show(x)}`);
      else if (!SECTION_IDS.includes(x)) warnings.push(`${name}: ignoring unknown section ${show(x)}`);
      else if (!out.includes(x)) out.push(x);
    }
    if (out.length > 40) warnings.push(`${name} has too many entries; keeping 40`);
    return out.slice(0, 40);
  };
  const order = idList(tb.order, 'table.order');
  if (order !== undefined) value.table.order = order;
  const hidden = idList(tb.hidden, 'table.hidden');
  if (hidden !== undefined) value.table.hidden = hidden;
  const collapsed = idList(tb.collapsed, 'table.collapsed');
  if (collapsed !== undefined) value.table.collapsed = collapsed;
  const columns = num(tb.columns, 1, 2, 'table.columns');
  if (columns !== undefined) value.table.columns = Math.round(columns);
  const gap = num(tb.gap, 4, 24, 'table.gap');
  if (gap !== undefined) value.table.gap = Math.round(gap);
  const width = num(tb.width, 400, 860, 'table.width');
  if (width !== undefined) value.table.width = Math.round(width);
  const perPage = num(tb.perPage, 0, 6, 'table.perPage');
  if (perPage !== undefined) value.table.perPage = Math.round(perPage) === 1 ? 0 : Math.round(perPage);
  if (tb.layouts !== undefined) {
    if (!isObject(tb.layouts)) warnings.push('table.layouts is not an object; using default');
    else {
      /* built on a null-prototype map so a layout literally named
         "__proto__" can never reach Object.prototype (such names are also
         rejected up front), then copied to a plain object: the stored value
         stays safe for consumers and normalize() stays idempotent */
      const out = Object.create(null);
      let kept = 0;
      for (const [name, l] of Object.entries(tb.layouts)) {
        if (kept >= 12) { warnings.push('table.layouts has too many layouts; keeping 12'); break; }
        if (typeof name !== 'string' || !name || name.length > 24) { warnings.push(`table.layouts: ignoring layout name ${show(name)}`); continue; }
        if (UNSAFE_KEYS.includes(name)) { warnings.push(`table.layouts: ignoring dangerous layout name ${show(name)}`); continue; }
        if (!isObject(l)) { warnings.push(`table.layouts.${name} is not an object; ignored`); continue; }
        const c = num(l.columns, 1, 2, `table.layouts.${name}.columns`);
        const g = num(l.gap, 4, 24, `table.layouts.${name}.gap`);
        out[name] = {
          order: idList(l.order, `table.layouts.${name}.order`) || [],
          hidden: idList(l.hidden, `table.layouts.${name}.hidden`) || [],
          columns: c === undefined ? 1 : Math.round(c),
          gap: g === undefined ? 9 : Math.round(g),
        };
        kept++;
      }
      value.table.layouts = Object.assign({}, out);
    }
  }
  if (tb.lastSection !== undefined) {
    if (typeof tb.lastSection === 'string' && tb.lastSection.length <= 24) value.table.lastSection = tb.lastSection;
    else warnings.push(`table.lastSection ${show(tb.lastSection)} is not a section id; using default`);
  }
  const keepOpen = bool(tb.keepOpen, 'table.keepOpen');
  if (keepOpen !== undefined) value.table.keepOpen = keepOpen;
  const rowHeight = num(tb.rowHeight, 28, 56, 'table.rowHeight');
  if (rowHeight !== undefined) value.table.rowHeight = Math.round(rowHeight);
  const pager = bool(tb.pager, 'table.pager');
  if (pager !== undefined) value.table.pager = pager;
  /* Rail section list: [{ id, hidden }] in rail order. Unknown and duplicate
     ids are dropped and every known section missing from a stored list is
     appended, so a list saved before a section existed migrates instead of
     losing it. Plain id strings are accepted as { id, hidden: false }. */
  if (tb.sections !== undefined) {
    if (!Array.isArray(tb.sections)) warnings.push('table.sections is not a list; using default');
    else if (!tb.sections.length) value.table.sections = [];
    else {
      const out = [];
      for (const x of tb.sections) {
        const id = typeof x === 'string' ? x : isObject(x) ? x.id : undefined;
        if (typeof id !== 'string' || !SECTION_IDS.includes(id)) {
          warnings.push(`table.sections: ignoring unknown section ${show(id === undefined ? x : id)}`);
          continue;
        }
        if (out.some((s) => s.id === id)) {
          warnings.push(`table.sections: ignoring duplicate section "${id}"`);
          continue;
        }
        let hidden = false;
        if (isObject(x) && x.hidden !== undefined) {
          if (typeof x.hidden === 'boolean') hidden = x.hidden;
          else warnings.push(`table.sections.${id}.hidden ${show(x.hidden)} is not a boolean; showing it`);
        }
        out.push({ id, hidden });
      }
      for (const id of SECTION_IDS) if (!out.some((s) => s.id === id)) out.push({ id, hidden: false });
      value.table.sections = out;
    }
  }
  /* Part 2 shell/header/nav/dock knobs: numbers clamp to the registry ranges
     and round to their step, booleans fall back when not a boolean and enums
     keep the default on an unknown value. */
  const SHELL_NUMS = {
    radius: [28, 48],
    padX: [8, 28],
    padT: [8, 28],
    padB: [8, 28],
    maxW: [420, 680],
    offsetY: [0, 40],
    offsetX: [-80, 80],
    borderA: [0, 40],
    shadow: [0, 100],
    tint: [0, 100],
    accentEdge: [0, 100],
    headerH: [28, 48],
    titleSize: [12, 20],
    titleWeight: [500, 800],
    navGap: [0, 12],
    navPad: [0, 10],
    navHeight: [22, 40],
    navRadius: [4, 20],
    navFont: [9, 15],
    navMarginT: [0, 24],
    navMarginB: [0, 24],
    dockSize: [28, 46],
    dockGap: [0, 10],
    dockPad: [0, 10],
    dockRadius: [8, 30],
    scrollMax: [200, 520],
    animSpeed: [60, 160],
  };
  for (const [k, [lo, hi]] of Object.entries(SHELL_NUMS)) {
    const n = num(tb[k], lo, hi, 'table.' + k);
    if (n === undefined) continue;
    if (k === 'navFont') value.table[k] = Math.round(n * 2) / 2;
    else if (k === 'titleWeight') value.table[k] = Math.round(n / 50) * 50;
    else value.table[k] = Math.round(n);
  }
  const SHELL_ENUMS = {
    headerStatus: ['full', 'time', 'battery', 'off'],
    gearSide: ['right', 'left'],
    navStyle: ['segmented', 'underline', 'minimal', 'pills'],
    navActive: ['white', 'accent', 'soft', 'outline'],
    dockPos: ['bottom', 'top'],
    dockActive: ['white', 'accent', 'soft'],
    openAnim: ['slide', 'scale', 'fade', 'none'],
  };
  for (const [k, allowed] of Object.entries(SHELL_ENUMS)) {
    if (tb[k] === undefined) continue;
    if (typeof tb[k] === 'string' && allowed.includes(tb[k])) value.table[k] = tb[k];
    else warnings.push(`table.${k} ${show(tb[k])} is not one of ${allowed.join('/')}; using default`);
  }
  for (const key of ['headerTitle', 'headerDot', 'headerGear', 'headerCustomize', 'headerCollapse', 'headerClose', 'navIcons', 'navLabels', 'navWrap', 'navKeys', 'navAutoscroll', 'dock', 'dockFocus', 'dockMute', 'dockAlerts', 'dockSettings', 'dockLabels', 'dockBorder', 'dockShadow', 'sectionAnim', 'closeOutside', 'closeEscape', 'closeOnPill', 'rememberSection', 'scrollKeep', 'dockTooltips']) {
    const b = bool(tb[key], 'table.' + key);
    if (b !== undefined) value.table[key] = b;
  }

  const nt = group('notifications');
  const dnd = bool(nt.dnd, 'notifications.dnd');
  if (dnd !== undefined) value.notifications.dnd = dnd;
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (nt.quiet !== undefined) {
    if (!isObject(nt.quiet)) warnings.push('notifications.quiet is not an object; using defaults');
    else {
      for (const key of Object.keys(nt.quiet)) {
        if (!Object.prototype.hasOwnProperty.call(DEFAULTS.notifications.quiet, key)) warnings.push(`ignoring unknown setting "notifications.quiet.${key}"`);
      }
      const q = nt.quiet;
      const en = bool(q.enabled, 'notifications.quiet.enabled');
      if (en !== undefined) value.notifications.quiet.enabled = en;
      for (const key of ['from', 'to']) {
        if (q[key] === undefined) continue;
        if (typeof q[key] === 'string' && TIME_RE.test(q[key])) value.notifications.quiet[key] = q[key];
        else warnings.push(`notifications.quiet.${key} ${show(q[key])} is not HH:MM; using default`);
      }
    }
  }
  if (nt.mutedUntil !== undefined) {
    const n = typeof nt.mutedUntil === 'number' ? nt.mutedUntil : NaN;
    if (!Number.isFinite(n) || n < 0) warnings.push(`notifications.mutedUntil ${show(nt.mutedUntil)} is not a timestamp; using default`);
    else value.notifications.mutedUntil = Math.floor(n);
  }

  /* Part 1 customization groups (pill.look, table.look, ...): every group is a
     flat object described by SCHEMA, so a new knob only needs a DEFAULTS entry
     and one schema line. Unknown keys warn, bad values fall back to the
     default and out-of-range numbers clamp - same rules as the groups above. */
  for (const [groupPath, spec] of Object.entries(SCHEMA)) {
    const rawGroup = at(raw, groupPath);
    if (rawGroup === undefined) continue;
    if (!isObject(rawGroup)) {
      warnings.push(`${groupPath} is not an object; using defaults`);
      continue;
    }
    const target = at(value, groupPath);
    const defaults = at(DEFAULTS, groupPath);
    for (const key of Object.keys(rawGroup)) {
      if (!Object.prototype.hasOwnProperty.call(defaults, key)) warnings.push(`ignoring unknown setting "${groupPath}.${key}"`);
    }
    // a group may describe only some kinds (e.g. only enums): missing ones are empty
    for (const [key, range] of Object.entries(spec.nums || {})) {
      const [lo, hi, kind] = range;
      const n = num(rawGroup[key], lo, hi, `${groupPath}.${key}`);
      if (n === undefined) continue;
      // a numeric third element is the slider step, rounded from lo so 11.7
      // lands on 11.5 for a .5 step; 'int' ranges round after clamping;
      // 2-element ranges keep the old rule: integer defaults round, fractional
      // ones (bannerDur 4.5, kickerSize 9.5) keep their decimals
      if (typeof kind === 'number') target[key] = roundStep(n, lo, hi, kind);
      else if (kind === 'int' || Number.isInteger(defaults[key])) target[key] = Math.round(n);
      else target[key] = n;
    }
    for (const key of spec.bools || []) {
      const b = bool(rawGroup[key], `${groupPath}.${key}`);
      if (b !== undefined) target[key] = b;
    }
    for (const [key, options] of Object.entries(spec.enums || {})) {
      const v = rawGroup[key];
      if (v === undefined) continue;
      const s = typeof v === 'number' ? String(v) : v; // fpsCap is a select with numeric ids
      if (typeof s === 'string' && options.includes(s)) target[key] = s;
      else warnings.push(`${groupPath}.${key} ${show(v)} is not one of ${options.join(', ')}; using default`);
    }
    for (const [key, named] of Object.entries(spec.colors || {})) {
      const v = rawGroup[key];
      if (v === undefined) continue;
      if (v === '') target[key] = '';
      else if (typeof v === 'string' && ACCENT_RE.test(v)) target[key] = v.toUpperCase();
      else if (named && named.includes(v)) target[key] = v;
      else warnings.push(`${groupPath}.${key} ${show(v)} is not a #RRGGBB colour${named ? ` or ${named.join(', ')}` : ''}; using default`);
    }
    // free strings carry their max length: { defaultLayout: 24 }
    for (const [key, max] of Object.entries(spec.texts || {})) {
      const v = rawGroup[key];
      if (v === undefined) continue;
      if (typeof v === 'string' && v.length <= max) target[key] = v;
      else warnings.push(`${groupPath}.${key} ${show(v)} is not a string of at most ${max} characters; using default`);
    }
  }
  /* Per-section display options: every value is validated against
     SECTION_OPTIONS; unknown sections/keys are dropped with a warning and a
     bad value falls back to its default. */
  const ss = group('sections');
  if (raw.sections !== undefined) {
    for (const [sec, val] of Object.entries(ss)) {
      if (!Object.prototype.hasOwnProperty.call(SECTION_OPTIONS, sec)) continue; // group() warned
      if (!isObject(val)) {
        warnings.push(`sections.${sec} is not an object; using defaults`);
        continue;
      }
      for (const [key, x] of Object.entries(val)) {
        const d = Object.prototype.hasOwnProperty.call(SECTION_OPTIONS[sec], key) ? SECTION_OPTIONS[sec][key] : null;
        const name = `sections.${sec}.${key}`;
        if (!d) {
          warnings.push(`ignoring unknown setting "${name}"`);
          continue;
        }
        if (d[0] === 'b') {
          if (typeof x === 'boolean') value.sections[sec][key] = x;
          else warnings.push(`${name} ${show(x)} is not a boolean; using default`);
        } else if (d[0] === 'n') {
          const n = num(x, d[2], d[3], name);
          if (n !== undefined) value.sections[sec][key] = Math.round(n);
        } else if (d[0] === 's') {
          if (typeof x === 'string' && d[2].includes(x)) value.sections[sec][key] = x;
          else warnings.push(`${name} ${show(x)} is not one of ${d[2].join(', ')}; using default`);
        }
      }
    }
  }

  return { value, warnings };
}

// Atomic write: a temp file in the same directory, fsync, then rename over
// the target - a crash never leaves a half-written settings.json.
function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
  try {
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    // best-effort directory fsync so the rename itself survives a crash;
    // not every platform/filesystem allows fsync on a directory
    try {
      const dfd = fs.openSync(path.dirname(file), 'r');
      try {
        fs.fsyncSync(dfd);
      } finally {
        fs.closeSync(dfd);
      }
    } catch (_) {}
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch (_) {}
    throw err;
  }
}

// ~/.config/shiru-island/settings.json (XDG aware)
function defaultPath(env = process.env, home = os.homedir()) {
  const base = env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'shiru-island', 'settings.json');
}

class SettingsStore {
  constructor(file) {
    this.file = file || defaultPath();
    this.value = clone(DEFAULTS);
    this.warnings = [];
    this.listeners = new Set();
  }

  // Reads the file (creating it with defaults on first run).
  load() {
    let raw;
    let exists = true;
    const readWarnings = [];
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') exists = false;
      else readWarnings.push(`could not read settings: ${err.message}; using defaults`);
    }
    const { value, warnings } = normalize(raw);
    this.value = value;
    this.warnings = readWarnings.concat(warnings);
    if (!exists) this.save();
    return this.get();
  }

  get() {
    return clone(this.value);
  }

  // Persists first, then swaps the in-memory value: a failed write (e.g.
  // read-only config dir) throws and leaves the store exactly as it was.
  commit(value, warnings) {
    atomicWrite(this.file, JSON.stringify(value, null, 2) + '\n');
    this.value = value;
    this.warnings = warnings;
    this.emit();
  }

  // Deep-merges a partial update, validates, persists and notifies.
  set(partial) {
    if (!isObject(partial)) throw new Error('settings.set expects an object');
    /* partial groups are merged, not replaced: setting pill.look.height must
       not wipe the rest of pill.look */
    const merged = deepMerge(this.value, partial);
    const { value, warnings } = normalize(merged);
    this.commit(value, warnings);
    return this.get();
  }

  reset() {
    this.commit(clone(DEFAULTS), []);
    return this.get();
  }

  export() {
    return JSON.stringify(this.value, null, 2) + '\n';
  }

  // Imports a JSON string (export format). Invalid JSON throws and leaves the
  // current settings untouched; bad fields fall back to defaults.
  import(json) {
    let parsed;
    try {
      parsed = typeof json === 'string' ? JSON.parse(json) : json;
    } catch (_) {
      throw new Error('import: not valid JSON');
    }
    if (!isObject(parsed)) throw new Error('import: expected a settings object');
    const { value, warnings } = normalize(parsed);
    this.commit(value, warnings);
    return this.get();
  }

  save() {
    atomicWrite(this.file, this.export());
  }

  // cb(settings, warnings) on every change; returns an unsubscribe function.
  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit() {
    const snapshot = this.get();
    const warnings = this.warnings.slice();
    for (const cb of this.listeners) {
      try {
        cb(snapshot, warnings);
      } catch (_) {}
    }
  }
}

module.exports = { VERSION, SECTION_IDS, DEFAULTS, SCHEMA, STEPS, normalize, atomicWrite, defaultPath, SettingsStore };

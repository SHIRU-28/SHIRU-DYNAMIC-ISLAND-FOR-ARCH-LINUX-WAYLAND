// Settings registry for the Shiru Dynamic Island.
// One declarative list of every user-facing setting: the settings window renders
// its controls from it and test/settings-registry.test.js keeps the ids honest
// against DEFAULTS and SCHEMA in settings.js.
// Pure data - no electron, no DOM - so main, the windows and plain node can use it.
'use strict';

// Control types the settings window knows how to render.
const TYPES = ['toggle', 'slider', 'color', 'select', 'text', 'keybind'];

// Entry fields: id, label, description (tooltip), type, default, section, group
// plus the optional min/max/step (slider), unit (slider suffix), options
// ([{ value, label }] for a select or the palette of a colour), keywords
// (search) and hint (extra helper line under the control).
// Sections also carry a groups order array: one card per group in that order.

// Slider step from the default: whole numbers move by 1, .5-based floats by
// 0.5 and any other float by 0.1.
function autoStep(def) {
  if (typeof def !== 'number' || Number.isInteger(def)) return 1;
  return Math.abs(def * 2 - Math.round(def * 2)) < 1e-9 ? 0.5 : 0.1;
}

// Shared entry builder; the typed helpers below only differ in their fields.
function make(id, label, type, def, extra) {
  const e = { id, label, description: extra.description, type, default: def };
  if (extra.min !== undefined) {
    e.min = extra.min;
    e.max = extra.max;
    e.step = extra.step === undefined ? autoStep(def) : extra.step;
  }
  if (extra.unit) e.unit = extra.unit;
  if (extra.options) e.options = extra.options;
  if (extra.keywords) e.keywords = extra.keywords;
  if (extra.hint) e.hint = extra.hint;
  return e;
}
const toggle = (id, label, def, extra = {}) => make(id, label, 'toggle', def, extra);
const slider = (id, label, def, min, max, extra = {}) => make(id, label, 'slider', def, { ...extra, min, max });
const select = (id, label, def, options, extra = {}) => make(id, label, 'select', def, { ...extra, options });
const color = (id, label, def, extra = {}) => make(id, label, 'color', def, extra);
const text = (id, label, def, extra = {}) => make(id, label, 'text', def, extra);
const keybind = (id, label, def, extra = {}) => make(id, label, 'keybind', def, extra);

// A composite is a presentation-layer preset over a cluster of existing leaf
// settings. It is NOT persisted and never renames/removes a leaf: applying a
// preset writes its `sets` values into the existing leaf keys. The active
// preset is derived from current leaf values (see resolveComposite); when no
// preset matches the state is 'custom'.
function composite(id, label, presets, extra = {}) {
  return {
    id,
    label,
    kind: 'composite',
    presets: (presets || []).map((p) => ({ value: p.value, label: p.label, sets: { ...(p.sets || {}) } })),
    leaves: [...(extra.leaves || [])],
    description: extra.description || '',
    keywords: extra.keywords || '',
  };
}

// Resolve a dotted leaf id against a nested settings object.
function leafAt(source, id) {
  return String(id).split('.').reduce((o, k) => (o !== null && o !== undefined && typeof o === 'object' ? o[k] : undefined), source);
}

// Derive the active preset value for a composite from a settings source.
// `source` may be a nested settings object (DEFAULTS / store snapshot) or a
// flat map keyed by leaf id. Returns the matching preset value, or 'custom'.
function resolveComposite(entry, source) {
  if (!entry || !Array.isArray(entry.presets)) return 'custom';
  const read = (id) => {
    if (source && Object.prototype.hasOwnProperty.call(source, id)) return source[id];
    return leafAt(source, id);
  };
  for (const preset of entry.presets) {
    const sets = preset && preset.sets ? preset.sets : {};
    const keys = Object.keys(sets);
    if (keys.length === 0) continue;
    const match = keys.every((k) => Object.is(read(k), sets[k]));
    if (match) return preset.value;
  }
  return 'custom';
}

// A named card of controls; section() collects the card titles as the
// section's groups order and stamps section/group onto every entry. An
// optional third argument carries composites (presentation presets) for the
// card - they are collected separately from leaf settings.
function card(title, settings, composites = []) {
  return { title, settings, composites };
}
function section(id, label, icon, description, cards) {
  return {
    id, label, icon, description,
    groups: cards.map((c) => c.title),
    settings: cards.flatMap((c) => c.settings.map((s) => ({ ...s, section: id, group: c.title }))),
    composites: cards.flatMap((c) => (c.composites || []).map((s) => ({ ...s, section: id, group: c.title }))),
  };
}

const SECTIONS = [
  section('appearance', 'Appearance & Themes', 'sliders', 'Colours, theme, surface and typography of the island.', [
    card('Theme', [
      color('appearance.accent', 'Accent color', '#00D100', { description: 'Highlight colour used across the island', options: [{ value: '#00D100', label: 'Neon Green' }, { value: '#38BDF8', label: 'Sky' }, { value: '#A855F7', label: 'Violet' }, { value: '#EC4899', label: 'Pink' }, { value: '#F97316', label: 'Orange' }, { value: '#EF4444', label: 'Red' }], keywords: 'accent color theme swatch' }),
      select('appearance.theme', 'Theme', 'default', [{ value: 'default', label: 'Default' }, { value: 'blue', label: 'Deep blue' }, { value: 'forest', label: 'Green' }, { value: 'black', label: 'Pure black' }, { value: 'glass', label: 'Liquid glass' }, { value: 'light', label: 'Light' }], { description: 'Island surface style', keywords: 'theme style look surface' }),
      color('appearance.pillColor', 'Custom pill colour', '', { description: 'Pill background colour (#RRGGBB)', keywords: 'custom pill colour color surface' }),
    ]),
    card('Geometry', [
      slider('appearance.radius', 'Pill radius', 22, 14, 30, { description: 'Corner radius of the pill', unit: 'px', step: 1, keywords: 'radius corners round' }),
    ]),
    card('Type', [
      slider('appearance.iconSize', 'Icon size', 100, 60, 140, { description: 'Scales the indicator icons inside the pill', step: 1, keywords: 'appearance iconSize icon size' }),
      slider('appearance.fontScale', 'Font scale', 100, 80, 130, { description: 'Scales the clock, date and media text in the pill', step: 1, keywords: 'appearance fontScale font scale' }),
      slider('appearance.look.iconWeight', 'Icon weight', 100, 0, 100, { description: 'Icon weight in %', unit: '%', step: 1, keywords: 'appearance look iconWeight icon weight' }),
    ]),
    card('Effects', [
      slider('appearance.glow', 'Glow intensity', 35, 0, 100, { description: 'Halo brightness around the pill', unit: '%', step: 1, keywords: 'glow intensity brightness' }),
      slider('appearance.pillOpacity', 'Pill opacity', 100, 60, 100, { description: 'Transparency of the pill background', unit: '%', step: 1, keywords: 'pill opacity transparency background' }),
      slider('appearance.edge', 'Edge visibility', 100, 0, 100, { description: 'Strength of the pill outline and edge highlight', unit: '%', step: 1, keywords: 'appearance edge edge visibility' }),
    ]),
    card('Materials', [
      slider('appearance.look.blur', 'Backdrop blur', 12, 0, 30, { description: 'Backdrop blur', step: 1, keywords: 'appearance look blur backdrop blur' }),
      slider('appearance.look.tintOpacity', 'Tint opacity', 100, 0, 100, { description: 'Tint opacity in %', unit: '%', step: 1, keywords: 'appearance look tintOpacity tint opacity' }),
      slider('appearance.look.borderAlpha', 'Border alpha', 12, 0, 100, { description: 'Border alpha in %', unit: '%', step: 1, keywords: 'appearance look borderAlpha border alpha' }),
      slider('appearance.look.innerGlow', 'Inner glow', 60, 0, 100, { description: 'Inner glow in %', unit: '%', step: 1, keywords: 'appearance look innerGlow inner glow' }),
      slider('appearance.look.glassNoise', 'Glass noise', 0, 0, 100, { description: 'Glass noise in %', unit: '%', step: 1, keywords: 'appearance look glassNoise glass noise' }),
      slider('appearance.look.cornerSmooth', 'Corner smoothing', 0, 0, 100, { description: 'Corner smoothing in %', unit: '%', step: 1, keywords: 'appearance look cornerSmooth corner smoothing' }),
      slider('appearance.look.cardAlpha', 'Card opacity', 100, 0, 100, { description: 'Card opacity in %', unit: '%', step: 1, keywords: 'appearance look cardAlpha card opacity' }),
      slider('appearance.look.dimStrength', 'Dim strength', 56, 0, 100, { description: 'Dim strength in %', unit: '%', step: 1, keywords: 'appearance look dimStrength dim strength' }),
      slider('appearance.look.pillShadow', 'Pill shadow', 100, 0, 100, { description: 'Pill shadow in %', unit: '%', step: 1, keywords: 'appearance look pillShadow pill shadow' }),
      slider('appearance.look.surfaceTint', 'Surface tint', 0, 0, 100, { description: 'Surface tint in %', unit: '%', step: 1, keywords: 'appearance look surfaceTint surface tint' }),
    ]),
    card('Accent', [
      slider('appearance.look.accentStrength', 'Accent strength', 100, 0, 100, { description: 'Accent strength in %', unit: '%', step: 1, keywords: 'appearance look accentStrength accent strength' }),
    ]),
    card('Behaviour', [
      toggle('appearance.look.followAccent', 'Follow accent', true, { description: 'Follow accent on or off', keywords: 'appearance look followAccent follow accent' }),
      toggle('appearance.look.autoContrast', 'Auto contrast', true, { description: 'Auto contrast on or off', keywords: 'appearance look autoContrast auto contrast' }),
      toggle('appearance.look.frostPanels', 'Frost panels', true, { description: 'Frost panels on or off', keywords: 'appearance look frostPanels frost panels' }),
      toggle('appearance.look.animateTheme', 'Animate theme', true, { description: 'Animate theme on or off', keywords: 'appearance look animateTheme animate theme' }),
      toggle('appearance.look.gradientAccent', 'Gradient accent', false, { description: 'Gradient accent on or off', keywords: 'appearance look gradientAccent gradient accent' }),
      toggle('appearance.look.glowOnHover', 'Glow on hover', true, { description: 'Glow on hover on or off', keywords: 'appearance look glowOnHover glow on hover' }),
      select('appearance.look.accentMode', 'Accent mode', 'solid', [{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }, { value: 'duotone', label: 'Duotone' }], { description: 'Choose the accent mode', keywords: 'appearance look accentMode accent mode' }),
      select('appearance.look.themeTransition', 'Theme transition', 'fade', [{ value: 'fade', label: 'Fade' }, { value: 'morph', label: 'Morph' }, { value: 'none', label: 'None' }], { description: 'Choose the theme transition', keywords: 'appearance look themeTransition theme transition' }),
    ]),
  ]),
  section('pill', 'Pill', 'home', 'The pill itself: face, size, type, indicators, glow and motion.', [
    card('Face', [
      select('pill.face', 'Pill face', 'full', [{ value: 'full', label: 'Full' }, { value: 'minimal', label: 'Minimal' }, { value: 'media', label: 'Media' }, { value: 'auto', label: 'Auto' }], { description: 'Which part of the pill is shown', keywords: 'pill face layout minimal media clock', hint: 'Minimal hides the icon row; Media shows the current track instead of the date; Auto follows playback. Scroll over the pill to cycle them.' }),
    ]),
    card('Widgets', [
      toggle('pill.widgets.sysmon', 'System monitor widget', false, { description: 'CPU, RAM and network speed in the pill and the System panel', keywords: 'widget system monitor cpu ram network speed' }),
      toggle('pill.widgets.clipboard', 'Clipboard history', false, { description: 'Keeps the last 20 copies in memory on this PC only (cleared on restart)', keywords: 'clipboard history copy paste privacy' }),
    ]),
    card('Geometry', [
      slider('pill.offsetY', 'Vertical offset', 0, -20, 40, { description: 'Distance of the pill from the top edge', unit: 'px', step: 1, keywords: 'offset position top margin move' }),
      slider('pill.look.height', 'Pill height', 44, 24, 44, { description: 'Box height of the pill in px', unit: 'px', step: 1, keywords: 'pill look height pill height' }),
      slider('pill.look.padX', 'Pill padding', 12, 4, 20, { description: 'Horizontal padding inside the pill in px', unit: 'px', step: 1, keywords: 'pill look padX pill padding' }),
      slider('pill.look.iconGap', 'Icon gap', 4, 2, 12, { description: 'Space between the indicator icons in px', unit: 'px', step: 1, keywords: 'pill look iconGap icon gap' }),
    ]),
    card('Type', [
      slider('pill.look.clockSize', 'Clock size', 14, 10, 18, { description: 'Clock size in px', unit: 'px', step: 1, keywords: 'pill look clockSize clock size' }),
      slider('pill.look.clockWeight', 'Clock weight', 600, 300, 800, { description: 'Clock weight', step: 1, keywords: 'pill look clockWeight clock weight' }),
      slider('pill.look.clockTracking', 'Clock letter spacing', 0, 0, 2, { description: 'Clock letter spacing', step: 0.1, keywords: 'pill look clockTracking clock letter spacing' }),
      slider('pill.look.dateSize', 'Date size', 12, 9, 15, { description: 'Date size in px', unit: 'px', step: 1, keywords: 'pill look dateSize date size' }),
      slider('pill.look.dateWeight', 'Date weight', 500, 300, 800, { description: 'Date weight', step: 1, keywords: 'pill look dateWeight date weight' }),
      slider('pill.look.mediaTitle', 'Media title size', 11.5, 10, 16, { description: 'Media title size in px', unit: 'px', step: 0.5, keywords: 'pill look mediaTitle media title size' }),
      slider('pill.look.mediaSub', 'Media subtitle size', 11.5, 9, 14, { description: 'Media subtitle size in px', unit: 'px', step: 0.5, keywords: 'pill look mediaSub media subtitle size' }),
    ]),
    card('Media', [
      slider('pill.look.mediaArt', 'Media art size', 24, 12, 28, { description: 'Media art size in px', unit: 'px', step: 1, keywords: 'pill look mediaArt media art size' }),
      slider('pill.look.barHeight', 'Progress bar height', 2, 2, 8, { description: 'Progress bar height in px', unit: 'px', step: 1, keywords: 'pill look barHeight progress bar height' }),
      slider('pill.look.barRadius', 'Progress bar radius', 0, 0, 4, { description: 'Progress bar radius in px', unit: 'px', step: 1, keywords: 'pill look barRadius progress bar radius' }),
      slider('pill.look.marqueeSpeed', 'Marquee speed', 8, 4, 20, { description: 'Marquee speed', step: 1, keywords: 'pill look marqueeSpeed marquee speed' }),
      toggle('pill.look.mediaMarquee', 'Marquee media title', false, { description: 'Marquee media title on or off', keywords: 'pill look mediaMarquee marquee media title' }),
    ]),
    card('Indicators', [
      slider('pill.look.dotSize', 'Dot size', 6, 3, 10, { description: 'Dot size in px', unit: 'px', step: 1, keywords: 'pill look dotSize dot size' }),
      slider('pill.look.dotGap', 'Dot gap', 4, 2, 10, { description: 'Dot gap in px', unit: 'px', step: 1, keywords: 'pill look dotGap dot gap' }),
      slider('pill.look.maxDots', 'Max indicator dots', 4, 1, 8, { description: 'Max indicator dots', step: 1, keywords: 'pill look maxDots max indicator dots' }),
      toggle('pill.look.showMoreCount', 'Show more count', true, { description: 'Show more count on or off', keywords: 'pill look showMoreCount show more count' }),
      toggle('pill.look.accentIndicators', 'Accent indicators', true, { description: 'Accent indicators on or off', keywords: 'pill look accentIndicators accent indicators' }),
      select('pill.look.indicatorStyle', 'Indicator style', 'dot', [{ value: 'dot', label: 'Dot' }, { value: 'bar', label: 'Bar' }, { value: 'number', label: 'Number' }], { description: 'How unread indicators are drawn', keywords: 'pill look indicatorStyle indicator style' }),
      select('pill.look.iconOrder', 'Icon order', 'default', [{ value: 'default', label: 'Default' }, { value: 'reversed', label: 'Reversed' }, { value: 'media-first', label: 'Media first' }], { description: 'Order of the indicator icons', keywords: 'pill look iconOrder icon order' }),
      select('pill.look.moreStyle', 'More style', 'count', [{ value: 'count', label: 'Count' }, { value: 'dots', label: 'Dots' }, { value: 'chevron', label: 'Chevron' }], { description: 'How the overflow indicator is drawn', keywords: 'pill look moreStyle more style' }),
    ]),
    card('Shape & style', [
      slider('pill.look.dividerOpacity', 'Divider opacity', 100, 0, 100, { description: 'Divider opacity in %', unit: '%', step: 1, keywords: 'pill look dividerOpacity divider opacity' }),
      slider('pill.look.highlight', 'Highlight', 100, 0, 100, { description: 'Highlight in %', unit: '%', step: 1, keywords: 'pill look highlight highlight' }),
      slider('pill.look.shadowY', 'Shadow vertical', 0, 0, 20, { description: 'Shadow vertical in px', unit: 'px', step: 1, keywords: 'pill look shadowY shadow vertical' }),
      slider('pill.look.shadowBlur', 'Shadow blur', 0, 0, 40, { description: 'Shadow blur in px', unit: 'px', step: 1, keywords: 'pill look shadowBlur shadow blur' }),
      slider('pill.look.shadowOpacity', 'Shadow opacity', 0, 0, 100, { description: 'Shadow opacity in %', unit: '%', step: 1, keywords: 'pill look shadowOpacity shadow opacity' }),
      slider('pill.look.borderW', 'Border width', 1, 0, 3, { description: 'Border width in px', unit: 'px', step: 1, keywords: 'pill look borderW border width' }),
      slider('pill.look.borderOpacity', 'Border opacity', 100, 0, 100, { description: 'Border opacity in %', unit: '%', step: 1, keywords: 'pill look borderOpacity border opacity' }),
      select('pill.look.shape', 'Pill shape', 'capsule', [{ value: 'capsule', label: 'Capsule' }, { value: 'rounded', label: 'Rounded' }, { value: 'pill', label: 'Pill' }, { value: 'square', label: 'Square' }], { description: 'Corner treatment of the pill surface', keywords: 'pill look shape pill shape' }),
      select('pill.look.outline', 'Outline style', 'solid', [{ value: 'solid', label: 'Solid' }, { value: 'double', label: 'Double' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }], { description: 'Border line style around the pill', keywords: 'pill look outline outline style' }),
    ]),
    card('Glow', [
      slider('pill.look.glowBlur', 'Glow blur', 10, 0, 30, { description: 'Glow blur in px', unit: 'px', step: 1, keywords: 'pill look glowBlur glow blur' }),
      slider('pill.look.glowInset', 'Glow inset', 4, 0, 10, { description: 'Glow inset in px', unit: 'px', step: 1, keywords: 'pill look glowInset glow inset' }),
      slider('pill.look.glowSpeed', 'Glow speed', 4, 1, 12, { description: 'Glow speed in s', unit: 's', step: 1, keywords: 'pill look glowSpeed glow speed' }),
      slider('pill.look.glowSpread', 'Glow spread', 35, 0, 100, { description: 'Glow spread in %', unit: '%', step: 1, keywords: 'pill look glowSpread glow spread' }),
      toggle('pill.look.breathe', 'Glow breathing', true, { description: 'Slowly pulse the glow while the pill is idle', keywords: 'pill look breathe glow breathing' }),
    ]),
    card('Motion', [
      slider('pill.look.idleScale', 'Idle scale', 100, 80, 100, { description: 'Idle scale', step: 1, keywords: 'pill look idleScale idle scale' }),
      slider('pill.look.hoverScale', 'Hover scale', 104, 100, 120, { description: 'Hover scale', step: 1, keywords: 'pill look hoverScale hover scale' }),
      slider('pill.look.pressScale', 'Press scale', 96, 85, 100, { description: 'Press scale', step: 1, keywords: 'pill look pressScale press scale' }),
      slider('pill.look.hoverLift', 'Hover lift', 0, 0, 8, { description: 'Hover lift in px', unit: 'px', step: 1, keywords: 'pill look hoverLift hover lift' }),
      slider('pill.look.entryDur', 'Entry duration', 380, 100, 800, { description: 'Entry duration in ms', unit: 'ms', step: 1, keywords: 'pill look entryDur entry duration' }),
      slider('pill.look.exitDur', 'Exit duration', 260, 100, 800, { description: 'Exit duration in ms', unit: 'ms', step: 1, keywords: 'pill look exitDur exit duration' }),
      toggle('pill.look.compactOnIdle', 'Compact when idle', false, { description: 'Compact when idle on or off', keywords: 'pill look compactOnIdle compact when idle' }),
    ]),
    card('Content', [
      toggle('pill.look.pulseOnNotify', 'Pulse on notification', true, { description: 'One-shot pulse when a new notification arrives', keywords: 'pill look pulseOnNotify pulse on notification' }),
      toggle('pill.look.showDate', 'Show date', true, { description: 'Show date on or off', keywords: 'pill look showDate show date' }),
      toggle('pill.look.seconds', 'Seconds', false, { description: 'Seconds on or off', keywords: 'pill look seconds seconds' }),
      toggle('pill.look.dateUppercase', 'Uppercase date', false, { description: 'Uppercase date on or off', keywords: 'pill look dateUppercase uppercase date' }),
      toggle('pill.look.monoClock', 'Monospace clock', false, { description: 'Monospace clock on or off', keywords: 'pill look monoClock monospace clock' }),
      toggle('pill.look.monoIcons', 'Monospace icons', false, { description: 'Monospace icons on or off', keywords: 'pill look monoIcons monospace icons' }),
      toggle('pill.look.pinOnHover', 'Keep open on hover', true, { description: 'Do not auto-hide while the pointer is over the pill', keywords: 'pill look pinOnHover keep open on hover' }),
      toggle('pill.look.hoverReveal', 'Reveal on hover', false, { description: 'Reveal the indicator icons only while hovered', keywords: 'pill look hoverReveal reveal on hover' }),
    ], [
      composite('pill.look.content', 'Pill content', [
        { value: 'default', label: 'Default', sets: { 'pill.look.showDate': true, 'pill.look.seconds': false, 'pill.look.dateUppercase': false, 'pill.look.monoClock': false } },
        { value: 'detailed', label: 'Detailed', sets: { 'pill.look.showDate': true, 'pill.look.seconds': true, 'pill.look.dateUppercase': false, 'pill.look.monoClock': false } },
        { value: 'minimal', label: 'Minimal', sets: { 'pill.look.showDate': false, 'pill.look.seconds': false, 'pill.look.dateUppercase': false, 'pill.look.monoClock': false } },
      ], { leaves: ['pill.look.showDate', 'pill.look.seconds', 'pill.look.dateUppercase', 'pill.look.monoClock'], description: 'Sets clock/date content on the pill (date, seconds, uppercase, monospace clock).', keywords: 'pill look content date seconds uppercase mono clock preset' }),
    ]),
    card('Colours', [
      select('pill.look.clockTone', 'Clock tone', 'default', [{ value: 'default', label: 'Default' }, { value: 'dim', label: 'Dim' }, { value: 'accent', label: 'Accent' }], { description: 'Colour treatment of the clock and date text', keywords: 'pill look clockTone clock tone' }),
      color('pill.look.glassTint', 'Glass tint', '', { description: 'Extra tint colour over the pill surface (empty = none)', keywords: 'pill look glassTint glass tint' }),
      color('pill.look.textTint', 'Text tint', '', { description: 'Colour override for the clock and date text (empty = default)', keywords: 'pill look textTint text tint' }),
    ]),
    card('Behaviour', [
      slider('pill.hideDelay', 'Auto-hide delay', 1000, 500, 5000, { description: 'How long the pill stays before it hides again', unit: 'ms', step: 1, keywords: 'hide delay timeout auto hide' }),
    ]),
  ]),
  section('faces', 'Pill Faces', 'home', 'What each pill face shows and how faces cycle.', [
    card('Timing', [
      slider('pill.faces.autoHold', 'Auto hold', 3, 0, 10, { description: 'Seconds a face stays before the next one in auto mode', unit: 's', step: 1, keywords: 'pill faces autoHold auto hold' }),
      slider('pill.faces.transition', 'Face transition', 200, 100, 800, { description: 'Duration of the cross-fade between faces in ms', unit: 'ms', step: 1, keywords: 'pill faces transition face transition' }),
      slider('pill.faces.marqueeGap', 'Marquee gap', 32, 10, 80, { description: 'Marquee gap in px', unit: 'px', step: 1, keywords: 'pill faces marqueeGap marquee gap' }),
    ]),
    card('Cycle', [
      toggle('pill.faces.scrollCycle', 'Scroll cycle', true, { description: 'Scroll cycle on or off', keywords: 'pill faces scrollCycle scroll cycle' }),
      toggle('pill.faces.doubleClickCycle', 'Double click cycle', true, { description: 'Double click cycle on or off', keywords: 'pill faces doubleClickCycle double click cycle' }),
      toggle('pill.faces.rememberFace', 'Remember face', false, { description: 'Remember face on or off', keywords: 'pill faces rememberFace remember face' }),
      toggle('pill.faces.faceOnHover', 'Face on hover', false, { description: 'Face on hover on or off', keywords: 'pill faces faceOnHover face on hover' }),
      select('pill.faces.cycleOrder', 'Cycle order', 'full', [{ value: 'full', label: 'Full' }, { value: 'minimal', label: 'Minimal' }, { value: 'media', label: 'Media' }, { value: 'auto', label: 'Auto' }], { description: 'Order faces are cycled in', keywords: 'pill faces cycleOrder cycle order' }),
      select('pill.faces.hoverFace', 'Hover face', 'minimal', [{ value: 'full', label: 'Full' }, { value: 'minimal', label: 'Minimal' }, { value: 'media', label: 'Media' }], { description: 'Face shown while the pill is hovered', keywords: 'pill faces hoverFace hover face' }),
    ]),
    card('Content', [
      toggle('pill.faces.showDateFull', 'Show date full', true, { description: 'Show date full on or off', keywords: 'pill faces showDateFull show date full' }),
      toggle('pill.faces.showDateMinimal', 'Show date minimal', false, { description: 'Show date minimal on or off', keywords: 'pill faces showDateMinimal show date minimal' }),
      toggle('pill.faces.showMediaTitle', 'Show media title', true, { description: 'Show media title on or off', keywords: 'pill faces showMediaTitle show media title' }),
      toggle('pill.faces.showMediaArtist', 'Show media artist', true, { description: 'Show media artist on or off', keywords: 'pill faces showMediaArtist show media artist' }),
      toggle('pill.faces.showMediaProgress', 'Show media progress', true, { description: 'Show media progress on or off', keywords: 'pill faces showMediaProgress show media progress' }),
      toggle('pill.faces.showMediaArt', 'Show media art', true, { description: 'Show media art on or off', keywords: 'pill faces showMediaArt show media art' }),
    ], [
      composite('pill.faces.content', 'Face content', [
        { value: 'full', label: 'Full', sets: { 'pill.faces.showDateFull': true, 'pill.faces.showDateMinimal': false, 'pill.faces.showMediaTitle': true, 'pill.faces.showMediaArtist': true, 'pill.faces.showMediaProgress': true, 'pill.faces.showMediaArt': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'pill.faces.showDateFull': false, 'pill.faces.showDateMinimal': false, 'pill.faces.showMediaTitle': true, 'pill.faces.showMediaArtist': false, 'pill.faces.showMediaProgress': false, 'pill.faces.showMediaArt': false } },
        { value: 'media', label: 'Media only', sets: { 'pill.faces.showDateFull': false, 'pill.faces.showDateMinimal': false, 'pill.faces.showMediaTitle': true, 'pill.faces.showMediaArtist': true, 'pill.faces.showMediaProgress': true, 'pill.faces.showMediaArt': true } },
      ], { leaves: ['pill.faces.showDateFull', 'pill.faces.showDateMinimal', 'pill.faces.showMediaTitle', 'pill.faces.showMediaArtist', 'pill.faces.showMediaProgress', 'pill.faces.showMediaArt'], description: 'Sets which date/media elements are shown on pill faces.', keywords: 'pill faces content date media title artist progress art preset' }),
    ]),
    card('Faces', [
      slider('pill.faces.mediaPriority', 'Media priority', 0, 0, 3, { description: 'Media priority', step: 1, keywords: 'pill faces mediaPriority media priority' }),
      toggle('pill.faces.mediaPriorityOn', 'Media priority on', true, { description: 'Media priority on on or off', keywords: 'pill faces mediaPriorityOn media priority on' }),
      toggle('pill.faces.focusFace', 'Focus face', false, { description: 'Switch to a focus face while a focus session runs', keywords: 'pill faces focusFace focus face' }),
      toggle('pill.faces.notificationFace', 'Notification face', true, { description: 'Show a notification face when a banner arrives', keywords: 'pill faces notificationFace notification face' }),
      toggle('pill.faces.privacyFace', 'Privacy face', true, { description: 'Show a privacy face when mic or camera is in use', keywords: 'pill faces privacyFace privacy face' }),
    ]),
  ]),
  section('island', 'Floating Pill & Island', 'home', 'Placement, hover behaviour and multi-monitor options.', [
    card('Geometry', [
      slider('island.marginX', 'Side margin', 0, 0, 40, { description: 'Side margin in px', unit: 'px', step: 1, keywords: 'island marginX side margin' }),
      slider('island.marginTop', 'Top margin', 0, 0, 40, { description: 'Top margin in px', unit: 'px', step: 1, keywords: 'island marginTop top margin' }),
      slider('island.hoverStrip', 'Hover strip', 6, 2, 20, { description: 'Hover strip in px', unit: 'px', step: 1, keywords: 'island hoverStrip hover strip' }),
      slider('island.peekHeight', 'Peek height', 14, 4, 40, { description: 'Peek height in px', unit: 'px', step: 1, keywords: 'island peekHeight peek height' }),
    ]),
    card('Interaction', [
      slider('island.hoverDelay', 'Hover delay', 0, 0, 500, { description: 'Hover delay in ms', unit: 'ms', step: 1, keywords: 'island hoverDelay hover delay' }),
      slider('island.doubleTapWindow', 'Double tap window', 280, 150, 500, { description: 'Double tap window in ms', unit: 'ms', step: 1, keywords: 'island doubleTapWindow double tap window' }),
      toggle('island.clickThrough', 'Click through', true, { description: 'Click through on or off', keywords: 'island clickThrough click through' }),
      toggle('island.followCursor', 'Follow cursor', false, { description: 'Follow cursor on or off', keywords: 'island followCursor follow cursor' }),
      toggle('island.edgeSnap', 'Edge snap', false, { description: 'Edge snap on or off', keywords: 'island edgeSnap edge snap' }),
      toggle('island.dragToMove', 'Drag to move', false, { description: 'Drag to move on or off', keywords: 'island dragToMove drag to move' }),
    ]),
    card('Visibility', [
      toggle('island.autoHide', 'Auto hide', true, { description: 'Auto hide on or off', keywords: 'island autoHide auto hide' }),
      toggle('island.hideOnFullscreen', 'Hide on fullscreen', true, { description: 'Hide on fullscreen on or off', keywords: 'island hideOnFullscreen hide on fullscreen' }),
      toggle('island.alwaysOnTop', 'Always on top', true, { description: 'Always on top on or off', keywords: 'island alwaysOnTop always on top' }),
      toggle('island.peekOnNotification', 'Peek on notification', true, { description: 'Peek on notification on or off', keywords: 'island peekOnNotification peek on notification' }),
      toggle('island.stickyOnOpen', 'Sticky on open', true, { description: 'Sticky on open on or off', keywords: 'island stickyOnOpen sticky on open' }),
      toggle('island.hideInScreensaver', 'Hide in screensaver', true, { description: 'Hide in screensaver on or off', keywords: 'island hideInScreensaver hide in screensaver' }),
      toggle('island.multiMonitor', 'Multi-monitor', true, { description: 'Show the pill on every monitor or only the primary one', keywords: 'island multiMonitor multi-monitor' }),
    ]),
    card('Position & motion', [
      select('island.position', 'Pill position', 'top-center', [{ value: 'top-center', label: 'Top center' }, { value: 'top-left', label: 'Top left' }, { value: 'top-right', label: 'Top right' }], { description: 'Where the floating pill sits on screen', keywords: 'island position pill position' }),
      select('island.scrollAction', 'Scroll action', 'face', [{ value: 'none', label: 'None' }, { value: 'face', label: 'Face' }, { value: 'sections', label: 'Sections' }], { description: 'What scrolling over the pill does', keywords: 'island scrollAction scroll action' }),
      select('island.animation', 'Show/hide animation', 'slide', [{ value: 'slide', label: 'Slide' }, { value: 'fade', label: 'Fade' }, { value: 'scale', label: 'Scale' }], { description: 'How the pill enters and leaves', keywords: 'island animation show/hide animation' }),
    ]),
  ]),
  section('modules', 'Pill Modules & Live Activities', 'timer', 'Which live activities and indicators the pill shows.', [
    card('Layout', [
      slider('modules.maxVisible', 'Max visible modules', 4, 1, 8, { description: 'How many indicator modules fit before overflow', step: 1, keywords: 'modules maxVisible max visible modules' }),
      select('modules.order', 'Module order', 'default', [{ value: 'default', label: 'Default' }, { value: 'priority', label: 'Priority' }, { value: 'custom', label: 'Custom' }], { description: 'Ordering strategy of the indicator modules', keywords: 'modules order module order' }),
      select('modules.emptyStyle', 'Empty indicator style', 'hide', [{ value: 'hide', label: 'Hide' }, { value: 'dot', label: 'Dot' }, { value: 'placeholder', label: 'Placeholder' }], { description: 'What to show when no module has anything to display', keywords: 'modules emptyStyle empty indicator style' }),
    ]),
    card('Indicators', [
      toggle('modules.media', 'Media', true, { description: 'Media on or off', keywords: 'modules media media' }),
      toggle('modules.notifications', 'Notifications', true, { description: 'Notifications on or off', keywords: 'modules notifications notifications' }),
      toggle('modules.privacy', 'Privacy', true, { description: 'Privacy on or off', keywords: 'modules privacy privacy' }),
      toggle('modules.bluetooth', 'Bluetooth', true, { description: 'Bluetooth on or off', keywords: 'modules bluetooth bluetooth' }),
      toggle('modules.battery', 'Battery', true, { description: 'Battery on or off', keywords: 'modules battery battery' }),
      toggle('modules.wifi', 'Wifi', true, { description: 'Wifi on or off', keywords: 'modules wifi wifi' }),
      toggle('modules.storage', 'Storage', true, { description: 'Storage on or off', keywords: 'modules storage storage' }),
      toggle('modules.updates', 'Updates', true, { description: 'Updates on or off', keywords: 'modules updates updates' }),
      toggle('modules.transfers', 'Transfers', true, { description: 'Transfers on or off', keywords: 'modules transfers transfers' }),
      toggle('modules.focus', 'Focus', true, { description: 'Focus on or off', keywords: 'modules focus focus' }),
      toggle('modules.clipboard', 'Clipboard', true, { description: 'Clipboard on or off', keywords: 'modules clipboard clipboard' }),
      toggle('modules.calendar', 'Calendar', true, { description: 'Calendar on or off', keywords: 'modules calendar calendar' }),
      toggle('modules.sysmon', 'Sysmon', true, { description: 'Sysmon on or off', keywords: 'modules sysmon sysmon' }),
      toggle('modules.dnd', 'DND', true, { description: 'DND on or off', keywords: 'modules dnd dnd' }),
      toggle('modules.vpn', 'VPN', true, { description: 'VPN on or off', keywords: 'modules vpn vpn' }),
      toggle('modules.microphone', 'Microphone', true, { description: 'Microphone on or off', keywords: 'modules microphone microphone' }),
      toggle('modules.camera', 'Camera', true, { description: 'Camera on or off', keywords: 'modules camera camera' }),
      toggle('modules.downloads', 'Downloads', true, { description: 'Downloads on or off', keywords: 'modules downloads downloads' }),
    ]),
  ]),
  section('table', 'Dropdown Table', 'home', 'The dropdown table: shell, header, navigation, dock, cards and behaviour.', [
    card('Layout', [
      slider('table.columns', 'Columns', 1, 1, 2, { description: 'Cards side by side', step: 1, keywords: 'columns layout grid' }),
      slider('table.gap', 'Card spacing', 9, 4, 24, { description: 'Space between cards', unit: 'px', step: 1, keywords: 'spacing gap between cards' }),
      slider('table.width', 'Table width', 860, 400, 860, { description: 'Width of the table panel', unit: 'px', step: 1, keywords: 'width size panel wide' }),
      select('table.perPage', 'Sections per page', 0, [{ value: 0, label: 'All on one page' }, { value: 2, label: '2 per page' }, { value: 3, label: '3 per page' }, { value: 4, label: '4 per page' }, { value: 5, label: '5 per page' }, { value: 6, label: '6 per page' }], { description: '0 shows every section on one page', keywords: 'pages paging sections per page' }),
      slider('table.rowHeight', 'Row height', 40, 28, 56, { description: 'Height of a settings row in the table', unit: 'px', step: 1, keywords: 'table rowHeight row height' }),
      toggle('table.pager', 'Page dots', true, { description: 'Show page dots when the table is paged', keywords: 'table pager page dots' }),
    ]),
    card('Shell geometry', [
      slider('table.radius', 'Sheet radius', 40, 28, 48, { description: 'Corner radius of the dropdown sheet', unit: 'px', step: 1, keywords: 'radius corners round sheet dropdown shell' }),
      slider('table.padX', 'Sheet side padding', 18, 8, 28, { description: 'Horizontal padding inside the sheet', unit: 'px', step: 1, keywords: 'padding horizontal sides sheet spacing' }),
      slider('table.padT', 'Sheet top padding', 18, 8, 28, { description: 'Padding above the header', unit: 'px', step: 1, keywords: 'padding top sheet spacing' }),
      slider('table.padB', 'Sheet bottom padding', 14, 8, 28, { description: 'Padding below the dock', unit: 'px', step: 1, keywords: 'padding bottom sheet spacing' }),
      slider('table.maxW', 'Sheet max width', 560, 420, 680, { description: 'Widest the dropdown sheet can grow', unit: 'px', step: 10, keywords: 'max width size sheet wide' }),
      slider('table.offsetY', 'Sheet vertical offset', 0, 0, 40, { description: 'Gap between the pill and the sheet', unit: 'px', step: 1, keywords: 'offset vertical gap pill position' }),
      slider('table.offsetX', 'Sheet horizontal offset', 0, -80, 80, { description: 'Shifts the sheet left or right', unit: 'px', step: 1, keywords: 'offset horizontal shift position move' }),
    ]),
    card('Shell style', [
      slider('table.borderA', 'Sheet border alpha', 9, 0, 40, { description: 'Opacity of the sheet border', unit: '%', step: 1, keywords: 'border alpha opacity outline sheet' }),
      slider('table.shadow', 'Sheet shadow', 100, 0, 100, { description: 'Drop shadow and inner highlight strength', unit: '%', step: 1, keywords: 'shadow drop highlight depth sheet' }),
      slider('table.tint', 'Surface tint', 0, 0, 100, { description: 'White lift over the sheet gradient', unit: '%', step: 1, keywords: 'tint surface lift white gradient' }),
      slider('table.accentEdge', 'Accent border', 0, 0, 100, { description: 'Mixes the accent colour into the sheet border', unit: '%', step: 1, keywords: 'accent border edge colour outline' }),
    ]),
    card('Header', [
      slider('table.headerH', 'Header height', 36, 28, 48, { description: 'Minimum height of the header row', unit: 'px', step: 1, keywords: 'header height row top' }),
      slider('table.titleSize', 'Header title size', 17, 12, 20, { description: 'Font size of the header title', unit: 'px', step: 1, keywords: 'title font size header text' }),
      slider('table.titleWeight', 'Header title weight', 650, 500, 800, { description: 'Font weight of the header title', step: 50, keywords: 'title weight font bold header' }),
      toggle('table.headerTitle', 'Header title', true, { description: 'Show the title in the dropdown header (hidden visually only when off)', keywords: 'header title heading text show' }),
      toggle('table.headerDot', 'Header dot', true, { description: 'Show the accent dot before the header title', keywords: 'header dot accent indicator' }),
      select('table.headerStatus', 'Header status', 'full', [{ value: 'full', label: 'Clock + battery' }, { value: 'time', label: 'Clock only' }, { value: 'battery', label: 'Battery only' }, { value: 'off', label: 'Hidden' }], { description: 'What the header status cluster shows', keywords: 'header status clock time battery icons' }),
      toggle('table.headerGear', 'Settings gear', true, { description: 'Show the settings gear in the header', keywords: 'header gear settings button' }),
      select('table.gearSide', 'Gear position', 'right', [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }], { description: 'Place the gear after the header actions (right) or before the title (left)', keywords: 'gear side position left right header' }),
      toggle('table.headerCustomize', 'Customize button', true, { description: 'Show the Customize button in the header', keywords: 'header customize edit button' }),
      toggle('table.headerCollapse', 'Collapse button', true, { description: 'Show the collapse toggle in the header', keywords: 'header collapse fold toggle' }),
      toggle('table.headerClose', 'Close button', true, { description: 'Show the close button in the header', keywords: 'header close dismiss button' }),
      select('table.look.headerAlign', 'Header align', 'left', [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }], { description: 'Choose the header align', keywords: 'table look headerAlign header align' }),
    ]),
    card('Navigation', [
      select('table.navStyle', 'Nav style', 'segmented', [{ value: 'segmented', label: 'Segmented' }, { value: 'underline', label: 'Underline' }, { value: 'minimal', label: 'Minimal' }, { value: 'pills', label: 'Pills' }], { description: 'Visual language of the section tabs', keywords: 'nav style tabs segmented underline minimal pills' }),
      toggle('table.navIcons', 'Nav icons', true, { description: 'Show icons in the section tabs', keywords: 'nav icons tabs symbols' }),
      toggle('table.navLabels', 'Nav labels', true, { description: 'Show labels in the section tabs (labels stay when icons are off)', keywords: 'nav labels tabs text' }),
      toggle('table.navWrap', 'Wrap tabs', false, { description: 'Wrap tabs onto multiple lines instead of horizontal scroll', keywords: 'nav wrap tabs lines scroll' }),
      slider('table.navGap', 'Tab gap', 3, 0, 12, { description: 'Space between tabs', unit: 'px', step: 1, keywords: 'nav gap tabs spacing' }),
      slider('table.navPad', 'Nav padding', 3, 0, 10, { description: 'Padding inside the nav container', unit: 'px', step: 1, keywords: 'nav padding tabs container' }),
      slider('table.navHeight', 'Tab height', 28, 22, 40, { description: 'Height of each tab', unit: 'px', step: 1, keywords: 'nav height tab size' }),
      slider('table.navRadius', 'Tab radius', 14, 4, 20, { description: 'Corner radius of the tabs (14 is a pill at the default height)', unit: 'px', step: 1, keywords: 'nav radius tab corners round pill' }),
      select('table.navActive', 'Active tab tone', 'white', [{ value: 'white', label: 'White' }, { value: 'accent', label: 'Accent' }, { value: 'soft', label: 'Soft' }, { value: 'outline', label: 'Outline' }], { description: 'Tone of the selected tab', keywords: 'nav active tab tone selected' }),
      slider('table.navFont', 'Tab font size', 11.5, 9, 15, { description: 'Font size of the tab labels', unit: 'px', step: 0.5, keywords: 'nav font size tab text' }),
      toggle('table.navKeys', 'Keyboard tabs', true, { description: 'Arrow, Home and End keys move and activate tabs', keywords: 'nav keys keyboard arrows home end accessibility' }),
      toggle('table.navAutoscroll', 'Keep active tab visible', false, { description: 'Scroll the active tab into view', keywords: 'nav autoscroll active tab scroll' }),
      slider('table.navMarginT', 'Nav top margin', 14, 0, 24, { description: 'Space above the nav', unit: 'px', step: 1, keywords: 'nav margin top space' }),
      slider('table.navMarginB', 'Nav bottom margin', 12, 0, 24, { description: 'Space below the nav', unit: 'px', step: 1, keywords: 'nav margin bottom space' }),
      slider('table.look.navW', 'Nav width', 112, 72, 160, { description: 'Nav width in px', unit: 'px', step: 1, keywords: 'table look navW nav width' }),
      slider('table.look.navItemH', 'Nav item height', 32, 24, 48, { description: 'Nav item height in px', unit: 'px', step: 1, keywords: 'table look navItemH nav item height' }),
      slider('table.look.navIcon', 'Nav icon size', 16, 12, 22, { description: 'Nav icon size in px', unit: 'px', step: 1, keywords: 'table look navIcon nav icon size' }),
      select('table.look.navSide', 'Nav side', 'left', [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], { description: 'Choose the nav side', keywords: 'table look navSide nav side' }),
    ]),
    card('Dock', [
      toggle('table.dock', 'Show dock', true, { description: 'Show the bottom action dock', keywords: 'dock actions bar show' }),
      select('table.dockPos', 'Dock position', 'bottom', [{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }], { description: 'Under the content (bottom) or under the header (top)', keywords: 'dock position bottom top placement' }),
      toggle('table.dockFocus', 'Focus action', true, { description: 'Show the Focus quick action', keywords: 'dock focus action timer' }),
      toggle('table.dockMute', 'Mute action', true, { description: 'Show the Mute quick action', keywords: 'dock mute action notifications' }),
      toggle('table.dockAlerts', 'Alerts action', true, { description: 'Show the Alerts quick action', keywords: 'dock alerts action notifications' }),
      toggle('table.dockSettings', 'Settings action', true, { description: 'Show the Settings quick action', keywords: 'dock settings action gear' }),
      toggle('table.dockLabels', 'Dock labels', false, { description: 'Text label next to each dock icon', keywords: 'dock labels text icon' }),
      slider('table.dockSize', 'Dock button size', 38, 28, 46, { description: 'Size of each dock button', unit: 'px', step: 1, keywords: 'dock size button icon' }),
      slider('table.dockGap', 'Dock gap', 4, 0, 10, { description: 'Space between dock buttons', unit: 'px', step: 1, keywords: 'dock gap spacing buttons' }),
      slider('table.dockPad', 'Dock padding', 5, 0, 10, { description: 'Padding inside the dock container', unit: 'px', step: 1, keywords: 'dock padding container' }),
      slider('table.dockRadius', 'Dock radius', 25, 8, 30, { description: 'Corner radius of the dock (25 is a pill at the default height)', unit: 'px', step: 1, keywords: 'dock radius corners round pill' }),
      select('table.dockActive', 'Active dock tone', 'white', [{ value: 'white', label: 'White' }, { value: 'accent', label: 'Accent' }, { value: 'soft', label: 'Soft' }], { description: 'Tone of an active or pressed dock button', keywords: 'dock active tone pressed button' }),
      toggle('table.dockBorder', 'Dock border', true, { description: 'Show the dock container border', keywords: 'dock border outline container' }),
      toggle('table.dockShadow', 'Dock highlight', true, { description: 'Show the dock container inset highlight', keywords: 'dock shadow highlight inset' }),
      toggle('table.dockTooltips', 'Dock tooltips', true, { description: 'Native title tooltips on dock buttons', keywords: 'dock tooltips title hints' }),
    ]),
    card('Behaviour', [
      text('table.lastSection', 'Last section', '', { description: 'Section id the rail stayed on last time (empty = first section)', keywords: 'table lastSection last section' }),
      toggle('table.keepOpen', 'Keep table open', false, { description: 'Keep the dropdown open while the settings window is in use', keywords: 'table keepOpen keep table open' }),
      slider('table.scrollMax', 'Content max height', 336, 200, 520, { description: 'Tallest the section content grows before it scrolls', unit: 'px', step: 4, keywords: 'content scroll max height section' }),
      toggle('table.sectionAnim', 'Section animation', true, { description: 'Animate sections when they enter', keywords: 'section animation enter motion' }),
      slider('table.animSpeed', 'Animation speed', 100, 60, 160, { description: 'Scales the motion durations inside the sheet', unit: '%', step: 5, keywords: 'animation speed motion duration scale' }),
      select('table.openAnim', 'Section entry style', 'slide', [{ value: 'slide', label: 'Slide' }, { value: 'scale', label: 'Scale' }, { value: 'fade', label: 'Fade' }, { value: 'none', label: 'None' }], { description: 'How sections appear: slide is the current rise-in', keywords: 'open animation entry slide scale fade none' }),
      toggle('table.closeOutside', 'Close on outside click', true, { description: 'Clicking outside the dropdown closes it', keywords: 'close outside click dismiss' }),
      toggle('table.closeEscape', 'Close on Escape', true, { description: 'Pressing Escape closes the dropdown', keywords: 'close escape key dismiss' }),
      toggle('table.closeOnPill', 'Close on pill click', true, { description: 'Clicking the pill again closes the dropdown', keywords: 'close pill click toggle dismiss' }),
      toggle('table.rememberSection', 'Remember section', true, { description: 'Reopen on the last-used section', keywords: 'remember section last used reopen' }),
      toggle('table.scrollKeep', 'Keep scroll position', true, { description: 'Keep the scroll position when switching sections', keywords: 'scroll keep position sections' }),
    ]),
    card('Edit layout', [
      slider('table.edit.columns', 'Columns', 0, 0, 3, { description: 'Columns', step: 1, keywords: 'table edit columns columns' }),
      slider('table.edit.cardMin', 'Card min', 0, 0, 320, { description: 'Card min in px', unit: 'px', step: 1, keywords: 'table edit cardMin card min' }),
      select('table.edit.density', 'Density', 'comfy', [{ value: 'comfy', label: 'Comfy' }, { value: 'compact', label: 'Compact' }], { description: 'Choose the density', keywords: 'table edit density density' }),
      select('table.edit.layout', 'Layout', 'grid', [{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }], { description: 'Choose the layout', keywords: 'table edit layout layout' }),
      slider('table.edit.maxHeight', 'Max height', 340, 200, 520, { description: 'Max height in px', unit: 'px', step: 1, keywords: 'table edit maxHeight max height' }),
    ]),
    card('Cards', [
      toggle('table.edit.preview', 'Preview', true, { description: 'Preview on or off', keywords: 'table edit preview preview' }),
      toggle('table.edit.grip', 'Grip', true, { description: 'Grip on or off', keywords: 'table edit grip grip' }),
      toggle('table.edit.removeBadge', 'Remove badge', true, { description: 'Remove badge on or off', keywords: 'table edit removeBadge remove badge' }),
      toggle('table.edit.stateChip', 'State chip', true, { description: 'State chip on or off', keywords: 'table edit stateChip state chip' }),
      toggle('table.edit.dragHandleOnly', 'Drag handle only', false, { description: 'Drag handle only on or off', keywords: 'table edit dragHandleOnly drag handle only' }),
      select('table.edit.confirm', 'Confirm', 'keep', [{ value: 'keep', label: 'Keep' }, { value: 'revert', label: 'Revert' }], { description: 'Choose the confirm', keywords: 'table edit confirm confirm' }),
      toggle('table.edit.animate', 'Animate', true, { description: 'Animate on or off', keywords: 'table edit animate animate' }),
      toggle('table.edit.zebra', 'Zebra', false, { description: 'Zebra on or off', keywords: 'table edit zebra zebra' }),
      toggle('table.edit.stickyBar', 'Sticky bar', false, { description: 'Sticky bar on or off', keywords: 'table edit stickyBar sticky bar' }),
    ]),
    card('Paging', [
      select('table.edit.pagerStyle', 'Pager style', 'dots', [{ value: 'dots', label: 'Dots' }, { value: 'numbers', label: 'Numbers' }, { value: 'labels', label: 'Labels' }], { description: 'Choose the pager style', keywords: 'table edit pagerStyle pager style' }),
      select('table.edit.pagerPos', 'Pager position', 'top', [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'both', label: 'Both' }], { description: 'Choose the pager position', keywords: 'table edit pagerPos pager position' }),
      toggle('table.edit.pageWrap', 'Page wrap', false, { description: 'Page wrap on or off', keywords: 'table edit pageWrap page wrap' }),
      toggle('table.edit.rememberPage', 'Remember page', false, { description: 'Remember page on or off', keywords: 'table edit rememberPage remember page' }),
      slider('table.edit.pageSize', 'Page size', 0, 0, 6, { description: 'Page size', step: 1, keywords: 'table edit pageSize page size' }),
      toggle('table.edit.wheelPage', 'Wheel page', false, { description: 'Wheel page on or off', keywords: 'table edit wheelPage wheel page' }),
    ]),
    card('Presets', [
      select('table.edit.layoutSort', 'Layout sort', 'saved', [{ value: 'saved', label: 'Saved' }, { value: 'name', label: 'Name' }, { value: 'recent', label: 'Recent' }], { description: 'Choose the layout sort', keywords: 'table edit layoutSort layout sort' }),
      toggle('table.edit.layoutMeta', 'Layout meta', false, { description: 'Layout meta on or off', keywords: 'table edit layoutMeta layout meta' }),
      text('table.edit.defaultLayout', 'Default layout', '', { description: 'Default layout', keywords: 'table edit defaultLayout default layout' }),
      toggle('table.edit.autoApply', 'Auto apply', false, { description: 'Auto apply on or off', keywords: 'table edit autoApply auto apply' }),
    ]),
    card('Card style', [
      slider('table.look.radius', 'Radius', 22, 10, 30, { description: 'Radius in px', unit: 'px', step: 1, keywords: 'table look radius radius' }),
      slider('table.look.padX', 'Horizontal padding', 16, 8, 32, { description: 'Horizontal padding in px', unit: 'px', step: 1, keywords: 'table look padX horizontal padding' }),
      slider('table.look.padY', 'Vertical padding', 14, 6, 28, { description: 'Vertical padding in px', unit: 'px', step: 1, keywords: 'table look padY vertical padding' }),
      slider('table.look.cardRadius', 'Card radius', 14, 8, 24, { description: 'Card radius in px', unit: 'px', step: 1, keywords: 'table look cardRadius card radius' }),
      slider('table.look.cardPad', 'Card padding', 10, 6, 20, { description: 'Card padding in px', unit: 'px', step: 1, keywords: 'table look cardPad card padding' }),
      slider('table.look.cardGap', 'Card gap', 9, 4, 24, { description: 'Card gap in px', unit: 'px', step: 1, keywords: 'table look cardGap card gap' }),
      slider('table.look.rowGap', 'Row gap', 6, 2, 16, { description: 'Row gap', step: 1, keywords: 'table look rowGap row gap' }),
      slider('table.look.mediaArt', 'Media art size', 40, 28, 64, { description: 'Media art size in px', unit: 'px', step: 1, keywords: 'table look mediaArt media art size' }),
      slider('table.look.tileMin', 'Tile min', 210, 140, 280, { description: 'Tile min in px', unit: 'px', step: 1, keywords: 'table look tileMin tile min' }),
      slider('table.look.kvKeyW', 'Key column width', 92, 60, 140, { description: 'Key column width in px', unit: 'px', step: 1, keywords: 'table look kvKeyW key column width' }),
    ]),
    card('Type', [
      slider('table.look.headerTitle', 'Header title size', 15, 12, 22, { description: 'Header title size in px', unit: 'px', step: 1, keywords: 'table look headerTitle header title size' }),
      slider('table.look.headerSub', 'Header subtitle size', 11, 9, 14, { description: 'Header subtitle size in px', unit: 'px', step: 1, keywords: 'table look headerSub header subtitle size' }),
      slider('table.look.navLabel', 'Nav label size', 11, 9, 14, { description: 'Nav label size in px', unit: 'px', step: 1, keywords: 'table look navLabel nav label size' }),
      slider('table.look.sectionTitle', 'Section title', 20, 14, 26, { description: 'Section title in px', unit: 'px', step: 1, keywords: 'table look sectionTitle section title' }),
      slider('table.look.kickerSize', 'Kicker size', 9.5, 8, 13, { description: 'Kicker size in px', unit: 'px', step: 0.5, keywords: 'table look kickerSize kicker size' }),
      slider('table.look.bodySize', 'Body size', 13, 10, 15, { description: 'Body size in px', unit: 'px', step: 1, keywords: 'table look bodySize body size' }),
      slider('table.look.dimOpacity', 'Dim opacity', 56, 30, 80, { description: 'Dim opacity in %', unit: '%', step: 1, keywords: 'table look dimOpacity dim opacity' }),
      slider('table.look.emptySize', 'Empty size', 13, 11, 16, { description: 'Empty size in px', unit: 'px', step: 1, keywords: 'table look emptySize empty size' }),
      slider('table.look.heroTitle', 'Hero title', 20, 16, 30, { description: 'Hero title in px', unit: 'px', step: 1, keywords: 'table look heroTitle hero title' }),
      slider('table.look.heroSub', 'Hero sub', 13, 10, 15, { description: 'Hero sub in px', unit: 'px', step: 1, keywords: 'table look heroSub hero sub' }),
    ]),
    card('Indicators', [
      slider('table.look.chipH', 'Chip height', 20, 16, 32, { description: 'Chip height in px', unit: 'px', step: 1, keywords: 'table look chipH chip height' }),
      slider('table.look.chipRadius', 'Chip radius', 9, 4, 16, { description: 'Chip radius in px', unit: 'px', step: 1, keywords: 'table look chipRadius chip radius' }),
      slider('table.look.meterH', 'Meter height', 4, 3, 10, { description: 'Meter height in px', unit: 'px', step: 1, keywords: 'table look meterH meter height' }),
      slider('table.look.dotSize', 'Dot size', 6, 4, 12, { description: 'Dot size in px', unit: 'px', step: 1, keywords: 'table look dotSize dot size' }),
      slider('table.look.dotGap', 'Dot gap', 4, 2, 10, { description: 'Dot gap in px', unit: 'px', step: 1, keywords: 'table look dotGap dot gap' }),
    ]),
    card('Scroll', [
      slider('table.look.scrollW', 'Scrollbar width', 8, 2, 14, { description: 'Scrollbar width in px', unit: 'px', step: 1, keywords: 'table look scrollW scrollbar width' }),
      slider('table.look.scrollOpacity', 'Scroll opacity', 100, 0, 100, { description: 'Scroll opacity in %', unit: '%', step: 1, keywords: 'table look scrollOpacity scroll opacity' }),
      slider('table.look.maxH', 'Max height', 560, 300, 720, { description: 'Max height in px', unit: 'px', step: 1, keywords: 'table look maxH max height' }),
    ]),
    card('Backdrop', [
      slider('table.look.backdropBlur', 'Backdrop blur', 12, 0, 30, { description: 'Backdrop blur', step: 1, keywords: 'table look backdropBlur backdrop blur' }),
      slider('table.look.backdropOpacity', 'Backdrop opacity', 100, 40, 100, { description: 'Backdrop opacity in %', unit: '%', step: 1, keywords: 'table look backdropOpacity backdrop opacity' }),
    ]),
    card('Borders & shadow', [
      slider('table.look.borderW', 'Border width', 1, 0, 3, { description: 'Border width in px', unit: 'px', step: 1, keywords: 'table look borderW border width' }),
      slider('table.look.borderOpacity', 'Border opacity', 100, 0, 100, { description: 'Border opacity in %', unit: '%', step: 1, keywords: 'table look borderOpacity border opacity' }),
      slider('table.look.shadowBlur', 'Shadow blur', 30, 0, 60, { description: 'Shadow blur in px', unit: 'px', step: 1, keywords: 'table look shadowBlur shadow blur' }),
      slider('table.look.shadowOpacity', 'Shadow opacity', 100, 0, 100, { description: 'Shadow opacity in %', unit: '%', step: 1, keywords: 'table look shadowOpacity shadow opacity' }),
    ]),
    card('Motion', [
      slider('table.look.openDur', 'Open duration', 240, 80, 600, { description: 'Open duration in ms', unit: 'ms', step: 1, keywords: 'table look openDur open duration' }),
      slider('table.look.closeDur', 'Close duration', 200, 80, 600, { description: 'Close duration in ms', unit: 'ms', step: 1, keywords: 'table look closeDur close duration' }),
      slider('table.look.stagger', 'Stagger', 0, 0, 40, { description: 'Stagger in ms', unit: 'ms', step: 1, keywords: 'table look stagger stagger' }),
      slider('table.look.pressScale', 'Press scale', 94, 85, 100, { description: 'Press scale', step: 1, keywords: 'table look pressScale press scale' }),
      slider('table.look.hoverAlpha', 'Hover alpha', 8, 0, 100, { description: 'Hover alpha in %', unit: '%', step: 1, keywords: 'table look hoverAlpha hover alpha' }),
    ]),
    card('Card behaviour', [
      toggle('table.look.blurBg', 'Blur background', true, { description: 'Blur background on or off', keywords: 'table look blurBg blur background' }),
      toggle('table.look.rememberScroll', 'Remember scroll', true, { description: 'Remember scroll on or off', keywords: 'table look rememberScroll remember scroll' }),
      toggle('table.look.escClose', 'Close on Escape', true, { description: 'Close on Escape on or off', keywords: 'table look escClose close on escape' }),
      toggle('table.look.outsideClose', 'Close on outside click', true, { description: 'Close on outside click on or off', keywords: 'table look outsideClose close on outside click' }),
      toggle('table.look.hoverOpen', 'Open on hover', false, { description: 'Open on hover on or off', keywords: 'table look hoverOpen open on hover' }),
      toggle('table.look.focusTrap', 'Focus trap', true, { description: 'Focus trap on or off', keywords: 'table look focusTrap focus trap' }),
      toggle('table.look.showKicker', 'Show kicker', true, { description: 'Show kicker on or off', keywords: 'table look showKicker show kicker' }),
      toggle('table.look.showMeta', 'Show meta', true, { description: 'Show meta on or off', keywords: 'table look showMeta show meta' }),
      toggle('table.look.compactRows', 'Compact rows', false, { description: 'Compact rows on or off', keywords: 'table look compactRows compact rows' }),
      toggle('table.look.zebra', 'Zebra', false, { description: 'Zebra on or off', keywords: 'table look zebra zebra' }),
      toggle('table.look.dividers', 'Dividers', true, { description: 'Dividers on or off', keywords: 'table look dividers dividers' }),
      toggle('table.look.accentRail', 'Accent rail', true, { description: 'Accent rail on or off', keywords: 'table look accentRail accent rail' }),
    ]),
  ]),
  section('dock', 'Dock & Shortcuts', 'timer', 'Bottom dock items and global keyboard shortcuts.', [
    card('Geometry', [
      slider('dock.height', 'Height', 36, 28, 56, { description: 'Height in px', unit: 'px', step: 1, keywords: 'dock height height' }),
      slider('dock.icon', 'Icon size', 16, 12, 26, { description: 'Icon size in px', unit: 'px', step: 1, keywords: 'dock icon icon size' }),
      slider('dock.gap', 'Gap', 6, 2, 16, { description: 'Gap in px', unit: 'px', step: 1, keywords: 'dock gap gap' }),
      slider('dock.radius', 'Radius', 12, 8, 22, { description: 'Radius in px', unit: 'px', step: 1, keywords: 'dock radius radius' }),
      slider('dock.opacity', 'Opacity', 100, 40, 100, { description: 'Opacity in %', unit: '%', step: 1, keywords: 'dock opacity opacity' }),
    ]),
    card('Interaction', [
      slider('dock.hoverScale', 'Hover scale', 110, 100, 130, { description: 'Hover scale', step: 1, keywords: 'dock hoverScale hover scale' }),
      slider('dock.activeScale', 'Active scale', 105, 100, 125, { description: 'Active scale', step: 1, keywords: 'dock activeScale active scale' }),
      slider('dock.doubleTapWindow', 'Double tap window', 300, 150, 500, { description: 'Double tap window in ms', unit: 'ms', step: 1, keywords: 'dock doubleTapWindow double tap window' }),
      toggle('dock.magnet', 'Magnet', true, { description: 'Magnet on or off', keywords: 'dock magnet magnet' }),
      toggle('dock.keyRepeatGuard', 'Key repeat guard', true, { description: 'Key repeat guard on or off', keywords: 'dock keyRepeatGuard key repeat guard' }),
    ]),
    card('Visibility', [
      toggle('dock.labels', 'Labels', false, { description: 'Labels on or off', keywords: 'dock labels labels' }),
      toggle('dock.shortcutHints', 'Shortcut hints', true, { description: 'Shortcut hints on or off', keywords: 'dock shortcutHints shortcut hints' }),
      toggle('dock.showFocus', 'Show focus', true, { description: 'Show focus on or off', keywords: 'dock showFocus show focus' }),
      toggle('dock.showMute', 'Show mute', true, { description: 'Show mute on or off', keywords: 'dock showMute show mute' }),
      toggle('dock.showSettings', 'Show settings', true, { description: 'Show settings on or off', keywords: 'dock showSettings show settings' }),
      toggle('dock.showTable', 'Show table', true, { description: 'Show table on or off', keywords: 'dock showTable show table' }),
    ]),
    card('Feedback', [
      toggle('dock.globalFeedback', 'Global feedback', true, { description: 'Global feedback on or off', keywords: 'dock globalFeedback global feedback' }),
      toggle('dock.conflictWarn', 'Conflict warn', true, { description: 'Conflict warn on or off', keywords: 'dock conflictWarn conflict warn' }),
    ]),
    card('Placement', [
      select('dock.position', 'Dock position', 'bottom', [{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], { description: 'Edge of the screen the dock sits on', keywords: 'dock position dock position' }),
      select('dock.hintStyle', 'Shortcut hint style', 'keys', [{ value: 'keys', label: 'Keys' }, { value: 'names', label: 'Names' }, { value: 'hidden', label: 'Hidden' }], { description: 'How shortcut hints are drawn on dock items', keywords: 'dock hintStyle shortcut hint style' }),
    ]),
    card('Shortcuts', [
      toggle('shortcuts.enabled', 'Global shortcuts', true, { description: 'Work anywhere on the desktop', keywords: 'shortcuts keys global hotkey enable' }),
      keybind('shortcuts.mute', 'Mute notifications', 'Control+Alt+M', { description: 'Toggle notification mute', keywords: 'mute shortcut key do not disturb' }),
      keybind('shortcuts.table', 'Open the table', 'Control+Alt+I', { description: 'Show or hide the dropdown table', keywords: 'table shortcut key open' }),
      keybind('shortcuts.focus', 'Start/stop focus', 'Control+Alt+F', { description: 'Start or end a 25 min focus session', keywords: 'focus shortcut key timer' }),
    ]),
  ]),
  section('notif', 'Notifications & Media', 'bell', 'Notification banners, history, media controls and quiet hours.', [
    card('Do not disturb', [
      toggle('notifications.dnd', 'Do not disturb', false, { description: 'Mute every notification banner until turned off', keywords: 'notifications dnd do not disturb' }),
    ]),
    card('Quiet hours', [
      toggle('notifications.quiet.enabled', 'Quiet hours', false, { description: 'No notification banners during a daily range - the history still fills', keywords: 'quiet hours silence schedule night do not disturb' }),
      text('notifications.quiet.from', 'Quiet hours start', '22:00', { description: 'Start of the silent range (HH:MM)', keywords: 'quiet hours from start time' }),
      text('notifications.quiet.to', 'Quiet hours end', '08:00', { description: 'End of the silent range (HH:MM)', keywords: 'quiet hours to end time' }),
    ]),
    card('Banners', [
      slider('notifMedia.bannerDur', 'Banner duration', 4.5, 2, 12, { description: 'Seconds a banner stays before it hides', unit: 's', step: 0.5, keywords: 'notifMedia bannerDur banner duration' }),
      slider('notifMedia.bannerWidth', 'Banner width', 360, 280, 480, { description: 'Banner width in px', unit: 'px', step: 1, keywords: 'notifMedia bannerWidth banner width' }),
      slider('notifMedia.bannerRadius', 'Banner radius', 14, 8, 24, { description: 'Banner radius in px', unit: 'px', step: 1, keywords: 'notifMedia bannerRadius banner radius' }),
      slider('notifMedia.bannerOpacity', 'Banner opacity', 100, 40, 100, { description: 'Banner opacity in %', unit: '%', step: 1, keywords: 'notifMedia bannerOpacity banner opacity' }),
      slider('notifMedia.bannerIcon', 'Banner icon', 20, 14, 32, { description: 'Banner icon in px', unit: 'px', step: 1, keywords: 'notifMedia bannerIcon banner icon' }),
      toggle('notifMedia.bannerActions', 'Banner actions', true, { description: 'Banner actions on or off', keywords: 'notifMedia bannerActions banner actions' }),
      toggle('notifMedia.bannerProgress', 'Banner progress', true, { description: 'Banner progress on or off', keywords: 'notifMedia bannerProgress banner progress' }),
      toggle('notifMedia.bannerAccent', 'Banner accent', true, { description: 'Banner accent on or off', keywords: 'notifMedia bannerAccent banner accent' }),
      select('notifMedia.bannerPos', 'Banner position', 'top', [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }], { description: 'Top or bottom of the screen for notification banners', keywords: 'notifMedia bannerPos banner position' }),
    ]),
    card('Stack & history', [
      slider('notifMedia.stack', 'Stack size', 3, 1, 5, { description: 'How many banners may stack at once', step: 1, keywords: 'notifMedia stack stack size' }),
      slider('notifMedia.historyMax', 'History size', 50, 10, 200, { description: 'How many notifications the history keeps', step: 1, keywords: 'notifMedia historyMax history size' }),
      slider('notifMedia.groupWindow', 'Group window', 5, 0, 60, { description: 'Minutes similar notifications are grouped together', unit: 'min', step: 1, keywords: 'notifMedia groupWindow group window' }),
      toggle('notifMedia.groupSimilar', 'Group similar', true, { description: 'Group similar on or off', keywords: 'notifMedia groupSimilar group similar' }),
    ]),
    card('Content', [
      slider('notifMedia.artSize', 'Art size', 40, 28, 64, { description: 'Art size in px', unit: 'px', step: 1, keywords: 'notifMedia artSize art size' }),
      slider('notifMedia.titleSize', 'Title size', 12, 10, 16, { description: 'Title size in px', unit: 'px', step: 1, keywords: 'notifMedia titleSize title size' }),
      toggle('notifMedia.showAppName', 'Show app name', true, { description: 'Show app name on or off', keywords: 'notifMedia showAppName show app name' }),
      toggle('notifMedia.showTime', 'Show time', true, { description: 'Show time on or off', keywords: 'notifMedia showTime show time' }),
      toggle('notifMedia.criticalAlways', 'Critical always', true, { description: 'Critical always on or off', keywords: 'notifMedia criticalAlways critical always' }),
    ]),
    card('Media', [
      toggle('notifMedia.mediaProgress', 'Media progress', true, { description: 'Media progress on or off', keywords: 'notifMedia mediaProgress media progress' }),
      toggle('notifMedia.mediaControls', 'Media controls', true, { description: 'Media controls on or off', keywords: 'notifMedia mediaControls media controls' }),
    ]),
  ]),
  section('system', 'System & Daemons', 'cal', 'Polling, warning thresholds, daemon retries and the calendar file.', [
    card('Monitoring', [
      slider('system.pollInterval', 'Poll interval', 1000, 500, 5000, { description: 'How often system stats are sampled in ms', unit: 'ms', step: 1, keywords: 'system pollInterval poll interval' }),
      slider('system.historyPoints', 'History points', 60, 10, 120, { description: 'How many samples the history chart keeps', step: 1, keywords: 'system historyPoints history points' }),
      slider('system.chartRefresh', 'Chart refresh', 500, 200, 2000, { description: 'Chart refresh in ms', unit: 'ms', step: 1, keywords: 'system chartRefresh chart refresh' }),
      slider('system.processCount', 'Process count', 6, 3, 20, { description: 'How many processes the process list shows', step: 1, keywords: 'system processCount process count' }),
    ]),
    card('Thresholds', [
      slider('system.batteryWarn', 'Battery warn', 20, 5, 50, { description: 'Battery percentage that triggers a warning', unit: '%', step: 1, keywords: 'system batteryWarn battery warn' }),
      slider('system.batteryCrit', 'Battery crit', 5, 1, 15, { description: 'Battery percentage that triggers a critical alert', unit: '%', step: 1, keywords: 'system batteryCrit battery crit' }),
      slider('system.cpuWarn', 'CPU warn', 85, 50, 100, { description: 'CPU load percentage that triggers a warning', unit: '%', step: 1, keywords: 'system cpuWarn cpu warn' }),
      slider('system.memWarn', 'Mem warn', 85, 50, 100, { description: 'Memory usage percentage that triggers a warning', unit: '%', step: 1, keywords: 'system memWarn mem warn' }),
      slider('system.diskWarn', 'Disk warn', 90, 50, 100, { description: 'Disk usage percentage that triggers a warning', unit: '%', step: 1, keywords: 'system diskWarn disk warn' }),
      slider('system.tempWarn', 'Temp warn', 80, 40, 100, { description: 'Temperature that triggers a warning', unit: '°', step: 1, keywords: 'system tempWarn temp warn' }),
    ]),
    card('Updates & daemon', [
      slider('system.updateCheck', 'Update check', 24, 1, 168, { description: 'Update check in h', unit: 'h', step: 1, keywords: 'system updateCheck update check' }),
      slider('system.daemonRetries', 'Daemon retries', 2, 0, 5, { description: 'How often a failed daemon call is retried', step: 1, keywords: 'system daemonRetries daemon retries' }),
    ]),
    card('Display', [
      toggle('system.showKernel', 'Show kernel', true, { description: 'Show kernel on or off', keywords: 'system showKernel show kernel' }),
      toggle('system.showUptime', 'Show uptime', true, { description: 'Show uptime on or off', keywords: 'system showUptime show uptime' }),
      toggle('system.showLoad', 'Show load', false, { description: 'Show load on or off', keywords: 'system showLoad show load' }),
      toggle('system.showTemp', 'Show temp', true, { description: 'Show temp on or off', keywords: 'system showTemp show temp' }),
      toggle('system.showSwap', 'Show swap', true, { description: 'Show swap on or off', keywords: 'system showSwap show swap' }),
      toggle('system.showNetSpeed', 'Show net speed', true, { description: 'Show net speed on or off', keywords: 'system showNetSpeed show net speed' }),
      select('system.tempUnit', 'Temperature unit', 'C', [{ value: 'C', label: 'Celsius' }, { value: 'F', label: 'Fahrenheit' }], { description: 'Celsius or Fahrenheit for temperature readings', keywords: 'system tempUnit temperature unit' }),
      select('system.netUnit', 'Network unit', 'auto', [{ value: 'auto', label: 'Auto' }, { value: 'B', label: 'Bytes' }, { value: 'kB', label: 'Kilobytes' }, { value: 'MB', label: 'Megabytes' }], { description: 'Unit used for network speed (auto adapts)', keywords: 'system netUnit network unit' }),
    ], [
      composite('system.display', 'System details shown', [
        { value: 'default', label: 'Default', sets: { 'system.showKernel': true, 'system.showUptime': true, 'system.showLoad': false, 'system.showTemp': true, 'system.showSwap': true, 'system.showNetSpeed': true } },
        { value: 'full', label: 'Full', sets: { 'system.showKernel': true, 'system.showUptime': true, 'system.showLoad': true, 'system.showTemp': true, 'system.showSwap': true, 'system.showNetSpeed': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'system.showKernel': false, 'system.showUptime': true, 'system.showLoad': false, 'system.showTemp': false, 'system.showSwap': false, 'system.showNetSpeed': false } },
      ], { leaves: ['system.showKernel', 'system.showUptime', 'system.showLoad', 'system.showTemp', 'system.showSwap', 'system.showNetSpeed'], description: 'Sets which system detail rows are shown (kernel, uptime, load, temp, swap, net speed).', keywords: 'system display details kernel uptime load temp swap net speed preset' }),
    ]),
    card('Calendar', [
      text('calendar.icsPath', 'Calendar file (.ics)', '', { description: 'Local .ics file for the agenda card (empty = not configured)', keywords: 'calendar agenda ics file path' }),
    ]),
  ]),
  section('motion', 'Animations & Performance', 'timer', 'Animation speed, springs, durations and performance switches.', [
    card('Speed', [
      slider('motion.speedScale', 'Speed scale', 100, 50, 200, { description: 'Global multiplier applied to every animation duration', step: 1, keywords: 'motion speedScale speed scale' }),
      slider('motion.springStrength', 'Spring strength', 50, 0, 100, { description: 'Stiffness of spring-based motion', unit: '%', step: 1, keywords: 'motion springStrength spring strength' }),
    ]),
    card('Timing', [
      slider('motion.pillMorph', 'Pill morph', 340, 100, 700, { description: 'Duration of the pill morph animation', unit: 'ms', step: 1, keywords: 'motion pillMorph pill morph' }),
      slider('motion.panelOpen', 'Panel open duration', 240, 80, 600, { description: 'Dropdown open animation duration', unit: 'ms', step: 1, keywords: 'motion panelOpen panel open duration' }),
      slider('motion.panelClose', 'Panel close duration', 200, 80, 600, { description: 'Dropdown close animation duration', unit: 'ms', step: 1, keywords: 'motion panelClose panel close duration' }),
      slider('motion.bannerIn', 'Banner entry duration', 260, 100, 600, { description: 'Banner entry animation duration', unit: 'ms', step: 1, keywords: 'motion bannerIn banner entry duration' }),
      slider('motion.bannerOut', 'Banner exit duration', 220, 100, 600, { description: 'Banner exit animation duration', unit: 'ms', step: 1, keywords: 'motion bannerOut banner exit duration' }),
      slider('motion.hover', 'Hover duration', 140, 40, 300, { description: 'Duration of hover transitions', unit: 'ms', step: 1, keywords: 'motion hover hover duration' }),
      slider('motion.press', 'Press duration', 90, 40, 200, { description: 'Duration of press transitions', unit: 'ms', step: 1, keywords: 'motion press press duration' }),
      slider('motion.stagger', 'Stagger', 0, 0, 60, { description: 'Delay between staggered items', unit: 'ms', step: 1, keywords: 'motion stagger stagger' }),
    ]),
    card('Style', [
      select('motion.fpsCap', 'Frame-rate cap', '60', [{ value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }, { value: '120', label: '120 fps' }, { value: 'unlimited', label: 'Unlimited' }], { description: 'Upper limit for animations', keywords: 'motion fpsCap frame-rate cap' }),
      select('motion.entry', 'Entry animation', 'spring', [{ value: 'fade', label: 'Fade' }, { value: 'slide', label: 'Slide' }, { value: 'scale', label: 'Scale' }, { value: 'spring', label: 'Spring' }], { description: 'Animation used when the pill enters', keywords: 'motion entry entry animation' }),
      select('motion.easing', 'Easing curve', 'smooth', [{ value: 'smooth', label: 'Smooth' }, { value: 'snappy', label: 'Snappy' }, { value: 'spring', label: 'Spring' }, { value: 'linear', label: 'Linear' }], { description: 'Default easing used across the UI', keywords: 'motion easing easing curve' }),
    ]),
    card('Effects', [
      toggle('motion.disableBlur', 'Disable blur', false, { description: 'Disable blur on or off', keywords: 'motion disableBlur disable blur' }),
      toggle('motion.disableShadows', 'Disable shadows', false, { description: 'Disable shadows on or off', keywords: 'motion disableShadows disable shadows' }),
      toggle('motion.disableGlow', 'Disable glow', false, { description: 'Disable glow on or off', keywords: 'motion disableGlow disable glow' }),
    ]),
    card('Behaviour', [
      toggle('motion.respectReducedMotion', 'Respect reduced motion', true, { description: 'Follow the OS reduced-motion preference', keywords: 'motion respectReducedMotion respect reduced motion' }),
      toggle('motion.followSystemMotion', 'Follow system motion', true, { description: 'Follow system motion on or off', keywords: 'motion followSystemMotion follow system motion' }),
      toggle('motion.lowPower', 'Low power', false, { description: 'Low power on or off', keywords: 'motion lowPower low power' }),
      toggle('motion.animationDebug', 'Animation debug', false, { description: 'Animation debug on or off', keywords: 'motion animationDebug animation debug' }),
    ]),
    card('Clock & date', [
      toggle('general.h12', '12-hour clock', false, { description: 'Show 10:24 PM instead of 22:24', keywords: '12-hour clock time format h12' }),
      toggle('general.longDate', 'Long date', false, { description: 'Monday, June 15 instead of Mon, Jun 15', keywords: 'long date weekday month' }),
    ]),
  ]),
  section('a11y', 'Accessibility', 'sliders', 'Focus rings, text size, contrast and assistive options.', [
    card('Focus', [
      slider('a11y.focusRing', 'Focus ring', 2, 1, 5, { description: 'Focus ring in px', unit: 'px', step: 1, keywords: 'a11y focusRing focus ring' }),
      slider('a11y.focusOffset', 'Focus offset', 2, 0, 6, { description: 'Focus offset in px', unit: 'px', step: 1, keywords: 'a11y focusOffset focus offset' }),
      color('a11y.focusColor', 'Focus colour', 'accent', { description: 'Colour of the keyboard focus ring', options: [{ value: 'accent', label: 'Accent' }, { value: '#00D100', label: 'Neon green' }, { value: '#38BDF8', label: 'Sky' }, { value: '#F59E0B', label: 'Amber' }], keywords: 'a11y focusColor focus colour' }),
    ]),
    card('Text & size', [
      slider('a11y.textScale', 'Text scale', 100, 80, 160, { description: 'Text scale in %', unit: '%', step: 1, keywords: 'a11y textScale text scale' }),
      slider('a11y.letterSpacing', 'Letter spacing', 0, 0, 2, { description: 'Letter spacing in px', unit: 'px', step: 0.1, keywords: 'a11y letterSpacing letter spacing' }),
      slider('a11y.lineHeight', 'Line height', 130, 100, 200, { description: 'Line height in %', unit: '%', step: 1, keywords: 'a11y lineHeight line height' }),
      slider('a11y.minTarget', 'Min target', 24, 16, 48, { description: 'Min target in px', unit: 'px', step: 1, keywords: 'a11y minTarget min target' }),
      slider('a11y.cursorSize', 'Cursor size', 100, 100, 200, { description: 'Cursor size in %', unit: '%', step: 1, keywords: 'a11y cursorSize cursor size' }),
      toggle('a11y.underlineLinks', 'Underline links', false, { description: 'Underline links on or off', keywords: 'a11y underlineLinks underline links' }),
      toggle('a11y.boldText', 'Bold text', false, { description: 'Bold text on or off', keywords: 'a11y boldText bold text' }),
      select('a11y.cursorStyle', 'Cursor style', 'normal', [{ value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }, { value: 'high-contrast', label: 'High contrast' }], { description: 'Cursor visibility preset', keywords: 'a11y cursorStyle cursor style' }),
    ]),
    card('Contrast & colour', [
      slider('a11y.contrast', 'Contrast', 50, 0, 100, { description: 'Contrast in %', unit: '%', step: 1, keywords: 'a11y contrast contrast' }),
      toggle('a11y.reduceTransparency', 'Reduce transparency', false, { description: 'Reduce transparency on or off', keywords: 'a11y reduceTransparency reduce transparency' }),
      toggle('a11y.forceHighContrast', 'Force high contrast', false, { description: 'Force high contrast on or off', keywords: 'a11y forceHighContrast force high contrast' }),
      toggle('a11y.colorBlindSafe', 'Color blind safe', false, { description: 'Color blind safe on or off', keywords: 'a11y colorBlindSafe color blind safe' }),
    ]),
    card('Behaviour', [
      toggle('a11y.bigTargets', 'Big targets', false, { description: 'Big targets on or off', keywords: 'a11y bigTargets big targets' }),
      toggle('a11y.keyboardHints', 'Keyboard hints', false, { description: 'Keyboard hints on or off', keywords: 'a11y keyboardHints keyboard hints' }),
      toggle('a11y.verboseLabels', 'Verbose labels', false, { description: 'Verbose labels on or off', keywords: 'a11y verboseLabels verbose labels' }),
      toggle('a11y.skipAnimationOnKeys', 'Skip animation on keys', false, { description: 'Skip animation on keys on or off', keywords: 'a11y skipAnimationOnKeys skip animation on keys' }),
      select('a11y.ariaLive', 'ARIA live mode', 'polite', [{ value: 'off', label: 'Off' }, { value: 'polite', label: 'Polite' }, { value: 'assertive', label: 'Assertive' }], { description: 'How aggressively screen readers announce changes', keywords: 'a11y ariaLive aria live mode' }),
    ]),
    card('Motion & contrast', [
      toggle('general.reducedMotion', 'Reduced motion', false, { description: 'Turn off animations and transitions', keywords: 'reduced motion animation accessibility' }),
      toggle('general.highContrast', 'High contrast', false, { description: 'Brighter secondary text and clearer card edges', keywords: 'general highContrast high contrast' }),
    ]),
  ]),
  section('advanced', 'Advanced, Backup & About', 'sliders', 'Backups, developer switches, privacy, updates and about.', [
    card('Backup & files', [
      slider('advanced.backupCount', 'Backup count', 5, 1, 20, { description: 'Backup count', step: 1, keywords: 'advanced backupCount backup count' }),
      slider('advanced.watchInterval', 'Watch interval', 5, 0, 60, { description: 'Watch interval', step: 1, keywords: 'advanced watchInterval watch interval' }),
      toggle('advanced.configWatch', 'Config watch', true, { description: 'Config watch on or off', keywords: 'advanced configWatch config watch' }),
      toggle('advanced.autoBackup', 'Auto backup', false, { description: 'Auto backup on or off', keywords: 'advanced autoBackup auto backup' }),
      toggle('advanced.importMerge', 'Import merge', false, { description: 'Import merge on or off', keywords: 'advanced importMerge import merge' }),
    ]),
    card('Developer', [
      slider('advanced.ipcTimeout', 'IPC timeout', 5000, 1000, 10000, { description: 'IPC timeout in ms', unit: 'ms', step: 1, keywords: 'advanced ipcTimeout ipc timeout' }),
      toggle('advanced.debugOverlay', 'Debug overlay', false, { description: 'Debug overlay on or off', keywords: 'advanced debugOverlay debug overlay' }),
      toggle('advanced.showFps', 'Show FPS', false, { description: 'Show FPS on or off', keywords: 'advanced showFps show fps' }),
      toggle('advanced.showLayoutBounds', 'Show layout bounds', false, { description: 'Show layout bounds on or off', keywords: 'advanced showLayoutBounds show layout bounds' }),
      toggle('advanced.experimentalPill', 'Experimental pill', false, { description: 'Experimental pill on or off', keywords: 'advanced experimentalPill experimental pill' }),
      toggle('advanced.experimentalTable', 'Experimental table', false, { description: 'Experimental table on or off', keywords: 'advanced experimentalTable experimental table' }),
      toggle('advanced.safeMode', 'Safe mode', false, { description: 'Safe mode on or off', keywords: 'advanced safeMode safe mode' }),
      toggle('advanced.devTools', 'Dev tools', false, { description: 'Dev tools on or off', keywords: 'advanced devTools dev tools' }),
      toggle('advanced.ipcTrace', 'IPC trace', false, { description: 'IPC trace on or off', keywords: 'advanced ipcTrace ipc trace' }),
      toggle('advanced.perfMarks', 'Perf marks', false, { description: 'Perf marks on or off', keywords: 'advanced perfMarks perf marks' }),
      select('advanced.logLevel', 'Log level', 'info', [{ value: 'error', label: 'Error' }, { value: 'warn', label: 'Warn' }, { value: 'info', label: 'Info' }, { value: 'debug', label: 'Debug' }], { description: 'Verbosity of the main-process log', keywords: 'advanced logLevel log level' }),
    ]),
    card('Privacy', [
      toggle('advanced.crashReports', 'Crash reports', false, { description: 'Crash reports on or off', keywords: 'advanced crashReports crash reports' }),
      toggle('advanced.telemetry', 'Telemetry', false, { description: 'Telemetry on or off', keywords: 'advanced telemetry telemetry' }),
    ]),
    card('Updates & export', [
      select('advanced.updateChannel', 'Update channel', 'stable', [{ value: 'stable', label: 'Stable' }, { value: 'beta', label: 'Beta' }], { description: 'Stable or beta builds', keywords: 'advanced updateChannel update channel' }),
      select('advanced.exportFormat', 'Export format', 'json', [{ value: 'json', label: 'Json' }, { value: 'minified', label: 'Minified' }], { description: 'Pretty JSON or minified when exporting settings', keywords: 'advanced exportFormat export format' }),
    ]),
  ]),
  section('sections', 'Sections', 'sliders', 'Per-section display options for the dropdown bodies.', [
    card('All sections', [
      select('sections.common.density', 'Section density', 'comfortable', [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }], { description: 'Comfortable or compact spacing in every section body', keywords: 'sections common density' }),
      slider('sections.common.radius', 'Section corner radius', 24, 0, 32, { description: 'Corner radius of cards, blocks and empty states', unit: 'px', step: 1, keywords: 'sections common radius' }),
      slider('sections.common.gap', 'Section spacing', 8, 0, 20, { description: 'Space between rows and blocks inside a section', unit: 'px', step: 1, keywords: 'sections common gap' }),
      slider('sections.common.textScale', 'Section text scale', 100, 85, 130, { description: 'Size of titles and row text in the sections', unit: '%', step: 1, keywords: 'sections common textScale' }),
      toggle('sections.common.showChips', 'Status chips', true, { description: 'Show the small status chips in section rows', keywords: 'sections common showChips' }),
      toggle('sections.common.showTimes', 'Timestamps', true, { description: 'Show relative times on rows that have one', keywords: 'sections common showTimes' }),
      toggle('sections.common.emptyHints', 'Empty-state hints', true, { description: 'Explain what an empty section will show', keywords: 'sections common emptyHints' }),
      toggle('sections.common.stagger', 'Row entrance stagger', true, { description: 'Rows fade in one after another', keywords: 'sections common stagger' }),
      toggle('sections.common.hover', 'Row hover highlight', true, { description: 'Brighten a row under the pointer', keywords: 'sections common hover' }),
      toggle('sections.common.dividers', 'Row dividers', false, { description: 'Separate stacked rows with a hairline', keywords: 'sections common dividers' }),
      select('sections.common.chipStyle', 'Chip style', 'soft', [{ value: 'soft', label: 'Soft' }, { value: 'outline', label: 'Outline' }, { value: 'solid', label: 'Solid' }], { description: 'Surface style of the status chips', keywords: 'sections common chipStyle' }),
      select('sections.common.motion', 'Section motion', 'full', [{ value: 'full', label: 'Full' }, { value: 'subtle', label: 'Subtle' }, { value: 'off', label: 'Off' }], { description: 'How much the section bodies animate', keywords: 'sections common motion' }),
    ], [
      composite('sections.common.densityPreset', 'Section density', [
        { value: 'comfortable', label: 'Comfortable', sets: { 'sections.common.density': 'comfortable', 'sections.common.gap': 8, 'sections.common.textScale': 100, 'sections.common.radius': 24 } },
        { value: 'compact', label: 'Compact', sets: { 'sections.common.density': 'compact', 'sections.common.gap': 4, 'sections.common.textScale': 92, 'sections.common.radius': 16 } },
        { value: 'roomy', label: 'Roomy', sets: { 'sections.common.density': 'comfortable', 'sections.common.gap': 14, 'sections.common.textScale': 108, 'sections.common.radius': 28 } },
      ], { leaves: ['sections.common.density', 'sections.common.gap', 'sections.common.textScale', 'sections.common.radius'], description: 'Sets section spacing density, gap, text scale and corner radius together.', keywords: 'sections common density spacing radius text scale preset' }),
    ]),
    card('Overview', [
      toggle('sections.overview.showMedia', 'Media card', true, { description: 'Now playing in the Overview hero', keywords: 'sections overview showMedia' }),
      toggle('sections.overview.showAgenda', 'Agenda card', true, { description: 'Upcoming events tile in Overview', keywords: 'sections overview showAgenda' }),
      toggle('sections.overview.showSystem', 'System card', true, { description: 'Battery and Wi-Fi tile in Overview', keywords: 'sections overview showSystem' }),
      toggle('sections.overview.showStorage', 'Storage card', true, { description: 'Disk usage tile in Overview', keywords: 'sections overview showStorage' }),
      toggle('sections.overview.showFocus', 'Focus card', true, { description: 'Focus timer tile in Overview', keywords: 'sections overview showFocus' }),
    ]),
    card('Media', [
      toggle('sections.media.showArt', 'Album art', true, { description: 'Artwork in the media hero', keywords: 'sections media showArt' }),
      slider('sections.media.artSize', 'Artwork size', 64, 48, 88, { description: 'Size of the artwork in the media hero', unit: 'px', step: 1, keywords: 'sections media artSize' }),
      toggle('sections.media.showArtist', 'Artist line', true, { description: 'Artist under the track title', keywords: 'sections media showArtist' }),
      toggle('sections.media.showTimeline', 'Progress timeline', true, { description: 'Elapsed, progress and duration', keywords: 'sections media showTimeline' }),
      toggle('sections.media.showTransport', 'Transport controls', true, { description: 'Previous, play/pause and next', keywords: 'sections media showTransport' }),
      toggle('sections.media.showKicker', 'Now playing label', true, { description: 'Small Now playing eyebrow', keywords: 'sections media showKicker' }),
    ], [
      composite('sections.media.display', 'Media card content', [
        { value: 'full', label: 'Full', sets: { 'sections.media.showArt': true, 'sections.media.showArtist': true, 'sections.media.showTimeline': true, 'sections.media.showTransport': true, 'sections.media.showKicker': true } },
        { value: 'compact', label: 'Compact', sets: { 'sections.media.showArt': false, 'sections.media.showArtist': true, 'sections.media.showTimeline': true, 'sections.media.showTransport': true, 'sections.media.showKicker': false } },
        { value: 'essential', label: 'Essential', sets: { 'sections.media.showArt': true, 'sections.media.showArtist': true, 'sections.media.showTimeline': false, 'sections.media.showTransport': true, 'sections.media.showKicker': false } },
      ], { leaves: ['sections.media.showArt', 'sections.media.showArtist', 'sections.media.showTimeline', 'sections.media.showTransport', 'sections.media.showKicker'], description: 'Chooses which parts of the media card are shown (art, artist, timeline, transport, kicker).', keywords: 'sections media display content art artist timeline transport kicker preset' }),
    ]),
    card('Notifications', [
      toggle('sections.notif.groupRuns', 'Group by app', true, { description: 'Consecutive notifications from one app share a group', keywords: 'sections notif groupRuns' }),
      toggle('sections.notif.showBody', 'Notification body', true, { description: 'The message text under each title', keywords: 'sections notif showBody' }),
      toggle('sections.notif.showActions', 'Action buttons', true, { description: 'Inline actions a notification provides', keywords: 'sections notif showActions' }),
      toggle('sections.notif.showUnreadDot', 'Unread dot', true, { description: 'Mark the newest unread notification', keywords: 'sections notif showUnreadDot' }),
      toggle('sections.notif.showMeta', 'App and time line', true, { description: 'App name and relative time above the title', keywords: 'sections notif showMeta' }),
      slider('sections.notif.maxItems', 'Rows shown', 0, 0, 20, { description: 'Maximum notifications listed (0 = all)', step: 1, keywords: 'sections notif maxItems' }),
    ], [
      composite('sections.notif.display', 'Notification display', [
        { value: 'full', label: 'Full', sets: { 'sections.notif.showBody': true, 'sections.notif.showMeta': true, 'sections.notif.showActions': true, 'sections.notif.showUnreadDot': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.notif.showBody': true, 'sections.notif.showMeta': true, 'sections.notif.showActions': false, 'sections.notif.showUnreadDot': false } },
        { value: 'titles', label: 'Titles only', sets: { 'sections.notif.showBody': false, 'sections.notif.showMeta': false, 'sections.notif.showActions': false, 'sections.notif.showUnreadDot': true } },
      ], { leaves: ['sections.notif.showBody', 'sections.notif.showMeta', 'sections.notif.showActions', 'sections.notif.showUnreadDot'], description: 'Sets which notification parts are visible (body, meta line, actions, unread dot).', keywords: 'sections notifications display body meta actions unread dot preset' }),
    ]),
    card('Agenda', [
      slider('sections.agenda.maxEvents', 'Events shown', 6, 1, 10, { description: 'Maximum events listed', step: 1, keywords: 'sections agenda maxEvents' }),
      toggle('sections.agenda.hidePast', 'Hide past events', true, { description: 'Only show events that are still ahead', keywords: 'sections agenda hidePast' }),
      toggle('sections.agenda.showHero', 'Next-event hero', true, { description: 'Highlight the next event on its own card', keywords: 'sections agenda showHero' }),
      toggle('sections.agenda.showDay', 'Day labels', true, { description: 'Show the weekday or date next to the time', keywords: 'sections agenda showDay' }),
      toggle('sections.agenda.clock24', '24-hour times', false, { description: 'Show 18:00 instead of 6:00 PM', keywords: 'sections agenda clock24' }),
    ], [
      composite('sections.agenda.display', 'Agenda display', [
        { value: 'full', label: 'Full', sets: { 'sections.agenda.showHero': true, 'sections.agenda.showDay': true, 'sections.agenda.hidePast': true } },
        { value: 'simple', label: 'Simple', sets: { 'sections.agenda.showHero': false, 'sections.agenda.showDay': true, 'sections.agenda.hidePast': true } },
        { value: 'all', label: 'Show all', sets: { 'sections.agenda.showHero': true, 'sections.agenda.showDay': true, 'sections.agenda.hidePast': false } },
      ], { leaves: ['sections.agenda.showHero', 'sections.agenda.showDay', 'sections.agenda.hidePast'], description: 'Sets agenda hero, day labels and whether past events are hidden.', keywords: 'sections agenda display hero day past preset' }),
    ]),
    card('Bluetooth', [
      toggle('sections.bt.showHero', 'Adapter summary', true, { description: 'Connected and paired counts at the top', keywords: 'sections bt showHero' }),
      toggle('sections.bt.connectedFirst', 'Connected devices first', false, { description: 'Sort connected devices above the rest', keywords: 'sections bt connectedFirst' }),
      toggle('sections.bt.showBattery', 'Battery levels', true, { description: 'Battery in device rows and details', keywords: 'sections bt showBattery' }),
      toggle('sections.bt.showSignal', 'Signal strength', true, { description: 'RSSI in the expanded device details', keywords: 'sections bt showSignal' }),
      toggle('sections.bt.showDetails', 'Device details', true, { description: 'Expandable per-device detail block', keywords: 'sections bt showDetails' }),
    ], [
      composite('sections.bt.display', 'Bluetooth details', [
        { value: 'full', label: 'Full', sets: { 'sections.bt.showHero': true, 'sections.bt.showBattery': true, 'sections.bt.showSignal': true, 'sections.bt.showDetails': true } },
        { value: 'compact', label: 'Compact', sets: { 'sections.bt.showHero': true, 'sections.bt.showBattery': true, 'sections.bt.showSignal': false, 'sections.bt.showDetails': false } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.bt.showHero': false, 'sections.bt.showBattery': true, 'sections.bt.showSignal': false, 'sections.bt.showDetails': false } },
      ], { leaves: ['sections.bt.showHero', 'sections.bt.showBattery', 'sections.bt.showSignal', 'sections.bt.showDetails'], description: 'Sets which Bluetooth details are shown (summary, battery, signal, per-device details).', keywords: 'sections bluetooth display hero battery signal details preset' }),
    ]),
    card('System', [
      toggle('sections.sys.showBattery', 'Battery row', true, { description: 'Battery percentage, state and estimate', keywords: 'sections sys showBattery' }),
      toggle('sections.sys.showWifi', 'Wi-Fi row', true, { description: 'Network name, signal and VPN', keywords: 'sections sys showWifi' }),
      toggle('sections.sys.showVpn', 'VPN name', true, { description: 'Name of the connected VPN, when one is up', keywords: 'sections sys showVpn' }),
      toggle('sections.sys.showSysmon', 'System monitor stats', true, { description: 'CPU, RAM and network speed when the widget is on', keywords: 'sections sys showSysmon' }),
      toggle('sections.sys.showMeter', 'Battery and signal meters', true, { description: 'Small bars next to the values', keywords: 'sections sys showMeter' }),
    ], [
      composite('sections.sys.display', 'System rows', [
        { value: 'full', label: 'Full', sets: { 'sections.sys.showBattery': true, 'sections.sys.showWifi': true, 'sections.sys.showVpn': true, 'sections.sys.showSysmon': true, 'sections.sys.showMeter': true } },
        { value: 'essential', label: 'Essential', sets: { 'sections.sys.showBattery': true, 'sections.sys.showWifi': true, 'sections.sys.showVpn': false, 'sections.sys.showSysmon': false, 'sections.sys.showMeter': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.sys.showBattery': true, 'sections.sys.showWifi': true, 'sections.sys.showVpn': false, 'sections.sys.showSysmon': false, 'sections.sys.showMeter': false } },
      ], { leaves: ['sections.sys.showBattery', 'sections.sys.showWifi', 'sections.sys.showVpn', 'sections.sys.showSysmon', 'sections.sys.showMeter'], description: 'Sets which system rows and meters are shown in the System section.', keywords: 'sections system display rows battery wifi vpn sysmon meter preset' }),
    ]),
    card('Storage', [
      toggle('sections.sto.showAggregate', 'Combined usage', true, { description: 'Free space and one bar across all volumes', keywords: 'sections sto showAggregate' }),
      toggle('sections.sto.showDevices', 'Volume rows', true, { description: 'One row per mounted volume', keywords: 'sections sto showDevices' }),
      toggle('sections.sto.showMount', 'Mount and device info', true, { description: 'Mount point, device type and disk name', keywords: 'sections sto showMount' }),
      toggle('sections.sto.showActivity', 'Activity dot', true, { description: 'Pulse while a volume is busy', keywords: 'sections sto showActivity' }),
    ], [
      composite('sections.sto.display', 'Storage display', [
        { value: 'full', label: 'Full', sets: { 'sections.sto.showAggregate': true, 'sections.sto.showDevices': true, 'sections.sto.showMount': true, 'sections.sto.showActivity': true } },
        { value: 'summary', label: 'Summary', sets: { 'sections.sto.showAggregate': true, 'sections.sto.showDevices': false, 'sections.sto.showMount': false, 'sections.sto.showActivity': false } },
        { value: 'devices', label: 'Devices', sets: { 'sections.sto.showAggregate': true, 'sections.sto.showDevices': true, 'sections.sto.showMount': false, 'sections.sto.showActivity': false } },
      ], { leaves: ['sections.sto.showAggregate', 'sections.sto.showDevices', 'sections.sto.showMount', 'sections.sto.showActivity'], description: 'Sets which storage details are shown (aggregate, devices, mount info, activity).', keywords: 'sections storage display aggregate devices mount activity preset' }),
    ]),
    card('Transfers', [
      toggle('sections.xf.showOverflow', 'Other activity rows', true, { description: 'Compact rows for other pill activity', keywords: 'sections xf showOverflow' }),
      toggle('sections.xf.showProgress', 'Progress bars', true, { description: 'Per-transfer progress', keywords: 'sections xf showProgress' }),
      slider('sections.xf.maxRows', 'Transfer rows', 0, 0, 12, { description: 'Maximum transfers listed (0 = all)', step: 1, keywords: 'sections xf maxRows' }),
      toggle('sections.xf.showCancel', 'Cancel button', true, { description: 'Cancel a running job from its row', keywords: 'sections xf showCancel' }),
    ], [
      composite('sections.xf.display', 'Transfer details', [
        { value: 'full', label: 'Full', sets: { 'sections.xf.showOverflow': true, 'sections.xf.showProgress': true, 'sections.xf.showCancel': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.xf.showOverflow': false, 'sections.xf.showProgress': true, 'sections.xf.showCancel': false } },
      ], { leaves: ['sections.xf.showOverflow', 'sections.xf.showProgress', 'sections.xf.showCancel'], description: 'Sets which transfer details are shown (overflow rows, progress bars, cancel button).', keywords: 'sections transfers display overflow progress cancel preset' }),
    ]),
    card('Privacy', [
      toggle('sections.priv.showHero', 'Active-source summary', true, { description: 'One line summarising active sources', keywords: 'sections priv showHero' }),
      toggle('sections.priv.showSource', 'Source names', true, { description: 'Which app is using the source', keywords: 'sections priv showSource' }),
      toggle('sections.priv.showDuration', 'Active duration', true, { description: 'How long the source has been active', keywords: 'sections priv showDuration' }),
      toggle('sections.priv.showIcons', 'Source icons', true, { description: 'Microphone, camera and screen glyphs', keywords: 'sections priv showIcons' }),
    ], [
      composite('sections.priv.display', 'Privacy details', [
        { value: 'full', label: 'Full', sets: { 'sections.priv.showHero': true, 'sections.priv.showSource': true, 'sections.priv.showDuration': true, 'sections.priv.showIcons': true } },
        { value: 'compact', label: 'Compact', sets: { 'sections.priv.showHero': true, 'sections.priv.showSource': true, 'sections.priv.showDuration': false, 'sections.priv.showIcons': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.priv.showHero': false, 'sections.priv.showSource': true, 'sections.priv.showDuration': false, 'sections.priv.showIcons': false } },
      ], { leaves: ['sections.priv.showHero', 'sections.priv.showSource', 'sections.priv.showDuration', 'sections.priv.showIcons'], description: 'Sets which privacy details are shown (summary, source names, duration, icons).', keywords: 'sections privacy display hero source duration icons preset' }),
    ]),
    card('Focus', [
      toggle('sections.focus.showPresets', 'Preset buttons', true, { description: '15, 25 and 50 minute starters', keywords: 'sections focus showPresets' }),
      toggle('sections.focus.showProgress', 'Session progress bar', true, { description: 'Progress through the running session', keywords: 'sections focus showProgress' }),
      toggle('sections.focus.showHeld', 'Held notifications', true, { description: 'Count of notifications held by focus', keywords: 'sections focus showHeld' }),
      toggle('sections.focus.bigDisplay', 'Large countdown', true, { description: 'Big remaining-time number', keywords: 'sections focus bigDisplay' }),
    ], [
      composite('sections.focus.display', 'Focus display', [
        { value: 'full', label: 'Full', sets: { 'sections.focus.showPresets': true, 'sections.focus.showProgress': true, 'sections.focus.showHeld': true, 'sections.focus.bigDisplay': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.focus.showPresets': false, 'sections.focus.showProgress': false, 'sections.focus.showHeld': false, 'sections.focus.bigDisplay': true } },
      ], { leaves: ['sections.focus.showPresets', 'sections.focus.showProgress', 'sections.focus.showHeld', 'sections.focus.bigDisplay'], description: 'Sets which focus elements are shown (presets, progress, held count, big countdown).', keywords: 'sections focus display presets progress held countdown preset' }),
    ]),
    card('Clipboard', [
      slider('sections.clip.maxItems', 'Entries shown', 0, 0, 12, { description: 'Maximum clipboard entries listed (0 = all)', step: 1, keywords: 'sections clip maxItems' }),
      toggle('sections.clip.showChars', 'Character count', true, { description: 'Length of each copied entry', keywords: 'sections clip showChars' }),
      toggle('sections.clip.showTime', 'Copy time', true, { description: 'Relative time of each copy', keywords: 'sections clip showTime' }),
      toggle('sections.clip.mono', 'Monospace text', true, { description: 'Render copied text in a monospace face', keywords: 'sections clip mono' }),
      slider('sections.clip.clampLines', 'Text lines', 2, 1, 4, { description: 'Lines of copied text shown before ellipsis', step: 1, keywords: 'sections clip clampLines' }),
    ], [
      composite('sections.clip.display', 'Clipboard details', [
        { value: 'full', label: 'Full', sets: { 'sections.clip.showChars': true, 'sections.clip.showTime': true, 'sections.clip.mono': true } },
        { value: 'minimal', label: 'Minimal', sets: { 'sections.clip.showChars': false, 'sections.clip.showTime': false, 'sections.clip.mono': false } },
        { value: 'text', label: 'Text only', sets: { 'sections.clip.showChars': false, 'sections.clip.showTime': false, 'sections.clip.mono': true } },
      ], { leaves: ['sections.clip.showChars', 'sections.clip.showTime', 'sections.clip.mono'], description: 'Sets which clipboard metadata is shown (character count, copy time, monospace).', keywords: 'sections clipboard display chars time mono preset' }),
    ]),
    card('Appearance', [
      toggle('sections.set.showAccent', 'Accent group', true, { description: 'Accent swatches in the Appearance section', keywords: 'sections set showAccent' }),
      toggle('sections.set.showTheme', 'Theme group', true, { description: 'Theme choices in the Appearance section', keywords: 'sections set showTheme' }),
      toggle('sections.set.showPill', 'Pill look group', true, { description: 'Pill colour, radius, glow and opacity', keywords: 'sections set showPill' }),
      toggle('sections.set.showSections', 'Sections group', true, { description: 'Per-section display options', keywords: 'sections set showSections' }),
    ]),
  ]),
];

const COMPOSITES = SECTIONS.flatMap((sec) => (sec.composites || []).map((c) => ({ ...c, section: sec.id })));

const REGISTRY = { TYPES, SECTIONS, COMPOSITES, resolveComposite };

/* CommonJS for main/unit tests, a plain global for the settings window (it is
   loaded with a <script> tag there, where `module` does not exist). */
if (typeof module !== 'undefined' && module.exports) module.exports = REGISTRY;
else if (typeof window !== 'undefined') window.SettingsRegistry = REGISTRY;

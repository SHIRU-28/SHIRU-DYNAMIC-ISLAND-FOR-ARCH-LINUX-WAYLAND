// Preload for the visual test harness: makes the renderer deterministic.
// Runs in the page's main world (contextIsolation:false, sandbox:false) so
// the page scripts see the frozen clock and seeded random numbers.
let FIXED = new Date(2026, 5, 15, 10, 24, 0).getTime(); // 15 Jun 2026, 10:24 local
// tests can advance the frozen clock: __setTestNow(ms)
window.__setTestNow = (ms) => { FIXED = ms };
const RealDate = Date;
class FrozenDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(FIXED);
    else super(...args);
  }
  static now() {
    return FIXED;
  }
}
globalThis.Date = FrozenDate;

let seed = 42;
Math.random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// repeating timers (clock ticks, transfer progress, battery drift) would make
// screenshots race each other; one-shot timeouts still run so layout settles
window.setInterval = () => 0;

// WAAPI animations (element.animate) are not covered by the CSS freeze and
// would race the captures: make them instant no-ops.
Element.prototype.animate = function () {
  return { finished: Promise.resolve(), cancel() {}, play() {}, pause() {}, onfinish: null, oncancel: null };
};

window.__testErrors = [];
window.addEventListener('error', (e) => window.__testErrors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__testErrors.push(String(e.reason)));

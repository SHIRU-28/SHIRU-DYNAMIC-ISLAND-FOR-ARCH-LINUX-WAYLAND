// Preload for the visual test harness: makes the renderer deterministic.
// Runs in the page's main world (contextIsolation:false, sandbox:false) so
// the page scripts see the frozen clock and seeded random numbers.
const FIXED = new Date(2026, 5, 15, 10, 24, 0).getTime(); // 15 Jun 2026, 10:24 local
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

window.__testErrors = [];
window.addEventListener('error', (e) => window.__testErrors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__testErrors.push(String(e.reason)));

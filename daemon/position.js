// Pure window-position math for the island pill (no Electron).
// Used by main.js and unit-tested so lock/unlock / display changes cannot
// silently regress the placement.

function clamp (v, lo, hi) {
  v = Math.round(Number(v) || 0);
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/**
 * Compute the top-left screen coordinate for the island window.
 *
 * @param {{x:number,y:number,width:number,height:number}} workArea
 *   The target display's bounds/workArea in screen coordinates.
 * @param {number|{width:number}} winSize
 *   The island window width (pixels). Height is not needed for top anchoring.
 * @param {{position?:string, marginX?:number, marginTop?:number}|null} island
 *   The island settings object (settings.island).
 * @returns {{x:number,y:number}}
 */
function computePillPosition (workArea, winSize, island) {
  const area = workArea && typeof workArea === 'object' ? workArea : {};
  const ax = Number(area.x) || 0;
  const ay = Number(area.y) || 0;
  const aw = Math.max(0, Number(area.width) || 0);
  // ah is unused for top anchoring but validated as a number for completeness.
  void (Number(area.height) || 0);

  const w = typeof winSize === 'number' ? winSize : (winSize && winSize.width);
  const winW = Math.max(0, Math.round(Number(w) || 0));

  const isl = island && typeof island === 'object' ? island : {};
  const mx = clamp(isl.marginX, 0, 40);
  const my = clamp(isl.marginTop, 0, 40);
  const pos = isl.position || 'top-center';

  let x;
  if (pos === 'top-left') {
    x = ax + mx;
  } else if (pos === 'top-right') {
    x = ax + aw - winW - mx;
  } else {
    // top-center (default)
    x = ax + Math.round((aw - winW) / 2) + mx;
  }

  return { x, y: ay + my };
}

module.exports = { computePillPosition };

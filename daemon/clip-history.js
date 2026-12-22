// Clipboard history bookkeeping (electron-free so it can be unit-tested).
'use strict';

const MAX = 20;

// Newest first, consecutive duplicates folded, every text kept once, capped.
// `max` is the user's clip.maxItems (defaults to MAX).
function pushEntry(list, text, ts, id, max) {
  if (!text || (list[0] && list[0].text === text)) return { list, id: null };
  const cap = Number.isFinite(max) ? Math.max(1, Math.min(50, Math.round(max))) : MAX;
  const next = [{ id, text, ts }, ...list.filter((e) => e.text !== text)].slice(0, cap);
  return { list: next, id };
}

module.exports = { MAX, pushEntry };

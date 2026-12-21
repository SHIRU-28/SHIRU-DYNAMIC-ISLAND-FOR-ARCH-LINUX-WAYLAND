// Clipboard history bookkeeping (electron-free so it can be unit-tested).
'use strict';

const MAX = 20;

// Newest first, consecutive duplicates folded, every text kept once, capped.
function pushEntry(list, text, ts, id) {
  if (!text || (list[0] && list[0].text === text)) return { list, id: null };
  const next = [{ id, text, ts }, ...list.filter((e) => e.text !== text)].slice(0, MAX);
  return { list: next, id };
}

module.exports = { MAX, pushEntry };

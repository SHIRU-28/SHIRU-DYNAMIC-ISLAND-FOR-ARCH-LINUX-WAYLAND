// Path guards shared by the daemons: never act on a file outside a known
// directory. Kept free of electron imports so it is unit-testable with node.
'use strict';
const path = require('path');

// True when `file` resolves to `dir` itself or somewhere below it.
function isInside(dir, file) {
  if (typeof dir !== 'string' || typeof file !== 'string' || !dir || !file) return false;
  const d = path.resolve(dir);
  const f = path.resolve(file);
  return f === d || f.startsWith(d + path.sep);
}

module.exports = { isInside };

#!/usr/bin/env bash
# Launcher: run the island in the background, log to /tmp.
cd "$(dirname "$0")/.." || exit 1
# Build the cursor-position helper if needed (XQueryPointer poller for click-through)
if [ ! -x ./cursorpos ] && [ -f ./cursorpos.c ]; then
  gcc -O2 -o ./cursorpos ./cursorpos.c -lX11 2>/tmp/opencode/cursorpos-build.log || echo "warning: cursorpos build failed (see /tmp/opencode/cursorpos-build.log) — click-through poll will fall back to screen API"
fi
mkdir -p /tmp/opencode
nohup npm start > /tmp/opencode/shiru-island-electron.log 2>&1 &
echo "started pid $! — log: /tmp/opencode/shiru-island-electron.log"

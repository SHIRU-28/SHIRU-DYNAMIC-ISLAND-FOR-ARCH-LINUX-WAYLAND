#!/bin/bash
# Install the Shiru island as a systemd --user service: starts now and on login.
set -e
UNIT_DIR="$HOME/.config/systemd/user"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$UNIT_DIR"
cp "$HERE/shiru-island.service" "$UNIT_DIR/shiru-island.service"
systemctl --user daemon-reload
systemctl --user enable shiru-island.service
systemctl --user restart shiru-island.service
echo "Shiru island installed. Status:"
systemctl --user status shiru-island.service --no-pager || true

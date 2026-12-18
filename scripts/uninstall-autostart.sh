#!/bin/bash
# Remove the Shiru island autostart service.
systemctl --user stop shiru-island.service 2>/dev/null || true
systemctl --user disable shiru-island.service 2>/dev/null || true
rm -f "$HOME/.config/systemd/user/shiru-island.service"
systemctl --user daemon-reload
echo "Shiru island autostart removed."

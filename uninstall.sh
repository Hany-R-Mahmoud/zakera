#!/bin/sh
# Removes zakera: its lines in the agents' settings, the engine service, the program, the model and the index.
# Your lessons and settings stay, unless you pass --purge.
#
#   ./uninstall.sh            keep ~/.zakera/lessons, ~/.zakera/config.json and ~/.zakera/backups
#   ./uninstall.sh --purge    remove ~/.zakera completely, lessons included (asks first)
set -eu
LABEL="com.zakera.engine"
home="${ZAKERA_HOME:-$HOME/.zakera}"

# First, while the program is still there to do it.
if [ -x "$home/bin/zakera" ]; then
  "$home/bin/zakera" disconnect --yes || echo "Some agents still have zakera lines; see docs/agents.md for where they are."
fi
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
for d in "$HOME/.local/bin" /opt/homebrew/bin /usr/local/bin "$HOME/bin"; do
  if [ "$(readlink "$d/zakera" 2>/dev/null || true)" = "$home/bin/zakera" ]; then rm -f "$d/zakera"; fi
done
rm -rf "$home/app" "$home/bin" "$home/engine" "$home/state"

if [ "${1:-}" = "--purge" ]; then
  printf 'Delete every lesson in %s as well? This cannot be undone. Type yes: ' "$home/lessons"
  read -r reply
  if [ "$reply" = yes ]; then rm -rf "$home"; echo "Removed $home."; else echo "Kept your lessons, settings and backups in $home."; fi
else
  echo "Removed. Kept your lessons, settings and backups in $home."
fi

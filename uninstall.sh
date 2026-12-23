#!/bin/sh
# Removes zakera: the engine service, the program files, the model and the index.
# Your lessons and settings stay, unless you pass --purge.
#
#   ./uninstall.sh            keep ~/.zakera/lessons and ~/.zakera/config.json
#   ./uninstall.sh --purge    remove ~/.zakera completely, lessons included (asks first)
set -eu
LABEL="com.zakera.engine"
home="${ZAKERA_HOME:-$HOME/.zakera}"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$home/app" "$home/bin" "$home/engine" "$home/state"

if [ "${1:-}" = "--purge" ]; then
  printf 'Delete every lesson in %s as well? This cannot be undone. Type yes: ' "$home/lessons"
  read -r reply
  if [ "$reply" = yes ]; then rm -rf "$home"; echo "Removed $home."; else echo "Kept $home/lessons and $home/config.json."; fi
else
  echo "Removed the program, the engine and the index. Kept $home/lessons and $home/config.json."
fi
echo "Also remove the zakera lines from your agents' hook settings (see docs/agents.md)."

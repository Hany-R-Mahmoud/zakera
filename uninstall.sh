#!/bin/sh
# Removes zakera: its lines in the agents' settings, the engine service, the program, the model and the index.
# Your lessons and settings stay, unless you pass --purge.
#
#   ./uninstall.sh            keep ~/.zakera/lessons, ~/.zakera/config.json and ~/.zakera/backups
#   ./uninstall.sh --purge    remove ~/.zakera completely, lessons included (asks first)
set -eu
LABEL="com.zakera.engine"
home="${ZAKERA_HOME:-$HOME/.zakera}"
die() { echo "uninstall: $*" >&2; exit 1; }
case "$home" in /*) ;; *) die "ZAKERA_HOME must be an absolute path" ;; esac
[ -d "$home" ] && [ ! -L "$home" ] || die "No installation folder found"
home="$(cd "$home" && pwd -P)"
[ "$home" != / ] && [ "$home" != "$(cd "$HOME" && pwd -P)" ] || die "Unsafe installation folder"
for part in .zakera-install app bin bin/zakera engine engine/models engine/run state state/first-turn; do
  [ ! -L "$home/$part" ] || die "Refusing symbolic link: $home/$part"
done
[ -f "$home/.zakera-install" ] && [ "$(cat "$home/.zakera-install")" = "$home" ] ||
  die "No matching installation marker. Upgrade with install.sh before uninstalling an older copy."
[ ! -e "$home/app" ] || [ -f "$home/app/.zakera-app" ] || die "Refusing to remove an unmarked app folder"

# First, while the program is still there to do it.
if [ -x "$home/bin/zakera" ]; then
  "$home/bin/zakera" disconnect --yes || echo "Some agents still have zakera lines; see docs/agents.md for where they are."
fi
plist="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ -f "$plist" ] && grep -Fq "<string>$home/engine/start.sh</string>" "$plist"; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$plist"
fi
for d in "$HOME/.local/bin" /opt/homebrew/bin /usr/local/bin "$HOME/bin"; do
  if [ "$(readlink "$d/zakera" 2>/dev/null || true)" = "$home/bin/zakera" ]; then rm -f "$d/zakera"; fi
done
rm -f "$home/bin/zakera"
rmdir "$home/bin" 2>/dev/null || true
rm -rf "$home/app"
model="$home/engine/models/embeddinggemma-300m-qat-Q8_0.gguf"
rm -f "$model" "$model.part" "$home/engine/start.sh" "$home/engine/bin-path" "$home/engine/run/engine.err.log"
if [ -S "$home/engine/run/engine.sock" ]; then rm -f "$home/engine/run/engine.sock"; fi
rm -f "$home/state/session.jsonl" "$home/state/search.jsonl" "$home/state/index.sqlite" \
  "$home/state/index.sqlite-wal" "$home/state/index.sqlite-shm" "$home/state/index.sqlite-journal"
for marker in "$home/state/first-turn/"*-????????????????????????; do
  [ -f "$marker" ] && [ ! -s "$marker" ] || continue
  case "${marker##*-}" in *[!a-f0-9]*) continue ;; esac
  rm -f "$marker"
done
rmdir "$home/engine/models" "$home/engine/run" "$home/engine" "$home/state/first-turn" "$home/state" 2>/dev/null || true

if [ "${1:-}" = "--purge" ]; then
  printf 'Delete everything in %s including lessons, settings and backups? This cannot be undone. Type yes: ' "$home"
  read -r reply
  if [ "$reply" = yes ]; then rm -rf "$home"; echo "Removed $home."; else echo "Kept your lessons, settings and backups in $home."; fi
else
  echo "Removed. Kept your lessons, settings and backups in $home."
fi

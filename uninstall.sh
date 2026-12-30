#!/bin/sh
# Removes zakera: its lines in the agents' settings, the engine service, the program, the model and the index.
# Your lessons and settings stay, unless you pass --purge.
#
#   ./uninstall.sh            keep ~/.zakera/lessons, ~/.zakera/config.json and ~/.zakera/backups
#   ./uninstall.sh --purge    remove ~/.zakera completely, lessons included (asks first)
set -eu
die() { echo "uninstall: $*" >&2; exit 1; }
main() {
  help=0
  for arg in "$@"; do
    case "$arg" in
      --help|-h) help=1 ;;
      --yes|--purge|--dry-run) ;;
      *) die "Unknown option: $arg" ;;
    esac
  done
  if [ "$help" = 1 ]; then
    echo "Usage: zakera uninstall [--dry-run] [--yes] [--purge]"
    echo "Keeps user data. --purge deletes the installation folder after separate confirmation."
    return
  fi
  home="${ZAKERA_HOME:-$HOME/.zakera}"
  case "$0" in
    *uninstall.sh)
      here="$(cd "$(dirname "$0")" && pwd -P)"
      if [ -f "$here/.zakera-app" ]; then
        home="$(dirname "$here")"
        export ZAKERA_HOME="$home"
      fi ;;
  esac
  case "$home" in /*) ;; *) die "ZAKERA_HOME must be an absolute path" ;; esac
  [ -d "$home" ] && [ ! -L "$home" ] || die "No installation folder found"
  home="$(cd "$home" && pwd -P)"
  [ ! -L "$home/.zakera-install" ] && [ -f "$home/.zakera-install" ] && [ "$(cat "$home/.zakera-install")" = "$home" ] ||
    die "No matching marker. Back up your lessons and upgrade from an authorized clone with sh install.sh first."
  for part in app app/.zakera-app bin bin/zakera; do
    [ ! -L "$home/$part" ] || die "Refusing symbolic link: $home/$part"
  done
  [ -f "$home/app/.zakera-app" ] || die "Refusing to remove an unmarked app folder"
  [ -f "$home/app/lib/uninstall.cjs" ] && [ -x "$home/bin/zakera" ] || die "Upgrade from an authorized clone with sh install.sh first."
  # First, while the program is still there to do it.
  case "$0" in
    *uninstall.sh) exec "$home/bin/zakera" uninstall "$@" ;;
    *) if (: < /dev/tty) 2>/dev/null; then exec "$home/bin/zakera" uninstall "$@" < /dev/tty; fi
       exec "$home/bin/zakera" uninstall "$@" < /dev/null ;;
  esac
}
main "$@"

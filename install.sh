#!/bin/sh
# Installs zakera for the current user, or updates it. One question, then everything is set up.
#
#   curl -fsSL https://raw.githubusercontent.com/Hany-R-Mahmoud/zakera/v0.1.1/install.sh | sh
#   ./install.sh                   the same, from a clone
#
#   --yes                  do not ask (this also accepts the Gemma Terms of Use for the model)
#   --model <file.gguf>    use a model file you already have (its SHA-256 is checked)
#   --no-connect           leave the agents' settings alone
#   --skills               add optional memory skills to detected Claude Code and Codex hosts
#   --no-service           do not start the engine at login (start engine/start.sh yourself)
#   --no-engine            word search only: no model, no engine
#
# Your lessons and settings are never overwritten. ./uninstall.sh undoes all of it.
set -eu

MODEL_NAME="embeddinggemma-300m-qat-Q8_0"
MODEL_URL="https://huggingface.co/ggml-org/embeddinggemma-300m-qat-q8_0-GGUF/resolve/main/embeddinggemma-300m-qat-Q8_0.gguf"
MODEL_SHA256="6fa0c02a9c302be6f977521d399b4de3a46310a4f2621ee0063747881b673f67"
LABEL="com.zakera.engine"
RELEASE="0.1.1"
RELEASE_URL="https://github.com/Hany-R-Mahmoud/zakera/releases/download/v$RELEASE"

say() { printf '%s\n' "$*"; }
step() { printf '\n%s\n' "$*"; }
die() { printf 'install: %s\n' "$*" >&2; exit 1; }
# Paths are shown with ~, as the user knows them.
short() { case "$1" in "$HOME"/*) printf '~%s' "${1#"$HOME"}" ;; *) printf '%s' "$1" ;; esac; }
sha256() {
  if command -v shasum >/dev/null; then shasum -a 256 "$1"
  else sha256sum "$1"; fi | cut -d' ' -f1
}
# Piped from curl, stdin is the script itself, so the answer is read from the terminal.
ask() {
  if [ -t 0 ]; then printf '%s ' "$1"; read -r reply
  elif (: < /dev/tty) 2>/dev/null; then printf '%s ' "$1"; read -r reply < /dev/tty
  else return 1; fi
  case "$reply" in y|Y|yes|Yes|YES) return 0 ;; *) return 1 ;; esac
}
node_ok() { [ -x "$1" ] && "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)' 2>/dev/null; }
find_node() { for n in "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node; do if node_ok "$n"; then printf '%s' "$n"; return; fi; done; }
# llama-server on the PATH, from Homebrew, or the copy inside Homebrew's Ollama.
find_engine() {
  for e in "${ZAKERA_ENGINE_BIN:-}" "$(command -v llama-server || true)" /opt/homebrew/bin/llama-server /usr/local/bin/llama-server \
    /opt/homebrew/opt/ollama/libexec/lib/ollama/llama-server /usr/local/opt/ollama/libexec/lib/ollama/llama-server; do
    if [ -n "$e" ] && [ -x "$e" ]; then printf '%s' "$e"; return; fi
  done
}
# A folder that is already on the PATH and writable, for the "zakera" command.
find_link_dir() {
  for d in "$HOME/.local/bin" /opt/homebrew/bin /usr/local/bin "$HOME/bin"; do
    case ":$PATH:" in *":$d:"*) if [ -d "$d" ] && [ -w "$d" ]; then printf '%s' "$d"; return; fi ;; esac
  done
}

options() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h) help=1 ;;
      --dry-run) dry=1 ;;
      --yes) yes=1 ;;
      --model) [ -z "$model_from" ] || die "Duplicate --model"; case "${2:-}" in ""|--*) die "--model needs a file" ;; esac; model_from="$2"; shift ;;
      --no-connect) connect=0 ;;
      --skills) skills=1 ;;
      --no-service) service=0 ;;
      --no-engine) engine=0; service=0 ;;
      *) echo "unknown option: $1" >&2; exit 64 ;;
    esac
    shift
  done
  [ "$engine" = 1 ] || [ -z "$model_from" ] || die "--model conflicts with --no-engine"
}

main() {
  yes=0; model_from=""; connect=1; service=1; engine=1; skills=0
  help=0; dry=0
  options "$@"
  if [ "$help" = 1 ]; then
    say "Usage: sh install.sh [--yes] [--dry-run] [--no-connect] [--skills] [--no-service] [--no-engine | --model FILE]"
    say "--yes accepts Gemma terms for downloads. --no-engine installs word search only."
    return
  fi
  system="$(uname -s)"
  case "$system" in Darwin) ;; Linux) service=0 ;; *) die "Use macOS or Linux for this installer" ;; esac
  here="$(cd "$(dirname "$0")" && pwd)"
  if [ ! -f "$here/bin/zakera.cjs" ] || [ ! -f "$here/engine/start.sh" ]; then
    if [ "$dry" = 1 ]; then say "Would download and verify v$RELEASE for ${ZAKERA_HOME:-$HOME/.zakera} with options: $*"; return; fi
    download="$(mktemp -d)"
    trap 'rm -rf "$download"' EXIT
    curl -fsSL --max-time 120 -o "$download/zakera.tar.gz" "$RELEASE_URL/zakera.tar.gz" || die "Release v$RELEASE is unavailable"
    expected="$(curl -fsSL --max-time 30 "$RELEASE_URL/zakera.tar.gz.sha256")" || die "Release checksum is unavailable"
    [ "$(sha256 "$download/zakera.tar.gz")" = "$expected" ] || die "Release checksum mismatch"
    tar -xzf "$download/zakera.tar.gz" -C "$download" || die "Could not unpack release v$RELEASE"
    [ -f "$download/install.sh" ] || die "Release v$RELEASE is incomplete"
    /bin/sh "$download/install.sh" "$@"
    return
  fi
  home="${ZAKERA_HOME:-$HOME/.zakera}"
  if [ "$service" = 1 ] && [ -n "${ZAKERA_ENGINE_SOCKET:-}" ] && [ "$ZAKERA_ENGINE_SOCKET" != "$home/engine/run/engine.sock" ]; then
    die "For a custom socket use --no-service and start engine/start.sh with ZAKERA_ENGINE_SOCKET set"
  fi
  case "$home" in /*) ;; *) die "ZAKERA_HOME must be an absolute path" ;; esac
  [ ! -L "$home" ] || die "ZAKERA_HOME cannot be a symbolic link"
  legacy=0
  if [ -d "$home" ]; then
    home="$(cd "$home" && pwd -P)"
    [ "$home" != / ] && [ "$home" != "$(cd "$HOME" && pwd -P)" ] || die "Choose a dedicated installation folder"
    for part in .zakera-install app app/.zakera-app bin bin/zakera state engine engine/run engine/models lessons config.json backups; do
      [ ! -L "$home/$part" ] || die "Refusing symbolic link: $home/$part"
    done
    if [ -f "$home/.zakera-install" ]; then
      [ "$(cat "$home/.zakera-install")" = "$home" ] || die "Installation marker does not match this folder"
      [ ! -e "$home/app" ] || [ -f "$home/app/.zakera-app" ] || die "Refusing to replace an unmarked app folder"
    elif ! contents="$(ls -A "$home")"; then
      die "Cannot inspect the installation folder"
    elif [ -n "$contents" ]; then
      [ -f "$home/app/bin/zakera.cjs" ] && [ -f "$home/bin/zakera" ] &&
        grep -Fq '/app/bin/zakera.cjs" "$@"' "$home/bin/zakera" || die "Choose an empty folder or an existing Zakera installation"
      legacy=1
    fi
  fi
  model="$home/engine/models/$MODEL_NAME.gguf"
  node_bin="$(find_node)"; engine_bin="$(find_engine)"; link_dir="$(find_link_dir)"
  brew_list=""
  [ -n "$node_bin" ] || brew_list="node"
  [ "$engine" = 0 ] || [ -n "$engine_bin" ] || brew_list="$brew_list llama.cpp"
  brew_list="${brew_list# }"
  if [ "$system" = Linux ] && [ -n "$brew_list" ]; then
    die "Install Node.js 22.5+ and, unless using --no-engine, llama-server. Put them on PATH and run again."
  fi
  if [ -n "$brew_list" ] && ! command -v brew >/dev/null; then
    die "$brew_list is missing and Homebrew is not installed. Install Homebrew (https://brew.sh) and run this again"
  fi
  have_model=0; if [ -f "$model" ] && [ "$(sha256 "$model")" = "$MODEL_SHA256" ]; then have_model=1; fi
  if [ -n "$model_from" ] && [ "$(sha256 "$model_from")" != "$MODEL_SHA256" ]; then die "$model_from is not the expected model file (SHA-256 differs)"; fi
  found=""
  if [ "$connect" = 1 ] && [ -n "$node_bin" ]; then found="$("$node_bin" "$here/bin/zakera.cjs" connect --list 2>/dev/null || true)"; fi

  # 1. Say everything that will happen, then ask once.
  say ""
  say "zakera: approved lessons for coding agents, found by meaning on this computer."
  say ""
  say "This will:"
  say "  - put the program in $(short "$home")${link_dir:+ and the command in $(short "$link_dir")}"
  [ -z "$brew_list" ] || say "  - install with Homebrew: $brew_list"
  terms=""
  if [ "$engine" = 1 ]; then
    if [ "$have_model" = 1 ]; then say "  - use the model that is already there"
    elif [ -n "$model_from" ]; then say "  - copy the model from $(short "$model_from")"
    else
      say "  - download the EmbeddingGemma model from Hugging Face (313 MB)"
      say "    It is Google's, under the Gemma Terms of Use: https://ai.google.dev/gemma/terms"
      terms=" and accept the Gemma terms"
    fi
    [ "$service" = 0 ] || say "  - start the local engine now and at login (no network port)"
  fi
  if [ "$connect" = 1 ]; then
    if [ -n "$found" ]; then say "  - connect: $found"; say "    Each settings file is copied to $(short "$home")/backups first. Undo: zakera disconnect"
    elif [ -z "$node_bin" ]; then say "  - connect the coding agents it finds (undo: zakera disconnect)"
    else say "  - connect no agent: none was found"; fi
  fi
  say ""
  if [ -n "$node_bin" ]; then ZAKERA_HOME="$home" "$node_bin" "$here/lib/install-paths.cjs"; fi
  if [ "$skills" = 1 ] || [ -f "$home/state/skills.json" ]; then
    say "  - manage optional memory skills (undo: zakera disconnect --skills)"
    if [ -n "$node_bin" ]; then ZAKERA_HOME="$home" "$node_bin" "$here/lib/skills.cjs" "$skills" --dry-run; fi
  fi
  if [ "$dry" = 1 ]; then return; fi
  if [ "$yes" = 0 ]; then ask "Continue$terms? [y/N]" || { say "Nothing was changed. (Without a terminal, add --yes.)"; exit 1; }; fi

  # 2. What is missing.
  if [ -n "$brew_list" ]; then
    step "Homebrew: $brew_list"
    # shellcheck disable=SC2086
    brew install $brew_list
    node_bin="$(find_node)"; engine_bin="$(find_engine)"
    [ -n "$node_bin" ] || die "Node.js 22.5 or newer was not found after 'brew install node'"
    [ "$engine" = 0 ] || [ -n "$engine_bin" ] || die "llama-server was not found after 'brew install llama.cpp'"
  fi

  ZAKERA_HOME="$home" "$node_bin" "$here/lib/install-paths.cjs" check
  if [ "$service" = 1 ]; then ZAKERA_HOME="$home" "$node_bin" "$here/lib/install-paths.cjs" service-check; fi
  # 3. The program.
  mkdir -p "$home"; home="$(cd "$home" && pwd -P)"
  model="$home/engine/models/$MODEL_NAME.gguf"
  for file in "$home/engine/start.sh" "$home/engine/bin-path" "$model" "$model.part"; do
    [ ! -L "$file" ] || die "Refusing symbolic link: $file"
  done
  chmod 700 "$home"
  staging="$(mktemp -d "$home/.app.XXXXXXXX")"
  # Runtime and local documentation only; benchmark tools and their private reference data stay in the repo.
  cp -R "$here/bin" "$here/lib" "$here/integrations" "$here/ui" "$here/package.json" "$here/uninstall.sh" "$here/README.md" "$here/LICENSE" "$here/CONTRIBUTING.md" "$staging/"
  "$node_bin" "$here/bin/zakera.cjs" version --build > "$staging/lib/build-info.json"
  mkdir -p "$staging/exam" "$staging/docs/images"
  cp -R "$here/exam/lessons" "$here/exam/exam.json" "$here/exam/holdout.json" "$staging/exam/"
  cp "$here/docs/agents.md" "$here/docs/ui.md" "$staging/docs/"
  cp "$here/docs/images/"*.svg "$staging/docs/images/"
  "$node_bin" "$staging/lib/install-paths.cjs" package-docs
  previous=""
  if [ "$legacy" = 1 ]; then
    mkdir -p "$home/backups"
    previous="$(mktemp -d "$home/backups/legacy.XXXXXXXX")"
    mv "$home/app" "$previous/app"
    say "Previous program saved in $(short "$previous")"
  elif [ -e "$home/app" ]; then
    [ -f "$home/app/.zakera-app" ] || die "The installation changed during setup"
    previous="$(mktemp -d "$home/.previous.XXXXXXXX")"
    mv "$home/app" "$previous/app"
  fi
  touch "$staging/.zakera-app"
  if ! mv "$staging" "$home/app"; then
    if [ -n "${previous:-}" ]; then mv "$previous/app" "$home/app"; fi
    die "Could not install the program"
  fi
  if [ "$legacy" = 0 ] && [ -n "$previous" ]; then rm -rf "$previous"; fi
  printf '%s\n' "$home" > "$home/.zakera-install"
  mkdir -p "$home/bin" "$home/lessons/global" "$home/state" "$home/engine/models" "$home/engine/run"
  chmod 700 "$home/state" "$home/engine" "$home/engine/run"
  # The launcher holds the full path of node: apps started from the Dock do not have your shell's PATH.
  launcher_path="$(printf '%s' "$home/app/bin/zakera.cjs" | sed "s/'/'\\\\''/g")"
  launcher_node="$(printf '%s' "$node_bin" | sed "s/'/'\\\\''/g")"
  launcher_home="$(printf '%s' "$home" | sed "s/'/'\\\\''/g")"
  cat > "$home/bin/zakera" <<EOF
#!/bin/sh
node='$launcher_node'
[ -x "\$node" ] || node="\$(command -v node)"
[ -n "\${ZAKERA_HOME:-}" ] || ZAKERA_HOME='$launcher_home'
export ZAKERA_HOME
exec "\$node" '$launcher_path' "\$@"
EOF
  chmod +x "$home/bin/zakera"
  [ -f "$home/config.json" ] || printf '{}\n' > "$home/config.json"
  command="$home/bin/zakera"
  if [ -n "$link_dir" ]; then
    # Only a free name or our own link; another program with this name is left alone.
    if [ ! -e "$link_dir/zakera" ] && [ ! -L "$link_dir/zakera" ]; then ln -s "$home/bin/zakera" "$link_dir/zakera"; fi
    if [ "$(readlink "$link_dir/zakera" 2>/dev/null || true)" = "$home/bin/zakera" ]; then command="zakera"; fi
  fi

  # 4. The engine and its model.
  if [ "$engine" = 1 ]; then
    cp "$here/engine/start.sh" "$home/engine/start.sh"; chmod +x "$home/engine/start.sh"
    printf '%s\n' "$engine_bin" > "$home/engine/bin-path"
    if [ "$have_model" = 0 ]; then
      if [ -n "$model_from" ]; then cp "$model_from" "$model.part"
      else step "Model (313 MB)"; curl -L --fail --progress-bar --connect-timeout 15 --max-time 900 -C - -o "$model.part" "$MODEL_URL" || die "the download stopped. Run this again: it continues where it stopped"; fi
      [ "$(sha256 "$model.part")" = "$MODEL_SHA256" ] || { rm -f "$model.part"; die "the model file does not match the expected SHA-256, so it was removed. Run this again"; }
      mv "$model.part" "$model"
    fi
    if [ "$service" = 1 ]; then
      plist="$HOME/Library/LaunchAgents/$LABEL.plist"
      ZAKERA_HOME="$home" "$node_bin" "$here/lib/install-paths.cjs" service-write
      launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
      launchctl bootstrap "gui/$(id -u)" "$plist"
      # The model loads in a second or two; the check below needs the socket.
      for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do [ -S "$home/engine/run/engine.sock" ] && break; sleep 1; done
    fi
  else
    "$node_bin" -e 'const fs=require("fs");const f=process.argv[1];const c=JSON.parse(fs.readFileSync(f,"utf8"));if(c.semantic?.enabled!==false){c.semantic={...(c.semantic||{}),enabled:false};fs.writeFileSync(f,JSON.stringify(c,null,2)+"\n")}' "$home/config.json"
  fi

  # 5. The agents, then a check of the whole thing.
  if [ "$connect" = 1 ]; then step "Agents"; "$home/bin/zakera" connect --yes || true; fi
  if [ "$skills" = 1 ] || [ -f "$home/state/skills.json" ]; then
    ZAKERA_HOME="$home" "$node_bin" "$home/app/lib/skills.cjs" "$skills" --yes
  fi
  step "Check"
  healthy=1; "$home/bin/zakera" doctor || healthy=0
  say ""
  if [ "$healthy" = 1 ]; then say "Ready."
  elif [ "$engine" = 1 ] && [ "$service" = 0 ]; then say "Installed. Word search answers until you start the engine: sh $(short "$home")/engine/start.sh"
  else say "Installed, but the check above found a problem. Word search answers meanwhile."; fi
  say ""
  [ "$command" = zakera ] || { say "Add this to your shell profile:"; say "  export PATH=\"$home/bin:\$PATH\""; say ""; }
  say "  Preview removal:        $command uninstall --dry-run"
  say "  See it work:            $command demo"
  say "  Write a first lesson:   $command lesson add \"Run the tests before every commit\" --global"
  say "  Approve it:             $command lesson review"
}

# The last line, so a download that was cut off runs nothing.
main "$@"

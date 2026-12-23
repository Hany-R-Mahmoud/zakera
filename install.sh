#!/bin/sh
# Installs zakera for the current user. Run it again any time to update; your lessons and settings are kept.
#
#   ./install.sh                         ask before each step that downloads or installs something
#   ./install.sh --model <file.gguf>     use a model file you already have (checked against the SHA-256 below)
#   ./install.sh --accept-gemma-terms    download the model without asking (you accept the Gemma Terms of Use)
#   ./install.sh --no-service            do not register the engine with launchd (start engine/start.sh yourself)
#   ./install.sh --no-engine             word search only: no model, no engine
set -eu

MODEL_NAME="embeddinggemma-300m-qat-Q8_0"
MODEL_URL="https://huggingface.co/ggml-org/embeddinggemma-300m-qat-q8_0-GGUF/resolve/main/embeddinggemma-300m-qat-Q8_0.gguf"
MODEL_SHA256="6fa0c02a9c302be6f977521d399b4de3a46310a4f2621ee0063747881b673f67"
LABEL="com.zakera.engine"

here="$(cd "$(dirname "$0")" && pwd)"
home="${ZAKERA_HOME:-$HOME/.zakera}"
model_from=""; accept=0; service=1; engine=1
while [ $# -gt 0 ]; do
  case "$1" in
    --model) model_from="${2:?--model needs a file}"; shift ;;
    --accept-gemma-terms) accept=1 ;;
    --no-service) service=0 ;;
    --no-engine) engine=0; service=0 ;;
    *) echo "unknown option: $1" >&2; exit 64 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
die() { printf 'install: %s\n' "$*" >&2; exit 1; }
ask() { [ -t 0 ] || return 1; printf '%s [y/N] ' "$1"; read -r reply; [ "$reply" = y ] || [ "$reply" = Y ] || [ "$reply" = yes ]; }
sha256() { shasum -a 256 "$1" | cut -d' ' -f1; }

[ "$(uname -s)" = Darwin ] || die "this version runs on macOS only (the engine is a launchd service)"
command -v node >/dev/null || die "Node.js 22.5 or newer is needed: https://nodejs.org or 'brew install node'"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)' || die "Node.js 22.5 or newer is needed; this is $(node --version)"
node_bin="$(command -v node)"

say "1. Program files -> $home/app"
mkdir -p "$home"; chmod 700 "$home"
rm -rf "$home/app.new"; mkdir -p "$home/app.new"
cp -R "$here/bin" "$here/lib" "$here/exam" "$here/docs" "$here/integrations" "$here/package.json" "$home/app.new/"
rm -rf "$home/app"; mv "$home/app.new" "$home/app"
mkdir -p "$home/bin" "$home/lessons/global" "$home/state" "$home/engine/models" "$home/engine/run"
chmod 700 "$home/state" "$home/engine" "$home/engine/run"
# A small launcher with the full path of node: apps started from the Dock do not have your shell's PATH.
printf '#!/bin/sh\nexec "%s" "%s/app/bin/zakera.cjs" "$@"\n' "$node_bin" "$home" > "$home/bin/zakera"
chmod +x "$home/bin/zakera"
[ -f "$home/config.json" ] || printf '{}\n' > "$home/config.json"

if [ "$engine" = 1 ]; then
  say "2. Embedding engine (llama-server)"
  engine_bin="${ZAKERA_ENGINE_BIN:-$(command -v llama-server || true)}"
  if [ -z "$engine_bin" ]; then
    command -v brew >/dev/null || die "llama-server not found. Install llama.cpp (https://github.com/ggml-org/llama.cpp), or run again with --no-engine"
    ask "llama-server is not installed. Run 'brew install llama.cpp' now?" || die "install it with 'brew install llama.cpp' and run this again, or use --no-engine"
    brew install llama.cpp
    engine_bin="$(command -v llama-server)"
  fi
  [ -x "$engine_bin" ] || die "not runnable: $engine_bin"
  cp "$here/engine/start.sh" "$home/engine/start.sh"; chmod +x "$home/engine/start.sh"
  printf '%s\n' "$engine_bin" > "$home/engine/bin-path"

  say "3. Model ($MODEL_NAME, 313 MB)"
  model="$home/engine/models/$MODEL_NAME.gguf"
  if [ -f "$model" ] && [ "$(sha256 "$model")" = "$MODEL_SHA256" ]; then
    say "   already there, checksum matches"
  else
    if [ -n "$model_from" ]; then
      [ "$(sha256 "$model_from")" = "$MODEL_SHA256" ] || die "$model_from is not the expected model file (SHA-256 differs)"
      cp "$model_from" "$model.part"
    else
      say "   EmbeddingGemma is a Google model under the Gemma Terms of Use: https://ai.google.dev/gemma/terms"
      say "   It is downloaded from $MODEL_URL"
      [ "$accept" = 1 ] || ask "   Do you accept the Gemma Terms of Use and want to download it?" || die "model not downloaded. Run again with --model <file>, --accept-gemma-terms or --no-engine"
      curl -L --fail --progress-bar -o "$model.part" "$MODEL_URL"
      [ "$(sha256 "$model.part")" = "$MODEL_SHA256" ] || { rm -f "$model.part"; die "the downloaded file does not match the expected SHA-256; nothing was installed"; }
    fi
    mv "$model.part" "$model"
  fi

  if [ "$service" = 1 ]; then
    say "4. Engine service ($LABEL)"
    plist="$HOME/Library/LaunchAgents/$LABEL.plist"
    mkdir -p "$HOME/Library/LaunchAgents"
    cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>$home/engine/start.sh</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>$home/engine/run/engine.err.log</string>
</dict>
</plist>
EOF
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$plist"
    # The model loads in a second or two; the check below needs the socket.
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do [ -S "$home/engine/run/engine.sock" ] && break; sleep 1; done
  else
    say "4. Engine service skipped. Start it yourself: sh $home/engine/start.sh"
  fi
else
  say "2. No engine: word search only"
  node -e 'const fs=require("fs");const f=process.argv[1];const c=JSON.parse(fs.readFileSync(f,"utf8"));c.semantic={...(c.semantic||{}),enabled:false};fs.writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$home/config.json"
fi

say ""
"$home/bin/zakera" doctor || true
say ""
say "Next:"
say "  1. Put the command on your PATH:   export PATH=\"$home/bin:\$PATH\""
say "  2. Connect an agent:               zakera connect claude     (prints the lines to add; see docs/agents.md)"
say "  3. Add your first lesson:          zakera lesson add \"Run the tests before every commit\" --global"
say "     then approve it:                zakera lesson approve <id>"

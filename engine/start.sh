#!/bin/sh
# Runs the local embedding model for zakera (started by launchd, com.zakera.engine).
# It answers only on a private Unix socket: no network port, and only this user can open the folder.
# It sleeps after 15 idle minutes and wakes in about a second. No request text is logged.
set -eu
dir="$(cd "$(dirname "$0")" && pwd)"
bin="${ZAKERA_ENGINE_BIN:-$(cat "$dir/bin-path" 2>/dev/null || command -v llama-server || true)}"
model="$dir/models/${ZAKERA_MODEL:-embeddinggemma-300m-qat-Q8_0}.gguf"
socket="${ZAKERA_ENGINE_SOCKET:-$dir/run/engine.sock}"
[ -x "$bin" ] || { echo "zakera engine: llama-server not found (brew install llama.cpp)" >&2; exit 1; }
[ -f "$model" ] || { echo "zakera engine: model file missing: $model" >&2; exit 1; }
umask 077
mkdir -p "$dir/run"
# A killed run leaves its socket file behind, and the next start cannot bind to it.
if [ -L "$socket" ] || { [ -e "$socket" ] && [ ! -S "$socket" ]; }; then
  echo "zakera engine: refusing to replace a non-socket path" >&2
  exit 1
fi
if [ "$socket" = "$dir/run/engine.sock" ]; then rm -f "$socket"; fi
exec "$bin" -m "$model" --embedding --host "$socket" -np 1 --no-webui -c 2048 -b 2048 -ub 2048 -ngl 99 --sleep-idle-seconds 900 --log-disable

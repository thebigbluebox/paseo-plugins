#!/bin/sh
# Chrome starts this (with a minimal environment) for each message from the
# extension. Prefer Paseo's own bundled runtime, so no Node install is needed;
# fall back to a system node.
DIR=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$HOME/.paseo-ui-feedback"
LOG="$HOME/.paseo-ui-feedback/host.log"

for app in "${PASEO_APP:-}" "/Applications/Paseo.app" "$HOME/Applications/Paseo.app"; do
  [ -n "$app" ] || continue
  helper="$app/Contents/Frameworks/Paseo Helper.app/Contents/MacOS/Paseo Helper"
  if [ -x "$helper" ]; then
    exec env ELECTRON_RUN_AS_NODE=1 PASEO_APP_RESOURCES="$app/Contents/Resources" \
      "$helper" "$DIR/host.mjs" "$@" 2>>"$LOG"
  fi
done

for node in node /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node; do
  if command -v "$node" >/dev/null 2>&1; then
    exec "$(command -v "$node")" "$DIR/host.mjs" "$@" 2>>"$LOG"
  fi
done

echo "$(date): no Paseo.app and no node found" >>"$LOG"
exit 1

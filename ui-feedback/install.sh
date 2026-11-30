#!/bin/sh
# Registers the native messaging host with your Chromium browsers. It only
# writes a small JSON file per browser saying "extension <id> may start
# host/run.sh". Re-run it if you move this folder.
set -eu
ROOT=$(cd "$(dirname "$0")" && pwd)
NAME=com.paseo.ui_feedback
EXT_ID=$(cat "$ROOT/extension/.extension-id")
chmod +x "$ROOT/host/run.sh"

# Without Paseo.app (e.g. Linux or a standalone daemon) the host runs on system
# node and needs its own copy of the client.
if [ ! -d /Applications/Paseo.app ] && [ ! -d "$HOME/Applications/Paseo.app" ]; then
  command -v npm >/dev/null || { echo "Paseo.app not found and npm not available" >&2; exit 1; }
  (cd "$ROOT/host" && npm install --silent --no-audit --no-fund)
fi

MANIFEST=$(cat <<JSON
{
  "name": "$NAME",
  "description": "Paseo UI Feedback",
  "path": "$ROOT/host/run.sh",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON
)

case "$(uname)" in
  Darwin)
    B="$HOME/Library/Application Support"
    set -- "$B/Google/Chrome" "$B/Google/Chrome Beta" "$B/Google/Chrome Canary" "$B/Chromium" \
           "$B/BraveSoftware/Brave-Browser" "$B/Microsoft Edge" "$B/Arc/User Data" "$B/Vivaldi" ;;
  Linux)
    B="$HOME/.config"
    set -- "$B/google-chrome" "$B/google-chrome-beta" "$B/chromium" "$B/BraveSoftware/Brave-Browser" \
           "$B/microsoft-edge" "$B/vivaldi" ;;
  *) echo "Unsupported OS: $(uname)" >&2; exit 1 ;;
esac

installed=0
for dir in "$@"; do
  if [ -d "$dir" ]; then
    mkdir -p "$dir/NativeMessagingHosts"
    printf '%s\n' "$MANIFEST" > "$dir/NativeMessagingHosts/$NAME.json"
    echo "Registered for ${dir#$B/}"
    installed=1
  fi
done
[ "$installed" = 1 ] || { echo "No supported browser found" >&2; exit 1; }
echo
echo "Next: chrome://extensions → Developer mode → Load unpacked → $ROOT/extension"

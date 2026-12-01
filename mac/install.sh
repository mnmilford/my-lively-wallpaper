#!/bin/bash
# Installs SIGNAL//WALL for Plash on macOS:
#   - copies the helper and wallpaper to ~/Library/Application Support/SIGNAL-WALL
#   - starts the helper now and at every login (a LaunchAgent; nothing runs as root)
#   - adds the wallpaper to Plash if Plash is installed
# Run it from the unzipped folder:  bash install.sh        Different port:  PORT=8790 bash install.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8787}"
LABEL="com.mnmilford.signalwall"
DEST="$HOME/Library/Application Support/SIGNAL-WALL"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/SIGNAL-WALL.log"
URL="http://127.0.0.1:$PORT/?bottomInset=80"
DOMAIN="gui/$(id -u)"

[ -x "$HERE/signalwall-helper" ] && [ -f "$HERE/wallpaper/index.html" ] || { echo "Run this from the unzipped SIGNAL-WALL-mac folder."; exit 1; }

echo "Installing SIGNAL//WALL to $DEST"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
# replace the program files but keep settings.json (what you chose on the settings page)
rm -rf "$DEST/signalwall-helper" "$DEST/wallpaper" "$DEST/uninstall.sh"
mkdir -p "$DEST" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cp -R "$HERE/signalwall-helper" "$HERE/wallpaper" "$HERE/uninstall.sh" "$DEST/"
# A browser-downloaded zip marks everything "quarantined"; the helper isn't notarised, so clear that flag.
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$DEST/signalwall-helper</string>
    <string>--root</string><string>$DEST/wallpaper</string>
    <string>--port</string><string>$PORT</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
launchctl bootstrap "$DOMAIN" "$PLIST"

for _ in $(seq 1 40); do
  curl -fs -o /dev/null "http://127.0.0.1:$PORT/api/now-playing" && break
  sleep 0.25
done
if ! curl -fs -o /dev/null "http://127.0.0.1:$PORT/api/now-playing"; then
  echo "The helper didn't start. Last lines of $LOG:"; tail -n 5 "$LOG" 2>/dev/null || true; exit 1
fi
echo "Helper running at http://127.0.0.1:$PORT/"

PLASH_PREFS="$HOME/Library/Containers/com.sindresorhus.Plash/Data/Library/Preferences/com.sindresorhus.Plash.plist"
if open -Ra Plash 2>/dev/null; then
  if [ -f "$PLASH_PREFS" ] && plutil -p "$PLASH_PREFS" 2>/dev/null | grep -q "127.0.0.1:$PORT"; then
    # already there (maybe with your own options in its address): leave it alone
    echo "Already in Plash (your settings there are unchanged)."
  else
    # Plash ignores add requests while its first-launch screen is up, so make sure it's running first
    pgrep -xq Plash || { open -a Plash; sleep 3; }
    enc=$(osascript -l JavaScript -e "encodeURIComponent('$URL')")
    open "plash:add?url=$enc&title=SIGNAL%2F%2FWALL"
    echo "Added to Plash. If it doesn't appear, add this website in Plash yourself: $URL"
  fi
else
  echo "Plash isn't installed. Get it free from the Mac App Store, then add this website in Plash:"
  echo "  $URL"
fi
cat <<MSG

Play something in Spotify or Music. The first time, macOS asks whether "signalwall-helper"
may control Spotify (or Music): click Allow. That's how it reads the song and album art.

Uninstall: bash "$DEST/uninstall.sh"
MSG

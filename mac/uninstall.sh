#!/bin/bash
# Removes the SIGNAL//WALL helper and its login item. Remove the website from Plash yourself.
LABEL="com.mnmilford.signalwall"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist" "$HOME/Library/Logs/SIGNAL-WALL.log"
rm -rf "$HOME/Library/Application Support/SIGNAL-WALL"
echo "SIGNAL//WALL helper removed. To also remove it from Plash, delete its website in Plash's menu."

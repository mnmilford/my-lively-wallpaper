#!/bin/bash
# One-line install of the latest Mac release:
#   curl -fsSL https://raw.githubusercontent.com/mnmilford/my-lively-wallpaper/main/mac/get.sh | bash
set -euo pipefail
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "Downloading the latest SIGNAL-WALL-mac.zip"
curl -fsSL https://github.com/mnmilford/my-lively-wallpaper/releases/latest/download/SIGNAL-WALL-mac.zip -o "$TMP/pkg.zip"
ditto -x -k "$TMP/pkg.zip" "$TMP"
bash "$TMP/SIGNAL-WALL-mac/install.sh"

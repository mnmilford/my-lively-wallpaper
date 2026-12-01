#!/bin/bash
# Builds the macOS package: dist/SIGNAL-WALL-mac.zip
#   signalwall-helper  universal (Apple silicon + Intel) local server that reads Spotify / Music
#   wallpaper/         the same web wallpaper Lively uses
#   install.sh, uninstall.sh, README.txt
#
# Usage: mac/build.sh [version]     (needs Xcode or the Command Line Tools: xcode-select --install)
# Releases are built the same way by .github/workflows/release.yml when a version tag is pushed.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${1:-dev}"
OUT=dist/mac
PKG="$OUT/SIGNAL-WALL-mac"
BUILD="$OUT/build"
rm -rf "$OUT" dist/SIGNAL-WALL-mac.zip
mkdir -p "$PKG" "$BUILD"

# stamp the version into the source and the embedded Info.plist
cp mac/helper/*.swift "$BUILD/"
sed "s/^let version = .*/let version = \"$VERSION\"/" mac/helper/main.swift > "$BUILD/main.swift"
cp mac/helper/Info.plist "$BUILD/Info.plist"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$BUILD/Info.plist"

for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12" \
    -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$BUILD/Info.plist" \
    -o "$BUILD/helper-$arch" "$BUILD"/*.swift
done
lipo -create -output "$PKG/signalwall-helper" "$BUILD/helper-arm64" "$BUILD/helper-x86_64"
# Releases are signed with the project's certificate (CI: mac/ci-import-cert.sh sets SIGN_IDENTITY), so the
# signature identity, and with it the permissions people granted, stays the same across updates.
# Local builds without it are ad-hoc signed: they run fine, but macOS treats each build as a new app.
# Not notarised either way, see install.sh.
if [ -n "${SIGN_IDENTITY:-}" ]; then
  codesign --force --sign "$SIGN_IDENTITY" ${SIGN_KEYCHAIN:+--keychain "$SIGN_KEYCHAIN"} \
    --identifier com.mnmilford.signalwall.helper "$PKG/signalwall-helper"
else
  echo "No SIGN_IDENTITY: ad-hoc signing (permissions won't carry over to other builds)"
  codesign --force --sign - --identifier com.mnmilford.signalwall.helper "$PKG/signalwall-helper"
fi
codesign --verify --strict "$PKG/signalwall-helper"
codesign -d -r- "$PKG/signalwall-helper" 2>&1 | grep designated

cp -R wallpaper "$PKG/wallpaper"
# LivelyProperties.json stays: the settings page builds its controls from it
rm -f "$PKG/wallpaper/LivelyInfo.json"
find "$PKG" -name .DS_Store -delete
cp mac/install.sh mac/uninstall.sh mac/README.txt "$PKG/"
chmod +x "$PKG"/*.sh "$PKG/signalwall-helper"

ditto -c -k --keepParent "$PKG" dist/SIGNAL-WALL-mac.zip
echo "Built dist/SIGNAL-WALL-mac.zip ($VERSION)"

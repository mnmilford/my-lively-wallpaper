#!/bin/bash
# CI only (GitHub Actions, macOS runner): makes the release signing certificate available to codesign.
#
# The helper is signed with one long-lived self-signed certificate ("SIGNAL-WALL Code Signing"), kept in
# the repo secrets MAC_SIGN_P12 (base64 .p12) and MAC_SIGN_PASSWORD. Because every release carries the
# same signature identity, macOS keeps the permissions people granted (system audio recording, control
# of Spotify / Music) across updates. Ad-hoc signing changes identity with every build, so they reset.
#
# Puts the certificate in a temporary keychain, trusts it for code signing on this throwaway runner
# (codesign refuses untrusted identities), and exports SIGN_IDENTITY / SIGN_KEYCHAIN for mac/build.sh.
# Without the secrets (e.g. a fork) it does nothing and build.sh falls back to ad-hoc signing.
set -euo pipefail
if [ -z "${MAC_SIGN_P12:-}" ]; then echo "No signing certificate configured: the helper will be ad-hoc signed."; exit 0; fi

KC="$RUNNER_TEMP/signing.keychain-db"
KCPW="$(uuidgen)"
security create-keychain -p "$KCPW" "$KC"
security set-keychain-settings -lut 3600 "$KC"
security unlock-keychain -p "$KCPW" "$KC"
echo "$MAC_SIGN_P12" | base64 --decode > "$RUNNER_TEMP/sign.p12"
security import "$RUNNER_TEMP/sign.p12" -k "$KC" -P "$MAC_SIGN_PASSWORD" -T /usr/bin/codesign >/dev/null
rm -f "$RUNNER_TEMP/sign.p12"
security set-key-partition-list -S apple-tool:,apple: -s -k "$KCPW" "$KC" >/dev/null
security list-keychains -d user -s "$KC" $(security list-keychains -d user | tr -d '"')

security find-certificate -c "SIGNAL-WALL Code Signing" -p "$KC" > "$RUNNER_TEMP/sign.pem"
sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain "$RUNNER_TEMP/sign.pem"

HASH="$(security find-identity -v -p codesigning "$KC" | awk '/SIGNAL-WALL Code Signing/ { print $2; exit }')"
[ -n "$HASH" ] || { echo "Signing identity not usable"; security find-identity -p codesigning "$KC"; exit 1; }
echo "SIGN_IDENTITY=$HASH" >> "$GITHUB_ENV"
echo "SIGN_KEYCHAIN=$KC" >> "$GITHUB_ENV"
echo "Signing with SIGNAL-WALL Code Signing ($HASH)"

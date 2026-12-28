#!/bin/bash
set -euo pipefail
# Prepare a device bundle for third-party re-signing. No team or provisioning credentials are embedded.
app=Payload/Comps.app
test -x "$app/Comps"
test "$(plutil -extract DTPlatformName raw "$app/Info.plist")" = iphoneos
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = com.comps.studio
lipo "$app/Comps" -verify_arch arm64
plutil -convert xml1 "$app/Info.plist"
plutil -lint "$app/Info.plist"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict --verbose=2 "$app"
test -s "$app/_CodeSignature/CodeResources"
archive=Comps-Studio.ipa
test ! -e "$archive"
# Keep metadata first and omit Finder metadata and extended ZIP fields.
zip -q -X "$archive" Payload/ Payload/Comps.app/ "$app/Info.plist" "$app/Comps"
zip -q -X -r "$archive" Payload -x '*/.DS_Store' '*/._*' '*/Info.plist' '*/Comps'
unzip -tq "$archive"
tmp=$(mktemp -d)
unzip -q "$archive" -d "$tmp"
copy="$tmp/$app"
codesign --verify --strict --verbose=2 "$copy"
codesign --force --sign - --timestamp=none --identifier com.comps.resigningtest "$copy"
codesign --verify --strict --verbose=2 "$copy"
codesign --display --verbose=2 "$copy"
shasum -a 256 "$archive"

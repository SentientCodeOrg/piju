#!/usr/bin/env bash
# Builds a Release-configuration, App Store-signed .ipa from apps/mobile,
# ready for App Store Connect. With `--upload` the export goes straight to
# App Store Connect (TestFlight) through the API key; without it nothing is
# uploaded (see docs/handbook/workflow/phone-builds.md).
#
# Builds are local only, never EAS — see the store submission checklist and
# HANDOFF.md. Only one native build at a time on this machine.
set -euo pipefail

UPLOAD=0
[[ "${1:-}" == "--upload" ]] && UPLOAD=1

cd "$(dirname "${BASH_SOURCE[0]}")/.."
MOBILE_DIR="$(pwd)"
REPO_ROOT="$(git rev-parse --show-toplevel)"

# A store build is the release app, never the dev variant (app.config.js).
if [[ -n "${APP_VARIANT:-}" ]]; then
  echo "error: APP_VARIANT=$APP_VARIANT is set — unset it before a release build." >&2
  exit 1
fi

# ⚠️ A STORE BUILD IS BUILT FROM COMMITTED CODE, NOT A WORKING TREE. Widened
# to all of `apps/mobile` (app.json, plugins/, scripts/ themselves) and
# `package-lock.json` — not just `src/` — since a native setting the archive
# depends on lives in `app.json`/`plugins/` too. `ios/`, `android/` and this
# script's own `build-release-ios/` are gitignored, so `git status` never
# reports them regardless — but `apps/mobile/build-dd/` is NOT ignored (it is
# untracked, and `git status` shows it every time), so it is excluded by name
# below rather than assumed away.
if [[ -n "$(git -C "$REPO_ROOT" status --porcelain -- packages apps/mobile package-lock.json ':!apps/mobile/build-dd')" ]]; then
  echo "error: uncommitted changes under packages/, apps/mobile/, or package-lock.json — commit or stash them first." >&2
  git -C "$REPO_ROOT" status --porcelain -- packages apps/mobile package-lock.json ':!apps/mobile/build-dd' >&2
  exit 1
fi

TEAM_ID="$(node -p "require('./app.json').expo.ios.appleTeamId")"

# App Store Connect API key (gitignored `.env.local`, see the phone builds page):
# lets -allowProvisioningUpdates mint profiles with no Apple ID in Xcode.
AUTH=()
if [[ -f .env.local ]]; then
  set -a; source .env.local; set +a
  [[ -n "${ASC_KEY_ID:-}" ]] && AUTH=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi
[[ $UPLOAD == 0 || ${#AUTH[@]} -gt 0 ]] || { echo "error: --upload needs the ASC key in .env.local" >&2; exit 1; }
BUNDLE_ID="$(node -p "require('./app.json').expo.ios.bundleIdentifier")"

if [[ -z "$TEAM_ID" || "$TEAM_ID" == "undefined" ]]; then
  echo "error: app.json has no expo.ios.appleTeamId" >&2
  exit 1
fi

# Store builds need a build number above every earlier upload; app.config.js
# reads it, and the fingerprint ignores it. Override with PIJU_BUILD_NUMBER=n.
# The 2611 offset: history restarted at one commit after build 2611 had shipped.
# Never lower it; if history is rewritten again, raise it above the last upload.
export PIJU_BUILD_NUMBER="${PIJU_BUILD_NUMBER:-$((2611 + $(git -C "$REPO_ROOT" rev-list --count HEAD)))}"
echo "-- build number $PIJU_BUILD_NUMBER"

# ⚠️ ALWAYS PREBUILD, EVEN WHEN `ios/` ALREADY EXISTS — see
# release-android.sh's own note. `expo prebuild` is safe to repeat.
#
# ⚠️ `--clean`, NOT AN IN-PLACE REBUILD. `APP_VARIANT` is unset above, but a
# tree last prebuilt with it (an ordinary local dev prebuild) leaves a
# PiJuDev.xcodeproj, a dev bundle id and a dev app group behind that an
# in-place `expo prebuild` is not guaranteed to fully unwind — a store build
# has to start from a bare `ios/`, not patch over whatever is already there.
echo "-- prebuilding ios/"
npx expo prebuild -p ios --clean --no-install

# expo-dev-launcher adds two local-network keys and strips them again in a build
# phase, but that phase can run before Xcode writes the final Info.plist: build
# 2611 shipped with both. Drop them at the source; no release code uses them.
for key in NSBonjourServices NSLocalNetworkUsageDescription; do
  /usr/libexec/PlistBuddy -c "Delete :$key" ios/PiJu/Info.plist 2>/dev/null || true
done

echo "-- pod install"
(cd ios && LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install)

BUILD_DIR="$MOBILE_DIR/build-release-ios"
ARCHIVE_PATH="$BUILD_DIR/PiJu.xcarchive"
EXPORT_PATH="$BUILD_DIR/export"
mkdir -p "$BUILD_DIR"

EXPORT_OPTIONS="$BUILD_DIR/ExportOptions.plist"
cat > "$EXPORT_OPTIONS" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>app-store-connect</string>
  <key>teamID</key>
  <string>${TEAM_ID}</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>uploadSymbols</key>
  <true/>
  <key>destination</key>
  <string>$([[ $UPLOAD == 1 ]] && echo upload || echo export)</string>
</dict>
</plist>
PLIST

echo "-- xcodebuild archive (Release)"
(cd ios && xcodebuild -workspace PiJu.xcworkspace -scheme PiJu -configuration Release \
  -archivePath "$ARCHIVE_PATH" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} \
  DEVELOPMENT_TEAM="$TEAM_ID" archive)  # the share extension target names no team of its own

echo "-- xcodebuild -exportArchive"
# Apple's rsync first: Homebrew's 3.x refuses Xcode's `-E` and the export
# dies with "Copy failed". Only here, so pod install keeps Homebrew's ruby.
PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH" xcodebuild -exportArchive -archivePath "$ARCHIVE_PATH" -exportPath "$EXPORT_PATH" \
  -exportOptionsPlist "$EXPORT_OPTIONS" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"}

# Record the runtimeVersion this artefact actually shipped with. Under the
# fingerprint policy it is NOT in the embedded app.manifest (that holds only
# id, commitTime and assets): the build writes the hash to a `fingerprint`
# file beside it, which the client reads (`file:fingerprint`) — publish-update.sh (Phase 3) refuses to
# publish to a runtime with no line here (decision 5). Fail loudly rather
# than shipping an artefact nothing can ever publish an OTA to.
# Read from the ARCHIVE: an `--upload` export leaves no .ipa behind.
echo "-- recording shipped runtimeVersion"
RUNTIME_VERSION="$(cat "$ARCHIVE_PATH"/Products/Applications/*.app/EXUpdates.bundle/fingerprint 2>/dev/null | tr -d '[:space:]' || true)"
[[ "$RUNTIME_VERSION" =~ ^[0-9a-f]{40}$ ]] || RUNTIME_VERSION=""
if [[ -z "$RUNTIME_VERSION" ]]; then
  echo "error: could not read runtimeVersion from EXUpdates.bundle/fingerprint in $ARCHIVE_PATH — is expo-updates installed and configured?" >&2
  exit 1
fi
mkdir -p -m 700 "$HOME/.piju-ota"
GIT_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
printf 'ios\t%s\t%s\t%s\n' "$RUNTIME_VERSION" "$GIT_SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$HOME/.piju-ota/shipped.tsv"
echo "Recorded: ios $RUNTIME_VERSION $GIT_SHA"

echo
if [[ $UPLOAD == 1 ]]; then
  echo "(bundle $BUNDLE_ID, team $TEAM_ID) — uploaded; TestFlight offers it once App Store Connect has processed it."
else
  echo "Built: $(find "$EXPORT_PATH" -maxdepth 1 -name '*.ipa' | head -1)"
  echo "(bundle $BUNDLE_ID, team $TEAM_ID) — nothing was uploaded. Run again with --upload, or use Transporter."
fi

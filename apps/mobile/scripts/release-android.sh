#!/usr/bin/env bash
# Builds a signed Release .aab from apps/mobile, ready for Play Console
# upload. Never uploads it. Needs a real upload keystore configured per
# docs/handbook/workflow/phone-builds.md and
# plugins/with-android-release-signing.js — this script fails loudly (via
# Gradle's own guard) rather than falling back to the debug keystore.
#
# Builds are local only, never EAS. Only one native build at a time on this
# machine — JDK 17 only.
set -euo pipefail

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

# Store builds need a build number above every earlier upload; app.config.js
# reads it, and the fingerprint ignores it. Override with PIJU_BUILD_NUMBER=n.
# The 2611 offset: history restarted at one commit after build 2611 had shipped.
# Never lower it; if history is rewritten again, raise it above the last upload.
export PIJU_BUILD_NUMBER="${PIJU_BUILD_NUMBER:-$((2611 + $(git -C "$REPO_ROOT" rev-list --count HEAD)))}"
echo "-- build number $PIJU_BUILD_NUMBER"

# ⚠️ ALWAYS PREBUILD, EVEN WHEN `android/` ALREADY EXISTS. `ios/`/`android/`
# are gitignored and regenerated wholesale by `expo prebuild`; skipping it
# because the directory happens to be present would build from a STALE
# native project — missing a plugin added since, or an `app.json` version
# bump — while looking like an ordinary rebuild. `expo prebuild` is safe to
# repeat.
#
# ⚠️ `--clean`, NOT AN IN-PLACE REBUILD — same reasoning as release-ios.sh.
# `APP_VARIANT` is unset above, but a tree last prebuilt with it (an ordinary
# local dev prebuild) leaves the dev applicationId (`app.piju.mobile.dev`)
# behind that an in-place `expo prebuild` is not guaranteed to fully unwind.
echo "-- prebuilding android/"
npx expo prebuild -p android --clean --no-install

# ⚠️ AND VERIFY THE PLUGIN ACTUALLY RAN. A silent expo-prebuild regression —
# a plugin renamed, reordered past a mod stage that no longer matches, or
# simply dropped from app.json — would otherwise produce a build.gradle that
# happily falls back to the debug keystore, exactly the failure this whole
# script exists to prevent.
if ! grep -q 'with-android-release-signing.js' "$MOBILE_DIR/android/app/build.gradle"; then
  echo "error: android/app/build.gradle carries no with-android-release-signing.js marker after prebuild." >&2
  echo "       Check app.json's plugins list and plugins/with-android-release-signing.js." >&2
  exit 1
fi

# ⚠️ JDK 17, FORCED — NOT A FALLBACK. A stray JAVA_HOME (JDK 21 from another
# tool on this machine, say) fails deep inside Gradle's own toolchain
# resolution with a message that names neither JDK version nor this script;
# checking it here, once, up front, is the whole of the handbook's own
# "JDK 17 only" rule made into something that actually stops the build.
JDK17_HOME="${JDK17_HOME:-/opt/homebrew/opt/openjdk@17}"

if [[ ! -x "$JDK17_HOME/bin/java" ]]; then
  echo "error: no java at $JDK17_HOME/bin/java (see docs/handbook/workflow/phone-builds.md, Android)." >&2
  exit 1
fi

export JAVA_HOME="$JDK17_HOME"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"

JAVA_VERSION_LINE="$("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"
if [[ "$JAVA_VERSION_LINE" != *'"17.'* ]]; then
  echo "error: $JAVA_HOME is not JDK 17 (reports: $JAVA_VERSION_LINE)." >&2
  exit 1
fi

echo "-- gradlew bundleRelease"
(cd android && ./gradlew bundleRelease)

AAB="$(find "$MOBILE_DIR/android/app/build/outputs/bundle/release" -maxdepth 1 -name '*.aab' | head -1)"

# Record the runtimeVersion this artefact actually shipped with. Under the
# fingerprint policy it is NOT in the embedded app.manifest (that holds only
# id, commitTime and assets): the build writes the hash to a `fingerprint`
# file beside it, which the client reads (`file:fingerprint`) — publish-update.sh (Phase 3) refuses to
# publish to a runtime with no line here (decision 5). Fail loudly rather
# than shipping an artefact nothing can ever publish an OTA to.
echo "-- recording shipped runtimeVersion"
# ⚠️ `|| true` ON THE WHOLE PIPELINE — without it, a missing manifest makes
# `unzip -p` exit non-zero, `pipefail` fails the pipeline even though `node`
# itself succeeded, and `set -e` exits the script before the friendly error
# below is ever reached. See release-ios.sh's own note on this trap.
RUNTIME_VERSION="$(unzip -p "$AAB" "base/assets/fingerprint" 2>/dev/null | tr -d '[:space:]' || true)"
[[ "$RUNTIME_VERSION" =~ ^[0-9a-f]{40}$ ]] || RUNTIME_VERSION=""
if [[ -z "$RUNTIME_VERSION" ]]; then
  echo "error: could not read runtimeVersion from base/assets/fingerprint inside $AAB — is expo-updates installed and configured?" >&2
  exit 1
fi
mkdir -p -m 700 "$HOME/.piju-ota"
GIT_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
printf 'android\t%s\t%s\t%s\n' "$RUNTIME_VERSION" "$GIT_SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$HOME/.piju-ota/shipped.tsv"
echo "Recorded: android $RUNTIME_VERSION $GIT_SHA"

echo
echo "Built: $AAB"
echo "Nothing was uploaded. Upload it yourself through the Play Console (versionCode = build number above) —"
echo "see dev-docs/2026-09-24-store-submission-checklist.md."

#!/usr/bin/env bash
# Local macOS release: mirrors .github/workflows/desktop-release.yml, but signs
# and notarizes with the login Keychain and the `piju` notarytool profile.
#
#   release-local.sh desktop-vX.Y.Z                 build + verify (a local beta)
#   release-local.sh desktop-vX.Y.Z --publish       ... then publish to the server
#   release-local.sh desktop-vX.Y.Z --publish-only  publish an already verified output
#   flags: --force (replace an existing output dir once the new one verifies),
#          --skip-tests (quick rebuild; such an output refuses to publish),
#          --allow-untested (publish a --skip-tests output anyway)
#
# Builds from a clean git worktree of the tag, never the shared working tree.
# Secrets come from ../.local-signing/, beside the checkout, and are passed by
# environment variable only to the commands that need them.
set -euo pipefail

usage() { echo "Usage: $0 desktop-vX.Y.Z [--publish | --publish-only] [--force] [--skip-tests] [--allow-untested]" >&2; exit 2; }
die() { echo "ERROR: $*" >&2; exit 1; }
step() { printf '\n==> %s\n' "$*"; }

tag=${1:-}; [[ $tag =~ ^desktop-v[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage
shift
publish=false; publish_only=false; force=false; skip_tests=false; allow_untested=false
for arg in "$@"; do
  case $arg in
    --publish) publish=true ;;
    --publish-only) publish_only=true ;;
    --force) force=true ;;
    --skip-tests) skip_tests=true ;;
    --allow-untested) allow_untested=true ;;
    *) usage ;;
  esac
done
version=${tag#desktop-v}

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd -- "$script_dir/../../.." && pwd)
cd "$repo"
target="$repo/apps/desktop/src-tauri/target"
out="$target/release-local/$tag"
# Outside the repo so node resolution can never fall back to the primary's node_modules.
wroot="${repo%/*}/.piju-release-worktree"
work="$wroot/$tag"
tree="$work/tree"
newout="$out.new"
tmp="$work/tmp"
signing="$repo/../.local-signing"
endpoint=https://releases.piju.app/api/desktop/releases/latest
base_url="https://releases.piju.app/desktop/releases/$tag"
files=(latest.json checksums.json macos-universal.dmg macos-universal.app.tar.gz)

check_remote_tag() { # the published bits must come from the tag everyone else sees
  local remote local_sha
  remote=$(git ls-remote --tags origin "refs/tags/$tag^{}" | awk '{print $1}')
  [[ -n $remote ]] || remote=$(git ls-remote --tags origin "refs/tags/$tag" | awk '{print $1}')
  local_sha=$(git rev-parse "$tag^{commit}")
  [[ -n $remote && $remote == "$local_sha" ]] || die "origin's $tag ($remote) differs from the local tag ($local_sha); push or fix the tag"
}
publish_now() {
  cd "$repo"
  if grep -qx skipped-tests "$out/.verified" && ! $allow_untested; then
    die "$out was built with --skip-tests; rebuild with tests or pass --allow-untested"
  fi
  check_remote_tag
  step "Publishing $tag to the PiJu server"
  for f in "${files[@]}"; do [[ -f $out/$f ]] || die "$out/$f is missing"; done
  bash "$script_dir/publish-server.sh" "$tag" --from "$out"
}

if $publish_only; then
  [[ -f $out/.verified ]] || die "$out has no .verified marker; run without --publish-only first"
  publish_now
  exit 0
fi

# ---- cleanup ---------------------------------------------------------------
mounted=false; caffeinate_pid=; tests_ran=false; built=false
cleanup() {
  set +e
  $tests_ran && [[ -d $tree ]] && (cd "$tree" && php artisan piju:test-db prune --base=piju_test_desktop_release --yes) >/dev/null 2>&1
  $built || rm -rf -- "$newout"
  $mounted && hdiutil detach "$tmp/mnt" -force >/dev/null 2>&1
  [[ -n $caffeinate_pid ]] && kill "$caffeinate_pid" 2>/dev/null
  if [[ -d $tree ]]; then git -C "$repo" worktree remove --force "$tree" >/dev/null 2>&1; fi
  rm -rf -- "$work"
  rmdir "$wroot" 2>/dev/null
  git -C "$repo" worktree prune
}

# ---- pre-flight ------------------------------------------------------------
step "Pre-flight"
[[ $(uname) == Darwin ]] || die "macOS only"
for f in apple-signing-identity updater.key updater-password updater.key.pub; do
  [[ -s $signing/$f ]] || die "$signing/$f is missing or empty"
done
command -v minisign >/dev/null || die "minisign is not installed: brew install minisign"
git rev-parse -q --verify "refs/tags/$tag^{commit}" >/dev/null || die "tag $tag does not exist locally"
tagged() { git show "$tag:$1"; }
json_version() { node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).version'; }
[[ $(tagged apps/desktop/package.json | json_version) == "$version" ]] || die "package.json version differs from $tag"
[[ $(tagged apps/desktop/src-tauri/tauri.conf.json | json_version) == "$version" ]] || die "tauri.conf.json version differs from $tag"
[[ $(tagged apps/desktop/src-tauri/Cargo.toml | grep -m1 '^version = ' | cut -d'"' -f2) == "$version" ]] || die "Cargo.toml version differs from $tag"
identity=$(<"$signing/apple-signing-identity")
[[ -n $identity && $identity != - ]] || die "apple-signing-identity must name a Developer ID Application identity"
security find-identity -v -p codesigning | grep -F "\"$identity\"" >/dev/null || die "identity not found in the keychain (security find-identity -v -p codesigning)"
# Notary auth: an App Store Connect API key if all three files exist, else the keychain profile.
mobile_env="$repo/apps/mobile/.env.local"
if [[ -s $signing/notary-api-key.p8 && -s $signing/notary-api-key-id && -s $signing/notary-api-issuer ]]; then
  notary_auth=(--key "$signing/notary-api-key.p8" --key-id "$(<"$signing/notary-api-key-id")" --issuer "$(<"$signing/notary-api-issuer")")
elif [[ -s $mobile_env ]] && (set -a; source "$mobile_env"; [[ -s ${ASC_KEY_PATH:-} && -n ${ASC_KEY_ID:-} && -n ${ASC_ISSUER_ID:-} ]]); then
  # The phone builds' App Store Connect key (Team key, Admin) notarises too.
  notary_auth=($(set -a; source "$mobile_env"; printf '%s\n' --key "$ASC_KEY_PATH" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID"))
else
  notary_auth=(--keychain-profile piju)
fi
xcrun notarytool history "${notary_auth[@]}" >/dev/null 2>&1 || die "notarytool auth does not work (API key files in ../.local-signing, or: xcrun notarytool store-credentials piju)"
if $publish; then check_remote_tag; fi
[[ -f $repo/.env ]] || die "$repo/.env is missing"
if [[ -e $out ]] && ! $force; then die "$out exists; pass --force to replace it"; fi
if ! $skip_tests; then
  nc -z 127.0.0.1 5434 || die "test cluster is not up on 5434: docker compose up -d db-test"
fi

# The work dir is the lock: mkdir is atomic. The trap comes only after we own it,
# so a refused second run can never delete a running one's worktree.
mkdir -p "$wroot"
mkdir "$work" 2>/dev/null || die "another release is running, or a stale one: remove $work"
trap cleanup EXIT
rm -rf -- "$newout"

# Long builds must survive the display sleeping.
caffeinate -i -w $$ & caffeinate_pid=$!; disown

# ---- clean worktree of the tag ---------------------------------------------
step "Worktree of $tag"
mkdir -p "$tmp"
git worktree add --detach "$tree" "$tag"
cp "$repo/.env" "$tree/.env"
chmod 600 "$tree/.env"
cd "$tree"
# Fail early if the changelog has no notes for this version (verify needs them).
RELEASE_V=$version node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { releaseNotes } from "./apps/desktop/scripts/release.mjs";
  releaseNotes(readFileSync("apps/desktop/CHANGELOG.md", "utf8"), process.env.RELEASE_V);'

# A real install, not a symlink: workspace links (@piju/core, @piju/ui) must
# point at THIS tree, and a symlinked vendor/ would autoload the primary's app/.
step "Dependencies (composer install, npm ci)"
composer install --no-interaction --prefer-dist --no-scripts
npm ci --ignore-scripts

export CARGO_TARGET_DIR="$target"   # the one shared target (AGENTS.md)
# Local notarization goes through the keychain profile, never Tauri's env creds.
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH \
      APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD KEYCHAIN_PASSWORD

# ---- tests (sequential; the CI "checks" job) --------------------------------
if $skip_tests; then
  echo "WARNING: --skip-tests: nothing below was tested for this build" >&2
else
  step "Tests"
  tests_ran=true
  npm run generate:shared
  npm run test:core
  npm run desktop:test
  npm run typecheck:desktop
  node --test apps/desktop/scripts/release.test.mjs apps/desktop/scripts/bump-version.test.mjs
  cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
  PIJU_TEST_SUFFIX=desktop_release php vendor/bin/phpunit \
    tests/Feature/ApiContractTest.php tests/Feature/TaskSyncFeedTest.php \
    tests/Feature/SyncCursorTest.php tests/Feature/TranslationsAgreeTest.php
fi

# ---- build ------------------------------------------------------------------
step "Universal build (signed, not yet notarized)"
rustup target add aarch64-apple-darwin x86_64-apple-darwin
UPDATER_PUBLIC_KEY=$(<"$signing/updater.key.pub") UPDATER_ENDPOINT=$endpoint RELEASE_TAG=$tag \
  node apps/desktop/scripts/release.mjs prepare apps/desktop/src-tauri/release.conf.json
bundle="$target/universal-apple-darwin/release/bundle"
app="$bundle/macos/PiJu.app"
archive="$bundle/macos/PiJu.app.tar.gz"   # made below from the stapled app, not by Tauri
dmg="$bundle/dmg/PiJu_${version}_universal.dmg"
rm -rf -- "$bundle/macos" "$bundle/dmg"
# Tauri's own updater archive is skipped (and so is the updater key): it would be
# built before stapling. The key is used only by `tauri signer sign` below.
CARGO_BUILD_JOBS=1 APPLE_SIGNING_IDENTITY=$identity \
  npm run tauri --workspace=piju-desktop -- build --target universal-apple-darwin --bundles app \
    --config src-tauri/release.conf.json --config '{"bundle":{"createUpdaterArtifacts":false}}'
[[ -d $app ]] || die "build did not produce $app"

check_app() { # path; the CI checks, for the app wherever it sits
  codesign --verify --deep --strict "$1"
  xcrun stapler validate "$1"
  spctl --assess --type execute "$1"
  lipo "$1/Contents/MacOS/piju-desktop" -verify_arch arm64
  lipo "$1/Contents/MacOS/piju-desktop" -verify_arch x86_64
}
notarize() { # file: submit, wait, require Accepted
  local json status id
  json=$(xcrun notarytool submit "$1" "${notary_auth[@]}" --wait --output-format json) || true
  status=$(printf '%s' "$json" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).status' 2>/dev/null) || true
  id=$(printf '%s' "$json" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).id' 2>/dev/null) || true
  if [[ $status != Accepted ]]; then
    [[ -n $id ]] && xcrun notarytool log "$id" "${notary_auth[@]}" || true
    die "notarization of $(basename "$1") ended as '${status:-unknown}'"
  fi
}

step "Verify signature and architectures"
codesign --verify --deep --strict "$app"
lipo "$app/Contents/MacOS/piju-desktop" -verify_arch arm64
lipo "$app/Contents/MacOS/piju-desktop" -verify_arch x86_64

step "Notarize and staple the app"
ditto -c -k --keepParent "$app" "$tmp/PiJu.zip"
notarize "$tmp/PiJu.zip"
rm -f "$tmp/PiJu.zip"
xcrun stapler staple "$app"
check_app "$app"

step "Rebuild and re-sign the updater archive from the stapled app"
rm -f "$archive" "$archive.sig"
COPYFILE_DISABLE=1 tar -czf "$archive" -C "$bundle/macos" PiJu.app
TAURI_SIGNING_PRIVATE_KEY=$(<"$signing/updater.key") \
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(<"$signing/updater-password") \
  npm exec --workspace=piju-desktop -- tauri signer sign --app-version "$version" "$archive"
[[ -s $archive.sig ]] || die "updater signature was not written"

step "DMG from the stapled app, then sign, notarize, staple"
mkdir -p "$tmp/dmgroot" "$bundle/dmg"
ditto "$app" "$tmp/dmgroot/PiJu.app"
ln -s /Applications "$tmp/dmgroot/Applications"
hdiutil create -volname PiJu -srcfolder "$tmp/dmgroot" -ov -format UDZO "$dmg"
codesign --sign "$identity" --timestamp "$dmg"
notarize "$dmg"
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature "$dmg"

step "Verify the shipped DMG and updater archive"
mkdir "$tmp/mnt"
hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$tmp/mnt"; mounted=true
check_app "$tmp/mnt/PiJu.app"
hdiutil detach "$tmp/mnt"; mounted=false
mkdir "$tmp/updater"
tar -xzf "$archive" -C "$tmp/updater"
codesign --verify --deep --strict "$tmp/updater/PiJu.app"
xcrun stapler validate "$tmp/updater/PiJu.app"

# ---- collect and verify metadata ---------------------------------------------
step "Collect and verify (minisign, checksums, latest.json)"
node apps/desktop/scripts/release.mjs collect "$bundle" macos "$newout"
UPDATER_PUBLIC_KEY=$(<"$signing/updater.key.pub") UPDATER_ENDPOINT=$endpoint \
RELEASE_VERSION=$version RELEASE_TAG=$tag RELEASE_BASE_URL=$base_url \
  node apps/desktop/scripts/release.mjs verify "$newout"
cp "$dmg" "$newout/"
if $skip_tests; then echo skipped-tests > "$newout/.verified"; else echo tested > "$newout/.verified"; fi
rm -rf -- "$out"
mv "$newout" "$out"
built=true

step "Built and verified $tag"
echo "Output: $out"
echo "DMG to test: $out/$(basename "$dmg")"

if $publish; then
  publish_now
else
  echo "Not published. To publish: bash $0 $tag --publish-only"
fi

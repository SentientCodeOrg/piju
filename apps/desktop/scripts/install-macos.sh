#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
desktop_dir=$(cd -- "$script_dir/.." && pwd)
repository_dir=$(cd -- "$desktop_dir/../.." && pwd)
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--dev" ) ]]; then
  echo "Usage: $0 [--dev]" >&2
  exit 2
fi
dev=false
if [[ ${1:-} == --dev ]]; then dev=true; fi
app_name="PiJu"
if $dev; then app_name="PiJu Dev"; fi
destination="/Applications/$app_name.app"

if [[ ! -x "$repository_dir/node_modules/.bin/tauri" ]]; then
  (
    cd "$repository_dir"
    npm ci --ignore-scripts
  )
fi

cd "$desktop_dir"
target_dir="$desktop_dir/src-tauri/target"
export CARGO_TARGET_DIR="$target_dir"

identity_file="$repository_dir/../.local-signing/apple-signing-identity"
if [[ -z "${APPLE_SIGNING_IDENTITY:-}" && -s "$identity_file" ]]; then
  export APPLE_SIGNING_IDENTITY="$(<"$identity_file")"
fi

# Cold macOS release races proc-macro artifacts unless cargo is single-job.
# Notarization belongs to the distributable DMG in the release workflow.
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
build_args=(build --bundles app)
if $dev; then
  export VITE_PIJU_DESKTOP_DEV=1
  build_args+=(--config src-tauri/tauri.dev.conf.json)
fi
CARGO_BUILD_JOBS=1 npm run tauri -- "${build_args[@]}"

app_path="$target_dir/release/bundle/macos/$app_name.app"

if [[ ! -d "$app_path" ]]; then
  echo "Build completed without producing $app_path" >&2
  exit 1
fi

# sudo only when this user cannot write the swap: /Applications is admin-writable,
# and an app installed by this user is theirs to replace.
as_installer() {
  if [[ -w /Applications && ( ! -e "$destination" || -O "$destination" ) ]]; then "$@"; else sudo "$@"; fi
}

candidate="/Applications/.$app_name.installing.app"
if [[ -e "$candidate" ]]; then
  echo "Remove the stale install candidate $candidate before retrying" >&2
  exit 1
fi
as_installer ditto "$app_path" "$candidate"
codesign --verify --deep --strict "$candidate"
if [[ -e "$destination" ]]; then
  backup="/Applications/$app_name.previous.$(date +%s).app"
  if [[ -e "$backup" ]]; then
    echo "Existing backup $backup; retry in a moment" >&2
    exit 1
  fi
  as_installer mv "$destination" "$backup"
fi
if ! as_installer mv "$candidate" "$destination"; then
  if [[ -n "${backup:-}" ]]; then as_installer mv "$backup" "$destination"; fi
  exit 1
fi
# The backup only guards the swap above; once the new app is in place it goes to the bin.
if [[ -n "${backup:-}" ]]; then
  as_installer mv "$backup" "$HOME/.Trash/"
  echo "Previous app moved to the bin"
fi
open -n "$destination"

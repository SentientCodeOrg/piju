#!/usr/bin/env bash
# Signs and publishes an OTA update over Tailscale SSH to `piju:ota publish`.
# dev-docs/2026-09-25-phone-ota-updates.md, decisions 5, 7-9, 13-15, 18 and
# Phase 3's own Flow section.
#
# Usage:
#   publish-update.sh [--platform ios|android ...] [--dry-run]
#   publish-update.sh --republish <update-id> [--dry-run]
#   publish-update.sh --to-embedded [--platform ios|android ...] [--dry-run]
#
# The private key never leaves this Mac — only ota-sign.mjs reads it.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
MOBILE_DIR="$(pwd)"
REPO_ROOT="$(git rev-parse --show-toplevel)"

# An OTA update is for the release runtime, never the dev variant (app.config.js) —
# it never checks for updates at all (updates.enabled: false).
if [[ -n "${APP_VARIANT:-}" ]]; then
  echo "error: APP_VARIANT=$APP_VARIANT is set — unset it before publishing an OTA update." >&2
  exit 1
fi

PLATFORMS=()
REPUBLISH_ID=""
TO_EMBEDDED=0
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --platform) PLATFORMS+=("$2"); shift 2 ;;
    --republish) REPUBLISH_ID="$2"; shift 2 ;;
    --to-embedded) TO_EMBEDDED=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "error: unknown argument $1" >&2; exit 1 ;;
  esac
done

if [[ ${#PLATFORMS[@]} -eq 0 ]]; then
  PLATFORMS=(ios android)
fi

for p in "${PLATFORMS[@]}"; do
  if [[ "$p" != "ios" && "$p" != "android" ]]; then
    echo "error: --platform must be ios or android, got \"$p\"" >&2
    exit 1
  fi
done

# ⚠️ COMMITTED-TREE GUARD, LIKE THE RELEASE SCRIPTS' OWN — an OTA is a JS
# publish of exactly what is on disk; publishing a dirty tree would ship code
# nobody can reproduce or roll back to from git history.
if [[ -n "$(git -C "$REPO_ROOT" status --porcelain -- packages apps/mobile package-lock.json ':!apps/mobile/build-dd')" ]]; then
  echo "error: uncommitted changes under packages/, apps/mobile/, or package-lock.json — commit or stash them first." >&2
  git -C "$REPO_ROOT" status --porcelain -- packages apps/mobile package-lock.json ':!apps/mobile/build-dd' >&2
  exit 1
fi

if [[ -f .env.local ]]; then
  set -a; source .env.local; set +a
fi

if [[ -z "${OTA_PRIVATE_KEY_PATH:-}" ]]; then
  echo "error: OTA_PRIVATE_KEY_PATH is not set (see apps/mobile/.env.local)." >&2
  exit 1
fi
if [[ ! -f "$OTA_PRIVATE_KEY_PATH" ]]; then
  echo "error: no private key at $OTA_PRIVATE_KEY_PATH" >&2
  exit 1
fi

# ⚠️ THE KEY'S OWN PERMISSIONS, CHECKED HERE — the same custody the ASC
# `.p8` gets (decision 9). A mode wider than 600 means another account on
# this Mac can read the private key, which no `chmod` anywhere else in this
# script or the OS's own key generation guarantees on its own.
KEY_MODE="$(stat -f '%Lp' "$OTA_PRIVATE_KEY_PATH" 2>/dev/null || stat -c '%a' "$OTA_PRIVATE_KEY_PATH")"
if [[ "$KEY_MODE" != "600" ]]; then
  echo "error: $OTA_PRIVATE_KEY_PATH is mode $KEY_MODE, not 600 — chmod 600 it before publishing." >&2
  exit 1
fi

SHIPPED_TSV="${OTA_SHIPPED_TSV:-$HOME/.piju-ota/shipped.tsv}"
mkdir -p "$HOME/.piju-ota"
chmod 700 "$HOME/.piju-ota"
EXPORTS_DIR="$HOME/.piju-ota/exports"
mkdir -p -m 700 "$EXPORTS_DIR"

GIT_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
PUBLISH_CMD="${OTA_PUBLISH_CMD:-ssh piju-server docker exec -i -u www-data piju-app php artisan piju:ota publish}"

# ⚠️ ONE TRAP, SET ONCE, OVER A LIST THAT GROWS — a later `trap ... EXIT`
# would silently REPLACE this one rather than stack with it, so every temp
# directory this script ever creates (the export dir, each tar's own
# directory) is appended to CLEANUP_DIRS instead of getting its own trap.
CLEANUP_DIRS=()
# bash 3.2 + `set -u`: an EMPTY array's "${A[@]}" is "unbound", hence the `+` guard.
trap 'rm -rf ${CLEANUP_DIRS[@]+"${CLEANUP_DIRS[@]}"}' EXIT

now_iso() { node -e "console.log(new Date().toISOString())"; }
new_uuid() { node -e "console.log(require('crypto').randomUUID())"; }

# Prints the fingerprint for one platform, or exits non-zero with the
# fingerprint tool's own stderr shown — a bare failure here named neither the
# platform nor what actually went wrong.
resolve_runtime() {
  local platform="$1"
  local err_log
  err_log="$(mktemp)"
  CLEANUP_DIRS+=("$err_log")
  local hash
  if ! hash="$(DEVELOPER_DIR=/Library/Developer/CommandLineTools \
    npx expo-updates fingerprint:generate --platform "$platform" 2>"$err_log" \
    | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const j=JSON.parse(d);if(!j.hash)throw new Error('no hash in fingerprint output');process.stdout.write(j.hash);})")"; then
    echo "error: could not resolve the $platform runtime fingerprint:" >&2
    cat "$err_log" >&2
    return 1
  fi
  echo "$hash"
}

# Refuses (decision 5) a platform/runtime with no line in shipped.tsv.
runtime_is_shipped() {
  local platform="$1" runtime="$2"
  [[ -f "$SHIPPED_TSV" ]] && awk -F'\t' -v p="$platform" -v r="$runtime" '$1==p && $2==r { found=1 } END { exit !found }' "$SHIPPED_TSV"
}

# ⚠️ NO ASSOCIATIVE ARRAYS — the system `/usr/bin/env bash` on this Mac is
# 3.2 (macOS ships no newer one), which has none. Two plain variables named
# by platform stand in for a `{ios: ..., android: ...}` map.
runtime_var() { echo "RUNTIME_$(echo "$1" | tr '[:lower:]' '[:upper:]')"; }

publish_tar() {
  local tar="$1"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "-- dry-run: not publishing $tar"
    return 0
  fi
  echo "-- publishing $(basename "$(dirname "$tar")")"
  $PUBLISH_CMD < "$tar"
}

# ---------------------------------------------------------------------------
# --republish <update-id>: re-sign a prior export's own assets under a new id
# and a later commitTime (decision 15). Never re-derives anything from a
# fresh `expo export` — a rollback must reproduce exactly the bytes it once
# shipped, not "whatever the working tree currently builds".
# ---------------------------------------------------------------------------
if [[ -n "$REPUBLISH_ID" ]]; then
  OLD_DIR="$EXPORTS_DIR/$REPUBLISH_ID"
  if [[ ! -f "$OLD_DIR/manifest.json" || ! -f "$OLD_DIR/meta.json" ]]; then
    echo "error: no export found at $OLD_DIR" >&2
    exit 1
  fi

  PLATFORM="$(node -pe "JSON.parse(require('fs').readFileSync('$OLD_DIR/meta.json')).platform")"
  NEW_ID="$(new_uuid)"
  NEW_COMMIT_TIME="$(now_iso)"
  NEW_DIR="$EXPORTS_DIR/$NEW_ID"
  TAR_DIR="$(mktemp -d)"
  CLEANUP_DIRS+=("$TAR_DIR")
  TAR="$TAR_DIR/update.tar"

  # ⚠️ A DRY RUN WRITES NO EXPORT AT ALL — not even under a "dry-run-<id>"
  # name — so `~/.piju-ota/exports/` only ever holds tarballs this script
  # actually published, and `--republish` never finds a dry run masquerading
  # as a real one.
  EXPORT_TO_ARGS=()
  [[ "$DRY_RUN" -eq 0 ]] && EXPORT_TO_ARGS=(--export-to "$NEW_DIR")

  node scripts/ota-sign.mjs resign \
    --from-manifest "$OLD_DIR/manifest.json" \
    --from-assets "$OLD_DIR/assets" \
    --platform "$PLATFORM" \
    --git-sha "$GIT_SHA" \
    --id "$NEW_ID" \
    --commit-time "$NEW_COMMIT_TIME" \
    --private-key "$OTA_PRIVATE_KEY_PATH" \
    --out "$TAR" \
    ${EXPORT_TO_ARGS[@]+"${EXPORT_TO_ARGS[@]}"}

  echo "Republished $REPUBLISH_ID as $NEW_ID ($PLATFORM, commitTime $NEW_COMMIT_TIME)"
  publish_tar "$TAR"
  exit 0
fi

# ---------------------------------------------------------------------------
# --to-embedded: a signed rollBackToEmbedded directive per platform.
# ---------------------------------------------------------------------------
if [[ "$TO_EMBEDDED" -eq 1 ]]; then
  for p in "${PLATFORMS[@]}"; do
    rt="$(resolve_runtime "$p")"
    if ! runtime_is_shipped "$p" "$rt"; then
      echo "error: $p runtime $rt has no line in $SHIPPED_TSV — refusing before anything is signed." >&2
      exit 1
    fi
    eval "$(runtime_var "$p")=\"\$rt\""
  done

  for p in "${PLATFORMS[@]}"; do
    ID="$(new_uuid)"
    COMMIT_TIME="$(now_iso)"
    DIR="$EXPORTS_DIR/$ID"
    TAR_DIR="$(mktemp -d)"
    CLEANUP_DIRS+=("$TAR_DIR")
    TAR="$TAR_DIR/rollback.tar"
    rt="$(eval "echo \"\$$(runtime_var "$p")\"")"

    EXPORT_TO_ARGS=()
    [[ "$DRY_RUN" -eq 0 ]] && EXPORT_TO_ARGS=(--export-to "$DIR")

    node scripts/ota-sign.mjs rollback \
      --platform "$p" \
      --runtime-version "$rt" \
      --git-sha "$GIT_SHA" \
      --id "$ID" \
      --commit-time "$COMMIT_TIME" \
      --private-key "$OTA_PRIVATE_KEY_PATH" \
      --out "$TAR" \
      ${EXPORT_TO_ARGS[@]+"${EXPORT_TO_ARGS[@]}"}

    echo "rollBackToEmbedded $ID for $p/$rt"
    publish_tar "$TAR"
  done
  exit 0
fi

# ---------------------------------------------------------------------------
# Normal publish: export once, sign+publish per platform.
# ---------------------------------------------------------------------------
for p in "${PLATFORMS[@]}"; do
  rt="$(resolve_runtime "$p")"
  if ! runtime_is_shipped "$p" "$rt"; then
    echo "error: $p runtime $rt has no line in $SHIPPED_TSV — refusing before exporting or uploading anything." >&2
    exit 1
  fi
  eval "$(runtime_var "$p")=\"\$rt\""
done

EXPORT_DIR="$(mktemp -d)"
CLEANUP_DIRS+=("$EXPORT_DIR")

EXPORT_ARGS=()
for p in "${PLATFORMS[@]}"; do EXPORT_ARGS+=(--platform "$p"); done

echo "-- npx expo export ${EXPORT_ARGS[*]}"
npx expo export "${EXPORT_ARGS[@]}" --output-dir "$EXPORT_DIR"

for p in "${PLATFORMS[@]}"; do
  ID="$(new_uuid)"
  COMMIT_TIME="$(now_iso)"
  DIR="$EXPORTS_DIR/$ID"
  TAR_DIR="$(mktemp -d)"
  CLEANUP_DIRS+=("$TAR_DIR")
  TAR="$TAR_DIR/update.tar"
  rt="$(eval "echo \"\$$(runtime_var "$p")\"")"

  EXPORT_TO_ARGS=()
  [[ "$DRY_RUN" -eq 0 ]] && EXPORT_TO_ARGS=(--export-to "$DIR")

  node scripts/ota-sign.mjs build \
    --export-dir "$EXPORT_DIR" \
    --platform "$p" \
    --runtime-version "$rt" \
    --git-sha "$GIT_SHA" \
    --id "$ID" \
    --commit-time "$COMMIT_TIME" \
    --private-key "$OTA_PRIVATE_KEY_PATH" \
    --out "$TAR" \
    ${EXPORT_TO_ARGS[@]+"${EXPORT_TO_ARGS[@]}"}

  echo "Built update $ID for $p/$rt"
  publish_tar "$TAR"
done

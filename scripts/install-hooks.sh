#!/bin/bash
# Install the deploy hook into the bare repository on the server.
#
# ⚠️ RUN THIS ON THE SERVER, not locally. The hook it writes lives in
# /srv/docker/piju/repo.git/hooks/, which no `git push` ever updates — so
# editing scripts/hooks/post-receive.template changes NOTHING until this runs
# there. The equivalent drifted for three weeks on the Sentient OS instances.
#
#   cd /srv/docker/piju/app && bash scripts/install-hooks.sh --dry-run
#   cd /srv/docker/piju/app && bash scripts/install-hooks.sh
set -euo pipefail

REPO="${PIJU_REPO_DIR:-/srv/docker/piju/repo.git}"
TEMPLATE="$(cd "$(dirname "$0")/.." && pwd)/scripts/hooks/post-receive.template"
TARGET="$REPO/hooks/post-receive"
DRY_RUN=0

[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

[ -f "$TEMPLATE" ] || { echo "No template at $TEMPLATE" >&2; exit 1; }
[ -d "$REPO" ] || { echo "No bare repository at $REPO" >&2; exit 1; }

if [ "$DRY_RUN" = 1 ]; then
    if [ -f "$TARGET" ] && diff -q "$TEMPLATE" "$TARGET" >/dev/null 2>&1; then
        echo "up to date: $TARGET"
        exit 0
    fi
    echo "WOULD UPDATE: $TARGET"
    [ -f "$TARGET" ] && diff -u "$TARGET" "$TEMPLATE" || echo "(installing for the first time)"
    exit 0
fi

install -m 0755 "$TEMPLATE" "$TARGET"
echo "installed: $TARGET"

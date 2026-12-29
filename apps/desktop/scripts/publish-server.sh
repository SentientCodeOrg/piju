#!/usr/bin/env bash
set -euo pipefail

tag=${1:-}
from=
if [[ $# -eq 3 && $2 == --from && -n $3 ]]; then from=$3; elif [[ $# -gt 1 ]]; then tag=; fi
if [[ -n $from ]]; then from=$(cd -- "$from" && pwd); fi
if [[ ! "$tag" =~ ^desktop-v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: $0 desktop-vVERSION [--from DIR]" >&2
  exit 2
fi

repository_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
cd "$repository_dir"
if [[ -n $from ]]; then
  # Local release: the release.mjs collect/verify output, no GitHub involved.
  assets=$from
else
  test "$(gh release view "$tag" --json isPrerelease --jq .isPrerelease)" = false
  assets=$(mktemp -d)
  trap 'rm -rf -- "$assets"' EXIT
  gh release download "$tag" --dir "$assets"
fi

deploy_host=${DEPLOY_HOST:-piju-server}
stage="/srv/docker/piju/releases-stage/$tag"
ssh "$deploy_host" "mkdir -p '$stage'"
files=(latest.json checksums.json macos-universal.dmg macos-universal.app.tar.gz)
if [[ -f "$assets/windows-x64.exe" ]]; then files+=(windows-x64.exe); fi
COPYFILE_DISABLE=1 tar --no-xattrs -C "$assets" -cf - "${files[@]}" \
  | ssh "$deploy_host" "tar -xf - -C '$stage'"
ssh "$deploy_host" "python3 /srv/docker/piju/app/apps/desktop/scripts/publish-static.py '$stage' /srv/docker/piju/releases"
curl -fsS "https://releases.piju.app/api/desktop/releases/latest" | node -e '
  let body = "";
  process.stdin.on("data", chunk => body += chunk);
  process.stdin.on("end", () => {
    if (JSON.parse(body).version !== process.argv[1].slice(9)) process.exitCode = 1;
  });
' "$tag"
curl -fsSI "https://releases.piju.app/desktop/releases/$tag/macos-universal.dmg" >/dev/null
ssh "$deploy_host" "rm -rf -- '$stage'"
if [[ -n $from ]] && ! gh release view "$tag" >/dev/null 2>&1; then
  # The update server keeps only recent versions (publish-static.py prune()):
  # GitHub is the durable copy of every published build.
  release_files=(checksums.json latest.json macos-universal.app.tar.gz macos-universal.app.tar.gz.sig macos-universal.dmg release-notes.md)
  if [[ -f "$assets/windows-x64.exe" ]]; then release_files+=(windows-x64.exe); fi
  gh release create "$tag" --verify-tag --title "PiJu ${tag#desktop-v}" --notes-file "$assets/release-notes.md" \
    "${release_files[@]/#/$assets/}"
fi
echo "Published $tag to the PiJu update server."

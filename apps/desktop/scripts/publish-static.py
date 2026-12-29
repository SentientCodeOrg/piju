#!/usr/bin/env python3
"""Publish verified desktop assets to the static release host, manifest last."""

import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

# The update feed and the website only ever point at the newest version. Every
# published build also lives in a GitHub release (publish-server.sh creates it
# for local releases), so the server keeps only the newest few.
KEEP_RELEASES = 5


def publish(stage: Path, root: Path) -> str:
    if stage.is_symlink() or root.is_symlink():
        raise ValueError("Release directories cannot be symlinks")
    if (stage / "latest.json").is_symlink() or (stage / "checksums.json").is_symlink():
        raise ValueError("Release metadata cannot be symlinks")
    body = (stage / "latest.json").read_bytes()
    manifest = json.loads(body)
    version = manifest.get("version")
    if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Invalid release version")
    tag = f"desktop-v{version}"
    base = f"https://releases.piju.app/desktop/releases/{tag}"
    platforms = manifest.get("platforms")
    if not isinstance(platforms, dict):
        raise ValueError("Missing release platforms")
    files = ["macos-universal.dmg", "macos-universal.app.tar.gz"]
    expected = {
        "darwin-aarch64": files[1],
        "darwin-x86_64": files[1],
    }
    if "windows-x86_64" in platforms:
        files.append("windows-x64.exe")
        expected["windows-x86_64"] = files[-1]
    if set(platforms) != set(expected):
        raise ValueError("Unexpected release platforms")
    for platform, name in expected.items():
        entry = platforms[platform]
        if (not isinstance(entry, dict) or entry.get("url") != f"{base}/{name}"
                or not isinstance(entry.get("signature"), str) or not entry["signature"]):
            raise ValueError(f"Invalid signed URL for {platform}")

    checksums = json.loads((stage / "checksums.json").read_text())
    if not isinstance(checksums, dict) or set(checksums) != set(files):
        raise ValueError("Invalid checksum list")
    for name in files:
        source = stage / name
        checksum = checksums[name]
        if (source.is_symlink() or not source.is_file()
                or not isinstance(checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", checksum)
                or hashlib.sha256(source.read_bytes()).hexdigest() != checksum):
            raise ValueError(f"Invalid artifact: {name}")

    root.mkdir(parents=True, exist_ok=True)
    latest = root / "latest.json"
    if latest.is_symlink():
        raise ValueError("Release feed cannot be a symlink")
    if latest.exists():
        previous = json.loads(latest.read_text()).get("version", "0.0.0")
        current_version = tuple(map(int, version.split(".")))
        previous_version = tuple(map(int, previous.split(".")))
        if current_version < previous_version:
            raise ValueError("A newer release is already published")
        if current_version == previous_version:
            published = root / "desktop" / "releases" / tag
            if latest.read_bytes() == body and all(
                (published / name).is_file()
                and not (published / name).is_symlink()
                and hashlib.sha256((published / name).read_bytes()).hexdigest() == checksums[name]
                for name in files
            ):
                point_latest(root, tag)
                prune(root)
                return tag
            raise ValueError("An equal release with different bytes is already published")
    destination = root / "desktop" / "releases" / tag
    if any(path.is_symlink() for path in (root / "desktop", root / "desktop" / "releases", destination)):
        raise ValueError("Artifact directory cannot be a symlink")
    destination.mkdir(parents=True, exist_ok=True)
    for name in files:
        target = destination / name
        if target.is_symlink() or target.exists():
            if target.is_file() and not target.is_symlink() and hashlib.sha256(target.read_bytes()).hexdigest() == checksums[name]:
                continue
            raise ValueError(f"Published artifact differs: {name}")
        with tempfile.NamedTemporaryFile(dir=destination, delete=False) as temporary:
            temp_path = Path(temporary.name)
            try:
                with (stage / name).open("rb") as source:
                    shutil.copyfileobj(source, temporary)
                os.chmod(temp_path, 0o644)
                os.replace(temp_path, target)
            finally:
                temp_path.unlink(missing_ok=True)
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as temporary:
        temp_path = Path(temporary.name)
        try:
            temporary.write(body)
            temporary.flush()
            os.chmod(temp_path, 0o644)
            os.replace(temp_path, latest)
        finally:
            temp_path.unlink(missing_ok=True)
    point_latest(root, tag)
    prune(root)
    return tag


def point_latest(root: Path, tag: str) -> None:
    """Swap desktop/latest to the tag the feed names: the website's permanent download link."""
    link = root / "desktop" / "latest"
    if link.exists() and not link.is_symlink():
        raise ValueError("desktop/latest must be a symlink")
    temporary = root / "desktop" / f".latest-{os.getpid()}"
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(Path("releases") / tag)
    os.replace(temporary, link)


def prune(root: Path, keep: int = KEEP_RELEASES) -> list[str]:
    """Remove all but the newest `keep` versions; never the one desktop/latest serves."""
    releases, link = root / "desktop" / "releases", root / "desktop" / "latest"
    live = link.readlink().name if link.is_symlink() else None
    versions = sorted(
        (tuple(map(int, match.group(1).split("."))), path)
        for path in releases.iterdir()
        if path.is_dir() and not path.is_symlink()
        and (match := re.fullmatch(r"desktop-v(\d+\.\d+\.\d+)", path.name)))
    removed = []
    for _, path in versions[:-keep]:
        if path.name != live:
            shutil.rmtree(path)
            removed.append(path.name)
    return removed


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: publish-static.py STAGE ROOT")
    print(f"Published {publish(Path(sys.argv[1]), Path(sys.argv[2]))}")

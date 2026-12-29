import importlib.util
import json
import hashlib
import tempfile
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location("publish_static", Path(__file__).with_name("publish-static.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PublishStaticTest(unittest.TestCase):
    def test_publishes_files_before_feed_and_rejects_tampering(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "public"
            stage = Path(temporary) / "stage"
            stage.mkdir()

            def candidate(version):
                files = {"macos-universal.dmg": b"dmg", "macos-universal.app.tar.gz": b"signed-app"}
                checksums = {name: hashlib.sha256(body).hexdigest() for name, body in files.items()}
                for name, body in files.items():
                    (stage / name).write_bytes(body)
                (stage / "checksums.json").write_text(json.dumps(checksums))
                url = f"https://releases.piju.app/desktop/releases/desktop-v{version}/macos-universal.app.tar.gz"
                manifest = {"version": version, "platforms": {
                    platform: {"url": url, "signature": "signed"}
                    for platform in ("darwin-aarch64", "darwin-x86_64")}}
                (stage / "latest.json").write_text(json.dumps(manifest))

            candidate("1.2.3")
            self.assertEqual(module.publish(stage, root), "desktop-v1.2.3")
            self.assertEqual(module.publish(stage, root), "desktop-v1.2.3")
            self.assertTrue((root / "desktop/releases/desktop-v1.2.3/macos-universal.dmg").is_file())
            self.assertEqual(json.loads((root / "latest.json").read_text())["version"], "1.2.3")
            self.assertEqual((root / "desktop/latest/macos-universal.dmg").read_bytes(), b"dmg")

            candidate("1.2.4")
            (stage / "macos-universal.dmg").write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "Invalid artifact"):
                module.publish(stage, root)
            self.assertEqual(json.loads((root / "latest.json").read_text())["version"], "1.2.3")
            self.assertEqual(str((root / "desktop/latest").readlink()), "releases/desktop-v1.2.3")

            (stage / "macos-universal.dmg").write_bytes(b"dmg")
            self.assertEqual(module.publish(stage, root), "desktop-v1.2.4")
            self.assertEqual(str((root / "desktop/latest").readlink()), "releases/desktop-v1.2.4")

    def test_keeps_the_newest_releases_and_the_live_one(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            releases = root / "desktop" / "releases"
            for version in ("0.1.2", "0.1.9", "0.1.10", "0.1.11", "0.1.12", "0.1.13", "0.1.14"):
                (releases / f"desktop-v{version}").mkdir(parents=True)
            (releases / "notes").mkdir()
            module.point_latest(root, "desktop-v0.1.2")
            removed = module.prune(root, keep=5)
            self.assertEqual(sorted(removed), ["desktop-v0.1.9"], "numeric order, live release kept")
            self.assertEqual(sorted(p.name for p in releases.iterdir()),
                             ["desktop-v0.1.10", "desktop-v0.1.11", "desktop-v0.1.12", "desktop-v0.1.13",
                              "desktop-v0.1.14", "desktop-v0.1.2", "notes"])


if __name__ == "__main__":
    unittest.main()

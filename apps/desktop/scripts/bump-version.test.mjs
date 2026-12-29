import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bump } from './bump-version.mjs';

test('patch is default, and notes and every version file move together', () => {
  const root = mkdtempSync(join(tmpdir(), 'piju-version-'));
  const desktop = join(root, 'apps/desktop');
  const tauri = join(desktop, 'src-tauri');
  mkdirSync(tauri, { recursive: true });
  const write = (name, content) => writeFileSync(join(root, name), content);
  try {
    write('apps/desktop/package.json', '{"version":"0.1.0"}\n');
    write('package-lock.json', '{"packages":{"apps/desktop":{"version":"0.1.0"}}}\n');
    write('apps/desktop/src-tauri/tauri.conf.json', '{"version":"0.1.0"}\n');
    write('apps/desktop/src-tauri/Cargo.toml', '[package]\nname = "piju-desktop"\nversion = "0.1.0"\n');
    write('apps/desktop/src-tauri/Cargo.lock', '[[package]]\nname = "piju-desktop"\nversion = "0.1.0"\n');
    write('apps/desktop/CHANGELOG.md', '# Changelog\n\n## Unreleased\n\n- Fixed sync\n\n## 0.1.0\n\n- Initial\n');
    assert.equal(bump('patch', root), '0.1.1');
    assert.match(readFileSync(join(desktop, 'CHANGELOG.md'), 'utf8'), /## 0\.1\.1 - \d{4}-\d{2}-\d{2}\n\n- Fixed sync/);
    assert.equal(JSON.parse(readFileSync(join(desktop, 'package.json'))).version, '0.1.1');
    assert.equal(JSON.parse(readFileSync(join(root, 'package-lock.json'))).packages['apps/desktop'].version, '0.1.1');
    assert.equal(JSON.parse(readFileSync(join(tauri, 'tauri.conf.json'))).version, '0.1.1');
    assert.match(readFileSync(join(tauri, 'Cargo.lock'), 'utf8'), /version = "0\.1\.1"/);
    assert.throws(() => bump('patch', root), /release notes/);
    write('apps/desktop/CHANGELOG.md', readFileSync(join(desktop, 'CHANGELOG.md'), 'utf8').replace('## Unreleased\n', '## Unreleased\n\n- Security fix\n'));
    assert.equal(bump('patch', root, true), '0.1.2');
    assert.match(readFileSync(join(desktop, 'CHANGELOG.md'), 'utf8'), /## 0\.1\.2 - \d{4}-\d{2}-\d{2} \(urgent\)\n\n- Security fix/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

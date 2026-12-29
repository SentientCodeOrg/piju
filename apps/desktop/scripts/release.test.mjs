import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseConfig, manifest, releaseNotes, urgentBelow } from './release.mjs';

// minisign-verify's published public test vector, never a release credential.
const publicKey = Buffer.from('untrusted comment: minisign public key E7620F1842B4E81F\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3').toString('base64');

test('rejects missing signing inputs and credential-bearing endpoints', () => {
  assert.throws(() => releaseConfig({}));
  assert.throws(() => releaseConfig({ UPDATER_PUBLIC_KEY: 'placeholder', UPDATER_ENDPOINT: 'https://user:secret@example.com/latest.json' }));
});
test('allows a public signing key but refuses signed URLs and embedded authentication', () => {
  const env = { UPDATER_PUBLIC_KEY: publicKey, UPDATER_ENDPOINT: 'https://releases.piju.app/api/desktop/releases/latest' };
  assert.equal(releaseConfig(env).bundle.createUpdaterArtifacts, true);
  for (const endpoint of ['http://releases.piju.app/api/desktop/releases/latest', 'https://user:secret@releases.piju.app/api/desktop/releases/latest', 'https://releases.piju.app/api/desktop/releases/latest?token=secret']) {
    assert.throws(() => releaseConfig({ ...env, UPDATER_ENDPOINT: endpoint }));
  }
});
test('requires a signed macOS archive and includes Windows when signed', () => {
  assert.throws(() => manifest('1.2.3', 'https://github.com/piju/releases/download/v1.2.3', {}));
  const mac = manifest('1.2.3', 'https://releases.piju.app/desktop/releases/desktop-v1.2.3', { 'macos-universal.app.tar.gz.sig': 'mac-signature' }, '- Fixed sync');
  assert.deepEqual(Object.keys(mac.platforms), ['darwin-aarch64', 'darwin-x86_64']);
  const result = manifest('1.2.3', 'https://releases.piju.app/desktop/releases/desktop-v1.2.3', { 'macos-universal.app.tar.gz.sig': 'mac-signature', 'windows-x64.exe.sig': 'windows-signature' }, '- Fixed sync');
  assert.equal(result.platforms['darwin-aarch64'].signature, 'mac-signature');
  assert.equal(result.platforms['darwin-x86_64'].url, 'https://releases.piju.app/desktop/releases/desktop-v1.2.3/macos-universal.app.tar.gz');
  assert.equal(result.platforms['windows-x86_64'].signature, 'windows-signature');
  assert.equal(result.notes, '- Fixed sync');
});
test('takes notes from the requested changelog version only', () => {
  assert.equal(releaseNotes('## Unreleased\n\n- Later\n\n## 1.2.3 - 2026-09-28\n\n- Fixed sync\n\n## 1.2.2\n\n- Older\n', '1.2.3'), '- Fixed sync');
  assert.throws(() => releaseNotes('## Unreleased\n\n- Later\n', '1.2.3'));
});
test('urgent_below is the highest urgent release up to this one, carried past later plain ones', () => {
  const changelog = '## Unreleased\n\n## 1.3.0 - 2026-11-01\n\n- Plain\n\n## 1.2.10 - 2026-10-22 (urgent)\n\n- Security fix\n\n## 1.2.9 - 2026-10-20 (urgent)\n\n- Older fix\n\n## 1.2.1 - 2026-10-01\n\n- Older\n';
  assert.equal(urgentBelow(changelog, '1.3.0'), '1.2.10');
  assert.equal(urgentBelow(changelog, '1.2.9'), '1.2.9');
  assert.equal(urgentBelow(changelog, '1.2.1'), null);
  assert.equal(releaseNotes(changelog, '1.2.10'), '- Security fix');
  const signatures = { 'macos-universal.app.tar.gz.sig': 'mac-signature' };
  assert.equal(manifest('1.3.0', 'https://releases.piju.app/x', signatures, '- Plain', '1.2.10').urgent_below, '1.2.10');
  assert.equal('urgent_below' in manifest('1.3.0', 'https://releases.piju.app/x', signatures, '- Plain', null), false);
});

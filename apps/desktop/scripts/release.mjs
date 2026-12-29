import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, mkdtempSync, rmSync, createReadStream, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

function https(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Release URL must be public HTTPS without embedded credentials or query parameters.');
  return value;
}
export function releaseConfig(env) {
  const key = env.UPDATER_PUBLIC_KEY;
  const decoded = Buffer.from(key ?? '', 'base64').toString('utf8').trim().split(/\r?\n/);
  if (!decoded[0]?.startsWith('untrusted comment:') || Buffer.from(decoded[1] ?? '', 'base64').length !== 42) throw new Error('A real Tauri public signing key is required.');
  const config = { bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey: key, endpoints: [https(env.UPDATER_ENDPOINT)], windows: { installMode: 'passive' } } } };
  if (env.WINDOWS_CERT_THUMBPRINT) config.bundle.windows = { certificateThumbprint: env.WINDOWS_CERT_THUMBPRINT, digestAlgorithm: 'sha256', timestampUrl: 'http://timestamp.digicert.com', tsp: true };
  return config;
}
export function releaseNotes(changelog, version) {
  const entry = changelog.split(/^## /m).find(part => part.startsWith(`${version}\n`) || part.startsWith(`${version} - `));
  const section = entry?.slice(entry.indexOf('\n') + 1).trim();
  if (!section || !/^[-*] /m.test(section)) throw new Error(`Changelog notes for ${version} are required.`);
  return section;
}
const compare = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
/** The highest changelog version up to `version` whose heading ends `(urgent)`: every older copy must update. */
export function urgentBelow(changelog, version) {
  let highest = null;
  for (const [, found] of changelog.matchAll(/^## (\d+\.\d+\.\d+) - .*\(urgent\)\s*$/gm)) {
    if (compare(found, version) <= 0 && (highest === null || compare(found, highest) > 0)) highest = found;
  }
  return highest;
}
export function manifest(version, base, signatures, notes, urgent = null) {
  https(base);
  const mac = signatures['macos-universal.app.tar.gz.sig']?.trim();
  const windows = signatures['windows-x64.exe.sig']?.trim();
  if (!mac || !notes?.trim()) throw new Error('A verified macOS updater signature and release notes are required.');
  const platforms = {
    'darwin-aarch64': { signature: mac, url: `${base}/macos-universal.app.tar.gz` },
    'darwin-x86_64': { signature: mac, url: `${base}/macos-universal.app.tar.gz` },
  };
  if (windows) platforms['windows-x86_64'] = { signature: windows, url: `${base}/windows-x64.exe` };
  return { version, notes, pub_date: new Date().toISOString(), ...(urgent ? { urgent_below: urgent } : {}), platforms };
}
function collect(root, platform, out) {
  mkdirSync(out, { recursive: true });
  const files = readdirSync(root, { recursive: true }).map(file => join(root, file));
  const suffixes = platform === 'macos' ? [['.dmg', 'macos-universal.dmg'], ['.app.tar.gz', 'macos-universal.app.tar.gz'], ['.app.tar.gz.sig', 'macos-universal.app.tar.gz.sig']] : [['-setup.exe', 'windows-x64.exe'], ['-setup.exe.sig', 'windows-x64.exe.sig']];
  for (const [suffix, name] of suffixes) {
    const matches = files.filter(file => file.endsWith(suffix));
    if (matches.length !== 1) throw new Error(`Expected one ${suffix} artifact.`);
    copyFileSync(matches[0], join(out, name));
  }
}
async function verifyAndManifest(out, env) {
  releaseConfig(env);
  const temporary = mkdtempSync(join(tmpdir(), 'piju-release-'));
  try {
    const key = join(temporary, 'public.key');
    writeFileSync(key, Buffer.from(env.UPDATER_PUBLIC_KEY, 'base64'));
    const signatures = {};
    const windows = existsSync(join(out, 'windows-x64.exe')) || existsSync(join(out, 'windows-x64.exe.sig'));
    const archives = ['macos-universal.app.tar.gz', ...(windows ? ['windows-x64.exe'] : [])];
    for (const name of archives) {
      const signature = readFileSync(join(out, `${name}.sig`), 'utf8').trim();
      const signatureFile = join(temporary, 'signature');
      writeFileSync(signatureFile, Buffer.from(signature, 'base64'));
      execFileSync('minisign', ['-Vm', resolve(out, name), '-p', key, '-x', signatureFile], { stdio: 'inherit' });
      signatures[`${name}.sig`] = signature;
    }
    const checksums = {};
    for (const name of ['macos-universal.dmg', ...archives]) {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(join(out, name))) hash.update(chunk);
      checksums[name] = hash.digest('hex');
    }
    const changelog = readFileSync('apps/desktop/CHANGELOG.md', 'utf8');
    const notes = releaseNotes(changelog, env.RELEASE_VERSION);
    writeFileSync(join(out, 'checksums.json'), JSON.stringify(checksums, null, 2));
    writeFileSync(join(out, 'latest.json'), JSON.stringify(manifest(env.RELEASE_VERSION, env.RELEASE_BASE_URL, signatures, notes, urgentBelow(changelog, env.RELEASE_VERSION)), null, 2));
    writeFileSync(join(out, 'release-notes.md'), `# PiJu ${env.RELEASE_VERSION}\n\n${notes}\n`);
  } finally { rmSync(temporary, { recursive: true }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'prepare') {
    const version = JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.conf.json', 'utf8')).version;
    if (process.env.RELEASE_TAG !== `desktop-v${version}`) throw new Error('Tag must match the configured desktop version.');
    writeFileSync(args[0], JSON.stringify(releaseConfig(process.env), null, 2));
  } else if (command === 'collect') collect(...args);
  else if (command === 'verify') await verifyAndManifest(args[0], process.env);
  else throw new Error('Unknown release command.');
}

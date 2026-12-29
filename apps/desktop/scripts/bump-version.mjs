import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export function bump(kind, root = '.', urgent = false) {
  if (!['patch', 'minor', 'major'].includes(kind)) throw new Error('Use patch, minor, or major.');
  const path = file => `${root}/${file}`;
  const packageFile = path('apps/desktop/package.json');
  const lockFile = path('package-lock.json');
  const configFile = path('apps/desktop/src-tauri/tauri.conf.json');
  const cargoFile = path('apps/desktop/src-tauri/Cargo.toml');
  const cargoLockFile = path('apps/desktop/src-tauri/Cargo.lock');
  const changelogFile = path('apps/desktop/CHANGELOG.md');
  const pkg = JSON.parse(readFileSync(packageFile, 'utf8'));
  const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
  const configText = readFileSync(configFile, 'utf8');
  const config = JSON.parse(configText);
  const cargo = readFileSync(cargoFile, 'utf8');
  const cargoLock = readFileSync(cargoLockFile, 'utf8');
  const changelog = readFileSync(changelogFile, 'utf8');
  const current = pkg.version;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!match || lock.packages['apps/desktop'].version !== current || config.version !== current
    || !cargo.includes(`name = "piju-desktop"\nversion = "${current}"`)
    || !cargoLock.includes(`name = "piju-desktop"\nversion = "${current}"`)) {
    throw new Error('Desktop version files disagree; fix them before bumping.');
  }
  const start = changelog.indexOf('## Unreleased\n');
  const end = changelog.indexOf('\n## ', start + 3);
  const unreleased = start < 0 ? '' : changelog.slice(start + '## Unreleased\n'.length, end < 0 ? undefined : end).trim();
  if (!unreleased || !/^[-*] /m.test(unreleased)) throw new Error('Add release notes under ## Unreleased first.');
  const [major, minor, patch] = match.slice(1).map(Number);
  const next = kind === 'major' ? `${major + 1}.0.0` : kind === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
  pkg.version = next;
  lock.packages['apps/desktop'].version = next;
  writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n');
  writeFileSync(lockFile, JSON.stringify(lock, null, 4) + '\n');
  writeFileSync(configFile, configText.replace(/("version"\s*:\s*")[^"]+(")/, (_, before, after) => before + next + after));
  writeFileSync(cargoFile, cargo.replace(`name = "piju-desktop"\nversion = "${current}"`, `name = "piju-desktop"\nversion = "${next}"`));
  writeFileSync(cargoLockFile, cargoLock.replace(`name = "piju-desktop"\nversion = "${current}"`, `name = "piju-desktop"\nversion = "${next}"`));
  writeFileSync(changelogFile, changelog.slice(0, start) + `## Unreleased\n\n## ${next} - ${new Date().toISOString().slice(0, 10)}${urgent ? ' (urgent)' : ''}\n\n${unreleased}\n` + (end < 0 ? '' : changelog.slice(end)));
  return next;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // `--urgent`: a security or serious bug fix (CHANGELOG.md's header says what it does).
  // npm eats a `--urgent` given without `--` and hands it over as npm_config_urgent.
  const args = process.argv.slice(2);
  const kinds = args.filter(arg => arg !== '--urgent');
  if (kinds.length > 1) throw new Error('Use one of patch, minor, or major, and optionally --urgent.');
  console.log(`Desktop version ${bump(kinds[0] ?? 'patch', '.', args.includes('--urgent') || process.env.npm_config_urgent === 'true')}`);
}

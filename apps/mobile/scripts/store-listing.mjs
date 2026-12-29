#!/usr/bin/env node
// Checks store/listing.json against Apple's limits and shows what App Store
// Connect holds; `--write` saves it to the draft version. It never submits.
// Needs the ASC_* variables: set -a; source .env.local; set +a (the key path uses $HOME).
// Screenshots: <build-release-ios/screenshots>/<locale>/*.png, in name order,
// uploaded only to a locale that has none yet.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const listing = JSON.parse(readFileSync(join(root, 'store/listing.json'), 'utf8'));
const write = process.argv.includes('--write');
const LIMITS = { subtitle: 30, promotionalText: 170, keywords: 100, description: 4000 };
const INFO = ['subtitle', 'privacyPolicyUrl'];

for (const [locale, words] of Object.entries(listing.locales)) {
  words.description = words.description.join('\n\n');
  for (const [field, max] of Object.entries(LIMITS)) {
    const length = [...words[field]].length;
    if (length > max) throw new Error(`${locale} ${field}: ${length} characters, Apple allows ${max}`);
    console.log(`${locale} ${field}: ${length}/${max}`);
  }
}

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH } = process.env;
if (!ASC_KEY_ID) process.exit(console.log('limits ok; no ASC key in the environment, App Store Connect not read'));

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
const token = `${head}.${sign('sha256', Buffer.from(head), { key: createPrivateKey(readFileSync(ASC_KEY_PATH)), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;

async function api(method, path, data) {
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: data && JSON.stringify({ data }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${body}`);
  return body ? JSON.parse(body).data : null;
}

/** Patches what differs, creates what is missing; returns the row's id. */
async function save(type, row, attributes, relationships, label) {
  const changed = Object.entries(attributes).filter(([key, value]) => row?.attributes[key] !== value);
  if (row && !changed.length) return row.id;
  console.log(`${write ? 'saving' : 'would save'} ${label}: ${changed.map(([key]) => key).join(', ')}`);
  if (!write) return row?.id;
  return row
    ? (await api('PATCH', `${type}/${row.id}`, { type, id: row.id, attributes: Object.fromEntries(changed) }), row.id)
    : (await api('POST', type, { type, attributes, relationships })).id;
}

const one = (type, id) => ({ data: { type, id } });
const draft = (rows, what) => {
  const row = rows.find(({ attributes: a }) => (a.appVersionState ?? a.state) === 'PREPARE_FOR_SUBMISSION');
  if (!row) throw new Error(`no ${what} in PREPARE_FOR_SUBMISSION`);
  return row;
};
const version = draft(await api('GET', `apps/${listing.appId}/appStoreVersions`), 'version');
const info = draft(await api('GET', `apps/${listing.appId}/appInfos`), 'app info');

await save('appStoreVersions', version, { copyright: listing.copyright }, null, 'version');
console.log(`${write ? 'saving' : 'would save'} categories: ${listing.primaryCategory}, ${listing.secondaryCategory}`);
if (write) {
  await api('PATCH', `appInfos/${info.id}`, {
    type: 'appInfos',
    id: info.id,
    relationships: {
      primaryCategory: one('appCategories', listing.primaryCategory),
      secondaryCategory: one('appCategories', listing.secondaryCategory),
    },
  });
}

for (const [locale, words] of Object.entries(listing.locales)) {
  const pick = (wanted) => Object.fromEntries(Object.entries(words).filter(([key]) => INFO.includes(key) === wanted));
  const at = async (path) => (await api('GET', path)).find((row) => row.attributes.locale === locale);

  const infoRow = await at(`appInfos/${info.id}/appInfoLocalizations`);
  await save('appInfoLocalizations', infoRow, infoRow ? pick(true) : { locale, name: 'PiJu', ...pick(true) },
    { appInfo: one('appInfos', info.id) }, `${locale} app info`);
  // Read AFTER the app info: creating that locale can create this one too.
  const versionRow = await at(`appStoreVersions/${version.id}/appStoreVersionLocalizations`);
  const id = await save('appStoreVersionLocalizations', versionRow, versionRow ? pick(false) : { locale, ...pick(false) },
    { appStoreVersion: one('appStoreVersions', version.id) }, `${locale} version`);

  const dir = join(root, 'build-release-ios/screenshots', locale);
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.png')).sort() : [];
  if (!files.length) { console.log(`${locale}: no screenshots in ${dir}`); continue; }
  const sets = id ? await api('GET', `appStoreVersionLocalizations/${id}/appScreenshotSets`) : [];
  let set = sets.find((row) => row.attributes.screenshotDisplayType === 'APP_IPHONE_67');
  if (set && (await api('GET', `appScreenshotSets/${set.id}/appScreenshots`)).length) {
    console.log(`${locale}: screenshots already there, left alone`);
    continue;
  }
  console.log(`${write ? 'uploading' : 'would upload'} ${locale}: ${files.join(', ')}`);
  if (!write) continue;
  // Apple's API files the 6.9-inch sizes under the 6.7-inch name.
  set ??= await api('POST', 'appScreenshotSets', {
    type: 'appScreenshotSets',
    attributes: { screenshotDisplayType: 'APP_IPHONE_67' },
    relationships: { appStoreVersionLocalization: one('appStoreVersionLocalizations', id) },
  });
  for (const fileName of files) {
    const bytes = readFileSync(join(dir, fileName));
    const shot = await api('POST', 'appScreenshots', {
      type: 'appScreenshots',
      attributes: { fileName, fileSize: bytes.length },
      relationships: { appScreenshotSet: one('appScreenshotSets', set.id) },
    });
    for (const { method, url, offset, length, requestHeaders } of shot.attributes.uploadOperations) {
      const put = await fetch(url, {
        method,
        headers: Object.fromEntries(requestHeaders.map(({ name, value }) => [name, value])),
        body: bytes.subarray(offset, offset + length),
      });
      if (!put.ok) throw new Error(`${fileName}: upload answered ${put.status}`);
    }
    await api('PATCH', `appScreenshots/${shot.id}`, {
      type: 'appScreenshots',
      id: shot.id,
      attributes: { uploaded: true, sourceFileChecksum: createHash('md5').update(bytes).digest('hex') },
    });
  }
}
console.log(write ? 'saved to the draft; nothing was submitted' : 'dry run: nothing was changed');

#!/usr/bin/env node
// Build and sign an Expo Updates protocol v1 manifest (or a rollBackToEmbedded
// directive), and emit the tarball layout `piju:ota publish` expects.
//
// dev-docs/2026-09-25-phone-ota-updates.md, decisions 7-9, 13-15, 18 and the
// "Protocol surface (server)" section. Node `crypto`/`fs` only — no network,
// no shelling out. The private key is read here and nowhere else; it is
// never printed, logged, or copied into the manifest/tar.
//
// Usage:
//   node ota-sign.mjs build     --export-dir <dir> --platform ios|android \
//                                --runtime-version <fp> --git-sha <sha> \
//                                --id <uuid> --commit-time <iso> \
//                                --private-key <path> --out <tar-path>
//   node ota-sign.mjs resign    --from-manifest <old-manifest.json> --from-assets <old-assets-dir> \
//                                --platform ios|android --git-sha <sha> \
//                                --id <uuid> --commit-time <iso> \
//                                --private-key <path> --out <tar-path>
//   node ota-sign.mjs rollback  --platform ios|android --runtime-version <fp> \
//                                --git-sha <sha> --id <uuid> --commit-time <iso> \
//                                --private-key <path> --out <tar-path>
//
// Each mode also writes the same manifest/signature/meta.json/assets tree to
// --export-to (a plain directory, uncompressed) when given, so the caller can
// copy it to ~/.piju-ota/exports/<id>/ (decision 14) without re-deriving it.

import { createSign } from 'node:crypto';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function requireArg(args, name) {
  const v = args[name];
  if (v === undefined || v === true) {
    throw new Error(`missing --${name}`);
  }
  return v;
}

function base64Url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sha256Base64Url(buffer) {
  return base64Url(createHash('sha256').update(buffer).digest());
}

// A small, fixed extension -> contentType map. Only the types Metro/Expo
// actually emit for a JS-only OTA bundle (fonts, images, the odd JSON/audio
// asset) need to be here — ponytail: add a line if `expo export` ever emits
// one this doesn't know, rather than pulling in a mime-type dependency for it.
const CONTENT_TYPES = {
  '.hbc': 'application/javascript',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.html': 'text/html',
  '.txt': 'text/plain',
  '.db': 'application/octet-stream',
};

function contentTypeFor(extensionWithDot) {
  return CONTENT_TYPES[extensionWithDot.toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Reads `<exportDir>/metadata.json` (written by `npx expo export` —
 * `createMetadataJson.js` in @expo/cli) and returns this platform's bundle
 * path and asset list, resolved to absolute paths on disk.
 */
function readExportMetadata(exportDir, platform) {
  const metadataPath = path.join(exportDir, 'metadata.json');
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const forPlatform = metadata.fileMetadata?.[platform];
  if (!forPlatform || !forPlatform.bundle) {
    throw new Error(`metadata.json has no fileMetadata.${platform}.bundle — did the export include --platform ${platform}?`);
  }
  return {
    bundlePath: path.join(exportDir, forPlatform.bundle),
    assets: (forPlatform.assets ?? []).map((a) => ({
      path: path.join(exportDir, a.path),
      // Metro's metadata.json spells this without a leading dot; the
      // protocol's own fileExtension field wants one (Protocol surface,
      // "assets[]... fileExtension").
      extension: '.' + a.ext,
    })),
  };
}

function assetEntry(filePath, extension, { forLaunch = false } = {}) {
  const bytes = fs.readFileSync(filePath);
  const hash = sha256Base64Url(bytes);
  return {
    entry: {
      hash,
      // The protocol's `key` is the md5 of the asset's own bytes — the same
      // value Metro already used to name it in metadata.json (its asset path
      // basename IS that md5), so hashing the bytes directly here needs no
      // dependency on metadata.json's naming and is never checked by the
      // server anyway (OtaCommand::installAssets keys everything off `hash`).
      key: createHash('md5').update(bytes).digest('hex'),
      contentType: forLaunch ? 'application/javascript' : contentTypeFor(extension),
      fileExtension: extension,
      url: `https://web.piju.app/ota/${hash}${extension}`,
    },
    bytes,
    filename: `${hash}${extension}`,
  };
}

function mobileDir() {
  return path.dirname(path.dirname(fileURLToPath(import.meta.url)));
}

function expoClientConfig() {
  // dev-docs/2026-09-25-phone-ota-updates.md, "Protocol surface": `extra.expoClient`
  // is `npx expo config --type public --json`. Run from apps/mobile (this
  // script's own parent directory), not the export dir — the export dir holds
  // only the bundled output, not app.json.
  const out = execFileSync('npx', ['expo', 'config', '--type', 'public', '--json'], {
    cwd: mobileDir(),
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

// M2: which certificate `piju:ota publish` must verify this signature
// against — read from the same app.json the phone itself was built with
// (`updates.codeSigningMetadata.keyid`), never passed on the command line,
// so a rotation only ever needs one edit.
function readKeyid() {
  const appJsonPath = path.join(mobileDir(), 'app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  const keyid = appJson.expo?.updates?.codeSigningMetadata?.keyid;
  if (!keyid || typeof keyid !== 'string') {
    throw new Error(`${appJsonPath} has no expo.updates.codeSigningMetadata.keyid`);
  }
  return keyid;
}

function sign(bytes, privateKeyPath) {
  const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
  const signer = createSign('RSA-SHA256');
  signer.update(bytes);
  signer.end();
  // decision 7-8: rsa-v1_5-sha256 — createSign's default RSA padding is
  // PKCS1v15 unless overridden, which is exactly this algorithm.
  return signer.sign(privateKey).toString('base64');
}

function writeTree(dir, { manifestBody, signature, meta, assets }) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), manifestBody);
  fs.writeFileSync(path.join(dir, 'signature'), signature);
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
  if (assets.length > 0) {
    const assetsDir = path.join(dir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    for (const a of assets) {
      fs.writeFileSync(path.join(assetsDir, a.filename), a.bytes);
    }
  }
}

// A minimal, dependency-free tar (ustar) writer — the only shape
// `PharData::extractTo` (OtaCommand's own extraction) and `tar` need to agree
// on: 512-byte header per entry, content padded to a 512-byte boundary, two
// 512-byte zero blocks at the end.
function tarHeader(name, size) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'utf8'); // mode
  header.write('0000000\0', 108, 8, 'utf8'); // uid
  header.write('0000000\0', 116, 8, 'utf8'); // gid
  header.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'utf8');
  header.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 12, 'utf8');
  header.write('        ', 148, 8, 'utf8'); // checksum placeholder (8 spaces)
  header.write('0', 156, 1, 'utf8'); // typeflag: regular file
  header.write('ustar\0', 257, 6, 'utf8');
  header.write('00', 263, 2, 'utf8');

  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'utf8');

  return header;
}

function buildTar(entries) {
  // entries: [{ name, data: Buffer }]
  const chunks = [];
  for (const { name, data } of entries) {
    chunks.push(tarHeader(name, data.length));
    chunks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad > 0) chunks.push(Buffer.alloc(pad));
  }
  chunks.push(Buffer.alloc(1024)); // two zero blocks mark the end of the archive
  return Buffer.concat(chunks);
}

function writeTar(outPath, { manifestBody, signature, meta, assets }) {
  const entries = [
    { name: 'manifest.json', data: Buffer.from(manifestBody, 'utf8') },
    { name: 'signature', data: Buffer.from(signature, 'utf8') },
    { name: 'meta.json', data: Buffer.from(JSON.stringify(meta), 'utf8') },
  ];
  for (const a of assets) {
    entries.push({ name: `assets/${a.filename}`, data: a.bytes });
  }
  fs.writeFileSync(outPath, buildTar(entries));
}

function maybeExportTo(args, tree) {
  if (args['export-to']) {
    writeTree(args['export-to'], tree);
  }
}

function cmdBuild(args) {
  const exportDir = requireArg(args, 'export-dir');
  const platform = requireArg(args, 'platform');
  const runtimeVersion = requireArg(args, 'runtime-version');
  const gitSha = requireArg(args, 'git-sha');
  const id = requireArg(args, 'id');
  const commitTime = requireArg(args, 'commit-time');
  const privateKeyPath = requireArg(args, 'private-key');
  const out = requireArg(args, 'out');

  const { bundlePath, assets: assetFiles } = readExportMetadata(exportDir, platform);
  const launchExt = path.extname(bundlePath) || '.hbc';
  const launch = assetEntry(bundlePath, launchExt, { forLaunch: true });
  const assetEntries = assetFiles.map((a) => assetEntry(a.path, a.extension));

  const manifest = {
    id,
    createdAt: new Date(commitTime).toISOString(),
    runtimeVersion,
    launchAsset: launch.entry,
    assets: assetEntries.map((a) => a.entry),
    metadata: {},
    extra: { expoClient: expoClientConfig() },
  };

  const manifestBody = JSON.stringify(manifest);
  const signature = sign(Buffer.from(manifestBody, 'utf8'), privateKeyPath);
  const meta = {
    update_id: id,
    kind: 'update',
    platform,
    runtime_version: runtimeVersion,
    commit_time: manifest.createdAt,
    git_sha: gitSha,
    keyid: readKeyid(),
  };
  const assets = [launch, ...assetEntries];

  writeTar(out, { manifestBody, signature, meta, assets });
  maybeExportTo(args, { manifestBody, signature, meta, assets });

  console.log(JSON.stringify({ id, runtimeVersion, platform, commitTime: manifest.createdAt }));
}

function cmdResign(args) {
  const fromManifestPath = requireArg(args, 'from-manifest');
  const fromAssetsDir = args['from-assets'];
  const platform = requireArg(args, 'platform');
  const gitSha = requireArg(args, 'git-sha');
  const id = requireArg(args, 'id');
  const commitTime = requireArg(args, 'commit-time');
  const privateKeyPath = requireArg(args, 'private-key');
  const out = requireArg(args, 'out');

  const oldManifest = JSON.parse(fs.readFileSync(fromManifestPath, 'utf8'));

  const manifest = {
    ...oldManifest,
    id,
    createdAt: new Date(commitTime).toISOString(),
  };

  const manifestBody = JSON.stringify(manifest);
  const signature = sign(Buffer.from(manifestBody, 'utf8'), privateKeyPath);
  const meta = {
    update_id: id,
    kind: 'update',
    platform,
    runtime_version: manifest.runtimeVersion,
    commit_time: manifest.createdAt,
    git_sha: gitSha,
    keyid: readKeyid(),
  };

  const allAssets = [manifest.launchAsset, ...(manifest.assets ?? [])];
  const assets = allAssets.map((a) => {
    const filename = `${a.hash}${a.fileExtension}`;
    if (!fromAssetsDir) {
      throw new Error('--from-assets is required to re-tar an existing export\'s assets');
    }
    const bytes = fs.readFileSync(path.join(fromAssetsDir, filename));
    return { filename, bytes, entry: a };
  });

  writeTar(out, { manifestBody, signature, meta, assets });
  maybeExportTo(args, { manifestBody, signature, meta, assets });

  console.log(JSON.stringify({ id, runtimeVersion: manifest.runtimeVersion, platform, commitTime: manifest.createdAt }));
}

function cmdRollback(args) {
  const platform = requireArg(args, 'platform');
  const runtimeVersion = requireArg(args, 'runtime-version');
  const gitSha = requireArg(args, 'git-sha');
  const id = requireArg(args, 'id');
  const commitTime = requireArg(args, 'commit-time');
  const privateKeyPath = requireArg(args, 'private-key');
  const out = requireArg(args, 'out');

  // Protocol surface / decision 15: rollBackToEmbedded directive body.
  const createdAt = new Date(commitTime).toISOString();
  const directive = {
    type: 'rollBackToEmbedded',
    parameters: { commitTime: createdAt },
  };

  const manifestBody = JSON.stringify(directive);
  const signature = sign(Buffer.from(manifestBody, 'utf8'), privateKeyPath);
  const meta = {
    update_id: id,
    kind: 'rollback_embedded',
    platform,
    runtime_version: runtimeVersion,
    commit_time: createdAt,
    git_sha: gitSha,
    keyid: readKeyid(),
  };

  writeTar(out, { manifestBody, signature, meta, assets: [] });
  maybeExportTo(args, { manifestBody, signature, meta, assets: [] });

  console.log(JSON.stringify({ id, runtimeVersion, platform, commitTime: createdAt }));
}

// ⚠️ ENTRYPOINT GUARD — a node:test file imports this module for its pure
// helpers (base64Url, contentTypeFor, buildTar, readExportMetadata); without
// this check, importing it would also run the CLI dispatch below against
// whatever argv the TEST RUNNER was invoked with.
if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const [, , mode, ...rest] = process.argv;
  const args = parseArgs(rest);

  try {
    switch (mode) {
      case 'build':
        cmdBuild(args);
        break;
      case 'resign':
        cmdResign(args);
        break;
      case 'rollback':
        cmdRollback(args);
        break;
      default:
        throw new Error(`unknown mode "${mode}" — use "build", "resign" or "rollback"`);
    }
  } catch (e) {
    console.error(`ota-sign: ${e.message}`);
    process.exit(1);
  }
}

export { base64Url, sha256Base64Url, contentTypeFor, readExportMetadata, buildTar, assetEntry };

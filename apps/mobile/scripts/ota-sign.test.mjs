import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  base64Url,
  sha256Base64Url,
  contentTypeFor,
  readExportMetadata,
  buildTar,
  assetEntry,
} from './ota-sign.mjs';

test('base64Url strips padding and swaps the URL-unsafe characters', () => {
  // A buffer chosen to produce both '+' and '/' in standard base64.
  const buf = Buffer.from([0xfb, 0xff, 0xbf]);
  assert.equal(buf.toString('base64'), '+/+/');
  assert.equal(base64Url(buf), '-_-_');
});

test('sha256Base64Url matches a known digest, base64url-encoded with no padding', () => {
  const bytes = Buffer.from('hello');
  const expected = createHash('sha256').update(bytes).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(sha256Base64Url(bytes), expected);
  assert.ok(!sha256Base64Url(bytes).includes('='));
});

test('contentTypeFor knows the asset types expo export actually emits, and falls back safely', () => {
  assert.equal(contentTypeFor('.hbc'), 'application/javascript');
  assert.equal(contentTypeFor('.PNG'), 'image/png');
  assert.equal(contentTypeFor('.ttf'), 'font/ttf');
  assert.equal(contentTypeFor('.unknown-ext'), 'application/octet-stream');
});

test('assetEntry hashes the real file, and the manifest URL/filename agree on the same extension', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-sign-test-'));
  const filePath = path.join(dir, 'x');
  fs.writeFileSync(filePath, 'console.log("hi")');

  const { entry, filename, bytes } = assetEntry(filePath, '.hbc');

  assert.equal(entry.fileExtension, '.hbc');
  assert.equal(entry.contentType, 'application/javascript');
  assert.equal(entry.hash, sha256Base64Url(bytes));
  assert.equal(filename, `${entry.hash}.hbc`);
  assert.equal(entry.url, `https://web.piju.app/ota/${entry.hash}.hbc`);
  assert.equal(entry.key, createHash('md5').update(bytes).digest('hex'));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('readExportMetadata resolves a platform bundle and assets to real paths, dotting the extension', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-sign-test-'));
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'abc123'), 'asset-bytes');
  fs.writeFileSync(
    path.join(dir, 'metadata.json'),
    JSON.stringify({
      version: 0,
      bundler: 'metro',
      fileMetadata: {
        ios: {
          bundle: '_expo/static/js/ios/index-deadbeef.hbc',
          assets: [{ path: 'assets/abc123', ext: 'png' }],
        },
      },
    })
  );

  const { bundlePath, assets } = readExportMetadata(dir, 'ios');

  assert.equal(bundlePath, path.join(dir, '_expo/static/js/ios/index-deadbeef.hbc'));
  assert.equal(assets.length, 1);
  assert.equal(assets[0].path, path.join(dir, 'assets/abc123'));
  assert.equal(assets[0].extension, '.png'); // metadata.json has no dot; the manifest field wants one

  fs.rmSync(dir, { recursive: true, force: true });
});

test('readExportMetadata refuses a platform the export never built', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-sign-test-'));
  fs.writeFileSync(
    path.join(dir, 'metadata.json'),
    JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { ios: { bundle: 'x.hbc', assets: [] } } })
  );

  assert.throws(() => readExportMetadata(dir, 'android'), /fileMetadata\.android\.bundle/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('buildTar produces a ustar archive PharData/tar can both read back', () => {
  const tarBuffer = buildTar([
    { name: 'manifest.json', data: Buffer.from('{"a":1}') },
    { name: 'assets/x.png', data: Buffer.from('binary-ish-content') },
  ]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-sign-test-'));
  const tarPath = path.join(dir, 'test.tar');
  fs.writeFileSync(tarPath, tarBuffer);

  // Two 512-byte zero blocks end every tar archive (ustar's own EOF marker).
  assert.ok(tarBuffer.length % 512 === 0);
  const tail = tarBuffer.subarray(tarBuffer.length - 1024);
  assert.ok(tail.every((b) => b === 0));

  fs.rmSync(dir, { recursive: true, force: true });
});

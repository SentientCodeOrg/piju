/**
 * Phase P (owner decision 3): a note's picture fetched with the device's
 * credential and answered as a `data:` URL — only a picture, only once.
 */
import { afterEach, expect, it, vi } from 'vitest';

import { KEEP_BYTES, MAX_BYTES, base64, forgetImages, imageDataUrl } from '../images';

afterEach(forgetImages);

const answer = (bytes: number[], type = 'image/png', status = 200) => vi.fn(async (..._args: unknown[]) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (name: string) => (name === 'content-type' ? type : null) },
  arrayBuffer: async () => new Uint8Array(bytes).buffer,
}) as unknown as Response);

it('base64 matches the standard alphabet and padding', () => {
  for (const text of ['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar']) {
    expect(base64(new TextEncoder().encode(text))).toBe(Buffer.from(text).toString('base64'));
  }
  expect(base64(new Uint8Array([0xff, 0xfe, 0xfd, 0x00]))).toBe(Buffer.from([0xff, 0xfe, 0xfd, 0x00]).toString('base64'));
});

it('fetches /api/v1/attachments/{id} with the token and workspace, and answers a data URL', async () => {
  const fetcher = answer([1, 2, 3], 'image/jpeg; charset=binary');

  await expect(imageDataUrl({ token: 'tok' }, 'https://piju.test', 7, 12, fetcher)).resolves.toBe('data:image/jpeg;base64,AQID');
  expect(fetcher).toHaveBeenCalledWith('https://piju.test/api/v1/attachments/12', {
    headers: { Accept: '*/*', Authorization: 'Bearer tok', 'X-Tenant-Id': '7' },
  });
  // Cached: a second look asks nothing.
  await imageDataUrl({ token: 'tok' }, 'https://piju.test', 7, 12, fetcher);
  expect(fetcher).toHaveBeenCalledOnce();
});

it('anything but a picture, a refusal, an oversize file, no pairing or no connection is null — and is asked again later', async () => {
  await expect(imageDataUrl({ token: 't' }, 'https://piju.test', 7, 1, answer([1], 'text/html'))).resolves.toBeNull();
  await expect(imageDataUrl({ token: 't' }, 'https://piju.test', 7, 2, answer([1], 'image/png', 403))).resolves.toBeNull();
  await expect(imageDataUrl({ token: 't' }, 'https://piju.test', 7, 3, answer(Array.from({ length: MAX_BYTES + 1 }, () => 0)))).resolves.toBeNull();
  await expect(imageDataUrl(null, 'https://piju.test', 7, 4, answer([1]))).resolves.toBeNull();
  await expect(imageDataUrl({ token: 't' }, 'https://piju.test', 7, 5, vi.fn(async () => { throw new Error('offline'); }))).resolves.toBeNull();

  const later = answer([1]);
  await expect(imageDataUrl({ token: 't' }, 'https://piju.test', 7, 1, later)).resolves.toBe('data:image/png;base64,AQ==');
});

it('another account on the same server never gets this one\'s picture; forgetting drops every one', async () => {
  const fetcher = answer([1]);

  await imageDataUrl({ token: 'one' }, 'https://piju.test', 7, 12, fetcher);
  await imageDataUrl({ token: 'two' }, 'https://piju.test', 7, 12, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(2);

  forgetImages();
  await imageDataUrl({ token: 'one' }, 'https://piju.test', 7, 12, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('the cache is capped by size: the oldest pictures go once the total passes the cap', async () => {
  const big = Array.from({ length: MAX_BYTES - 1 }, () => 7);
  const fetcher = answer(big);
  const fits = Math.floor(KEEP_BYTES / Math.ceil((MAX_BYTES * 4) / 3));

  for (let id = 1; id <= fits + 1; id += 1) await imageDataUrl({ token: 't' }, 'https://piju.test', 7, id, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(fits + 1);

  await imageDataUrl({ token: 't' }, 'https://piju.test', 7, fits + 1, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(fits + 1);
  await imageDataUrl({ token: 't' }, 'https://piju.test', 7, 1, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(fits + 2);
});

it('a 3 MB picture keeps its stand-in: a data URL that size is one injected script too many', async () => {
  await expect(imageDataUrl({ token: 't' }, 'https://piju.test', 7, 40, answer(Array.from({ length: 3 * 1024 * 1024 }, () => 1)))).resolves.toBeNull();
});

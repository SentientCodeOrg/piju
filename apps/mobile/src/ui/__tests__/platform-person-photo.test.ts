import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `cachePersonPhoto` — the general form of `cacheOwnPhoto`, and the one the
 * adversarial round found three real gaps in: no `X-Tenant-Id` (a colleague
 * visible only on a non-default workspace 404s), a delete-then-recreate race
 * between two stacked drawers naming the same person, and a token that would
 * follow the URL anywhere a compromised answer pointed it. Fixed here, and
 * pinned here — `DrawerSheet.test.tsx` only ever exercises the MOCKED
 * function, never this one.
 */
const held = vi.hoisted(() => ({
  fetch: vi.fn(),
  folderExists: false,
  /** One record per {folder}/{name} this fake filesystem has ever named. */
  files: new Map<string, { written: Uint8Array | null; deleted: boolean }>(),
}));

function record(key: string): { written: Uint8Array | null; deleted: boolean } {
  let entry = held.files.get(key);

  if (!entry) {
    entry = { written: null, deleted: false };
    held.files.set(key, entry);
  }

  return entry;
}

vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({ FileSystemUploadType: { MULTIPART: 1 }, uploadAsync: vi.fn() }));
vi.mock('expo-file-system', () => {
  class Directory {
    constructor(_parent: unknown, _name: string) {}
    get exists(): boolean { return held.folderExists; }
    create(): void { held.folderExists = true; }
    delete(): void { held.folderExists = false; }
  }

  class File {
    readonly key: string;

    constructor(folder: unknown, name: string) {
      this.key = `${(folder as { name?: string })?.name ?? 'people-photos'}/${name}`;
    }

    get uri(): string { return `file:///cache/${this.key}`; }
    get exists(): boolean { const r = record(this.key); return r.written !== null && !r.deleted; }
    create(): void { record(this.key); }
    write(bytes: Uint8Array): void { record(this.key).written = bytes; }
    delete(): void { record(this.key).deleted = true; }

    /** Copies the source's bytes onto the destination's key — a real move is atomic; this fake need only be observably equivalent. */
    move(destination: File): void {
      const source = record(this.key);

      held.files.set(destination.key, { written: source.written, deleted: false });
      source.deleted = true;
    }
  }

  return { Directory: class extends Directory {}, File, Paths: { cache: { uri: 'file:///cache/' } } };
});
vi.mock('expo-application', () => ({}));
vi.mock('expo-updates', () => ({}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-crypto', () => ({
  randomUUID: () => 'fixed-uuid',
  getRandomBytes: () => new Uint8Array(1),
  digestStringAsync: async () => '',
  CryptoDigestAlgorithm: {},
  CryptoEncoding: {},
}));
vi.mock('expo-device', () => ({ deviceName: 'Test phone', modelName: 'Phone' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({}) }));
vi.mock('../../session/expo', () => ({ expoSecureStore: () => ({}) }));

vi.stubGlobal('fetch', held.fetch);

import { cachePersonPhoto } from '../platform';

const BASE = 'https://piju.test';

// ⚠️ A FRESH URL PER TEST, NEVER ONE SHARED CONSTANT. `cachePersonPhoto`'s
// own module-level `personPhotoCache` (the point of several tests below)
// is a singleton for this file's whole run — two tests sharing one url would
// have the second silently served by the first's cached promise instead of
// exercising anything.
let seq = 0;
const freshUrl = () => `${BASE}/api/v1/people/5/photo?v=${(seq += 1)}`;

function answers(status: number, body = 'PHOTO-BYTES') {
  held.fetch.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  });
}

afterEach(() => {
  held.files.clear();
  held.folderExists = false;
  vi.clearAllMocks();
});

describe('cachePersonPhoto', () => {
  it('carries X-Tenant-Id, like every other API call this device makes', async () => {
    const url = freshUrl();

    answers(200);

    await cachePersonPhoto(5, url, 'device-token', 42, BASE);

    expect(held.fetch).toHaveBeenCalledWith(url, {
      headers: { Authorization: 'Bearer device-token', 'X-Tenant-Id': '42' },
    });
  });

  it('keeps a workspace picture apart from a person of the same number — the id may be a prefixed string', async () => {
    answers(200);

    const person = await cachePersonPhoto(5, freshUrl(), 'device-token', 1, BASE);
    const workspace = await cachePersonPhoto('w5', freshUrl(), 'device-token', 5, BASE);

    expect(person).toMatch(/\/5-/);
    expect(workspace).toMatch(/\/w5-/);
    expect(workspace).not.toBe(person);
  });

  it('attaches the bearer token only when the url starts with the paired base url', async () => {
    const elsewhere = 'https://not-my-server.test/api/v1/people/5/photo';

    const uri = await cachePersonPhoto(5, elsewhere, 'device-token', 42, BASE);

    expect(uri).toBeNull();
    expect(held.fetch).not.toHaveBeenCalled();
  });

  it('writes to a temp file and moves it in, named by the person and the url version — never a bare id', async () => {
    answers(200);

    const uri = await cachePersonPhoto(5, freshUrl(), 'device-token', 1, BASE);

    // `5-<hash>`, not the old fixed `5` — two different urls for the same
    // person must not collide on one filename.
    expect(uri).toMatch(/^file:\/\/\/cache\/people-photos\/5-[0-9a-z]+$/);
    expect(uri).not.toBe('file:///cache/people-photos/5');
  });

  it('reuses the file already on disk for this exact url, without a second network fetch', async () => {
    const url = freshUrl();

    answers(200);
    const first = await cachePersonPhoto(5, url, 'device-token', 1, BASE);

    held.fetch.mockClear();

    const second = await cachePersonPhoto(5, url, 'device-token', 1, BASE);

    expect(second).toBe(first);
    expect(held.fetch).not.toHaveBeenCalled();
  });

  it('a different url for the same person gets its own file, not the same name', async () => {
    answers(200);
    const first = await cachePersonPhoto(5, freshUrl(), 'device-token', 1, BASE);
    const second = await cachePersonPhoto(5, freshUrl(), 'device-token', 1, BASE);

    expect(second).not.toBe(first);
  });

  it('caches the in-flight promise per url — two callers for the same photo share one fetch', async () => {
    const url = freshUrl();
    let resolveFetch!: (value: unknown) => void;

    held.fetch.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve; }));

    const first = cachePersonPhoto(5, url, 'device-token', 1, BASE);
    const second = cachePersonPhoto(5, url, 'device-token', 1, BASE);

    resolveFetch({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('x').buffer });

    const [uri1, uri2] = await Promise.all([first, second]);

    expect(held.fetch).toHaveBeenCalledOnce();
    expect(uri1).toBe(uri2);
  });

  it('does not cache a failed fetch — a later call tries again', async () => {
    const url = freshUrl();

    answers(404);

    const first = await cachePersonPhoto(5, url, 'device-token', 1, BASE);

    expect(first).toBeNull();

    answers(200);
    const second = await cachePersonPhoto(5, url, 'device-token', 1, BASE);

    expect(second).not.toBeNull();
    expect(held.fetch).toHaveBeenCalledTimes(2);
  });

  it('refuses a 200 that is not an image — a sign-in page is never kept as the photo', async () => {
    held.fetch.mockResolvedValue({
      ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new TextEncoder().encode('<html>').buffer,
    });

    expect(await cachePersonPhoto(5, freshUrl(), 'device-token', 1, BASE)).toBeNull();
  });

  it('answers null, silently, on a network error', async () => {
    held.fetch.mockRejectedValue(new Error('offline'));

    await expect(cachePersonPhoto(5, freshUrl(), 'device-token', 1, BASE)).resolves.toBeNull();
  });
});

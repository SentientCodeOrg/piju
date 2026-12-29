import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `deviceFileOpener` — the half of opening a file that touches the device.
 *
 * ⚠️ THE STATUS CHECK IS THE POINT OF THIS FILE. Everything else here has a
 * cheaper test somewhere: the sentences are `task-attachment-open.test.ts`'s,
 * the row is `TaskAttachments.test.tsx`'s. What only this reaches is the line
 * that refuses to write a refusal's body to disk — delete it and a 404's JSON
 * is saved as `invoice.pdf` and handed to the share sheet as somebody's
 * invoice, with every other suite still green.
 */
const held = vi.hoisted(() => ({
  fetch: vi.fn(),
  shared: [] as Array<{ uri: string; options: unknown }>,
  available: true,
  directories: [] as Array<{ name: string; existed: boolean; deleted: boolean; created: boolean }>,
  files: [] as Array<{ name: string; created: boolean; written: Uint8Array | null }>,
  folderExists: false,
  download: vi.fn(),
  head: new Uint8Array([0, 0]),
}));

vi.mock('expo-sharing', () => ({
  isAvailableAsync: async () => held.available,
  shareAsync: async (uri: string, options: unknown) => { held.shared.push({ uri, options }); },
}));
vi.mock('expo-file-system/legacy', () => ({ FileSystemUploadType: { MULTIPART: 1 }, uploadAsync: vi.fn() }));
vi.mock('expo-file-system', () => {
  class Directory {
    readonly record: { name: string; existed: boolean; deleted: boolean; created: boolean };

    constructor(_parent: unknown, name: string) {
      this.record = { name, existed: held.folderExists, deleted: false, created: false };
      held.directories.push(this.record);
    }

    get exists(): boolean { return this.record.existed; }
    delete(): void { this.record.deleted = true; this.record.existed = false; }
    create(): void { this.record.created = true; this.record.existed = true; }
  }

  class File {
    readonly record: { name: string; created: boolean; written: Uint8Array | null };

    constructor(_folder: unknown, name: string) {
      this.record = { name, created: false, written: null };
      held.files.push(this.record);
    }

    get uri(): string { return `file:///cache/opened-attachments/${this.record.name}`; }
    create(): void { this.record.created = true; }
    write(bytes: Uint8Array): void { this.record.written = bytes; }
    static downloadFileAsync = (url: string, destination: unknown, options: unknown) => held.download(url, destination, options);
    open() { return { readBytesSync: () => held.head, close: () => undefined }; }
    move(to: File): void { this.record.name = to.record.name; }
  }

  return { Directory, File, FileMode: { ReadOnly: 'r' }, Paths: { cache: { uri: 'file:///cache/' } } };
});

// platform.ts is the one file that names every native module; the rest are
// nothing to do with opening a file and are stubbed to keep this import cheap.
vi.mock('expo-application', () => ({}));
vi.mock('expo-updates', () => ({}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-crypto', () => ({ getRandomBytes: () => new Uint8Array(1), digestStringAsync: async () => '', CryptoDigestAlgorithm: {}, CryptoEncoding: {} }));
vi.mock('expo-device', () => ({ deviceName: 'Test phone', modelName: 'Phone' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({}) }));
vi.mock('../../session/expo', () => ({ expoSecureStore: () => ({}) }));

// ⚠️ THE RUNTIME'S OWN `fetch`, WHICH IS WHAT THE CODE CALLS. It used to
// import `expo/fetch` by name; that implementation never opened a socket for
// this app's plain-HTTP loopback pairing and never settled, so the opener uses
// the same global every other request in this client does.
vi.stubGlobal('fetch', held.fetch);

import { deviceLanguage, deviceExportFetcher, deviceFileFetcher, shareDeviceFile } from '../platform';

const REQUEST = {
  url: 'https://piju.test/api/v1/attachments/7',
  headers: { Accept: '*/*', Authorization: 'Bearer token' },
  name: 'brief.pdf',
  mimeType: 'application/pdf',
  signal: new AbortController().signal,
};

function answers(status: number, body = 'PDF-BYTES') {
  held.fetch.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  });
}

afterEach(() => {
  held.shared.length = 0;
  held.directories.length = 0;
  held.files.length = 0;
  held.available = true;
  held.folderExists = false;
  vi.clearAllMocks();
});

describe('deviceFileFetcher', () => {
  it('writes the bytes and answers with the file it wrote', async () => {
    answers(200);

    const fetched = await deviceFileFetcher(REQUEST);

    expect(fetched).toEqual({ status: 200, uri: 'file:///cache/opened-attachments/brief.pdf' });
    expect(held.files).toHaveLength(1);
    expect(held.files[0].name).toBe('brief.pdf');
    expect(new TextDecoder().decode(held.files[0].written!)).toBe('PDF-BYTES');
    // Fetching shares nothing: the preview draws it, and sharing is a row
    // somebody presses.
    expect(held.shared).toHaveLength(0);
  });

  it('hands a fetched file to the OS only when asked to share it', async () => {
    await shareDeviceFile('file:///cache/opened-attachments/brief.pdf', 'brief.pdf', 'application/pdf');

    expect(held.shared).toEqual([{
      uri: 'file:///cache/opened-attachments/brief.pdf',
      options: { mimeType: 'application/pdf', dialogTitle: 'brief.pdf' },
    }]);
  });

  it.each([401, 403, 404, 500])('answers %i without writing anything', async (status) => {
    answers(status, '{"success":false,"error":"no"}');

    await expect(deviceFileFetcher(REQUEST)).resolves.toEqual({ status, uri: null });

    expect(held.files).toHaveLength(0);
  });

  it('sweeps the previous open out before it writes this one', async () => {
    held.folderExists = true;
    answers(200);

    await deviceFileFetcher(REQUEST);

    expect(held.directories[0]).toMatchObject({ deleted: true, created: true });
  });

  it('carries the abort signal into the request', async () => {
    answers(200);

    await deviceFileFetcher(REQUEST);

    expect(held.fetch).toHaveBeenCalledWith(REQUEST.url, { headers: REQUEST.headers, signal: REQUEST.signal });
  });

  // A phone with no share sheet has nowhere to send the file; the drawer turns
  // this into a sentence rather than a silent success.
  it('refuses rather than pretending when the phone cannot share', async () => {
    held.available = false;

    await expect(shareDeviceFile('file:///cache/brief.pdf', 'brief.pdf', null)).rejects.toThrow();
    expect(held.shared).toHaveLength(0);
  });
});

describe('deviceExportFetcher', () => {
  const EXPORT = { ...REQUEST, url: 'https://piju.test/api/v1/notes/20/download?format=md', name: 'Plan.md' };

  it('streams to disk with the headers, in a folder of its own, and never reads the body into memory', async () => {
    held.download.mockImplementation(async (_url, destination) => destination);

    const fetched = await deviceExportFetcher(EXPORT);

    expect(held.download).toHaveBeenCalledWith(EXPORT.url, expect.anything(), { headers: EXPORT.headers, signal: EXPORT.signal });
    expect(held.fetch).not.toHaveBeenCalled();
    expect(held.directories[0]!.name).toBe('exported-notes');
    expect(fetched).toEqual({ status: 200, uri: 'file:///cache/opened-attachments/Plan.md', type: null });
  });

  it('a Markdown export that is a zip (PK magic) is renamed by nameFor', async () => {
    held.download.mockImplementation(async (_url, destination) => destination);
    held.head = new Uint8Array([0x50, 0x4b]);
    const nameFor = (type: string | null) => (type === 'application/zip' ? 'Plan.zip' : 'Plan.md');

    const fetched = await deviceExportFetcher({ ...EXPORT, nameFor });

    expect(fetched).toEqual({ status: 200, uri: 'file:///cache/opened-attachments/Plan.zip', type: 'application/zip' });
    held.head = new Uint8Array([0, 0]);
  });

  it('a refusal rejects with the status in its message; that status is answered, nothing is kept', async () => {
    held.download.mockRejectedValue(new Error('response has status 403'));

    await expect(deviceExportFetcher(EXPORT)).resolves.toEqual({ status: 403, uri: null });
  });

  it('a failure with no status (no connection, an abort) is thrown for the caller to word', async () => {
    held.download.mockRejectedValue(new Error('Network request failed'));

    await expect(deviceExportFetcher(EXPORT)).rejects.toThrow('Network request failed');
  });
});

it.each([
  ['pt-Latn-BR', 'pt-BR'], ['pt-BR', 'pt-BR'], ['pt-PT', 'pt-PT'], ['zh-Hans-CN', 'zh-Hans'],
  ['it-CH', 'it'], ['no-NO', 'nb'], ['en-US', 'en'], ['zh-Hant-TW', null], ['hr-HR', null],
])('keeps the supported device locale for %s', (locale, expected) => {
  const read = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ locale } as Intl.ResolvedDateTimeFormatOptions);
  try { expect(deviceLanguage()).toBe(expected); } finally { read.mockRestore(); }
});

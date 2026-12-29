import { beforeEach, expect, it, vi } from 'vitest';

/**
 * `deviceUploader` — the multipart upload, sent natively.
 *
 * ⚠️ `fetch` + `FormData` rejected on every dev-client build (the network
 * inspector cannot stream a file part), so this pins the native path: the
 * picked name reaches the server, the part is `file`, and the copy never
 * outlives the request.
 */
const held = vi.hoisted(() => ({
  copied: [] as Array<{ from: string; to: string }>,
  uploads: [] as Array<{ url: string; uri: string; options: Record<string, unknown> }>,
  deleted: 0,
  answer: { status: 201, body: '{"id":7}' } as { status: number; body: string } | Error,
}));

vi.mock('expo-file-system', () => {
  class Directory {
    readonly path: string;
    constructor(...parts: unknown[]) { this.path = parts.map(String).join('/'); }
    toString(): string { return this.path; }
    create(): void {}
    delete(): void { held.deleted += 1; }
  }
  class File {
    readonly uri: string;
    constructor(...parts: unknown[]) { this.uri = parts.map(String).join('/'); }
    async copy(to: File): Promise<void> { held.copied.push({ from: this.uri, to: to.uri }); }
  }
  return { Directory, File, Paths: { cache: 'cache' } };
});
vi.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { MULTIPART: 1 },
  uploadAsync: async (url: string, uri: string, options: Record<string, unknown>) => {
    held.uploads.push({ url, uri, options });
    if (held.answer instanceof Error) throw held.answer;
    return held.answer;
  },
}));
vi.mock('expo-application', () => ({}));
vi.mock('expo-updates', () => ({}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'u1' }));
vi.mock('expo-device', () => ({}));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-sharing', () => ({}));
vi.mock('expo-sqlite', () => ({}));
vi.mock('../../session/expo', () => ({ expoSecureStore: {} }));

const { deviceUploader } = await import('../platform');

beforeEach(() => {
  held.copied = [];
  held.uploads = [];
  held.deleted = 0;
  held.answer = { status: 201, body: '{"id":7}' };
});

it('uploads a copy under the picked name as the multipart part `file`', async () => {
  const answer = await deviceUploader({
    url: 'https://web.piju.app/api/v1/tasks/5/attachments',
    headers: { Authorization: 'Bearer t' },
    file: { uri: 'file:///cache/ImagePicker/0F3A.jpg', name: 'Beach.jpg', type: 'image/jpeg' },
  } as never);

  expect(held.copied).toEqual([{ from: 'file:///cache/ImagePicker/0F3A.jpg', to: 'cache/uploading/u1/Beach.jpg' }]);
  expect(held.uploads).toHaveLength(1);
  expect(held.uploads[0].uri).toBe('cache/uploading/u1/Beach.jpg');
  expect(held.uploads[0].options).toMatchObject({ httpMethod: 'POST', uploadType: 1, fieldName: 'file', mimeType: 'image/jpeg', headers: { Authorization: 'Bearer t' } });
  expect(answer).toEqual({ status: 201, body: { id: 7 } });
  expect(held.deleted).toBe(1);
});

it('drops the copy even when the upload throws', async () => {
  held.answer = new Error('offline');

  await expect(deviceUploader({ url: 'u', headers: {}, file: { uri: 'file:///a', name: 'a/b.pdf', type: 'application/pdf' } } as never)).rejects.toThrow('offline');

  expect(held.copied[0].to).toBe('cache/uploading/u1/a-b.pdf');
  expect(held.deleted).toBe(1);
});

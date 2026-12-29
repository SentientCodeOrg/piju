/** Phase P: a file picked into a note goes to the note's own endpoint, with this phone's pairing. */
import { expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({
  upload: vi.fn(async (..._args: unknown[]) => ({ status: 201, body: { success: true, attachment: { id: 77, original_name: 'p.png', filename: 'p-1.png' } } })),
}));

vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('../platform', () => ({ deviceUploader: held.upload, deviceRandomBytes: (n: number) => new Uint8Array(n) }));

import { attachToNote } from '../attach';

it('uploads to /v1/notes/{id}/attachments in the note\'s workspace, and answers what the editor links', async () => {
  const app = { pairing: { token: 'tok' }, serverUrl: 'https://piju.test' } as never;

  await expect(attachToNote(app, 7, 20, { uri: 'file:///p.png', name: 'p.png', type: 'image/png' })).resolves.toEqual({ id: 77, name: 'p.png' });
  expect(held.upload).toHaveBeenCalledWith(expect.objectContaining({
    url: 'https://piju.test/api/v1/notes/20/attachments',
    headers: expect.objectContaining({ Authorization: 'Bearer tok', 'X-Tenant-Id': '7' }),
  }));
});

it('an unpaired phone uploads nothing', async () => {
  held.upload.mockClear();

  await expect(attachToNote({ pairing: null, serverUrl: 'x' } as never, 7, 20, { uri: 'u', name: 'n', type: 't' })).rejects.toThrow('This phone is not paired.');
  expect(held.upload).not.toHaveBeenCalled();
});

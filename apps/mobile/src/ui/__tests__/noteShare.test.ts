/**
 * A note's or folder's way out: the export fetched with the bearer and handed to the
 * share sheet, and the public link (publish with the web's defaults, or take it back).
 */
import { beforeEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({
  alert: vi.fn(),
  share: vi.fn(async (..._args: unknown[]) => ({})),
  copy: vi.fn(),
  fetcher: vi.fn(),
  shareFile: vi.fn(async (..._args: unknown[]) => undefined),
  post: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown>> => ({ success: true, share: { url: 'https://piju.app/p/abc' } })),
  read: vi.fn(),
  os: 'ios',
}));

vi.mock('react-native', () => ({
  Alert: { alert: held.alert },
  Share: { share: held.share },
  Clipboard: { setString: held.copy },
  Platform: { get OS() { return held.os; } },
}));
vi.mock('../platform', () => ({ deviceExportFetcher: held.fetcher, deviceRandomBytes: 'random', shareDeviceFile: held.shareFile }));
vi.mock('@piju/core/wire/online', () => ({
  post: held.post,
  read: held.read,
  OnlineError: class OnlineError extends Error {
    status: number | null;
    constructor(message: string, status: number | null = null) { super(message); this.status = status; }
  },
}));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key' }));

import { OnlineError } from '@piju/core/wire/online';
import { shareExport, sharePublicly, type Host } from '../noteShare';

const transport = vi.fn();
const tell = vi.fn();
const fail = vi.fn();
const changed = vi.fn();
const host: Host = {
  transport: transport as never, serverUrl: 'https://piju.test', token: 'tok', tenantId: 7, tell, fail, changed,
  cancel: 'Cancel', failed: 'Failed', offline: 'Offline', busy: 'Working…', revoked: 'Taken back', labels: { unpaired: 'Unpaired', refused: 'Refused', gone: 'Gone', failed: 'Failed' },
};
const labels = { title: 'Share', hint: 'Hint', share: 'Share', copy: 'Copy address', copied: 'Address copied', revoke: 'Stop sharing', revokeConfirm: 'Sure?' };

type Button = { text: string; style?: string; onPress?: () => void };
const buttons = (): Button[] => held.alert.mock.calls.at(-1)![2] as Button[];

beforeEach(() => {
  for (const mock of [held.alert, held.share, held.copy, held.fetcher, held.shareFile, held.post, held.read, tell, fail, changed]) mock.mockClear();
  held.os = 'ios';
  held.fetcher.mockResolvedValue({ status: 200, uri: 'file:///cache/Plan.docx', type: null });
});

it('a Word download asks ?format=docx with the bearer and shares it with the docx MIME', async () => {
  await shareExport(host, 'notes/20/download?format=docx', 'Plan: Q4/1', 'docx');

  const request = held.fetcher.mock.calls[0]![0];
  expect(request.url).toBe('https://piju.test/api/v1/notes/20/download?format=docx');
  expect(request.headers.Authorization).toBe('Bearer tok');
  expect(request.name).toBe('Plan Q41.docx');
  expect(held.shareFile).toHaveBeenCalledWith('file:///cache/Plan.docx', 'Plan Q41.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
});

it('Markdown that comes back as a zip (attachments bundled) is named and shared as a zip', async () => {
  held.fetcher.mockResolvedValue({ status: 200, uri: 'file:///cache/Plan.zip', type: 'application/zip' });
  await shareExport(host, 'notes/20/download?format=md', 'Plan', 'md');

  expect(held.fetcher.mock.calls[0]![0].nameFor('application/zip')).toBe('Plan.zip');
  expect(held.fetcher.mock.calls[0]![0].nameFor('text/markdown; charset=utf-8')).toBe('Plan.md');
  expect(held.shareFile).toHaveBeenCalledWith('file:///cache/Plan.zip', 'Plan.zip', 'application/zip');
});

it('a folder download is the folder zip route', async () => {
  await shareExport(host, 'notes/folders/9/download', 'Ideas', 'zip');

  expect(held.fetcher.mock.calls[0]![0].url).toBe('https://piju.test/api/v1/notes/folders/9/download');
  expect(held.shareFile).toHaveBeenCalledWith(expect.any(String), 'Ideas.zip', 'application/zip');
});

it('a refused download says the status sentence and shares nothing', async () => {
  held.fetcher.mockResolvedValue({ status: 403, uri: null });
  await shareExport(host, 'notes/20/download?format=odt', 'Plan', 'odt');

  expect(fail).toHaveBeenCalledWith('Refused');
  expect(held.shareFile).not.toHaveBeenCalled();
});

it('Share publicly, not shared: confirms with the hint, posts the web defaults, then opens the share sheet', async () => {
  held.read.mockResolvedValue({ share: null, shareLabels: labels });
  await sharePublicly(host, 'note', 20);

  expect(held.read).toHaveBeenCalledWith(transport, 'notes/20/share');
  expect(held.alert.mock.calls[0]![1]).toBe('Hint');
  expect(held.post).not.toHaveBeenCalled();
  buttons().find((one) => one.text === 'Share')!.onPress!();
  await vi.waitFor(() => expect(held.share).toHaveBeenCalled());
  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/share',
    { title: '', show_authors: false, follow_links: false, passphrase: '', clear_passphrase: false }, 'key');
  expect(held.share).toHaveBeenCalledWith({ url: 'https://piju.app/p/abc' });
});

it('Share publicly, already shared: share link, copy link, and Stop sharing behind a confirm', async () => {
  held.read.mockResolvedValue({ share: { url: 'https://piju.app/p/abc' }, shareLabels: labels });
  await sharePublicly(host, 'note', 20);

  buttons().find((one) => one.text === 'Copy address')!.onPress!();
  expect(held.copy).toHaveBeenCalledWith('https://piju.app/p/abc');
  expect(tell).toHaveBeenCalledWith('Address copied');
  expect(fail).not.toHaveBeenCalled();
  buttons().find((one) => one.text === 'Share')!.onPress!();
  expect(held.share).toHaveBeenCalledWith({ url: 'https://piju.app/p/abc' });
  buttons().find((one) => one.style === 'destructive')!.onPress!();
  expect(held.alert.mock.calls.at(-1)![1]).toBe('Sure?');
  buttons().find((one) => one.style === 'destructive')!.onPress!();
  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/share/delete', {}, 'key');
});

it('a folder reads its own entry of the shareable list and posts under the folder path', async () => {
  held.read.mockResolvedValue({ folders: [{ id: 3, share: null }, { id: 9, share: null }], shareLabels: labels });
  await sharePublicly(host, 'folder', 9);

  expect(held.read).toHaveBeenCalledWith(transport, 'notes/folders/shares');
  buttons().find((one) => one.text === 'Share')!.onPress!();
  await vi.waitFor(() => expect(held.post).toHaveBeenCalled());
  expect(held.post.mock.calls[0]![2]).toBe('notes/folders/9/share');
});

it('a reader who may not share gets the server\'s own sentence', async () => {
  held.read.mockRejectedValue(new OnlineError('Only the board owner can share.', 403));
  await sharePublicly(host, 'note', 20);

  expect(fail).toHaveBeenCalledWith('Only the board owner can share.');
  expect(held.alert).not.toHaveBeenCalled();
});

it('Android shares the address as a message', async () => {
  held.os = 'android';
  held.read.mockResolvedValue({ share: { url: 'https://piju.app/p/abc' }, shareLabels: labels });
  await sharePublicly(host, 'note', 20);

  buttons().find((one) => one.text === 'Share')!.onPress!();
  expect(held.share).toHaveBeenCalledWith({ message: 'https://piju.app/p/abc' });
});

it('a server fault or a lost connection is never the raw message: generic failure, or the offline sentence', async () => {
  held.read.mockRejectedValue(new OnlineError('The server answered 500.', 500));
  await sharePublicly(host, 'note', 20);
  expect(fail).toHaveBeenLastCalledWith('Failed');

  held.read.mockRejectedValue(new OnlineError('fetch failed', null));
  await sharePublicly(host, 'note', 20);
  expect(fail).toHaveBeenLastCalledWith('Offline');
});

it('publishing and Stop sharing re-read what depends on them; Stop sharing says so', async () => {
  held.read.mockResolvedValue({ share: null, shareLabels: labels });
  await sharePublicly(host, 'note', 20);
  buttons().find((one) => one.text === 'Share')!.onPress!();
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));

  held.read.mockResolvedValue({ share: { url: 'https://piju.app/p/abc' }, shareLabels: labels });
  await sharePublicly(host, 'note', 20);
  buttons().find((one) => one.style === 'destructive')!.onPress!();
  buttons().find((one) => one.style === 'destructive')!.onPress!();
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  expect(tell).toHaveBeenCalledWith('Taken back');
});

it('an export shows the busy line, clears it, and ignores a second tap while it runs', async () => {
  let land: (value: unknown) => void = () => {};
  held.fetcher.mockImplementationOnce(() => new Promise((resolve) => { land = resolve; }));
  const first = shareExport(host, 'notes/20/download?format=docx', 'Plan', 'docx');
  await shareExport(host, 'notes/20/download?format=docx', 'Plan', 'docx');

  expect(held.fetcher).toHaveBeenCalledTimes(1);
  expect(tell).toHaveBeenNthCalledWith(1, 'Working…');
  land({ status: 200, uri: 'file:///x/Plan.docx', type: null });
  await first;
  expect(tell).toHaveBeenLastCalledWith('');
  await shareExport(host, 'notes/20/download?format=docx', 'Plan', 'docx');
  expect(held.fetcher).toHaveBeenCalledTimes(2);
});

it('a failed export clears the busy line first and then says the sentence; a long title is capped at 200 bytes', async () => {
  held.fetcher.mockResolvedValue({ status: 500, uri: null });
  await shareExport(host, 'notes/20/download?format=docx', 'é'.repeat(300), 'docx');

  expect(tell.mock.calls.map((call) => call[0])).toEqual(['Working…', '']);
  expect(fail).toHaveBeenCalledWith('Failed');
  expect(new TextEncoder().encode(held.fetcher.mock.calls.at(-1)![0].name).length).toBeLessThanOrEqual(205);
});

it('only Markdown is allowed to be renamed by what arrived', async () => {
  await shareExport(host, 'notes/20/download?format=docx', 'Plan', 'docx');
  expect(held.fetcher.mock.calls[0]![0].nameFor).toBeUndefined();
});

import { describe, expect, it, vi } from 'vitest';

import { AttachmentError } from '@piju/core/wire/attachments';
import { cacheName, fetchAttachment, type OpenRequest } from '../task-attachment-open';

const LABELS = { unpaired: 'pair again', refused: 'not yours', gone: 'gone', failed: 'failed' };

const FILE = { id: 7, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null };

function open(status: number | Error, uri: string | null = 'file:///cache/brief.pdf') {
  const port = vi.fn(async (_request: OpenRequest) => {
    if (status instanceof Error) {
      throw status;
    }

    return { status, uri: status >= 200 && status < 300 ? uri : null };
  });

  const cancel = new AbortController();
  const run = () => fetchAttachment(port, {
    baseUrl: 'https://piju.test',
    token: 'device-token',
    tenantId: 4,
    file: FILE,
    labels: LABELS,
    signal: cancel.signal,
  });

  return { cancel, port, run };
}

describe('opening an attached file', () => {
  it('asks the device for the bearer route, in the workspace the drawer is open in', async () => {
    const { cancel, port, run } = open(200);

    await run();

    expect(port).toHaveBeenCalledTimes(1);
    expect(port.mock.calls[0][0]).toEqual({
      url: 'https://piju.test/api/v1/attachments/7',
      headers: {
        Accept: '*/*',
        Authorization: 'Bearer device-token',
        'X-Tenant-Id': '4',
      },
      name: 'brief.pdf',
      mimeType: 'application/pdf',
      signal: cancel.signal,
    });
  });

  it.each([
    [401, LABELS.unpaired],
    [403, LABELS.refused],
    [404, LABELS.gone],
    [500, LABELS.failed],
    [418, LABELS.failed],
  ])('turns %i into a sentence the drawer can print', async (status, message) => {
    const { run } = open(status);

    await expect(run()).rejects.toThrow(message);
    await expect(run()).rejects.toBeInstanceOf(AttachmentError);
  });

  // ⚠️ A 2xx AND NO FILE IS NOT A SUCCESS. The device answers null when it had
  // the bytes and could not keep them — no room, a cache the OS reclaimed — and
  // a preview opened on that would be a blank screen with no explanation.
  it('refuses a 200 that arrived with nowhere to put it', async () => {
    const { run } = open(200, null);

    await expect(run()).rejects.toThrow(LABELS.failed);
  });

  it('answers with the file it fetched', async () => {
    const { run } = open(200, 'file:///cache/opened-attachments/brief.pdf');

    await expect(run()).resolves.toBe('file:///cache/opened-attachments/brief.pdf');
  });

  it('advises trying again only where trying again could work', async () => {
    await expect(open(500).run()).rejects.toMatchObject({ retryable: true });
    await expect(open(new Error('no connection')).run()).rejects.toMatchObject({ retryable: true, message: LABELS.failed });
    await expect(open(404).run()).rejects.toMatchObject({ retryable: false });
  });

  it('never asks the device for bytes it has no token to fetch', async () => {
    const port = vi.fn(async () => ({ status: 200, uri: 'file:///cache/brief.pdf' }));

    await expect(fetchAttachment(port, {
      baseUrl: 'https://piju.test', token: null, tenantId: 4, file: FILE, labels: LABELS,
      signal: new AbortController().signal,
    })).rejects.toThrow(LABELS.unpaired);

    expect(port).not.toHaveBeenCalled();
  });

  // The cached copy keeps the uploaded name because iOS reads the extension to
  // decide what can open it — and `original_name` is whatever was uploaded.
  it.each([
    ['brief.pdf', 'brief.pdf'],
    ['../../Documents/secrets.pdf', 'secrets.pdf'],
    ['folder\\report.xlsx', 'report.xlsx'],
    ['..', 'attachment'],
    ['', 'attachment'],
    ['   ', 'attachment'],
    ['what:now*.txt', 'whatnow.txt'],
  ])('writes %s as %s', (given, expected) => {
    expect(cacheName(given)).toBe(expected);
  });
});

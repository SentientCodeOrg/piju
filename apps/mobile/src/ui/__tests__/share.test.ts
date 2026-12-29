import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-document-picker', () => ({}));
vi.mock('../platform', () => ({}));

import type { ResolvedSharePayload, SharePayload } from 'expo-sharing';
import { takeShare, type ShareStore } from '../share';

function store(raw: SharePayload[], resolved: ResolvedSharePayload[] | Error = []) {
  const s = {
    get: () => raw,
    resolve: vi.fn(async () => { if (resolved instanceof Error) throw resolved; return resolved; }),
    clear: vi.fn(),
    keep: (_uri: string, name: string): string => `file:///kept/${name}`,
  };

  return s satisfies ShareStore;
}

const image: ResolvedSharePayload = {
  value: 'file:///group/IMG_1.jpg', shareType: 'image', contentUri: 'file:///group/IMG_1.jpg', contentType: 'image',
  contentMimeType: 'image/jpeg', originalName: null, contentSize: 1200,
};

describe('takeShare', () => {
  it('answers null and clears nothing when nothing was shared', async () => {
    const s = store([]);

    expect(await takeShare(s)).toBeNull();
    expect(s.clear).not.toHaveBeenCalled();
  });

  it("answers an empty box for Siri's empty text (D19), and clears it", async () => {
    const s = store([{ value: '', shareType: 'text', mimeType: 'text/plain' }]);

    expect(await takeShare(s)).toEqual({ value: '', files: [] });
    expect(s.clear).toHaveBeenCalledTimes(1);
  });

  it('puts text and a link on the line WITHOUT resolving (no GET of the link)', async () => {
    const s = store([
      { value: '  Read this ', shareType: 'text', mimeType: 'text/plain' },
      { value: 'https://example.com/a.pdf', shareType: 'url', mimeType: 'text/plain' },
    ]);

    expect(await takeShare(s)).toEqual({ value: 'Read this https://example.com/a.pdf', files: [] });
    expect(s.resolve).not.toHaveBeenCalled();
    expect(s.clear).toHaveBeenCalledTimes(1);
  });

  it('holds a file from the raw store when the share also carries a link, still without resolving', async () => {
    const s = store([
      { value: 'https://example.com', shareType: 'url' },
      { value: 'file:///group/Invoice.pdf', shareType: 'file', mimeType: 'application/pdf' },
    ]);

    expect(await takeShare(s)).toEqual({
      value: 'https://example.com',
      files: [{ uri: 'file:///kept/Invoice.pdf', name: 'Invoice.pdf', type: 'application/pdf', size: null }],
    });
    expect(s.resolve).not.toHaveBeenCalled();
  });

  it('resolves a file-only share, moves each file somewhere of its own, and never holds an https "file"', async () => {
    const remote: ResolvedSharePayload = { ...image, contentUri: 'https://x/y.jpg', value: 'https://x/y.jpg' };
    const s = store([{ value: 'file:///group/IMG_1.jpg', shareType: 'image', mimeType: 'image/jpeg' }], [image, remote]);

    expect(await takeShare(s)).toEqual({
      value: '',
      files: [{ uri: 'file:///kept/IMG_1.jpg', name: 'IMG_1.jpg', type: 'image/jpeg', size: 1200 }],
    });
  });

  it('falls back to the raw file when resolving fails, rather than losing the share', async () => {
    const s = store([{ value: 'file:///group/a.mov', shareType: 'video', mimeType: 'video/quicktime' }], new Error('offline'));

    expect((await takeShare(s))?.files).toEqual([{ uri: 'file:///kept/a.mov', name: 'a.mov', type: 'video/quicktime', size: null }]);
    expect(s.clear).toHaveBeenCalledTimes(1);
  });

  it('keeps the original URI when the move fails', async () => {
    const s = store([{ value: 'content://x/9', shareType: 'file', mimeType: 'application/pdf' }], new Error('no'));
    s.keep = () => { throw new Error('read-only'); };

    expect((await takeShare(s))?.files[0].uri).toBe('content://x/9');
  });
});

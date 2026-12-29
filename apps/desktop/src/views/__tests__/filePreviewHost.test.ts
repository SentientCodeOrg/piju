/**
 * `filePreviewHost.ts`'s own pure helpers — the extension → kind/type tables
 * and the forced-type rebuild, isolated from the row menus that call them —
 * plus the shared stylesheet the desktop's own lightbox draws with, since
 * nothing else on this side of the tree would ever read it.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hide, TEXT_MAX_BYTES } from '../../../../../resources/js/web/filePreview';
import { drawsFromDisk, forceBlobType, previewableKind, previewBlob, previewMimeType, previewSource, PREVIEW_SIZE_CAP_BYTES } from '../filePreviewHost';

// ⚠️ `node:fs`, NOT A CSS IMPORT — see `HabitsView.test.tsx`'s own note
// beside its identical read: a `.css` import resolves to an empty string
// under vitest+jsdom regardless of query, so the only way to guard a
// stylesheet's actual text is to read it off disk.
const testModuleUrl = import.meta.url;
const lightboxCss = readFileSync(new URL('../../../../../resources/css/shared/lightbox.css', testModuleUrl), 'utf8') as string;
const appCss = readFileSync(new URL('../../../../../resources/css/app.css', testModuleUrl), 'utf8') as string;
const desktopStylesCss = readFileSync(new URL('../../styles.css', testModuleUrl), 'utf8') as string;

describe('the lightbox stylesheet (H2)', () => {
  it('wires resources/css/shared/lightbox.css into both app.css and the desktop stylesheet — the habits.css pattern (339bc936)', () => {
    expect(appCss).toMatch(/^@import '\.\/shared\/lightbox\.css';$/m);
    expect(desktopStylesCss).toMatch(/^@import '\.\.\/\.\.\/\.\.\/resources\/css\/shared\/lightbox\.css';$/m);
  });

  it('carries the lightbox\'s own rules — moved, not copied: app.css no longer states them', () => {
    expect(lightboxCss).toMatch(/^\.tasks-lightbox\s*\{/m);
    expect(lightboxCss).toMatch(/\.tasks-lightbox-pdf\s*\{/);
    expect(lightboxCss).toMatch(/\.tasks-lightbox-image\s*\{/);
    expect(appCss).not.toMatch(/\.tasks-lightbox/);
  });
});

describe('previewableKind', () => {
  it('classifies every image extension the server\'s AttachmentPreview::TYPES image family knows, plus PDF', () => {
    for (const name of ['a.png', 'a.jpg', 'a.jpeg', 'a.gif', 'a.webp', 'a.avif', 'a.bmp']) {
      expect(previewableKind(name)).toBe('image');
    }
    expect(previewableKind('a.pdf')).toBe('pdf');
  });

  it('refuses anything the desktop\'s own scope leaves out, case-insensitively matched', () => {
    expect(previewableKind('a.PDF')).toBe('pdf');
    expect(previewableKind('a.JPG')).toBe('image');
    expect(previewableKind('a.docx')).toBeNull();
    expect(previewableKind('a.xlsx')).toBeNull();
    expect(previewableKind('a.zip')).toBeNull();
    expect(previewableKind('a.html')).toBeNull();
    expect(previewableKind('a.svg')).toBeNull();
    expect(previewableKind('a.constructor')).toBeNull();
    expect(previewableKind('noextension')).toBeNull();
  });

  it('classifies the text, audio and video families as AttachmentPreview::TYPES does', () => {
    expect(previewableKind('a.MD')).toBe('text');
    expect(previewableKind('a.markdown')).toBe('text');
    expect(previewableKind('a.txt')).toBe('text');
    expect(previewableKind('a.json')).toBe('text');
    expect(previewableKind('a.mp3')).toBe('audio');
    expect(previewableKind('a.ogg')).toBe('audio');
    expect(previewableKind('a.mov')).toBe('video');
    expect(previewableKind('a.webm')).toBe('video');
  });

  it('draws a PDF, a sound and a film from asset://, a text and an image from blob:', () => {
    expect(['image', 'pdf', 'text', 'audio', 'video'].filter(kind => drawsFromDisk(kind as never))).toEqual(['pdf', 'audio', 'video']);
  });
});

describe('forceBlobType', () => {
  it('rebuilds a PDF\'s blob with application/pdf, discarding a server type that disagreed', () => {
    const sniffedAsHtml = new Blob(['<script>alert(1)</script>'], { type: 'text/html' });
    const forced = forceBlobType(sniffedAsHtml, 'invoice.pdf');
    expect(forced?.type).toBe('application/pdf');
  });

  it('rebuilds an image\'s blob with its own type from the name', () => {
    const raw = new Blob(['bytes'], { type: 'application/octet-stream' });
    expect(forceBlobType(raw, 'photo.JPG')?.type).toBe('image/jpeg');
    expect(forceBlobType(raw, 'photo.avif')?.type).toBe('image/avif');
    expect(forceBlobType(raw, 'photo.bmp')?.type).toBe('image/bmp');
  });

  it('answers null for a name previewableKind already refuses', () => {
    expect(forceBlobType(new Blob(['x']), 'notes.docx')).toBeNull();
  });

  it('keeps the same bytes, only the type changes', async () => {
    const raw = new Blob(['exact-bytes'], { type: 'text/html' });
    const forced = forceBlobType(raw, 'a.pdf')!;
    expect(await forced.text()).toBe('exact-bytes');
  });
});

describe('previewMimeType', () => {
  it('never lets a text-family name become text/html, or anything but text/plain', () => {
    for (const name of ['a.md', 'a.markdown', 'a.txt', 'a.xml', 'a.json', 'a.csv', 'a.log', 'a.yml', 'a.sql', 'a.srt']) {
      expect(previewMimeType(name)).toBe('text/plain;charset=utf-8');
    }
    for (const name of ['a.html', 'a.htm', 'a.xhtml', 'a.svg']) expect(previewMimeType(name)).toBeNull();
    const sniffedAsHtml = new Blob(['<script>alert(1)</script>'], { type: 'text/html' });
    expect(forceBlobType(sniffedAsHtml, 'notes.md')?.type).toBe('text/plain;charset=utf-8');
  });

  it('agrees with previewableKind on what it refuses', () => {
    expect(previewMimeType('a.docx')).toBeNull();
    expect(previewableKind('a.docx')).toBeNull();
  });
});

it('caps the in-page preview at 25 MB, past which Preview falls back to Download', () => {
  expect(PREVIEW_SIZE_CAP_BYTES).toBe(25 * 1024 * 1024);
});

describe('previewBlob — the web lightbox drawn from the bytes this device fetched', () => {
  const blobUrl = 'blob:desktop-preview';
  const serve = (body: string) => vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === blobUrl
    ? new Response(body) : new Response('', { status: 404 }))));
  const stage = () => document.querySelector<HTMLElement>('.tasks-lightbox-stage')!;

  afterEach(() => { hide(); vi.unstubAllGlobals(); });

  it('renders a .md through the client mirror of TaskMarkdown — a heading, not the characters — and never its raw tags', async () => {
    serve('# Agenda\n\n- one <script>alert(1)</script>\n');
    previewBlob({ id: 5, name: 'notes.md' }, 'text', blobUrl, vi.fn());
    const body = stage().querySelector<HTMLElement>('.tasks-lightbox-md.tasks-markdown')!;
    await vi.waitFor(() => expect(body.querySelector('h1')?.textContent).toBe('Agenda'));
    expect(body.querySelector('li')).not.toBeNull();
    expect(body.querySelector('script')).toBeNull();
    expect(fetch).toHaveBeenCalledWith(blobUrl);
  });

  it('shows a .txt as characters in a <pre>, fetched off the blob: URL rather than a cookie route', async () => {
    serve('line one\n<b>not bold</b>\n');
    previewBlob({ id: 6, name: 'log.txt' }, 'text', blobUrl, vi.fn());
    const pre = stage().querySelector('pre.tasks-lightbox-text')!;
    await vi.waitFor(() => expect(pre.textContent).toBe('line one\n<b>not bold</b>\n'));
    expect(pre.querySelector('b')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(blobUrl);
  });

  it('offers the Download over the text cap instead of drawing it inline', async () => {
    serve('x'.repeat(TEXT_MAX_BYTES + 1));
    const download = vi.fn();
    previewBlob({ id: 7, name: 'huge.log' }, 'text', blobUrl, download);
    await vi.waitFor(() => expect(stage().querySelector('.tasks-lightbox-fallback a')).not.toBeNull());
    expect(stage().querySelector('pre')).toBeNull();
    const link = stage().querySelector<HTMLAnchorElement>('.tasks-lightbox-fallback a')!;
    link.click();
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('gives an .mp3 an <audio> playing the override, and a film a <video>', () => {
    vi.stubGlobal('fetch', vi.fn());
    previewBlob({ id: 8, name: 'memo.mp3' }, 'audio', 'asset://localhost/memo.mp3', vi.fn());
    expect(stage().querySelector('audio')?.getAttribute('src')).toBe('asset://localhost/memo.mp3');
    hide();
    previewBlob({ id: 9, name: 'clip.mov' }, 'video', 'asset://localhost/clip.mov', vi.fn());
    expect(stage().querySelector('video')?.getAttribute('src')).toBe('asset://localhost/clip.mov');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('previewSource — asset:// sniffs the bytes, so the bytes must match the name (H1)', () => {
  const bytes = (...parts: Array<string | number[]>) => new Blob(parts.map(part => (typeof part === 'string' ? part : new Uint8Array(part))));
  afterEach(() => vi.restoreAllMocks());

  it('never caches or draws a .pdf whose bytes are a page — asset:// would serve it as text/html', async () => {
    const cacheAsset = vi.fn(async () => 'asset://localhost/x.pdf');
    const created = vi.spyOn(URL, 'createObjectURL');
    expect(await previewSource(bytes('<html><script>alert(1)</script>'), 'invoice.pdf', cacheAsset)).toBeNull();
    expect(await previewSource(bytes('  %PDF-1.7'), 'invoice.pdf', cacheAsset)).toBeNull();
    expect(cacheAsset).not.toHaveBeenCalled();
    expect(created).not.toHaveBeenCalled();
  });

  it('caches a real %PDF- file and answers its asset:// URL, forced to application/pdf', async () => {
    const cacheAsset = vi.fn(async (_forced: Blob) => 'asset://localhost/x.pdf');
    expect(await previewSource(bytes('%PDF-1.7\n'), 'invoice.PDF', cacheAsset)).toBe('asset://localhost/x.pdf');
    expect(cacheAsset.mock.calls[0][0].type).toBe('application/pdf');
  });

  it('checks each sound and film by its own signature, and refuses markup under any of their names', async () => {
    const cacheAsset = vi.fn(async () => 'asset://ok');
    const good: Array<[string, Blob]> = [
      ['a.mp3', bytes('ID3')], ['a.mp3', bytes([0xff, 0xfb, 0x90])], ['a.aac', bytes([0xff, 0xf1, 0x50])],
      ['a.mp4', bytes([0, 0, 0, 0x18], 'ftypisom')], ['a.m4a', bytes([0, 0, 0, 0x18], 'ftypM4A ')], ['a.m4v', bytes([0, 0, 0, 0x18], 'ftypmp42')],
      ['a.mov', bytes([0, 0, 0, 8], 'wide')], ['a.mov', bytes([0, 0, 0, 0x14], 'ftypqt  ')],
      ['a.webm', bytes([0x1a, 0x45, 0xdf, 0xa3])], ['a.ogg', bytes('OggS')], ['a.opus', bytes('OggS')], ['a.ogv', bytes('OggS')], ['a.oga', bytes('OggS')],
      ['a.wav', bytes('RIFF', [0, 0, 0, 0], 'WAVE')], ['a.flac', bytes('fLaC')],
    ];
    for (const [name, blob] of good) expect(await previewSource(blob, name, cacheAsset), name).toBe('asset://ok');
    for (const name of ['a.mp3', 'a.aac', 'a.mp4', 'a.m4a', 'a.m4v', 'a.mov', 'a.webm', 'a.ogg', 'a.wav', 'a.flac']) {
      expect(await previewSource(bytes('<!DOCTYPE html><script>alert(1)</script>'), name, cacheAsset), name).toBeNull();
    }
    expect(await previewSource(bytes('RIFF', [0, 0, 0, 0], 'AVI '), 'a.wav', cacheAsset)).toBeNull();
    expect(cacheAsset).toHaveBeenCalledTimes(good.length);
  });

  it('leaves an image and a text on a blob: URL of the forced type, no signature asked', async () => {
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    expect(await previewSource(bytes('<svg onload=alert(1)>'), 'a.png')).toBe('blob:x');
    expect((created.mock.calls[0][0] as Blob).type).toBe('image/png');
    expect(await previewSource(bytes('x'), 'a.docx')).toBeNull();
  });
});

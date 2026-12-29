/**
 * The desktop's thin host over the web's own in-page file preview
 * (`resources/js/web/filePreview.ts`'s lightbox) — mounted, not rebuilt
 * (AGENTS.md's own rule: "mount the web's own components through thin
 * hosts"). Importing `filePreview.ts` registers `window.TasksFilePreview` as
 * a side effect (that file's own docblock) — the same module `web/drawer.ts`
 * and three React mount effects already import; this file's own import does
 * the same for the desktop bundle.
 *
 * ⚠️ THE DESKTOP HAS NO SESSION-COOKIE ROUTE TO DRAW FROM. `filePreview.ts`'s
 * `draw()` normally builds `previewUrl(file.id)` itself (a same-origin,
 * cookie-authorised path); this device authorises with a bearer token
 * instead, so its caller (`RowMenus.tsx`) fetches the bytes itself and hands
 * this file a `blob:` URL, which `show()`'s own `src` override draws and
 * links to in place of that route.
 *
 * ⚠️ IMAGE, PDF, TEXT, AUDIO AND VIDEO — every kind the lightbox draws from
 * the file's own bytes. Doc, sheet and archive stay the native open: the web
 * draws those from a server conversion (LibreOffice, an archive listing) no
 * bearer route serves. Text is fetched back off its `blob:` URL (CSP
 * `connect-src blob:`); a `.md` is rendered here by `toHtml()`, the client
 * mirror of the server's `TaskMarkdown`, never the file's bytes as HTML.
 *
 * ⚠️ THE BLOB'S `type` IS FORCED FROM THE EXTENSION, NEVER THE SERVER'S
 * `Content-Type`. `fetchAttachmentBlob` hands back whatever the response
 * declared, which a file whose true bytes disagree with its name could set to
 * anything — `text/html` included. Drawing that as `text/html` inside an
 * `<iframe>` at this app's own origin would be a renderer running content this
 * device never asked to run; {@link forceBlobType} rebuilds the `Blob` with
 * the type `previewMimeType` derives from the NAME instead, the same
 * extension → type table `app/Services/AttachmentPreview.php`'s `TYPES` keeps
 * for the identical reason on the server.
 */

import { toHtml } from '@piju/core/prose/html';
import { domEntity } from '../../../../resources/js/web/entity';
import { show as showLightbox, type PreviewFile } from '../../../../resources/js/web/filePreview';
import { richWords } from '../rich/ProseHtml';

export type PreviewableKind = 'image' | 'pdf' | 'text' | 'audio' | 'video';

// ⚠️ TEXT IS text/plain, NEVER THE FILE'S OWN TYPE — `.xml`/`.json` included, as on the server.
const TEXT = 'text/plain;charset=utf-8';

/** `AttachmentPreview::TYPES` for the kinds this host draws — extension → [kind, type]. */
const TYPES: Record<string, [PreviewableKind, string]> = {
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], gif: ['image', 'image/gif'],
  webp: ['image', 'image/webp'], avif: ['image', 'image/avif'], bmp: ['image', 'image/bmp'],
  pdf: ['pdf', 'application/pdf'],
  txt: ['text', TEXT], text: ['text', TEXT], log: ['text', TEXT], md: ['text', TEXT], markdown: ['text', TEXT],
  csv: ['text', TEXT], tsv: ['text', TEXT], json: ['text', TEXT], xml: ['text', TEXT], yml: ['text', TEXT],
  yaml: ['text', TEXT], ini: ['text', TEXT], conf: ['text', TEXT], sql: ['text', TEXT], vtt: ['text', TEXT], srt: ['text', TEXT],
  mp3: ['audio', 'audio/mpeg'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], wav: ['audio', 'audio/wav'],
  flac: ['audio', 'audio/flac'], ogg: ['audio', 'audio/ogg'], oga: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'],
  mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], webm: ['video', 'video/webm'], ogv: ['video', 'video/ogg'],
  mov: ['video', 'video/quicktime'],
};

function typeOf(name: string): [PreviewableKind, string] | null {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(TYPES, extension) ? TYPES[extension] : null;
}

/**
 * A guess from the extension — the same kind of guess `platform/attachments
 * .ts`'s `guessMimeType` already makes for the download flow, never from
 * bytes this device has not fetched yet.
 */
export function previewableKind(name: string): PreviewableKind | null {
  return typeOf(name)?.[0] ?? null;
}

/** The exact type {@link forceBlobType} rebuilds the fetched bytes as — null for anything {@link previewableKind} already refused. */
export function previewMimeType(name: string): string | null {
  return typeOf(name)?.[1] ?? null;
}

/**
 * Drawn from `asset://` rather than `blob:` — a PDF because WKWebView draws a
 * `blob:` PDF frame blank, a sound or film because `asset://` answers the
 * Range requests WebKit's player seeks with, off a file rather than memory.
 */
export function drawsFromDisk(kind: PreviewableKind): boolean {
  return kind === 'pdf' || kind === 'audio' || kind === 'video';
}

/**
 * Rebuild `blob` with the type the NAME says, discarding whatever the server
 * declared. `Blob`'s own constructor reads another `Blob` as a `BlobPart` and
 * copies its bytes, so this costs no extra fetch or `arrayBuffer()` await.
 *
 * @returns null for a name {@link previewableKind} would not preview either — never called with one, but honest about the case if it were.
 */
export function forceBlobType(blob: Blob, name: string): Blob | null {
  const type = previewMimeType(name);
  return type === null ? null : new Blob([blob], { type });
}

const ascii = (b: Uint8Array, at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
const mpeg = (b: Uint8Array, mask: number) => ascii(b, 0, 'ID3') || (b[0] === 0xff && (b[1] & mask) === (0xf0 & mask));
const isoMedia = (b: Uint8Array, ...boxes: string[]) => boxes.some(box => ascii(b, 4, box));
const ogg = (b: Uint8Array) => ascii(b, 0, 'OggS');

/**
 * What each {@link drawsFromDisk} extension's own bytes must start with.
 *
 * ⚠️ `asset://` IGNORES {@link forceBlobType}: Tauri's asset protocol sniffs
 * the served type from the file's BYTES (`tauri/src/protocol/asset.rs`, the
 * `infer` crate, which knows HTML), so a `.pdf` whose bytes are a page would
 * be framed as `text/html` at this app's own origin and run its script. None
 * of these signatures can start with `<`, so a file that passes is never
 * sniffed as markup; one that fails is refused, never drawn.
 */
const MAGIC: Record<string, (b: Uint8Array) => boolean> = {
  pdf: b => ascii(b, 0, '%PDF-'),
  mp3: b => mpeg(b, 0xe0), aac: b => mpeg(b, 0xf6),
  m4a: b => isoMedia(b, 'ftyp'), mp4: b => isoMedia(b, 'ftyp'), m4v: b => isoMedia(b, 'ftyp'),
  mov: b => isoMedia(b, 'ftyp', 'moov', 'mdat', 'wide'),
  webm: b => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  ogg, oga: ogg, opus: ogg, ogv: ogg,
  wav: b => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE'),
  flac: b => ascii(b, 0, 'fLaC'),
};

/**
 * The URL to draw `blob` from, or null to refuse — the ONE path every
 * Preview caller takes, so the type forcing and the magic-byte check cannot
 * be skipped by one of them. An `asset://` URL from `cacheAsset` for a
 * {@link drawsFromDisk} kind, a `blob:` URL otherwise (or when `cacheAsset`
 * is absent or answers null). Null: a caller downloads instead.
 */
export async function previewSource(blob: Blob, name: string, cacheAsset?: (forced: Blob) => Promise<string | null>): Promise<string | null> {
  const kind = previewableKind(name);
  const forced = forceBlobType(blob, name);
  if (kind === null || forced === null) return null;
  if (drawsFromDisk(kind)) {
    const magic = MAGIC[name.split('.').pop()!.toLowerCase()];
    if (!magic?.(new Uint8Array(await forced.slice(0, 12).arrayBuffer()))) return null;
    const asset = await cacheAsset?.(forced) ?? null;
    if (asset !== null) return asset;
  }
  return URL.createObjectURL(forced);
}

/**
 * Past this many bytes, an image tile stays on its icon rather than fetching
 * the whole file for a thumbnail: no bearer route serves a scaled-down copy
 * (`routes/api.php` has only `api.v1.attachments.download`).
 */
export const THUMBNAIL_SIZE_CAP_BYTES = 2 * 1024 * 1024;

/**
 * Past this many bytes, Preview stays a download rather than an in-page
 * render: a multi-hundred-megabyte PDF blocking this window's one thread
 * while `Blob`/`atob` walk it is a worse failure mode than the download it
 * would otherwise be.
 */
export const PREVIEW_SIZE_CAP_BYTES = 25 * 1024 * 1024;

/** Open the lightbox on one file, drawing `blobUrl` instead of a route this device cannot reach. `onDownload`, present, replaces the lightbox's own Download link and hides "Open in tab" — see `filePreview.ts`'s own docblock on why a `blob:` URL cannot be either safely in a Tauri main window. */
export function previewBlob(attachment: { id: number; name: string }, kind: PreviewableKind, blobUrl: string, onDownload?: () => void): void {
  const file: PreviewFile = { id: attachment.id, original_name: attachment.name, preview_kind: kind, size_bytes: 0 };
  showLightbox([file], file.id, blobUrl, onDownload,
    source => toHtml(source, { mention: () => null, unknown: richWords().mentionUnknown, image: 'placeholder', entity: domEntity }));
}

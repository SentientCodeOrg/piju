/**
 * Picking a file to attach, and opening one that is already on a task.
 *
 * ⚠️ THE PICKER IS ENTIRELY RUST'S — `pick_attachment` in `src-tauri/src/lib.rs`
 * runs the dialog AND reads the chosen file, and hands back bytes, never a
 * path. A JS-facing `path: string` argument on a custom command is
 * `fs:allow-read` wearing a different name: nothing binds it to a path the
 * dialog actually returned, so any code in this webview could invoke it with
 * any path this process can read. Rule 7's guard reads `capabilities/`
 * literally and cannot see that, which is exactly why the fix is to remove
 * the argument rather than to validate it harder.
 *
 * ⚠️ THE UPLOAD PORT IS CORE'S, NOT THIS FILE'S. `uploadAttachment()`
 * (`@piju/core/wire/attachments`) already owns the size ceiling, the status
 * → sentence mapping and the idempotency key discipline; `nativeUploader`
 * below is only the desktop's `Uploader` — the multipart body a browser-style
 * `fetch` can send once the bytes are in memory.
 *
 * ⚠️ THE OPEN HALF HAS NO CORE EQUIVALENT TO REUSE. `GET
 * /api/v1/attachments/{id}` answers bytes of any type, which is exactly the
 * shape `apps/mobile/src/ui/task-attachment-open.ts` already fetches and
 * shows — but that module is mobile's own (RN `FileSystem`, a share sheet),
 * not shared code, so `openAttachment` below is the desktop's independent
 * port over the same route, mirroring its status → label shape rather than
 * importing it. Downloaded bytes still leave JS as a path: `write_attachment_cache`
 * takes bytes IN and hands a path back, the safe direction — a renderer
 * choosing where to WRITE its own cache file is not the capability rule 7
 * forbids, only a renderer choosing what to READ is.
 */

import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { openPath, revealItemInDir } from '@tauri-apps/plugin-opener';
import { AttachmentError, MAX_BYTES, type Pickable, type Uploader } from '@piju/core/wire/attachments';
import { TENANT_HEADER } from '@piju/core/wire/types';
import { exportFileName, exportMarkdown } from '@piju/core/prose/exportMarkdown';
import { t } from '../../../../resources/js/web/t';

export type NativeInvoker = <Result>(command: string, args?: Record<string, unknown>) => Promise<Result>;

/** A file `pick_attachment` already read into memory; `uri` names no path this device holds. */
export interface DesktopPickable extends Pickable { bytes: Uint8Array<ArrayBuffer> }

/**
 * ⚠️ A LOOP, NOT `String.fromCharCode(...bytes)`. Spreading a 25 MB
 * `Uint8Array` as call arguments is a stack this runtime does not have; the
 * loop costs time, never a crash, on the one file at a time this module ever
 * holds.
 */
export function bytesFromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

export function base64FromBytes(bytes: Uint8Array): string {
  let binary = '';

  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary);
}

/**
 * A previewed PDF's own bytes, written to the SAME cache
 * `write_attachment_cache` already keeps for Download, so the in-page
 * lightbox can draw it through `convertFileSrc()`'s `asset://` protocol
 * instead of a `blob:` `<iframe>` — WKWebView does not reliably render a PDF
 * that way (blank white; confirmed against Apple's own forum reports of the
 * identical symptom), while `asset://` is Tauri's own file-backed answer, the
 * same one its docs recommend for exactly this. Images stay on `blob:` — an
 * `<img>` tag has none of the iframe-specific bug. Sound and film come here
 * too — `asset://` answers the Range requests WebKit's player seeks with — so
 * this is called for `filePreviewHost.ts`'s `drawsFromDisk()` kinds.
 *
 * @returns The `asset://` URL {@link previewBlob} can draw and link to directly.
 */
export async function cachePreviewAsset(blob: Blob, attachmentId: number, name: string, call: NativeInvoker = invoke): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const path = await call<string>('write_attachment_cache', { attachmentId, name, contentsBase64: base64FromBytes(bytes) });
  return convertFileSrc(path);
}

/**
 * A MIME guess from the extension the dialog never hands over.
 *
 * ⚠️ A GUESS, NOT A REFUSAL FOR THE REST. `TaskAttachmentService::store()`
 * keeps `$file->getClientMimeType() ?: null` verbatim and validates by
 * extension, never a MIME allow-list, so `application/octet-stream` uploads
 * exactly as well as a correct guess — this table only sharpens the icon and
 * the Open control `AttachmentList` draws from `preview_kind` afterwards.
 */
const EXTENSION_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  txt: 'text/plain', csv: 'text/csv',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
  mp3: 'audio/mpeg', mp4: 'video/mp4', mov: 'video/quicktime',
};

export function guessMimeType(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIME[extension] ?? 'application/octet-stream';
}

/**
 * Open the dialog and read the chosen file, both in one Rust command. Null
 * is a cancelled dialog, not a refusal — see this file's own docblock for
 * why there is no path argument to inject here.
 */
export async function pickAttachmentFile(call: NativeInvoker = invoke): Promise<DesktopPickable | null> {
  const picked = await call<{ name: string; contentsBase64: string } | null>('pick_attachment');

  return picked === null ? null : pickableFrom(picked.name, picked.contentsBase64);
}

/** A file Rust read (the picker, a drop on a task window), as the upload takes it. */
export function pickableFrom(name: string, contentsBase64: string): DesktopPickable {
  const bytes = bytesFromBase64(contentsBase64);

  // ⚠️ NO `uri` FROM THE HOST. The path stayed in Rust; `Pickable.uri` is
  // read nowhere on this platform (`nativeUploader` reads `.bytes`, not
  // `.uri`) so a synthetic value that says so plainly is honest about it.
  return { uri: `native:${name}`, name, type: guessMimeType(name), size: bytes.length, bytes };
}

/**
 * A file the reader DROPPED on the panel, in `DesktopPickable`'s own shape —
 * the whole-drawer drop zone's counterpart to `pickAttachmentFile()`'s native
 * dialog. `dragDropEnabled: false` on the main window (`tauri.conf.json`) is
 * what lets an HTML5 `drop` hand this a real `File` at all; nothing here
 * reads a path off disk — `file.arrayBuffer()` is the browser's own read of
 * bytes the OS already handed the webview with the drop.
 */
export async function filePickable(file: File): Promise<DesktopPickable> {
  // ⚠️ CHECKED BEFORE THE READ, NOT AFTER — `uploadAttachment()`'s own
  // `MAX_BYTES` check runs on the `Pickable` this returns, which is too late
  // to save a reader from a multi-hundred-megabyte `arrayBuffer()` read this
  // window has to sit through only to throw the same refusal afterwards. The
  // message is the SAME string `uploadAttachment()` throws, so the reader
  // sees one sentence regardless of which check caught it.
  if (file.size > MAX_BYTES) throw new AttachmentError(t('desktop_file_too_large'));
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { uri: `native:${file.name}`, name: file.name, type: file.type || guessMimeType(file.name), size: file.size, bytes };
}

/**
 * The desktop's `Uploader`. `uploadAttachment()` builds the URL, the headers
 * and the idempotency key and wraps this call in its own try/catch — a
 * network failure here is left to throw, exactly like `deviceUploader` on
 * the phone, so `uploadAttachment()`'s single catch is the only one.
 */
export function nativeUploader(fetchImpl: typeof fetch): Uploader {
  return async ({ url, headers, file, fieldName, fields }) => {
    const body = new FormData();
    for (const [name, value] of Object.entries(fields ?? {})) body.append(name, value);
    // `UploadRequest.fieldName`: the workspace picture's part is `image`, not `file`.
    body.append(fieldName ?? 'file', new Blob([(file as DesktopPickable).bytes], { type: file.type }), file.name);

    const response = await fetchImpl(url, { method: 'POST', headers, body });
    const text = await response.text();
    let parsed: unknown = null;

    try {
      parsed = text === '' ? null : JSON.parse(text);
    } catch {
      parsed = null;
    }

    return { status: response.status, body: parsed };
  };
}

/** One request/response, ahead of the status → label decision below. */
export interface Fetched { status: number; path: string | null }
export type AttachmentFetcher = (request: {
  url: string; headers: Record<string, string>; attachmentId: number; name: string;
}) => Promise<Fetched>;

/** Everything this module can say, in the reader's own language — `detailLabels`'. */
export interface OpenLabels {
  /** 401 — the device holds no working credential. */
  unpaired: string;
  /** 403 — the credential is good and this account may not read that file. */
  refused: string;
  /** 404 — the row is in this device's mirror and the file is gone from the server. */
  gone: string;
  /** No connection, a 5xx, or a 2xx this device could not cache or open. */
  failed: string;
}

export interface OpenAttachmentOptions {
  baseUrl: string; token: string; tenantId: number;
  attachment: { id: number; name: string };
  labels: OpenLabels;
}

/** The status → label map `openAttachment` and `fetchAttachmentBlob` both throw by — null on 2xx. */
function statusError(status: number, labels: OpenLabels): AttachmentError | null {
  if (status === 401) return new AttachmentError(labels.unpaired);
  if (status === 403) return new AttachmentError(labels.refused);
  if (status === 404) return new AttachmentError(labels.gone);
  if (status < 200 || status >= 300) return new AttachmentError(labels.failed, status >= 500);
  return null;
}

/**
 * Fetch one attachment and hand it to whatever the OS has for it.
 *
 * @throws AttachmentError Always — `retryable` is true only where trying
 *         again later is honest advice, the same contract `uploadAttachment`
 *         and the phone's own `fetchAttachment` keep.
 */
export async function openAttachment(fetcher: AttachmentFetcher, options: OpenAttachmentOptions): Promise<void> {
  let fetched: Fetched;

  try {
    fetched = await fetcher({
      url: `${options.baseUrl}/api/v1/attachments/${options.attachment.id}`,
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${options.token}`,
        [TENANT_HEADER]: String(options.tenantId),
      },
      attachmentId: options.attachment.id,
      name: options.attachment.name,
    });
  } catch (error) {
    if (error instanceof AttachmentError) throw error;
    throw new AttachmentError(options.labels.failed, true);
  }

  const error = statusError(fetched.status, options.labels);
  if (error) throw error;
  if (fetched.path === null) throw new AttachmentError(options.labels.failed, true);
}

export interface PreviewAttachmentOptions {
  baseUrl: string; token: string; tenantId: number;
  attachment: { id: number; name: string };
  labels: OpenLabels;
}

/**
 * Fetch one attachment's bytes as a `Blob`, for the desktop's in-page
 * preview (`views/filePreviewHost.ts`) — the same route `openAttachment`
 * reads. Cached bytes are read through Tauri's asset protocol; fresh bytes
 * are kept in the same bounded cache as native downloads.
 *
 * @throws AttachmentError Always on a failure — the same status → label map
 *         `openAttachment` keeps (via {@link statusError}).
 */
export async function fetchAttachmentBlob(fetchImpl: typeof fetch, options: PreviewAttachmentOptions, call: NativeInvoker = invoke): Promise<Blob> {
  const { id: attachmentId, name } = options.attachment;
  try {
    const path = await call<string>('cached_attachment_path', { attachmentId, name });
    const cached = await fetchImpl(convertFileSrc(path));
    if (cached.ok) return cached.blob();
  } catch { /* No usable cached bytes: download them below. */ }
  let response: Response;

  try {
    response = await fetchImpl(`${options.baseUrl}/api/v1/attachments/${options.attachment.id}`, {
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${options.token}`,
        [TENANT_HEADER]: String(options.tenantId),
      },
    });
  } catch {
    throw new AttachmentError(t('desktop_file_uncached'), true);
  }

  const error = statusError(response.status, options.labels);
  if (error) throw error;

  const blob = await response.blob();
  await call('write_attachment_cache', { attachmentId, name, contentsBase64: base64FromBytes(new Uint8Array(await blob.arrayBuffer())) });
  return blob;
}

/**
 * An `/attachments/N/preview` image in prose (`rich/images.ts`) as an `asset:`
 * URL: the cached file, else the bytes fetched once and cached; null keeps the
 * stand-in — offline and uncached, refused, gone, or not a picture.
 *
 * ⚠️ CACHED UNDER `name`, WHICH NAMES THE PROFILE (`p<account>-image`). A body
 * can name any id; a cache hit is read without asking the server, so one
 * profile must never draw bytes another profile was allowed to fetch.
 * ponytail: no extension on the cached file, so the asset protocol sniffs the
 * type — an SVG upload is not sniffed and keeps the stand-in.
 */
export async function attachmentImageUrl(
  fetchImpl: typeof fetch,
  options: { baseUrl: string; token: string; tenantId: number; name: string },
  attachmentId: number,
  call: NativeInvoker = invoke,
): Promise<string | null> {
  const { name } = options;
  try {
    return convertFileSrc(await call<string>('cached_attachment_path', { attachmentId, name }));
  } catch { /* Not cached here: fetch it below. */ }
  let response: Response;
  try {
    response = await fetchImpl(`${options.baseUrl}/api/v1/attachments/${attachmentId}`, {
      headers: { Accept: 'image/*', Authorization: `Bearer ${options.token}`, [TENANT_HEADER]: String(options.tenantId) },
    });
  } catch {
    return null;
  }
  if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('image/')) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  const path = await call<string>('write_attachment_cache', { attachmentId, name, contentsBase64: base64FromBytes(bytes) }).catch(() => null);
  return path === null ? null : convertFileSrc(path);
}

/**
 * The real device: fetch the bytes, cache them under this attachment's id
 * (`write_attachment_cache` — never a bare `original_name`, two tasks can
 * each hold a file called the same thing) and launch the OS's own handler
 * for it via the `opener` plugin, already granted `allow-open-path`.
 */
const NOT_OPENABLE = 'not-openable:';

export function nativeAttachmentFetcher(
  fetchImpl: typeof fetch = fetch,
  call: NativeInvoker = invoke,
  openPathFn: (path: string) => Promise<void> = openPath,
  revealFn: (path: string) => Promise<void> = revealItemInDir,
): AttachmentFetcher {
  return async ({ url, headers, attachmentId, name }) => {
    // Attachment bytes are immutable; names and access are kept current by sync.
    let cached: string | null = null;
    try {
      cached = await call<string>('cached_attachment_path', { attachmentId, name });
    } catch (error) {
      if (typeof error === 'string' && error.startsWith(NOT_OPENABLE)) {
        const path = error.slice(NOT_OPENABLE.length);
        await revealFn(path);
        return { status: 200, path };
      }
    }
    if (cached) {
      await openPathFn(cached);
      return { status: 200, path: cached };
    }
    let response: Response;
    try {
      response = await fetchImpl(url, { headers });
    } catch {
      throw new AttachmentError(t('desktop_file_uncached'), true);
    }

    if (response.status < 200 || response.status >= 300) {
      return { status: response.status, path: null };
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    let path: string;

    try {
      path = await call<string>('write_attachment_cache', {
        attachmentId, name, contentsBase64: base64FromBytes(bytes),
      });
    } catch (error) {
      // A program or script (`lib.rs`'s launcher list) is cached, quarantined
      // and shown in Finder — never handed to the OS to run.
      if (typeof error !== 'string' || !error.startsWith(NOT_OPENABLE)) throw error;
      path = error.slice(NOT_OPENABLE.length);
      await revealFn(path);
      return { status: response.status, path };
    }

    await openPathFn(path);

    return { status: response.status, path };
  };
}

/**
 * A workspace's picture as a `data:` URL — the only remote image this
 * webview's CSP admits (`img-src … data:`), so the rail's switcher can wear it
 * and `marks` can keep it for an offline start.
 *
 * ⚠️ THE TOKEN GOES ONLY TO THIS APP'S OWN ORIGIN. The URL came from the
 * server (`WorkspaceRow.image`), but a bearer header is attached to nothing
 * that does not start with `baseUrl` — anything else answers null and the
 * glyph stands in. Any failure is null too: a missing picture is not an error.
 */
export async function fetchWorkspaceImage(fetchImpl: typeof fetch, baseUrl: string, token: string, url: string, tenantId?: number): Promise<string | null> {
  if (!url.startsWith(`${baseUrl}/`)) return null;
  // A network failure throws, so the caller can tell "offline" (ask again) from "refused" (null).
  // `tenantId`: a colleague's photo is checked against the workspace the header names (`PeopleController::photo()`).
  const response = await fetchImpl(url, { headers: {
    Accept: 'image/*', Authorization: `Bearer ${token}`, ...(tenantId === undefined ? {} : { [TENANT_HEADER]: String(tenantId) }),
  } });
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.startsWith('image/')) return null;
  return `data:${type};base64,${base64FromBytes(new Uint8Array(await response.arrayBuffer()))}`;
}

/**
 * The reader's own account photo (`GET /api/v1/profile/photo` — added for the
 * phone, same route, same "the caller's own face, no id" shape) as a `Blob`,
 * so the caller can wrap it in an object URL instead of a base64 `data:` one
 * (`chrome/profilePhoto.ts` holds it in memory for the session; unlike a
 * workspace's picture it is never written to `marks`). 404 (no photo) and any
 * other refusal both answer null; a network failure still throws.
 */
export async function fetchProfilePhoto(fetchImpl: typeof fetch, baseUrl: string, token: string): Promise<Blob | null> {
  const response = await fetchImpl(`${baseUrl}/api/v1/profile/photo`, { headers: { Accept: 'image/*', Authorization: `Bearer ${token}` } });
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.startsWith('image/')) return null;
  return response.blob();
}

/**
 * Download one note (plan 2026-09-30 D7) through Rust's `save_file` dialog.
 * Online, a body naming `/attachments/N/preview` asks the API twin, which
 * holds the visibility rule and answers a zip or a `.md`; otherwise — offline,
 * no attachment, or the server refused — the `.md` built here from the stored
 * body. `false` when the person cancelled the dialog.
 *
 * RTF, Word and OpenDocument only the server writes: they need `online` (and, from the caller, no
 * queued edit of the note), and throws otherwise or when the server refuses.
 */
export async function saveNote(
  deps: { fetchImpl: typeof fetch; baseUrl: string; token: string; call?: NativeInvoker },
  tenantId: number,
  note: { id: number; title: string; body: string },
  words: { name: (id: number) => string | null; unknown: string },
  online: boolean,
  format: 'md' | 'rtf' | 'docx' | 'odt' = 'md',
): Promise<boolean> {
  const call = deps.call ?? invoke;
  const base = exportFileName(note.title, `note-${note.id}`);
  if (format !== 'md') {
    if (!online || note.id <= 0) throw new Error(`${format} needs the server`);
    const response = await deps.fetchImpl(`${deps.baseUrl}/api/v1/notes/${note.id}/download?format=${format}`, {
      headers: { Accept: '*/*', Authorization: `Bearer ${deps.token}`, [TENANT_HEADER]: String(tenantId) },
    });
    if (!response.ok) throw new Error(`${format} download answered ${response.status}`);
    return call<boolean>('save_file', { name: `${base}.${format}`, contentsBase64: base64FromBytes(new Uint8Array(await response.arrayBuffer())) });
  }
  if (online && note.id > 0 && /\/attachments\/\d+\/preview/.test(note.body)) {
    try {
      const response = await deps.fetchImpl(`${deps.baseUrl}/api/v1/notes/${note.id}/download`, {
        headers: { Accept: '*/*', Authorization: `Bearer ${deps.token}`, [TENANT_HEADER]: String(tenantId) },
      });
      if (response.ok) {
        const zip = (response.headers.get('content-type') ?? '').startsWith('application/zip');
        return await call<boolean>('save_file', {
          name: `${base}${zip ? '.zip' : '.md'}`, contentsBase64: base64FromBytes(new Uint8Array(await response.arrayBuffer())),
        });
      }
    } catch { /* Unreachable after all: the local `.md` below. */ }
  }
  const markdown = exportMarkdown(note.title, note.body, { ...words, origin: deps.baseUrl });
  return call<boolean>('save_file', { name: `${base}.md`, contentsBase64: base64FromBytes(new TextEncoder().encode(markdown)) });
}

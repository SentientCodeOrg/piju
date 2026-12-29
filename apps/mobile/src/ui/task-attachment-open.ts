/**
 * Opening a file that is already on a task.
 *
 * ⚠️ THE BYTES HAVE A ROUTE OF THEIR OWN, AND THIS IS WHY THEY NEEDED ONE. The
 * web serves an attachment from inside its session guard
 * (`routes/app.php:1896`), and this app holds a bearer token precisely so it
 * never holds a session cookie on `.piju.app` — so until
 * `GET /api/v1/attachments/{id}` existed, this client could list what was
 * attached and never show any of it. The list has been drawn since the feed
 * carried the metadata; the sentence under it said opening was unsupported.
 *
 * ⚠️ THE SENTENCES ARE PASSED IN, NOT WRITTEN HERE. Everything this module
 * could say to a reader arrives as `labels`, built by the container from the
 * generated `task-detail` projection, which is `lang/{locale}/app.php`'s `js`
 * group in three locales. A sentence typed into this file would be a third
 * dictionary, English-only, invisible to `TranslationsAgreeTest` — the trap
 * `uploadAttachment` fell into and this module deliberately does not.
 *
 * ⚠️ AND THE DEVICE IS A PORT, LIKE EVERY OTHER EDGE IN THIS CLIENT. What
 * fetches bytes, writes them into the cache and hands them to the OS is
 * `deviceFileOpener` in `platform.ts`; what decides whether a status means
 * "gone", "not yours" or "try again" is here, where a test can reach it with
 * no device, no server and no file system.
 */

import { AttachmentError } from '@piju/core/wire/attachments';
import { TENANT_HEADER } from '@piju/core/wire/types';
import type { AttachedFile } from '@piju/core/view/notes';

export interface OpenRequest {
  url: string;
  headers: Record<string, string>;
  /** Already safe to write into a directory — see {@link cacheName}. */
  name: string;
  /** A file whose name depends on the answer (an export that is a `.md` or a zip): given the content-type, wins over `name`. */
  nameFor?: (contentType: string | null) => string;
  mimeType: string | null;
  /**
   * Aborted when the reader closes the drawer.
   *
   * ⚠️ THE FETCH IS WHAT THIS CANCELS, NOT THE SHARE SHEET. Once the OS has
   * been handed the file there is nothing to take back — but a large file on a
   * slow connection is seconds of fetching, and a sheet that opens over
   * whatever screen somebody moved on to is this app interrupting them.
   */
  signal: AbortSignal;
}

/** Where the bytes landed, and what the server said. */
export interface Fetched {
  status: number;
  /** The cached file, or null for any status this client refuses to write. */
  uri: string | null;
  /** The response's content-type, for a caller that must tell a zip from a text file. */
  type?: string | null;
}

/**
 * Fetch the bytes into a file the app can show.
 *
 * ⚠️ IT ANSWERS THE STATUS RATHER THAN THROWING ON ONE, and it must write
 * NOTHING for a status outside 2xx. A refusal has a JSON body; saved under the
 * file's own name and shown as the file, it is an "invoice.pdf" containing an
 * error message — worse than the sentence this module would otherwise print.
 *
 * ⚠️ AND IT NO LONGER SHARES. The first version of this handed the file
 * straight to the OS share sheet, which is where a phone's Save to Files and
 * Save Image live — but it meant the app could never SHOW anybody their own
 * attachment. Fetching and showing are now two steps, and sharing is one of
 * the things the preview offers.
 */
export type FileFetcher = (request: OpenRequest) => Promise<Fetched>;

/** Everything this module can say, in the reader's own language. */
export interface OpenLabels {
  /**
   * 401, and a phone holding no token at all.
   *
   * ⚠️ ITS OWN SENTENCE, THE WAY THE UPLOAD HAS ONE. A 401 is the token —
   * revoked from the web's security tab, or expired. "You may not open that
   * file" sends somebody to ask a colleague for a permission when what their
   * phone needs is to be paired again.
   */
  unpaired: string;
  /** 403 — the token is good, and this account may not read that file. */
  refused: string;
  /** 404 — the row is in this device's mirror and the file is not on the server. */
  gone: string;
  /** No connection, a 5xx, or a phone that cannot open that kind at all. */
  failed: string;
}

export interface OpenOptions {
  baseUrl: string;
  token: string | null;
  tenantId: number;
  file: AttachedFile;
  labels: OpenLabels;
  signal: AbortSignal;
}

/**
 * A name this file can be written under.
 *
 * ⚠️ THE ORIGINAL NAME, BECAUSE THE EXTENSION IS HOW iOS DECIDES WHAT CAN OPEN
 * IT. `Sharing.shareAsync` infers the UTI from the path, so a cached file named
 * `attachment.bin` is a share sheet with nothing on it for a PDF that would
 * otherwise have opened in the reader.
 *
 * ⚠️ AND IT IS A LEAF, NEVER A PATH. `original_name` is whatever was uploaded —
 * a browser has been talked into sending `../../Documents/x` before — so every
 * separator is dropped rather than escaped, and a name that is nothing but
 * separators and dots falls back rather than resolving somewhere.
 */
export function cacheName(name: string): string {
  const leaf = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = leaf.replace(/[\x00-\x1f:*?"<>|]/g, '').trim();

  return clean === '' || /^\.+$/.test(clean) ? 'attachment' : clean;
}

/**
 * Fetch one attached file, and answer with the local copy to show.
 *
 * @throws AttachmentError Always — never a bare rejection, so the drawer has
 *         something to print. `retryable` is true only where trying again
 *         later is honest advice.
 */
export async function fetchAttachment(fetch: FileFetcher, options: OpenOptions): Promise<string> {
  return (await fetchBytes(fetch, {
    url: `${options.baseUrl}/api/v1/attachments/${options.file.id}`,
    token: options.token,
    tenantId: options.tenantId,
    name: cacheName(options.file.name),
    mimeType: options.file.mimeType,
    labels: options.labels,
    signal: options.signal,
  })).uri;
}

/** The status ladder above for any bearer URL: an attachment, or a note's export. */
export async function fetchBytes(fetch: FileFetcher, options: {
  url: string;
  token: string | null;
  tenantId: number;
  name: string;
  nameFor?: (contentType: string | null) => string;
  mimeType: string | null;
  labels: OpenLabels;
  signal: AbortSignal;
}): Promise<{ uri: string; type: string | null }> {
  if (options.token === null) {
    throw new AttachmentError(options.labels.unpaired);
  }

  let fetched: Fetched;

  try {
    fetched = await fetch({
      url: options.url,
      headers: {
        // ⚠️ NOT `application/json`. This route answers bytes of any type, and
        // an Accept the server cannot satisfy is a refusal about the header
        // rather than about the file.
        Accept: '*/*',
        Authorization: `Bearer ${options.token}`,
        // The workspace the drawer is open in. The id is unique across the
        // server, so this narrows the context rather than resolving the row —
        // the same header the upload sends from the same screen.
        [TENANT_HEADER]: String(options.tenantId),
      },
      name: options.name,
      nameFor: options.nameFor,
      mimeType: options.mimeType,
      signal: options.signal,
    });
  } catch {
    throw new AttachmentError(options.labels.failed, true);
  }

  if (fetched.status === 401) {
    throw new AttachmentError(options.labels.unpaired);
  }

  if (fetched.status === 403) {
    throw new AttachmentError(options.labels.refused);
  }

  if (fetched.status === 404) {
    throw new AttachmentError(options.labels.gone);
  }

  if (fetched.status < 200 || fetched.status >= 300) {
    throw new AttachmentError(options.labels.failed, fetched.status >= 500);
  }

  // ⚠️ A 2xx WITH NO FILE IS STILL A FAILURE, and saying so here is what keeps
  // the preview from opening on nothing. The device answers null when it got
  // the bytes and could not keep them — no room on the phone, a cache the OS
  // reclaimed mid-write — which is not a refusal and is not a success either.
  if (fetched.uri === null) {
    throw new AttachmentError(options.labels.failed, true);
  }

  return { uri: fetched.uri, type: fetched.type ?? null };
}

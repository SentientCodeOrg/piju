/**
 * A note's, or a folder's, way out of the phone: a file for the share sheet, or a public link.
 *
 * Online only, both. The words come from `mobileLabels` and from the server's own
 * `shareLabels` (it answers them in the reader's language with the share state), so no
 * sentence is typed here. Passphrase, title, authors and link-following stay on the web:
 * a share made here uses the web's own defaults.
 */

import { Alert, Clipboard, Platform, Share } from 'react-native';

import { exportFileName } from '@piju/core/prose/exportMarkdown';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { OnlineError, post, read } from '@piju/core/wire/online';
import type { Transport } from '@piju/core/wire/types';
import { AttachmentError } from '@piju/core/wire/attachments';

import { deviceExportFetcher, deviceRandomBytes, shareDeviceFile } from './platform';
import { fetchBytes, type OpenLabels } from './task-attachment-open';

export type ExportFormat = 'md' | 'docx' | 'odt' | 'rtf';

const MIME: Record<ExportFormat | 'zip', string> = {
  md: 'text/markdown',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
};

/** The server's answer to "is it shared": null when it is not. */
interface Publication {
  share: { url: string } | null;
  shareLabels: ShareLabels;
}

/** The slice of `NotesScreen::shareLabels()` / `folderShareLabels()` this uses. */
export interface ShareLabels {
  title: string;
  hint: string;
  setHint?: string;
  share: string;
  copy: string;
  copied: string;
  revoke: string;
  revokeConfirm: string;
}

/** What a flow needs from the screen that started it. */
export interface Host {
  transport: Transport;
  /** The paired server and its bearer token — a file is fetched outside the transport. */
  serverUrl: string;
  token: string | null;
  tenantId: number;
  /** A notice — the busy line, "Address copied"; `''` clears it. */
  tell: (message: string) => void;
  /** An error line. */
  fail: (message: string) => void;
  cancel: string;
  /** Said when a refusal carries no sentence of its own. */
  failed: string;
  /** Said when the phone could not reach the server. */
  offline: string;
  /** Said while an export is on its way. */
  busy: string;
  /** Said when a public link was taken back. */
  revoked: string;
  /** Called after a publish or a revoke, so what depends on it is read again. */
  changed: () => void;
  labels: OpenLabels;
}

/** The server's own sentence for a refusal (4xx); no connection says so; anything else is the generic failure. */
const said = (host: Host, failure: unknown): string => {
  if (failure instanceof OnlineError) {
    if (failure.status === null) return host.offline;
    if (failure.status < 500 && failure.message !== '') return failure.message;
  }

  return host.failed;
};

/** A file name leaf of at most 200 UTF-8 bytes — a cache path has a limit, and a title does not. */
const capped = (name: string): string => {
  const encoder = new TextEncoder();
  let out = '';

  for (const char of name) {
    if (encoder.encode(out + char).length > 200) break;
    out += char;
  }

  return out;
};

// One export at a time: they share a folder, and a second would sweep the first.
let exporting = false;

/**
 * Fetch `path` (a note's export, or a folder's zip) and hand it to the share sheet.
 * Markdown answers a zip when attachments are bundled, so its extension follows what arrived.
 */
export async function shareExport(host: Host, path: string, title: string, format: ExportFormat | 'zip'): Promise<void> {
  if (exporting) return;

  const base = capped(exportFileName(title, 'note'));
  const extOf = (type: string | null): string => (format === 'md' && type?.includes('zip') ? 'zip' : format);
  const name = (type: string | null): string => `${base}.${extOf(type)}`;

  exporting = true;
  host.tell(host.busy);

  let fetched: { uri: string; type: string | null };

  try {
    fetched = await fetchBytes(deviceExportFetcher, {
      url: `${host.serverUrl}/api/v1/${path}`,
      token: host.token,
      tenantId: host.tenantId,
      name: name(null),
      // Only Markdown can come back as another kind; the others are named as asked.
      nameFor: format === 'md' ? name : undefined,
      mimeType: MIME[format],
      labels: host.labels,
      signal: new AbortController().signal,
    });
  } catch (failure) {
    exporting = false;
    host.tell('');
    host.fail(failure instanceof AttachmentError ? failure.message : host.failed);

    return;
  }

  // The share sheet stays open as long as the reader likes; neither the busy line nor the guard waits on it.
  exporting = false;
  host.tell('');

  try {
    await shareDeviceFile(fetched.uri, name(fetched.type), MIME[extOf(fetched.type) as keyof typeof MIME]);
  } catch {
    host.fail(host.failed);
  }
}

/**
 * Share a note or a folder on the web. `GET` tells whether it already is: not shared asks
 * first (the web's own hint), then publishes with the web's defaults and hands the address
 * to the share sheet; shared offers the address and Stop sharing. A refusal — a reader who
 * does not own the board — is said in the server's own sentence.
 */
export async function sharePublicly(host: Host, kind: 'note' | 'folder', id: number): Promise<void> {
  const base = kind === 'note' ? `notes/${id}/share` : `notes/folders/${id}/share`;

  let publication: Publication;

  try {
    publication = kind === 'note'
      ? await read<Publication>(host.transport, `notes/${id}/share`)
      : await folderPublication(host, id);
  } catch (failure) {
    host.fail(said(host, failure));

    return;
  }

  const { share, shareLabels: words } = publication;
  const send = (url: string): void => void Share.share(Platform.OS === 'ios' ? { url } : { message: url }).catch(() => undefined);
  const write = (path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> => post(host.transport, host.tenantId, path, body, mintIdempotencyKey(deviceRandomBytes));

  if (share === null) {
    Alert.alert(words.share, [words.setHint, words.hint].filter(Boolean).join('\n\n'), [
      { text: host.cancel, style: 'cancel' },
      {
        text: words.share,
        onPress: () => void write(base, WEB_DEFAULTS).then((answer) => {
          const url = (answer.share as { url?: string } | null)?.url;

          if (url) send(url);
          host.changed();
        }).catch((failure: unknown) => host.fail(said(host, failure))),
      },
    ]);

    return;
  }

  const stop = (): void => Alert.alert(words.revoke, words.revokeConfirm, [
    { text: host.cancel, style: 'cancel' },
    { text: words.revoke, style: 'destructive', onPress: () => void write(`${base}/delete`, {}).then(() => { host.tell(host.revoked); host.changed(); }).catch((failure: unknown) => host.fail(said(host, failure))) },
  ]);

  Alert.alert(words.title, share.url, [
    { text: words.share, onPress: () => send(share.url) },
    { text: words.copy, onPress: () => { Clipboard.setString(share.url); host.tell(words.copied); } },
    { text: words.revoke, style: 'destructive', onPress: stop },
    // Android shows three buttons and closes on a tap outside; iOS needs its way out.
    ...(Platform.OS === 'ios' ? [{ text: host.cancel, style: 'cancel' as const }] : []),
  ], { cancelable: true });
}

// The web's panel defaults (see NoteShareController::store).
const WEB_DEFAULTS = { title: '', show_authors: false, follow_links: false, passphrase: '', clear_passphrase: false };

/** The folder list answers every folder this reader may share; this one's entry is its state. */
async function folderPublication(host: Host, id: number): Promise<Publication> {
  const all = await read<{ folders: { id: number; share: { url: string } | null }[]; shareLabels: ShareLabels }>(host.transport, 'notes/folders/shares');
  const one = all.folders.find((folder) => folder.id === id);

  if (!one) throw new OnlineError(host.failed, 404);

  return { share: one.share, shareLabels: all.shareLabels };
}

/**
 * Open or share a file that is already on a task or a note — the drawer's and
 * the note sheet's one way to the bytes.
 *
 * ⚠️ ONE COPY, BECAUSE THE SECOND ONE WAS NO COPY AT ALL. This lived inside
 * `DrawerSheet`, and the note sheet — which lists the same `AttachedFile` rows
 * through the same `TaskAttachments` — never got it: a tap on a note's file
 * did nothing, and a hold went straight to "Delete". The owner reported that
 * as "opening a file does nothing".
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { AttachedFile } from '@piju/core/view/notes';
import { AttachmentError } from '@piju/core/wire/attachments';

import { useApp } from './state';
import { deviceFileFetcher, deviceFileText, shareDeviceFile } from './platform';
import { fetchAttachment } from './task-attachment-open';
import { previewKind } from './task-attachment-adapter';
import type { AttachmentNotice } from './TaskAttachments';
import { useSheet } from './sheets/host';
import type { FilePreviewProps, PreviewBody } from './sheets/FilePreviewSheet';

/**
 * What the preview draws for a file, decided once the bytes are on disk.
 *
 * ⚠️ A PDF IS DRAWN ON BOTH PLATFORMS, BY DIFFERENT RENDERERS. `WKWebView`
 * does it on iOS; Android's WebView cannot and never could, so there it is
 * `PdfRenderer` through this app's own module. {@link PdfPage} picks, and
 * tells the sheet when neither can manage a particular file.
 *
 * ⚠️ AND TEXT IS READ, NOT STREAMED. `deviceFileText` answers null for
 * anything past its ceiling, which lands in the same honest branch.
 */
const bodyFor = async (file: AttachedFile, uri: string): Promise<PreviewBody> => {
  const kind = previewKind(file.mimeType);

  if (kind === 'image') {
    return { kind: 'image', uri };
  }

  if (kind === 'pdf') {
    return { kind: 'pdf', uri };
  }

  if (kind === 'text') {
    const body = await deviceFileText(uri);

    return body === null ? { kind: 'none' } : { kind: 'text', body };
  }

  return { kind: 'none' };
};

export function useFileOpener({ tenantId, say, onRemove }: {
  tenantId: number;
  /** The list's notice line — `Opening…`, then nothing, or why it failed. */
  say: Dispatch<SetStateAction<AttachmentNotice | null>>;
  /** The preview's own Remove; absent, the preview offers none. */
  onRemove?: (file: AttachedFile) => void;
}): { openFile: (file: AttachedFile) => Promise<void>; shareFile: (file: AttachedFile) => Promise<void> } {
  const app = useApp();
  const detailLabels = taskDetailLabels(app.locale);
  /**
   * ⚠️ ONE AT A TIME, AND THE CACHE IS WHY. `deviceFileOpener` clears its
   * directory on the way in, so a second open started while the first is still
   * fetching would delete the file that one is writing — and two attachments
   * named `scan.pdf` would then share a path, which is the share sheet handing
   * somebody the wrong document rather than failing. A press while an open is
   * in flight does nothing; the sheet is about to cover the list anyway.
   *
   * ⚠️ AND THE NOTICE LINE IS BORROWED, NOT OWNED. It is the upload's line —
   * both answer "this file, right now", and a second line under the list would
   * be two places to look for one answer — so this clears it only while its own
   * `Opening…` is still standing. An upload that failed a moment ago keeps its
   * sentence; the alternative is a reader whose file never attached being told
   * nothing at all because they then opened something else.
   */
  const opening = useRef<AbortController | null>(null);
  // ⚠️ A ROOT-STACK ROUTE (D21), presented OVER the sheet that asked.
  const openPreview = useSheet<FilePreviewProps>('filePreview');

  // ⚠️ THE FETCH IS CANCELLED, NOT THE SHARE SHEET — once the OS holds the file
  // there is nothing to take back. What this stops is a sheet rising over
  // whatever screen the reader moved on to, seconds after they closed this one.
  useEffect(() => () => opening.current?.abort(), []);

  /**
   * Put the file on this device, then do one thing with it.
   *
   * ⚠️ ONE FETCH, TWO USES. Previewing and sharing both need the bytes on disk
   * behind the bearer token, and the difference between them is only what
   * happens once they are there. Two copies of this would be two places for the
   * 401/403/404 sentences and the single-flight guard to drift apart.
   */
  const withFile = async (file: AttachedFile, use: (uri: string) => void | Promise<void>) => {
    if (opening.current !== null) {
      return;
    }

    const mine = { kind: 'pending' as const, message: detailLabels.openingFile };
    const cancel = new AbortController();

    opening.current = cancel;
    say(mine);

    try {
      const uri = await fetchAttachment(deviceFileFetcher, {
        // ⚠️ THE PAIRED SERVER, NOT THE SIGN-IN ADDRESS. See `App.serverUrl`:
        // a phone paired by QR against another deployment holds a token only
        // that server knows, and `baseUrl` is where this BUILD signs in.
        baseUrl: app.serverUrl,
        token: app.pairing?.token ?? null,
        tenantId,
        file,
        labels: {
          unpaired: detailLabels.openFileUnpaired,
          refused: detailLabels.openFileRefused,
          gone: detailLabels.fileGone,
          failed: detailLabels.openFileFailed,
        },
        signal: cancel.signal,
      });

      // The sheet closed while the bytes were coming: nobody is waiting for
      // this preview, and putting one on screen would interrupt whatever they
      // moved on to.
      if (!cancel.signal.aborted) {
        await use(uri);
      }

      say((held) => (held === mine ? null : held));
    } catch (error) {
      if (!cancel.signal.aborted) {
        say({
          kind: 'error',
          message: error instanceof AttachmentError ? error.message : detailLabels.openFileFailed,
        });
      }
    } finally {
      opening.current = null;
    }
  };

  const openFile = (file: AttachedFile): Promise<void> =>
    withFile(file, async (uri) => void openPreview({
      name: file.name,
      detail: file.size,
      body: await bodyFor(file, uri),
      canRemove: onRemove !== undefined && file.canDelete === true,
      labels: { share: detailLabels.shareFile, remove: detailLabels.removeFile, noPreview: detailLabels.noPreview, close: detailLabels.close },
      onShare: () => void shareDeviceFile(uri, file.name, file.mimeType)
        .catch(() => say({ kind: 'error', message: detailLabels.openFileFailed })),
      onRemove: () => onRemove?.(file),
      onClose: () => {},
    }));

  const shareFile = (file: AttachedFile): Promise<void> =>
    withFile(file, (uri) => shareDeviceFile(uri, file.name, file.mimeType));

  return { openFile, shareFile };
}

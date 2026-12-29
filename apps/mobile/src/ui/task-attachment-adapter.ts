import type { AttachedFile } from '@piju/core/view/notes';
import type { AttachmentItem } from '@piju/ui/components/app/task/AttachmentList';

/**
 * MIME family → the shared row's `preview_kind`, whose vocabulary is
 * `App\Services\AttachmentPreview`'s own.
 *
 * ⚠️ THE SERVER DECIDES THIS BY EXTENSION AND THIS DECIDES IT BY TYPE, ON
 * PURPOSE. Copying the server's sixty-row extension table here would be a
 * second table to keep in step; the feed already carries `mime_type`, and the
 * phone renders nothing itself — the OS does — so an approximate family is all
 * the answer has to be.
 *
 * ⚠️ AND ONE BIT OF IT IS READ TODAY: NOT-NULL. `AttachmentList` gates its Open
 * on the kind, and `TaskAttachments` hands it a fixed paperclip rather than a
 * glyph per kind, because this client's icons are Phosphor names and the
 * component asks for Font Awesome ones. The kinds are named truthfully anyway,
 * so the day that mapping exists the rows are already carrying the answer.
 *
 * ⚠️ AND IT NEVER ANSWERS NULL, WHICH IS WHAT MAKES A ROW OPENABLE. The shared
 * list treats a null kind as "nothing can show this" and draws no Open — true
 * of the web's own lightbox, false of a phone, where the OS offers whatever is
 * installed for the type. An unrecognised file gets the plain file glyph and
 * the same Open as the rest.
 */
const KINDS: Array<[RegExp, string]> = [
  [/^image\//, 'image'],
  [/^audio\//, 'audio'],
  [/^video\//, 'video'],
  [/^text\//, 'text'],
  [/^application\/pdf$/, 'pdf'],
  [/wordprocessing|msword|opendocument\.text/, 'doc'],
  [/spreadsheet|ms-excel/, 'sheet'],
  [/zip|x-tar|x-rar|7z-compressed|gzip/, 'archive'],
];

export function previewKind(mimeType: string | null): string {
  const mime = (mimeType ?? '').toLowerCase();

  return KINDS.find(([pattern]) => pattern.test(mime))?.[1] ?? 'file';
}

export type TaskAttachmentProjection =
  | { state: 'loading'; items: null }
  | { state: 'ready'; items: AttachmentItem[] };

export function taskAttachmentProjection(files: AttachedFile[] | null): TaskAttachmentProjection {
  if (files === null) return { state: 'loading', items: null };
  return {
    state: 'ready',
    items: files.map((file) => ({
      id: file.id,
      original_name: file.name,
      mime_type: file.mimeType,
      size_bytes: file.sizeBytes,
      size_label: file.size,
      when_label: '',
      // The server's own answer, absent on a deployment that has never said.
      viewer_can_delete: file.canDelete === true,
      preview_kind: previewKind(file.mimeType),
    })),
  };
}

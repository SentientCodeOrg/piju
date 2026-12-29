import type { AttachedFile } from '@piju/core/view/notes';
import type { AttachmentItem } from './AttachmentList';

/**
 * MIME family → the shared row's `preview_kind`, whose vocabulary is
 * `App\Services\AttachmentPreview`'s own — for a client with no server to ask.
 *
 * ⚠️ BY TYPE, NOT THE SERVER'S EXTENSION TABLE: the feed carries `mime_type`,
 * and a native client renders nothing itself — the OS does — so a family is
 * all the answer has to be.
 *
 * ⚠️ NEVER NULL, WHICH IS WHAT MAKES A ROW OPENABLE. `AttachmentList` draws no
 * Open for a null kind (the web's lightbox cannot show it); on a phone or a
 * desk the OS offers whatever is installed, so an unknown type is 'file'.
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

/** A stored file as the shared list draws it; `canDelete` is the host's whole answer. */
export function attachmentItem(file: AttachedFile, canDelete: boolean): AttachmentItem {
  return {
    id: file.id,
    original_name: file.name,
    mime_type: file.mimeType,
    size_bytes: file.sizeBytes,
    size_label: file.size,
    when_label: '',
    viewer_can_delete: canDelete,
    preview_kind: previewKind(file.mimeType),
  };
}

/**
 * Choosing a photo, a video or a document, and putting it on a task.
 *
 * ⚠️ THE ONLY FILE HERE THAT ASKS THE OS FOR SOMETHING BELONGING TO SOMEBODY
 * ELSE. A camera roll is the most personal store on a phone; the pickers below
 * are the system's own, which means the app never sees the library — only the
 * one item the reader handed over. `expo-image-picker` needs a permission for
 * the library and `expo-document-picker` needs none, because the document
 * browser IS the consent.
 *
 * ⚠️ AND ATTACHING NEEDS SIGNAL, WHICH THIS SAYS RATHER THAN HIDES. §8 of the
 * mobile plan scopes an offline attachment queue out on purpose: a photo
 * waiting for a cell is a file this app owns for days, and the reader would
 * have been told it was saved. Every refusal here is a sentence a screen can
 * print.
 *
 * ⚠️ AND THIS FILE IS ONLY THE WAY IN. `TaskSyncFeed` sends the attachment set
 * whole, so the drawer lists what is on a task, and `task-attachment-open.ts`
 * fetches the bytes over the bearer route and hands them to the OS. The gap
 * this header used to describe — added here, invisible everywhere — closed in
 * two steps, and neither of them is an offline queue.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import { AttachmentError, uploadAttachment, uploadForComment, type CommentFile, type Pickable } from '@piju/core/wire/attachments';
import { IDEMPOTENCY_HEADER } from '@piju/core/wire/types';
import { deviceRandomBytes, deviceUploader } from './platform';
import type { App } from './state';

/**
 * A key for one upload, held across every retry of that upload.
 *
 * ⚠️ THE SAME RULE THE BATCH KEY FOLLOWS. `IdempotentWrite` answers a replay
 * with the first response, so a reply lost on a flaky connection costs a retry
 * rather than a second copy of a 20 MB video.
 */
function mintKey(): string {
  return Array.from(deviceRandomBytes(16), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The library, once the reader has allowed it. Null when they cancelled. */
export async function pickMedia(): Promise<Pickable | null> {
  const allowed = await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (!allowed.granted) {
    throw new AttachmentError('PiJu has not been allowed to read your photos.');
  }

  const picked = await ImagePicker.launchImageLibraryAsync({
    // ⚠️ BOTH, BECAUSE A PHONE'S LIBRARY IS BOTH. Offering only images is the
    // commonest way an attach button disappoints somebody holding a video of
    // the thing they are trying to explain.
    mediaTypes: ['images', 'videos'],
    // ⚠️ NO EDITING STEP. A crop dialog in front of "attach this photo" is a
    // decision nobody asked to make, and the file is evidence rather than
    // illustration.
    allowsEditing: false,
    quality: 1,
  });

  if (picked.canceled || picked.assets.length === 0) {
    return null;
  }

  const asset = picked.assets[0];

  return {
    uri: asset.uri,
    // ⚠️ A NAME, ALWAYS. The picker leaves `fileName` null for a video and for
    // anything from iCloud, and a multipart part with no filename is a part the
    // server's validator refuses as "not a file".
    name: asset.fileName ?? nameFor(asset.uri, asset.mimeType ?? null),
    type: asset.mimeType ?? 'application/octet-stream',
    size: asset.fileSize ?? null,
  };
}

/**
 * A photograph of a page — Plan with AI's Scan. Null when cancelled.
 *
 * ⚠️ JPEG AT HALF QUALITY: the plan reads one image of at most 5 MB
 * (`PLAN_FILE_MAX_BYTES`), and a full-quality 12 MP photo can pass that;
 * this app has no resizer, so a photo still too big is refused before upload.
 */
/** The camera was refused — a screen answers it with its own sentence and a way to Settings. */
export class CameraDenied extends AttachmentError {}

export async function takePhoto(): Promise<Pickable | null> {
  const allowed = await ImagePicker.requestCameraPermissionsAsync();

  if (!allowed.granted) {
    throw new CameraDenied('PiJu has not been allowed to use the camera.');
  }

  const picked = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.5 });

  if (picked.canceled || picked.assets.length === 0) {
    return null;
  }

  const asset = picked.assets[0];

  return {
    uri: asset.uri,
    name: asset.fileName ?? nameFor(asset.uri, asset.mimeType ?? 'image/jpeg'),
    type: asset.mimeType ?? 'image/jpeg',
    size: asset.fileSize ?? null,
  };
}

/** The document browser. No permission: opening it is the consent. */
export async function pickDocument(): Promise<Pickable | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    // ⚠️ COPIED INTO THE APP'S OWN CACHE. Without this the URI points into a
    // provider the OS may revoke the moment the picker closes, and the upload
    // reads zero bytes — on some files, sometimes, which is the worst way for
    // this to fail.
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (picked.canceled || picked.assets.length === 0) {
    return null;
  }

  const asset = picked.assets[0];

  return {
    uri: asset.uri,
    name: asset.name || nameFor(asset.uri, asset.mimeType ?? null),
    type: asset.mimeType ?? 'application/octet-stream',
    size: asset.size ?? null,
  };
}

/**
 * A filename for something the picker would not name.
 *
 * ⚠️ THE EXTENSION COMES OFF THE URI RATHER THAN OFF THE MIME TYPE. A mapping
 * would be a table to keep in step with whatever a phone can record next; the
 * path already ends in the right one, because that is how the OS wrote the file.
 */
export function nameFor(uri: string, mime: string | null): string {
  const tail = uri.split('?')[0].split('/').pop() ?? '';

  if (tail.includes('.')) {
    return tail;
  }

  const guess = (mime ?? '').split('/')[1] ?? 'bin';

  return `attachment.${guess.replace(/[^a-z0-9]/gi, '') || 'bin'}`;
}

/**
 * Put a picked file on a task.
 *
 * @throws AttachmentError Always, with a sentence a screen can print.
 */
export async function attach(app: App, tenantId: number, taskId: number, file: Pickable): Promise<{ id: number; name: string }> {
  if (!app.pairing) {
    throw new AttachmentError('This phone is not paired.');
  }

  const row = await uploadAttachment(deviceUploader, {
    // The paired server, not the sign-in address — `App.serverUrl`'s own note.
    baseUrl: app.serverUrl,
    token: app.pairing.token,
    tenantId,
    taskId,
    file,
    idempotencyKey: mintKey(),
  });

  // The id too: the rich editor links what it just uploaded (`/attachments/{id}/preview`).
  return { id: row.id, name: row.original_name ?? row.filename };
}

/**
 * Put a picked file into a note (A1 of the notes bigger-items plan): the
 * note's own file, linked from its prose — `/v1/notes/{id}/attachments`.
 *
 * @throws AttachmentError Always, with a sentence a screen can print.
 */
export async function attachToNote(app: App, tenantId: number, noteId: number, file: Pickable): Promise<{ id: number; name: string }> {
  if (!app.pairing) {
    throw new AttachmentError('This phone is not paired.');
  }

  const row = await uploadAttachment(deviceUploader, {
    baseUrl: app.serverUrl, token: app.pairing.token, tenantId, noteId, file, idempotencyKey: mintKey(),
  });

  return { id: row.id, name: row.original_name ?? row.filename };
}

/**
 * One picked file as a note on a board — `NoteImportController::store` over
 * the API, the web's and desktop's Import. Online only; the note arrives with
 * the next pull. Answers the server's own sentence and the note it made.
 *
 * @throws AttachmentError With the server's refusal, or `fallback`.
 */
export async function importNote(app: App, spaceId: number, file: Pickable, fallback: string): Promise<{ said: string; id: number | null }> {
  if (!app.pairing) {
    throw new AttachmentError(fallback);
  }

  let answer: { status: number; body: unknown };

  try {
    answer = await deviceUploader({
      url: `${app.serverUrl}/api/v1/spaces/${spaceId}/notes/import`,
      headers: { Accept: 'application/json', Authorization: `Bearer ${app.pairing.token}`, [IDEMPOTENCY_HEADER]: mintKey() },
      file,
      fieldName: 'files',
    });
  } catch {
    throw new AttachmentError(fallback);
  }

  const body = (answer.body ?? {}) as { success?: boolean; said?: unknown; error?: unknown; made?: Array<{ id?: unknown }> };

  if (answer.status >= 300 || body.success !== true) {
    throw new AttachmentError(typeof body.error === 'string' && body.error !== '' ? body.error : fallback);
  }

  const id = Number(body.made?.[0]?.id);

  return { said: typeof body.said === 'string' ? body.said : '', id: Number.isInteger(id) && id > 0 ? id : null };
}

/** A file picked for a comment, with the key every retry of its upload carries. */
export function commentFile(file: Pickable): CommentFile {
  return { file, key: mintKey() };
}

/**
 * Upload the files picked for a comment and answer their ids, for
 * `sayOnTask(…, attachmentIds)` to queue — core's {@link uploadForComment} with
 * this phone's pairing. Online only; an unsynced task is refused before any
 * byte moves. A file that uploaded before keeps its id and is not sent again.
 *
 * @throws AttachmentError Always, with a sentence a screen can print.
 */
export async function attachForComment(app: App, tenantId: number, taskId: number, files: CommentFile[]): Promise<number[]> {
  if (!app.pairing) {
    throw new AttachmentError('This phone is not paired.');
  }

  return uploadForComment(deviceUploader, { baseUrl: app.serverUrl, token: app.pairing.token, tenantId, taskId }, files);
}

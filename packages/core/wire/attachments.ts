/**
 * Putting a photo, a video or a document on a task.
 *
 * ⚠️ ITS OWN ENDPOINT, NOT A COMMAND, and the server's route comment gives the
 * reason: a 25 MB photo is roughly 33 MB of base64 inside one `args` value, in
 * a batch the outbox has to hold in memory and retry whole. So this is
 * multipart and it is the one write in this client that is not a queue row.
 *
 * ⚠️ WHICH IS ALSO WHY IT NEEDS SIGNAL, AND SAYS SO. §8 of the mobile plan
 * scopes an offline attachment queue out on purpose: a photo waiting for a
 * cell is a file this app owns for days — it can be deleted from the camera
 * roll, the OS can reclaim the cache directory it was copied into, and the
 * reader would be told it was saved. Capture and triage may require signal to
 * attach; what must never happen is a silent queue that loses the file.
 *
 * ⚠️ AND IT IS IDEMPOTENCY-KEYED LIKE A COMMAND BATCH. `IdempotentWrite` is on
 * this route, so a reply lost on a flaky connection is answered by the FIRST
 * response rather than by a second copy of the file. The key is minted per
 * upload and held across retries of that upload, which is the same rule the
 * batch key follows.
 *
 * ⚠️ THE UPLOAD IS A PORT, LIKE EVERY OTHER EDGE HERE. `Transport` carries a
 * JSON string body and multipart is not one, so widening it would put
 * `FormData` — a browser type — into the one module the whole store is written
 * against. A second, smaller port keeps `src/wire/` testable with no device.
 */

import { IDEMPOTENCY_HEADER, TENANT_HEADER, type AttachmentRow } from './types';

export class AttachmentError extends Error {
  /** True when trying again later is the right advice — no signal, a 5xx. */
  readonly retryable: boolean;

  constructor(message: string, retryable = false) {
    super(message);
    this.name = 'AttachmentError';
    this.retryable = retryable;
  }
}

/** A file as the platform hands it over. */
export interface Pickable {
  uri: string;
  name: string;
  /** The MIME type. `TaskAttachmentController` validates it; a guess is worse than none. */
  type: string;
  /** Bytes, when the picker knew. Used only to refuse before uploading. */
  size?: number | null;
}

export interface UploadRequest {
  url: string;
  headers: Record<string, string>;
  file: Pickable;
  /** The file's part name — `file` when unsaid. */
  fieldName?: string;
  /** Plain fields sent beside the file (Plan with AI's `space_id` and `text`). */
  fields?: Record<string, string>;
}

export interface UploadResponse {
  status: number;
  body: unknown;
}

export type Uploader = (request: UploadRequest) => Promise<UploadResponse>;

/**
 * ⚠️ THE SERVER'S OWN CEILING, CHECKED HERE FIRST. `TaskAttachmentController`
 * refuses a larger file with a 422 — after the whole thing has crossed a mobile
 * connection. Refusing it before the upload starts is the difference between
 * "that video is too big" and four minutes of progress bar followed by the same
 * sentence.
 */
export const MAX_BYTES = 25 * 1024 * 1024;

export interface UploadOptions {
  baseUrl: string;
  token: string;
  tenantId: number;
  /** The task the file goes on — or, with `noteId` instead, the note it goes into. */
  taskId?: number;
  /** A note's file (`/v1/notes/{id}/attachments`); its prose links it. */
  noteId?: number;
  file: Pickable;
  /** Minted once per upload and kept across retries of it. */
  idempotencyKey: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Upload one file and answer with the row the server made.
 *
 * @throws AttachmentError Always — never a bare rejection, so a screen has
 *         something to say. `retryable` is what decides whether "try again"
 *         is honest advice.
 */
export async function uploadAttachment(upload: Uploader, options: UploadOptions): Promise<AttachmentRow> {
  const size = options.file.size ?? null;

  if (size !== null && size > MAX_BYTES) {
    throw new AttachmentError('That file is larger than 25 MB.');
  }

  // ⚠️ A LOCAL ID CANNOT BE ATTACHED TO. A task this device made up has a
  // negative id the server has never heard of; uploading against it is a 404
  // about a row nobody can find. The caller has to sync the create first, and
  // the sheet says so rather than sending a request that cannot work.
  const onNote = options.noteId !== undefined;
  const ownerId = (onNote ? options.noteId : options.taskId) ?? 0;

  if (ownerId < 0) {
    throw new AttachmentError(onNote ? 'That note has not reached the server yet.' : 'That task has not reached the server yet.', true);
  }

  let response: UploadResponse;

  try {
    response = await upload({
      url: `${options.baseUrl}/api/v1/${onNote ? 'notes' : 'tasks'}/${ownerId}/attachments`,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${options.token}`,
        [TENANT_HEADER]: String(options.tenantId),
        [IDEMPOTENCY_HEADER]: options.idempotencyKey,
      },
      file: options.file,
    });
  } catch (error) {
    throw new AttachmentError('There was no connection, so nothing was uploaded.', true);
  }

  if (response.status === 401) {
    throw new AttachmentError('This phone is no longer paired.');
  }

  if (response.status === 403) {
    throw new AttachmentError(onNote ? 'This device may not add files to that note.' : 'This device may not attach files to that task.');
  }

  if (response.status === 404) {
    throw new AttachmentError(onNote ? 'That note is not there any more.' : 'That task is not there any more.');
  }

  if (response.status === 413 || response.status === 422) {
    throw new AttachmentError('The server would not take that file.');
  }

  if (response.status >= 500) {
    throw new AttachmentError('The server could not take it just now.', true);
  }

  if (response.status !== 200 && response.status !== 201) {
    throw new AttachmentError(`The upload answered ${response.status}.`);
  }

  const body = response.body;
  const row = isRecord(body) ? body.attachment : null;

  if (!isRecord(row) || typeof row.id !== 'number') {
    throw new AttachmentError('The upload answered without an attachment.');
  }

  return row as unknown as AttachmentRow;
}

/** `TaskCommentService::MAX_CARRIED` — how many files one comment may carry in. */
export const COMMENT_FILES_MAX = 20;

/**
 * One file picked for a comment: its idempotency key, minted once when it was
 * picked, and — once it has uploaded — the attachment's id.
 */
export interface CommentFile {
  file: Pickable;
  key: string;
  id?: number;
}

/**
 * Upload the files picked for a comment, one after another, and answer with
 * their ids — what {@link ../actions/write.ts!sayOnTask} then queues.
 *
 * ⚠️ UPLOAD FIRST, ONLINE, THEN QUEUE. A comment naming ids nothing has created
 * yet could not be replayed honestly, so this runs before the comment is
 * queued and the comment names only real ids. With no signal it throws, and
 * the composer keeps the text and the files for the reader to try again.
 *
 * ⚠️ A RETRY UPLOADS ONLY WHAT HAS NOT UPLOADED. Each entry's `id` is written
 * the moment its file lands, and an entry that has one is skipped, so a
 * failure part-way (or a local enqueue that failed after every upload) never
 * sends a file twice. The key is the entry's own, so a reply lost after the
 * server stored the file is answered from `IdempotentWrite`'s cache.
 *
 * @throws AttachmentError With a sentence a screen can print.
 */
export async function uploadForComment(
  upload: Uploader,
  options: Omit<UploadOptions, 'file' | 'idempotencyKey'>,
  files: CommentFile[]
): Promise<number[]> {
  // Before any byte moves — `uploadAttachment` says the same, but only after
  // the first file of several would have been tried.
  if (files.length > 0 && (options.taskId ?? 0) < 0) {
    throw new AttachmentError('That task has not reached the server yet.', true);
  }

  if (files.length > COMMENT_FILES_MAX) {
    throw new AttachmentError(`A comment can carry at most ${COMMENT_FILES_MAX} files.`);
  }

  for (const one of files) {
    one.id ??= (await uploadAttachment(upload, { ...options, file: one.file, idempotencyKey: one.key })).id;
  }

  return files.map((one) => one.id!);
}

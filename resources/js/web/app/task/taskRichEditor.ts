/**
 * mountTaskRichBox — the task detail's own rich-editor island, for the
 * description and the comment composer (work surfaces page 10, fix batch
 * V1). The web's own URL ADAPTER over `web/rich/host.ts`'s `mountRichBox()`
 * since phase 2 of `dev-docs/2026-09-23-rich-editor-on-every-client.md`
 * (design D2, "One mount, three transports"): the mounting logic itself —
 * the chrome injection, the retry-on-load ladder, the debounced `/` lookup,
 * the upload wiring, the cleanup order — moved to `host.ts`, which no
 * client-specific transport reaches into any more. This file's whole job
 * now is turning `TaskRichBoxIsland`'s URLs into the four PORTS `host.ts`
 * takes (`people`, `links`, `upload`, `subtask`), exactly as it always
 * answered them, through `read()`/`upload()`.
 *
 * `TaskRichBoxIsland`, `mountTaskRichBox()`'s own signature and every
 * behaviour it wires are UNCHANGED — `TaskRichBox.tsx` and `TaskSurface.tsx`
 * call this exactly as they did before this move.
 *
 * ⚠️ NOT `loadDrawer()` — see `web/richEditor.ts`'s own docblock, which
 * applies unchanged: that loader's fourteen modules are the task drawer's
 * whole vanilla ecosystem, and this screen needs only the one
 * `web/rich/editor.ts`, which `host.ts` now loads itself.
 */

import type { RichEditorLabels, RichEditorSpec } from '../../rich/chrome';
import { loadEditorModule, mountEditorBox } from '../../editorBox';
import type { LinkGroup, Person, StoredUpload } from '../../rich/host';
import type { RoomEvent } from '../../proseEditor/types';
import { previewUrl } from '../../filePreview';
import { namesFor, renderPaste } from '../../prose';
import { taskTicket } from '../../richEditor';
import { t } from '../../t';
import { read, upload } from '../../write';

/** What a task's description or comment box hands this file. */
export interface TaskRichBoxIsland {
  /**
   * The editor CHROME's own arguments — `TaskController::detailPayload()`'s
   * `description_editor.chrome` / `comment_composer.chrome` /
   * `comment_editor.chrome`. Never the field's own text.
   *
   * ⚠️ PROPS, NOT A `markup` STRING ANY MORE. `web/rich/chrome.ts` builds the
   * nodes here from these; `app.partials.rich-editor` used to be rendered by
   * the server and shipped as HTML on the wire.
   */
  chrome: RichEditorSpec;
  /**
   * The forty words the chrome is drawn with.
   *
   * ⚠️ ONE OBJECT FOR ALL THREE BOXES ON A TASK — `task.rich_editor.labels`,
   * beside the task rather than on each island, because all three say the
   * same forty words. See `App\Services\RichEditorChrome`.
   */
  labels: RichEditorLabels;
  /** `TaskMarkdown`'s rendering of what the box starts with — `''` for a composer, which always starts empty. */
  seededHtml: string;
  /** The same text as Markdown — what is stored, and what the hidden field carries. */
  markdown: string;
  boxId: string;
  valueId: string;
  /** `fill()`'s own permission gate. See this file's own top docblock. */
  editable: boolean;
  /** Whose faces the `@` picker offers. Omitted where the caller has nobody to ask (no board). */
  peopleUrl?: string;
  /** Where the `/` picker's task-link group asks. Omitted to leave that group unanswered rather than broken. */
  linksUrl?: () => string | null;
  /** The hidden field's own `change` — a save-worthy moment. See this file's own top docblock. */
  onCommit?: (markdown: string) => void;
  /** Every keystroke, before anything has been committed. */
  onInput?: (markdown: string) => void;
  /**
   * `data-rich-subtask`'s own `tasks:rich-subtask` — `web/rich/editor.ts`'s
   * own `askForSubtask()` dispatches it whenever the button (rendered only
   * where `TaskController::detailPayload()` turned the `subtasks` flag on)
   * is pressed, carrying the trimmed selection as `detail.title` — `''` for
   * an empty selection, which `host.ts` forwards as-is: the caller decides
   * an empty title means "say `md_subtask_needs_selection`", not this
   * mounting layer. Omitted where the caller has nowhere to send it (the
   * comment composer/editor, neither of which draws the button in the
   * first place).
   */
  onSubtask?: (title: string) => void;
  /**
   * Where a paperclip press or an inserted Image posts the file —
   * `POST /items/{task}/attachments`, `AttachmentUploader.tsx`'s own
   * endpoint. Omitted where the caller has nothing to answer with, matching
   * `peopleUrl`/`linksUrl` above; in practice every one of this task's three
   * boxes carries it, gated server-side instead — see
   * `TaskController::detailPayload()`'s own `uploads` flag, computed from
   * the SAME `canCommentTask()` the endpoint itself checks. With no
   * `uploads` flag on, the box draws no paperclip and no Image entry, so
   * `tasks:rich-upload` is never dispatched and this URL is never read.
   *
   * ⚠️ THE EDITOR NEVER POSTS — `web/rich/editor.ts`'s own `sendFile()`
   * dispatches `tasks:rich-upload` and hands over `done`/`failed`; only this
   * mounting layer knows which task the file belongs to, ported from
   * `task-drawer.js:15304-15351`'s own `answerUploads()`.
   */
  uploadsUrl?: string;
  /**
   * A rejected upload's own message — `task-drawer.js:15341-15349`'s own
   * `.catch(function (error) { detail.failed(); say(error.message, true); })`.
   * The box has already dropped the chip (or left the image out of the
   * prose) by the time this runs; it is only the toast.
   */
  onUploadError?: (message: string) => void;
  /**
   * The task whose description room this box may join (collab plan P6); the box's
   * `prose:*` events say how it goes (`TaskRichBox` forwards them). Absent: a comment
   * box, never in a room.
   */
  taskId?: number;
  /** The box joined or left its room (`prose:room`'s detail). */
  onRoom?: (detail: RoomEvent) => void;
  /** The box went connected with edits Node did not acknowledge in time: keep them (`RoomPort.kept`, P6 review D-B). */
  onKept?: (text: string, stored: string, unloading: boolean) => void;
}

/**
 * Answer a box's own upload port — `task-drawer.js:15304-15351`'s own
 * `answerUploads()`/`uploadOne()`, ported. `write.ts`'s own `upload()`
 * sends the SAME multipart body `uploadOne()` did (one `file` field, no
 * `Content-Type` — the browser writes the boundary) and reads the SAME
 * `{success, attachment_id, original_name}` envelope back.
 *
 * ⚠️ RESOLVES `null` ON A REFUSAL, NEVER THROWS — `host.ts`'s own
 * `upload` port contract. `island.onUploadError` is called from HERE,
 * before that `null` resolves, because the message it reports is this
 * URL's own — `host.ts` cannot compose it (see that file's own top
 * docblock: it imports nothing that could reach `t()`).
 *
 * ⚠️ NOTHING FURTHER IS DONE ON SUCCESS — no reload, no reask, no re-fill.
 * `web/rich/editor.ts`'s own `insertImage()` COMMITS the inserted `<img>`
 * through the box's ordinary `mirror(input, true)` / `change` path instead
 * of asking this layer to refresh anything; its own comment records the
 * regression that shipped before that was true: a `reload()` here used to
 * fetch a description that did not have the image in it yet and overwrite
 * the box, so the picture vanished the moment it arrived.
 *
 * @param url `island.uploadsUrl`.
 * @param onUploadError `island.onUploadError`, read once at wire time —
 *        matching `onCommit`/`onInput`/`onSubtask`, this always calls
 *        whatever `TaskRichBox.tsx`'s own ref-forwarding closure currently
 *        points at, never a value captured at mount.
 */
export function uploadPort(
  url: string,
  onUploadError: ((message: string) => void) | undefined
): (file: File, image: boolean) => Promise<StoredUpload | null> {
  return async (file: File): Promise<StoredUpload | null> => {
    const form = new FormData();

    form.append('file', file);

    const result = await upload(url, form);

    // ⚠️ `result.kind !== 'ok'` COVERS `'refused'` AND `'queued'` ALIKE.
    // `upload()` sends no `X-Offline-Queue` header, so a genuinely queued
    // answer should never reach this endpoint — treated as a failure
    // rather than assumed impossible, the same caution `write.ts`'s own
    // `WriteResult` union asks of every caller.
    if (result.kind !== 'ok') {
      onUploadError?.((result.kind === 'refused' ? result.error : null) ?? t('save_failed'));

      return null;
    }

    const id = Number(result.body.attachment_id) || 0;

    if (id === 0) {
      // A 200 carrying `success: true` with nothing to point at — treated
      // as a refusal rather than answered as stored, which itself guards
      // `!stored.id` the identical way.
      onUploadError?.(t('save_failed'));

      return null;
    }

    return {
      id,
      name: String(result.body.original_name ?? file.name ?? ''),
      url: previewUrl(id),
    };
  };
}

/**
 * Answer a box's own `/` link port — `NoteController::linkOptions()`, read
 * through `read()` because `WorkSurfacesWriteWithFetchTest::
 * test_no_governed_file_calls_fetch_directly` refuses a bare `fetch`
 * anywhere under `resources/js/web/app/**`, a GET exactly as a POST.
 *
 * ⚠️ RESOLVES `[]` RATHER THAN LEAVING THE MENU UNTOUCHED ON A REFUSAL OR
 * A NULL `linksUrl()`. `host.ts`'s own `links` port always answers the
 * query it was asked with SOME groups, even empty ones — a small, disclosed
 * difference from the pre-move code, which left a `/` menu already open
 * exactly as it was on a server refusal; a menu that resolves to "no
 * matches" instead is the more correct answer to a query that WAS asked,
 * and `linksUrl()` returning null does not happen for any caller in this
 * program today (`TaskSurface.tsx` only ever supplies a `linksUrl` that
 * always answers a URL).
 */
function linksPort(linksUrl: () => string | null): (query: string) => Promise<LinkGroup[]> {
  return async (query: string): Promise<LinkGroup[]> => {
    const url = linksUrl();

    if (url === null) {
      return [];
    }

    // ⚠️ May already carry its own query string — none of this file's
    // callers do today, kept for parity with `web/richEditor.ts`'s own
    // `lookUp()`.
    const join = url.indexOf('?') === -1 ? '?' : '&';
    const answer = await read(`${url}${join}q=${encodeURIComponent(query)}`);

    if (answer.kind !== 'ok') {
      return [];
    }

    const body = answer.body as { groups?: unknown[] };

    return (body.groups ?? []) as unknown as LinkGroup[];
  };
}

/**
 * Answer a box's own `@` port — the board's assignable list, read through
 * `read()` for the identical reason `linksPort()` is.
 *
 * ⚠️ `users`, THE ENDPOINT'S OWN KEY — see `web/richEditor.ts`'s identical
 * note and `AssignablePayloadKeyTest`'s own reader list.
 */
function peoplePort(peopleUrl: string): () => Promise<Person[]> {
  return async (): Promise<Person[]> => {
    const answer = await read(peopleUrl);
    const body = (answer.kind === 'ok' ? answer.body : {}) as { users?: unknown[] };

    return (body.users ?? []) as unknown as Person[];
  };
}

/**
 * Put the editor's chrome into a host element, bind it, and answer with the
 * way to take all of it back. See this file's own top docblock for what
 * this now does: translate `island`'s URLs into `host.ts`'s ports.
 */
export function mountTaskRichBox(host: HTMLElement, island: TaskRichBoxIsland): () => void {
  // The same chunk the engine's mount loads; one global renderer, set once it is in.
  void loadEditorModule().then((mod) => mod.renderPastesWith(renderPaste), () => {});

  return mountEditorBox(
    host,
    {
      chrome: island.chrome,
      labels: island.labels,
      seededHtml: island.seededHtml,
      markdown: island.markdown,
      boxId: island.boxId,
      valueId: island.valueId,
      editable: island.editable,
      onCommit: island.onCommit,
      onInput: island.onInput,
      ...(island.taskId === undefined ? {} : { collab: { doc: 'task' as const, id: island.taskId, ticket: taskTicket(island.taskId), kept: island.onKept } }),
    },
    {
      people: island.peopleUrl === undefined ? undefined : peoplePort(island.peopleUrl),
      links: island.linksUrl === undefined ? undefined : linksPort(island.linksUrl),
      upload: island.uploadsUrl === undefined ? undefined : uploadPort(island.uploadsUrl, island.onUploadError),
      subtask: island.onSubtask,
      names: namesFor,
    }
  );
}

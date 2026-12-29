/**
 * The task's own attachment uploader — Tier B, plain DOM, fixer-round batch
 * F2's own file (defect 3: "no way to attach a file").
 *
 * ⚠️ THE ONE CONTROL THAT NEEDS A REAL `<input type="file">`. Tier A has
 * none — `ImagePicker.tsx`'s own precedent, one directory over, for the
 * identical reason. `task-detail.blade.php:1458-1462` is the markup this
 * mirrors: a multi-file input BEFORE its label (so the label's
 * adjacent-sibling focus ring works, and the input itself stays reachable by
 * keyboard while visually hidden), and the label IS the drop target rather
 * than a separate button beside an inert box.
 *
 * ⚠️ ONE FILE PER REQUEST, SEQUENTIAL — `task-drawer.js:13481-13556`'s own
 * `uploadOne()`/`uploadFiles()`, read rather than re-argued. `POST
 * /items/{task}/attachments`, one FormData `file` field each, through
 * `write.ts`'s own `upload()` (no `Content-Type`, the browser writes the
 * multipart boundary). A failure on file 2 of 5 does not abandon files 3-5 —
 * the reader dropped them together and expects the ones that fit to land —
 * so every request runs regardless of the ones before it, and every failure
 * is collected rather than thrown.
 *
 * ⚠️ GATED ON `viewer_can_comment` BY THE CALLER, NOT `viewer_can_edit` —
 * `task-detail.blade.php`'s own comment: "Attaching needs the COMMENTER
 * role … contributing evidence to somebody else's task is the same kind of
 * act as saying something about it." This component draws unconditionally;
 * `Task.tsx` decides whether to mount it at all.
 *
 * ⚠️ THE SIZE CAP IS NOT ON THE WIRE. `config('tasks.attachment_max_mb', 25)`
 * never reaches this screen's payload — `<SCRATCH>/p10-vocabulary.ts` carries
 * no such field — so the sub-caption hardcodes the SAME default the config
 * itself falls back to. Reported rather than silently matched: a workspace
 * that has overridden the config shows the wrong number here until this
 * screen is handed the real one. The server is still the one place the cap
 * is actually enforced; this is a caption, not a client-side refusal.
 */

import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { t } from '../../t';
import { upload } from '../../write';

export interface AttachmentUploaderProps {
  taskId: number;
  /** A file landed (or every file in the batch failed) — reask for the list. */
  onDone: () => void;
  /** At least one file failed; the message already names which and why. */
  onError: (message: string) => void;
  /**
   * ⚠️ HOW MANY LANDED — asked for on 2026-09-09 ("when a new file is
   * uploaded, add a notification"), and it is a step past the vanilla, which
   * says nothing at all on success (`task-drawer.js:13594-13608` speaks only
   * for failures). It has a live "Uploading 3 of 5…" line while the queue
   * drains and then goes quiet, which was legible while the zone was the only
   * way in and the reader was watching it; a file dropped on the far side of
   * the sheet now lands with nothing on screen having moved. Called only when
   * at least one file actually landed, never for a batch that wholly failed —
   * `onError` is that story.
   */
  onUploaded?: (count: number) => void;
}

/** `config('tasks.attachment_max_mb')`'s own default — see this file's own docblock. */
const MAX_MB_FALLBACK = 25;

export function AttachmentUploader(props: AttachmentUploaderProps): React.ReactElement {
  const inputId = `task-attachment-input-${props.taskId}`;
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);
  const zone = useRef<HTMLLabelElement | null>(null);
  /**
   * ⚠️ THE RING IS ITS OWN ELEMENT ON `<body>`, NOT AN OUTLINE ON THE SHEET,
   * AND THAT WAS MEASURED. `outline` on `.piju-task-panel-box` came out drawn
   * along the lower half only: the head's two tinted bands and the
   * description's bleed to the sheet's edges and are `position: relative;
   * z-index: 0` (react-native-web's base `View`), so they paint over the
   * outline of an ancestor they sit inside. A fixed box over the sheet's own
   * rectangle is above all of it, at every placement, and takes no part in
   * layout.
   */
  const [ring, setRing] = useState<{ top: number; left: number; width: number; height: number; radius: string } | null>(
    null
  );
  /**
   * ⚠️ THE ZONE IS GONE IN THE PANEL, ASKED FOR ON 2026-09-09 — *"we can
   * remove the existing drop zone and specify to upload files in the whole
   * drawer"*. A 60px dashed box saying "drop files HERE" is a smaller promise
   * than the sheet now keeps, and two targets where there is one act reads as
   * the small one being the real one. What replaces it is a button (the file
   * input still needs a label to be clickable) and one line saying where
   * files may be dropped.
   *
   * ⚠️ THE TASK'S OWN PAGE KEEPS ITS ZONE, because it keeps the old rule: no
   * `.piju-task-panel-box` there, so nothing but the zone takes a drop, and a
   * page that offered no target at all would be a feature removed rather than
   * moved.
   */
  const [inPanel, setInPanel] = useState(false);
  /**
   * ⚠️ WHO UPLOADS A DROP: the panel, or this zone. Set by the effect below
   * when it finds a panel to bind to. Both would otherwise run for one drop —
   * a native listener on an ancestor fires while the event is still bubbling
   * up to React's own root container — and the reader would get every file
   * twice.
   */
  const panelHandles = useRef(false);
  /** The current `uploadAll`, for a listener bound once. */
  const dropped = useRef<(files: File[]) => void>(() => undefined);

  function uploadOne(file: File): Promise<{ ok: true } | { ok: false; message: string }> {
    const form = new FormData();

    form.append('file', file);

    return upload(`/items/${props.taskId}/attachments`, form).then((result) => {
      if (result.kind === 'refused') {
        return { ok: false, message: result.error ?? t('save_failed') };
      }

      return { ok: true };
    });
  }

  function uploadAll(files: File[]): void {
    if (files.length === 0 || busy !== null) return;

    const total = files.length;
    const failures: string[] = [];

    function next(index: number): Promise<void> {
      if (index >= total) return Promise.resolve();

      setBusy({ done: index, total });

      return uploadOne(files[index]).then((result) => {
        if (!result.ok) {
          failures.push(`${files[index].name}: ${result.message}`);
        }

        return next(index + 1);
      });
    }

    void next(0).then(() => {
      setBusy(null);
      // ⚠️ THE LIST IS RE-ASKED WHETHER OR NOT EVERYTHING LANDED — a partial
      // batch still added some files, and `task-drawer.js`'s own `uploadFiles()`
      // reloads before it ever reports a failure, for the same reason.
      props.onDone();

      // ⚠️ SAID BEFORE THE FAILURES, AND ONLY FOR WHAT LANDED — a partial
      // batch has both stories and they are not the same sentence. See
      // `onUploaded`.
      if (failures.length < total) props.onUploaded?.(total - failures.length);

      if (failures.length === 0) return;

      if (failures.length === total) {
        props.onError(failures[0]);

        return;
      }

      props.onError(`${t('upload_partial', { failed: failures.length, total })} ${failures[0]}`);
    });
  }

  dropped.current = uploadAll;

  /**
   * ⚠️ THE WHOLE PANEL IS THE DROP AREA, not the 60px zone alone — asked for
   * on 2026-09-09, and a step PAST the vanilla, which cancels the drag over
   * the whole panel but uploads only what lands in the zone
   * (`task-drawer.js:13709-13725`). Its own reason for cancelling everywhere
   * is the reason for going further: *"aiming at a 60px dropzone and missing
   * by a hand's width would lose the page"* — a browser handed a file it was
   * not offered a drop for NAVIGATES to it, losing whatever was half-typed in
   * the panel. Uploading the miss is a better answer than swallowing it, and
   * the zone below still says where files go.
   *
   * ⚠️ THE PANEL FRAME ONLY. `.piju-task-panel-box` is the sheet; on the
   * task's own page there is no such box and the zone keeps the drop to
   * itself, exactly as it does today — a whole PAGE that swallowed a stray
   * file drag would be claiming an area the reader never aimed at.
   *
   * ⚠️ A COUNTER, NOT A BOOLEAN — vanilla's own note: `dragleave` fires every
   * time the pointer crosses into a CHILD, so a boolean strobes as the pointer
   * moves over the rows.
   *
   * ⚠️ AND IT IS ONLY EVER FILES. A task dragged across the board, or a
   * selection of text, carries no `Files` type and is left alone — otherwise
   * the panel would cancel the sub-task drag happening inside it.
   */
  useLayoutEffect(() => {
    const panel = zone.current?.closest<HTMLElement>('.piju-task-panel-box') ?? null;

    if (panel === null) return undefined;

    panelHandles.current = true;
    setInPanel(true);

    let depth = 0;

    const hasFiles = (event: DragEvent): boolean =>
      Array.prototype.indexOf.call(event.dataTransfer?.types ?? [], 'Files') !== -1;

    const paint = (on: boolean): void => {
      setDragOver(on);
      panel.classList.toggle('is-dropping', on);

      if (!on) {
        setRing(null);

        return;
      }

      const at = panel.getBoundingClientRect();

      setRing({
        top: at.top,
        left: at.left,
        width: at.width,
        height: at.height,
        // The sheet's own corner — 12px in `centre`, square everywhere else.
        radius: window.getComputedStyle(panel).borderRadius,
      });
    };

    const onEnter = (event: DragEvent): void => {
      if (!hasFiles(event)) return;

      event.preventDefault();
      depth += 1;
      paint(true);
    };

    const onOver = (event: DragEvent): void => {
      if (!hasFiles(event)) return;

      // Both halves are required — vanilla's own note: without
      // `preventDefault` the browser refuses the drop, and without
      // `dropEffect` the pointer keeps the "no entry" cursor all the way down.
      event.preventDefault();

      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
    };

    const onLeave = (event: DragEvent): void => {
      if (!hasFiles(event)) return;

      depth = Math.max(0, depth - 1);

      if (depth === 0) paint(false);
    };

    const onDrop = (event: DragEvent): void => {
      if (!hasFiles(event)) return;

      event.preventDefault();
      depth = 0;
      paint(false);
      dragDepth.current = 0;

      const files = event.dataTransfer?.files;

      if (files !== undefined && files.length > 0) dropped.current(Array.from(files));
    };

    panel.addEventListener('dragenter', onEnter);
    panel.addEventListener('dragover', onOver);
    panel.addEventListener('dragleave', onLeave);
    panel.addEventListener('drop', onDrop);

    return () => {
      panelHandles.current = false;
      setInPanel(false);
      setRing(null);
      panel.classList.remove('is-dropping');
      panel.removeEventListener('dragenter', onEnter);
      panel.removeEventListener('dragover', onOver);
      panel.removeEventListener('dragleave', onLeave);
      panel.removeEventListener('drop', onDrop);
    };
  }, []);

  function handleChoose(event: React.ChangeEvent<HTMLInputElement>): void {
    const chosen = event.target.files;

    // Reset so choosing the SAME file(s) again still fires change.
    event.target.value = '';

    if (chosen === null || chosen.length === 0) return;

    uploadAll(Array.from(chosen));
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);

    // ⚠️ THE PANEL HAS ALREADY UPLOADED THIS ONE — see `panelHandles`. Its
    // native listener sits on an ancestor and therefore runs while the event
    // is still on its way up to React's root container, so a zone that
    // uploaded again would send every dropped file twice.
    if (panelHandles.current) return;

    const files = event.dataTransfer.files;

    if (files.length === 0) return;

    uploadAll(Array.from(files));
  }

  const lead =
    busy !== null
      ? busy.total > 1
        ? t('uploading_count', { done: busy.done + 1, total: busy.total })
        : t('uploading')
      : t('attachment_drop_lead');

  return (
    <div className="tasks-drawer-attach" data-testid="task-attachment-upload">
      {ring !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="piju-task-drop-ring"
            style={{ top: ring.top, left: ring.left, width: ring.width, height: ring.height, borderRadius: ring.radius }}
            data-testid="task-drop-ring"
            aria-hidden="true"
          />,
          document.body
        )}
      <input
        id={inputId}
        className="tasks-drawer-file"
        type="file"
        multiple
        disabled={busy !== null}
        aria-label={t('attachment_drop_lead')}
        onChange={handleChoose}
        data-testid="task-attachment-input"
      />
      {inPanel ? (
        /* ⚠️ THE PANEL'S SHAPE — a button and a line, no zone. The `<label>`
           IS the button: an `<input type="file">` cannot be pressed for the
           reader, and a real button beside it would need script to forward the
           click. The drag handlers are gone with the zone; the sheet's own
           listeners (the effect above) are what answer a drop now. */
        <label ref={zone} className="piju-task-attach-btn" htmlFor={inputId} data-testid="task-attachment-choose">
          <i className="fas fa-paperclip" aria-hidden="true" />
          <span>{t('attachment_add')}</span>
        </label>
      ) : (
        <label
          ref={zone}
          className={dragOver ? 'tasks-drawer-dropzone is-dragover' : 'tasks-drawer-dropzone'}
          htmlFor={inputId}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepth.current += 1;
            setDragOver(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            dragDepth.current = Math.max(0, dragDepth.current - 1);

            if (dragDepth.current === 0) setDragOver(false);
          }}
          onDrop={handleDrop}
          data-testid="task-attachment-dropzone"
        >
          <i className="fas fa-cloud-arrow-up tasks-drawer-dropzone-glyph" aria-hidden="true" />
          <span className="tasks-drawer-dropzone-lead">{lead}</span>
          <span className="tasks-drawer-dropzone-sub">{t('attachment_drop_sub', { mb: MAX_MB_FALLBACK })}</span>
        </label>
      )}

      {/* ⚠️ THE LINE THAT SAYS WHERE FILES MAY GO, and while a queue is
          draining it says that instead — the vanilla's own status line
          (`task-drawer.js:13562-13564`), which the zone used to carry as its
          lead. Panel only: on the page the zone's own two lines already say
          both halves. */}
      {inPanel && (
        <p className="piju-task-attach-hint" data-testid="task-attachment-hint">
          {busy !== null ? lead : t('attachment_drop_anywhere', { mb: MAX_MB_FALLBACK })}
        </p>
      )}
    </div>
  );
}

/**
 * The backstop `dragDropEnabled: false` (`tauri.conf.json`) needs.
 *
 * ⚠️ THAT SETTING IS WHAT LETS THE TASK DRAWER'S OWN DROP ZONE SEE HTML5
 * EVENTS AT ALL — Tauri's native drag-drop is off, so a `drop` now reaches
 * this webview exactly as a browser's would. That is also the trap: a
 * webview handed a file it was not told to handle NAVIGATES to it, on
 * `dragover`'s own default action, replacing the whole app with whatever the
 * OS gave it — a picture, a PDF, or a download prompt for anything else. The
 * task drawer's own listener (`DesktopTaskPanel.tsx`) only exists while a
 * panel is open; every other surface — Home with no panel, the rail, a list
 * beside no drawer, the plain page view — had nothing to prevent it. This
 * installs ONE document-level pair that prevents the default wherever a
 * drag carries real OS files, whether or not anything here goes on to
 * upload it. The panel's own listener runs first (it sits on a DESCENDANT,
 * so it is earlier in the bubble phase) and this is a no-op once something
 * has already called `preventDefault()` — `preventDefault` is idempotent.
 */

export function carriesFiles(event: DragEvent): boolean {
  return Array.prototype.indexOf.call(event.dataTransfer?.types ?? [], 'Files') !== -1;
}

/** Installs the guard once; returns a teardown for tests (production never calls it). */
export function installDropGuard(target: Document = document): () => void {
  const onDragOver = (event: DragEvent): void => { if (carriesFiles(event)) event.preventDefault(); };
  const onDrop = (event: DragEvent): void => { if (carriesFiles(event)) event.preventDefault(); };

  target.addEventListener('dragover', onDragOver);
  target.addEventListener('drop', onDrop);

  return () => {
    target.removeEventListener('dragover', onDragOver);
    target.removeEventListener('drop', onDrop);
  };
}

/**
 * Switch one rich box's file routes on or off in place.
 *
 * ⚠️ THE BOX IS BUILT ONCE. Without `data-rich-uploads` the paperclip, a drop, a
 * paste and the `/` menu's Image are all no-ops in `askForFiles()`; the
 * paperclip is hidden so none looks live, and the menu's rows are hidden through
 * the `hidden` attribute, which its filter and its arrow-key walk both read.
 * `editor.ts`'s filter keeps them hidden while the attribute is absent.
 *
 * Tiny and dependency-free on purpose: the web composer and the desktop's both
 * import it without pulling the editor in.
 *
 * @param box The box element (`#{boxId}`), or null before it exists.
 * @param on Whether files may ride this box.
 */
export function setBoxUploads(box: HTMLElement | null, on: boolean): void {
  if (box === null) return;

  if (on) box.setAttribute('data-rich-uploads', '');
  else box.removeAttribute('data-rich-uploads');

  box.querySelectorAll<HTMLElement>('[data-rich-attach]').forEach((control) => {
    control.style.display = on ? '' : 'none';
  });

  if (!on) {
    box.querySelectorAll<HTMLElement>('[data-insert-pick="image"], [data-insert-pick="attach"]').forEach((row) => {
      row.hidden = true;
    });
  }
}

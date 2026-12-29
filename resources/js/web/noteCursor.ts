/**
 * The keyboard note cursor (↑/↓ over the notes list), fetched once per
 * document, on the notes screen's first mount.
 *
 * ⚠️ THIS IS NOT `web/rowCursor.ts` AND CANNOT BE. That loader is the TASK
 * cursor's: `cursor/row.ts`'s `ROWS` is `.tasks-row[data-task-id],
 * [data-task-row][data-task-id]`, which matches no note row, and it drags in
 * the task drawer's whole ecosystem on the first arrow key. The notes list has
 * its own module — `resources/js/web/cursor/note.ts` — which the
 * flip KEEPS (props contract §6.1) and which this file is the missing loader
 * for. Two cursors, two selectors, one set of rules: `note-cursor.js` answers
 * every arrow question by asking `window.TasksRowCursor`'s four published
 * helpers rather than writing a second set.
 *
 * ⚠️ THE ROW CURSOR BEFORE `note-cursor.js`, AND NOT OPTIONALLY. It is
 * `resources/js/pages/app-notes.js`'s own order and that entry states the
 * reason: `note-cursor.js` reuses the four rules the row cursor publishes —
 * where an arrow stops, what counts as a visible row, which modifiers belong to
 * somebody else, and what has its own use for the key — and stands down
 * entirely without them rather than answering with a second set. Awaited
 * serially: these are side-effect scripts that write `window.Tasks*` in an
 * order the entry calls the contract, and a parallel fetch is fine where a
 * parallel EVALUATION is not.
 *
 * ⚠️ AND `task-place.js` WAS DELIBERATELY ABSENT — unlike `web/rowCursor.ts`'s
 * list back then; round 6 (2026-09-18) has since deleted the file outright,
 * and `web/rowCursor.ts`'s own list has lost it too. `app-notes.js` never
 * loaded it either: `overlaid()` in the row cursor
 * reads `#tasks-drawer.uk-open`, and the notes screen draws no task drawer and
 * opens none — nothing on this page has a task to open one for. Neither is
 * `loadDrawer()` called on an arrow the way `web/rowCursor.ts` calls it: Enter
 * on a note row is a NAVIGATION (the row is an `<a href>`), not a panel, so
 * there is nothing to fetch and nothing to arm.
 *
 * ⚠️ THE IMPORT IS SHARED, NOT PER CALL — `pending` memoises the promise, the
 * shape `drawer.ts`, `rowCursor.ts` and `richEditor.ts` all keep.
 *
 * ⚠️ `.catch(() => {})` IS DELIBERATE, matching those three: a blocked, slow or
 * 404'd script must leave the page working, with the arrows simply doing
 * nothing, rather than throwing out of a `useEffect`.
 *
 * ⚠️ `EveryViteEntryExistsTest`'s walk follows `import('…')` with a
 * SINGLE-QUOTED specifier (`:381-385`), which is how both modules stay
 * reachable after `resources/js/pages/app-notes.js` is deleted. A template
 * literal or a double-quoted specifier escapes that regex; do not use either.
 */

let pending: Promise<void> | null = null;

/**
 * Put `window.TasksRowCursor`, `window.TasksNoteCursor` and their keyboard
 * listeners on this document.
 *
 * Answers the same promise on every call after the first, resolved once both
 * modules have been evaluated in order — or once one of them has failed, which
 * is not distinguishable from here on purpose.
 */
export function loadNoteCursor(): Promise<void> {
  if (pending !== null) {
    return pending;
  }

  pending = (async (): Promise<void> => {
    // The four rules, then the list that borrows them. See this file's docblock.
    // TypeScript since the port, so no `@ts-expect-error` on this one.
    await import('./cursor/row');
    await import('./cursor/note');
  })().catch(() => {});

  return pending;
}

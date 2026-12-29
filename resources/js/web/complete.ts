/**
 * `web/completeToggle.ts`, fetched once per document, so a React row can be ticked.
 *
 * ⚠️ WITHOUT THIS THE TICK DID NOTHING AT ALL, and it looked like it worked.
 * The module binds `change` on the DOCUMENT and reads `box.checked`; a Tier A
 * tick is a `Pressable role="checkbox"` — a `<div>` — which fires no `change`
 * and has no `.checked`, so a reader could press it, see it draw, and find the
 * task still open on the next load. The module is also absent from
 * `web/drawer.ts`'s fourteen, so on an Inertia page it was never even
 * on the document to be asked.
 *
 * ⚠️ THE MODULE GAINED A DOOR RATHER THAN THIS FILE GAINING A WRITE.
 * `window.TasksComplete.toggle(node, done)` runs the same `flip()` a Blade
 * page's `change` listener runs — the blocked-task question, the optimistic
 * strike-through, the parent count, the flash, the offline outbox and the
 * refusal that puts the tick back. Re-implementing that in React would put the
 * outbox and the count arithmetic in two places; this is the same inversion
 * `TasksRowCursor.putOn` and `openRowMenu` already took.
 *
 * ⚠️ NOT A VITE ENTRY, and `.catch(() => {})` is deliberate — both for the
 * reasons `web/rowCursor.ts` and `web/drawer.ts` give: an entry whose only
 * content is a dynamic `import()` is a round trip for nothing, and a blocked or
 * slow script must leave the page working rather than throw out of an effect.
 *
 * ⚠️ ONE PROMISE PER DOCUMENT. A dynamic `import()` resolves the same module
 * for the same specifier however many callers await it, but the memo also keeps
 * this file's own `.catch` from being re-entered per row.
 */

let loading: Promise<void> | null = null;

export function loadComplete(): Promise<void> {
  if (loading === null) {
    loading = // TypeScript since the port, so no `@ts-expect-error` on this one.
      import('./completeToggle')
      .then(() => undefined)
      .catch(() => undefined);
  }

  return loading;
}

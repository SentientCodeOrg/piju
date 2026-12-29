/**
 * The one `window` name `web/rich/editor.ts` reads that it does not itself
 * declare — moved out of `web/noteMenu.ts:138` (phase 2 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`) so a program that
 * reaches `editor.ts` without `noteMenu.ts` still typechecks. `editor.ts`
 * cites the reason at `:212`: TypeScript allows one `declare global` per
 * name across a whole program, and `noteMenu.ts` owned this one for a
 * reader the editor itself never pulls in.
 *
 * ⚠️ `export {}` MAKES THIS A MODULE, on purpose — a `.d.ts` with only a
 * `declare global` block is a global script by default, and `declare
 * global` needs a module to augment from.
 */
export {};

declare global {
  interface Window {
    /** `resources/js/web/notePostIt/index.ts`'s own object, three of its nine. */
    TasksNotePostIt?: {
      tooNarrow(): boolean;
      beingEdited(id: number): boolean;
      show(id: number): void;
    };
    /**
     * `web/screens/App/Notes.tsx`'s door for `web/noteMenu.ts`'s "Open as
     * post-it", pressed on the note the pane is CURRENTLY editing — the one
     * case `TasksNotePostIt.beingEdited()` refuses everywhere else. Absent
     * wherever the pane is not on screen at all.
     */
    TasksNotesPane?: {
      /** Flush the pane's pending edits, close it, then open the post-it. */
      closeThenOpenPostIt(id: number): void;
      /** Enter bulk select with this note picked; absent for a reader who writes no note. */
      select?(id: number): void;
    };
  }
}

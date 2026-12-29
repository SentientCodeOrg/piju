/**
 * Reading a module as TEXT, without its prose.
 *
 * ⚠️ WHY THIS IS SHARED RATHER THAN WRITTEN OUT FOUR TIMES. Every source scan
 * in this directory had the same hole and one of them was caught in it: the
 * roster premise in `liveSave.test.ts` — "`web/noteMenu.ts` takes `readAnswer`
 * off the global" — was satisfied by a DOCBLOCK naming the call while the call
 * itself had been replaced with `response.json()`, and the file stayed 21/21
 * green. A scan that accepts a comment as a read proves nothing, and the same
 * mistake made four times in four spellings is four things to fix.
 *
 * ⚠️ AND IT IS THE OTHER DIRECTION TOO. `web/notePostIt/index.ts`'s own comment
 * QUOTES the broken form it exists to forbid (`(attr || '') + 'px'`), so a
 * negative sweep over the raw file finds the defect inside the sentence
 * explaining why it is a defect — the same way an erased `var(--token)` inside
 * a comment reds the Tier A portability guard.
 */

/**
 * One module's code, with every comment taken off.
 *
 * ⚠️ WHOLE-LINE `//` ONLY, WHICH IS WHAT THE MODULES THIS READS ACTUALLY
 * WRITE. A trailing `// …` after code cannot be stripped by a regex without
 * also eating the `//` inside a string literal — `'https://…'` is the obvious
 * one — so the safe rule is the one the tree already follows: a line comment
 * is a line of its own.
 *
 * ⚠️ LINE COMMENTS GO FIRST, AND THE ORDER IS THE WHOLE CORRECTNESS OF THIS
 * FUNCTION. Until round 5 the block sweep ran first, so a `//` line that
 * merely MENTIONED a glob — a path ending in a doubled star, which this tree
 * writes constantly — handed the regex a block OPENER, and it then ate every
 * line up to the next block terminator. Real code vanished from the scan
 * silently: in `web/app/task/taskRichEditor.ts` it swallowed both
 * `richEditor()?.showLinks()` call sites, so a roster premise built on this
 * helper was asserting over a file with holes in it and passing. Stripping
 * whole `//` lines first means a glob inside prose can never open a block,
 * because the prose is already gone.
 *
 * It is the same family as the defect the paragraph above describes, one level
 * down: there a comment quoting a broken form fed a scan looking for it; here
 * a comment quoting a glob fed the comment-stripper itself.
 *
 * ⚠️ AND THE SPELLINGS ABOVE ARE DELIBERATE PROSE, NOT PRUDERY. Writing the
 * opener, the terminator or a doubled-star glob literally inside this docblock
 * ends it early and the rest of the file becomes syntax — which is exactly the
 * hazard being described, and it was walked into once while writing this note.
 *
 * @param source The module, as a `?raw` import.
 * @returns The same text with block comments emptied and comment lines gone.
 */
export function withoutComments(source: string): string {
  return source
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

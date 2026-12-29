/**
 * `toggleTaskItem` — no React, no RN, no DOM, so this stays headless like
 * `parse.ts` beside it.
 *
 * ⚠️ EVERY MARKER HERE IS WHAT `parse.ts` READS AND `App\Services\TaskMarkdown`
 * WRITES, NOT A GUESS. A checklist item is `- [ ] `.
 */

import { taskBoxes, taskStates } from './parse';

/** Put the lines back together with the endings the source used. */
function rejoin(source: string, lines: string[]): string {
  const endings = source.match(/\r\n|\r|\n/g) ?? [];

  return lines.map((line, i) => line + (endings[i] ?? '')).join('');
}

/**
 * Flip the `index`-th task-list box (0-based, document order) between
 * `[ ]` and `[x]`/`[X]` — `[X]` counts as ticked, so it flips to `[ ]`.
 * Returns `null` when there is no such box.
 *
 * ⚠️ ONE CHARACTER CHANGES, NOTHING ELSE DOES — mirrors
 * `App\Services\TaskChecklist::flip()`, the web's own rule for a tick made
 * outside the editor (`TaskChecklist.php`'s docblock: round-tripping a whole
 * description through a serialiser would rewrite bullets and wrapping the
 * reader never touched).
 *
 * ⚠️ THE BOX IS FOUND BY THE PARSE THAT DRAWS IT. `taskBoxes()` records where
 * each box's `[` sits while `parse()` builds the tree every client draws, so
 * the character flipped is the box pressed — a second scan of the lines for
 * marker-shaped text counted `- [x]` with no words, and missed `- - [ ] a`.
 * Still self-checked: the edited source must re-parse to exactly the states we
 * started with, `index` turned over, or this refuses rather than risks
 * ticking the wrong line.
 */
export function toggleTaskItem(source: string, index: number): string | null {
  const boxes = taskBoxes(source);
  const box = boxes[index];

  if (!box) {
    return null;
  }

  const lines = source.split(/\r\n|\r|\n/);
  const line = lines[box.line] ?? '';

  if (line[box.col] !== '[' || line[box.col + 2] !== ']') {
    return null;
  }

  lines[box.line] = line.slice(0, box.col + 1) + (box.checked ? ' ' : 'x') + line.slice(box.col + 2);

  const written = rejoin(source, lines);
  const after = taskStates(written);
  const wanted = boxes.map((one) => one.checked);
  wanted[index] = !box.checked;

  return after.length === wanted.length && after.every((v, i) => v === wanted[i]) ? written : null;
}

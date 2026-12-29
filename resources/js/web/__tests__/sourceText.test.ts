/**
 * The comment-stripper every source scan in this directory is built on.
 *
 * ⚠️ IT HAD NO TEST AT ALL UNTIL ROUND 5, AND THAT IS WHY THE DEFECT BELOW
 * LIVED. Nine suites call `withoutComments()` to decide what counts as CODE
 * rather than prose — `assignPick`, `float`, `liveSave`, `notePostIt`,
 * `presented`, `scroller`, `timeAmount`, `chrome/quickAddStore` and
 * `rich/editor`. A hole in it does not red anything: it makes those scans see
 * LESS source, so a premise built on it quietly asserts over a file with
 * pieces missing and passes. A guard's own guard is worth more than the guard.
 */

import { describe, expect, it } from 'vitest';

import { withoutComments } from './sourceText';

describe('withoutComments', () => {
  it('takes whole-line comments off', () => {
    expect(withoutComments('// gone\nkept();')).toBe('kept();');
  });

  it('takes block comments off', () => {
    expect(withoutComments('/** gone */\nkept();')).toBe('\nkept();');
  });

  it('leaves a trailing comment alone, because a regex cannot tell it from a URL', () => {
    // The documented limitation, asserted so that "fixing" it is a deliberate
    // act rather than a quiet one: `'https://…'` is the case that forbids it.
    expect(withoutComments("go('https://piju.app'); // a note")).toContain('// a note');
  });

  /**
   * ⚠️ THE ROUND 5 DEFECT, AND THE REASON THE ORDER IN THAT FUNCTION IS NOT
   * ARBITRARY. This tree writes globs into prose constantly — a path ending in
   * a doubled star is an ordinary thing for a comment to say. While the block
   * sweep ran FIRST, that glob handed the regex a real block opener, and it
   * ate every line after it up to the next block terminator.
   *
   * Measured, not theorised: in `web/app/task/taskRichEditor.ts` it swallowed
   * both `richEditor()?.showLinks()` call sites, so `rich/editor.test.ts`'s
   * roster premise was scanning a file with holes and agreeing with itself.
   */
  it('does not let a glob inside prose open a block comment', () => {
    const source = [
      '// a note about resources/js/web/app/**',
      'editor.showLinks(box);',
      '/** a real docblock */',
      'editor.fill(box);',
    ].join('\n');

    const code = withoutComments(source);

    expect(code).toContain('showLinks');
    expect(code).toContain('fill');
  });

  it('and the same when the glob is the last thing on the line', () => {
    const source = ['// see resources/js/ui/**', 'stillHere();'].join('\n');

    expect(withoutComments(source)).toContain('stillHere');
  });
});

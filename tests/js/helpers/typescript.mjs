/**
 * A Phase 8 module, evaluable by the `new Function` harnesses in this directory.
 *
 * ⚠️ THIS EXISTS SO THAT A PORTED MODULE'S VANILLA READERS KEEP BEING TESTED
 * AGAINST THE REAL THING. Several files here load a vanilla module and, beside
 * it, whichever `window.Tasks*` seam that module reads — `web/dueLabel.ts`
 * under `tasks-date-field.test.mjs`, and `web/schedule/picker.ts` under
 * `tasks-quick-add-calendar.test.mjs`, which both say in their own words that a
 * stub "would test this file against a rule the app does not use". When a seam
 * becomes TypeScript, `node --test` cannot `import` it:
 * `resources/js/package.json` pins `"type": "commonjs"` for the
 * browser scripts under it, which turns a `.ts` file there into CommonJS and
 * makes its `export` statements a syntax error — and an explicit `type` also
 * switches off Node's module-syntax detection, so there is no falling back.
 *
 * The alternative was a hand-written object standing in for the ported module.
 * That is the failure `web/__tests__/seams.test.ts` opens with: a stub is an
 * assertion that the other side looks a certain way, nothing checks that
 * assertion, and it pins the shape the code has just left. So instead the real
 * source is read, its types are erased by Node's own stripper, and the result
 * is evaluated exactly as the IIFE was — same file, same statements, same
 * publisher writing the same global onto the harness's fake `window`. A
 * renamed member breaks these files for real, which is the whole point.
 *
 * ⚠️ `stripTypeScriptTypes` IS EXPERIMENTAL and says so on stderr once per test
 * process. It is a built-in — this project has no parser in its dependencies,
 * as `every-file-declares-what-it-names.test.mjs` records — and the failure
 * mode if it ever changes is a loud SyntaxError out of `new Function`, not a
 * quiet wrong answer.
 *
 * ⚠️ A VALUE `import` IS BLANKED TOO, NOT RESOLVED. `stripTypeScriptTypes`
 * already erases a type-only `import type {…}` — it carries no runtime
 * meaning — but `web/rich/editor.ts` gained a real one, `import {…} from
 * './text'`, when `web/rich/text.ts` was ported alongside it. `new Function`
 * cannot run an `import` statement at all, so a single-line `import { … }
 * from '…';` at the top of a file is blanked the same width `export` already
 * is. Blanking is all this function does: it does not read `'./text'` or any
 * other specifier, because resolving a path is exactly the job this file's
 * previous paragraph keeps at the call site. A caller whose file imports
 * names it then calls belongs to must supply that dependency's own
 * `browserScript()`'d source ahead of it in the same `new Function` body —
 * `tasks-notes.test.mjs`'s `loadEditor()` does this for `web/rich/text.ts` —
 * so the names resolve as ordinary top-level bindings in the same scope,
 * hoisted the way a real module's linked import would be.
 */

import { stripTypeScriptTypes } from 'node:module';

/**
 * One `resources/js/web/*.ts` module as a classic script.
 *
 * Takes the SOURCE, not a path, so the `readFileSync('…')` stays at the call
 * site where `moved-tree-paths-resolve.test.mjs` can still see the literal and
 * fail if the file moves.
 *
 * ⚠️ TYPE ERASURE PRESERVES POSITIONS — the stripper blanks what it removes
 * rather than closing the gap — so a line number in a stack trace out of one
 * of these is the line number in the `.ts` file. `export` and a leading value
 * `import` line are blanked to the same width for the same reason, and
 * `'use strict'` goes back on the front because an ES module is strict and a
 * `new Function` body is not.
 *
 * @param {string} source The contents of a `.ts` file.
 * @returns {string} A body for `new Function('window', 'document', …)`.
 */
export function browserScript(source) {
    const stripped = stripTypeScriptTypes(source, { mode: 'strip' })
        .replace(/^export \{[^}]*\};$/gm, (line) => ' '.repeat(line.length))
        .replace(/^export (?=(?:const|let|var|function|async|class)\b)/gm, '       ')
        .replace(/^import \{[^}]*\} from '[^']*';$/gm, (line) => ' '.repeat(line.length));

    return "'use strict';" + stripped;
}


/**
 * One module's source, as a statement that declares exactly the names another
 * `browserScript()`'d file imports from it.
 *
 * ⚠️ THIS IS THE "SUPPLY THAT DEPENDENCY'S OWN SOURCE AHEAD OF IT" HALF OF THE
 * BARGAIN ABOVE, WRITTEN ONCE. `browserScript()` blanks a one-line value
 * `import { … } from '…';` and leaves the names undeclared; under `'use
 * strict'` the first reference is then a ReferenceError at CALL time, which is
 * invisible until some test drives that path — a green suite over a hole, not
 * a failing assertion. `web/menu/row.ts` (which imports `readAgendaPlanFor`
 * from `web/planFor.ts`) and `web/schedule/picker.ts` (five members of
 * `ui/app/mine/agendaCalc.ts`) both need it, in five harnesses between them.
 *
 * ⚠️ AN IIFE HANDING BACK ONLY THE NAMED MEMBERS, never the whole source
 * concatenated in. Both of those dependencies declare names their importer
 * ALSO declares — `agendaCalc.ts`'s `DAY_MINUTES` against the picker's own,
 * `planFor.ts`'s `installed` against a 6,800-line file's locals — and a second
 * `const` of one name in a single `new Function` scope is a SyntaxError, not a
 * failed assertion. It is still the REAL module, evaluated: a stub would be
 * the harness agreeing with itself, which is the failure this whole file
 * exists to refuse.
 *
 * @param {string} source The contents of the dependency's `.ts` file.
 * @param {string[]} names The exports the importing file actually uses.
 * @returns {string} A statement to prepend to the importer's own body.
 */
export function preludeOf(source, names) {
    const list = names.join(', ');

    return 'const { ' + list + ' } = (function () {'
        + browserScript(source)
        + ' return { ' + list + ' }; })();\n';
}

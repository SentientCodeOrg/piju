/**
 * Resolve `./db` to `./db.ts`, so plain `node` can run this package's source.
 *
 * ⚠️ THIS EXISTS FOR ONE TEST, AND THAT TEST CANNOT BE WRITTEN ANY OTHER WAY.
 * The crash gate needs a process that really dies — SIGKILL, no unwinding, no
 * `finally`, no flush — which a test runner's own worker cannot be. So the
 * child is `node` on the source directly. Node strips the types itself; what it
 * will not do is guess an extension under ESM, and every import in `src/` is
 * written without one because every other tool here supplies it.
 *
 * ⚠️ AND IT IS WHY NOTHING IN `src/` USES A PARAMETER PROPERTY. That shorthand
 * is the one piece of TypeScript that cannot be erased — it emits an
 * assignment — so a file using it will not run under type stripping at all.
 */

import { registerHooks } from 'node:module';

const HAS_EXTENSION = /\.[cm]?[jt]sx?$|\.json$/;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !HAS_EXTENSION.test(specifier)) {
      try {
        return next(`${specifier}.ts`, context);
      } catch {
        // Fall through: the ordinary resolution's error is the useful one.
      }
    }

    return next(specifier, context);
  },
});

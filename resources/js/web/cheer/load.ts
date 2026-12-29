/**
 * The cheer, if there is anything on the page to draw it with — and the one
 * `import()` that puts it there.
 *
 * ⚠️ THIS IS WHAT `web/seams.ts`'s `cheer()` WAS, MINUS THE GLOBAL. That
 * function read `window.TasksCheer`, which `resources/js/app/cheer.js` wrote
 * once as a side-effect script. Nothing in `resources/js/app/` ever read that
 * global — unlike `TasksDrag`, which two vanilla modules take names off at
 * evaluation time — so the port deleted it outright rather than keeping a
 * shim. What survives is the SHAPE the three React hosts were written
 * against: a synchronous "is it here yet" answer, and a guarded load that
 * never throws into a React handler.
 *
 * ⚠️ TWO FILES, AND THE SPLIT IS THE CHUNK. `./cheer` is animation code that
 * three screens use and no first paint needs; it stays behind a dynamic
 * `import()` so Rollup keeps it in its own chunk, exactly as it was behind
 * `import('…/app/cheer.js')`. This file is the part that has to be eager —
 * four lines of module state — so importing it costs a page nothing.
 *
 * ⚠️ `cheer()` IS SYNCHRONOUS AND HAS TO BE. `Focus.tsx` plays `arrive()` from
 * a `useLayoutEffect`, BEFORE the browser paints the mount, because that
 * animation's opening keyframe IS the snap to the promoted lip's shape (see
 * `./cheer`'s own docblock). A promise cannot give that back: `import()`
 * settles asynchronously even for a module the registry has already evaluated,
 * so a screen that awaited it would paint the card at rest and then drop it
 * back onto the lip to travel up again. Hence a plain module-level variable
 * read with a plain function, which is what `window.TasksCheer` was providing
 * and the only part of it worth keeping.
 *
 * ⚠️ UNDEFINED MEANS NO BURST AND NO HOLD, NEVER A THROWN CALL. A page shipped
 * without the chunk — a slow connection, a blocked script, a deploy
 * mid-session — must complete a task, a step or a day exactly as it does with
 * it; every call site optional-chains this function's return rather than
 * assuming it exists.
 */

/**
 * Everything `./cheer` exports — the module's own shape, so there is no
 * hand-written interface here to drift from it. This was `seams.ts`'s `Cheer`,
 * which typed six of the module's fifteen members off the file it was reading;
 * a namespace type cannot be wrong about them.
 */
export type Cheer = typeof import('./cheer');

/** What the import left behind, or `undefined` before one has landed. */
let landed: Cheer | undefined;

/**
 * The cheer, if the chunk has arrived. See this file's own docblock on why
 * this is a function over module state rather than a promise.
 */
export function cheer(): Cheer | undefined {
  return landed;
}

/**
 * Fetch the chunk, unless it is already here.
 *
 * ⚠️ THE GUARD IS THE ONE THE THREE HOSTS EACH USED TO WRITE OUT (`if (cheer()
 * !== undefined) return;`), collected here because it says the same thing in
 * all three and because a host has no business knowing how a module registry
 * works. It asks whether the module LANDED, not whether it was ASKED FOR: a
 * chunk that 404'd on the first mount is fetched again on the next one,
 * exactly as it was when each host asked the question for itself.
 *
 * ⚠️ AND IT DOES NOT SWALLOW ITS OWN REJECTION. Each caller keeps the
 * `.catch(() => {})` it has always had — that is where the decision "a missing
 * cheer is not an error on this screen" belongs, and a loader that quietly
 * resolved on failure would take it away from them.
 */
export function loadCheer(): Promise<void> {
  if (landed !== undefined) {
    return Promise.resolve();
  }

  return import('./cheer').then(function (module) {
    landed = module;
  });
}

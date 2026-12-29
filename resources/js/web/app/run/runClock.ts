/**
 * The one clock every `RunChip` and the single `RunPresence` read from — the
 * skew-corrected reading `RunHost.tsx` feeds them, and nothing more.
 *
 * ⚠️ THE FACE IS DERIVED, NEVER ACCUMULATED. `resources/js/web/runChip.ts`
 * `:20-33`: the elapsed reading is `startedAt` plus the skew between the
 * server's clock and the browser's, re-derived every tick — never a
 * `setInterval` that adds one second to a previous reading, which would read
 * short after a throttled background tab and not at all after the machine
 * slept. `elapsedSeconds()`/`faceOf()` are read off `runChip()`
 * (`web/seams.ts`), which is `web/runChip.ts`'s own pure half — there is exactly
 * ONE `elapsedSeconds`, ONE `faceOf`, in the whole product; this file never
 * reimplements either.
 *
 * ⚠️ FROZEN WHILE `run.paused` — added 2026-09-15 with the pause/resume
 * verb. `elapsedSeconds()`/`runFrom()` know nothing about pausing; they are
 * a plain instant-plus-skew, so the tick this file drives from them would
 * keep climbing through a pause unless told otherwise. `face` below reads
 * `run.elapsedSeconds` (the server's own frozen reading, per
 * `TaskTimeService::runPayload()`'s docblock) directly instead of deriving
 * anything from `clock`/`Date.now()` while paused, and the `setInterval`
 * effect stops ticking outright rather than redrawing a frozen number every
 * second for nothing. A resume always lands with a FRESH `startedAt`
 * (`resumeRun()` rebases it to the resume instant) and `elapsedSeconds`
 * pinned at the just-paused figure, which — being a genuinely new reading —
 * re-enters the clock-deriving effect below rather than being mistaken for
 * a stale resync; see that effect's own triple-keying.
 *
 * ⚠️ `startedAt` AND `elapsedSeconds` TOGETHER ARE THE SKEW, and it is fixed
 * ONCE, AT THE MOMENT A READING ARRIVES — never recomputed later against a
 * `Date.now()` that has moved on while `elapsedSeconds` has not.
 * `OpenRun.elapsedSeconds` is the server's own clock measured against the
 * browser's at the instant the payload was built (`HomeScreen::openRun()`'s
 * own docblock); `runFrom()` (`web/runChip.ts:160-204`) turns that pair into a
 * `skewMs` added to every later reading. Call it again later, for the SAME
 * `(taskId, startedAt, elapsedSeconds)` triple, with a `Date.now()` that has
 * since advanced, and the derived skew shrinks purely because time passed —
 * the face would jerk backwards. `useRunClock` below guards this by keying
 * its clock-deriving effect on that exact triple: a resync that lands with
 * an UNCHANGED triple (`RunHost.tsx`'s own props resync, most commonly) never
 * re-enters `runFrom()`; a genuinely fresh reading (a new run, or a payload
 * that measured the clock again) always does.
 *
 * ⚠️ SSR-SAFE BY CONSTRUCTION: `runChip()` reads `window` unconditionally
 * through `web/seams.ts` (`seams()`'s own body is a bare `window as unknown
 * as Seams`, no `typeof` guard), so calling it from a render body — a
 * `useMemo`, a plain expression evaluated while rendering — would run during
 * the Node SSR pass too, where `window` does not exist, and crash `ssr.tsx`'s
 * whole render (silently: that file's own docblock says a `/render` failure
 * degrades to a client-only render with one log line a minute, not a loud
 * error). Every seam read below is inside a `useEffect`, which SSR never
 * runs — `clock` starts `null` on the server and on the client's first
 * (hydrating) render alike, matching the markup exactly, and only becomes the
 * real skew-corrected reading once an effect has had a chance to run. `face`
 * is a plain expression, but it branches on `clock === null` — which is
 * GUARANTEED true until an effect fires — before it ever touches `runChip()`,
 * so it is equally safe to compute inline. `Focus.tsx`'s own `web/cheer/` load
 * (a `useEffect`-only dynamic `import()`) is the precedent this file's own
 * module-loading effect below copies in shape.
 *
 * ⚠️ AND THE FIRST PAINT SHOWS `elapsedSaid`, THE SERVER'S OWN WORDS — never
 * an empty clock. `RunPresence.tsx`'s own docblock: choosing between
 * `elapsedSaid` and a ticked reading is explicitly this Tier B host's
 * decision, made before either Tier A component ever renders. Because
 * `clock` is `null` for every server render and the client's first one
 * (see above), the `elapsedSaid` branch is exactly what SSR and the first
 * paint draw — the same sentence `run-presence.blade.php` renders before
 * `web/runChip.ts` has replaced it with a ticking face, ported down to the
 * millisecond this reads as "not yet ticking" rather than "nothing is
 * running".
 *
 * ⚠️ `web/runChip.ts` IS LOADED HERE, DYNAMICALLY, ON MOUNT — not by any Vite
 * entry. Nothing else loads it for an Inertia Home, and the MOMENT it lands
 * it runs its own DOM guard (`document.querySelector('[data-run-presence]')`)
 * — which finds nothing on this page for two reasons, not one: there is no
 * Blade template here, AND `RunPresence.tsx` (mounted on this very page,
 * fed by `useRunClock`'s own caller) deliberately draws a differently-named
 * marker (`data-run-presence-react`) so the guard keeps failing regardless.
 * THAT SECOND REASON USED TO BE MISSING: `RunPresence.tsx` once drew the
 * bare name, this very `import()` put the module on the page the instant a
 * run started, the guard found React's own line, and bound its live half to
 * it — hiding the line for as long as anything ran, since the module's own
 * `run` never hears about a write `RunHost.tsx` makes. Fixed 2026-09-15;
 * `RunPresence.tsx`'s and `RunHost.tsx`'s own docblocks have the full story.
 * So the module ships only its pure half here and binds nothing. `import()`
 * is idempotent across repeated calls (the module record is cached after
 * the first evaluation),
 * so calling it again on every fresh run identity — this file's own choice,
 * to keep one effect rather than two pieces of state — costs nothing past
 * the first.
 */

import { useEffect, useState } from 'react';

import { runChip as runChipSeam } from '../../seams';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';

/** The skew-corrected shape `elapsedSeconds()`/`faceOf()` read — `runFrom()`'s own `@returns`, off the seam, narrowed to the three fields this file needs. */
export interface RunClock {
  taskId: number;
  startedAtMs: number;
  skewMs: number;
}

export interface UseRunClockResult {
  /** `null` until an effect has derived it — see this file's own docblock on why that is SSR-safety, not a loading flicker to hide. `RunHost.tsx`'s write handlers read this for `bankedMinutes()`/`dayOf()`. */
  clock: RunClock | null;
  /** The one face string — feed the SAME one to every `RunChip` and to `RunPresence`. `''` only when `run === null`. */
  face: string;
}

/**
 * The one clock for the whole card — one `run` in, one ticked `face` out.
 *
 * `run` is `RunHost.tsx`'s own state, not a prop this hook owns; a caller
 * that hands it a fresh `OpenRun` (a new run, a swap, a resync) gets a
 * freshly-derived skew, and `null` clears the clock and stops the ticker.
 */
export function useRunClock(run: OpenRun | null): UseRunClockResult {
  const [clock, setClock] = useState<RunClock | null>(null);

  // Derive (or clear) the skew-corrected reading whenever the underlying
  // server reading genuinely changes — see this file's own docblock on why
  // the key is the `(taskId, startedAt, elapsedSeconds)` triple and not `run`
  // itself. CLIENT-ONLY: a `useEffect` never runs during SSR.
  useEffect(() => {
    let alive = true;

    // Nothing running: clear and, just as importantly, load nothing — there
    // is no clock to derive, so no reason to force `web/runChip.ts` onto a
    // document that may never need it (a Today card with nothing started).
    if (run === null) {
      setClock(null);

      return undefined;
    }

    // `run` is narrowed non-null for the rest of this effect; captured by
    // `apply()` below across the `import()`'s microtask, where TypeScript's
    // narrowing does not otherwise survive a reassignment-free closure this
    // far from the check in every toolchain.
    const activeRun = run;

    function apply(): void {
      if (!alive) return;

      const seam = runChipSeam();

      if (seam === undefined) {
        setClock(null);

        return;
      }

      const derived = seam.runFrom(
        { task_id: activeRun.taskId, started_at: activeRun.startedAt, elapsed_seconds: activeRun.elapsedSeconds },
        Date.now(),
      );

      setClock(derived === null ? null : { taskId: derived.taskId, startedAtMs: derived.startedAtMs, skewMs: derived.skewMs });
    }

    if (runChipSeam() !== undefined) {
      apply();
    } else {
      // ⚠️ SINGLE-QUOTED SPECIFIER, LIKE `drawer.ts`'s fourteen —
      // `EveryViteEntryExistsTest`'s walk follows `import('…')` with exactly
      // that shape.
      // The `@ts-expect-error` that stood on this line was for `resources/js/app` being excluded from tsc (allowJs: false); the module is TypeScript now.
      void import('../../runChip').then(apply).catch(() => apply());
    }

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.taskId, run?.startedAt, run?.elapsedSeconds]);

  // The one `setInterval` for the whole page — ticks only while there is a
  // clock to redraw, and is torn down the moment `clock` changes identity
  // (a swap, a stop, a discard), `run.paused` flips true, or this host
  // unmounts.
  //
  // ⚠️ NO INTERVAL WHILE PAUSED — not merely a frozen `face`. `run.paused`
  // rides in the dependency array beside `clock` so a pause stops the timer
  // outright rather than ticking a `bump` nobody looks at; a resume (which
  // always lands with a fresh `startedAt` — see this file's own docblock on
  // `resumeRun()`) restarts it the same render the clock-deriving effect
  // above adopts the new reading.
  const [, bump] = useState(0);

  useEffect(() => {
    if (clock === null || run?.paused === true) return undefined;

    const id = window.setInterval(() => bump((n) => n + 1), 1000);

    return () => window.clearInterval(id);
  }, [clock, run?.paused]);

  // ⚠️ SAFE IN THE RENDER BODY — see this file's own docblock. `clock` is
  // `null` for every server render and the client's first, so this never
  // reaches `runChipSeam()` before an effect has run.
  //
  // ⚠️ `clock.taskId === run.taskId` GUARDS ONE MORE TRANSIENT RENDER, THE
  // MIRROR OF `RunHost.tsx`'s OWN GUARD ON ITS WRITES. `run` turning `null`
  // (a stop/discard settling) and the clock-deriving effect above catching up
  // to `setClock(null)` are two separate commits — for the one render between
  // them `clock` can still hold the JUST-ENDED run's stale reading while
  // `run` already reads `null`. Nothing is written from `face`, so the worst
  // case without this guard would only be a one-frame flash of a face for a
  // run that has already gone; guarded anyway; for symmetry with the write
  // path, where the same mismatch would not be harmless.
  const face = (() => {
    if (clock === null || run === null || clock.taskId !== run.taskId) {
      return run === null ? '' : run.elapsedSaid;
    }

    const seam = runChipSeam();

    if (seam === undefined) {
      return run.elapsedSaid;
    }

    // ⚠️ FROZEN WHILE PAUSED — `run.elapsedSeconds` already stops advancing
    // server-side the instant a run is paused (`TaskTimeService::
    // runPayload()`'s own docblock: `accrued_seconds` alone, nothing added
    // for wall-clock time since `startedAt`). `clock`'s own skew knows
    // nothing about `paused` — `runFrom()` is a plain instant-plus-skew —
    // so ticking it against `Date.now()` regardless would draw a face that
    // keeps climbing while the server's own reading has stopped, exactly
    // the defect `OpenRun.paused`'s own docblock warns against. Reading
    // `run.elapsedSeconds` directly instead of `seam.elapsedSeconds(clock,
    // Date.now())` is the whole fix; `faceOf()` still does the formatting.
    return seam.faceOf(run.paused ? run.elapsedSeconds : seam.elapsedSeconds(clock, Date.now()));
  })();

  return { clock, face };
}

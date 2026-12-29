import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * The Access popover: who can read a task, and through which spaces.
 *
 * ⚠️ THE PANEL IS A SECURITY ANSWER, so what this file pins is mostly what it
 * must NOT do. It must not carry a cached answer across a task, it must not
 * hide its caveat when there is nothing hidden (a caveat that appears only when
 * something IS hidden is the disclosure it exists to avoid), and it must not
 * grow a second clipboard or a second way to add a space beside the ones the
 * product already has.
 *
 * ⚠️ PORTED. `task-detail.blade.php` and the route that reached it
 * (`my-tasks.blade.php`, the last Blade work-surface page) are both gone —
 * `/mine` and the task drawer it opens are React end to end now, and
 * `resources/views/inertia.blade.php` never grew a `#tasks-drawer` node for
 * `task-drawer.js` to bind, so that module's own `setAccessOpen()` — this
 * file's original subject — had nothing to attach to from work-surfaces page
 * 10 onward, was fully orphaned once the last Blade route went, and is
 * DELETED as of round 5 (2026-09-18) along with the rest of that file. The FACT each test below pins is not: `TaskSurface.tsx` (the
 * fetch, the shared clipboard write, the "reuse the existing add control")
 * and `TaskDetailView.tsx` (the popover markup, the mutual-exclusion, the
 * caveat, the aria-label) are the faithful React port, cross-referencing
 * `setAccessOpen()`/`accessSpaceRow()` by name throughout their own
 * docblocks. Read off their source the same way this file always read off
 * `task-drawer.js`'s — none of this is reachable without a real DOM — with
 * the fuller behavioural cases (open/close, re-fetch on every open, the
 * loading/failed/empty states, the aria-label sentence) left to
 * `TaskDetailView.test.tsx`, which already exercises them through
 * `@testing-library/react` and is named at each test below it stands in for.
 */
const taskSurface = readFileSync("resources/js/web/app/task/TaskSurface.tsx", "utf8");
const taskDetailView = readFileSync("packages/ui/components/app/task/TaskDetailView.tsx", "utf8");
// ⚠️ `onDocKeyDown` MOVED HERE, OUT OF TaskSurface.tsx, when 0e47d177 shared
// the popover-dismiss hook with the desktop host — see the Escape test below.
const drawerHost = readFileSync("resources/js/web/app/task/drawerHost.ts", "utf8");
const en = readFileSync("lang/en/app.php", "utf8");

/**
 * The body of one named function/const in a source file — the REAL body, not
 * a guess at its length. Balances brackets from `at` to find where the body
 * actually opens, then balances braces alone from there to find where it
 * closes, and returns everything in between.
 *
 * ⚠️ A FIXED-SIZE SLICE IS A COIN FLIP. `onOpenAccess` alone is 2060
 * characters, and a guard this file asserts (no cache flag anywhere in the
 * body) is worthless if the slice stops partway through — a flag planted
 * past the cutoff would pass unseen. Balancing braces costs nothing a fixed
 * slice didn't already cost and it is right regardless of how long the
 * function grows.
 *
 * ⚠️ THE FIRST `{` AFTER `at` IS NOT ALWAYS THE BODY'S OWN. `bodyOf(...,
 * "function AccessPanel(props: {")` names a signature whose FIRST `{` opens
 * the parameter's inline type, not the function — naively balancing from
 * there returns four lines of type declaration, in which a "does this body
 * do X" assertion can never find X and so can never fail either way, which is
 * worse than not asserting it at all. The fix tracks `(` and `{` on one
 * combined depth: a `(` (a parameter list, a call) always nests; a `{` only
 * COUNTS as nesting when something else is still open, and otherwise IS the
 * body's own open brace, at whatever depth of signature came before it.
 */
function bodyOf(source, name, label) {
  const at = source.indexOf(name);

  assert.notStrictEqual(at, -1, `${label ?? name} is gone`);

  let depth = 0;
  let start = -1;

  for (let i = at; i < source.length; i++) {
    const ch = source[i];

    if (ch === "{" && depth === 0) {
      start = i;
      break;
    } else if (ch === "(" || ch === "{") {
      depth++;
    } else if (ch === ")" || ch === "}") {
      depth--;
    }
  }

  assert.notStrictEqual(start, -1, `${label ?? name} has no block to read`);

  let braces = 0;
  let end = start;

  for (; end < source.length; end++) {
    if (source[end] === "{") braces++;
    else if (source[end] === "}") {
      braces--;
      if (braces === 0) {
        end++;
        break;
      }
    }
  }

  assert.strictEqual(braces, 0, `${label ?? name}'s braces never balance`);

  return source.slice(at, end);
}

test("the answer is fetched when the popover opens, not carried with the task", () => {
  // ⚠️ `onOpenAccess` — TaskSurface.tsx's own name for `setAccessOpen()`'s
  // fetch half. Unconditional on every call: no "already loaded" guard sits
  // in front of the `read()`.
  const body = bodyOf(taskSurface, "const onOpenAccess = (): void => {");

  assert.match(body, /read\(`\/items\/\$\{task\.id\}\/access`\)/);
  assert.doesNotMatch(body, /accessCache|accessLoaded|alreadyAsked/);

  // And the task payload does not answer it, so it cannot go stale there —
  // the fetched answer lives in its own `access` state, never on `task`.
  assert.doesNotMatch(taskSurface, /task\.access_spaces/);

  // The eye only calls it on the transition INTO open, matching vanilla's
  // "asked again every time, never on close, never twice for one open" —
  // see TaskDetailView.test.tsx's own "opens the panel on press, asks the
  // container to fetch fresh, and closes on a second press".
  const eye = bodyOf(taskDetailView, "onPress={() => {\n              const opening = openPopover !== 'access';");

  assert.match(eye, /if \(opening\) props\.access\.onOpen\(\);/);
});

/**
 * ⚠️ ASKED AGAIN EVERY TIME. Spaces are added and roles are granted while a
 * panel is open, and "who can see this" is the one answer in the drawer that
 * must never be served from memory. TaskDetailView.test.tsx's own
 * `'re-asks EVERY time it opens, never only the first — "asked again every
 * time", never cached with the task'` is the behavioural half of this,
 * driving the trigger through open/close/open and counting the callback.
 */
test("opening it again asks again", () => {
  const body = bodyOf(taskSurface, "const onOpenAccess = (): void => {");

  // No memo, no "already loaded" guard: the fetch runs every time the
  // function is called, and nothing upstream of it is memoised either.
  assert.doesNotMatch(body, /accessCache|accessLoaded|alreadyAsked/);
  assert.strictEqual((body.match(/read\(/g) || []).length, 1);
});

/**
 * ⚠️ THE TWO POPOVERS HANG OFF THE SAME END OF THE SAME ROW and they overlap.
 * `openPopover` is now a SINGLE piece of union state — TaskDetailView.tsx's
 * own replacement for two independent booleans — so the two can never be
 * open together by construction rather than by one popover's handler
 * remembering to close the other. TaskDetailView.test.tsx's own describe
 * block `'only ONE popover is open at a time — what triggerOfOpenPopover()
 * relies on'` pins it end to end.
 */
test("opening either popover shuts the other", () => {
  assert.match(taskDetailView, /const \[openPopover, setOpenPopover\] = useState<OpenPopover>\(null\);/);

  const toggle = bodyOf(taskDetailView, "function togglePopover(which: Exclude<OpenPopover, null>): void {");

  assert.match(toggle, /setOpenPopover\(openPopover === which \? null : which\);/);
});

/**
 * ⚠️ AND ESCAPE UNDOES THE PRESS THAT OPENED THEM. `popoverDismiss` is the
 * one door `drawerHost.ts`'s own `onDocKeyDown` calls on Escape — moved out
 * of TaskSurface.tsx and shared with the desktop host by 0e47d177's
 * `usePopoverDismiss()` — it closes whatever popover is open and reports
 * whether one was, and the caller only stops the event (so it never reaches
 * the panel's own Escape-closes-the-drawer handler) when it was. A popover
 * that let Escape fall through unconditionally would close the whole drawer
 * instead of just itself.
 */
test("Escape closes each popover before it closes the drawer", () => {
  const onDocKeyDown = bodyOf(drawerHost, "function onDocKeyDown(event: KeyboardEvent): void {");

  // ⚠️ `!inner &&` GUARDS A LAYER TASKSURFACE NEVER PASSES — `usePopoverDismiss`
  // takes an optional `innerLayer` for a host with its own inner panel (the
  // web's own SchedulePickerHost handles that itself); TaskSurface calls
  // `usePopoverDismiss(popoverOpen, popoverDismiss)` with no third argument,
  // so `inner` is always false there and this reduces to the original check.
  assert.match(onDocKeyDown, /if \(!inner && popoverDismiss\.current\?\.\(\) !== true\) return;/);
  assert.match(onDocKeyDown, /event\.preventDefault\(\);\s*\n\s*event\.stopPropagation\(\);/);
});

/**
 * ⚠️ ONE CLIPBOARD, NOT TWO. `onCopyTaskLink` is a single function, and both
 * the people popover and the access popover are wired to the exact same
 * reference — a second implementation here would be a second place for the
 * "no clipboard API on this origin" fallback to be forgotten.
 */
test("copy link goes through the shared implementation", () => {
  assert.match(taskSurface, /const onCopyTaskLink = \(\): void => \{/);

  const uses = taskSurface.match(/onCopyLink: onCopyTaskLink,/g) || [];

  assert.ok(uses.length >= 2, "onCopyTaskLink is wired to fewer than two popovers");
});

/**
 * ⚠️ ACCESS IS GRANTED BY ADDING A SPACE, so the foot button opens the boards
 * block's own picker — the exact same `openPicker('boards')` the boards
 * section's own "add" button calls, never a fetch or a picker of its own.
 */
test("add to space opens the picker that already exists", () => {
  const uses = taskSurface.match(/onAdd: \(\) => openPicker\('boards'\),/g) || [];

  assert.ok(uses.length >= 2, "the boards picker is not shared between the boards block and the access panel");
});

/**
 * ⚠️ AND WHETHER IT IS OFFERED IS THAT CONTROL'S OWN ANSWER. `addLabel` is
 * gated on `task.viewer_can_edit` alone — the same flag the boards block's
 * own add control reads — not a second opinion computed here.
 */
test("whether add to space is offered is read off the existing control", () => {
  assert.match(
    taskSurface,
    /addLabel: task\.viewer_can_edit \? t\('add_to_board'\) : null,/
  );
});

/**
 * ⚠️ THE CAVEAT IS UNCONDITIONAL. The list holds only spaces the reader may
 * see, so without it the panel answers "who can see this" with a confident
 * undercount — and a line drawn only when something IS hidden would announce
 * the existence of the thing it was hiding. `noteLabel` is passed straight
 * through with no `status`/`spaces.length` branch in front of it, and
 * `AccessPanel` draws it every time the panel is open.
 * TaskDetailView.test.tsx's own "...and the note ALWAYS — nothing is hidden
 * only when something is hidden" pins the drawn behaviour.
 */
test("the caveat is drawn unconditionally, and never toggled", () => {
  assert.match(taskSurface, /noteLabel: t\('access_partial'\),/);

  const panel = bodyOf(taskDetailView, "function AccessPanel(props: {");

  assert.doesNotMatch(panel, /props\.access\.spaces\.length[^\n]*&&[^\n]*noteLabel/);

  // And it says spaces, not boards: the product has one word for the container.
  assert.ok(en.includes("'access_partial' => 'Spaces you cannot see are not listed here.',"));
});

/**
 * ⚠️ A PILL READ ALOUD IS JUST "SIX". The row's own accessible name carries
 * the noun, so a screen reader gets "Fundraising 2026, 4 who can read" rather
 * than a name and a bare number.
 */
test("the reader count reaches a screen reader with its noun", () => {
  assert.match(taskSurface, /memberCountLabel: t\('access_readers', \{ count: ids\.length \}\)/);
  assert.match(
    taskDetailView,
    /accessibilityLabel=\{\[space\.name, space\.isHome \? access\.homeBadgeLabel : '', space\.memberCountLabel\]/
  );
});

/**
 * The product has one word for the container. Identifiers keep the old one on
 * purpose — see dev-docs/modules/tasks.md — but nothing this panel SAYS may.
 */
test("every string this panel draws says space", () => {
  for (const key of ["access_title", "access_partial", "access_none"]) {
    const line = en.split("\n").find((row) => row.includes(`'${key}' =>`));

    assert.ok(line, `${key} is missing from lang/en/app.php`);
    assert.ok(!/\bboards?\b/i.test(line), `${key} still says board: ${line.trim()}`);
  }
});

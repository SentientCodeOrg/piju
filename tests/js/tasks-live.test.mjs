/**
 * The rule live.js applies before it does anything: which channels a page may
 * open, and what it says when it cannot open them all.
 *
 * ⚠️ THERE IS NO "IS THIS MY OWN CHANGE" TEST ANY MORE, AND THAT IS THE POINT.
 * The sender is excluded server-side by `toOthers()`, which drops the message
 * for the one SOCKET that made the change — so the same admin's second tab,
 * which an admin-id comparison used to silence, now updates like anybody
 * else's screen. See TaskLiveBroadcaster::send().
 *
 * The IIFE reads `window.TASKS_LIVE` and returns straight away when there is
 * none, which is the shape these tests want — the pure half is published
 * before that line, the way calendar-span.js publishes its arithmetic.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";
import { browserScript } from "./helpers/typescript.mjs";

// The English strings this file's assertions are written in. ⚠️ package.json's
// `test` script preloads the same module with `--import`, so naming it here changes
// nothing about how the suite runs — it is what stops a bare `node --test` on this
// file from asserting the key a string is filed under instead of the string.
import "./helpers/translations.mjs";

function load() {
  const window = { addEventListener: () => {} };
  const document = { querySelector: () => null, addEventListener: () => {} };

  new Function(
    "window",
    "document",
    browserScript(readFileSync("resources/js/web/live.ts", "utf8"))
  )(window, document);

  return window.TasksLive;
}

const live = load();

// ── The held-updates apply event, the pure half's newest member.

test("HELD_APPLIED_EVENT is a real, distinct name", () => {
  assert.strictEqual(typeof live.HELD_APPLIED_EVENT, "string");
  assert.ok(live.HELD_APPLIED_EVENT.length > 0);
  assert.notStrictEqual(live.HELD_APPLIED_EVENT, live.TYPING);
});

// ── Which channels.

test("a space becomes the channel the auth endpoint knows", () => {
  // PrivateChannel puts the `private-` on; Echo puts it on the wire.
  assert.deepStrictEqual(live.channelsFor([10]).names, ["task-space.10"]);
});

test("the same space named twice is one subscription", () => {
  assert.deepStrictEqual(live.channelsFor([10, 10, 12]).names, ["task-space.10", "task-space.12"]);
});

test("nothing that is not a space id gets a channel", () => {
  assert.deepStrictEqual(live.channelsFor([0, -3, null, undefined, "x", 7]).names, ["task-space.7"]);
});

// ⚠️ EACH SUBSCRIPTION IS ITS OWN POST TO THE AUTH ENDPOINT. A reader who
// belongs to sixty boards would open My tasks with sixty in flight.
test("a reader with more boards than the cap opens the cap's worth", () => {
  const many = Array.from({ length: 60 }, (_, i) => i + 1);

  assert.strictEqual(live.channelsFor(many).names.length, 40);
  assert.strictEqual(live.channelsFor(many, 3).names.length, 3);
});

// ⚠️ A SILENT CAP READS AS A BUG: forty boards update and the forty-first does
// not, with nothing anywhere to say which. The count is what the console line
// is built from.
test("what the cap left out is counted, not just dropped", () => {
  const many = Array.from({ length: 60 }, (_, i) => i + 1);

  assert.strictEqual(live.channelsFor(many).dropped, 20);
  assert.strictEqual(live.channelsFor(many, 3).dropped, 57);
});

test("duplicates and rubbish are not counted as dropped", () => {
  // They were never a board to begin with, so reporting them would overstate
  // what the reader is missing.
  assert.strictEqual(live.channelsFor([7, 7, 0, null, "x"], 40).dropped, 0);
});

// ── How long before the next attempt.

// ⚠️ WITHOUT A CEILING A DEBOUNCE CAN STARVE — two people working one board
// restart the settle timer faster than it can fire. The constant is published
// so this cannot be quietly removed.
test("a burst cannot hold the refresh off forever", () => {
  assert.ok(live.CEILING_MS > live.SETTLE_MS);
  assert.ok(live.CEILING_MS > live.RETRY_MS);
});

const T0 = 1_700_000_000_000;

test("the first message of a burst waits the settle time", () => {
  assert.strictEqual(live.waitFor(live.SETTLE_MS, true, 0, T0), live.SETTLE_MS);
});

test("a message late in a burst is hurried along by the ceiling", () => {
  // 4.5s into a burst with a 5s ceiling: 500ms left, not another full settle.
  assert.strictEqual(live.waitFor(live.SETTLE_MS, true, T0, T0 + 4500), 500);
});

test("a message past the ceiling refreshes at once", () => {
  assert.strictEqual(live.waitFor(live.SETTLE_MS, true, T0, T0 + 6000), 0);
});

/**
 * ⚠️ THE ONE THAT USED TO SPIN. The ceiling was applied to retries as well as
 * to messages, so once a burst was older than CEILING_MS every retry computed
 * a wait of 0 — and a retry that finds the reader still busy asks for another
 * immediately. That is `setTimeout(…, 0)` calling busy() forever, slowed only
 * by the browser's 4ms nesting clamp, for as long as focus stayed in a field.
 *
 * Deferring is the RIGHT answer while the reader is working; it just has to
 * cost its own full interval.
 */
test("a retry keeps its whole interval however old the burst is", () => {
  assert.strictEqual(live.waitFor(live.RETRY_MS, false, T0, T0 + 4000), live.RETRY_MS);
  assert.strictEqual(live.waitFor(live.RETRY_MS, false, T0, T0 + 6000), live.RETRY_MS);
  assert.strictEqual(live.waitFor(live.RETRY_MS, false, T0, T0 + 600_000), live.RETRY_MS);
});

// The loop the fix prevents, run as the file runs it: a reader who never stops
// being busy must not make the clock stand still.
test("a reader who stays busy is retried, not spun", () => {
  let now = T0;
  let began = T0;
  let waited = live.waitFor(live.SETTLE_MS, true, began, now);

  for (let attempt = 0; attempt < 50; attempt++) {
    now += waited;
    waited = live.waitFor(live.RETRY_MS, false, began, now);

    assert.ok(waited > 0, `attempt ${attempt} scheduled a zero wait`);
  }

  assert.ok(
    now - T0 > 50 * 1000,
    "fifty deferred attempts covered less than fifty seconds"
  );
});

test("no spaces, no channels", () => {
  assert.deepStrictEqual(live.channelsFor([]), { names: [], dropped: 0 });
  assert.deepStrictEqual(live.channelsFor(undefined), { names: [], dropped: 0 });
});

// ── What the held-updates marker says.

test("the marker counts, and says the updates are waiting rather than gone", () => {
  assert.strictEqual(live.markerText(1), "1 update waiting");
  assert.strictEqual(live.markerText(4), "4 updates waiting");
});

/**
 * ⚠️ THE WORD IS "UPDATES" AND NOT "CHANGES", because the number is a count of
 * MESSAGES. One message is one person's unit of work — a drag that renumbered
 * eleven cards is one of them, and so is a bulk complete of ten tasks — so
 * "changes" would be a claim the number cannot support.
 */
test("the marker never claims to be counting rows", () => {
  assert.ok(!live.markerText(3).includes("change"));
});

test("rubbish counts do not produce a marker that says NaN", () => {
  for (const nonsense of [undefined, null, NaN, -4, "seven"]) {
    assert.strictEqual(live.markerText(nonsense), "0 updates waiting");
  }
});

// ── The new door: the gate, `held`, and the apply event ─────────────────────
//
// ⚠️ A SECOND, RICHER HARNESS, NOT A CHANGE TO load() ABOVE. Every test above
// this point runs a `window`/`document` that never carries a `TASKS_LIVE`, so
// the IIFE returns at its own early guard and nothing past the pure half is
// even reached — which is deliberate, and is exactly why the gate, `subscribe()`,
// `announce()` and `applyHeld()` have never been exercised here before. Testing
// them needs a page that DOES declare `TASKS_LIVE`, a fake `echo.private()` that
// hands back something `.listen()`-able, and a `document` that actually runs the
// listeners it is given — a real Node `EventTarget` does that correctly for free,
// which is safer than this file hand-rolling its own pub/sub.

/**
 * A minimal element: only what paintMarker() asks of one.
 *
 * @param {string} tag
 */
function fakeLiveElement(tag) {
  const listeners = {};
  const el = {
    tag,
    className: "",
    textContent: "",
    type: "",
    children: [],
    attributes: {},
    parentNode: null,
    setAttribute(name, value) {
      el.attributes[name] = value;
    },
    appendChild(child) {
      el.children.push(child);
      if (el.firstChild === undefined) {
        el.firstChild = child;
      }
      child.parentNode = el;

      return child;
    },
    addEventListener(event, cb) {
      listeners[event] = cb;
    },
    click() {
      listeners.click?.();
    },
  };

  return el;
}

/**
 * Load live.js over a page that HAS declared TASKS_LIVE — root always null
 * (no ROOTS selector ever matches), so every test here exercises exactly the
 * branches a React screen takes.
 *
 * @param {{spaces: Array<number>, hold?: boolean}} tasksLive
 * @param {object} [windowExtra] Overrides onto `window` — TasksViewRefresh,
 *        typically.
 */
function loadLive(tasksLive, windowExtra = {}) {
  const documentStub = Object.assign(new EventTarget(), {
    querySelector: () => null,
    activeElement: null,
    createElement: (tag) => fakeLiveElement(tag),
  });

  const bodyChildren = [];
  const bodyClasses = new Set();

  documentStub.body = {
    classList: { contains: (name) => bodyClasses.has(name) },
    appendChild: (el) => {
      bodyChildren.push(el);
      el.parentNode = documentStub.body;

      return el;
    },
    // dropMarker() removes the marker through its own parentNode, exactly
    // as a real DOM node would — needed for applyHeld() to run without
    // throwing, and for the "gone before applied" test below to observe it.
    removeChild: (el) => {
      el.parentNode = null;

      return el;
    },
  };

  const channels = {};
  const privateCalls = [];

  function fakeChannel(name) {
    const handlers = {};
    const whisperHandlers = {};
    const whispers = [];
    const channel = {
      listen: (event, cb) => {
        handlers[event] = cb;

        return channel;
      },
      listenForWhisper: (event, cb) => {
        whisperHandlers[event] = cb;

        return channel;
      },
      whisper: (event, payload) => {
        whispers.push({ event, payload });

        return channel;
      },
      // Not part of live.js's own surface — this harness's way to simulate
      // an incoming server message on this channel.
      emit: (event, payload) => handlers[event]?.(payload),
      // The same, for a client whisper arriving, and what this page whispered.
      emitWhisper: (event, payload) => whisperHandlers[event]?.(payload),
      whispers,
    };

    channels[name] = channel;

    return channel;
  }

  const echo = {
    private: (name) => {
      privateCalls.push(name);

      return fakeChannel(name);
    },
    socketId: () => null,
  };

  // ⚠️ FIRES IMMEDIATELY, IGNORING THE DELAY, AND RETURNS A DISTINCT ID EACH
  // TIME. This harness has no need to pin SETTLE_MS/CEILING_MS/RETRY_MS's own
  // timing — the pure-half tests above already do that directly against
  // waitFor() — only that a held message reaches the marker and the marker's
  // Apply button reaches applyHeld(). A real delay (or a fake-timers library
  // this file does not otherwise use) would only slow that down, not prove it
  // any harder. A DISTINCT id matters: `noteHeld()` treats a falsy `markerTimer`
  // as "no timer pending," and `0` — a real `setTimeout`'s first id, easy to
  // return by accident — is falsy.
  let nextTimerId = 1;
  const windowStub = {
    TASKS_LIVE: tasksLive,
    echo,
    fetch: undefined,
    location: { origin: "http://example.test" },
    setTimeout: (fn) => {
      fn();

      return nextTimerId++;
    },
    clearTimeout: () => {},
    ...windowExtra,
  };

  new Function(
    "window",
    "document",
    browserScript(readFileSync("resources/js/web/live.ts", "utf8"))
  )(windowStub, documentStub);

  return {
    live: windowStub.TasksLive,
    document: documentStub,
    echo,
    channels,
    privateCalls,
    body: documentStub.body,
    bodyChildren,
  };
}

// ── The gate: two doors, exactly one subscribe(echo) ────────────────────────

test("the gate: tasks:drawer-open alone joins every declared space once", () => {
  const { document, privateCalls } = loadLive({ spaces: [10, 20], hold: false });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  assert.deepStrictEqual(privateCalls, ["task-space.10", "task-space.20"]);
});

test("the gate: the adopted event alone joins every declared space once", () => {
  const { document, privateCalls } = loadLive({ spaces: [10, 20], hold: false });

  // The literal fallback: no window.TasksViewRefresh in this harness call,
  // so live.js falls back to the same string view-refresh.js publishes.
  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));

  assert.deepStrictEqual(privateCalls, ["task-space.10", "task-space.20"]);
});

test("the gate: both events firing leads to exactly ONE subscribe, not two", () => {
  const { document, privateCalls } = loadLive({ spaces: [10, 20], hold: false });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));
  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));

  assert.deepStrictEqual(privateCalls, ["task-space.10", "task-space.20"]);
});

test("the gate: the adopted event first, then the drawer — still exactly one subscribe", () => {
  const { document, privateCalls } = loadLive({ spaces: [10, 20], hold: false });

  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));
  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  assert.deepStrictEqual(privateCalls, ["task-space.10", "task-space.20"]);
});

/**
 * ⚠️ READ OFF TasksViewRefresh, NOT THE LITERAL, WHEN IT IS THERE. Proves the
 * gate is not just hard-coding `'tasks:view-adopted'` under a different name —
 * a page whose view-refresh.js has loaded answers to whatever name THAT file
 * actually published.
 */
test("the gate: reads the event name off TasksViewRefresh.ADOPTED_EVENT when present", () => {
  const { document, privateCalls } = loadLive(
    { spaces: [10], hold: false },
    { TasksViewRefresh: { ADOPTED_EVENT: "tasks:custom-adopted" } }
  );

  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));
  assert.deepStrictEqual(privateCalls, [], "the literal must NOT fire it once a real name is published");

  document.dispatchEvent(new CustomEvent("tasks:custom-adopted"));
  assert.deepStrictEqual(privateCalls, ["task-space.10"]);
});

/**
 * ⚠️ THE DIRECTION AN EVENT CANNOT COVER, and the one that was actually
 * broken. A React screen can adopt BEFORE this file has run at all — measured
 * on a running `/mine`, 2026-09-10: the Inertia document loads `inertia.tsx`
 * first and the layout blocks carrying `view-refresh.js` last, and every part
 * of the chain was correctly wired while the socket never subscribed. An
 * announcement made before this file bound its listener reaches nobody, so
 * `start()` asks the synchronous question once, at load.
 */
test("the gate: a screen that adopted BEFORE this file loaded still subscribes", () => {
  const { privateCalls } = loadLive(
    { spaces: [10, 20], hold: false },
    { TasksViewRefresh: { ADOPTED_EVENT: "tasks:view-adopted", adopted: () => true } }
  );

  assert.deepStrictEqual(privateCalls, ["task-space.10", "task-space.20"], "no event was ever dispatched — the synchronous check is the whole path");
});

test("the gate: adopted() answering false leaves the page waiting, exactly as before", () => {
  const { document, privateCalls } = loadLive(
    { spaces: [10], hold: false },
    { TasksViewRefresh: { ADOPTED_EVENT: "tasks:view-adopted", adopted: () => false } }
  );

  assert.deepStrictEqual(privateCalls, []);

  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));

  assert.deepStrictEqual(privateCalls, ["task-space.10"]);
});

test("the gate: the synchronous check and the event together still subscribe ONCE", () => {
  const { document, privateCalls } = loadLive(
    { spaces: [10], hold: false },
    { TasksViewRefresh: { ADOPTED_EVENT: "tasks:view-adopted", adopted: () => true } }
  );

  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));
  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  assert.deepStrictEqual(privateCalls, ["task-space.10"]);
});

/**
 * An older build of `view-refresh.js` publishes `ADOPTED_EVENT` and no
 * `adopted()`. The check must not throw there — a deploy where one file is a
 * version behind is the ordinary case, not a hypothetical.
 */
test("the gate: a TasksViewRefresh with no adopted() is not an error", () => {
  const { document, privateCalls } = loadLive(
    { spaces: [10], hold: false },
    { TasksViewRefresh: { ADOPTED_EVENT: "tasks:view-adopted" } }
  );

  assert.deepStrictEqual(privateCalls, []);

  document.dispatchEvent(new CustomEvent("tasks:view-adopted"));

  assert.deepStrictEqual(privateCalls, ["task-space.10"]);
});

// ── announce(): held rides with the message ──────────────────────────────────

test("announce() puts the reader's hold preference on tasks:space-changed — held: true", () => {
  const { document, channels } = loadLive({ spaces: [10], hold: true });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  let seen = null;
  document.addEventListener("tasks:space-changed", (event) => {
    seen = event;
  });

  channels["task-space.10"].emit(".space.changed", { space_id: 10, task_id: 5, by: 3 });

  assert.strictEqual(seen.detail.held, true);
  assert.strictEqual(seen.detail.space_id, 10);
  assert.strictEqual(seen.detail.task_id, 5);
  assert.strictEqual(seen.detail.by, 3);
});

test("announce() says held: false when the reader has not turned hold on", () => {
  const { document, channels } = loadLive({ spaces: [10], hold: false });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  let seen = null;
  document.addEventListener("tasks:space-changed", (event) => {
    seen = event;
  });

  channels["task-space.10"].emit(".space.changed", { space_id: 10, task_id: null, by: null });

  assert.strictEqual(seen.detail.held, false);
});

test("announce() still fires while held — the drawer keeps repainting", () => {
  // ⚠️ PINS THE FILE'S OWN RULE: "HELD GATES THE VIEW SWAP AND NOTHING ELSE."
  // A held message is still announced; only the BOARD's own swap waits.
  const { document, channels } = loadLive({ spaces: [10], hold: true });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  let count = 0;
  document.addEventListener("tasks:space-changed", () => {
    count++;
  });

  channels["task-space.10"].emit(".space.changed", { space_id: 10, task_id: null, by: null });

  assert.strictEqual(count, 1);
});

// ── applyHeld(): the marker's Apply button reaches HELD_APPLIED_EVENT ───────

test("pressing the held marker's Apply button dispatches HELD_APPLIED_EVENT", () => {
  const { document, channels, bodyChildren, live } = loadLive({ spaces: [10], hold: true });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));
  channels["task-space.10"].emit(".space.changed", { space_id: 10, task_id: null, by: null });

  // The marker paints synchronously in this harness — see loadLive()'s
  // immediate-fire setTimeout. It is the one thing appended to <body>; its
  // SECOND child is the Apply button (the first is the count span — see
  // paintMarker()'s own order).
  assert.strictEqual(bodyChildren.length, 1);

  const marker = bodyChildren[0];
  const apply = marker.children[1];

  assert.strictEqual(apply.tag, "button");

  let applied = false;
  document.addEventListener(live.HELD_APPLIED_EVENT, () => {
    applied = true;
  });

  apply.click();

  assert.strictEqual(applied, true);
});

test("a Blade page's Apply press is unaffected: schedule(0, true) still runs first", () => {
  // ⚠️ NOT DIRECTLY OBSERVABLE THROUGH THIS HARNESS (schedule() ends in
  // refresh(), which returns early with no TasksViewRefresh here — the same
  // no-op every rootless page without an adopted view has always had) — so
  // this pins the ORDER instead: dropMarker() must have already cleared the
  // marker by the time HELD_APPLIED_EVENT fires, proving applyHeld() calls
  // its own existing lines before the new one, not instead of them.
  const { document, channels, bodyChildren, body } = loadLive({ spaces: [10], hold: true });

  document.dispatchEvent(new CustomEvent("tasks:drawer-open"));
  channels["task-space.10"].emit(".space.changed", { space_id: 10, task_id: null, by: null });

  const apply = bodyChildren[0].children[1];
  let markerGoneBeforeApplied = null;

  document.addEventListener("tasks:live-applied", () => {
    markerGoneBeforeApplied = bodyChildren[0].parentNode !== body;
  });

  apply.click();

  assert.strictEqual(markerGoneBeforeApplied, true);
});

// ── The two whispers: typing (the default) and editing

function joinedOn10() {
  const harness = loadLive({ spaces: [10], hold: false });

  harness.document.dispatchEvent(new CustomEvent("tasks:drawer-open"));

  return harness;
}

test("whisper(…, 'editing') sends the editing event with numbers only", () => {
  const { live, channels } = joinedOn10();

  assert.strictEqual(live.whisper(10, { task_id: "7", by: 3, note: "secret" }, live.EDITING), true);
  assert.deepStrictEqual(channels["task-space.10"].whispers, [
    { event: "editing", payload: { task_id: 7, by: 3 } },
  ]);
});

test("an unknown kind, or none, is sent as typing", () => {
  const { live, channels } = joinedOn10();

  live.whisper(10, { task_id: 7, by: 3 }, "x");
  live.whisper(10, { task_id: 7, by: 3 });

  assert.deepStrictEqual(
    channels["task-space.10"].whispers.map((sent) => sent.event),
    ["typing", "typing"]
  );
});

test("an incoming editing whisper becomes tasks:editing with numeric detail", () => {
  const { document, channels } = joinedOn10();
  const seen = [];

  document.addEventListener("tasks:editing", (event) => seen.push(event.detail));
  channels["task-space.10"].emitWhisper("editing", { task_id: "7", by: "3", text: "x" });

  assert.deepStrictEqual(seen, [{ space_id: 10, task_id: 7, by: 3 }]);
});

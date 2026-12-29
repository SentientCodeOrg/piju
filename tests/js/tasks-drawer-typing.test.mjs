import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

// The English strings this file's assertions are written in. ⚠️ package.json's
// `test` script preloads the same module with `--import`, so naming it here changes
// nothing about how the suite runs — it is what stops a bare `node --test` on this
// file from asserting the key a string is filed under instead of the string.
import "./helpers/translations.mjs";
import { browserScript } from "./helpers/typescript.mjs";

/**
 * "X is writing…" under the comment box — the half of it that is NOT the
 * panel: the wire, the socket's configuration, and the words.
 *
 * ⚠️ THE WHOLE FEATURE IS AN EXPIRY. Nobody sends "I have stopped" — a reader
 * who shuts the tab mid-word would otherwise leave their name under somebody's
 * comment box for ever — so the notice is only ever a few seconds of validity
 * that the reader's own panel forgets on a timer.
 *
 * ⚠️ SIX OF THIS FILE'S THIRTEEN CASES ASKED THAT OF
 * `resources/js/app/task-drawer.js`, AND MOVED WITH IT (round 5, 2026-09-18).
 * The feature had been dead end to end since 2026-09-08 and undisclosed: the
 * only caller of `TasksLive.whisper()` in the tree was that file, past its own
 * `if (!drawer) return`, while `live.js:212` went on implementing the send and
 * `live.js:715` went on relaying the arrival to a document that had nobody
 * listening. Round 5 rebuilt the panel's half on
 * `web/app/task/TaskSurface.tsx` — `TYPING_GOOD_FOR` 5000 and `TYPING_EVERY`
 * 2500 carried over, the name still resolved from the space's own assignable
 * list rather than taken off the wire, the three ways a message is for
 * somebody else all still checked, and the notices still forgotten when
 * another task opens in the same container. `TaskSurface.test.tsx` asks all
 * six of those of the real component.
 *
 * What stays here is everything that was never the panel's: `live.js`'s two
 * ends of the wire, `config/reverb.php`'s two-way socket and its rate limit,
 * and `someone_typing`'s two plural forms.
 */
const live = readFileSync("resources/js/web/live.ts", "utf8");
const reverb = readFileSync("config/reverb.php", "utf8");
const toggle = readFileSync("resources/js/web/completeToggle.ts", "utf8");
const en = readFileSync("lang/en/app.php", "utf8");

/**
 * `web/completeToggle.ts`'s plural helper.
 *
 * ⚠️ THROUGH `browserScript()` SINCE THE PORT — see that helper for why a
 * TypeScript module cannot go straight into `new Function`.
 *
 * ⚠️ AND `map` REACHES NOTHING, WHICH WAS ALREADY TRUE BEFORE THE PORT. The
 * module looks its translator up as the bare global `PijuT`, never as
 * `window.t`, so the `t:` below is inert and every assertion in this section is
 * really against the real English strings `helpers/translations.mjs` installs.
 * `tasks-drawer-merge.test.mjs` does the same job with `withStrings()`, which
 * is the shape that works. Left as it stands: the port does not own this.
 */
function pluralWith(map) {
  const document = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null };
  const window = { document, t: (key, fallback) => map[key] ?? fallback ?? key };

  new Function("window", "document", browserScript(toggle))(window, document);

  return window.TasksComplete.plural;
}

/**
 * ⚠️ ONE VERB, TWO NUMBERS. "Marta is writing" against "Marta and Sara are
 * writing" — the count chooses the form even though neither form prints it.
 */
test("one name takes a different verb from two", () => {
  const plural = pluralWith({ someone_typing: ":names is writing…|:names are writing…" });

  assert.strictEqual(plural("someone_typing", 1, { names: "Marta" }), "Marta is writing…");
  assert.strictEqual(plural("someone_typing", 2, { names: "Marta, Sara" }), "Marta, Sara are writing…");
});

test("both forms are in the language file", () => {
  const line = en.split("\n").find((row) => row.includes("'someone_typing' =>"));

  assert.ok(line, "someone_typing is missing from lang/en/app.php");
  assert.ok(line.includes("|"), `someone_typing has no plural form: ${line.trim()}`);
});

/**
 * ⚠️ IT ONLY WORKS BECAUSE THE SOCKET WAS MADE TWO-WAY, which is a decision
 * with a cost — see the block comment this asserts the presence of. An upgrade
 * that replaces config/reverb.php with the vendor stub would take the key with
 * it and the notice would stop, silently, with nothing on screen to say why.
 *
 * ⚠️ AND THE NAME IS PINNED LETTER BY LETTER, because a name Reverb does not
 * know is not an error — `ConfigApplicationProvider` does
 * `$app['accept_client_events_from'] ?? 'all'`, so a misspelling opens the
 * socket wider than the intended setting instead of closing it, and every test
 * that only asked "is there a key here saying why" passes right through it.
 * This one spent a while spelled `allow_client_messages`, which Reverb has
 * never read.
 */
test("the config allows client messages under the name Reverb reads", () => {
  assert.match(
    reverb,
    /'accept_client_events_from'\s*=>\s*env\('REVERB_ACCEPT_CLIENT_EVENTS_FROM', 'members'\)/,
  );
  // ⚠️ THE KEY, NOT THE WORD. The comment above the setting names the old
  // spelling on purpose, so that the next person to read this file learns why
  // it matters; a bare `includes()` here would forbid explaining the bug.
  assert.ok(
    !/'allow_client_messages'\s*=>/.test(reverb),
    "allow_client_messages is a name Reverb never reads — the fallback is 'all'",
  );
  assert.ok(reverb.includes("THIS TURNS THE SOCKET TWO-WAY"), "the reasoning is gone from the config");
});

/**
 * ⚠️ `members` IS WHAT MAKES THE AUDIENCE CLAIM TRUE. Both `members` and `all`
 * accept client events; only `members` has Reverb check the sender is
 * subscribed to the channel it is whispering into, and rebuild the payload from
 * the expected fields. Under `all` a socket that never subscribed — and so
 * never passed broadcastingAuth() — can whisper into any channel it can name.
 */
test("client events are accepted from members, not from anyone", () => {
  assert.ok(reverb.includes("'members'"), "the value carries the sender check");
  assert.ok(
    !/'accept_client_events_from'\s*=>\s*env\([^)]*'all'\)/.test(reverb),
    "'all' skips the subscription check on the sender",
  );
});

/**
 * ⚠️ THE ONLY RATE LIMIT THIS FEATURE HAS. The endpoint it replaced carried
 * `throttle:40,1`; a whisper never reaches Laravel, so the middleware stack
 * cannot see it, and the gap in the drawer is advisory — `TasksLive.whisper()`
 * is exported and does not go through it. Without the config block
 * `Application::usesRateLimiting()` reads `($this->rateLimiting['enabled'] ??
 * false) === true` and returns false, so Reverb's own limiter never engages.
 */
test("reverb rate-limits client messages, since the route no longer can", () => {
  assert.match(reverb, /'rate_limiting'\s*=>\s*\[/);
  assert.match(reverb, /'enabled'\s*=>\s*\(bool\) env\('REVERB_RATE_LIMITING_ENABLED', true\)/);

  // ⚠️ ABOVE THE ROUTE'S OLD 40. The limiter counts EVERY frame — Pusher
  // subscribes and pings included, before the frame is even parsed — so a
  // ceiling set to the old per-route number would refuse a page that opens
  // many spaces at once.
  const attempts = reverb.match(/'max_attempts'\s*=>\s*\(int\) env\('[^']+',\s*(\d+)\)/);
  assert.ok(attempts, "no max_attempts to read");
  assert.ok(Number(attempts[1]) > 40, "too low for a subscribe burst plus typing");
});

/**
 * ⚠️ A WHISPER'S PAYLOAD IS WRITTEN BY ANOTHER BROWSER and checked by nobody:
 * Reverb asks whether the sender may be on the channel, not what they said. So
 * the wire carries NUMBERS ONLY — a name taken off it would be an arbitrary
 * string from a stranger's keyboard rendered into the panel.
 */
test("no text ever crosses the wire", () => {
  // ⚠️ COMMENTS STRIPPED FIRST. Both halves are surrounded by prose explaining
  // why they carry no name, and a regex over that prose finds the word every
  // time — a test that can only pass by the reasoning being deleted.
  const code = (text) =>
    text
      .split("\n")
      .filter((row) => !/^\s*(\/\/|\*|\/\*)/.test(row))
      .join("\n");

  const at = live.indexOf("function whisper(");
  const sender = code(live.slice(at, live.indexOf("window.TasksLive = {", at)));

  assert.ok(sender.includes("task_id: Number("));
  assert.ok(sender.includes("by: Number("));
  assert.ok(!/name/.test(sender), "the sender carries something that is not a number");

  // ⚠️ ASKED OF THE PAYLOAD, not of the window. `spaceIdOf(name)` beside it
  // reads the CHANNEL's name, which is this file's own and not the sender's —
  // so the question is whether every field taken off `message` goes through
  // Number(), and nothing looser than that would be true.
  const from = live.indexOf("[[TYPING, 'tasks:typing']");
  const relay = code(live.slice(from, from + 900));
  const fromWire = relay.match(/message\.\w+/g) || [];

  assert.ok(fromWire.length > 0, "the relay reads nothing off the message at all");

  fromWire.forEach((field) => {
    assert.match(
      relay,
      new RegExp("Number\\(" + field.replace(".", "\\.") + "\\)"),
      `${field} crosses the wire without Number()`,
    );
  });
});

/**
 * ⚠️ IT MUST NOT SCHEDULE A REFRESH. The whole point of the notice is that the
 * comment has NOT arrived yet; re-fetching the task on every keystroke of
 * somebody else's would be the most expensive way to learn nothing.
 */
test("live.js relays the notice and refreshes nothing", () => {
  const at = live.indexOf("[[TYPING, 'tasks:typing']");

  assert.notStrictEqual(at, -1, "the typing whisper is not relayed");

  const handler = live.slice(at, at + 900);

  assert.ok(handler.includes("tasks:typing"));
  assert.ok(handler.includes("tasks:editing"), "the description-edit whisper is not relayed");
  assert.ok(!handler.includes("schedule("), "a keystroke schedules a re-fetch");
});

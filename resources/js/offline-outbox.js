/**
 * Writes that could not leave the machine, kept until they can.
 *
 * A laptop lid closed on a train, a café access point that answers DHCP and
 * nothing else, thirty seconds of a phone changing cell: the request never
 * reaches the server, `fetch` rejects, and every caller in this application
 * shows "Could not save" and throws the work away. That is the right answer for
 * a write nobody can replay safely. It is the wrong one for the handful that
 * can be.
 *
 * ⚠️ AN ALLOWLIST, AND IT SHIPS EMPTY. Nothing is queued until a module calls
 * allow() with the endpoints it has ARGUED are replayable. The bar is two
 * questions, and an endpoint has to pass both:
 *
 *   1. **Is a late arrival still true?** Ticking a task off is a fact about the
 *      task that is as true five minutes later. Moving a row to position 3 is a
 *      fact about a list that has since been reordered by two other people, and
 *      replaying it silently overwrites their work with a stale ordering.
 *   2. **Does the caller need the ANSWER?** A queued write is answered with
 *      `{success: true, queued: true}` and nothing else, because there is no
 *      server to ask. An endpoint whose caller reads an id out of the response
 *      — anything that CREATES a row — cannot be on this list: it would be
 *      handed a success carrying no id, and the screen would draw a task the
 *      reader can never open.
 *
 * ⚠️ AND A REJECTION IS NOT A FAILURE. `fetch` rejects only when the request
 * never got an answer — dead network, refused connection, DNS, CORS, abort. A
 * 500 is an answer and is never queued: the server saw the write and refused
 * it, and replaying it is asking a second time for something already decided.
 * That distinction is the whole foundation, and it is why this hangs off
 * transport-interceptor.js's onNetworkError rather than off a status check.
 *
 * ⚠️ THE QUEUE DRAINS IN ORDER AND STOPS AT THE FIRST ENTRY THAT CANNOT GO.
 * Head-of-line blocking on purpose: two writes to the same task landing out of
 * order is a task in the state of whichever lost, and the reader has no way to
 * know. A write that the server REFUSES (a 4xx that retrying cannot fix) is
 * dropped and reported rather than blocking everything behind it forever.
 *
 * ⚠️ AND TWO WRITES OF THE SAME SHAPE, ONE IMMEDIATELY BEHIND THE OTHER,
 * COLLAPSE TO THE LATER ONE. A title typed over twenty seconds and saved on
 * every pause is a dozen queued entries for one field of one task — a dozen
 * round trips and a dozen rows in request_idempotency to reach the state the
 * last of them describes on its own, eleven of them overwritten the instant
 * they land. So an arriving entry may REPLACE the one at the back of the
 * queue instead of being appended behind it, and every clause of when it may
 * is load-bearing: the same method, the same target, the same set of fields,
 * a rule that has ARGUED its endpoint may be collapsed, and nothing at all
 * between the two. The head is never a candidate, because the head is what a
 * drain is sending. collapse() and add() carry the argument; a dozen entries
 * become two rather than one, and that second one is the price of not
 * touching a write that may be in flight.
 *
 * ⚠️ A QUEUE BELONGS TO ONE ADMIN AND THE KEY SAYS SO. A browser store is per
 * ORIGIN, not per session — localStorage and IndexedDB alike: a queue written
 * before somebody signed out is still there when the next person signs in on
 * the same browser, and a shared key would hand them somebody else's unsent
 * writes to replay under their own name.
 * The server re-checks access on every replay, so a task they cannot see is a
 * 404 — but a task they CAN see would have been completed by the wrong person
 * and `completed_by` would say so forever. No signed-in admin, no queue.
 *
 * ⚠️ EVERY ALLOWLISTED WRITE IS NAMED BEFORE IT IS SENT. `fetch` rejects
 * identically for a request that never left and for one the server ANSWERED
 * whose reply died on the way back — and only the second is work already done.
 * So the key goes on at request time, not at failure time, and the queued entry
 * reuses it: the original attempt and every replay of it are one name to
 * App\Http\Middleware\IdempotentWrite, which is the whole of what stops a lost
 * reply becoming a second execution.
 *
 * ⚠️ THE CSRF TOKEN IS NEVER STORED. Replays go out through the page's own
 * patched `fetch`, so csrf-setup.js attaches the CURRENT token on the way —
 * which is the only one that can still be valid. A token frozen into the queue
 * at enqueue time would be the one guaranteed to be stale.
 *
 * ⚠️ THE QUEUE LIVES IN offline-store.js's PORT NOW, NOT IN localStorage. That
 * file picks the best floor this browser will actually give us — IndexedDB
 * where it opens, localStorage where it does not, an object in memory where
 * neither works — and so every read and every write below is a PROMISE where it
 * used to be a return value. What the move buys is argued in that file's own
 * header. What it COSTS is the three interleavings this one used to get for
 * free from a synchronous store, and each of them is worth naming on its own,
 * because two are closed and one is not.
 *
 *   1. **An enqueue that arrives while a drain is in flight.** capture() reads
 *      the queue, appends and writes it back; settle() reads it, drops the head
 *      and writes it back. Let those interleave and the append's write puts
 *      back the entry the drain had just sent — a task ticked off twice, or
 *      worse, a write the server refused reappearing forever. **CLOSED, on
 *      every floor.** Both go through the port's `update()`, whose
 *      read-modify-write happens inside one turn of the event loop on the
 *      synchronous floors and inside one `readwrite` transaction on IndexedDB.
 *      Nothing in this document can get between the read and the write any
 *      more, which was exactly what the old synchronous store gave for nothing.
 *   2. **Two drains started before either has read the queue.** `draining` used
 *      to be set after three checks, which was safe while the first of them was
 *      a synchronous read. It is not now: two calls landing in one tick would
 *      both pass the guard, both claim, and both send. **CLOSED**, by setting
 *      the flag BEFORE the first await and clearing it on every path out of
 *      drain() — see there.
 *   3. **A lease taken between the read and the write.** claim() reads the
 *      lease, decides, and writes; two TABS doing that at once can both decide
 *      they won. **CLOSED ONLY WHERE THE FLOOR REPORTS `atomic`** — IndexedDB
 *      serialises overlapping readwrite transactions on one store, so the
 *      second tab's read happens after the first tab's write rather than beside
 *      it. On localStorage and in memory it is exactly the lease it always was,
 *      because `getItem` and `setItem` are two operations and another document
 *      may write between them. store.floor() is how anything here can ask which
 *      of the two it has.
 *
 * ⚠️ AND THE LEASE STAYS, ON EVERY FLOOR, INCLUDING THE ATOMIC ONE. An atomic
 * claim does not make it redundant, because the two answer different questions.
 * The transaction settles who wins a claim; the lease bounds a tab that WON one
 * and then died — a lid closed, a tab discarded under memory pressure, a
 * process killed — and no transaction anywhere expires by itself. `until` is
 * what lets the next tab take the queue over thirty seconds later rather than
 * never.
 *
 * ⚠️ THE ENVELOPE IS JSON ON EVERY FLOOR, WHICH IS WHY A BODY IS STILL A
 * STRING. IndexedDB would hold a Blob happily; localStorage would turn the same
 * Blob into the twelve characters `[object Blob]`; and the queue has to mean
 * one thing on both, because migrate() moves it from the one to the other as a
 * COPY and not as a translation. So the queue is a single JSON string under a
 * single key, and refuseBody() still answers `not-a-string`. That refusal is
 * now THIS FILE'S OWN CHOICE rather than localStorage's limit — the store would
 * take the Blob — and lifting it is Phase 8's job, where an attachment's body
 * belongs under a key of its own on a floor that can hold it, not inside the
 * envelope beside a hundred task ticks.
 *
 * ⚠️ WHAT GUARDS THE DOUBLE-SEND IS STILL, IN THE END, THE SERVER. The lease,
 * plus a real transaction where the floor has one, plus every replay carrying
 * the same idempotency key — and behind all three,
 * TaskService::markComplete() refusing a second completion outright, which is
 * the case that would otherwise spawn two successors of a repeating task.
 *
 * ⚠️ AND THE LAST FLOOR IS MEMORY, WHICH DOES NOT SURVIVE THE TAB. best() never
 * fails, so a browser with neither IndexedDB nor localStorage now gets a queue
 * in a JavaScript object rather than no outbox at all. That is better than what
 * it had — every write failing the instant the network did — and it is worse
 * than what the reader is told, because web/offline/offline.ts's pill says "saved on
 * this device". store.floor() reports `durable` precisely so a later phase can
 * say something truer to that reader; nothing reads it yet.
 *
 * ⚠️ AND A WRITE THE SERVER REFUSED KEEPS THE REASON IT GAVE, WHICH IT DID NOT
 * USED TO. A drain only ever read a replay's STATUS, so a 409 naming the field
 * that moved and the value the server holds instead was parsed by nobody and
 * the reader was told a change had been dropped and nothing more. A dropped
 * entry is now buried as `{entry, status, reason, refusal}`, where `refusal` is
 * a PROJECTION of the answer — `conflict`, `error`, `applied`, `conflicts`, and
 * not one key beyond them — kept **only for a status classify() calls a drop**,
 * capped at MAX_REFUSAL_BYTES of raw answer, and null wherever the body was
 * empty, unparseable, over the cap or shaped like something else. What it is
 * for is the conflict tray in web/offline/offline.ts; what it is not for is growing a
 * queue that lives in a storage the whole product shares, which is why it is
 * whole-or-nothing rather than truncated and why no other verdict keeps a byte.
 *
 * The pure half hangs off the exports for the Node tests; nothing in this file
 * touches the DOM outside install().
 */
(function (global) {
    'use strict';

    var QUEUE_KEY = 'sentient.outbox.v1';
    var LEASE_KEY = 'sentient.outbox.lease.v1';
    var CHANGED_EVENT = 'sentient:outbox-changed';
    var AUTH_RESTORED_EVENT = 'sentient:auth-restored';

    // A body over this is not a task edit, it is a document, and the queue is
    // not a document store. Refusing it makes the caller fail honestly.
    var MAX_BODY_BYTES = 256 * 1024;
    // ⚠️ KEPT, THOUGH IndexedDB HAS ROOM. The localStorage floor is still
    // reachable on any browser that will not open a database — ~5MB per origin,
    // shared with everything else on the page, and a write over quota THROWS —
    // so a cap that only held on the best floor would be no cap at all. It is
    // also what stops one unattended tab turning a dead network into a queue
    // nobody can drain inside a session.
    var MAX_QUEUE_BYTES = 2 * 1024 * 1024;
    var MAX_TRIES = 12;
    var BACKOFF_CEILING_MS = 30000;
    var LEASE_MS = 30000;

    // ⚠️ WHAT A REFUSAL MAY LEAVE BEHIND, AND IT IS A CAP ON THE WHOLE ANSWER
    // RATHER THAN A TRUNCATION OF THE VALUES INSIDE IT. A conflict body carries
    // `theirs` — the value the server holds — and the reader's "keep mine"
    // sends that value straight back as its next `base`, which the server
    // compares for EQUALITY. A `theirs` shortened to fit would therefore match
    // nothing, and the resolution would be refused a second time with no way
    // for anybody to see why. So an answer over this cap contributes NO detail
    // at all — the entry is still reported as refused, and the tray says only
    // that — while an answer under it is kept with every value whole.
    //
    // 32KB is an eighth of one queued body, which is the proportion that makes
    // sense of both ends: comfortably more than `yours` and `theirs` for the
    // dozen scalar columns an edit can name, and small enough that a dozen
    // refusals cost less than one write sitting in the queue beside them.
    var MAX_REFUSAL_BYTES = 32 * 1024;

    // The same bound App\Http\Requests\Tasks\Concerns\CarriesEditBase puts on a
    // base map, read from the other end: no honest answer names more fields
    // than the request was allowed to claim, and an unbounded list is an
    // unbounded loop over something a server said.
    var MAX_REFUSAL_FIELDS = 32;

    // --- pure ---

    /**
     * Does this request match a rule the caller has argued is replayable?
     *
     * ⚠️ METHOD AND PATH, NOT THE QUERY STRING. A rule is about an endpoint;
     * two calls to one endpoint differing only in `?from=` are the same act,
     * and a pattern written against the full URL would have to spell out
     * orderings of parameters nobody controls.
     *
     * ⚠️ A RULE MAY ALSO REQUIRE A HEADER, AND THAT IS HOW A SURFACE OPTS IN.
     * An endpoint is not always one act: `/spaces/{id}/items` is posted
     * to by five composers, and only the ones that can DRAW what they queued
     * may be held — the others would be handed `{queued: true}` where they
     * expected an id, and would insert a card nobody can open. A rule carrying
     * `header` matches only a request that set it, so a caller opts in
     * deliberately and every other caller of the same endpoint is untouched.
     *
     * @param {Array<{method: string, pattern: RegExp, header?: string}>} rules
     * @param {string} method
     * @param {string} url Absolute or relative.
     * @param {object} [headers] The request's headers, for a rule that wants one.
     * @returns {object|null} the rule that matched, or null
     */
    function ruleFor(rules, method, url, headers) {
        var verb = String(method || '').toUpperCase();
        var path = pathOf(url);

        for (var i = 0; i < rules.length; i++) {
            if (String(rules[i].method).toUpperCase() !== verb) {
                continue;
            }
            // lastIndex survives a /g regexp between calls and would make the
            // same URL match on one call and miss on the next.
            rules[i].pattern.lastIndex = 0;

            if (!rules[i].pattern.test(path)) {
                continue;
            }

            if (rules[i].header && !readHeader(headers, rules[i].header)) {
                continue;
            }

            return rules[i];
        }

        return null;
    }

    /**
     * The path of a URL that may be relative, absolute, or unparseable.
     *
     * @param {string} url
     * @returns {string}
     */
    function pathOf(url) {
        var text = String(url || '');
        var scheme = text.indexOf('://');

        if (scheme !== -1) {
            var afterHost = text.indexOf('/', scheme + 3);
            text = afterHost === -1 ? '/' : text.slice(afterHost);
        }

        var cut = text.search(/[?#]/);

        return cut === -1 ? text : text.slice(0, cut);
    }

    /**
     * What a replay's answer means for the entry that produced it.
     *
     * ⚠️ A 4xx IS NOT A REASON TO RETRY, WITH THREE EXCEPTIONS. 400, 403, 404,
     * 409 and 422 are the server having decided; asking again produces the same
     * decision and blocks every entry behind it forever. 408 and 425 are the
     * server saying it did not hear the whole request, and 429 is it asking for
     * later — all three are invitations to try again.
     *
     * ⚠️ AND 401/419 IS NEITHER. The session has lapsed, which no backoff
     * mends: the queue is parked whole and auth-modal.js — which sees the same
     * response through the same patched transport — asks the reader to sign in.
     *
     * @param {number} status 0 for a replay that itself never left.
     * @returns {string} 'done' | 'retry' | 'auth' | 'drop'
     */
    function classify(status) {
        var code = Number(status) || 0;

        if (code >= 200 && code < 300) {
            return 'done';
        }
        if (code === 401 || code === 419) {
            return 'auth';
        }
        if (code === 0 || code === 408 || code === 425 || code === 429 || code >= 500) {
            return 'retry';
        }

        return 'drop';
    }

    /**
     * What a refusal SAID, out of whatever the server actually sent back.
     *
     * ⚠️ THIS EXISTS BECAUSE A STATUS IS NOT A REASON. Until now a dropped
     * entry was buried as `{entry, status, reason}` and the body that came with
     * it was read by nobody — so a 409 naming which field moved and what the
     * server holds instead reached the reader as a red pill saying a change was
     * dropped, whose only affordance was to make the message go away. The tray
     * in web/offline/offline.ts is what that body is for; this is what gets it there.
     *
     * ⚠️ A PROJECTION, NOT THE BODY. Only the four keys the tray can act on
     * survive: an endpoint's 409 carries its normal payload as well — a
     * `source_url`, a re-rendered description — and none of that is anything a
     * refusal list can use. Keeping the answer whole would also make the shape
     * held here whatever the server happens to grow next, which is not a thing
     * this file can bound. What it keeps is plain JSON — strings, booleans and
     * arrays of them — because a buried record is written into the store and
     * read back out of it.
     *
     * ⚠️ AND EVERY REFUSAL IS ANSWERED WITH null RATHER THAN A THROW. Empty,
     * HTML, truncated JSON, an array, a bare string, an answer over the cap:
     * every one of them is a refusal this file can say nothing more about than
     * its status, and the entry is still buried and still reported. A parse
     * that threw would take the settle with it and leave the entry at the head
     * of the queue to be sent again.
     *
     * @param {*} text The response body, as text.
     * @returns {object|null} {conflict?, error?, applied?, conflicts?}
     */
    function refusalOf(text) {
        if (typeof text !== 'string' || text === '') {
            return null;
        }

        if (byteLength(text) > MAX_REFUSAL_BYTES) {
            return null;
        }

        var body;

        try {
            body = JSON.parse(text);
        } catch (e) {
            return null;
        }

        if (!isFields(body)) {
            return null;
        }

        var kept = {};

        if (typeof body.error === 'string' && body.error !== '') {
            kept.error = body.error;
        }

        // ⚠️ THE FLAG IS TAKEN ONLY WHEN IT IS LITERALLY true. `conflict` is
        // what tells a conflict apart from every other 4xx, and reading a
        // truthy string or a 1 as one would dress an ordinary refusal — a 403,
        // a 404 — as something the reader can resolve field by field.
        if (body.conflict === true) {
            kept.conflict = true;
        }

        var applied = namesIn(body.applied);
        var conflicts = conflictsIn(body.conflicts);

        if (applied.length) {
            kept.applied = applied;
        }

        if (conflicts.length) {
            kept.conflicts = conflicts;
        }

        return ownNames(kept).length ? kept : null;
    }

    /**
     * Is this a list, rather than a bag or a scalar?
     *
     * @param {*} thing
     * @returns {boolean}
     */
    function isList(thing) {
        return Object.prototype.toString.call(thing) === '[object Array]';
    }

    /**
     * The field names in a server's `applied` list, and nothing else.
     *
     * @param {*} raw
     * @returns {Array<string>}
     */
    function namesIn(raw) {
        var names = [];

        if (!isList(raw)) {
            return names;
        }

        for (var i = 0; i < raw.length && names.length < MAX_REFUSAL_FIELDS; i++) {
            if (typeof raw[i] === 'string' && raw[i] !== '') {
                names.push(raw[i]);
            }
        }

        return names;
    }

    /**
     * The per-field conflicts in a server's answer, whole or not at all.
     *
     * ⚠️ A ROW WHOSE VALUES ARE NOT SCALARS IS DROPPED, NOT COERCED. The
     * contract is `string|null` on both sides — App\Services\Tasks\EditBase
     * normalises to exactly that — and null MEANS something here: "the field
     * is empty". Turning an object nobody expected into null would put "empty"
     * in front of the reader as the server's value, and a keep-theirs on the
     * strength of it would be a choice made against a lie.
     *
     * @param {*} raw
     * @returns {Array<{field: string, yours: string|null, theirs: string|null}>}
     */
    function conflictsIn(raw) {
        var rows = [];

        if (!isList(raw)) {
            return rows;
        }

        for (var i = 0; i < raw.length && rows.length < MAX_REFUSAL_FIELDS; i++) {
            var one = raw[i];

            if (!isFields(one) || typeof one.field !== 'string' || one.field === '') {
                continue;
            }

            if (!isSaidValue(one.yours) || !isSaidValue(one.theirs)) {
                continue;
            }

            rows.push({
                field: one.field,
                yours: asSaid(one.yours),
                theirs: asSaid(one.theirs)
            });
        }

        return rows;
    }

    /**
     * Is this something a server may have said a field's value was?
     *
     * @param {*} value
     * @returns {boolean}
     */
    function isSaidValue(value) {
        return value === null
            || value === undefined
            || typeof value === 'string'
            || typeof value === 'number'
            || typeof value === 'boolean';
    }

    /**
     * One such value, in the string space the wire uses.
     *
     * @param {*} value
     * @returns {string|null}
     */
    function asSaid(value) {
        if (value === null || value === undefined) {
            return null;
        }

        return typeof value === 'string' ? value : String(value);
    }

    /**
     * How long before this entry may go out again.
     *
     * @param {number} tries How many have already failed.
     * @returns {number} milliseconds
     */
    function backoffFor(tries) {
        var attempts = Number(tries) || 0;

        if (attempts < 1) {
            return 0;
        }

        return Math.min(BACKOFF_CEILING_MS, 1000 * Math.pow(2, attempts - 1));
    }

    /**
     * Is this entry allowed to go out yet?
     *
     * @param {object} entry
     * @param {number} now
     * @returns {boolean}
     */
    function isDue(entry, now) {
        return !entry.nextAt || entry.nextAt <= now;
    }

    /**
     * Bytes a string costs, not UTF-16 code units.
     *
     * ⚠️ THE MISTAKE liveSave.ts DOCUMENTS. `body.length` counts code units, so
     * a note of accented prose passes a character check and fails the byte one.
     *
     * @param {string} text
     * @returns {number}
     */
    function byteLength(text) {
        var value = String(text == null ? '' : text);

        if (typeof TextEncoder === 'function') {
            return new TextEncoder().encode(value).length;
        }

        // No TextEncoder is no modern browser; over-count rather than under.
        return value.length * 3;
    }

    /**
     * A key naming one queued write, stable for every attempt at it.
     *
     * ⚠️ MINTED ONCE, AT CAPTURE, AND NEVER AGAIN. That is the entire contract
     * with App\Http\Middleware\IdempotentWrite: the server recognises a repeat
     * because the key is the same, so a key regenerated per attempt would make
     * every retry a brand new write and the guard would protect nothing.
     *
     * ⚠️ AND IT HAS TO SATISFY THE MIDDLEWARE'S PATTERN,
     * `^[A-Za-z0-9_-]{16,64}$` — which is why the UUID's dashes come out rather
     * than being left in. A key the server rejects is not refused, it is
     * IGNORED, so the failure mode is silent: the write goes through unguarded
     * and nothing anywhere says the protection stopped applying.
     *
     * @param {object} g A window, or anything carrying a crypto.
     * @param {number} seq
     * @returns {string} 32 hex characters
     */
    function newKey(g, seq) {
        var crypto = g && g.crypto;

        if (crypto && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID().split('-').join('');
        }

        if (crypto && typeof crypto.getRandomValues === 'function') {
            var bytes = new Uint8Array(16);
            crypto.getRandomValues(bytes);

            return Array.prototype.map.call(bytes, function (byte) {
                return (byte + 0x100).toString(16).slice(1);
            }).join('');
        }

        // ⚠️ THE FLOOR, AND IT IS WEAKER ON PURPOSE RATHER THAN ABSENT. No
        // crypto means an old browser, and the alternative to a time-and-random
        // key is NO key — which turns the guard off for that reader entirely.
        // Two of these colliding needs the same millisecond, the same counter
        // and the same Math.random draw.
        var stamp = Date.now().toString(16);
        var noise = Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);

        return (stamp + String(seq) + noise + '0000000000000000').slice(0, 32);
    }

    /**
     * Only the headers a replay needs, and never a credential.
     *
     * ⚠️ X-CSRF-TOKEN IS DROPPED HERE. It is attached fresh on the way out by
     * csrf-setup.js, and the copy taken at enqueue time is the one guaranteed
     * to be stale by the time it is used. X-Socket-ID is dropped for the same
     * shape of reason: it names a WebSocket connection that will not exist when
     * this goes out, and TaskLiveBroadcaster would exclude a connection nobody
     * is listening on — which is the reader's own screen missing the update.
     *
     * @param {object|Headers|Array} raw
     * @returns {object}
     */
    function safeHeaders(raw) {
        var kept = {};
        var banned = {
            'x-csrf-token': 1, 'x-xsrf-token': 1, 'x-socket-id': 1, 'cookie': 1, 'authorization': 1,
            // ⚠️ THE OUTBOX OWNS THIS ONE. A caller that set its own is talking
            // about the attempt that just failed; the entry's key is minted
            // here and attached at send, and two of them would be a header
            // XHR joins into "a, b" and the server's pattern then rejects.
            'x-idempotency-key': 1
        };

        eachHeader(raw, function (name, value) {
            if (!banned[String(name).toLowerCase()]) {
                kept[name] = value;
            }
        });

        return kept;
    }

    /**
     * One header's value, out of any of the three shapes fetch accepts.
     *
     * @param {object|Headers|Array} raw
     * @param {string} name
     * @returns {string} '' when absent
     */
    function readHeader(raw, name) {
        // The request-hook shim: a bag that can only answer "is it there".
        if (raw && typeof raw.has === 'function' && typeof raw.forEach !== 'function') {
            return raw.has(name) ? '1' : '';
        }

        var wanted = String(name).toLowerCase();
        var found = '';

        eachHeader(raw, function (key, value) {
            if (String(key).toLowerCase() === wanted && found === '') {
                found = String(value);
            }
        });

        return found;
    }

    /**
     * Walk headers in any of the three shapes fetch accepts.
     *
     * @param {object|Headers|Array} raw
     * @param {Function} visit
     * @returns {void}
     */
    function eachHeader(raw, visit) {
        if (!raw) {
            return;
        }

        if (typeof raw.forEach === 'function' && typeof raw.get === 'function') {
            raw.forEach(function (value, name) { visit(name, value); });   // Headers
            return;
        }

        if (Object.prototype.toString.call(raw) === '[object Array]') {
            for (var i = 0; i < raw.length; i++) {
                if (raw[i] && raw[i].length === 2) {
                    visit(raw[i][0], raw[i][1]);
                }
            }
            return;
        }

        for (var key in raw) {
            if (Object.prototype.hasOwnProperty.call(raw, key)) {
                visit(key, raw[key]);
            }
        }
    }

    /**
     * Can this request be held at all, whatever the allowlist says?
     *
     * ⚠️ A NON-STRING BODY IS A HARD NO, AND THE REASON HAS CHANGED. It used to
     * be the store's: localStorage has one currency and a Blob put through it
     * arrives as the twelve characters `[object Blob]`. The store would take it
     * now — the IndexedDB floor holds anything the structured clone algorithm
     * accepts — so what refuses it here is THIS FILE'S JSON ENVELOPE, which is
     * one string under one key precisely so that a queue means the same thing
     * on whichever floor it is standing on and can be migrated between them as
     * a copy. Lifting this is Phase 8, and the shape it wants is an attachment
     * body under a key of its own rather than a bigger envelope.
     *
     * ⚠️ AND A ReadableStream WOULD STILL BE REFUSED AFTERWARDS, for a reason
     * no store can mend: the failed attempt has already consumed it, so
     * queueing one saves an empty request that would land as a write with no
     * payload.
     *
     * @param {*} body
     * @returns {string} '' when queueable, otherwise why not
     */
    function refuseBody(body) {
        if (body === undefined || body === null || body === '') {
            return '';
        }
        if (typeof body !== 'string') {
            return 'not-a-string';
        }
        if (byteLength(body) > MAX_BODY_BYTES) {
            return 'too-large';
        }

        return '';
    }

    // --- coalescing ---

    /**
     * Everything after the host, which is the whole of what a write addresses.
     *
     * ⚠️ THE QUERY STRING IS KEPT HERE AND IS DROPPED BY pathOf(), AND THE TWO
     * ARE ANSWERING DIFFERENT QUESTIONS. A RULE is about an endpoint, so
     * `?from=board` must not have to be spelled out in a pattern nobody
     * controls. A COLLAPSE throws one of two writes away, so anything that
     * could possibly make them different acts has to count — and a parameter a
     * caller bothered to send is exactly that. The fragment is dropped in both,
     * because it is never sent to a server at all.
     *
     * @param {string} url Absolute or relative.
     * @returns {string}
     */
    function targetOf(url) {
        var text = String(url || '');
        var scheme = text.indexOf('://');

        if (scheme !== -1) {
            var afterHost = text.indexOf('/', scheme + 3);
            text = afterHost === -1 ? '/' : text.slice(afterHost);
        }

        var hash = text.indexOf('#');

        return hash === -1 ? text : text.slice(0, hash);
    }

    /**
     * Is this a bag of fields, rather than a list or a scalar?
     *
     * @param {*} thing
     * @returns {boolean}
     */
    function isFields(thing) {
        return !!thing
            && typeof thing === 'object'
            && Object.prototype.toString.call(thing) !== '[object Array]';
    }

    /**
     * The fields a stored body carries, or null where the question cannot be put.
     *
     * ⚠️ NULL IS A REFUSAL, NOT AN EMPTY ANSWER, AND EVERY CALLER MUST READ IT
     * AS ONE. A body that is absent, empty, not JSON, or JSON that turns out to
     * be an array or a bare string is a body this file can say nothing about —
     * and "do they carry the same fields" is the entire test, so being unable
     * to ask it has to mean the two writes stay two rather than collapsing on
     * the strength of a comparison nobody made. The two endpoints on this
     * product's own allowlist that send no body land here, on purpose.
     *
     * @param {*} body A stored entry's body.
     * @returns {object|null}
     */
    function fieldsOf(body) {
        if (typeof body !== 'string' || body === '') {
            return null;
        }

        try {
            var parsed = JSON.parse(body);

            return isFields(parsed) ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * The own property names of a bag, in no particular order.
     *
     * @param {object} thing
     * @returns {Array<string>}
     */
    function ownNames(thing) {
        var names = [];

        for (var name in thing) {
            if (Object.prototype.hasOwnProperty.call(thing, name)) {
                names.push(name);
            }
        }

        return names;
    }

    /**
     * Do two bags name exactly the same keys?
     *
     * @param {object} a
     * @param {object} b
     * @returns {boolean}
     */
    function sameNames(a, b) {
        var left = ownNames(a);

        if (left.length !== ownNames(b).length) {
            return false;
        }

        for (var i = 0; i < left.length; i++) {
            if (!Object.prototype.hasOwnProperty.call(b, left[i])) {
                return false;
            }
        }

        return true;
    }

    /**
     * Headers as one lower-cased bag, so two of them can be compared.
     *
     * @param {object} headers
     * @returns {object}
     */
    function lowerNames(headers) {
        var kept = {};

        eachHeader(headers, function (name, value) {
            kept[String(name).toLowerCase()] = String(value);
        });

        return kept;
    }

    /**
     * Do two stored header bags say the same thing?
     *
     * ⚠️ HEADERS COUNT TOWARDS SAMENESS BECAUSE A HEADER CAN BE THE ACT. This
     * product's own allowlist proves it: `/spaces/{id}/items` is posted to
     * by five composers and a rule admits only the ones that set
     * `X-Offline-Queue`, so one header is the difference between a write that
     * may be held and one that may not. This file cannot know what any of them
     * mean, and two requests that differ in one are not obviously two attempts
     * at the same thing. The same caller sends the same headers, so requiring
     * it costs the ordinary case nothing.
     *
     * @param {object} a
     * @param {object} b
     * @returns {boolean}
     */
    function sameHeaders(a, b) {
        var left = lowerNames(a);
        var right = lowerNames(b);

        if (!sameNames(left, right)) {
            return false;
        }

        for (var name in left) {
            if (Object.prototype.hasOwnProperty.call(left, name) && left[name] !== right[name]) {
                return false;
            }
        }

        return true;
    }

    /**
     * The `base` map a survivor must carry: the earliest value known per field.
     *
     * ⚠️ MERGED PER FIELD RATHER THAN TAKEN WHOLESALE. The earlier entry's base
     * is the one that names what the reader last SAW, and it wins wherever it
     * says anything — but a field the earlier one did not mention has no
     * earlier value to prefer, and dropping the later entry's base for it would
     * turn a checked write into an unchecked one.
     *
     * @param {*} was The earlier entry's base map.
     * @param {*} now The later entry's base map.
     * @returns {object|null} null where either is not a bag of fields.
     */
    function rebase(was, now) {
        if (!isFields(was) || !isFields(now)) {
            return null;
        }

        var merged = {};
        var name;

        for (name in now) {
            if (Object.prototype.hasOwnProperty.call(now, name)) {
                merged[name] = now[name];
            }
        }

        for (name in was) {
            if (Object.prototype.hasOwnProperty.call(was, name)) {
                merged[name] = was[name];
            }
        }

        return merged;
    }

    /**
     * The one entry two queued writes become, or null when they stay two.
     *
     * ⚠️ THE RULE HAS TO SAY SO, AND THAT IS NOT CEREMONY — IT IS THE
     * DIFFERENCE BETWEEN COALESCING AND DELETING SOMEBODY'S WORK. Two writes
     * with the same method, the same target and the same set of fields are two
     * attempts at ONE act only where the target names a thing that already
     * exists. Post the same field set twice to a COLLECTION — which is exactly
     * what `/spaces/{id}/items` is, and it is on this product's allowlist
     * today — and that is two tasks, not one task typed twice: collapsing them
     * silently deletes a row the reader made and watched appear. Nothing in a
     * method and a path tells a collection from a resource. The allowlist is
     * where a human has already argued what an endpoint MEANS, so that is the
     * only honest place for the answer, and the default is no.
     *
     * ⚠️ THE SURVIVOR IS THE LATER ENTRY WHOLE, AND ABOVE ALL ITS OWN
     * IDEMPOTENCY KEY. A key names one ATTEMPT. Let a survivor inherit the
     * dropped entry's key, and if that earlier attempt had in fact reached the
     * server before its reply died on the way back,
     * App\Http\Middleware\IdempotentWrite answers the replay out of the FIRST
     * attempt's stored response — so the reader's later edit is discarded while
     * being reported to them as saved, which is the one outcome this whole file
     * exists to prevent. `id`, `at`, `tries`, `nextAt` and the headers go the
     * same way for the same reason: they describe the attempt that is actually
     * going to be made.
     *
     * ⚠️ THE SAME FIELDS MEANS THE SAME SET OF NAMES, EXACTLY, NEVER A SUBSET.
     * `{title}` does not collapse into a later `{title, due_date}`. The
     * tempting looser rule — the later carries everything the earlier did, so
     * nothing can be lost — needs to know that the extra field is ADDITIVE
     * rather than modal, and this file does not know what a field means: an
     * endpoint is perfectly free to read `{title, mode}` as a different act
     * from `{title}`. Exact equality is the only comparison that needs no such
     * knowledge, and it is what keeps the `base` clause below honest as well,
     * since a body carrying a base and a body carrying none are already two
     * different sets and never meet here.
     *
     * ⚠️ AND THE SURVIVOR'S `base` IS THE EARLIER ENTRY'S. Phase 4's edits
     * carry `base`, a field-to-last-seen-value map the server compares before
     * it writes. The later entry's base was written against a value that never
     * reached the server — the earlier entry is still sitting in this queue,
     * unsent — so sending it would have the server compare against a value only
     * this browser ever held: it would refuse an edit nobody conflicted with,
     * or accept one that quietly overwrote somebody else's. The earlier entry's
     * base is the one that names what the reader actually last saw.
     *
     * @param {object} earlier The entry already in the queue.
     * @param {object} later The entry arriving now.
     * @returns {object|null} the entry to keep in the earlier one's place
     */
    function collapse(earlier, later) {
        if (!earlier || !later || !earlier.collapse || !later.collapse) {
            return null;
        }

        if (String(earlier.method).toUpperCase() !== String(later.method).toUpperCase()) {
            return null;
        }

        if (targetOf(earlier.url) !== targetOf(later.url)) {
            return null;
        }

        if (!sameHeaders(earlier.headers, later.headers)) {
            return null;
        }

        var was = fieldsOf(earlier.body);
        var now = fieldsOf(later.body);

        if (!was || !now || !sameNames(was, now)) {
            return null;
        }

        if (!Object.prototype.hasOwnProperty.call(now, 'base')) {
            return later;
        }

        var merged = rebase(was.base, now.base);

        if (!merged) {
            return null;
        }

        var body = JSON.stringify(copyWith(now, { base: merged }));

        // A rebased body is a hair larger than the one that passed refuseBody()
        // on the way in. Staying two entries is always available and always
        // correct; a body over the cap is not.
        if (byteLength(body) > MAX_BODY_BYTES) {
            return null;
        }

        return copyWith(later, { body: body });
    }

    // --- the store ---

    /**
     * offline-store.js, however this file happened to be loaded.
     *
     * ⚠️ A SCRIPT TAG IN THE BROWSER AND A require() IN NODE, AND NEITHER IS A
     * BUILD STEP. tasks/layouts/admin.blade.php loads offline-store.js
     * immediately before this file, so `SentientOfflineStore` is on the window
     * by the time install() runs. The Node suite loads this file through
     * CommonJS, where the IIFE's `global` is module.exports and there is no
     * window to look at, so the module is required by path instead — which is
     * also why the browser branch is tried FIRST: `require` must never be the
     * answer on a page.
     *
     * @param {object} [g] A window to look on before anything else.
     * @returns {object|null} the port module, or null where there is none
     */
    function ports(g) {
        if (g && g.SentientOfflineStore) {
            return g.SentientOfflineStore;
        }

        if (global && global.SentientOfflineStore) {
            return global.SentientOfflineStore;
        }

        if (typeof window !== 'undefined' && window.SentientOfflineStore) {
            return window.SentientOfflineStore;
        }

        if (typeof require === 'function') {
            try {
                return require('./offline-store.js');
            } catch (e) {
                return null;
            }
        }

        return null;
    }

    /**
     * The port to keep a queue in, out of whatever the caller handed over.
     *
     * ⚠️ A Storage-SHAPED ARGUMENT IS WRAPPED RATHER THAN REFUSED, because a
     * thing with getItem/setItem/removeItem IS the port's localStorage floor
     * and there is nothing to be gained by making every caller say so. What a
     * caller must not read into the wrapping is a guarantee: a fake Storage
     * comes back `atomic: false`, exactly like the real one, so a test that
     * proved an atomic claim against it would have proved it against the one
     * floor that never ships.
     *
     * @param {object} thing A port, or a Storage, or nothing.
     * @returns {object} a port
     */
    function asPort(thing) {
        if (thing && typeof thing.get === 'function' && typeof thing.update === 'function') {
            return thing;
        }

        var floors = ports();

        if (!floors) {
            throw new Error('offline-outbox: offline-store.js is not loaded');
        }

        // `null` rather than `undefined`: local(undefined) means "this window's
        // own localStorage", and a caller who passed nothing meant nothing.
        return floors.local(thing || null);
    }

    /**
     * A port that does not exist yet, usable as though it did.
     *
     * ⚠️ THIS IS WHAT KEEPS install() SYNCHRONOUS, AND install() HAS TO BE.
     * best() probes IndexedDB and so cannot answer before the page has moved
     * on, while web/offline/offline.ts reads `window.SentientOutboxInstance` at
     * script-load time and would find nothing. So the outbox is built over a
     * port that queues every call behind one promise and replays them in the
     * order they were made.
     *
     * ⚠️ IN ORDER, BUT NOT AS ONE OPERATION. Two calls made before the port
     * settles resolve in the order they were registered, because that is what
     * `.then` on one promise does. What they are NOT is atomic with respect to
     * each other — which is the whole reason every read-modify-write in this
     * file is a single `update()` rather than a get() followed by a set().
     *
     * ⚠️ AND `name`, `atomic` AND `durable` ARE null UNTIL IT SETTLES. They are
     * facts about a floor nobody has chosen yet. A caller that branched on them
     * at construction time would branch on "we do not know".
     *
     * @param {Promise<object>} promise The port, eventually.
     * @returns {object} a port
     */
    function eventualPort(promise) {
        var port = {
            name: null,
            atomic: null,
            durable: null
        };

        var ready = promise.then(function (chosen) {
            port.name = chosen.name;
            port.atomic = !!chosen.atomic;
            port.durable = !!chosen.durable;

            return chosen;
        });

        // best() answers with memory() rather than failing, so this cannot
        // reject in practice — and a page that raised an unhandled rejection
        // because nobody happened to have called the store yet would be a very
        // silly way to find out otherwise.
        ready['catch'](function () {});

        /**
         * One of the port's methods, deferred.
         *
         * @param {string} method
         * @returns {Function}
         */
        function once(method) {
            return function (a, b) {
                return ready.then(function (chosen) {
                    return chosen[method](a, b);
                });
            };
        }

        port.available = once('available');
        port.get = once('get');
        port.set = once('set');
        port.remove = once('remove');
        port.update = once('update');

        return port;
    }

    /**
     * The rows a stored queue holds, whatever state the store was left in.
     *
     * ⚠️ UNPARSEABLE IS EMPTY, NOT A THROW. A queue nobody can parse is a queue
     * nobody can act on; answering with none lets the next write replace it,
     * where throwing would leave every drain from here to the end of the
     * session failing on the same bad string.
     *
     * @param {*} stored What the port handed back.
     * @returns {Array<object>}
     */
    function decodeQueue(stored) {
        if (stored === null || stored === undefined || stored === '') {
            return [];
        }

        // A floor that holds structures natively could one day be given the
        // array itself. Reading it beats silently answering "empty".
        if (Object.prototype.toString.call(stored) === '[object Array]') {
            return stored;
        }

        try {
            var rows = JSON.parse(String(stored));

            return Object.prototype.toString.call(rows) === '[object Array]' ? rows : [];
        } catch (e) {
            return [];
        }
    }

    /**
     * The lease a store is holding, or none.
     *
     * @param {*} stored
     * @returns {object|null}
     */
    function decodeLease(stored) {
        if (!stored) {
            return null;
        }

        if (typeof stored === 'object') {
            return stored;
        }

        try {
            var lease = JSON.parse(String(stored));

            return (lease && typeof lease === 'object') ? lease : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * The queue, over offline-store.js's port, for one owner.
     *
     * ⚠️ THE OWNER IS PART OF THE KEY, AND THAT IS A CORRECTNESS RULE RATHER
     * THAN TIDINESS. A browser store is per ORIGIN, not per session: a queue
     * written by one admin is still sitting there when the next one signs in on
     * the same browser, and an unnamespaced key would hand their unsent writes
     * to somebody else to replay under their name. The server re-checks access
     * on every one, so an invisible task is a 404 — but a task BOTH may see
     * would have been completed by the wrong person, and `completed_by` would
     * say so forever.
     *
     * ⚠️ EVERY METHOD HERE RETURNS A PROMISE AND NONE OF THEM REJECTS. A store
     * that refuses answers `false` or an empty queue, because the one caller
     * above is about to tell somebody their work is safe and needs a value it
     * can branch on rather than a rejection it has to remember to catch on
     * every path.
     *
     * @param {object} backing A port from offline-store.js, or a Storage to
     *                         wrap as its localStorage floor.
     * @param {Function} [now]
     * @param {string|number} [owner] The admin the queue belongs to.
     * @returns {object}
     */
    function makeStore(backing, now, owner) {
        var port = asPort(backing);

        now = now || function () { return Date.now(); };

        var suffix = (owner === undefined || owner === null || owner === '') ? '' : '.' + String(owner);
        var queueKey = QUEUE_KEY + suffix;
        var leaseKey = LEASE_KEY + suffix;

        /**
         * Nothing, for a `.then` that exists only to swallow.
         *
         * @returns {void}
         */
        function noop() {}

        /**
         * @returns {boolean} false
         */
        function no() {
            return false;
        }

        return {
            key: queueKey,
            leaseKey: leaseKey,

            /**
             * Which floor this queue is actually standing on.
             *
             * ⚠️ NULLS UNTIL THE PORT HAS SETTLED, and that is not a bug to
             * paper over: before best() answers there is no floor to describe.
             *
             * @returns {object} {name, atomic, durable}
             */
            floor: function () {
                return { name: port.name, atomic: port.atomic, durable: port.durable };
            },

            /**
             * @returns {Promise<Array<object>>} never a rejection
             */
            all: function () {
                return port.get(queueKey).then(decodeQueue, function () {
                    return [];
                });
            },

            /**
             * @param {Array<object>} rows
             * @returns {Promise<boolean>} whether it landed
             */
            replace: function (rows) {
                // ⚠️ AN EMPTY QUEUE IS AN ABSENT KEY. The port reads `null` as
                // absence and writes it as a removal, so `[]` and "never
                // written" are one state rather than two that behave alike
                // until somebody counts keys.
                return port.set(queueKey, rows.length ? JSON.stringify(rows) : null)
                    .then(function () { return true; }, no);
            },

            /**
             * Append one entry, without reading the queue first.
             *
             * ⚠️ ONE `update()`, NOT all() THEN replace(). Between those two
             * the drain can settle an entry and write a shorter queue, and the
             * append would then put the sent entry back. The port's update()
             * is what makes the read and the write one operation — inside a
             * turn of the event loop on the synchronous floors, inside a
             * transaction on IndexedDB. It is also why the collapse below
             * happens HERE rather than in create(): deciding what to replace
             * out of a queue read a moment earlier is deciding against a queue
             * that may already have moved.
             *
             * ⚠️ AND IT MAY REPLACE THE ENTRY AT THE BACK, WHICH IS NEITHER THE
             * ONE IN FLIGHT NOR ONE WITH ANYTHING BETWEEN THEM.
             *
             * The HEAD is excluded because the head is what a drain sends:
             * sendOne() is only ever called with `rows[0]` and settle() only
             * ever shifts `rows[0]`, so the entry in flight is always the first
             * one. That is the only knowledge available, and it has to be
             * enough — `draining` is a variable in one page's memory while the
             * queue is shared by every tab on the origin, so it cannot answer
             * for a drain running next door. Take the head away mid-send and
             * settle() finds a stranger at the front, declines to shift it, and
             * stops: a write that did go out is then recorded nowhere.
             *
             * It is also what makes the survivor's fresh `tries` and `nextAt`
             * lose nothing. Only `rows[0]` is ever retried and entries only
             * ever leave from the front, so an entry this can reach has never
             * been tried, has no backoff, and carries no count the pill shows.
             *
             * The BACK is the only other candidate because collapsing across an
             * intervening entry needs that entry to commute with the one being
             * dropped, and this file cannot know whether it does. The product's
             * own allowlist proves that too: complete, reopen, complete on one
             * task is three entries under two paths, and dropping the first
             * complete leaves the server a reopen in an order nobody meant.
             * Adjacent entries have nothing between them to reorder.
             *
             * @param {object} entry
             * @returns {Promise<boolean>} whether it landed
             */
            add: function (entry) {
                var accepted = false;

                return port.update(queueKey, function (stored) {
                    var rows = decodeQueue(stored);
                    var last = rows.length - 1;
                    var survivor = last > 0 ? collapse(rows[last], entry) : null;

                    if (survivor) {
                        rows[last] = survivor;
                    } else {
                        rows.push(entry);
                    }

                    var encoded = JSON.stringify(rows);

                    if (byteLength(encoded) > MAX_QUEUE_BYTES) {
                        accepted = false;

                        // The queue exactly as it was: a refusal must not also
                        // be an edit.
                        return stored;
                    }

                    accepted = true;

                    return encoded;
                }).then(function () { return accepted; }, no);
            },

            /**
             * Read the queue, change it, and write it back as one operation.
             *
             * ⚠️ `change` MUST BE SYNCHRONOUS AND MUST RETURN AN ARRAY. The
             * port refuses a mutate that returns a thenable, because an
             * IndexedDB transaction is inactive by the time an awaited value
             * arrives; and anything that is not an array here leaves the queue
             * untouched rather than being read as "empty it", which is the
             * shape a forgotten `return` takes.
             *
             * ⚠️ AND `change` MUST NOT HAVE SIDE EFFECTS THE CALLER CANNOT TAKE
             * BACK. It runs once, but the write after it can still fail — a
             * quota refusal aborts an IndexedDB transaction whose writes had
             * already reported success — so anything the caller wants to
             * remember belongs after the promise resolves, not inside here.
             *
             * @param {Function} change Given the rows; returns the rows to keep.
             * @returns {Promise<boolean>} whether the change landed
             */
            mutate: function (change) {
                return port.update(queueKey, function (stored) {
                    var next = change(decodeQueue(stored));

                    if (Object.prototype.toString.call(next) !== '[object Array]') {
                        return stored;
                    }

                    return next.length ? JSON.stringify(next) : null;
                }).then(function () { return true; }, no);
            },

            /**
             * Claim the right to drain, for a while.
             *
             * ⚠️ A LEASE, NOT A LOCK, AND ON WHICH FLOOR DECIDES HOW MUCH OF
             * THAT IS STILL TRUE. The read-modify-write is one `update()`, so
             * on IndexedDB two tabs cannot both decide they won: the second
             * one's read happens after the first one's write. On localStorage
             * and in memory the gap is exactly the one this file has always
             * documented — `getItem` and `setItem` are two operations and
             * another document may write between them — and what it removes
             * there is the ordinary case, a background tab and a foreground one
             * both draining a queue of twenty, rather than the race. The
             * remaining window is one duplicate POST of an endpoint the
             * allowlist has already required to be safe to repeat.
             *
             * ⚠️ AND IT IS WORTH KEEPING EVEN WHERE THE FLOOR IS ATOMIC,
             * because `until` is the only thing that expires. A tab that
             * claimed and then died holds nothing a transaction can release.
             *
             * @param {string} holder
             * @returns {Promise<boolean>}
             */
            claim: function (holder) {
                var won = false;
                var at = now();

                return port.update(leaseKey, function (stored) {
                    var lease = decodeLease(stored);

                    if (lease && lease.holder !== holder && Number(lease.until) > at) {
                        won = false;

                        return stored;
                    }

                    won = true;

                    return JSON.stringify({ holder: holder, until: at + LEASE_MS });
                }).then(function () { return won; }, no);
            },

            /**
             * Let go of the lease, if it is yours to let go of.
             *
             * @param {string} holder
             * @returns {Promise<void>} never a rejection
             */
            release: function (holder) {
                return port.update(leaseKey, function (stored) {
                    var lease = decodeLease(stored);

                    if (lease && lease.holder !== holder) {
                        return stored;
                    }

                    // null is absence: the port removes the key.
                    return null;
                }).then(noop, noop);
            }
        };
    }

    /**
     * A shallow copy of an entry with some fields replaced.
     *
     * @param {object} entry
     * @param {object} changes
     * @returns {object}
     */
    function copyWith(entry, changes) {
        var copy = {};
        var name;

        for (name in entry) {
            if (Object.prototype.hasOwnProperty.call(entry, name)) {
                copy[name] = entry[name];
            }
        }

        for (name in changes) {
            if (Object.prototype.hasOwnProperty.call(changes, name)) {
                copy[name] = changes[name];
            }
        }

        return copy;
    }

    /**
     * The stored headers plus this entry's key, without mutating them.
     *
     * @param {object} headers
     * @param {string} [key]
     * @returns {object}
     */
    function withKey(headers, key) {
        var merged = {};

        for (var name in headers) {
            if (Object.prototype.hasOwnProperty.call(headers, name)) {
                merged[name] = headers[name];
            }
        }

        if (key) {
            merged['X-Idempotency-Key'] = key;
        }

        return merged;
    }

    /**
     * Read the reason out of a refusal, and out of nothing else.
     *
     * ⚠️ ONLY ON A REFUSAL, AND THAT IS A COST DECISION RATHER THAN TIDINESS.
     * A body kept for every settled entry is a body kept for the ordinary case
     * — the queue draining twenty ticks on a train pulling into a station —
     * and every one of them would be held in a list that only ever grows,
     * beside a queue living in a storage this whole product shares. A 2xx has
     * nothing to say that the entry leaving the queue does not already say, and
     * a retry's answer is about an attempt that is going to be made again.
     *
     * ⚠️ AND DEFENSIVELY, BECAUSE NOTHING HERE IS PROMISED THE SHAPE IT WANTS.
     * A response may carry no `text` at all (every fake in the test suite is
     * `{status: n}`), `text()` may throw where the body was already consumed,
     * and it may reject where the connection died between the headers and the
     * last byte. All three are the same answer: the entry is buried with its
     * status and no detail.
     *
     * @param {object} response Whatever the transport handed back.
     * @param {number} status
     * @returns {Promise<object|null>} never a rejection
     */
    function refusalFrom(response, status) {
        if (classify(status) !== 'drop' || !response || typeof response.text !== 'function') {
            return Promise.resolve(null);
        }

        var reading;

        try {
            reading = response.text();
        } catch (e) {
            return Promise.resolve(null);
        }

        return Promise.resolve(reading).then(function (text) {
            try {
                return refusalOf(text);
            } catch (e) {
                return null;
            }
        }, function () {
            return null;
        });
    }

    // --- the outbox ---

    /**
     * Build an outbox over a store and a transport.
     *
     * Everything stateful lives here so a test can hand it a fake store, a fake
     * fetch and a fake clock, and so install() below is only wiring.
     *
     * @param {object} options {store, fetch, now, onChange, holder}
     * @returns {object}
     */
    function create(options) {
        var store = options.store;
        var send = options.fetch;
        var now = options.now || function () { return Date.now(); };
        var announce = options.onChange || function () {};
        var holder = options.holder || 'outbox';
        var owner = options.owner === undefined ? '' : String(options.owner);
        var mintKey = options.newKey || function (n) { return newKey(options.crypto || global, n); };

        var rules = [];
        var seq = 0;
        var parked = false;      // the session lapsed; nothing goes out until it is back
        var draining = false;    // one drain at a time within this document
        var dead = [];           // entries the server refused, kept for the reader

        /**
         * Tell the page what the queue looks like now.
         *
         * ⚠️ IT COUNTS THE QUEUE RATHER THAN REMEMBERING IT, AND SO IT IS A
         * PROMISE. A count held in a variable beside an asynchronous store is a
         * count that disagrees with the store the first time two tabs are open,
         * and the reader would be told a number nobody can act on. Every caller
         * here therefore waits for the announcement before resolving, which is
         * what lets a test assert on the last event straight after an await.
         *
         * @returns {Promise<void>}
         */
        function changed() {
            return store.all().then(function (rows) {
                announce({
                    pending: rows.length,
                    parked: parked,
                    dead: dead.slice()
                });
            });
        }

        /**
         * The rule that would hold this failed request, if the store takes it.
         *
         * ⚠️ PURE, SYNCHRONOUS, AND SEPARATE FROM capture() ON PURPOSE. Whether
         * a write is one we may hold is a question about the allowlist and the
         * body and nothing else; whether the STORE took it cannot be answered
         * without waiting. install() needs the first answer without the second
         * — see the failure hook there for what a promise would cost.
         *
         * @param {object} fail The onNetworkError context.
         * @returns {object|null} the rule that matched, or null
         */
        function heldRule(fail) {
            if (!fail || !fail.sameOrigin || !fail.mutating) {
                return null;
            }

            var init = fail.init || {};
            var rule = ruleFor(rules, fail.method, fail.url, init.headers);

            if (!rule) {
                return null;
            }

            if (refuseBody(init.body)) {
                return null;
            }

            return rule;
        }

        return {
            /**
             * Declare endpoints whose writes may be held and replayed.
             *
             * ⚠️ `collapse` IS A SECOND ARGUMENT, NOT A CONVENIENCE. A rule
             * that sets it is saying that two writes to one target carrying one
             * set of fields are two attempts at the same act — true of an edit
             * to a row that exists, false of a POST to a collection, where it
             * would delete a thing the reader made. See collapse().
             *
             * @param {Array<{method: string, pattern: RegExp, label?: string,
             *                header?: string, collapse?: boolean}>} added
             * @returns {void}
             */
            allow: function (added) {
                for (var i = 0; i < added.length; i++) {
                    rules.push(added[i]);
                }
            },

            rules: function () { return rules.slice(); },

            /**
             * Name an outgoing write, before anyone knows whether it arrives.
             *
             * ⚠️ ON THE WAY OUT, NOT ON FAILURE, and that ordering is the whole
             * point. `fetch` rejects identically for a request that never left
             * and for one the server ANSWERED whose reply died on the way back;
             * only the second is a write already done. A key attached at
             * failure time cannot cover the request that failed — it names the
             * replay alone — so the server would execute it twice and nothing
             * anywhere would say so.
             *
             * ⚠️ AND ONLY WHAT THE ALLOWLIST NAMES. Every stamp is a row in
             * request_idempotency for seven days; a blanket one would file
             * every write in the application against a guard only two endpoints
             * can use.
             *
             * @param {object} request The onRequest context.
             * @returns {void}
             */
            stamp: function (request) {
                if (!request || !request.sameOrigin || !request.mutating) {
                    return;
                }
                // ⚠️ THE HEADER-GATED RULES CANNOT BE ANSWERED HERE, because a
                // request hook is handed `hasHeader` rather than the bag. So a
                // rule that wants one is asked through that.
                if (!ruleFor(rules, request.method, request.url, {
                    has: function (name) { return request.hasHeader(name); }
                })) {
                    return;
                }
                // A caller that set its own is answering for itself.
                if (request.hasHeader('X-Idempotency-Key')) {
                    return;
                }

                request.setHeader('X-Idempotency-Key', mintKey(++seq));
            },
            /**
             * How much is waiting.
             *
             * @returns {Promise<number>}
             */
            pending: function () {
                return store.all().then(function (rows) { return rows.length; });
            },

            /**
             * Which floor the queue is on. Nulls until the port has settled.
             *
             * @returns {object} {name, atomic, durable}
             */
            floor: function () {
                return typeof store.floor === 'function'
                    ? store.floor()
                    : { name: null, atomic: null, durable: null };
            },

            dead: function () { return dead.slice(); },
            isParked: function () { return parked; },

            /**
             * Would this failed write be held, if the store takes it?
             *
             * ⚠️ SYNCHRONOUS, AND THE ONE PART OF capture() THAT STAYS SO. It
             * is the allowlist question and nothing else — no store is touched
             * — which is what lets the transport's failure hook decide whether
             * to answer for a request at all without first waiting on a
             * database.
             *
             * @param {object} fail The onNetworkError context.
             * @returns {boolean}
             */
            holds: function (fail) {
                return !!heldRule(fail);
            },

            /**
             * Hold a write that never left, if it is one we may hold.
             *
             * ⚠️ IT ANSWERS WITH A PROMISE AND ALWAYS WITH A PROMISE, including
             * for a request that was never a candidate. A method that returned
             * `null` sometimes and a thenable the rest of the time is the exact
             * shape a caller gets wrong — `if (box.capture(fail))` is true for
             * a promise of null — and the caller here is a transport hook whose
             * mistake is a write silently thrown away. holds() is where a
             * synchronous answer lives.
             *
             * ⚠️ AND WHAT IT ANSWERS WITH IS THE ENTRY IT ASKED TO STORE. Where
             * that entry collapsed into the one at the back of the queue it IS
             * what the queue now holds, with the single exception of a body
             * carrying a `base` map — the stored survivor's base is the earlier
             * entry's, and this answer's is its own. Nothing reads a captured
             * entry's body (install() reads it for truth and nothing else), and
             * the queue is where the truth about a queued write lives.
             *
             * @param {object} fail The onNetworkError context.
             * @returns {Promise<object|null>} what was queued, or null
             */
            capture: function (fail) {
                // ⚠️ A PARKED OUTBOX STILL CAPTURES. Parked means the session
                // lapsed, which is a reason not to SEND — holding the work is
                // the entire point, and refusing it while the reader is being
                // asked to sign in would throw away the writes made in the
                // seconds either side of that.
                var rule = heldRule(fail);

                if (!rule) {
                    return Promise.resolve(null);
                }

                var init = fail.init || {};

                var entry = {
                    id: holder + '-' + now() + '-' + (++seq),
                    // ⚠️ STAMPED AS WELL AS NAMESPACED. The key is what keeps
                    // one admin's queue out of another's; this is what lets a
                    // drain SAY it checked, and what an adopted legacy entry is
                    // visibly missing.
                    owner: owner,
                    // ⚠️ THE KEY THE REQUEST ALREADY WENT OUT WITH, where there
                    // is one. stamp() below puts a key on every allowlisted
                    // write BEFORE it is sent, and reusing it here is what
                    // closes the gap a freshly minted key would leave open: a
                    // request that REACHED the server and whose reply died on
                    // the way back rejects exactly like one that never left, so
                    // a replay under a new name would be a second execution of
                    // work already done. Minting is the fallback for an entry
                    // whose request somehow carried none.
                    idempotencyKey: readHeader(init.headers, 'X-Idempotency-Key') || mintKey(seq),
                    method: String(fail.method).toUpperCase(),
                    url: fail.url,
                    headers: safeHeaders(init.headers),
                    body: init.body === undefined || init.body === null ? null : String(init.body),
                    label: rule.label || '',
                    // ⚠️ THE RULE'S ANSWER, COPIED ONTO THE ENTRY RATHER THAN
                    // LOOKED UP WHEN IT MATTERS. A queue outlives the page that
                    // wrote it, and the allowlist a later page loads is not
                    // necessarily the one that admitted this entry — so the
                    // permission travels with the write it was given for. An
                    // entry queued before this flag existed simply has none,
                    // and collapse() reads that as the no it is.
                    collapse: !!rule.collapse,
                    at: now(),
                    tries: 0,
                    nextAt: 0
                };

                // ⚠️ A STORE THAT REFUSED IS A WRITE THAT IS NOT SAFE. Answering
                // null makes install()'s hook put the caller back where it was
                // — failing, with the error fetch produced — and the caller
                // shows its own "could not save", which is the truth. Answering
                // with a success we could not persist is the one outcome worse
                // than failing.
                //
                // ⚠️ AND THE ANNOUNCEMENT IS AWAITED RATHER THAN FIRED OFF, so
                // that a caller holding the resolved entry is holding a page
                // that has already been told about it.
                return store.add(entry).then(function (landed) {
                    if (!landed) {
                        return null;
                    }

                    return changed().then(function () { return entry; });
                });
            },

            /**
             * Send what is held, oldest first, stopping at the first that cannot go.
             *
             * @returns {Promise<object>} {sent, kept, dropped, parked}
             */
            drain: function () {
                var self = this;
                var report = { sent: 0, kept: 0, dropped: 0, parked: false };

                if (draining || parked) {
                    report.parked = parked;

                    return Promise.resolve(report);
                }

                // ⚠️ BEFORE THE FIRST await, AND THAT MOVE IS THE WHOLE OF WHAT
                // KEEPS ONE DRAIN AT A TIME. This flag used to be set after the
                // queue had been read and the lease claimed, which was safe
                // while both of those were return values. Reading the queue is
                // a promise now, so two calls landing in the same tick — the
                // `online` event and install()'s own opening drain are exactly
                // that pair — would both find `draining` false, both claim the
                // lease under the same holder name, and both send the head.
                draining = true;

                /**
                 * Give the flag back, whatever happened.
                 *
                 * @returns {object} the report
                 */
                function stopHere() {
                    draining = false;

                    return report;
                }

                /**
                 * Give the flag AND the lease back, and tell the page.
                 *
                 * @returns {Promise<void>}
                 */
                function letGo() {
                    draining = false;

                    return store.release(holder).then(function () { return changed(); });
                }

                function step() {
                    return store.all().then(function (rows) {
                        if (!rows.length) {
                            return undefined;
                        }

                        var entry = rows[0];

                        if (!isDue(entry, now())) {
                            report.kept = rows.length;

                            return undefined;
                        }

                        return sendOne(entry);
                    });
                }

                /**
                 * One attempt at one entry, and what its answer meant.
                 *
                 * @param {object} entry
                 * @returns {Promise<void>}
                 */
                function sendOne(entry) {
                    return send(entry.url, {
                        method: entry.method,
                        // ⚠️ ATTACHED HERE RATHER THAN STORED IN `headers`, so
                        // every attempt at one entry carries the SAME key —
                        // which is the whole of what makes the server able to
                        // tell a repeat from a new write.
                        //
                        // ⚠️ AND OMITTED WHERE THERE IS NONE. An entry queued
                        // by the version of this file that shipped before keys
                        // existed has no key, and the middleware treats a
                        // missing header as no header: unguarded, exactly as it
                        // was, rather than refused.
                        headers: withKey(entry.headers, entry.idempotencyKey),
                        body: entry.body === null ? undefined : entry.body,
                        // ⚠️ NOT `keepalive`. A replay is not racing a
                        // navigation — it happens because the network came
                        // back, with the document already settled — and the
                        // flag would impose a 64KB body cap for nothing.
                        credentials: 'same-origin'
                    }).then(function (response) {
                        var status = response ? response.status : 0;

                        // ⚠️ THE BODY IS READ BEFORE THE ENTRY IS SETTLED, AND
                        // ONLY WHERE THE STATUS SAYS IT WILL BE THROWN AWAY.
                        // settle() is what buries the entry, and a record
                        // buried without the reason it was refused cannot be
                        // given one afterwards — `dead` is announced the
                        // instant the write lands.
                        return refusalFrom(response, status).then(function (refusal) {
                            return self.settle(entry, status, report, refusal);
                        });
                    }, function () {
                        // Still nothing. Not an error — the reason this exists.
                        return self.settle(entry, 0, report);
                    }).then(function (carryOn) {
                        return carryOn ? step() : undefined;
                    });
                }

                // ⚠️ THE QUEUE IS READ BEFORE THE LEASE IS CLAIMED, AND THE
                // ORDER MATTERS ONLY FOR THE EMPTY CASE. Claiming first would
                // have every page load in the product take and release a lease
                // it had no use for, which on a shared browser is a tab
                // blocking another tab's real drain for the length of a round
                // trip to the store.
                return store.all().then(function (rows) {
                    if (!rows.length) {
                        return stopHere();
                    }

                    return store.claim(holder).then(function (won) {
                        if (!won) {
                            return stopHere();
                        }

                        return step().then(function () {
                            return letGo().then(function () { return report; });
                        }, function (e) {
                            return letGo().then(function () { throw e; });
                        });
                    });
                });
            },

            /**
             * Apply one replay's answer to the entry that produced it.
             *
             * ⚠️ THE READ AND THE WRITE ARE ONE `mutate()`, WHICH IS WHAT AN
             * ENQUEUE ARRIVING MID-DRAIN NOW WALKS INTO RATHER THAN THROUGH.
             * This used to read the queue, decide, and write it back, which was
             * indivisible only because both halves were return values. With a
             * store that answers in promises, a capture() landing between them
             * would write a queue still holding the entry this call had just
             * sent — and the next drain would send it again.
             *
             * ⚠️ AND NOTHING IS RECORDED UNTIL THE WRITE HAS LANDED. `dead` and
             * the report are filled in after the promise resolves, not inside
             * the mutate: a quota refusal aborts an IndexedDB transaction whose
             * writes had already reported success, and a reader told a change
             * was dropped whose entry is still in the queue would watch it be
             * sent afterwards.
             *
             * ⚠️ AND `refusal` IS THE ONLY THING HERE THE READER CAN ACT ON.
             * It is the projected body of an answer the server has DECIDED —
             * see refusalFrom() — and it is what turns "a change was dropped"
             * into "this field, this value of yours, this value of theirs".
             * Absent on every other path, and absent on this one whenever the
             * answer was not JSON this file could make sense of: an exhausted
             * entry never had a decision to carry, and a refusal nobody could
             * parse is still a refusal.
             *
             * @param {object} entry
             * @param {number} status
             * @param {object} report
             * @param {object} [refusal] What a refusing answer said, projected.
             * @returns {Promise<boolean>} whether the drain may continue
             */
            settle: function (entry, status, report, refusal) {
                var verdict = classify(status);

                if (verdict === 'auth') {
                    // ⚠️ THE WHOLE QUEUE, NOT THIS ENTRY. Every other entry
                    // carries the same lapsed session and would spend a try
                    // each to learn it. auth-modal.js has already seen this
                    // same response through the same patched transport and is
                    // asking the reader to sign in; resume() is what the
                    // sentient:auth-restored that follows calls.
                    parked = true;
                    report.parked = true;

                    return store.all().then(function (rows) {
                        report.kept = rows.length;

                        return false;
                    });
                }

                var buried = null;   // what to tell the reader was refused
                var sent = 0;
                var dropped = 0;
                var kept = 0;
                var mine = false;

                return store.mutate(function (rows) {
                    // ⚠️ THE HEAD IS CHECKED, NOT ASSUMED, AND THE LEASE IS WHY
                    // THAT IS NOT PARANOIA. Two tabs that both believed they
                    // held a non-atomic lease can both be here for the same
                    // entry; a blind shift() by the second one would then throw
                    // away the entry BEHIND it, which was never sent at all.
                    // discard() emptying the queue mid-flight lands here too.
                    if (!rows.length || rows[0].id !== entry.id) {
                        return rows;
                    }

                    mine = true;

                    if (verdict === 'done') {
                        rows.shift();
                        sent = 1;

                        return rows;
                    }

                    if (verdict === 'drop') {
                        buried = {
                            entry: rows.shift(),
                            status: status,
                            reason: 'refused',
                            // Always present, and null where the server said
                            // nothing usable: a tray that had to tell "no
                            // detail" from "not this kind of record" by the
                            // absence of a key would get it wrong the first
                            // time an exhausted entry went past.
                            refusal: refusal || null
                        };
                        dropped = 1;

                        return rows;
                    }

                    // ⚠️ A COPY WITH TWO FIELDS OVERRIDDEN, NOT A HAND-LISTED
                    // REBUILD. This used to name every field it wanted to keep,
                    // which silently dropped any field added to an entry
                    // afterwards — and the first one added was the idempotency
                    // key, so a retry went out WITHOUT it. That is the only
                    // moment the key exists for: the guard was present on the
                    // attempt that did not need it and gone from every one that
                    // did.
                    var retried = copyWith(entry, {
                        tries: entry.tries + 1,
                        nextAt: now() + backoffFor(entry.tries + 1)
                    });

                    if (retried.tries >= MAX_TRIES) {
                        // ⚠️ NO `refusal`, AND NOT BECAUSE ONE WAS MISLAID. An
                        // exhausted entry's last answer was a 5xx, a 429 or no
                        // answer at all — a server that never decided anything
                        // about it — so there is no per-field verdict to show
                        // and the tray must not pretend there is.
                        rows.shift();
                        buried = { entry: retried, status: status, reason: 'exhausted', refusal: null };
                        dropped = 1;

                        return rows;
                    }

                    rows[0] = retried;
                    kept = rows.length;

                    return rows;
                }).then(function (landed) {
                    // ⚠️ A WRITE THAT DID NOT LAND RECORDS NOTHING AND STOPS
                    // THE DRAIN. The queue is exactly as it was, so the entry
                    // is still at the front; carrying on would send it again,
                    // and telling the reader it was refused would be telling
                    // them about an entry they are about to watch go out.
                    if (!landed) {
                        return false;
                    }

                    if (buried) {
                        dead.push(buried);
                    }

                    report.sent += sent;
                    report.dropped += dropped;

                    if (kept) {
                        report.kept = kept;
                    }

                    // ⚠️ A HEAD THAT WAS NOT OURS STOPS THE DRAIN RATHER THAN
                    // CARRYING ON. Somebody else is acting on this queue — the
                    // reader discarding it, or a second tab that raced the
                    // lease — and the entry this call was about is no longer
                    // where it was. Stopping costs one wait; carrying on means
                    // sending whatever happens to be at the front now.
                    if (!mine) {
                        return false;
                    }

                    // ⚠️ AND A DROP DOES NOT STOP IT. A write the server has
                    // decided about must not hold up the ones behind it, which
                    // is what made an early version stick forever on one 422.
                    return verdict !== 'retry' || dropped > 0;
                });
            },

            /**
             * The session is back; the queue may go out again.
             *
             * @returns {Promise<object>}
             */
            resume: function () {
                parked = false;

                return this.drain();
            },

            /**
             * Forget what the server refused, once the reader has been told.
             *
             * ⚠️ ONE ENTRY OR ALL OF THEM, AND THE ARGUMENT IS THE DIFFERENCE.
             * A tray resolves refusals one at a time — a conflict answered,
             * either by re-sending the reader's value or by accepting the
             * server's, is a record with nothing left in it — and clearing the
             * whole list to retire one of them would throw away every refusal
             * the reader has not looked at yet. No argument still means all,
             * because that is what "I have read this list" is, and it is the
             * call every existing caller makes.
             *
             * @param {string} [id] The buried entry's id.
             * @returns {Promise<void>} settled once the page has been told
             */
            clearDead: function (id) {
                if (id === undefined || id === null || id === '') {
                    dead = [];

                    return changed();
                }

                dead = dead.filter(function (buried) {
                    return !buried || !buried.entry || buried.entry.id !== id;
                });

                return changed();
            },

            /**
             * Throw the queue away. The reader's decision, never this file's.
             *
             * @returns {Promise<void>} settled once the queue is gone
             */
            discard: function () {
                dead = [];
                parked = false;

                return store.replace([]).then(function () { return changed(); });
            }
        };
    }

    // --- browser wiring ---

    /**
     * The answer a caller gets for a write that was held.
     *
     * ⚠️ 202, NOT 200. `response.ok` is true for both — which is what lets an
     * unmodified caller carry on — but a caller that WANTS to know says so by
     * reading the status or the `queued` flag, and 202 Accepted is the one
     * status that means exactly this: taken, not yet acted on.
     *
     * @param {object} g window
     * @returns {object} a Response, or the smallest thing shaped like one
     */
    function queuedResponse(g) {
        var payload = '{"success":true,"queued":true}';

        if (typeof g.Response === 'function') {
            return new g.Response(payload, {
                status: 202,
                headers: { 'Content-Type': 'application/json' }
            });
        }

        return {
            ok: true,
            status: 202,
            queued: true,
            json: function () { return Promise.resolve({ success: true, queued: true }); },
            text: function () { return Promise.resolve(payload); }
        };
    }

    /**
     * Which admin this page belongs to.
     *
     * ⚠️ THE META TAG layouts/admin.blade.php ALREADY RENDERS, rather than a
     * new global. `<meta name="current-admin-id">` is `Auth::id() ?? 0` — the
     * zero is the guest case and is deliberately falsy here.
     *
     * @param {object} g window
     * @returns {string} '' when nobody is signed in
     */
    function ownerOf(g) {
        var doc = g && g.document;
        var meta = doc && doc.querySelector ? doc.querySelector('meta[name="current-admin-id"]') : null;
        var id = meta ? String(meta.getAttribute('content') || '').trim() : '';

        return (!id || id === '0') ? '' : id;
    }

    /**
     * Will this browser still have what we write after the tab closes?
     *
     * ⚠️ A WRITE, NOT A PROPERTY READ, AND THAT IS THE WHOLE POINT. Safari in
     * private mode hands out a `localStorage` object that answers every read
     * and THROWS on `setItem`; a browser with site data blocked does the same.
     * Reading the property only proves somebody left an object there.
     *
     * ⚠️ AND THE PROBE KEY IS REMOVED WHETHER OR NOT THE WRITE WORKED, because
     * a quota refusal can land on the removal instead and leaving a stray key
     * behind is how a probe becomes a leak.
     *
     * @param {object} storage
     * @returns {boolean}
     */
    function persists(storage) {
        if (!storage) {
            return false;
        }

        var key = QUEUE_KEY + '.persists';

        try {
            storage.setItem(key, '1');

            return storage.getItem(key) === '1';
        } catch (e) {
            return false;
        } finally {
            try {
                storage.removeItem(key);
            } catch (e2) {
                // Nothing to do, and nothing worth failing the page over.
            }
        }
    }

    /**
     * Move a queue written before queues had owners into this admin's.
     *
     * ⚠️ THIS EXISTS BECAUSE THE UNNAMESPACED VERSION REACHED PRODUCTION. It
     * was live for under a day and only ever held completes and reopens, but
     * "under a day" is long enough for somebody's train journey, and deleting
     * the key would throw away work they were told was safe.
     *
     * ⚠️ AND ADOPTION IS THE LESSER OF TWO WRONGS, NOT A SAFE OPERATION. On a
     * browser two people share, the entries may be the other admin's, and this
     * hands them over to be replayed under this one's name. What bounds it: the
     * server re-checks access on every replay, so a task the adopter cannot see
     * is a 404 and is dropped; the window is the hours between one deploy and
     * the next; and the alternative is deleting somebody's unsent work without
     * telling them. Delete this function once no instance can still be holding
     * a v1 key — it is dated, not permanent.
     *
     * @param {object} storage
     * @param {string} owner
     * @returns {void}
     */
    function adoptLegacyQueue(storage, owner) {
        try {
            var legacy = storage.getItem(QUEUE_KEY);

            if (!legacy) {
                return;
            }

            // Never over the top of a queue this admin already has: theirs is
            // the one that is certainly theirs, and the orphan's entries would
            // be spliced into an order nobody chose.
            if (!storage.getItem(QUEUE_KEY + '.' + owner)) {
                storage.setItem(QUEUE_KEY + '.' + owner, legacy);
            }

            storage.removeItem(QUEUE_KEY);
            storage.removeItem(LEASE_KEY);
        } catch (e) { /* a store that refuses leaves the legacy key alone */ }
    }

    /**
     * Wire an outbox to this window's transport, network events and session.
     *
     * @param {object} g window
     * @returns {object|null} the outbox, or null where it cannot run
     */
    function install(g) {
        g = g || global;

        if (g.SentientOutboxInstance) {
            return g.SentientOutboxInstance;
        }

        var transport = g.SentientTransport;

        // ⚠️ NO INTERCEPTOR IS NOT AN ERROR. transport-interceptor.js is loaded
        // by the CSRF partial, which a page can legitimately not have; without
        // it there is nothing to hook and every write fails as it always did.
        if (!transport || typeof transport.onNetworkError !== 'function') {
            return null;
        }

        var floors = ports(g);

        // ⚠️ NO PORT IS NOT AN ERROR EITHER, AND FOR THE SAME SHAPE OF REASON.
        // offline-store.js is a plain script tag loaded immediately before this
        // one; a page that has this file without it is a page whose layout is
        // wrong, not a browser that cannot cope, and it fails the way a page
        // with no interceptor does — silently, back to the behaviour every
        // write had before any of this existed.
        if (!floors) {
            return null;
        }

        var owner = ownerOf(g);

        // ⚠️ NO SIGNED-IN ADMIN, NO QUEUE. Every endpoint any module can put on
        // an allowlist sits behind `auth`, so a page with nobody on it has
        // nothing to hold — and a queue with no owner is the unnamespaced key
        // this file spent a paragraph explaining it must not write.
        if (!owner) {
            return null;
        }

        var storage = null;

        try {
            // ⚠️ READ, NOT PROBED. What used to happen here was a write to
            // localStorage that decided whether this file ran at all: a browser
            // that refused to persist got no outbox. best() answers that
            // question properly now, over three floors rather than one, so all
            // this is for is the legacy adoption below — which is about a key
            // that can only ever be IN localStorage. A browser that throws on
            // the property has no such key, and adoptLegacyQueue() swallows the
            // null on its own.
            storage = g.localStorage;
        } catch (e) {
            storage = null;
        }

        // ⚠️ AND IT IS PROBED AFTER ALL, BECAUSE A QUEUE THAT DIES WITH THE TAB
        // IS A LIE THIS FILE MAY NOT TELL. best() never fails: a browser that
        // will not persist gets memory(), a queue in a JavaScript object. That
        // is not free. web/offline/offline.ts's pill tells the reader their change is
        // "saved on this device", and the entire argument of this file is that
        // a write which LOOKS saved and is not is worse than one that plainly
        // failed — a reader told that closes the laptop on it.
        //
        // So a browser that cannot persist is treated exactly as it always was:
        // no outbox, and every write fails the moment the network does, which
        // is honest and is what every caller already handles. The probe is
        // synchronous because install() is, and it is enough on its own — the
        // floors below localStorage are memory() and nothing, while the floor
        // above it, IndexedDB, is durable whenever it opens at all.
        //
        // Reinstating memory() is a real gain for a tab that stays open, and it
        // belongs with a pill that can say so rather than ahead of one. Phase 9
        // of dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md owns that
        // wording, and store.floor() already reports `durable` for it to read.
        if (!persists(storage)) {
            return null;
        }

        // ⚠️ FIRST, AND SYNCHRONOUSLY, AND IT IS NOT THE SAME MIGRATION AS THE
        // ONE BELOW. This one folds a queue written under the BARE `v1` key —
        // by the version of this file that shipped before queues had owners —
        // into this admin's owner-suffixed key. It has to run before anything
        // reads the queue, and before the move off localStorage, because what
        // it produces is an owner-suffixed key and that is the only kind of key
        // the move below knows how to name.
        adoptLegacyQueue(storage, owner);

        var queueKey = QUEUE_KEY + '.' + owner;
        var leaseKey = LEASE_KEY + '.' + owner;

        // ⚠️ THE MOVE OFF localStorage IS NAMED HERE AND CAN BE NAMED NOWHERE
        // EARLIER, BECAUSE THE KEYS CARRY THE OWNER AND THE OWNER IS A META TAG
        // ON THE PAGE. There is no `sentient.outbox.v1` to drain — that key was
        // retired by adoptLegacyQueue() above — so a migration written against
        // it would move nothing and quietly leave every real queue behind. This
        // is the first moment in the lifecycle where both halves of the name
        // exist: after ownerOf() has answered, after the `!owner` refusal, and
        // after the adoption has finished producing the very key being moved.
        //
        // ⚠️ AND IT IS CHAINED ONTO best() RATHER THAN RUN BESIDE IT, so the
        // port the outbox is built over does not become usable until the move
        // has been attempted. No read anywhere below can see a half-moved
        // queue: the first one waits for this.
        //
        // ⚠️ THE LEASE IS MOVED WITH THE QUEUE. It is worth at most thirty
        // seconds, so nothing is lost by leaving it — but a lease left in
        // localStorage is a key nobody will ever read again, and moving both is
        // what makes "this owner's outbox state" one thing rather than two on
        // different floors.
        //
        // ⚠️ ONLY INTO A DURABLE FLOOR, AND NEVER INTO localStorage ITSELF.
        // migrate() copies and then DELETES the source, so a move into memory()
        // would take a queue that survives the tab and put it somewhere that
        // does not — the exact loss this whole file exists to prevent. And a
        // move from localStorage to localStorage is every key colliding with
        // itself, which is harmless and pointless.
        var chosen = floors.best({ global: g }).then(function (port) {
            if (port.name === 'local' || !port.durable) {
                return port;
            }

            return floors.migrate(floors.local(undefined, g), port, [queueKey, leaseKey])
                .then(function () { return port; });
        });

        var outbox = create({
            store: makeStore(eventualPort(chosen), null, owner),
            owner: owner,
            fetch: function (url, init) { return g.fetch(url, init); },
            holder: 'tab-' + Math.random().toString(36).slice(2),
            onChange: function (state) {
                if (g.document && typeof g.CustomEvent === 'function') {
                    g.document.dispatchEvent(new g.CustomEvent(CHANGED_EVENT, { detail: state }));
                }
            }
        });

        // ⚠️ THE STAMP GOES ON EVERY ALLOWLISTED WRITE, ONLINE OR NOT. See
        // outbox.stamp() — a key attached only when a request fails names the
        // replay and not the request, which leaves the one case with teeth
        // unprotected.
        transport.onRequest(g, function (request) { outbox.stamp(request); });

        transport.onNetworkError(g, function (fail) {
            // ⚠️ TWO QUESTIONS, AND ONLY THE SECOND OF THEM IS A PROMISE.
            // Whether this write is one the allowlist permits is pure and is
            // answered here and now; whether the STORE took it cannot be
            // answered without waiting. Asking them in that order is what keeps
            // the interceptor's contract intact — firstAnswer() takes the first
            // hook that returns anything at all, and a promise is something, so
            // a hook that answered with one for EVERY failed request would win
            // every one of them and no failure hook registered after this could
            // ever run again.
            if (!outbox.holds(fail)) {
                return undefined;
            }

            return outbox.capture(fail).then(function (entry) {
                if (entry) {
                    return queuedResponse(g);
                }

                // ⚠️ REJECTED WITH THE ORIGINAL ERROR, NOT RESOLVED WITH
                // NOTHING. By the time the store answers, the interceptor has
                // already taken this promise as its substitute and will not
                // rethrow on its own — so a store that refused has to put the
                // caller back where it would have been without any of this:
                // failing, with the error `fetch` actually produced.
                throw fail.error || new Error('offline-outbox: the queue refused this write');
            }, function () {
                throw fail.error || new Error('offline-outbox: the queue refused this write');
            });
        });

        if (typeof g.addEventListener === 'function') {
            // ⚠️ `online` IS OPTIMISTIC AND THAT IS FINE. The event fires for a
            // network interface coming up, not for the server being reachable,
            // so a drain it triggers may find nothing has changed — which costs
            // one request and a backoff. The alternative, polling, costs one
            // request per interval forever.
            g.addEventListener('online', function () { outbox.drain(); });
        }

        if (g.document && typeof g.document.addEventListener === 'function') {
            g.document.addEventListener(AUTH_RESTORED_EVENT, function () { outbox.resume(); });
        }

        g.SentientOutboxInstance = outbox;

        // A queue survives the tab that made it. Somebody who closed a laptop
        // mid-edit and opened it somewhere with signal gets their work sent by
        // the first page they load, without having to find the one they left.
        //
        // ⚠️ drain() ALONE, WHERE THIS USED TO ASK pending() FIRST. Both reads
        // are the same read, and drain() already answers an empty queue by
        // doing nothing at all — without claiming the lease, which is the part
        // that matters on a browser with several Tasks tabs open. Asking twice
        // would only widen the window between the count and the act.
        outbox.drain();

        return outbox;
    }

    var api = {
        newKey: newKey,
        readHeader: readHeader,
        copyWith: copyWith,
        withKey: withKey,
        ownerOf: ownerOf,
        adoptLegacyQueue: adoptLegacyQueue,
        ruleFor: ruleFor,
        refusalOf: refusalOf,
        pathOf: pathOf,
        targetOf: targetOf,
        fieldsOf: fieldsOf,
        collapse: collapse,
        classify: classify,
        backoffFor: backoffFor,
        isDue: isDue,
        byteLength: byteLength,
        safeHeaders: safeHeaders,
        refuseBody: refuseBody,
        makeStore: makeStore,
        create: create,
        install: install,
        CHANGED_EVENT: CHANGED_EVENT,
        MAX_TRIES: MAX_TRIES
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;      // test / CommonJS context — no install
    } else {
        global.SentientOutbox = api;
        install(global);
    }
})(typeof window !== 'undefined' ? window : this);

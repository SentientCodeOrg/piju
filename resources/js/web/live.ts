// @ts-nocheck

export {};

/**
 * Somebody else's work, appearing on your screen.
 *
 * ⚠️ IT ASKS THE SERVER, IT DOES NOT PATCH. The message that arrives says only
 * that a space moved — see App\Events\TaskSpaceChanged for why it carries
 * nothing else — so the answer to it is a fetch of the page the reader is
 * already on, over their own session, and a swap of the one element the view
 * lives in. What comes back is exactly what pressing reload would have given
 * them, which is the only rendering path this file can be sure agrees with the
 * server's idea of what they may see.
 *
 * ⚠️ AND IT SWAPS INSIDE THE ROOT, never the root itself. Every script in the
 * product binds to `#tasks-board`, `#tasks-list`, `.tasks-calendar` or the shell
 * above them and resolves its target at event time with `closest()` — replacing
 * one of those elements would take all of their listeners with it. The
 * calendar's swap was calendar-span.js's own, because the pile of undated work
 * below the grid was part of the same answer and lived outside it —
 * calendar-span.js left the vanilla layer in round 3, and no Blade view
 * renders `.tasks-calendar` any more; refresh()'s own calendar branch was
 * unreached rather than delegated, and this file's dead-code sweep (phase 8
 * round 6, 2026-09-18) deleted it.
 *
 * ⚠️ AND A PAGE WITH NO ROOT AT ALL STILL LISTENS — BUT NOT UNTIL IT HAS TO.
 * Home and search draw their rows in markup no shared refresh path can
 * rebuild, so nothing is swapped there; the open DRAWER on those pages repaints
 * itself from the same message, which is the half of live editing that matters
 * when two people are looking at one task. The vanilla drawer was once the
 * only consumer worth opening a channel for on such a page, so those screens
 * subscribed when it first opened rather than at load; a React screen that
 * has adopted `viewRefresh.ts`'s fallback ladder (TasksViewRefresh.adopt()) —
 * view-refresh.js before round 3 ported it — is the same kind of "something
 * here wants this now" and opens the same way —
 * see start(), and the cap in channelsFor() for what either would otherwise
 * pay.
 *
 * ⚠️ AND NOT WHILE THE READER IS DOING SOMETHING. A board that reorders itself
 * under a held card, or empties the box somebody is typing a task name into, is
 * worse than one that is thirty seconds stale. Every reason to wait is in
 * busy(), and a deferred refresh is retried rather than dropped.
 *
 * ⚠️ NOTHING HERE OWNS THE SOCKET. resources/js/pages/partials-reverb-config.js
 * builds the one Echo instance for the whole application, from
 * window.reverbConfig, and publishes it as `window.echo` — this file waits for
 * it and subscribes. Two Echo instances would be two WebSocket connections and
 * two sets of channel authorisations per page. (Sentient OS built it in
 * admin-header.js, which these comments used to name and which never came
 * across; the two seams are the same.)
 *
 * ⚠️ AND YOUR OWN CHANGE IS DROPPED BY THE SERVER, not here. Every write this
 * page makes carries an `X-Socket-ID` header (see stampSocketOnWrites) and
 * TaskLiveBroadcaster sends with `toOthers()`, so the one CONNECTION that made
 * the change is excluded. This file used to compare the message's actor with
 * the page's admin id instead, which meant the same person's second tab — the
 * screen most likely to be watching — was the one screen that never updated.
 *
 * ⚠️ AND A READER MAY ASK FOR THE SWAP TO WAIT FOR THEM. `TASKS_LIVE.hold`
 * turns every arriving message into a count and a quiet marker instead of a
 * refresh — same subscription, same messages, same fetch when it finally
 * happens. What changes is WHO decides when the board moves.
 *
 * ⚠️ HELD GATES THE VIEW SWAP AND NOTHING ELSE. announce() still fires on every
 * message, so an open DRAWER still repaints — and that is deliberate rather
 * than an oversight. The complaint this answers is a board rearranging itself
 * under somebody reading it; a task the reader deliberately opened showing the
 * truth about itself is not that, and a panel that went stale while the reader
 * watched two people edit it would be the worse failure.
 *
 * The pure half hangs off window.TasksLive for the Node tests.
 */
(function (window, document) {
    'use strict';

    // The product's own strings, published by resources/js/lang/store.js when
    // the layout's locale entry runs. ⚠️ NO ENGLISH FALLBACK: a key with no
    // translation comes back AS THE KEY, exactly as `__()` answers on the
    // server. The layer this replaces took a fallback, so a string that resolved
    // to nothing produced a plausible English sentence and looked like a working
    // feature -- which is what it had been doing for every string, on every
    // page, in every locale, because `window.t` was defined nowhere here.
    var t = typeof PijuT === 'function' ? PijuT : function (key) { return key; };

    /**
     * How long to wait after a message before asking the server.
     *
     * ⚠️ LONG ENOUGH TO COLLECT A BURST. One person dragging a card across a
     * board is one message, but two people working at once are two, and a
     * fetch per message is a fetch per keystroke of somebody else's afternoon.
     */
    var SETTLE_MS = 800;

    /** How long to wait before trying again when the reader is mid-gesture. */
    var RETRY_MS = 1500;

    /**
     * How long a burst may hold a refresh off before one happens anyway.
     *
     * ⚠️ WITHOUT A CEILING A DEBOUNCE CAN STARVE. Every message restarts the
     * settle timer, so two colleagues working the same space faster than
     * SETTLE_MS apart — which one drag each already is — would keep pushing the
     * refresh into a future that never arrives, and the reader would sit on the
     * markup they loaded with for as long as the other two kept working.
     */
    var CEILING_MS = 5000;

    /**
     * The channels a page should listen on.
     *
     * ⚠️ DEDUPED AND CAPPED. Each subscription is its own POST to the channel
     * authorisation endpoint, and a reader who belongs to sixty spaces would
     * open a page with sixty of them in flight. The cap is a limit on that, not
     * a permission: the ones past it simply do not update live, which is what
     * every screen did before this file existed.
     *
     * ⚠️ AND WHAT IT LEFT OUT COMES BACK WITH IT. A silent cap reads as a bug:
     * forty spaces update and the forty-first does not, with nothing anywhere
     * to say which. The count is what the console line is built from — a pair
     * rather than a property hung on the array, because an array with an extra
     * key on it is a shape every caller and every assertion has to know about.
     *
     * @param {Array<number>} spaceIds
     * @param {number} [cap]
     * @returns {{names: Array<string>, dropped: number}}
     */
    function channelsFor(spaceIds, cap) {
        var seen = {};
        var names = [];
        var dropped = 0;
        var limit = typeof cap === 'number' ? cap : 40;

        for (var i = 0; i < (spaceIds || []).length; i++) {
            var id = Number(spaceIds[i]);

            if (!isFinite(id) || id <= 0 || seen[id]) {
                continue;
            }

            seen[id] = true;

            if (names.length >= limit) {
                dropped++;

                continue;
            }

            names.push('task-space.' + id);
        }

        return { names: names, dropped: dropped };
    }

    /**
     * The channels this page joined, by space id.
     *
     * ⚠️ KEPT SO A WHISPER CAN GO BACK OUT. Echo hands a channel object per
     * `private()` call and whispering needs one; asking Echo again for the same
     * name is cheap but would hide the fact that only a JOINED channel can
     * carry one.
     *
     * @type {Object<string, object>}
     */
    var joined = {};

    /**
     * The two whispers this product sends. `client-` is added by Echo.
     *
     * ⚠️ EDITING IS ITS OWN EVENT, NOT A FIELD ON `typing`: a client that
     * predates it drops fields it does not know and would show a description
     * edit as comment typing, but it never listens for `editing` at all.
     */
    var TYPING = 'typing';
    var EDITING = 'editing';

    /**
     * Dispatched on `document` when the reader presses the held-updates
     * marker's Apply button — see applyHeld().
     *
     * ⚠️ WHY THIS EXISTS AT ALL. The marker is a plain DOM node this file
     * builds and appends straight to `document.body` (paintMarker()), so it
     * already renders and already works on a React page exactly as it does
     * on a Blade one — nothing about it is Blade-specific. What a React
     * screen cannot do is see the Apply BUTTON get pressed the way this
     * file's own applyHeld() does, because that press is wired with a plain
     * `addEventListener('click', applyHeld)` inside this closure. This event
     * is the other half of that: applyHeld() still does everything it always
     * did (drop the marker, schedule the Blade swap), and ALSO says so on
     * `document`, the one channel a React consumer has into this file.
     *
     * ⚠️ A BLADE PAGE HAS NOTHING LISTENING FOR IT, so nothing there changes.
     */
    var HELD_APPLIED_EVENT = 'tasks:live-applied';

    /**
     * The space a channel name is about.
     *
     * @param {string} name As channelsFor() builds it: `task-space.{id}`.
     * @returns {number}
     */
    function spaceIdOf(name) {
        return Number(String(name).split('.').pop()) || 0;
    }

    /**
     * Tell the other browsers on a space's channel that somebody is typing.
     *
     * ⚠️ NOTHING REACHES THE SERVER. That is the whole point: a keystroke is a
     * fact about the next few seconds, and turning it into a request would be a
     * POST every couple of seconds per typist for a line of text that expires.
     * Reverb passes a `client-*` event straight to the channel's other
     * subscribers — the people already checked by
     * routes/channels.php — and stores nothing.
     *
     * ⚠️ IT FAILS SILENTLY BY DESIGN, in three ways that all look the same: no
     * socket, a channel this page never joined, or a Reverb whose
     * `accept_client_events_from` is off. None of them is worth a word to somebody
     * mid-sentence, and none of them costs anything but the notice.
     *
     * ⚠️ NUMBERS ONLY. Whatever goes in here arrives on another screen as
     * untrusted input — see the listener above — so this must never carry text.
     *
     * @param {number} spaceId
     * @param {{task_id: number, by: number}} payload
     * @param {string} [kind] TYPING (the default) or EDITING.
     * @returns {boolean} Whether it was sent at all, for the tests.
     */
    function whisper(spaceId, payload, kind) {
        var channel = joined[Number(spaceId) || 0];

        if (!channel || typeof channel.whisper !== 'function') {
            return false;
        }

        try {
            channel.whisper(kind === EDITING ? EDITING : TYPING, {
                task_id: Number(payload && payload.task_id) || 0,
                by: Number(payload && payload.by) || 0
            });
        } catch (error) {
            return false;
        }

        return true;
    }

    /**
     * What the held-updates marker says.
     *
     * ⚠️ IT COUNTS MESSAGES, NOT ROWS, and the wording is chosen so that is not
     * a lie. One message is one person's unit of work — a drag that renumbered
     * eleven cards is one, a bulk complete of ten tasks is one — so "3 changes"
     * would over-promise on the small side and under-count on the large. The
     * number is honest about being a number of UPDATES.
     *
     * ⚠️ AND IT SAYS "WAITING", which is the sentence the whole feature turns
     * on. A reader who cannot tell whether they are looking at a stale board
     * reloads constantly, which is worse than the live update they turned off.
     *
     * @param {number} count
     * @returns {string}
     */
    function markerText(count) {
        var n = Math.max(0, Math.floor(Number(count) || 0));

        if (n === 1) {
            return t('live_one_waiting');
        }

        return t('live_many_waiting').replace(':count', String(n));
    }



    window.TasksLive = {
        channelsFor: channelsFor,
        whisper: whisper,
        markerText: markerText,
        TYPING: TYPING,
        EDITING: EDITING,
        HELD_APPLIED_EVENT: HELD_APPLIED_EVENT,
        waitFor: waitFor,
        SETTLE_MS: SETTLE_MS,
        RETRY_MS: RETRY_MS,
        CEILING_MS: CEILING_MS
    };

    var declared = window.TASKS_LIVE;

    if (!declared || !declared.spaces || !declared.spaces.length) {
        return;
    }

    /**
     * Where each view keeps its markup, in the order they are looked for.
     *
     * ⚠️ ITS OWN COPY, AND DELIBERATELY SO. `viewRefresh.ts` (view-refresh.js
     * before round 3 ported it) publishes the same list, and reading it from
     * there is what this file used to do — resolved at parse time, with an
     * early return when the object was not there yet.
     * That made a script tag's presence and ORDER the difference between live
     * updates working and this file quietly doing nothing at all, on a page
     * where nothing looked broken. A selector duplicated is a smaller price
     * than a realtime feature that fails silently if somebody adds the live
     * partial to a view without also adding a script above it.
     *
     * ⚠️ ONE SELECTOR, AND IT WAS FOUR. Round 6 measured the other three
     * against what the product actually renders: `.tasks-calendar` and
     * `.tasks-gantt` appear nowhere but in comments describing the Blade views
     * that drew them, and `#tasks-list` nowhere at all — its only near-hit is
     * `testID="plan-with-ai-tasks-list"`, a substring of a different thing.
     * Only `#tasks-board` survives, from `ui/app/mine/MineBoardView.tsx:340`.
     * The three were removed rather than left as "harmless", because a reader
     * checking whether this file still matters would have counted four views
     * and found one.
     */
    var ROOTS = ['#tasks-board'];

    // ⚠️ WHICH VIEW THIS IS, and nothing more: this file needs to know whether
    // the page is a calendar, because a calendar answers a live message
    // differently. Resolved once — the element itself survives every swap,
    // which is the rule the whole product is built on.
    //
    // ⚠️ AND IT MAY BE NULL, WHICH IS NOT A REASON TO STOP. This file used to
    // return here, so a screen that drew tasks in its own markup — Home's
    // three lanes, the search results — got nothing from the socket even with
    // the partial on it: no subscription, and therefore no message for the
    // DRAWER either, which is the one part of those pages that CAN repaint
    // itself. Without a root there is no view to swap and refresh() says so;
    // everything else runs.
    var root = null;

    for (var i = 0; i < ROOTS.length && root === null; i++) {
        root = document.querySelector(ROOTS[i]);
    }

    var timer = null;
    // When the burst that is currently holding the refresh off began.
    var since = 0;

    // ── Held updates. `hold` never changes after load: it is this reader's
    //    stored preference, and a page that started honouring it halfway
    //    through a session would be a board that stopped moving for no reason
    //    the reader could point at.
    var hold = !!declared.hold;
    var waiting = 0;
    var markerTimer = null;
    var marker = null;

    /**
     * Whether the reader is in the middle of something a swap would ruin.
     *
     * ⚠️ FOCUS IS CHECKED ANYWHERE ON THE PAGE, not just inside the root. The
     * drawer, the quick-add modal and the filter bar all sit outside it and all
     * hold text somebody is typing; a swap does not destroy those boxes, but it
     * DOES move the row behind them, and the drawer's own save then reflects
     * into markup that has been replaced.
     *
     * @returns {boolean}
     */
    function busy() {
        if (document.body.classList.contains('tasks-dragging')) {
            return true;
        }

        // ⚠️ AND THE BAR DRAG, WHICH WEARS A DIFFERENT MARK. resources/js/web/drag/engine.ts
        // put `tasks-dragging` on the body, as agenda.js once did before round 3
        // deleted it; calendar-span.js's own gestures — moving a bar, pulling
        // either end — never touched the body and marked the GRID instead, and
        // that file is gone too. A refresh landing in the middle of one
        // replaces the grid under the reader's pointer, wipes the very class
        // that lets the hit-test see past the lane strips, and the release then
        // writes whichever day it happens to land on.
        // React's span engine (`spanDrag.ts`) marks the grid the same way now,
        // under its portable data attribute. The adopted refresh must wait just
        // as the Blade swap did.
        if (document.querySelector('.tasks-calendar.is-span-dragging, .tasks-calendar-item.is-resizing, [data-mine-cal-span-dragging]')) {
            return true;
        }

        var focused = document.activeElement;

        if (focused && focused !== document.body) {
            var tag = (focused.tagName || '').toLowerCase();

            if (tag === 'input' || tag === 'textarea' || tag === 'select') {
                return true;
            }

            if (focused.isContentEditable) {
                return true;
            }
        }

        // An open quick-create card (`QuickCreatePopover`) stays open after each create, possibly with nothing
        // typed and the caret on one of its chips — the case the focus test above misses.
        return !!document.querySelector('[data-mine-agenda-compose]');
    }

    /**
     * Ask for the page again and put the view's own element back on the screen.
     *
     * ⚠️ THE CALENDAR WAS calendar-span.js's JOB. It owned this exact fetch —
     * the drag and the drawer both went through it — and it knew two things
     * this file does not: that the undated pile below the grid had to move
     * with it, and that the day agenda had to reload rather than swap because
     * agenda.js held references into it. Both files left the vanilla layer in
     * round 3, and with them the last Blade view that rendered `.tasks-agenda`
     * or `.tasks-calendar` — the two branches that used to handle them were
     * unreached rather than handed off, and this file's dead-code sweep
     * (phase 8 round 6, 2026-09-18) deleted them.
     *
     * A response that is not this page at all — an expired session answers with
     * the login screen — leaves the view alone. Reloading would throw away
     * whatever the reader had open in order to show them a login form they can
     * reach by clicking anything.
     *
     * @returns {void}
     */
    function refresh() {
        // ⚠️ NO ROOT, NOTHING FOR THIS FILE ITSELF TO SWAP — but a React
        // screen may have adopted `viewRefresh.ts`'s fallback ladder
        // (TasksViewRefresh.adopt()), in which case ITS reask is this page's
        // answer to "somebody else changed something," the same way
        // TasksViewRefresh.refresh()'s own swap is for a Blade one just
        // below. A page with neither a root nor an adopted view — Search,
        // still, today — hears the message for the drawer's sake only,
        // exactly the behaviour every rootless screen has always had.
        //
        // ⚠️ UNGUARDED BY "IS SOMETHING ADOPTED": TasksViewRefresh.refresh()
        // already answers that itself (root, then adopted reask, then a
        // rejection), so asking twice would only be two places that have to
        // agree. A page with nothing adopted gets exactly today's no-op,
        // through the .catch() below instead of this function's own return.
        if (root === null) {
            if (window.TasksViewRefresh && typeof window.TasksViewRefresh.refresh === 'function') {
                window.TasksViewRefresh.refresh().catch(function () {
                    // Nothing to say and nothing to undo — same floor as the
                    // root branch below. Covers both "nothing is adopted"
                    // (today's plain no-op, rejected as "no view root" one
                    // frame later than before) and an adopted reask that
                    // itself failed.
                });
            }

            return;
        }

        // ⚠️ THE DAY AGENDA WAS LEFT ALONE, AND THAT WAS THE WHOLE ANSWER FOR
        // IT — HISTORICALLY. TasksCalendarSpan.redraw() reloaded the page
        // there rather than swapping, because agenda.js resolved its canvas
        // once at load — a fair trade for the reader's OWN edit, and the
        // wrong one entirely for somebody else's: a colleague typing on that
        // space would reload this page out from under an open drawer, again
        // on every change. Both agenda.js and calendar-span.js are gone
        // (round 3), and no Blade view renders `.tasks-agenda` or
        // `.tasks-calendar` any more (`resources/views/app/` is four email
        // templates; checked with a positive control — a `className=` that
        // DOES still fire, `.tasks-calendar-item` in `TimelineHost.tsx`,
        // greps fine, and neither bare class does anywhere in this tree) —
        // so the two branches that used to sit here, and the
        // `window.TasksCalendarSpan` check inside one of them, which nothing
        // publishes either, were deleted in this file's own dead-code sweep,
        // phase 8 round 6 (2026-09-18).
        //
        // ⚠️ `root` IS NOT ALWAYS `null`, THOUGH — CORRECTED HERE, same
        // sweep. This used to claim it was, which stopped being true once
        // `/mine`'s board went React: `MineBoardView.tsx:340` renders `<View
        // id="tasks-board">`, and this file's own entry
        // (`pages/inertia.tsx`) loads on every Inertia document with live
        // spaces (`inertia.blade.php:1008-1012`), `/mine` included. Whether
        // `root` resolves to it is a RACE, not a guarantee: that script tag
        // is deferred and runs after `inertia.tsx`'s own bundle, and
        // microtasks drain between deferred scripts, so React may or may not
        // have painted `#tasks-board` by the time this module's `for` loop
        // (above, module scope) runs.
        //
        // ⚠️ AND THE RACE IS HARMLESS, on both sides of it. If `root`
        // resolves: this function's fall-through below reaches the same
        // `window.TasksViewRefresh.refresh().catch(...)` the `root === null`
        // branch above (`:421`) already calls — one path swaps
        // `#tasks-board` directly and the other lets `TasksViewRefresh` do
        // it, and either redraws the board. If `root` is still `null` when
        // this runs: start() below does not wait passively for
        // `tasks:drawer-open`/`TasksViewRefresh`'s `ADOPTED_EVENT` before
        // subscribing a rootless page — it also asks synchronously whether
        // adoption already happened. That bidirectional handshake is what
        // keeps a late subscribe from being a missed one: whichever of "the
        // event fires" and "the check runs" happens second finds the other
        // already done, and subscribes exactly once either way.

        // ⚠️ THE FETCH AND THE SWAP ARE `viewRefresh.ts`'s (view-refresh.js
        // before round 3 ported it), and the last ask wins there — the same
        // rule calendar-span.js once followed and for the same reason, before
        // it left the vanilla layer too. A deferred refresh and a fresh one
        // can be in flight together, and nothing says the first answers
        // first; the older markup written second leaves the view one change
        // behind until something else moves.
        //
        // ⚠️ AND IT IS SHARED WITH THE READER'S OWN WRITES. A drop into another
        // section asks the server exactly this question and needs exactly this
        // answer, down to which enhancers have to be re-run over the fresh
        // rows — see `viewRefresh.ts`. Two copies of it is how a swap comes to
        // put the branches back on one path and not the other.
        //
        // ⚠️ NEVER A RELOAD HERE, WHICH IS WHY redraw() IS NOT USED. This is
        // somebody ELSE's change arriving: a fetch that fails leaves the reader
        // looking at a screen that is thirty seconds stale, and the next change
        // on that space asks again. Reloading the page out from under an open
        // drawer because a colleague typed something would be far worse than
        // the staleness.
        // ⚠️ ASKED FOR AT MESSAGE TIME, NOT AT LOAD. A page that never loaded
        // view-refresh.js — now `viewRefresh.ts`, and pulled in by every
        // Inertia page's own `inertia.tsx` bundle, so this is a narrower case
        // than it once was — still subscribes, still hears its colleagues and
        // still declines to swap — which is the same "no live redraw" every
        // screen had before that file existed, rather than this whole file
        // switching itself off at parse time over a script it may not need.
        if (!window.TasksViewRefresh || !window.TasksViewRefresh.refresh) {
            return;
        }

        window.TasksViewRefresh.refresh().catch(function () {
            // Nothing to say and nothing to undo: the reader's screen is as it
            // was, and the next change on that space asks again.
        });
    }

    /**
     * How long to wait before the next attempt.
     *
     * ⚠️ THE CEILING IS NOT A NICETY. Restarting the settle timer on every
     * message is a debounce that a steady stream never lets fire, and a steady
     * stream is two people working the same space. `since` marks when the
     * current burst began and is cleared by the refresh that ends it.
     *
     * ⚠️ THE CEILING BOUNDS THE MESSAGES, NOT THE READER — AND CLAMPING BOTH
     * WITH IT SPUN. It used to, and the shape is worth naming: once
     * `since + CEILING_MS` is in the past, `Math.min` returns a negative and
     * the floor of 0 turns every retry into `setTimeout(…, 0)`. A retry that
     * finds the reader still busy asks for another immediately, which is
     * another zero, which is a loop the browser only slows to its 4ms nesting
     * clamp — for as long as focus stays in a field. Deferring is the CORRECT
     * answer there (a board that reorders itself under a held card is worse
     * than a stale one), so the retry keeps its own full interval and only a
     * fresh message is hurried along by the ceiling.
     *
     * ⚠️ AND THE RETRY STILL DOES NOT RESET `since`. A reader who leaves focus
     * in a field is deferred for as long as they stay there; that wait belongs
     * to the same burst, so the next message after it is already past the
     * ceiling and fires as soon as they are done.
     *
     * @param {number} delay
     * @param {boolean} fresh Whether this is a new message rather than a retry
     *        of one already waiting.
     * @param {number} began When the current burst began, or 0 for none.
     * @param {number} now
     * @returns {number}
     */
    function waitFor(delay, fresh, began, now) {
        if (!fresh || began === 0) {
            return delay;
        }

        return Math.max(0, Math.min(delay, began + CEILING_MS - now));
    }

    /**
     * Note that something arrived, without moving anything.
     *
     * ⚠️ DEBOUNCED LIKE THE REFRESH IT REPLACES, and for a second reason on top
     * of the first: the marker is a polite live region, so repainting it once
     * per message would queue one announcement per message for a screen reader
     * — an interruption, from the feature whose entire purpose is to stop one.
     *
     * @returns {void}
     */
    function noteHeld() {
        waiting++;

        if (markerTimer) {
            return;
        }

        markerTimer = window.setTimeout(function () {
            markerTimer = null;
            paintMarker();
        }, SETTLE_MS);
    }

    /**
     * Draw, or update, the quiet thing in the corner.
     *
     * ⚠️ `position: fixed`, WHICH IS THE POINT. A marker that took part in the
     * layout would push the page down the moment it appeared — the exact
     * movement the reader turned live updates off to avoid, delivered by the
     * control that was supposed to stop it.
     *
     * ⚠️ AND IT IS BUILT HERE RATHER THAN IN THE BLADE. Four screens include
     * the live partial and none of them has anywhere obvious to put it; an
     * element that only ever exists while something is waiting belongs to the
     * only file that knows that.
     *
     * @returns {void}
     */
    function paintMarker() {
        if (waiting <= 0) {
            return;
        }

        if (marker === null) {
            marker = document.createElement('div');
            marker.className = 'tasks-live-marker';
            // Polite, so it waits for a pause rather than cutting in. Not
            // `assertive`: nothing here is urgent by construction — the reader
            // asked for it to be able to wait.
            marker.setAttribute('role', 'status');
            marker.setAttribute('aria-live', 'polite');

            var count = document.createElement('span');
            count.className = 'tasks-live-marker-count';
            marker.appendChild(count);

            var apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'nl-btn nl-btn-primary nl-btn-sm';
            apply.textContent = t('live_apply');
            apply.addEventListener('click', applyHeld);
            marker.appendChild(apply);

            document.body.appendChild(marker);
        }

        marker.firstChild.textContent = markerText(waiting);
    }

    /**
     * @returns {void}
     */
    function dropMarker() {
        if (markerTimer) {
            window.clearTimeout(markerTimer);
            markerTimer = null;
        }

        if (marker !== null && marker.parentNode) {
            marker.parentNode.removeChild(marker);
        }

        marker = null;
        waiting = 0;
    }

    /**
     * The reader is ready. Let the board move.
     *
     * ⚠️ THROUGH schedule() AND NOT refresh(), so busy() still applies: press
     * this mid-drag and the swap waits for the card to land rather than pulling
     * the board out from under it. Nought, not SETTLE_MS — the reader has
     * already done the waiting this feature exists for.
     *
     * ⚠️ AND SAID ON `document` TOO, for a React screen that has no marker
     * of its own to press. schedule(0, true) alone is invisible outside this
     * closure — it is a plain function call, not an event — so a consumer
     * that ignored every `tasks:space-changed` while `held` was true (see
     * announce()) would otherwise have no way to learn the reader just ended
     * that wait. A Blade page has nothing listening for HELD_APPLIED_EVENT,
     * so this line changes nothing it can see.
     *
     * @returns {void}
     */
    function applyHeld() {
        dropMarker();
        schedule(0, true);
        document.dispatchEvent(new CustomEvent(HELD_APPLIED_EVENT));
    }

    /**
     * Ask for a refresh, once the messages stop — or once CEILING_MS has passed
     * either way.
     *
     * @param {number} delay
     * @param {boolean} [fresh] Whether this is a new message rather than a
     *        retry of one already waiting.
     * @returns {void}
     */
    function schedule(delay, fresh) {
        var now = Date.now();

        if (fresh && since === 0) {
            since = now;
        }

        if (timer) {
            window.clearTimeout(timer);
        }

        var wait = waitFor(delay, !!fresh, since, now);

        timer = window.setTimeout(function () {
            timer = null;

            if (busy()) {
                schedule(RETRY_MS, false);

                return;
            }

            since = 0;
            refresh();
        }, wait);
    }

    /**
     * @param {object} echo
     * @returns {void}
     */
    function subscribe(echo) {
        var wanted = channelsFor(declared.spaces);

        if (wanted.dropped) {
            console.warn(
                '[Tasks] Live updates cover ' + wanted.names.length + ' of ' +
                (wanted.names.length + wanted.dropped) + ' boards; the rest need a reload.'
            );
        }

        wanted.names.forEach(function (name) {
            // ⚠️ NOTHING IS FILTERED HERE. The one connection that made the
            // change was already excluded server-side by `toOthers()`, so every
            // message that arrives is somebody else's — including this admin's
            // own second tab, which is a different socket and should update.
            var channel = echo.private(name);

            // Held so a whisper can be sent back down the one this file already
            // has — see whisper(). Keyed by SPACE id rather than by channel
            // name, because that is what a caller has in its hand.
            joined[spaceIdOf(name)] = channel;

            channel.listen('.space.changed', function (payload) {
                // ⚠️ ANNOUNCED EITHER WAY. The drawer draws ONE task the reader
                // deliberately opened, and holding its repaint would leave
                // somebody watching a colleague type into a panel that had
                // stopped listening. What the reader asked to hold is the
                // BOARD moving, which is the schedule() below.
                announce(payload);

                if (hold) {
                    noteHeld();

                    return;
                }

                schedule(SETTLE_MS, true);
            });

            // ⚠️ A WHISPER, WHICH IS ANOTHER BROWSER AND NOT THE SERVER. Nobody
            // typing is a change to anything, so this must not schedule a
            // refresh — the whole point of the notice is that the comment has
            // NOT arrived yet — and it must never reach the server either, or
            // it would be a request per few seconds per typist for a line of
            // text that expires.
            //
            // ⚠️ THE PAYLOAD IS UNTRUSTED, unlike every other message this file
            // handles. A `client-*` event is written by a browser: Reverb
            // checks that the sender may be ON the channel and nothing about
            // what they said. So this relays NUMBERS ONLY — no name, no text,
            // nothing that reaches a screen without something else vouching for
            // it — and the drawer refuses an id that is not already in the
            // space's own people list. See config/reverb.php.
            [[TYPING, 'tasks:typing'], [EDITING, 'tasks:editing']].forEach(function (pair) {
                channel.listenForWhisper(pair[0], function (payload) {
                    var message = payload || {};

                    document.dispatchEvent(new CustomEvent(pair[1], {
                        detail: {
                            space_id: spaceIdOf(name),
                            task_id: Number(message.task_id) || 0,
                            by: Number(message.by) || 0
                        }
                    }));
                });
            });
        });
    }

    /**
     * Pass the message on to anything else on the page that draws a task.
     *
     * ⚠️ A DOM EVENT RATHER THAN A SECOND SUBSCRIPTION. The drawer draws one
     * task in full and has to hear about it too — two people on a call looking
     * at the same description is the case the whole feature is for — but a
     * subscriber of its own would be a second POST to the auth endpoint per
     * space and a second listener per channel, for the same message this file
     * already has in its hand. It also keeps the socket in ONE place, which is
     * the rule the builder entry sets and this file follows.
     *
     * ⚠️ AND IT CARRIES NO MORE THAN THE MESSAGE DID. Space, task, actor —
     * see App\Events\TaskSpaceChanged for why there is nothing else in
     * it. Anything listening answers the same way this file does: by asking the
     * server, over the reader's own session.
     *
     * ⚠️ PLUS ONE FIELD THAT IS NOT FROM THE MESSAGE AT ALL: `held`, this
     * READER's own hold preference (see its declaration above `busy()`).
     * `hold` never changes after load, so this is the same value on every
     * message this page ever announces — but it rides with each one because
     * the DOM event is the only channel a listener that is not this file has
     * into it at all. This file's own reaction to the same message already
     * branches on `hold` a few lines below (noteHeld() vs. schedule()); a
     * React screen has no equivalent branch of its own to read, only this
     * event, so it needs the fact stated rather than implied. See
     * HELD_APPLIED_EVENT for the other half — what fires when the reader
     * ends the wait.
     *
     * @param {object} payload
     * @returns {void}
     */
    function announce(payload) {
        var message = payload || {};

        document.dispatchEvent(new CustomEvent('tasks:space-changed', {
            detail: {
                space_id: Number(message.space_id) || 0,
                task_id: Number(message.task_id) || null,
                by: Number(message.by) || null,
                // A live room's description store: a box bound to that room's task refills nothing (collab plan §5.6).
                live_doc: message.live_doc === true,
                held: hold
            }
        }));
    }

    /**
     * Put this connection's socket id on every write this page makes.
     *
     * ⚠️ THIS IS WHAT MAKES `toOthers()` MEAN ANYTHING. Laravel excludes the
     * sender by reading `X-Socket-ID` off the request; Echo's own axios
     * integration adds it globally, and this product talks to the server with
     * hand-rolled `fetch()` from a dozen files. Wrapping fetch once here is the
     * only place that does not become a dozen places to forget.
     *
     * ⚠️ SAME ORIGIN AND NON-GET ONLY. A header on a cross-origin request is a
     * preflight and a leak of this connection's id to somebody else's server;
     * on a GET there is nothing to exclude.
     *
     * ⚠️ AND MISSING IT IS SAFE. Without the header the server excludes nobody
     * and the writer re-fetches its own change — a wasted round trip, not a
     * wrong screen. Everything here fails in that direction.
     *
     * @param {object} echo
     * @returns {void}
     */
    function stampSocketOnWrites(echo) {
        var original = window.fetch;

        if (typeof original !== 'function' || window.__tasksSocketStamp) {
            return;
        }

        window.__tasksSocketStamp = true;

        window.fetch = function (input, init) {
            var options = init || {};
            var method = String(options.method || (input && input.method) || 'GET').toUpperCase();
            var url = String((input && input.url) || input || '');
            var socket = echo.socketId ? echo.socketId() : null;
            var external = /^[a-z][a-z0-9+.-]*:/i.test(url)
                && url.indexOf(window.location.origin) !== 0;

            if (!socket || method === 'GET' || method === 'HEAD' || external) {
                return original.call(this, input, init);
            }

            // A fresh object: the caller's own `init` may be reused for a
            // retry, and a Headers instance may be frozen.
            var headers = new Headers(options.headers || (input && input.headers) || {});

            headers.set('X-Socket-ID', socket);

            var next = {};

            for (var key in options) {
                if (Object.prototype.hasOwnProperty.call(options, key)) {
                    next[key] = options[key];
                }
            }

            next.headers = headers;

            return original.call(this, input, next);
        };
    }

    // ⚠️ THE SOCKET IS NOT UP YET, AND MAY NEVER BE. On an instance with no
    // Reverb host configured the builder never constructs anything at all,
    // which is the documented fallback rather than a fault — see
    // ReverbClientConfig. And where it does, both entries are deferred modules
    // that run in document order: the layout prints the builder above
    // @stack('scripts'), so `window.echo` is normally already there. So: take
    // it if it is, and otherwise wait for the announcement it makes on connect.
    /**
     * @param {object} echo
     * @returns {void}
     */
    function start(echo) {
        stampSocketOnWrites(echo);

        // ⚠️ A PAGE WITH NO VIEW TO SWAP WAITS FOR SOMETHING THAT WANTS THE
        // SOCKET. Home and search hear it only so an OPEN drawer can repaint
        // itself — refresh() returns immediately there — and subscribing at
        // load meant one private channel and one POST to the broadcasting
        // auth endpoint per space the reader can see, up to the cap of
        // forty, for a panel that is closed and may never be opened. So:
        // nothing until something says it wants it.
        //
        // ⚠️ TWO DOORS SAID THAT ONCE; ONE OF THEM DOES NOW. `tasks:drawer-open`
        // was the vanilla drawer's own signal — task-drawer.js dispatched it on
        // open — but round 5 (2026-09-18) deleted that file and nothing
        // dispatches this event any more; the listener below is kept rather
        // than pruned because an idle `addEventListener` costs nothing and a
        // future opener could still use the name. TasksViewRefresh.ADOPTED_EVENT
        // is the live door: it fires from a React screen that has called
        // TasksViewRefresh.adopt() — see that function's own docblock in
        // `viewRefresh.ts` (view-refresh.js before round 3 ported it). Either
        // firing means "somebody just started wanting live messages on this
        // rootless page," so either runs `ready()`, and `ready()`'s own guard
        // makes sure only the FIRST of them actually calls subscribe(echo): a
        // second call would be a second `channel.listen()` registration on
        // the same channel object, and every later message would run this
        // page's handlers twice.
        //
        // ⚠️ THE EVENT NAME IS READ OFF TasksViewRefresh, NOT DUPLICATED —
        // unlike ROOTS above, nothing here needs it before this exact
        // moment, so there is no
        // "silently does nothing if the order is wrong" risk to trade
        // against. ⚠️ AND THE LITERAL FALLBACK HAS NO PAGE LEFT TO MATTER ON.
        // It answered a world where a Blade view could load this file without
        // loading view-refresh.js too — the three views that did (`my-tasks`,
        // `space`, `plan`) are gone, and the one shell left,
        // `inertia.blade.php`, loads both through `inertia.tsx`: `live.ts`
        // after `viewRefresh.ts`'s own import.
        // `inertia.tsx` bundle. window.TasksViewRefresh is defined on every
        // page this file still runs on, so the literal is dead weight now
        // rather than the fallback it was written to be.
        //
        // ⚠️ SUBSCRIBED ONCE AND NEVER LEFT. A drawer is opened and shut over
        // and over, and Echo's `leave()` on every close would be a channel torn
        // down and rebuilt for each one — more auth traffic than it saves, and
        // a window where a message is missed. The reader who opens one task
        // will open another; the cost this avoids is the reader who opens none.
        if (root === null) {
            var adoptedEvent = (window.TasksViewRefresh && window.TasksViewRefresh.ADOPTED_EVENT) || 'tasks:view-adopted';
            var subscribed = false;

            var ready = function () {
                if (subscribed) {
                    return;
                }

                subscribed = true;
                document.removeEventListener('tasks:drawer-open', ready);
                document.removeEventListener(adoptedEvent, ready);
                subscribe(echo);
            };

            document.addEventListener('tasks:drawer-open', ready);
            document.addEventListener(adoptedEvent, ready);

            // ⚠️ AND THE SYNCHRONOUS HALF, BECAUSE AN EVENT ONLY REACHES A
            // LISTENER THAT WAS ALREADY THERE. A React screen can adopt before
            // this file has run at all — the entries load in an order this
            // file does not choose — and its announcement would then land on
            // nobody, leaving a page that wants live messages permanently
            // unsubscribed with every part correctly wired. Asking once,
            // here, is the other direction of the same handshake. `ready()`'s
            // own guard keeps this from double-subscribing when the event
            // fires as well.
            if (window.TasksViewRefresh && typeof window.TasksViewRefresh.adopted === 'function' && window.TasksViewRefresh.adopted()) {
                ready();
            }

            return;
        }

        subscribe(echo);
    }

    if (window.echo) {
        start(window.echo);
    } else {
        document.addEventListener('admin:realtime', function once(event) {
            if (!event.detail || !event.detail.connected || !window.echo) {
                return;
            }

            document.removeEventListener('admin:realtime', once);
            start(window.echo);
        });
    }
}(window, document));

/**
 * The acts this product can perform with no network, written down once.
 *
 * ⚠️ THE TYPESCRIPT PORT OF `resources/js/app/offline-commands.js`, round 3 —
 * the vanilla module is deleted along with this port, and this file keeps
 * publishing `window.TasksOfflineCommands` at module scope for the two
 * readers that still take it off `window` at load time: `web/offline/offline.ts`
 * (`:377`, `OPT_IN`/`rules()`) and `resources/js/web/offline/view.ts`
 * (`live()`). `web/scroller.ts` and
 * `web/timeAmount.ts` are the idiom this follows: export the pure pieces AND
 * assign the same object onto `window`, guarded, from module scope.
 *
 * ⚠️ READ, NOT REWRITTEN. Every record below is a straight transliteration of
 * `offline-commands.js`'s own `COMMANDS`/`READING`/`rules()`/`live()`/`types()`
 * — same fields, same order, same selectors, same dedupe order in `live()`,
 * same guard shapes. `timeAmount.ts`'s own docblock states the reason: "Round
 * 1 lost a day to exactly one such slip elsewhere… this file keeps every
 * guard's own shape rather than a shape that merely looks equivalent."
 *
 * Two files used to hold two hand-maintained lists of the same thing, and they
 * were maintained by different people at different times for different reasons:
 *
 *   - `web/offline/offline.ts` held RULES — the endpoints the outbox may queue and replay.
 *   - `offline/view.ts` holds LIVE — the CONTROLS that stay pressable on a
 *     cached page, everything else swallowed by a capture-phase listener.
 *
 * They have to agree. A control that stays live and whose write cannot be
 * queued is a press that does nothing and says nothing; a write that can be
 * queued behind a control that is swallowed is a queue nobody can put anything
 * into. Neither mistake produces an error, and both were one forgotten line
 * away for as long as there were two lists.
 *
 * ⚠️ SO THERE IS ONE LIST AND IT IS THIS ONE, AND ITS SPINE IS THE COMMAND
 * VOCABULARY — `App\Services\Api\TaskCommandRegistry::COMMANDS`, every
 * thing a paired client can ask for. That is not a coincidence and not a tidy-up: a
 * command is precisely an act somebody argued could be composed on a device,
 * held, and replayed later against a server that never saw the gesture. The web
 * needs the same argument for the same reason, over a different transport — its
 * own session routes rather than `/api/v1/tasks/commands` — so the vocabulary
 * is shared and the endpoints are not.
 *
 * `OfflineCommandsMatchTheRegistryTest` fails the build if the two lists stop
 * naming the same types, in either direction. A command added to the registry
 * with no entry here is a red test rather than a silence — which is how
 * `space.pin` came to be listed the same afternoon the phone learned to send
 * it, rather than a year later by somebody wondering why the web swallows it.
 *
 * ⚠️ AND THE INVERSION IS THE POINT. LIVE was an allowlist of controls, so a
 * button added to this product tomorrow was disabled offline by omission —
 * which is safe, and which is also why a button that SHOULD work offline stayed
 * broken until somebody noticed. Deriving it from the commands turns it into a
 * denylist with an argument behind it: a write with no command is refused
 * offline **by construction**, and a write WITH one is offered because a
 * handler for it exists on both transports.
 *
 * ⚠️ `held: false` IS A REAL ENTRY AND NOT A GAP. Assign, labels, pin, the
 * comment writes and reaction, the file removal, the note writes, the
 * home-layout writes, the drawer's board and type writes, and the focus
 * settings and time log are commands a paired client will send and writes
 * the web does not queue, because passing the outbox's second question ("does the caller need
 * the answer?") is a claim about a CALL SITE and each of theirs redraws itself
 * from the reply. They are listed with that reason rather than left out, so the
 * next reader can tell a decision from an oversight. Their controls are
 * swallowed exactly as everything unnamed is.
 *
 * `task.schedule` used to sit in that same bucket and now sits
 * below, HEADER-GATED rather than plainly unheld. Its endpoint has the
 * same "the caller redraws itself from the reply" shape for most of its
 * callers — the schedule drawer, the deadline quick-menu, list-inline's
 * date cell, Blade's own calendar drag — and none of them send the header,
 * so none of them changed. But the React calendar's two drags already
 * paint optimistically and already branch on a queued answer without
 * reading a date back out of it, which is the one shape that passes both
 * of the outbox's questions. See its own entry for the reasoning in full.
 *
 * ⚠️ `block.create`/`block.move`/`block.resize`, ADDED 2026-09-11. Those three
 * are the agenda's own writes (`resources/js/web/app/mine/agendaDrag.ts`) —
 * see their own entries below for why they may be held — and they were settled
 * with the user as part of the SAME decision that built the drag engine
 * consuming them.
 *
 * ⚠️ AND THE SERVER LEARNED THEM IN THE SAME STAGE, which is the only reason
 * they may be named here at all. A time block had never been part of the
 * phone's command vocabulary: `App\Services\Api\TaskCommandRegistry::COMMANDS`
 * had no matching keys and no `Commands\*` classes. Naming an act here that
 * the server cannot run is not a cosmetic mismatch — it queues work, tells the
 * reader it is saved on this device, and then refuses every replay of it,
 * which is exactly what `test_the_browser_names_nothing_the_server_cannot_run`
 * (`tests/Unit/Tasks/OfflineCommandVocabularyTest.php`) exists to prevent.
 * `Commands\CreateTimeBlock`, `MoveTimeBlock` and `ResizeTimeBlock` were built
 * alongside these three entries; the test is green, and this list and that
 * registry agree again.
 *
 * ⚠️ AND `task.move`'S LIVE ENTRIES WERE REPAIRED IN THIS SAME PORT, ROUND 3.
 * `.tasks-card` and `.tasks-grip` matched the Blade board `b2aced05` deleted
 * along with the rest of `/mine`'s Blade fallback, and the space board has
 * drawn React since (`App\Services\SpaceTabs::REACT_VIEWS` names `board`
 * beside `list`/`calendar`/`timeline`) — so both selectors matched nothing
 * anywhere in the product any more. `MineCard.tsx` draws no `className` at
 * all (`@piju/ui` exposes no such route) and no grip of any kind — the card
 * is its own drag handle — so the entry that actually arms the board's drag,
 * `#tasks-board [data-task-row][data-task-id]`, is the only one that survives
 * below. See its own comment for why it is scoped to the board and nothing
 * wider.
 *
 * The whole file is pure. It hangs off window.TasksOfflineCommands, is read by
 * web/offline/offline.ts and offline/view.ts, and must load before either.
 */

/** One control a cached page leaves pressable, and for which events. */
export interface OfflineLiveEntry {
  selector: string;
  types?: string[];
}

/**
 * One of the acts, its web endpoint(s), and the controls that perform it —
 * the list matching `TaskCommandRegistry::COMMANDS` one for one, the three `block.*` included: they were web-only when the "ADDED
 * 2026-09-11" paragraph above was written and joined the registry in the same
 * stage.
 *
 * Fields:
 *   command  the API type — `TaskCommandRegistry::COMMANDS`' own key.
 *   label    what the tray calls the write. Read by web/offline/offline.ts's actNamed().
 *   held     whether the WEB may queue it. See the header: `false` carries a
 *            `why`, and a false entry contributes no rule and no live
 *            control.
 *   method   the web write's verb.
 *   paths    the session routes that perform it. Anchored at both ends and
 *            `\d+` rather than `.+` — an unanchored pattern for `/complete`
 *            also matches `/items/9/complete-all` and whatever a route added
 *            below it turns out to be.
 *   header   present when only SOME call sites of that endpoint may be held.
 *   collapse whether two queued writes of this shape are two attempts at one
 *            act. See collapse() in offline-outbox.js.
 *   live     the controls that stay pressable offline, as
 *            {selector, types}. `types` narrows the unlock to some of the
 *            three intercepted events; absent means all of them.
 */
export interface OfflineCommand {
  command: string;
  label: string;
  held: boolean;
  why?: string;
  method: string;
  paths: RegExp[];
  header?: string;
  collapse?: boolean;
  live?: OfflineLiveEntry[];
}

/** One outbox allowlist rule, as offline-outbox.js's `allow()` takes it. */
export interface OfflineRule {
  method: string;
  pattern: RegExp;
  label: string;
  header?: string;
  collapse?: boolean;
}

/**
 * The header a composer sets to say it can DRAW what it queued.
 *
 * ⚠️ SPELLED AS A LITERAL IN THREE PLACES, like PENDING_CLASS: here, in
 * web/offline/offline.ts, and on the fetch each opted-in composer sends. A file that
 * imported it off another would throw on a page that never loaded that one.
 */
export const OPT_IN = 'X-Offline-Queue';

/**
 * The acts, their web endpoints, and the controls that perform them —
 * matching `TaskCommandRegistry::COMMANDS` one for one.
 *
 * See {@link OfflineCommand} for the field-by-field contract.
 */
export const COMMANDS: OfflineCommand[] = [
    {
        // The act this whole layer exists for, and the one a reader
        // performs on a train. A tick is a fact about a task that is as
        // true five minutes late, and the box sends no body to conflict
        // with anything.
        command: 'task.complete',
        label: 'complete',
        held: true,
        method: 'POST',
        paths: [/^\/items\/\d+\/complete$/],
        live: [
            { selector: '[data-complete]' },
            // The same act from the row menu. That panel is a governed
            // surface now — see `task.delete` below — so an entry in it is
            // swallowed unless a command names it.
            { selector: '[data-menu-action="complete"]' }
        ]
    },
    {
        // The same box, the other way. It shares the control, which is why
        // that selector appears twice and is deduplicated by live().
        command: 'task.reopen',
        label: 'reopen',
        held: true,
        method: 'POST',
        paths: [/^\/items\/\d+\/reopen$/],
        live: [
            { selector: '[data-complete]' },
            { selector: '[data-menu-action="reopen"]' }
        ]
    },
    {
        // ⚠️ HEADER-GATED. Five composers post to these two endpoints and
        // only the ones that can draw a row without a server id may be
        // held — the other two answer by asking the server to redraw the
        // view, which is the one thing no cached page can do. The identity
        // is safe because the client mints `client_token` and
        // TaskService::create() is idempotent on it.
        //
        // ⚠️ AND NO `collapse`: these post to a COLLECTION, so two bodies
        // carrying the same fields are two tasks the reader made and
        // watched appear, not two attempts at one.
        command: 'task.create',
        label: 'create',
        held: true,
        method: 'POST',
        paths: [/^\/spaces\/\d+\/items$/, /^\/personal\/items$/],
        header: OPT_IN,
        // ⚠️ THE FIELD, NOT ONLY THE BUTTON THAT OPENS IT. A swallowed
        // `pointerdown` is `preventDefault()`ed, and that is what stops the
        // browser giving an element focus — so naming the opener alone left
        // a composer the reader could not click BACK into once they had
        // looked at anything else. It worked on the first press only
        // because task-create.js calls focus() itself.
        //
        // ⚠️ AND THE MENU'S THREE OPENERS, which write nothing themselves:
        // "Add task above", "…below" and "Add task here" put that same
        // composer in a slot, and the task is made by what is typed in.
        //
        // ⚠️ `.tasks-add-task`/`.tasks-composer` ARE GONE, ROUND 3 — NEITHER
        // MATCHES ANYTHING REACT DRAWS, on the list or the board, and
        // widening `SURFACES` to govern the list made that a real hole
        // rather than a dead selector on an ungoverned screen. Both were
        // Blade classes with no React successor at all (`MineComposerRow.
        // tsx`/`MineAddTaskRow` — the list's own trigger and field — and
        // `MineBoardComposer.tsx` — shared by the board's card composer and
        // its new-section one — carried no `data-*` of any kind), so this
        // round adds two markers rather than repairing a rename:
        //   - `[data-mine-add-task]` — `MineAddTaskRow`'s own Pressable, and
        //     `MineBoardColumn.tsx`'s foot "+ Add task" button, one name for
        //     the identical act on both screens.
        //   - `[data-mine-composer]` — `MineComposerRow`'s root on the list,
        //     and `MineBoardComposer` ONLY when it draws a TASK draft
        //     (`kind="task"`); its OTHER caller, a new SECTION's draft, is a
        //     different write with no command of its own and deliberately
        //     stays unmarked, swallowed exactly as an unnamed control
        //     should be.
        live: [
            { selector: '[data-mine-add-task]' },
            { selector: '[data-mine-composer]' },
            { selector: '[data-menu-action="add-above"]' },
            { selector: '[data-menu-action="add-below"]' },
            { selector: '[data-menu-action="add-here"]' }
        ]
    },
    {
        // ⚠️ HEADER-GATED AND COLLAPSING, and it is the `base` map that
        // earns the hold: an edit carries the value the caller last SAW,
        // App\Services\EditBase refuses per field anything that has moved
        // since, and the refusal is drawn in the tray. A stale edit is no
        // longer applied in silence, which is the whole of what the
        // outbox's first question asks for.
        //
        // ⚠️ `[data-mine-inline]`, NOT `[data-inline]` — ROUND 3's OWN
        // MISS. `[data-inline]` was Blade's mark for an inline-editable
        // field, on both the list and the drawer; the drawer is not
        // governed and never was, but the LIST is now (`SURFACES` widened
        // to `[data-mine-list-scope]`), and its React inline field wears
        // `dataSet={{ mineInline: '' }}` (`MineListRow.tsx:1563`) — a
        // different name, never matched by the old selector, which is why
        // every inline edit on the list stayed swallowed from the moment
        // the list became governed until this line. `MineCard.tsx` has "no
        // inline-editable field of any kind" (its own docblock) — the board
        // never needed an entry here and still does not.
        command: 'task.update',
        label: 'edit',
        held: true,
        method: 'POST',
        paths: [/^\/items\/\d+\/update$/],
        header: OPT_IN,
        collapse: true,
        live: [{ selector: '[data-mine-inline]' }]
    },
    {
        // ⚠️ THIS IS WHAT PHASES 3.1 TO 3.6 BOUGHT, AND IT COULD NOT HAVE
        // BEEN HELD BEFORE THEM. A move used to say "put this at position
        // 3", which is a claim about a list two other people have since
        // reordered — replayed twenty minutes later it silently overwrote
        // their work, and nothing on the page ever said so. It says
        // "between these two cards" now, and a pair the group no longer
        // holds is REFUSED — 422, drawn in the tray, with the row left
        // where the reader put it. A stale pair fails safe where a stale
        // index does not, which is the argument, and it is the same one
        // the list's undo relaxed the post-drop rule for in 3.6.
        //
        // ⚠️ HEADER-GATED, because a drop reads `completed` out of the
        // answer to strike the card through when the column is a done one,
        // and a queued write has no answer to read. The composers that opt
        // in are the ones that check `queued` first.
        //
        // ⚠️ AND NO `collapse`, though it is an edit to a row that exists.
        // Two drags of one card are two arrangements, and the second one's
        // pair names cards the first one moved — folding them would send
        // the later pair against the earlier board.
        //
        // ⚠️ `pointerdown` ONLY, AND THAT IS THE WHOLE OF WHAT MAKES A DRAG
        // WORK WITHOUT UNLOCKING THE CARD. A card is its own drag handle,
        // so unlocking `click` on it would open the drawer offline — a
        // panel full of controls this file has no reach over, none of which
        // could save. resources/js/web/drag/engine.ts needs the press and nothing else.
        //
        // ⚠️ AND, ROUND 3: `.tasks-card` IS GONE, AND `.tasks-grip` IS GONE
        // FOR A NARROWER REASON THAN FIRST STATED HERE. `.tasks-card`
        // matched only the Blade board, which `b2aced05` deleted along with
        // the rest of `/mine`'s Blade fallback — and the space board has
        // drawn React since (`SpaceTabs::REACT_VIEWS` names `board`
        // alongside `list`/`calendar`/`timeline`), so nothing left in the
        // product can draw it. `.tasks-grip` WAS a narrower claim, and round
        // 5 (2026-09-18) closed it: `task-drawer.js:4947` created the node
        // and `:10856` dragged a sub-task by it to this same
        // `/items/{id}/move` endpoint, and that file is deleted. The gesture
        // survives — `TaskDetailView.tsx`'s sub-task reorder handle, armed
        // through `subtaskDrag.ts`, posted from `TaskSurface.tsx` — but NOT
        // the class: `@piju/ui` exposes no `className` route, so the Tier A
        // handle wears `[data-subtask-grip]` instead, which is what
        // `subtaskDrag.ts:199` gives the engine as its `handleSelector`.
        // Nothing in the product renders `.tasks-grip` any more; it survives
        // only as an entry in `web/menu/row.ts`'s `HANDLES`, where it is
        // harmless (that list is one-directional — every DECLARED handle must
        // be in it, not the reverse). It contributes
        // nothing here only because the drawer/panel is not, and has never
        // been, one of `SURFACES`' governed roots (see its own ⚠️ below):
        // `shouldSwallow()`'s first question is answered `false` there before
        // `live()` is ever asked, so naming or omitting `.tasks-grip` changes
        // nothing that screen does. Omitted rather than named-and-dormant,
        // matching this file's own "a write with no reachable control names
        // nothing" shape.
        //
        // ⚠️ AND A GAP THIS ENTRY DOES NOT CLOSE, FOUND WHILE AUDITING IT.
        // `#tasks-board [data-task-row][data-task-id]` below is the SAME
        // markup on `/mine`'s own board and on a space's — `MineBoardView`
        // is one component for both — so this entry arms a card's
        // `pointerdown` on `/mine` too. But `/mine`'s drop does not POST
        // `/items/{id}/move`: `cardDrag.ts`'s own docblock states the split,
        // `POST /mine/items/{taskId}/place` on `/mine` versus `POST
        // /items/{taskId}/move` on a space, because the two write different
        // tables (`mine_links`, person-scoped, no tenant; `space_links`,
        // tenant-FK'd) — and `useMineRowMove.ts`'s own `HELD_IF_OFFLINE`
        // docblock already names the consequence: "a top-level Mine drag
        // made offline is refused rather than queued, which is a real gap
        // and is recorded here rather than discovered." That disclosure
        // predates this round; it is restated here, at the rule an auditor
        // of THIS file would otherwise read as covering the case fully,
        // because the selector alone cannot say which of the two screens a
        // press is on. Closing it — a `task.place` rule, or a second
        // command entirely, since `mine_links` is a different write with
        // its own safety argument to make — is deliberately NOT done in
        // this round: it is a queue-WIDENING decision this audit has no new
        // information to make safely, where every other change here narrows
        // or corrects one already made. The board's card is armed on
        // `/mine` exactly as it always was; its drop still fails there
        // exactly as `useMineRowMove.ts` already discloses.
        command: 'task.move',
        label: 'move',
        held: true,
        method: 'POST',
        paths: [/^\/items\/\d+\/move$/],
        header: OPT_IN,
        live: [
            // ⚠️ THE REACT CARD, WHICH CARRIES NO CLASS TO NAME — AND
            // WITHOUT THIS ENTRY THIS WHOLE COMMAND IS THE HOLE THE HEADER
            // OF THIS FILE DESCRIBES. The board's cards are a Tier A
            // component now, and `@piju/ui` exposes no `className` route at
            // all, so a React card cannot wear `.tasks-card` even in
            // principle. The rule above matched `/items/{id}/move` the
            // whole time; the CONTROL never armed, so the press was
            // swallowed and no drag ever started — "a queue nobody can put
            // anything into", reached from the opposite side.
            //
            // `data-task-row` + `data-task-id` is the opt-in that stands
            // where the class used to, and it is this product's existing
            // vocabulary rather than a second mechanism: `web/menu/row.ts`'s
            // MENU_TARGETS, `web/cursor/row.ts`'s ROWS and
            // `web/completeToggle.ts`'s row lookup all already spell it
            // exactly this way (`task-drawer.js`'s OPENABLE did too, until
            // round 5 deleted the file, 2026-09-18), and `MineCard.tsx`'s own
            // `dataSet` emits both.
            //
            // ⚠️ SCOPED TO `#tasks-board`, AND THE SCOPE IS THE WHOLE
            // CORRECTNESS OF IT. `[data-task-row]` is worn by every React
            // row in the product — list rows, timeline bars, calendar
            // chips, Home rows — and all four of those sit inside surfaces
            // `offline-view.js` governs. Unlocked bare, this entry would
            // arm a calendar-chip and timeline-bar drag whose write is
            // `task.schedule`, which carries NO `live` on purpose (see its
            // own ⚠️: starting a gesture cold on a page the browser is
            // confidently offline on is a bigger change than that one was).
            // `MineBoardView.tsx` renders the real `<div id="tasks-board">`
            // — the same node `board.blade.php` drew and the same one
            // `SURFACES` names — so this selector is exactly as wide as
            // `.tasks-card` used to be, on exactly the surface this file has
            // authority over.
            //
            // ⚠️ AND NO REACT `.tasks-grip`. `MineCard.tsx` draws no grip
            // of any kind ("it cost the top-right corner of every card on
            // the board — which is where the ⋯ now sits"): the card is its
            // own drag handle, which is also why `pointerdown` alone is
            // unlocked here, for the identical reason spelled out above —
            // a click on the same pixels must stay swallowed or the drawer
            // opens on a cached page.
            { selector: '#tasks-board [data-task-row][data-task-id]', types: ['pointerdown'] },
            // ⚠️ ADDED ROUND 3 — THE LIST'S OWN ROW REORDER, MISSED THE
            // FIRST TIME `SURFACES` WAS REPAIRED. Widening `SURFACES` to
            // govern the list (`[data-mine-list-scope]`) means every press
            // there now needs an entry or it is swallowed by construction —
            // and a list row's own drag handle is real markup with a real
            // queueable write behind it: `MineListRow.tsx`'s row wears
            // `dataSet={{ mineGrip: '' }}` (`data-mine-grip`, `rowDrag.ts`'s
            // own `handleSelector`), and `useMineRowMove.ts:434-438` posts
            // exactly `/items/{id}/move` with `X-Offline-Queue: 1` for a row
            // that travels alone — the identical rule and the identical
            // header this command already holds. Scoped to the list surface
            // for the same reason the board's own entry is scoped to
            // `#tasks-board`: `data-mine-grip` is a list-only mark today,
            // but naming the surface rather than trusting that keeps this
            // entry from silently widening the day a grip is drawn
            // somewhere else.
            //
            // ⚠️ `pointerdown` ONLY, THE BOARD ENTRY'S OWN REASON RESTATED:
            // the grip is a drag handle and nothing else, so a `click` on it
            // stays swallowed rather than opening anything.
            { selector: '[data-mine-list-scope] [data-mine-grip]', types: ['pointerdown'] }
        ]
    },
    {
        // ⚠️ DELETING IS A FACT ABOUT ONE ROW, and that is why it passes a
        // question that moving between spaces still fails. It is soft —
        // TasksTrashController restores it — so a replay that arrives after
        // somebody else has edited the task destroys nothing that cannot be
        // brought back, and the task is gone from the reader's screen the
        // moment they ask rather than at whatever hour the network returns.
        //
        // ⚠️ HEADER-GATED, and this endpoint needs it more than any other
        // on the list: of its call sites, the menu's RELOADS THE PAGE and
        // the drawer's closes itself and reloads. A reload is the one
        // request a cached page cannot serve, so a blanket rule here would
        // hold the write and leave the reader looking at a row that is
        // still there, on a page that is trying to fetch itself.
        command: 'task.delete',
        label: 'delete',
        held: true,
        method: 'POST',
        paths: [/^\/items\/\d+\/delete$/],
        header: OPT_IN,
        // ⚠️ THE OPENER AND THE ENTRY, AND NAMING ONLY THE OPENER WAS A
        // HOLE. web/menu/row.ts appends its panel to `document.body` so it can
        // escape every `overflow: hidden` between the card and there — so
        // while SURFACES was the view roots alone, unlocking the ⋯ put
        // twenty writes in front of the reader that this file had no
        // authority over at all: Duplicate, Follow-up, Convert to, Move to
        // space, Merge, priority, assignee, schedule. Every one of them
        // fails offline, and the ones that answer through thenReload() fall
        // through to `location.reload()` — which the service worker serves
        // out of the cache, so the act reads as nothing having happened.
        //
        // `.tasks-menu` is a governed surface now (see SURFACES in
        // offline-view.js), which puts the panel under the same denylist as
        // the board: an entry is live because a command names it, and the
        // other twenty are swallowed by construction.
        live: [
            { selector: '[data-row-menu]' },
            { selector: '[data-menu-action="delete"]' }
        ]
    },
    {
        // ⚠️ HEADER-GATED, AND THIS REVERSES THE ENTRY THAT SHIPPED HERE
        // THE DAY THE REACT CALENDAR CROSSED OVER. `/items/{id}/schedule`
        // answers with the dates the server settled on — a repeat rolled
        // forward, a deadline clamped to a working day — and most of its
        // callers draw them back: the schedule drawer, the deadline
        // quick-menu, list-inline's date cell, Blade's own calendar drag.
        // None of them send the header, so none of them are touched by
        // this — a rule that carries `header` matches only a request that
        // set it.
        //
        // ⚠️ THE TWO THAT DO ARE chipDrag.ts AND spanDrag.ts, AND THEY
        // ALREADY DO NOT NEED THE ANSWER. Both paint the new date
        // OPTIMISTICALLY before the request goes out, and both already
        // branch on `result.kind === 'queued'` without reading a date out
        // of it — markTaskPending() and onChipQueued()/onSpanQueued() existed
        // and did nothing, because this entry never let a write reach them.
        // A drag is the reader saying "this goes here now", never a
        // question whose answer the paint depends on — which is what makes
        // it safe to hold for exactly these two.
        //
        // ⚠️ NO `collapse`. A chip drag's body is `{due_date}` alone and a
        // span drag's is `{start_date, due_date}` — two same-shaped writes
        // WOULD fold under collapse()'s exact-field-name rule — but
        // CalendarHost.tsx's optimistic repaint does not yet feed a pending
        // span's override back into the bar it draws (a separate,
        // already-flagged defect), so two span drags queued back to back
        // can already disagree about where the bar last was. Folding them
        // into one entry would hide that rather than surface it. Revisit
        // once that repaint is fixed.
        //
        // ⚠️ NO `live` EITHER. Letting a reader START a fresh drag on a
        // calendar page the browser is confidently offline on is a bigger
        // change than this one — the chip and bar markers that would need
        // naming belong to other files, and Blade's own calendar drag has
        // never been offered offline either. This entry is about a write
        // already in flight losing the network mid-gesture, not about
        // starting a gesture cold.
        command: 'task.schedule',
        label: 'schedule',
        held: true,
        method: 'POST',
        paths: [/^\/items\/\d+\/schedule$/],
        header: OPT_IN
    },
    {
        // ⚠️ THE AGENDA'S OWN THREE, SETTLED WITH THE USER 2026-09-11.
        // `agendaDrag.ts` paints a moved/resized/created block
        // optimistically before the request goes out and, exactly like
        // `task.schedule` above, never reads the answer back to draw
        // anything — it already branches on `result.kind === 'queued'` via
        // `onBlock*Queued()` alone. That is the one shape that may be
        // held, and HEADER-GATED for the identical reason: `/blocks`
        // POST/move/resize have no other caller today, but gating on the
        // header anyway costs nothing and keeps every entry in this file
        // answering the same question the same way.
        //
        // ⚠️ NO `live` EITHER, `task.schedule`'s own reason applies
        // unchanged: this is about a write already in flight losing the
        // network mid-gesture, not about starting a gesture cold on a
        // page the browser is confidently offline on.
        //
        // ⚠️ POSTS TO A COLLECTION, SO NO `collapse` — `task.create`'s own
        // reasoning: two bodies naming the same fields would be two
        // blocks the reader planned, not one typed twice. Idempotent
        // instead: `TaskTimeBlockService::create()` keys on the
        // `client_token` this file's own caller mints per attempt.
        command: 'block.create',
        label: 'plan a time block',
        held: true,
        method: 'POST',
        paths: [/^\/blocks$/],
        header: OPT_IN
    },
    {
        // ⚠️ COLLAPSING, UNLIKE `task.move` ABOVE. That one writes a
        // RELATIVE position — "between these two cards" — so a second
        // drag's pair names neighbours the first drag's own replay would
        // have to exist for. A block's move is the opposite shape: two
        // ABSOLUTE facts, `{block_date, start_time}`, exactly like
        // `task.update`'s own per-field edit. Dragging a block from 9am
        // to 10am to 11am while offline is one intention, and the queue
        // should hold the LAST one, not replay two intermediate
        // positions the reader never meant to land on.
        //
        // ⚠️ AND A BLOCK DELETED UNDERNEATH THE QUEUE RESURRECTS
        // NOTHING. `TaskTimeBlockService::move()`/`resize()` throw
        // `ModelNotFoundException` for an id that is no longer this
        // admin's own (deleted, most commonly) — a plain framework 404
        // `TimeBlockController` never catches — and `classify()`
        // (`offline-outbox.js`) reads any 404 as `'drop'`: the entry is
        // buried as a refusal and removed from the queue in the same
        // step, never retried, and there is no code path anywhere in
        // this pipeline that could re-create the row the reader deleted.
        // A refusal of any other shape (a 422 from a genuine rule
        // violation, a 409) is buried exactly the same way — refused
        // once, replayed never; this is `offline-outbox.js`'s own
        // generic `settle()` behaviour, not something this entry adds.
        command: 'block.move',
        label: 'move a time block',
        held: true,
        method: 'POST',
        paths: [/^\/blocks\/\d+\/move$/],
        header: OPT_IN,
        collapse: true
    },
    {
        // Same absolute-value shape as `block.move` immediately above,
        // and the identical reasoning for `collapse`: a block resized
        // three times while offline should replay as the LAST length,
        // never a queue of intermediate ones. `duration_minutes` is
        // always present and `start_time` only from the head grip, so
        // two head-resizes collapse into each other and two foot-resizes
        // collapse into each other — `collapse()`'s own "same set of
        // field NAMES, exactly" rule already keeps a foot-shaped body
        // from folding into a head-shaped one, which is correct: they
        // are not the same field set and this file does not need to say
        // so twice.
        command: 'block.resize',
        label: 'resize a time block',
        held: true,
        method: 'POST',
        paths: [/^\/blocks\/\d+\/resize$/],
        header: OPT_IN,
        collapse: true
    },
    {
        // Listed, not held. The web's block menu removes a block online and
        // redraws from the answer; the desktop, which draws its own store,
        // queues the same removal as `block.delete`.
        command: 'block.delete',
        label: 'remove a time block',
        held: false,
        why: 'the block menu removes it online and redraws the day from the answer',
        method: 'POST',
        paths: [/^\/blocks\/\d+\/delete$/]
    },
    {
        // Listed, not held. The web's block menu ticks a block online and
        // reads the answer for the log-time offer; the desktop queues the
        // same state as `block.complete`.
        command: 'block.complete',
        label: 'tick off a time block',
        held: false,
        why: 'the block menu reads the answer to offer logging the planned time',
        method: 'POST',
        paths: [/^\/blocks\/\d+\/complete$/]
    },
    {
        // Listed, not held. The disc is built from the person the answer
        // names — a queued write has no name to build it from, and an
        // assignee drawn from the picker's own row would be this browser's
        // guess at what the server will say.
        command: 'task.assign',
        label: 'assign',
        held: false,
        why: 'the caller draws the assignee out of the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/assign$/]
    },
    {
        // Listed, not held. Same shape: the chips are redrawn from the
        // labels the answer returns, colours and all.
        command: 'task.labels',
        label: 'labels',
        held: false,
        why: 'the caller redraws the chips from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/labels$/]
    },
    {
        // Listed, not held. Opening a space records the visit online and the
        // web redraws Home's recent row from the server; a lost visit offline
        // costs one row of history, never work. The phone and desktop queue it.
        command: 'space.visit',
        label: 'remember an opened space',
        held: false,
        why: 'a visit is history, not work, and Home reads it back from the server',
        method: 'POST',
        paths: [/^\/spaces\/\d+(?:-[^\/]+)?\/visit$/]
    },
    {
        // Listed, not held. Hiding or clearing recent spaces redraws Home's
        // row from the answer.
        command: 'space.visits.forget',
        label: 'clear recently opened spaces',
        held: false,
        why: 'the caller redraws the recent row from the answer',
        method: 'POST',
        paths: [/^\/spaces\/visits\/forget$/]
    },
    {
        // Listed, not held — `task.labels`' reason. The viewer's own
        // reminders replace a whole set, and the drawer's Reminders cell
        // (R2 of dev-docs/2026-09-25-multiple-task-reminders.md) redraws
        // the list from the answer. The phone holds it, from its own store.
        command: 'task.reminders',
        label: 'reminders',
        held: false,
        why: 'the caller redraws the reminder list from the answer',
        method: 'PUT',
        paths: [/^\/items\/\d+\/reminders$/]
    },
    {
        // Listed, not held, and the first entry here that is not about a
        // task. Pinning changes the RAIL, which the layout draws on every
        // page in the product — so `Rail.tsx` reloads on success
        // (`space-pin.js` did the same, until round 6, 2026-09-18, deleted
        // it), and a reload offline is served by the service worker out of the cache,
        // which is the previous rail. There is nothing on this page for a
        // queued pin to draw into: the one surface that would show it is
        // the one that cannot be redrawn without a server. The phone holds
        // it, because there the rail is a list this device renders itself.
        command: 'space.pin',
        label: 'pin',
        held: false,
        why: 'the rail is drawn by the layout, and the control reloads to get it',
        method: 'POST',
        paths: [/^\/spaces\/\d+\/pin$/]
    },
    {
        // `space.pin`'s reason: the rail is the layout's, and a refused
        // reorder puts the server's order back from the answer.
        command: 'space.reorder_pins',
        label: 'pin order',
        held: false,
        why: 'the rail is drawn by the layout, and a refused drop restores the server order',
        method: 'POST',
        paths: [/^\/spaces\/pins\/reorder$/]
    },
    {
        // Listed, not held, and this one is the drawer's own doing. The
        // comment box posts and then `reload()`s the drawer — the thread,
        // the mentions it resolved and the files it carried are all drawn
        // by the SERVER — so there is nothing on a cached page for a queued
        // comment to appear in, which is `task.labels`' reason with a
        // different surface. The phone holds it, because there the thread
        // is a list this device renders from its own store.
        //
        // ⚠️ AND IT IS APPEND-ONLY, WHICH IS WHY IT COULD BE HELD AT ALL
        // WHEREVER SOMETHING CAN DRAW IT. Two people commenting at once is
        // not a conflict; `comments.client_token` is what makes the retry
        // land once.
        command: 'comment.create',
        label: 'comment',
        held: false,
        why: 'the drawer redraws the thread from the server after posting',
        method: 'POST',
        paths: [/^\/items\/\d+\/comments$/]
    },
    {
        // The edit box's own doing, `comment.create`'s reason above with the
        // same surface: `update()`'s caller posts and reloads the drawer, so
        // there is nothing on a cached page for a queued edit to settle into.
        command: 'comment.update',
        label: 'comment edit',
        held: false,
        why: 'the drawer redraws the thread from the server after saving',
        method: 'POST',
        paths: [/^\/comments\/\d+\/update$/]
    },
    {
        // Same shape again: the pin and the file removal's own reason,
        // `comment.create`'s surface.
        command: 'comment.delete',
        label: 'comment removal',
        held: false,
        why: 'the drawer redraws the thread from the server after deleting',
        method: 'POST',
        paths: [/^\/comments\/\d+\/delete$/]
    },
    {
        // Listed, not held, and the reason is the browser's own drawer: the
        // attachment list here is markup the SERVER renders, so a queued
        // removal has nothing on a cached page to disappear from — the same
        // argument `comment.create` above makes about a thread.
        //
        // ⚠️ THE PHONE HOLDS IT, AND THAT IS NOT A DISAGREEMENT. There the
        // list is drawn from this device's own store, and `view/notes.ts`
        // hides a file whose removal is queued: the attachment set is replaced
        // whole on every pull, so the queue — not the mirror — is what can say
        // "on its way out" and survive the next sync.
        command: 'attachment.delete',
        label: 'file removal',
        held: false,
        why: 'the drawer draws the file list from the server',
        method: 'POST',
        paths: [/^\/attachments\/\d+\/delete$/]
    },
    {
        // ⚠️ THREE ENTRIES ADDED FOR THE DESKTOP, LISTED AND NOT HELD, and
        // the whole reason they are here is the guard rather than the browser:
        // `OfflineCommandVocabularyTest` diffs this file against
        // `TaskCommandRegistry::COMMANDS` in both directions, so a command the
        // server learns and this file does not name fails a build on a file
        // nobody opened. `held: false` with a reason is what that test accepts
        // and what the four entries above it already are.
        //
        // The reason the browser does not hold a note write is this screen's
        // own shape, not the command's. The notes pane READS THE ANSWER BACK:
        // `web/liveSave.ts` posts each 1.2 s pause and draws the state line
        // and the shelf's name out of the reply, and the row menu's delete
        // reloads the list on success. There is nothing on a cached page for a
        // queued note edit to settle into, which is `comment.create`'s
        // argument about a thread with a different surface.
        //
        // ⚠️ AND THE DESKTOP HOLDS ALL THREE, WHICH IS NOT A DISAGREEMENT —
        // the same split `comment.create` and `attachment.delete` already
        // record. There the notes list and the note itself are drawn from that
        // device's own SQLite mirror, so a note written on a train appears
        // where it belongs and stays there.
        command: 'note.create',
        label: 'note',
        held: false,
        why: 'the pane reads the new note back out of the answer, and a note queued here would have no id to open',
        method: 'POST',
        // ⚠️ THE NUMBERED PATH ONLY, LIKE `/spaces/\d+/items` AND
        // `/spaces/\d+/pin` ABOVE. The route accepts `SpacePath::PATTERN`, so
        // a slug would resolve — but nothing in the product ever sends one:
        // `NoteController::spacePath()` is `SpacePath::for($spaceId)` with no
        // name and says in those words that an ENDPOINT may be built from
        // nothing else, and it is the only thing `NotesScreen`'s `$spaceRoot`
        // (`:1249`) and the compose picker (`:571`) build these URLs from. A
        // slug branch here matched nothing and cost a character class, which
        // is what blinded `WorkSurfacesWriteWithFetchTest`'s extractor.
        paths: [/^\/spaces\/\d+\/notes$/]
    },
    {
        // Same surface, same reason: the editor draws its "saved" line and the
        // shelf it was filed into out of this route's own JSON answer.
        command: 'note.update',
        label: 'note edit',
        held: false,
        why: 'the editor draws its saved state from the answer to each save',
        method: 'POST',
        paths: [/^\/notes\/\d+\/update$/]
    },
    {
        // The row's own menu deletes by fetch and reloads the list on the
        // answer — the same shape the pin and the file removal have.
        command: 'note.delete',
        label: 'note removal',
        held: false,
        why: 'the notes list reloads from the server after a delete',
        method: 'POST',
        paths: [/^\/notes\/\d+\/delete$/]
    },
    {
        // ⚠️ ADDED FOR THE DESKTOP'S SPANNING NOTES PANE — `TaskCommandRegistry
        // ::COMMANDS`'s `note.pin` routes through `TaskNoteService::pin()`, the
        // same one `NoteController::pin()` already calls; the web still posts
        // to that route directly (`notes.blade.php`'s own pin form) and reads
        // the row's thumbtack back from the reload, `note.delete`'s own reason
        // — never queued there either.
        command: 'note.pin',
        label: 'note pin',
        held: false,
        why: 'the pinned strip reloads from the server after a pin or unpin',
        method: 'POST',
        paths: [/^\/notes\/\d+\/pin$/]
    },
    {
        // ⚠️ TWO ENTRIES ADDED FOR THE DESKTOP, LISTED AND NOT HELD — the
        // same reason the three `note.*` entries above are: this file is
        // diffed against `TaskCommandRegistry::COMMANDS` in both directions
        // by `OfflineCommandVocabularyTest`, so a command the server learns
        // and this file does not name fails a build nobody opened.
        //
        // Not held because the web's own surface already reads its own
        // answer back rather than drawing from a queued write: `Home.tsx`'s
        // `reask()` calls `router.visit(..., { only: AFTER_CARDS })` after
        // `POST /preferences/home` settles, so there is nothing on a cached
        // page for a queued arrangement to settle into — `note.update`'s own
        // reason with a different surface.
        command: 'home.arrange',
        label: 'home layout',
        held: false,
        why: 'the page re-asks the server for the arrangement after saving',
        method: 'POST',
        paths: [/^\/preferences\/home$/]
    },
    {
        // Same surface, same reason: `Home.tsx` re-asks for `AFTER_CARDS`
        // once `POST /preferences/home/reset` settles.
        command: 'home.reset',
        label: 'home layout reset',
        held: false,
        why: 'the page re-asks the server for the arrangement after resetting',
        method: 'POST',
        paths: [/^\/preferences\/home\/reset$/]
    },
    {
        // ⚠️ FIVE ENTRIES ADDED FOR THE PHONE'S DRAWER, LISTED AND NOT HELD,
        // for `note.*`'s reason: `OfflineCommandVocabularyTest` diffs this
        // file against `TaskCommandRegistry::COMMANDS`. The web's drawer
        // redraws the thread from the server after a reaction.
        command: 'comment.react',
        label: 'reaction',
        held: false,
        why: 'the drawer redraws the thread from the server after reacting',
        method: 'POST',
        paths: [/^\/comments\/\d+\/react$/]
    },
    {
        // The drawer's boards list reloads from the answer, as below.
        command: 'task.link_space',
        label: 'add to board',
        held: false,
        why: 'the drawer redraws its boards from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/spaces$/]
    },
    {
        command: 'task.unlink_space',
        label: 'remove from board',
        held: false,
        why: 'the drawer redraws its boards from the answer, and a 409 asks the reader to confirm',
        method: 'POST',
        paths: [/^\/items\/\d+\/spaces\/remove$/]
    },
    {
        command: 'task.set_home_space',
        label: 'home board',
        held: false,
        why: 'the drawer redraws its boards from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/spaces\/home$/]
    },
    {
        command: 'task.type',
        label: 'convert',
        held: false,
        why: 'the drawer redraws the task from the answer, a milestone losing its start date',
        method: 'POST',
        paths: [/^\/items\/\d+\/type$/]
    },
    {
        // ⚠️ THREE ENTRIES ADDED FOR FOCUS ON THE PHONE, LISTED AND NOT HELD,
        // for `note.*`'s reason (dev-docs/2026-09-23-mobile-focus.md). The
        // web's settings tab redraws from the server, and its timer files an
        // entry only while the page is open and online.
        command: 'focus.preferences',
        label: 'focus settings',
        held: false,
        why: 'the settings tab redraws the stored values after saving',
        method: 'POST',
        paths: [/^\/account\/focus$/]
    },
    {
        command: 'focus.reset',
        label: 'focus settings reset',
        held: false,
        why: 'the settings tab redraws the defaults after resetting',
        method: 'POST',
        paths: [/^\/account\/focus\/reset$/]
    },
    {
        command: 'task.log_time',
        label: 'time worked',
        held: false,
        why: 'the drawer and the timer redraw the total from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/time$/]
    },
    {
        // ⚠️ LISTED AND NOT HELD, for `focus.preferences`' reason: the web's
        // profile tab redraws from the reload after saving
        // (dev-docs/2026-10-04-offline-profile-preferences.md).
        command: 'profile.preferences',
        label: 'profile preferences',
        held: false,
        why: 'the profile tab redraws from the reload after saving',
        method: 'POST',
        paths: [/^\/account\/profile$/, /^\/account\/language$/, /^\/preferences\/rail$/]
    },
    {
        // ⚠️ TWO ENTRIES ADDED FOR THE DESKTOP'S MY TASKS, LISTED AND NOT
        // HELD, for `note.*`'s reason: the web's row settles from the answer
        // (`completed` for a move into a done section, the stored label set).
        command: 'task.place',
        label: 'section',
        held: false,
        why: 'the row reads whether the move completed the task from the answer',
        method: 'POST',
        paths: [/^\/mine\/items\/\d+\/place$/]
    },
    {
        command: 'task.mine_labels',
        label: 'my labels',
        held: false,
        why: 'the row redraws the stored label set from the answer',
        method: 'POST',
        paths: [/^\/mine\/items\/\d+\/labels$/]
    },
    {
        // Pin, snooze, someday (dev-docs/2026-10-12-simpler-surface-features.md
        // D1): listed, not held, the two entries above' reason.
        command: 'task.flags',
        label: 'pin or snooze',
        held: false,
        why: 'the row redraws the stored flags from the answer',
        method: 'POST',
        paths: [/^\/mine\/items\/\d+\/flags$/]
    },
    {
        // Today's top priority and the week's intentions on Home
        // (dev-docs/2026-10-19-home-week-and-day-focus.md, Q11): listed, not
        // held, `home.arrange`'s reason. Devices queue them; the web stays online.
        command: 'day.priority',
        label: "today's top priority",
        held: false,
        why: 'the page re-asks the server after saving',
        method: 'POST',
        paths: [/^\/plan\/priority$/]
    },
    {
        command: 'week.intentions',
        label: "this week's intentions",
        held: false,
        why: 'the page re-asks the server after saving',
        method: 'POST',
        paths: [/^\/plan\/week\/intentions$/]
    },
    {
        // Added for the desktop's field columns (B6); listed and not held,
        // for the two entries above' reason.
        command: 'task.field',
        label: 'field',
        held: false,
        why: 'the drawer and the cell redraw the normalised answer from the reply',
        method: 'POST',
        paths: [/^\/items\/\d+\/fields$/]
    },
    {
        // ⚠️ THREE ADDED FOR THE DESKTOP'S AND THE PHONE'S DRAWER (2s), listed
        // and not held, for the entries above' reason: the web's drawer redraws
        // the people stack and the "waiting for" rows from each answer.
        command: 'task.follow',
        label: 'follow',
        held: false,
        why: 'the drawer redraws the follow button from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/follow$/]
    },
    {
        command: 'task.followers',
        label: 'followers',
        held: false,
        why: 'the drawer redraws the people on the task from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/followers(\/remove)?$/]
    },
    {
        command: 'task.depend',
        label: 'waiting for',
        held: false,
        why: 'the drawer redraws the waiting-for row, and whether it is open, from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/depends-on(\/remove)?$/]
    },
    {
        // ⚠️ THREE ADDED FOR THE PHONE AT WEB PARITY (S1), listed and not
        // held, for the entries above' reason: the web's drawer redraws the
        // repeat line, the approval bar and the time list from each answer.
        command: 'task.repeat',
        label: 'repeat',
        held: false,
        why: 'the drawer redraws how the task repeats from the answer',
        method: 'POST',
        paths: [/^\/items\/\d+\/recurrence$/]
    },
    {
        command: 'task.approve',
        label: 'approval',
        held: false,
        why: 'the drawer reads whether the answer closed the task from the reply',
        method: 'POST',
        paths: [/^\/items\/\d+\/approve$/]
    },
    {
        command: 'time.delete',
        label: 'time removal',
        held: false,
        why: 'the drawer redraws the total from the answer',
        method: 'POST',
        paths: [/^\/time\/\d+\/delete$/]
    },
    {
        // The web's check-in means "today, one more" and redraws from its
        // answer; the phone's `habit.checkin` states a named day's amount.
        command: 'habit.checkin',
        label: 'habit check-in',
        held: false,
        why: 'the habits screen redraws the streak and stash from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+\/checkin$/]
    },
    // The rest of the phone's habit verbs, listed not held: every web caller
    // reloads the screen (or reads the new id) from the answer.
    {
        command: 'habit.create',
        label: 'new habit',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits$/]
    },
    {
        command: 'habit.update',
        label: 'habit edit',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+$/]
    },
    {
        command: 'habit.archive',
        label: 'habit archive',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+\/archive$/]
    },
    {
        command: 'habit.restore',
        label: 'habit restore',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+\/restore$/]
    },
    {
        command: 'habit.note',
        label: 'habit note',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+\/note$/]
    },
    {
        command: 'habit.reorder',
        label: 'habit reorder',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/reorder$/]
    },
    {
        command: 'habit.skip',
        label: 'habit skip',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+\/skip$/]
    },
    {
        command: 'habit.pause',
        label: 'habit pause',
        held: false,
        why: 'the habits screen reloads from the answer',
        method: 'POST',
        paths: [/^\/habits\/\d+\/pause$/]
    },
    {
        // ⚠️ THE EIGHT SECTION VERBS ARE LISTED, NOT HELD. Every web caller
        // reads its answer — a new id to reorder by, a clamped limit, a stored
        // colour — or redraws from the server. The desktop holds all eight: its
        // board and list draw sections from its own mirror.
        command: 'section.create',
        label: 'section',
        held: false,
        why: 'the list and the board redraw from the server after a new section, and a queued one has no id to reorder',
        method: 'POST',
        paths: [/^\/spaces\/\d+\/sections$/]
    },
    {
        command: 'section.rename',
        label: 'section name',
        held: false,
        why: 'the heading keeps what was typed, and a refusal is read out of the answer',
        method: 'POST',
        paths: [/^\/sections\/\d+\/update$/]
    },
    {
        command: 'section.done',
        label: 'done section',
        held: false,
        why: 'the web posts the flag with the name on /update (section.rename); only the phone and desktop queue it alone',
        method: 'POST',
        paths: []
    },
    {
        command: 'section.reorder',
        label: 'section order',
        held: false,
        why: 'a refused drop puts the previous order back from the answer',
        method: 'POST',
        paths: [/^\/spaces\/\d+\/sections\/reorder$/]
    },
    {
        command: 'section.delete',
        label: 'section removal',
        held: false,
        why: 'the list redraws from the server after a delete',
        method: 'POST',
        paths: [/^\/sections\/\d+\/delete$/]
    },
    {
        command: 'section.limit',
        label: 'WIP limit',
        held: false,
        why: 'the badge draws the limit the server stored, which may be clamped',
        method: 'POST',
        paths: [/^\/sections\/\d+\/limit$/]
    },
    {
        command: 'section.colour',
        label: 'section colour',
        held: false,
        why: 'settings draw the colour the server stored',
        method: 'POST',
        paths: [/^\/sections\/\d+\/colour$/]
    },
    {
        command: 'section.description',
        label: 'section description',
        held: false,
        why: 'settings draw the description the server stored',
        method: 'POST',
        paths: [/^\/sections\/\d+\/description$/]
    },
    {
        command: 'section.duplicate',
        label: 'section copy',
        held: false,
        why: 'the dialog follows the copy to the board the answer names',
        method: 'POST',
        paths: [/^\/sections\/\d+\/duplicate$/]
    },
    {
        // The desktop's queued seen mark. The web moves it by opening
        // `/activity` itself, a read nothing queues.
        command: 'activity.seen',
        label: 'activity seen',
        held: false,
        why: 'the page marks itself seen when it is opened online',
        method: 'GET',
        paths: [/^\/activity$/]
    },
    // The phone's and the desktop's saved views, listed not held: the web's
    // picker reads the new id and redraws from the answer.
    {
        command: 'view.create',
        label: 'saved view',
        held: false,
        why: 'the views picker reads the new id from the answer',
        method: 'POST',
        paths: [/^\/spaces\/\d+\/views$/, /^\/mine\/views$/]
    },
    {
        command: 'view.update',
        label: 'saved view edit',
        held: false,
        why: 'the views picker redraws from the answer',
        method: 'POST',
        paths: [/^\/spaces\/\d+\/views\/\d+$/, /^\/mine\/views\/\d+$/]
    },
    {
        command: 'view.delete',
        label: 'saved view removal',
        held: false,
        why: 'the views picker redraws from the answer',
        method: 'POST',
        paths: [/^\/spaces\/\d+\/views\/\d+\/delete$/, /^\/mine\/views\/\d+\/delete$/]
    }
];

/**
 * The API command vocabulary projected from the single browser vocabulary.
 * Queue admission uses this rather than endpoint routes, so a browser can
 * never persist a command the server registry does not recognize.
 */
export const COMMAND_TYPES = new Set(COMMANDS.map(({ command }) => command));

/** Task-id arguments the API resolves from an earlier named task.create. */
export const TASK_REFERENCE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'task.create': ['parent_task_id'],
  'task.complete': ['task_id'],
  'task.reopen': ['task_id'],
  'task.update': ['task_id'],
  'task.schedule': ['task_id'],
  'task.assign': ['task_id'],
  'task.labels': ['task_id'],
  'task.move': ['task_id', 'after_id', 'before_id'],
  'task.delete': ['task_id'],
  'comment.create': ['task_id'],
  'block.create': ['task_id'],
};

/**
 * Controls that are not commands and still work: reading and navigation.
 *
 * ⚠️ THESE ARE THE REASON live() IS NOT SIMPLY THE COMMANDS' OWN LIST.
 * Following a link to another cached page, opening a disclosure, scrolling
 * a pane — none of them writes anything, so none of them has a command, and
 * swallowing them would freeze a page a reader is only trying to read.
 */
export const READING: OfflineLiveEntry[] = [
    { selector: 'a[href]' },
    { selector: '[data-disclose]' },
    // ⚠️ AND THE ROW MENU'S OWN READING, because that panel is governed
    // now (see SURFACES in offline-view.js) and a denylist swallows
    // everything it is not told about — including the entries that write
    // nothing at all. Opening a task, opening it in a tab or a window,
    // starting a focus run on it, copying its link, previewing or
    // downloading a file, opening an event: each is a navigation, a
    // clipboard write or a link that fails exactly as `a[href]` does.
    //
    // ⚠️ THIS LIST IS THE MENU'S NON-WRITES AND NOTHING ELSE. Every other
    // `data-menu-action` posts something, and the ones the outbox holds are
    // named by their own command above. An action added to that menu is
    // swallowed offline until somebody decides which of the two it is,
    // which is the whole shape of the inversion.
    { selector: '[data-menu-action="open"]' },
    { selector: '[data-menu-action="open-focus"]' },
    { selector: '[data-menu-action="new-tab"]' },
    { selector: '[data-menu-action="new-window"]' },
    { selector: '[data-menu-action="copy-link"]' },
    { selector: '[data-menu-action="file-preview"]' },
    { selector: '[data-menu-action="file-download"]' },
    { selector: '[data-menu-action="event-open"]' },
    { selector: '[data-menu-action="event-google"]' },
    { selector: '[data-menu-action="backlog-open"]' },
    { selector: '[data-menu-action="block-open"]' },
    // ⚠️ ADDED ROUND 3, THE SAME "SURFACES WIDENED, LIVE DID NOT" MISS AS
    // `data-mine-inline`/`data-mine-grip` ABOVE — TWO MORE CONTROLS THAT
    // WRITE NOTHING, NOW ON A GOVERNED SCREEN.
    //
    // Home's card fold — `FoldCard.tsx`'s toggle, `data-card-fold` — persists to
    // `window.localStorage` ONLY (`web/app/home/fold.ts`'s own `remember()`); no
    // request is ever made. Every card is handle-less now (no drag arrangement), so
    // this is the one spelling.
    { selector: '[data-home-scope] [data-card-fold]', types: ['click'] },
    // The day sheet's two Show/Hide toggles — the late bar and Coming up's rows —
    // write `fold.ts` alone as well (`late_open`, `soon_open`).
    { selector: '[data-home-scope] [data-late-toggle]', types: ['click'] },
    { selector: '[data-home-scope] [data-soon-toggle]', types: ['click'] },
    // ⚠️ THE MASTHEAD'S TWO BUTTONS, NEWLY INSIDE `[data-home-scope]`. They lived in
    // the app bar, outside every surface, so they worked offline by never being
    // governed; the day sheet draws them in the page, where `offlineShouldSwallow()`
    // would kill them. Both only OPEN a dialog (Add task, Plan with AI) and write
    // nothing themselves.
    { selector: '[data-home-scope] [data-quick-add-open]', types: ['click'] },
    { selector: '[data-home-scope] [data-plan-ai-open]', types: ['click'] },
    // The list's own bulk-select MODE toggle — `MineBulkToggle.tsx`,
    // `data-bulk-toggle` — flips a local boolean (`useMineSelection.ts`'s
    // `enterSelecting()`/`exitSelecting()`, `setSelecting()` alone) and
    // writes nothing either. Portalled into the toolbar
    // (`[data-mine-view-tool-slot]`, outside `[data-mine-list-scope]`'s own
    // subtree) rather than mounted on the list itself — named here instead
    // of scoped, the same way the row menu's own reading entries above are
    // unscoped, because `[data-mine-view-tool-slot]` is chrome shared by
    // every view, not a place this file may claim as one screen's alone.
    //
    // ⚠️ AND THE BAR IT OPENS IS DELIBERATELY NOT NAMED. Once selecting,
    // `MineBulkBar` (portalled the same way) offers real bulk writes —
    // complete/delete/move many tasks at once — that have no command of
    // their own; entering the mode is free, acting on the selection is not,
    // and stays swallowed exactly as an unnamed control should. Likewise
    // `MineSectionDuplicate` (`ListHost.tsx`, portalled to `document.body`):
    // duplicating a whole section is a heavier, answer-reading write in the
    // same family as the row menu's own "Duplicate", already left unheld
    // there for the same reason. Named here, in the one list `SURFACES`'
    // next auditor will read, rather than left to be found as a silent gap.
    { selector: '[data-bulk-toggle]' }
];

/**
 * The outbox's allowlist: one rule per endpoint of every held command.
 *
 * ⚠️ ONE RULE PER PATH, because a rule carries a single pattern — see
 * allow() in offline-outbox.js — and `task.create` has two endpoints.
 */
export function rules(): OfflineRule[] {
    const out: OfflineRule[] = [];

    COMMANDS.forEach(function (command) {
        if (!command.held) {
            return;
        }

        command.paths.forEach(function (pattern) {
            const rule: OfflineRule = {
                method: command.method,
                pattern: pattern,
                label: command.label
            };

            if (command.header) {
                rule.header = command.header;
            }

            if (command.collapse) {
                rule.collapse = true;
            }

            out.push(rule);
        });
    });

    return out;
}

/**
 * The controls a cached page leaves pressable, and for which events.
 *
 * ⚠️ DEDUPLICATED BY SELECTOR, because the tick box performs two commands
 * and would otherwise be asked about twice for every press. Where two
 * commands name one selector with different `types`, the union wins: a
 * control unlocked for a press by one act and for a click by another is
 * unlocked for both, since the swallowing listener cannot tell which act
 * the reader is about to perform.
 */
export function live(): OfflineLiveEntry[] {
    const seen: Record<string, { selector: string; types: string[] | null }> = {};
    const out: Array<{ selector: string; types: string[] | null }> = [];

    function add(entry: OfflineLiveEntry): void {
        // ⚠️ `hasOwnProperty`, NOT A BARE LOOKUP. `seen` is an object
        // literal, so a selector spelled exactly like an Object.prototype
        // member — `constructor`, `toString`, `valueOf` — would find the
        // INHERITED function, be merged into it, and never be pushed: the
        // control would be silently absent from LIVE and stay frozen
        // offline with nothing anywhere saying so. row-template.js guards
        // its own id lookup the same way.
        const already = Object.prototype.hasOwnProperty.call(seen, entry.selector)
            ? seen[entry.selector]
            : null;

        if (!already) {
            seen[entry.selector] = { selector: entry.selector, types: entry.types ? entry.types.slice() : null };
            out.push(seen[entry.selector]);

            return;
        }

        // Either side saying "every event" ends the question.
        if (!already.types || !entry.types) {
            already.types = null;

            return;
        }

        // A local alias so TypeScript keeps the narrowing this loop needs —
        // `already.types` is proven non-null by the guard above, and a
        // closure re-reading the property loses that narrowing where a
        // local `const` does not. No behaviour changes: it is the same
        // array, read and pushed the same way.
        const types = already.types;

        entry.types.forEach(function (type) {
            if (types.indexOf(type) === -1) {
                types.push(type);
            }
        });
    }

    COMMANDS.forEach(function (command) {
        if (!command.held || !command.live) {
            return;
        }

        command.live.forEach(add);
    });

    READING.forEach(add);

    return out.map(function (entry) {
        return entry.types === null
            ? { selector: entry.selector }
            : { selector: entry.selector, types: entry.types.slice() };
    });
}

/**
 * Every command type this page knows, held or not.
 *
 * Read by the test that pins this list against the server's registry.
 */
export function types(): string[] {
    return COMMANDS.map(function (command) { return command.command; });
}

/** `window.TasksOfflineCommands` — the door `web/offline/offline.ts` and `offline-view.js` come through. */
export interface TasksOfflineCommandsApi {
  OPT_IN: string;
  COMMANDS: OfflineCommand[];
  READING: OfflineLiveEntry[];
  rules: typeof rules;
  live: typeof live;
  types: typeof types;
}

const published: TasksOfflineCommandsApi = {
    OPT_IN: OPT_IN,
    COMMANDS: COMMANDS,
    READING: READING,
    rules: rules,
    live: live,
    types: types
};

// ⚠️ GUARDED FOR `typeof window === 'undefined'`, the same rule `web/scroller.ts`
// and `web/timeAmount.ts` state and follow: no app screen is server-rendered
// today, but the guard costs one comparison and is what stops a widened SSR
// glob turning this into a crash instead of a no-op.
if (typeof window !== 'undefined') {
    (window as unknown as { TasksOfflineCommands?: TasksOfflineCommandsApi }).TasksOfflineCommands = published;
}

<?php

namespace App\Services;

use App\Models\TimeBlock;

/**
 * One time block, in the one shape the chip partial reads.
 *
 * The counterpart to {@see CalendarChip::fromTask()} and
 * {@see GoogleEventChip::from()} for the product's own plan against the clock.
 * Same keys as both, because the agenda reads one shape — see the design doc,
 * "Surfaces → 1. The agenda": `DayAgenda` and the shared chip partial stay
 * single-shape by construction.
 *
 * ⚠️ `id` IS NULL, THE SAME GoogleEventChip TRICK. The chip partial draws a
 * null id as a plain span with no `data-task-id` on it. `task-drawer.js`,
 * `calendar-dnd.js`, `calendar-span.js` and `resort.js` — all four deleted
 * 2026-09-18, round 5 — were the scripts that moved, resized or opened a
 * chip by binding `[data-task-id]`; that binding now lives in TypeScript,
 * screen by screen (`web/app/plan/ClockHost.tsx`, `web/app/mine/CalendarHost.tsx`,
 * `web/cursor/row.ts`, `web/menu/row.ts`), and a span with no `data-task-id`
 * is just as inert to all of it. A block is inert to the whole engine by
 * construction, the same as a Google event, with one difference this class
 * also carries: `block_id`, which the partial draws as `data-block-id` — the
 * identity agenda.js (deleted earlier, in round 3) and web/menu/row.ts used to
 * bind for a block's OWN gestures and menu, through endpoints of its own.
 * `web/menu/row.ts`'s menu is unchanged; agenda.js's gestures now belong to
 * each screen's own host (`screens/App/Home.tsx`, `web/app/plan/ClockHost.tsx`,
 * `web/app/mine/CalendarHost.tsx`). Inert to every task engine, live only to
 * what reads `block_id`.
 *
 * ⚠️ PURE. No container, no database, no `__()`: the title on the chip is
 * whatever the caller resolved — a bare block's own words, a task's live
 * title, or the redacted line — the same cut {@see GoogleEventChip::from()}
 * makes for an event with no summary. {@see TimeBlockReader} is where that
 * choice is made, in one batch, because this class draws a hundred chips on a
 * busy day and a `__()` call or a query per chip would be a hundred of them.
 *
 * @package App\Services
 */
final class TimeBlockChip
{
    /**
     * What the calendar calls a row that is a plan rather than a task.
     *
     * Drives `tasks-kind--time_block` in tasks.css — the dashed, tinted look
     * that tells a block apart from a task's solid fill and from a Google
     * event's calendar-coloured spine.
     */
    public const TYPE = 'time_block';

    /**
     * A time block as a chip.
     *
     * @param TimeBlock $block
     * @param string $title Already resolved by the caller: a bare block's own
     *        title, a task's live title, or the redacted line for a task the
     *        owner can no longer see. {@see TimeBlockReader::chips()}.
     * @param string|null $openUrl Where the block's task can be opened, for a
     *        task block whose task this reader can still see. Resolved by the
     *        caller through the SAME visibility batch that resolved the title
     *        — this class stays pure and never routes or queries. Null for a
     *        bare block and for a task the reader has lost sight of, which is
     *        the same null: neither has anywhere to go.
     * @param string|null $focusUrl Where the block's task opens ON THE FOCUS
     *        SCREEN. Resolved by the caller in that same one batch, and null
     *        in exactly the cases `$openUrl` is null — the two are one
     *        visibility answer said twice, never two questions that could
     *        fall out of step.
     * @param int|null $taskId WHICH TASK, for the peek — the drawer takes an
     *        id where the two URLs above take a place. THE THIRD SAYING OF THE
     *        SAME ONE VISIBILITY ANSWER, and null in exactly the cases
     *        `$openUrl` is null: a bare block has no task, and a task this
     *        reader has lost sight of must not have its id put on the page at
     *        all — an id is what the drawer would ask the server for, and
     *        offering a peek that 404s is worse than offering none. Resolved
     *        by the caller off the SAME `$titles` map, never derived here.
     * @param array{id: int, frequency: string, interval: int,
     *        weekdays: string|null, ends_on: string|null}|null $recurrence
     *        THE SERIES THIS BLOCK IS AN OCCURRENCE OF, phase A2, or null for a
     *        block nobody has repeated. Resolved by {@see TimeBlockReader} in one
     *        batched read of the rule table, never here: this class stays pure.
     *
     *        ⚠️ IT IS THE RULE ROW AND NOT THE BLOCK'S OWN `recurrence_id`, and
     *        that is the whole reason it is an argument rather than a read of
     *        `$block`. The badge and the ⋯ rows that act on it must appear
     *        together — A1 refused to draw a ↻ nobody could act on — so the fact
     *        the chip states is "there is a rule here, and here it is", which is
     *        exactly the fact the menu needs to post. A block whose
     *        `recurrence_id` points at a rule this reader cannot read (the
     *        young-table window, a rule deleted underneath the page) therefore
     *        draws no badge, rather than a badge with no series behind it.
     * @param bool $taskTimeable Whether a CLOCK may be started on that task —
     *        the commenter-level right, weaker than the one below.
     * @param bool $taskCompletable WHETHER THE MENU MAY OFFER TO FINISH THAT
     *        TASK FROM HERE — the block names a task this reader can still
     *        see, that task is NOT already done, and their strongest role on
     *        the boards it is on is editor or better. Resolved by
     *        {@see TimeBlockReader} in one batched read, never here: this
     *        class stays pure.
     *
     *        ⚠️ A FOURTH FACT AND NOT A FOURTH SAYING OF THE VISIBILITY
     *        ANSWER. `$openUrl`, `$focusUrl` and `$taskId` are one answer said
     *        three times — present together, absent together — and this one is
     *        narrower than all three: a reader may plan an hour against a task
     *        they may only VIEW, and one whose task is already ticked has
     *        every URL above and nothing left to finish. So it is false in
     *        strictly more cases than `$taskId` is null, and deriving it from
     *        any of them would offer a row the endpoint answers 403 — the menu
     *        lying about itself.
     *
     *        ⚠️ FALSE BY DEFAULT, which is what a caller that has not resolved
     *        it means. The row is simply not drawn, and the plain tick beside
     *        it still is.
     * @return array<string, mixed>
     */
    public static function from(
        TimeBlock $block,
        string $title,
        ?string $openUrl = null,
        ?string $focusUrl = null,
        ?int $taskId = null,
        ?array $recurrence = null,
        bool $taskCompletable = false,
        bool $taskTimeable = false
    ): array {
        return [
            // ⚠️ NULL. See the class docblock — this is the whole of read-only.
            'id' => null,
            // The identity phase 4 binds against; the partial draws it as
            // `data-block-id`. Never `data-task-id` — see the docblock.
            'block_id' => (int) $block->id,
            // Nothing re-sorts an inert chip, but the key is read
            // unconditionally by the partial and a missing one would be a
            // notice on every block.
            'title' => $title,
            'type' => self::TYPE,
            'done' => $block->completed_at !== null,
            // ⚠️ NEUTRAL, NOT A PRIORITY COLOUR. A block carries no priority at
            // all — the plan against the clock is not urgent or not, the way a
            // task is — so it wears the same muted tone the kind icon does
            // rather than borrowing CalendarChip::PRIORITY_COLOUR's default.
            'color' => 'var(--faint)',
            // ⚠️ EXPLICITLY FALSE, not null — and FALSE MEANS "NOT A TASK'S",
            // not "not draggable". Null means "ask the page", and the per-chip
            // edit question is a TASK question a block has no answer to: a
            // block has exactly one reader, its owner, so its gestures are
            // granted off `data-block-id` alone. `agenda.js` and the Blade chip
            // partial used to draw the foot and the ⋯ off that same fact; both
            // are gone (round 5, 2026-09-18 — no `calendar-chip.blade.php`
            // remains), and the React chip hosts read `blockId` off their own
            // props instead. What this false does is keep every TASK
            // affordance — the panel, the task engines — standing down.
            'can_edit' => false,
            // ⚠️ STILL NULL, AND `open_url` IS NOT IT. `url` is what made the
            // (now-deleted) chip partial draw an ANCHOR — its own
            // `@elseif (!empty($chip['url']))` branch — and an anchor is a
            // chip nothing can drag: whichever screen's drag engine holds this
            // chip today (agenda.js's job until round 3 deleted it; now
            // `ClockHost.tsx`/`CalendarHost.tsx`) would be fighting the
            // browser's own navigation on every pointerdown, and
            // `Hold.INTERACTIVE` treats a link as a control that owns its own
            // press. A block has to stay a span.
            'url' => null,
            // ⚠️ WHERE THE MENU'S "Open task" GOES, and nowhere else. The
            // partial draws it as `data-block-open` — never `href`, for the
            // reason above, and never `data-task-id`, which roughly twenty
            // files in this product reach for — the drag engines, the list's
            // own drag, the row cursor, the task menu, `TaskPanelHost.tsx`'s
            // own open — and any one of which would take a block for work
            // with a deadline. The drawer used to be one of them
            // (`task-drawer.js`, deleted 2026-09-18, round 5); its own click
            // is now `TaskPanelHost.tsx`'s `onOpenTask()`. The count is not
            // the point and never was: what matters is that it is every
            // binder there is, and that a block is invisible to all of them by
            // carrying a different attribute rather than by being excluded from
            // each. Null on a bare block and on one whose task this reader has
            // lost: the menu simply omits the row.
            'open_url' => $openUrl,
            // ⚠️ THE SECOND PLACE THE SAME TASK CAN BE REACHED, and it is a
            // SEPARATE key rather than something the menu derives from
            // `open_url`: a focus URL built by chopping an open URL about
            // would be this class deciding what the router's shape is, which
            // is the one thing `open_url`'s own note refuses. The partial
            // draws it as `data-block-focus`; null wherever `open_url` is
            // null, because both come out of one visibility answer.
            'focus_url' => $focusUrl,
            // ⚠️ THE TASK'S ID, AND THE PARTIAL DRAWS IT AS `data-block-task`
            // — NEVER `data-task-id`, which is the whole of this class's
            // identity rule (see the docblock): a score of files bind the
            // second — the drag engines, the list's, the row cursor, the
            // menu, the panel's own open — and a block wearing it
            // would be handed to every one of them the moment it appeared.
            // (Two of that score used to be `task-drawer.js`'s own click and
            // `resort.js`; both are gone — the drawer in round 5, 2026-09-18, resort.js
            // earlier with `/mine`'s Blade fallback (`b2aced05`) — the click is
            // now `TaskPanelHost.tsx`'s `onOpenTask()`, and reordering is
            // spread across the per-screen `*Drag.ts` engines under
            // `resources/js/web/`.)
            // `data-block-task` is bound by exactly two readers and only ever
            // for a PEEK — web/menu/row.ts's "Open task" row, unchanged, and
            // the panel's own open, which answers the same three gestures
            // task-drawer.js's `peekedBlockChip()` used to: a click on Home's
            // block ROW (now `TodayRow.tsx`'s `onPress`), a click on the
            // block's CHIP on a clock (now `ClockHost.tsx`'s `onOpenBlock()`),
            // and the keyboard's Enter/Space on either.
            //
            // ⚠️ THE "ANCHOR" HALF OF THAT USED TO BE THE WHOLE OF IT, and the
            // sentence outlived the fact. Reading it as the rule understates
            // the blast radius of widening what this resolves by a whole
            // gesture and two call sites — which matters here, because this
            // count IS the argument for why emitting the id is safe at all.
            // What has NOT changed is that every one of them is a read.
            //
            // ⚠️ IT IS A THIRD KEY AND NOT A NUMBER SCRAPED OUT OF `open_url`,
            // for the reason `focus_url` gives: parsing an id back out of a
            // route this class did not build would be this class deciding what
            // the router's shape is.
            //
            // ⚠️ NULL WHEREVER `open_url` IS NULL, because it is the same one
            // visibility answer said a third time. A bare block has no task; a
            // task the reader has lost has no id worth drawing, since the peek
            // would only ask the server a question it will answer 404.
            'block_task' => $taskId,
            // ⚠️ AND WHETHER THAT TASK CAN BE FINISHED FROM HERE, which is a
            // NARROWER fact than the id above rather than a fourth saying of
            // it. The partial draws it as `data-block-task-do`, and the menu's
            // "Mark done and complete" row is the only reader: a block whose
            // task is already ticked, or one planned against a task this
            // reader may only view, carries every URL and id above and still
            // has nothing to finish. False on a bare block by construction —
            // the caller resolves it off the same map `block_task` came from,
            // so there is no task here for it to be true about.
            'block_task_do' => $taskCompletable && $taskId !== null,
            // ⚠️ A SECOND, WEAKER RIGHT, AND NOT THE ONE ABOVE. Ticking the
            // task off is an EDITOR's; starting a clock on it is a COMMENTER's
            // — TaskTimeService::startRun() asks for view then comment, and
            // log() asks the same. One flag for both would hide the ▶ from
            // somebody the service accepts, which is the mirror of drawing a
            // control it refuses. Same default and the same reason: a caller
            // that has not resolved it offers nothing.
            'block_task_time' => $taskTimeable && $taskId !== null,
            // ⚠️ A BLOCK NEVER SPANS TWO DAYS — the service clamps every write
            // to end by midnight — so start and due are the SAME date. That
            // also keeps CalendarSpans::isBar() false for a block wherever it
            // might ever be asked, though nothing in this phase asks: blocks
            // never enter CalendarSpans::plan() at all, only the one day's
            // agenda. {@see MyTasksController::mine()}.
            'start' => $block->block_date->format('Y-m-d'),
            'due' => $block->block_date->format('Y-m-d'),
            // ⚠️ `00:00` IS A TIME. clockTime() is the one place that decides
            // whether a chip has a clock, and a block always does — unlike a
            // task or a Google event, `start_time` is never null — so this is
            // never the all-day band's null.
            'time' => CalendarChip::clockTime((string) $block->start_time),
            // ⚠️ REAL, NEVER NULL — a block IS a length (the schema's own
            // rule; see TimeBlock). Routed through CalendarChip::minutes()
            // all the same, so a zero or negative value arriving from
            // somewhere this class does not control degrades to "nobody has
            // said" instead of a zero-height block, the same guard every
            // other chip gets.
            'minutes' => CalendarChip::minutes($block->duration_minutes),
            // A block is personal by construction — its own user_id is the
            // only reader who will ever see it — so there is nobody else's
            // name worth stating.
            'assignee' => null,
            'labels' => [],
            // ⚠️ EMPTY, NOT A DEFAULT — the same reason GoogleEventChip's is:
            // PRIORITY_COLOUR would give a chip with no priority the medium
            // colour, and a block has no priority at all.
            'priority' => '',
            'fields' => [],
            // Nothing here is sortable: an inert chip was never re-placed by
            // resort.js (deleted with `/mine`'s Blade fallback, `b2aced05`), which read
            // `[data-task-id]` — the chip never carried it, so nothing sorts
            // it now either, for the same reason.
            'facts' => [],
            // ⚠️ NULL, DELIBERATELY. A task chip's context is the board it
            // came off and a Google chip's is the calendar it came from; a
            // block has neither — a task-linked block's title already says
            // what it is, and a bare block's title is the reader's own words.
            'context' => null,
            // ⚠️ REAL AT LAST — PHASE A2, and it is read off the RULE the
            // caller resolved rather than off `$block->recurrence_id`. A1 left
            // this hardcoded false on the argument that a ↻ nobody can act on
            // states a fact and offers no way to edit or stop the series; the
            // same argument is why the badge now follows the rule and not the
            // column. Where the rule could not be read — the code-before-migrate
            // window, or a series deleted under an open page — the column may
            // still say "occurrence" while there is nothing for the menu to post
            // to, and drawing the ↻ there would recreate exactly the state A1
            // refused to ship. See the `$recurrence` parameter's own note.
            'repeats' => $recurrence !== null,
            // ⚠️ THE WHOLE RULE, AND THE PARTIAL SPLITS IT IN TWO. `id` becomes
            // `data-block-recurrence` — the identity the menu gates its rows on
            // and posts to, a bare integer that never depends on a parse — and
            // the other four become `data-block-repeat`, a payload the repeat
            // editor opens on. The split is the point: a rule whose shape failed
            // to travel still stops and still edits, it just opens on the
            // defaults.
            //
            // ⚠️ AND IT IS A KEY OF ITS OWN RATHER THAN FOUR. Every other
            // identity on this chip is a scalar the partial draws directly;
            // this one is the only thing here a client re-opens a form on, and
            // four parallel keys would be four chances for a screen to draw
            // three of them.
            //
            // ⚠️ NEVER `recurrence_id` AS A BARE KEY BESIDE `block_id`. The two
            // ids belong to two tables, and the product's whole identity rule is
            // that a script routes on WHICH attribute the server drew — a second
            // flat id here is how one of them ends up in the other's endpoint.
            'recurrence' => $recurrence,
        ];
    }
}

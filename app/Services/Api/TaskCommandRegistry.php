<?php

namespace App\Services\Api;

/**
 * Maps a command's `type` string to the handler that runs it.
 *
 * ⚠️ AN UNKNOWN TYPE IS ALMOST ALWAYS A NEWER CLIENT TALKING TO AN OLDER
 * SERVER, NOT A BUG. The task app ships as an installed build; an app-store
 * release can sit on a device for months queuing commands a server deployed
 * since then has never heard of, and no server-side deploy can retroactively
 * teach that build a type it does not know to send correctly either way. So
 * {@see make()} refuses it per-command and cleanly — {@see CommandFailed::unknownType()}
 * echoes the type back so the client can tell the reader which of its own
 * actions did not make it — and the refusal stops the batch (see
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()}) because
 * the commands queued after it may depend on the one that was refused having
 * happened.
 *
 * @package App\Services\Api
 */
final class TaskCommandRegistry
{
    /** Command type to handler class. */
    public const COMMANDS = [
        'task.create' => Commands\CreateTask::class,
        'task.complete' => Commands\CompleteTask::class,
        'task.reopen' => Commands\ReopenTask::class,
        'task.update' => Commands\UpdateTask::class,
        'task.schedule' => Commands\ScheduleTask::class,
        'task.assign' => Commands\AssignTask::class,
        'task.labels' => Commands\SetTaskLabels::class,
        // Several reminders per task, each person's own — R1 of
        // dev-docs/2026-09-25-multiple-task-reminders.md. `task.labels`'
        // shape: a whole set, idempotent, no temp ids.
        'task.reminders' => Commands\SetTaskReminders::class,
        'task.move' => Commands\MoveTask::class,
        'task.delete' => Commands\DeleteTask::class,

        // ⚠️ THE FIRST TYPE HERE THAT IS NOT ABOUT A TASK, and the prefix
        // is what keeps that legible. `task.` was never a rule — it was
        // the scope of the offline plan's capture-and-triage phase — and
        // the phone could already READ this reader's pinned boards out of
        // the sync feed while having no way to change one. See
        // {@see Commands\PinSpace} for why it takes a state rather than
        // toggling, which is what makes it replay-safe like the nine
        // above it.
        'space.pin' => Commands\PinSpace::class,
        // The rail's drag and Alt+↑/↓, for the desktop — `PinSpace`'s reasons.
        'space.reorder_pins' => Commands\ReorderPins::class,

        // ⚠️ THE FIRST WRITE HERE THAT IS PROSE. Everything above changes a
        // FACT about a task — done, when, who, which board — and is therefore
        // last-write-wins or already-in-that-state under replay. A comment is
        // append-only, which is easier still: there is no previous value to
        // fight over. What it needs instead is a token, and unlike the eight
        // that discard theirs, {@see Commands\CreateComment} requires one.
        'comment.create' => Commands\CreateComment::class,

        // ⚠️ THE THREAD'S OTHER TWO VERBS, ADDED BESIDE THE CREATE RATHER
        // THAN AS A NEW PREFIX. Neither mints — both name a comment that
        // already has a real id, `CreateComment`'s own row once settled or
        // one that arrived off the feed — so neither needs the adoption path
        // a minting command takes; see {@see Commands\UpdateComment} and
        // {@see Commands\DeleteComment} for the rest, including why an edit
        // is refused to anybody but the author while a delete is not.
        'comment.update' => Commands\UpdateComment::class,
        'comment.delete' => Commands\DeleteComment::class,

        // ⚠️ THE FIRST THREE ABOUT A TIME BLOCK, ADDED 2026-09-11 SO THE
        // AGENDA'S DRAG GESTURE SURVIVES GOING OFFLINE — a third prefix,
        // after `task.` and `space.`, and the same argument each of those
        // earned its own: `resources/js/app/offline-commands.js` already
        // sends these three, and a vocabulary named on one transport and not
        // the other is exactly the silence `OfflineCommandVocabularyTest`
        // exists to catch. See {@see Commands\CreateTimeBlock}'s own
        // docblock for the fuller argument, which applies to all three: a
        // `time_block` is Category D in {@see \App\Support\Tenancy\Rls}'s
        // table — personal, `user_id`-scoped, never RLS-protected — so none
        // of the three resolves its id through {@see TaskCommand::task()} or
        // {@see TaskCommand::space()}, and none of them names a task in
        // `taskRefs()` except `block.create`'s own `task_id`, for the reason
        // that class gives.
        //
        // ⚠️ ONE MINTS, TWO CARRY ABSOLUTE FACTS, AND BOTH SHAPES ALREADY
        // HAVE A STORY. `block.create` is idempotent through `client_token`,
        // following {@see Commands\CreateTask} rather than
        // {@see Commands\CreateComment} — see that class's docblock for why.
        // `block.move`/`block.resize` need no token at all: `block_date`,
        // `start_time` and `duration_minutes` are absolute placements, not
        // relative moves or toggles, so a second application lands exactly
        // where the first one did, the same argument {@see Commands\PinSpace}
        // makes for taking a state rather than a toggle.
        'block.create' => Commands\CreateTimeBlock::class,
        'block.move' => Commands\MoveTimeBlock::class,
        'block.resize' => Commands\ResizeTimeBlock::class,
        // Hard, as the web's `/blocks/{block}/delete` — a second application finds nothing and is the same 404.
        'block.delete' => Commands\DeleteTimeBlock::class,
        // A state, not a toggle — `TaskTimeBlockService::complete()`; replay lands where the first did.
        'block.complete' => Commands\CompleteTimeBlock::class,

        // ⚠️ THE FIRST TYPE ABOUT A FILE RATHER THAN THE TASK CARRYING IT. The
        // sync feed already sends `attachments` whole (see TaskSyncFeed's own
        // docblock) and the phone can already list and upload one — this is
        // the missing other half, following the same `noun.verb` pattern as
        // `space.pin` and `comment.create` rather than crowding `task.*`.
        // Replay-safe the way `task.delete` is: see Commands\DeleteAttachment.
        'attachment.delete' => Commands\DeleteAttachment::class,

        // ⚠️ THE SIXTH PREFIX — after `task.`, `space.`, `comment.`, `block.`
        // and `attachment.` — AND THE FIRST WHOSE SERVER HALF HAD TO BE
        // WRITTEN RATHER THAN ALREADY EXISTING. Every prefix above arrived
        // because the sync feed was already sending rows a client could read
        // and not change — `pins`, the thread, the day's blocks, the files —
        // and each of them found its handler either built or one service call
        // away. `notes` and `note_folders` have ridden that feed since Phase 6
        // and every client of it has been a READER; these three are the verb,
        // and they are the most permanent thing in this file per surface
        // bought, which is why they were ranked where they were rather than
        // first.
        //
        // ⚠️ ONE MINTS, AND IT MINTS A NOTE RATHER THAN A TASK — the same
        // shape `comment.create` and `block.create` have, and the same
        // consequence: {@see TaskCommand::mintsTask()} stays false, so
        // {@see \App\Http\Controllers\Api\TaskCommandController::store()}
        // refuses a `temp_id` on it and the new id comes back in the create's
        // own answer as `note_id`. Reconciliation is therefore by
        // `client_token` alone, which `uq_notes_client_token` makes global
        // exactly as `tasks.client_token` is — so this create follows
        // {@see Commands\CreateTask} rather than {@see Commands\CreateComment}:
        // the token stays nullable, because a note written twice is a
        // duplicate somebody can see and delete rather than an unreadable
        // thread.
        //
        // ⚠️ THE OTHER TWO STATE ABSOLUTE VALUES. `note.update` carries
        // `title`, `body` and `folder_id` — each a value rather than a delta,
        // and each written only when the command actually carried it — and
        // `note.delete` is soft and 404s on its second application, which is
        // `task.delete`'s own story. None of the three resolves an id through
        // {@see TaskCommand::task()}: a note belongs to a BOARD, so the two
        // that name one go through {@see TaskCommand::note()}, which is
        // `Note::visibleTo()` plus the board's tenant.
        'note.create' => Commands\CreateNote::class,
        'note.update' => Commands\UpdateNote::class,
        'note.delete' => Commands\DeleteNote::class,
        // `note.pin` — an absolute value, not a toggle, `TaskNoteService::
        // pin()`'s own rule: the same edit right that writes the note, never
        // ownership. `updated_at` stays deliberately untouched; the sync feed
        // reads `notes.touched_at` instead (its own trigger, bumped on any
        // write the caller did not itself set), which is how a pin now
        // reaches a second device — see `Commands\PinNote`.
        'note.pin' => Commands\PinNote::class,

        // ⚠️ THE SEVENTH PREFIX, AND PERSON-SCOPED LIKE `block.*` RATHER THAN
        // TASK-SHAPED LIKE EVERYTHING ELSE. `home_preferences` and
        // `home_space_cards` are Category D — never RLS-protected — so
        // neither handler resolves a row through `TaskCommand::task()` or
        // `space()`; the actor's own id is the whole scope. Added for the
        // desktop's own Home screen to sync the same arrangement the web's
        // `POST /preferences/home` and `/preferences/home/reset` already
        // write — see {@see Commands\ArrangeHome} and {@see Commands\ResetHome}
        // for the rest.
        'home.arrange' => Commands\ArrangeHome::class,
        'home.reset' => Commands\ResetHome::class,

        // ⚠️ THE DRAWER'S ⋯ MENU AND THE THREAD'S REACTIONS, FOR THE PHONE
        // (dev-docs/2026-09-22-mobile-reactions-and-task-menu.md). None
        // mints; each states a wanted state, so a replay lands where the
        // first one did. `comment.react` takes `on` rather than toggling for
        // `space.pin`'s reason.
        'comment.react' => Commands\ReactToComment::class,
        'task.link_space' => Commands\LinkTaskSpace::class,
        'task.unlink_space' => Commands\UnlinkTaskSpace::class,
        'task.set_home_space' => Commands\SetTaskHomeSpace::class,
        'task.type' => Commands\ConvertTaskType::class,

        // ⚠️ FOCUS ON THE PHONE (dev-docs/2026-09-23-mobile-focus.md). The
        // two `focus.*` are person-scoped like `home.*` — `focus_preferences`
        // is keyed by user and never RLS-protected — and state a whole value,
        // so a replay lands where the first one did. `task.log_time` follows
        // the row through `task()` and requires the `client_token` that makes
        // a resend one entry; see {@see Commands\LogTaskTime}.
        'focus.preferences' => Commands\SetFocusPreferences::class,
        'focus.reset' => Commands\ResetFocusPreferences::class,
        'task.log_time' => Commands\LogTaskTime::class,

        // ⚠️ HOME'S TWO ROWS (dev-docs/2026-10-19-home-week-and-day-focus.md):
        // today's top priority and the week's intentions. Person-scoped like
        // `focus.*`, each a whole state, so a replay lands where the first did
        // (`day.priority` on the day it names).
        'day.priority' => Commands\SetDayPriority::class,
        'week.intentions' => Commands\SetWeekIntentions::class,

        // ⚠️ THE READER'S OWN LANGUAGE, REGION AND ZONE, FOR THE DESKTOP
        // (dev-docs/2026-10-04-offline-profile-preferences.md). Person-scoped like
        // `focus.*`, and the same write as `PATCH /api/v1/profile`; a body names
        // only what changed and a replay lands where the first one did.
        'profile.preferences' => Commands\SetProfilePreferences::class,

        // ⚠️ THE READER'S OWN MY TASKS ARRANGEMENT, FOR THE DESKTOP
        // (dev-docs/2026-09-23-desktop-mine-unified-list.md B1b). Both write
        // person-scoped rows (`mine_links`, `mine_label_task`) through the
        // web's own `MineVocabulary`, and both state a whole state — a
        // section, a label set — so a replay lands where the first one did.
        'task.place' => Commands\PlaceTask::class,
        'task.mine_labels' => Commands\SetMineLabels::class,
        // Pin, snooze, someday — the reader's own (dev-docs/2026-10-12-simpler-surface-features.md D1).
        'task.flags' => Commands\SetTaskFlags::class,
        // A board's custom field answered on a task, through the web's own
        // `TaskFieldService::setValue()` (B6). A whole value, last write wins.
        'task.field' => Commands\SetTaskField::class,
        // ⚠️ THE DRAWER'S FOLLOWERS AND "WAITING FOR", FOR THE DESKTOP AND THE
        // PHONE (dev-docs/2026-09-23-desktop-screens-parity.md 2s). One command
        // per web endpoint pair, each stating a wanted state (`on`) through the
        // web's own service calls, so a replay lands where the first one did.
        'task.follow' => Commands\FollowTask::class,
        'task.followers' => Commands\SetTaskFollower::class,
        'task.depend' => Commands\DependOnTask::class,
        // ⚠️ THE PHONE AT WEB PARITY (dev-docs/2026-09-23-mobile-web-parity.md
        // D1, D5, D20). `task.repeat` and `task.approve` state a whole state
        // through the web's own services; `time.delete` is `task.delete`'s
        // story — soft, so a second application 404s rather than acting twice.
        'task.repeat' => Commands\RepeatTask::class,
        'task.approve' => Commands\ApproveTask::class,
        'time.delete' => Commands\DeleteTimeEntry::class,
        // Habits (C, D14/D15): person-scoped like `focus.*`, an absolute amount
        // for a named day, so a replay lands on the day it names.
        'habit.checkin' => Commands\CheckInHabit::class,
        // The rest of `/habits`' writes, each a state: `habit.create` mints a
        // habit (its id comes back as `habit_id`) behind a required
        // `client_token`; skip and note name their day. Unchecking is
        // `habit.checkin` with a smaller amount.
        'habit.create' => Commands\CreateHabit::class,
        'habit.update' => Commands\UpdateHabit::class,
        'habit.archive' => Commands\ArchiveHabit::class,
        'habit.restore' => Commands\RestoreHabit::class,
        'habit.note' => Commands\NoteHabit::class,
        'habit.reorder' => Commands\ReorderHabits::class,
        'habit.skip' => Commands\SkipHabit::class,
        'habit.pause' => Commands\PauseHabit::class,

        // A board's sections — `SpaceSettingsController`'s section routes,
        // queued for the desktop's board and list (batch 3c). `section.create`
        // mints a section, not a task: its id comes back as `section_id`.
        'section.create' => Commands\CreateSection::class,
        'section.rename' => Commands\RenameSection::class,
        'section.done' => Commands\SetSectionDone::class,
        'section.reorder' => Commands\ReorderSections::class,
        'section.delete' => Commands\DeleteSection::class,
        'section.limit' => Commands\SetSectionLimit::class,
        'section.colour' => Commands\SetSectionColour::class,
        'section.description' => Commands\SetSectionDescription::class,
        'section.duplicate' => Commands\DuplicateSection::class,
        // The activity record's seen mark (dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md
        // D5): person-scoped like `focus.*`, and it never moves backwards.
        'activity.seen' => Commands\MarkActivitySeen::class,
        'space.visit' => Commands\VisitSpace::class,
        'space.visits.forget' => Commands\ForgetSpaceVisits::class,
        // The reader's saved views (dev-docs/2026-09-24-mine-views-menu.md).
        // `view.create` mints a view, not a task: its id comes back as `view_id`.
        'view.create' => Commands\CreateView::class,
        'view.update' => Commands\UpdateView::class,
        'view.delete' => Commands\DeleteView::class,
    ];

    /**
     * The handler for a command type.
     *
     * @param string $type
     * @return TaskCommand
     * @throws CommandFailed When `$type` is not a key of {@see COMMANDS}.
     */
    public function make(string $type): TaskCommand
    {
        $class = self::COMMANDS[$type] ?? null;

        if ($class === null) {
            throw CommandFailed::unknownType($type);
        }

        return app($class);
    }

    /**
     * Whether this server has a handler for `$type` at all.
     *
     * ⚠️ SEPARATE FROM {@see mints()} ON PURPOSE. An unrecognised type must
     * stay a PER-COMMAND refusal made in the dispatch loop (see this class's
     * docblock); an envelope check that resolved handlers eagerly would turn
     * one unknown command into a whole-batch 4xx and tell the client that the
     * commands around it had failed too.
     *
     * @param string $type
     * @return bool
     */
    public function knows(string $type): bool
    {
        return array_key_exists($type, self::COMMANDS);
    }

    /**
     * Whether a command of this type can bring a NEW task into being, and so
     * may carry a `temp_id` for later commands to name.
     *
     * @param string $type
     * @return bool False for a type this server does not know.
     */
    public function mints(string $type): bool
    {
        return $this->knows($type) && $this->make($type)->mintsTask();
    }

    /**
     * Every type this server knows how to run — for a test, and for a future
     * discovery endpoint a client could use to ask before it queues.
     *
     * @return array<int, string>
     */
    public function types(): array
    {
        return array_keys(self::COMMANDS);
    }
}

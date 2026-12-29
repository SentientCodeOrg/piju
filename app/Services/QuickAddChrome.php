<?php

namespace App\Services;

/**
 * The quick-add box's own vocabulary — the seventy-three words
 * `resources/views/app/partials/quick-add.blade.php`,
 * `resources/views/app/partials/quick-add-pick.blade.php` and
 * `resources/js/web/quickAdd/box.ts` produced between them until round 4b-ii
 * deleted all three, plus the twenty-eight parser spellings the parser matches
 * against. {@see SearchChrome} is this class's own precedent — round 4b-i
 * built it for the search overlay — so read that docblock first; this one
 * states only where quick add's arithmetic differs, and it differs in three
 * ways.
 *
 * ⚠️ THE FIRST: THREE CHANNELS CARRY THESE WORDS, AND ONLY ONE IS REACHABLE
 * FROM A BROWSER. `PijuT`/`t()` reads the `js` group of `lang/{locale}/app.php`
 * and nothing else. Counted in PHP against `lang/en/app.php`, not assumed:
 *
 *   - **46 come from the `js` group.** Six of them the Blade already writes as
 *     `__('app.js.…')` — `quick_add_title`, `quick_add_placeholder`,
 *     `quick_add_clear`, `quick_add_note_placeholder`, `quick_add_note_keys`
 *     and `board_no_match` — and the other 40 `box.ts` asks for at runtime
 *     through `t()`.
 *   - **26 come from ROOT level**, written by the two partials through
 *     `__('app.…')`: `quick_add_files_hint`, `space`, `search_pick_filter`,
 *     `clear_priority`, `no_labels`, `no_sections`, `quick_today`,
 *     `quick_tonight`, `quick_tomorrow`, `quick_in_a_week`, `previous_month`,
 *     `this_month`, `next_month`, `due_time`, `duration`, `repeat`,
 *     `clear_date`, `clear_time`, `attachment_drop_lead`,
 *     `attachment_drop_limit`, `description`, `add_task`, `due`, `priority`,
 *     `add_label_short` and `section`. Fourteen of those exist at root ALONE,
 *     so a browser `t()` for any of them renders the literal lang key in every
 *     locale — and no guard in this repository says so:
 *     `TasksTranslationsTest`'s js-group scan globs `resources/js/app/*.js`, so
 *     it never opened `box.ts` either.
 *   - **1 is a Laravel JSON short-key**, `__('Close')`. There is no
 *     `lang/en.json`, so English falls through to the literal while
 *     `lang/it.json` and `lang/es.json` answer from their own files.
 *     `Chrome::bottom()`'s own `'close' => __('Close')` is the precedent for
 *     calling it exactly this way.
 *
 * 46 + 26 + 1 = 73, which is the number of members
 * `resources/js/ui/app/quickAdd/quickAddView.ts` declares.
 *
 * ⚠️ THE SECOND DIFFERENCE: EACH WORD TAKES THE CHANNEL THE LIVE
 * IMPLEMENTATION READS TODAY, which is NOT the rule {@see SearchChrome}
 * follows. That class takes the ROOT copy even for the three keys that exist in
 * both groups, on the argument that one source of truth beats two that agree by
 * coincidence. It could: all three of its duplicated keys hold the SAME string
 * in both groups. Quick add has one that does not.
 *
 * `repeat_weekdays` is ROOT "Every weekday" and `js` "Every weekday (Mon –
 * Fri)". `box.ts:394` names the key `repeat_weekdays` and `box.ts:3322` reads
 * it with `t()`, so the repeat row on screen says "Every weekday (Mon – Fri)"
 * today, in English and in every locale. **This class takes the `js` spelling**
 * — a port that silently shortened a label on its way across would be a
 * behaviour change riding along with a move. It is one of exactly five keys in
 * the whole file whose two copies disagree (351 keys exist in both groups; the
 * others are `no_activity`, `access`, `drag_hint` and `new_label`, and none of
 * those is on this list). Its four siblings `repeat_daily`/`weekly`/`monthly`/
 * `yearly` and the four `priority_*` also exist in both groups with identical
 * strings, and take `app.js.` too — so the whole runtime block comes from the
 * one channel `t()` reads, rather than from a channel chosen key by key.
 *
 * ⚠️ THE THIRD: `quickWords()` IS NOT A LABEL AND DOES NOT BELONG IN
 * `labels()`. It is the `app.quick_add_words` ARRAY — twenty-eight parser
 * spellings, `tomorrow => "tomorrow|tmrw"` and the rest — which the parser
 * matches against and two pickers write FROM, so that a date the box composes
 * is a date the box can read back. Today it reaches the browser as
 * `window.TASKS_QUICK_WORDS`, stamped by a `<script>` at
 * `quick-add.blade.php:301-306`. **That writer died with the partial in round
 * 4b-ii**, and nothing in this repository would have reported it: every sigil
 * spelling would simply have stopped matching, silently. It ships from its own
 * method beside `labels()`, for
 * {@see SearchChrome::urls()}'s reason — a method called `labels()` returning
 * an array of arrays among seventy-three strings would be the one entry a reader
 * has to stop and ask about.
 *
 * ⚠️ AND `duration_unit_hour`/`duration_unit_minute` TRAVEL HERE TOO, though
 * `PijuT` could reach both. An earlier draft of this class left them off on
 * that argument, and the argument answers the wrong question: the date panel
 * is Tier A and cannot call `t()` at all, so the two words have to arrive as
 * props whatever channel would have reached them. Splitting them onto a second
 * one only meant that `durationLabel()` — whose `units` parameter is REQUIRED
 * precisely so no view invents `h`/`m` for itself — was fed English by
 * whichever caller forgot, and "1h 30m" and "1h 30min" were the same box on
 * two different screens.
 *
 * ⚠️ AND `attachment_drop_limit` ARRIVES ALREADY INTERPOLATED, with
 * `config('tasks.attachment_max_mb', 25)` spent here exactly as
 * `quick-add.blade.php:291` spends it. The megabyte number is a server fact
 * settled before the page renders; the view never sees it and must never try to
 * substitute one. Every OTHER placeholder in this bundle — `:board`, `:count`,
 * `:name`, `:done`, `:total`, `:failed`, `:error`, `:mb` is the only one that
 * is not — travels LITERAL, because its value is decided in the browser after
 * the server has stopped speaking. `ChromeBadge.title` states the same
 * contract for the activity count.
 *
 * ⚠️ ONE BUNDLE, NOT ONE PER SURFACE — {@see SearchChrome}'s own argument
 * restated, and stronger here. The box opens from the app bar on every screen
 * in the product, from `q`, from Home's own button and from two React
 * mastheads; a bundle sent per surface is a bundle the fourth surface would
 * have forgotten.
 *
 * ⚠️ WIRED INTO `Chrome::dialogs()` BY ROUND 4b-ii's SECOND COMMIT, AND THE
 * TWO HALVES HAD TO BE SEPARATE. Commit A added the React box and deleted
 * nothing, because `resources/js/web/quickAdd/box.ts` and
 * `resources/js/web/chrome/quickAddStore.ts` both assign `window.TasksQuickAdd`
 * bare: with the partial still standing the winner would have been whichever
 * the document ran last, which is exactly what bit round 4a on four dialogs.
 * Commit B — the flip — mounts `QuickAddHost` from `Shell.tsx`, adds
 * `'quickAdd' => [...]` to {@see Chrome::dialogs()}, widens `ChromePropsTest`'s
 * `dialogs` assertion and deletes both partials and `box.ts` in ONE change.
 * This class has been read since that commit.
 *
 * @package App\Services
 */
final class QuickAddChrome
{
    /**
     * Every word the box is drawn with — 46 from the `js` group, 26 from root
     * level, and `close` from `lang/{locale}.json`. See this class's own
     * docblock for why each one takes the channel it does.
     *
     * The order is `QuickAddLabels`'s own declaration order, which is the
     * order {@see \Tests\Feature\QuickAddLabelsAgreeTest} compares against.
     *
     * @return array<string, string>
     */
    public static function labels(): array
    {
        return [
            // ── the head ────────────────────────────────────────────────
            'title' => __('app.js.quick_add_title'),
            'titleMany' => __('app.js.quick_add_title_many'),
            'removeLine' => __('app.js.quick_add_remove_line'),
            'placeholder' => __('app.js.quick_add_placeholder'),
            'placeholderTasks' => __('app.js.quick_add_placeholder_tasks'),
            'filesHint' => __('app.quick_add_files_hint'),
            'moreOptions' => __('app.js.quick_add_more_options'),
            'attachment' => __('app.js.quick_add_attachment'),
            'clear' => __('app.js.quick_add_clear'),
            // ⚠️ THE THIRD CHANNEL — a dotless key, resolved against
            // `lang/{locale}.json` rather than `lang/{locale}/app.php`. There
            // is no `lang/en.json` in this repository, so English falls
            // through to the key itself, which is already correct English.
            'close' => __('Close'),

            // ── the note ────────────────────────────────────────────────
            'notePlaceholder' => __('app.js.quick_add_note_placeholder'),
            'note' => __('app.description'),

            // ── the foot ────────────────────────────────────────────────
            'addTask' => __('app.add_task'),
            'addTasks' => __('app.add_tasks'),
            'submitKeys' => __('app.js.quick_add_note_keys'),

            // ── the five pickers, as their pills read when nothing is chosen
            'pickDate' => __('app.due'),
            'pickPriority' => __('app.priority'),
            'pickLabel' => __('app.add_label_short'),
            'pickSection' => __('app.section'),
            'pickBoard' => __('app.space'),
            'pickAssignee' => __('app.assignee'),

            // ── the panels ──────────────────────────────────────────────
            'pickFilter' => __('app.search_pick_filter'),
            'boardNoMatch' => __('app.js.board_no_match'),
            'clearPriority' => __('app.clear_priority'),
            'noLabels' => __('app.no_labels'),
            'noSections' => __('app.no_sections'),

            // ── the date panel's quick row ──────────────────────────────
            'quickToday' => __('app.quick_today'),
            'quickTonight' => __('app.quick_tonight'),
            'quickTomorrow' => __('app.quick_tomorrow'),
            'quickInAWeek' => __('app.quick_in_a_week'),

            // ── the calendar ────────────────────────────────────────────
            'previousMonth' => __('app.previous_month'),
            'thisMonth' => __('app.this_month'),
            'nextMonth' => __('app.next_month'),

            // ── the three rows under the calendar ───────────────────────
            'dueTime' => __('app.due_time'),
            'duration' => __('app.duration'),
            'repeat' => __('app.repeat'),

            // ⚠️ ONE BUTTON, TWO WORDS, SWAPPED AT RUNTIME. The Blade carries
            // both on `data-qa-word-date`/`data-qa-word-time`
            // (`quick-add-pick.blade.php:259-260`) and swaps the text as the
            // sentence gains or loses an hour (`box.ts:3166`). Two members,
            // never one with a verb.
            'clearDate' => __('app.clear_date'),
            'clearTime' => __('app.clear_time'),

            // ── the drop overlay ────────────────────────────────────────
            'dropLead' => __('app.attachment_drop_lead'),
            // ⚠️ ALREADY INTERPOLATED — see this class's own docblock.
            'dropLimit' => __('app.attachment_drop_limit', [
                'mb' => (int) config('tasks.attachment_max_mb', 25),
            ]),

            // ── the 40 words `box.ts` asks for at runtime, all `js`-group ─
            'filesNone' => __('app.js.quick_add_files_none'),
            'saveFailed' => __('app.js.save_failed'),
            'undo' => __('app.js.quick_add_undo'),
            'undone' => __('app.js.quick_add_undone'),
            'undoFailed' => __('app.js.quick_add_undo_failed'),
            'openTask' => __('app.js.quick_add_open_task'),
            'vocabularyFailed' => __('app.js.quick_add_vocabulary_failed'),
            'repeatUnavailable' => __('app.js.quick_add_repeat_unavailable'),
            'boardsFailed' => __('app.js.quick_add_boards_failed'),
            'useNoteLine' => __('app.js.quick_add_use_note_line'),
            'noName' => __('app.js.quick_add_no_name'),
            'nameInNote' => __('app.js.quick_add_name_in_note'),
            'noWritableSpace' => __('app.js.no_writable_space'),
            'pasteSplit' => __('app.js.quick_add_paste_split'),
            'uploading' => __('app.js.uploading'),
            'uploadingCount' => __('app.js.uploading_count'),
            'saved' => __('app.js.quick_add_saved'),
            'uploadPartial' => __('app.js.upload_partial'),
            'remove' => __('app.js.quick_add_remove'),
            'createLabel' => __('app.js.quick_add_create_label'),
            'labels' => __('app.js.quick_add_labels'),
            'sectionDone' => __('app.js.quick_add_section_done'),
            'split' => __('app.js.quick_add_split'),
            'splitStopped' => __('app.js.quick_add_split_stopped'),
            'splitDone' => __('app.js.quick_add_split_done'),
            'assigneeDropped' => __('app.js.quick_add_assignee_dropped'),
            'sectionDropped' => __('app.js.quick_add_section_dropped'),
            'labelDropped' => __('app.js.quick_add_label_dropped'),

            // ⚠️ THE `js` SPELLING, AND `repeat_weekdays` IS WHY — see this
            // class's own docblock. Its ROOT copy reads "Every weekday" and
            // its `js` copy "Every weekday (Mon – Fri)", and the second is
            // what the repeat row says today.
            'repeatDaily' => __('app.js.repeat_daily'),
            'repeatWeekly' => __('app.js.repeat_weekly'),
            'repeatMonthly' => __('app.js.repeat_monthly'),
            'repeatYearly' => __('app.js.repeat_yearly'),
            'repeatWeekdays' => __('app.js.repeat_weekdays'),
            'repeatNone' => __('app.js.repeat_none'),

            'priorityUrgent' => __('app.js.priority_urgent'),
            'priorityHigh' => __('app.js.priority_high'),
            'priorityMedium' => __('app.js.priority_medium'),
            'priorityLow' => __('app.js.priority_low'),

            // ⚠️ THE TWO WORDS A LENGTH IS SPELT WITH, and they are not the
            // same in every locale: English `m`, Italian and Spanish `min`.
            // `durationLabel()` takes them as a REQUIRED argument — see this
            // class's own docblock.
            'durationUnitHour' => __('app.js.duration_unit_hour'),
            'durationUnitMinute' => __('app.js.duration_unit_minute'),

            // ── suggestions, and the ✕ on a parsed token ───────────────
            'suggestionsHeading' => __('app.js.quick_add_suggestions_heading'),
            'keepText' => __('app.js.quick_add_keep_text'),
            // `:when` travels literal: the box finishes it from the parse.
            'reminderChip' => __('app.js.quick_add_reminder_chip'),
        ];
    }

    /**
     * The twenty-eight spellings the parser matches against —
     * `app.quick_add_words`, the table `window.TASKS_QUICK_WORDS` carried
     * until round 4b-ii deleted the `<script>` that stamped it. It rides on
     * the `quickAdd` bundle now, and nothing reads that global any more:
     * {@see \Tests\Feature\QuickAddLabelsAgreeTest} holds both Tier B files to
     * that, because a reader left behind would find `undefined` and every
     * sigil would stop matching with no error anywhere.
     *
     * ⚠️ CAST, BECAUSE `__()` HANDS BACK THE ARRAY ITSELF FOR A KEY WHOSE
     * VALUE IS ONE — and hands back the KEY, a string, when the key is missing.
     * The cast is what stops a renamed key shipping `['app.quick_add_words']`
     * to the browser as a one-entry table where every sigil silently stops
     * matching. {@see \Tests\Feature\QuickAddLabelsAgreeTest} asserts the count
     * and three of the spellings for the same reason.
     *
     * @return array<string, string>
     */
    public static function quickWords(): array
    {
        /** @var array<string, string> $words */
        $words = (array) __('app.quick_add_words');

        return $words;
    }
}

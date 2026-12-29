<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One sentence somebody wrote on Monday about what the week is for.
 *
 * See dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. An
 * intention is a SENTENCE, not a query and not a task: there is no task id on
 * this row, nothing joins it to `tasks`, and `held` is checked by the reader's
 * own hand in the closing drawer rather than derived from anything finished.
 * Checking is the drawer's own state; an intention was never a task.
 *
 * ⚠️ ALWAYS THE OWNER'S OWN — {@see WeekClose}'s access model, verbatim.
 * Every read and write in {@see \App\Services\TaskWeekCloseService} is
 * `WHERE user_id = ?`.
 *
 * ⚠️ `position` IS THE ROW'S IDENTITY, not a sort hint, and the service writes
 * 1..5 contiguously. `UNIQUE(user_id, monday, position)` is what lets "replace
 * the list" be a set of small updates instead of a delete-and-reinsert that
 * would reset every `created_at` on every edit — and it is what
 * {@see \App\Services\TaskWeekCloseService::putIntentions()} matches
 * `held` on.
 *
 * ⚠️ TIMESTAMPS ON, UNLIKE ITS TWO CLOSE-LEDGER SIBLINGS. The proposal argues
 * it: a close is written once and `closed_at` is the whole record, while an
 * intention is edited all week, so `updated_at` is a real second fact here
 * rather than a second clock disagreeing with the first.
 *
 * ⚠️ `monday` IS `date:Y-m-d` AND THE RAW COLUMN STAYS A PLAIN STRING —
 * {@see WeekClose}'s reasoning, and the two tables are only ever read
 * against each other by that string.
 *
 * @property int $id
 * @property int $user_id
 * @property \Illuminate\Support\Carbon $monday
 * @property int $position
 * @property string $title
 * @property bool $held
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static WeekIntention|null find(mixed $id)
 *
 * @package App\Models
 */
class WeekIntention extends Model
{
    protected $table = 'week_intentions';
    protected $guarded = ['id'];

    protected $casts = [
        'user_id' => 'integer',
        'monday' => 'date:Y-m-d',
        'position' => 'integer',
        'held' => 'boolean',
    ];
}

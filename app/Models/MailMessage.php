<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One message the tasks mailbox has already decided about.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. Two jobs, and
 * the second is the one that gets forgotten: it is the idempotency key that
 * stops a re-poll or a re-forward minting twins, AND it is the only trace a
 * message that became nothing leaves. Ticketing has no such table, which is why
 * a letter its loop guards ate could be found in no row and no log —
 * {@see \App\Services\Ticketing\InboundMailService} says so at length.
 *
 * ⚠️ `user_id = 0` MEANS THE TOKEN MATCHED NOBODY. The migration explains why it
 * is a sentinel rather than NULL: MySQL treats two NULLs in a unique index as
 * distinct, so a nullable column would let the same unmatched message be logged
 * again on every poll for ever.
 *
 * ⚠️ `task_id` MAY DANGLE, ON PURPOSE. There is no foreign key and no cascade:
 * `tasks:purge-deleted` hard-deletes a task ninety days after it was binned, and
 * a cascade would take this row with it — so the next re-forward of that message
 * would mint a second task. The ledger outlives what it points at.
 *
 * ⚠️ `reason` IS SET BESIDE A `task_id` TOO. `attachments_dropped` records a task
 * that WAS created from a message carrying files V1 does not keep, which is how
 * the proposal wants that gap measured before it is built. Read the two columns
 * together: no task and a reason is a skip; both is a task that arrived
 * incomplete.
 *
 * ⚠️ ONE ROW IS NOT ALWAYS A FINISHED DECISION. {@see REASON_ERROR} is
 * PROVISIONAL: it says handling this message threw and it will be tried again,
 * and it is UPDATED in place by whatever the message eventually becomes.
 * `UNIQUE(user_id, message_id)` is what forces that shape — there is one row
 * per letter per person, so a decision replaces a provisional row rather than
 * sitting beside it. Only {@see REASON_ERROR_FINAL} is a failure that has been
 * given up on.
 *
 * ⚠️ NO TIMESTAMPS, AND `attempts` IS THE ONE THING THAT CHANGES. `received_at`
 * is the message's own clock and the only one anybody asks this row about. A row
 * is written once and edited only while it is provisional, which is a state
 * `reason` already names.
 *
 * @property int $id
 * @property int $user_id
 * @property string $message_id
 * @property int|null $task_id
 * @property string|null $reason
 * @property int $attempts
 * @property \Illuminate\Support\Carbon $received_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static MailMessage|null find(mixed $id)
 * @method static MailMessage create(array $attributes)
 *
 * @package App\Models
 */
class MailMessage extends Model
{
    /** The token matched no admin — the message is a stranger's, or a stale address. */
    public const REASON_UNMATCHED = 'unmatched';

    /** The token matched, but its owner has switched their address off. */
    public const REASON_DISABLED = 'disabled';

    /**
     * PROVISIONAL: handling this message threw, and it will be tried again.
     *
     * ⚠️ THE ONE REASON THAT IS NOT A DECISION, and the one row that is not
     * final. `attempts` counts how many times; the row is updated in place by
     * whatever the message eventually becomes, and
     * {@see \App\Services\Mail\TasksInboundMailService::handleMessage()}
     * reads `reason` before believing a row and deliberately does not treat this
     * one as "decided about" — if it did, the first failure would be permanent
     * and the retry would never happen.
     */
    public const REASON_ERROR = 'error';

    /**
     * The poison-message cap: tried
     * {@see \App\Services\Mail\TasksInboundMailService::MAX_ATTEMPTS}
     * times, given up on, and the source told to move past it.
     *
     * ⚠️ A ROW RATHER THAN A LOG LINE, which is this table's whole argument.
     * Without it the only trace of a letter nobody could handle would be an
     * error in `laravel.log`, and the letter itself would be a hole in the UID
     * sequence nobody could name.
     */
    public const REASON_ERROR_FINAL = 'error_final';

    /** A vacation responder or mailing-list auto-reply — never a task. */
    public const REASON_AUTORESPONDER = 'autoresponder';

    /** A delivery failure notice — never a task. */
    public const REASON_BOUNCE = 'bounce';

    /** A task WAS created; the files that came with it were not carried. */
    public const REASON_ATTACHMENTS_DROPPED = 'attachments_dropped';

    /**
     * The owner has no personal space and may not be given one — they no longer
     * have write access to the module, or the account is gone.
     */
    public const REASON_NO_SPACE = 'no_space';

    protected $table = 'mail_messages';
    protected $guarded = ['id'];
    public $timestamps = false;

    protected $casts = [
        'user_id' => 'integer',
        'task_id' => 'integer',
        'attempts' => 'integer',
        'received_at' => 'datetime',
    ];
}

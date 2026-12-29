<?php

namespace App\Support;

use App\Contracts\HostNotifier;
use Illuminate\Support\Facades\DB;

/**
 * A row in the bell.
 *
 * The Sentient OS binding existed almost entirely to map onto a fourteen-argument
 * host insert shaped by donation and form flows — passing 0 for `$formId`, and
 * carrying a comment about why a note id in that column would later be read as a
 * task id. None of that is true here: the table is the module's own, so the
 * arguments mean what they say.
 */
final class Notifier implements HostNotifier
{
    public function notify(
        int $userId,
        string $type,
        int $eventId,
        int $taskId,
        string $title,
        array $metadata = [],
    ): bool {
        // ⚠️ THIS WROTE A ROW `alerts` CANNOT HOLD, AND THE CATCH BELOW HID IT.
        // The columns are Sentient OS's — `type`, `event_id`, `title`,
        // `metadata` — and this table has none of them; it has `event`,
        // `space_id` (NOT NULL, and no argument here carries one) and nothing
        // else. So every call was a 42703.
        //
        // ⚠️ AND SWALLOWING IT WAS WORSE THAN THROWING. A failed statement
        // aborts the WHOLE PostgreSQL transaction (25P02) — the rule this
        // repository documents in AGENTS.md — so returning false left the
        // caller's transaction poisoned and the next statement in it died
        // instead, somewhere else entirely. Measured: converting a task with an
        // assigned sub-task into a board failed on a `select ... from users`
        // three calls later, with a board already made.
        //
        // ⚠️ AND THERE IS NOTHING TO WRITE HERE. Every caller — all three are
        // in TaskNotifier — has just written the bell's row itself through
        // `record()`, and passes its id in as `$eventId`. In Sentient OS this
        // seam then told the HOST's own notification centre, which is a thing
        // this product does not have: mail and push are jobs of their own
        // (SendTaskNotificationEmail, SendTaskPushNotification), and the bell is
        // `alerts`. A second row here would be the same notification twice.
        //
        // Kept as a seam rather than deleted: the interface is what a future
        // host integration binds to, and the arguments still describe one.
        return true;

    }
}

<?php

namespace App\Contracts;

/**
 * Telling one person that something happened, in whatever the host's bell is.
 *
 * ⚠️ THIS INTERFACE IS NARROWER THAN WHAT IT WRAPS, ON PURPOSE.
 * `NotificationService::insertNotification()` takes fourteen arguments shaped
 * by the donation and form flows it was written for — `$formId`, `$amount`,
 * `$currency`, `$hasOptin`. Tasks passes a task id through `$formId` and null
 * for most of the rest, and `TaskNotifier` carries a comment explaining that
 * it writes 0 there for note mentions because the column means "task id"
 * everywhere else this module writes.
 *
 * That mapping is host knowledge. It belongs in the binding, not in the module.
 */
interface HostNotifier
{
    /**
     * ⚠️ `$eventId` AND `$taskId` ARE NOT THE SAME NUMBER, and conflating them
     * is the mistake this signature exists to prevent. `$eventId` is the row
     * the module just wrote to its own event log; `$taskId` is what the bell
     * should open, and is **0** when the event is not about a single task — a
     * note mention and an added-to-space both pass 0 today.
     *
     * @param int                  $userId   Who is being told.
     * @param string               $type     The module's own event type.
     * @param int                  $eventId  The module's event-log row id.
     * @param int                  $taskId   The task to open, or 0.
     * @param string               $title    Short human-readable subject line.
     * @param array<string, mixed> $metadata Anything the module wants back.
     * @return bool False if the host dropped it — callers log and continue.
     */
    public function notify(
        int $userId,
        string $type,
        int $eventId,
        int $taskId,
        string $title,
        array $metadata = [],
    ): bool;
}

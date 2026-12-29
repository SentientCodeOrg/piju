<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Api\SyncCursor;
use App\Services\Api\TaskSyncFeed;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * The read half of the offline sync API — `GET /api/v1/tasks/sync`.
 *
 * ⚠️ THE TENANT COMES FROM `TenantContext::current()['active']`, NEVER FROM
 * RE-READING `X-Tenant-Id`. {@see \App\Http\Middleware\SetApiTenantContext}
 * already resolved the header for this request — honoured it, refused it, or
 * fell back to the caller's first membership when none was sent — and wrote
 * the result onto the connection. Reading the header again here would trust
 * the caller's claim a second time instead of what was actually decided, and
 * the two can disagree: a request that sent no header at all still has an
 * active tenant once the middleware has run, one this method would otherwise
 * read as "none named".
 *
 * ⚠️ NO `idempotent` MIDDLEWARE ON THE ROUTE. That middleware exists to make
 * a replayed write land once; this endpoint is a GET that writes nothing, so
 * a replay is just another read — the outbox never queues it, and there is
 * no result to deduplicate.
 *
 * @package App\Http\Controllers\Api
 */
class TaskSyncController extends Controller
{
    /**
     * @param TaskSyncFeed $feed
     */
    public function __construct(private readonly TaskSyncFeed $feed)
    {
    }

    /**
     * Decode the client's cursor, if any, and answer with everything that
     * changed since it — or the reader's whole visible state when it decoded
     * to null. See {@see SyncCursor::decode()} for what "decoded to null"
     * covers: no cursor sent, a corrupted one, an old format, a cursor for a
     * different tenant, or one older than the retention window. All four are
     * ordinary events here, not errors — the answer is simply a full one.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'cursor' => ['nullable', 'string', 'max:4096'],
            'retain_completed_since' => ['nullable', 'date_format:Y-m-d'],
            'calendar_from' => ['nullable', 'date_format:Y-m-d'],
            'calendar_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:calendar_from'],
            // A client that stores `habit_notes` says so; see TaskSyncFeed::since().
            'habit_notes' => ['nullable', 'boolean'],
            // Likewise `my_reminders`; see TaskSyncFeed::since().
            'my_reminders' => ['nullable', 'boolean'],
            // A store whose `attachments.task_id` is nullable takes a note's files.
            'note_files' => ['nullable', 'boolean'],
            // A store with `note_templates` echoes the last sig it took ('0' for none); see TaskSyncFeed::since().
            'note_templates_sig' => ['nullable', 'string', 'max:200'],
        ]);

        $tenantId = TenantContext::current()['active'];
        $actorId = (int) Auth::id();

        $cursor = SyncCursor::decode(
            $validated['cursor'] ?? null,
            $tenantId,
            (int) config('tasks.purge_retention_days', 90)
        );

        $retention = array_filter([
            'completedSince' => isset($validated['retain_completed_since'])
                ? CarbonImmutable::createFromFormat('!Y-m-d', $validated['retain_completed_since'], 'UTC')
                : null,
            'calendarFrom' => isset($validated['calendar_from'])
                ? CarbonImmutable::createFromFormat('!Y-m-d', $validated['calendar_from'], 'UTC')
                : null,
            'calendarTo' => isset($validated['calendar_to'])
                ? CarbonImmutable::createFromFormat('!Y-m-d', $validated['calendar_to'], 'UTC')
                : null,
        ]);

        return response()->json($this->feed->since($cursor, $actorId, $tenantId, $retention ?: null, (bool) ($validated['habit_notes'] ?? false), (bool) ($validated['my_reminders'] ?? false), (bool) ($validated['note_files'] ?? false), isset($validated['note_templates_sig']) ? (string) $validated['note_templates_sig'] : null));
    }
}

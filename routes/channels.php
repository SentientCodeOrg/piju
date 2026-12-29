<?php

use App\Services\TaskAccessService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\DB;

/**
 * Who may listen to what.
 *
 * ⚠️ THIS FILE IS THE WHOLE SECURITY ARGUMENT FOR THE SOCKET. Every comment in
 * App\Events\TaskSpaceChanged, resources/js/app/live.js and config/reverb.php
 * that says "the people already checked by the auth endpoint" means this
 * callback and nothing else. Reverb itself checks a signature, never a
 * membership: a subscription it accepts is one Laravel said yes to here.
 *
 * ⚠️ AND IT IS WHAT THE EXTRACTION LEFT BEHIND. Sentient OS kept the check in
 * `DashboardController::broadcastingAuth()`, which those comments still name;
 * that controller does not exist here. Registered from bootstrap/app.php's
 * `withBroadcasting()`, on the `web` group — the endpoint needs the session,
 * and `SetTenantContext` runs in that group, so `app.tenant_ids` is on the
 * connection before anything below reads a row.
 */

Broadcast::channel('task-space.{spaceId}', function ($user, $spaceId): bool {
    $spaceId = (int) $spaceId;

    if ($spaceId <= 0) {
        return false;
    }

    // ⚠️ THE ROW IS READ FIRST BECAUSE THE ANSWER DEPENDS ON ITS WORKSPACE,
    // and a board is not necessarily in the session's one. A person reads
    // across every workspace they belong to, so `spaces` here is already
    // filtered by row-level security to exactly those — a space in an
    // workspace they are not a member of comes back as null, and null is
    // refused below. That is the fail-closed half, and it happens before any
    // permission code runs.
    $tenantId = DB::table('spaces')->where('id', $spaceId)->value('tenant_id');

    if ($tenantId === null) {
        return false;
    }

    // ⚠️ THE ACTIVE WORKSPACE FOLLOWS THE ROW, exactly as every write seam
    // does — see TaskController::store() and CommentController. It is not
    // cosmetic here: TaskAccessService's grant cache is keyed by the ACTIVE
    // tenant, and the roster behind roleIn() is the active workspace's
    // directory, so asking about a board in another one without moving first
    // answers "no role" for somebody who plainly has one. `actIn()` refuses a
    // tenant outside the membership list on its own, which the null check
    // above has already made unreachable.
    TenantContext::actIn((int) $tenantId);

    // ⚠️ VIEW, NOT COMMENT OR EDIT. What travels on this channel is the fact
    // that a space moved and nothing else, and every listener answers it by
    // re-fetching over its own session — so the gate is the same one the board
    // itself is behind. The cost is stated in config/reverb.php: a viewer can
    // whisper the typing notice, which the drawer treats as untrusted.
    return app(TaskAccessService::class)->canView($spaceId, (int) $user->id);
});

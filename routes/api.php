<?php

use App\Http\Controllers\Api\AppearanceController;
use App\Http\Controllers\Api\ColumnsController;
use App\Http\Controllers\Api\LinkTitleController as ApiLinkTitleController;
use App\Http\Controllers\Api\OtaManifestController;
use App\Http\Controllers\Api\PeopleController;
use App\Http\Controllers\Api\ProfileController;
use App\Http\Controllers\Api\PushDeviceController;
use App\Http\Controllers\Api\TaskAttachmentController;
use App\Http\Controllers\Api\TaskCommandController;
use App\Http\Controllers\Api\TaskSyncController;
use App\Http\Controllers\Api\TokenController;
use App\Http\Controllers\Api\WorkspaceController;
use App\Http\Controllers\NoteController;
use App\Http\Controllers\TaskController;
use App\Http\Middleware\SetApiActionLocale;
use App\Services\Api\DeviceTokens;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Laravel\Mcp\Facades\Mcp;

// The collaboration server's own door (collaborative-editing plan §5.2): a shared secret,
// and no forwarded header — Node calls 127.0.0.1, Traefik always stamps one.
Route::middleware(\App\Http\Middleware\CollabInternal::class)->prefix('v1/internal/collab')->group(function (): void {
    $collab = \App\Http\Controllers\CollabInternalController::class;
    Route::post('/load', [$collab, 'load']);
    Route::post('/store', [$collab, 'store']);
    Route::post('/head', [$collab, 'head']);
});

Route::get('/user', function (Request $request) {
    return $request->user();
})->middleware('auth:sanctum');

// ⚠️ UNAUTHENTICATED ON PURPOSE, LIKE THE TOKEN ROUTES BELOW, FOR A DIFFERENT
// REASON. This one carries no password and answers before the phone has any
// session at all — the same shape `expo-updates` needs from every self-hosted
// server, checked on cold start before sign-in has happened. See
// App\Http\Controllers\Api\OtaManifestController's own docblock and
// dev-docs/2026-09-25-phone-ota-updates.md's "Protocol surface (server)".
//
// ⚠️ `throttle:120,1` PER IP, NOT PER ACCOUNT — there is no account here.
// 120/min absorbs a shared NAT (an office, a carrier) while still capping
// abuse (decision 3).
Route::middleware('throttle:120,1,ota')
    ->get('/ota/manifest', [OtaManifestController::class, 'manifest'])
    ->name('api.ota.manifest');

// ⚠️ THE ONLY UNAUTHENTICATED ROUTES BELOW THAT TAKE A PASSWORD, AND THE ONLY
// PLACE IN THE PRODUCT THAT DOES SO OVER THE API. They exist because a phone
// typing its owner's own password into its own keyboard is what every task
// manager does; `App\Http\Requests\Api\TokenRequest` extends the web form's
// own request so the throttle, the single message for "no such account" and
// "wrong password", and the refusal of a suspended account are the SAME rules
// rather than a second copy of them.
//
// ⚠️ A SECOND FACTOR IS NOT SKIPPABLE HERE. A correct password on an account
// that has one mints nothing — `store` answers 401 with a challenge and the
// token comes from `two-factor` or not at all. There is no trusted-device
// shortcut on this door, because `KnownDevices` rides on a browser cookie a
// stateless caller cannot present.
//
// ⚠️ AND GOOGLE AND APPLE ARE NOT HERE. They go through a system browser
// against `/login/app`, and come back as a PKCE code `exchange` redeems —
// which is what keeps `config/social.php`'s "nothing verifies the id_token
// signature, on purpose" true. An `id_token` posted to this API would be one
// this application did not fetch itself.
//
// ⚠️ THROTTLED AS A GROUP ON TOP OF THAT. The per-address limiter inside the
// request is what stops a password being guessed; this is what stops the
// endpoint itself being used as a load generator by somebody with no address
// in mind at all.
Route::middleware('throttle:30,1')->group(function (): void {
    Route::post('/v1/tokens', [TokenController::class, 'store'])->name('api.v1.tokens.store');

    Route::post('/v1/tokens/two-factor', [TokenController::class, 'twoFactor'])
        ->name('api.v1.tokens.two-factor');

    Route::post('/v1/tokens/two-factor/email', [TokenController::class, 'emailCode'])
        ->name('api.v1.tokens.two-factor.email');

    Route::post('/v1/tokens/exchange', [TokenController::class, 'exchange'])
        ->name('api.v1.tokens.exchange');
});

// Note publication stays online-only on desktop; these are the web actions
// behind the shared NotePane, gated by the same owner rule in NotePublication.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    $shares = \App\Http\Controllers\NoteShareController::class;
    Route::get('/v1/notes/{note}/share', [$shares, 'showNote'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber('note');
    // The web's note download (D7), for the desktop: a `.md` or a zip; `?format=rtf|docx|odt`.
    Route::get('/v1/notes/{note}/download', [\App\Http\Controllers\NoteController::class, 'download'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber('note');
    // A shelf as a zip, the bearer twin of the web's /notes/folders/{folder}/download.
    Route::get('/v1/notes/folders/{folder}/download', [\App\Http\Controllers\NoteController::class, 'downloadFolder'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber('folder');
    // A note's History (D2) — online-only, never synced.
    Route::get('/v1/notes/{note}/versions', [\App\Http\Controllers\NoteVersionController::class, 'index'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber('note');
    Route::get('/v1/notes/{note}/versions/{version}', [\App\Http\Controllers\NoteVersionController::class, 'show'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber(['note', 'version']);
    // Which AI actions a note's menu draws (D6): the note's workspace's two switches.
    Route::get('/v1/notes/{note}/ai', [\App\Http\Controllers\NoteAiController::class, 'show'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber('note');
    // Presence and fresh text (D5): READ — it writes only the cache.
    Route::post('/v1/notes/{note}/presence', [\App\Http\Controllers\NotePresenceController::class, 'ping'])
        ->middleware('ability:' . DeviceTokens::READ)->whereNumber('note');
    // A live room's ticket (collaborative-editing plan §5.2): READ gets one; it is `rw` only
    // when the token also holds WRITE.
    Route::post('/v1/notes/{note}/collab-ticket', [\App\Http\Controllers\CollabTicketController::class, 'note'])
        ->middleware(['ability:' . DeviceTokens::READ, 'throttle:60,1'])->whereNumber('note');
    Route::post('/v1/tasks/{task}/collab-ticket', [\App\Http\Controllers\CollabTicketController::class, 'task'])
        ->middleware(['ability:' . DeviceTokens::READ, 'throttle:60,1'])->whereNumber('task');
    // Note templates (D3): devices read them from the feed; this is the header workspace's list.
    Route::get('/v1/notes/templates', [\App\Http\Controllers\NoteTemplateController::class, 'index'])
        ->middleware('ability:' . DeviceTokens::READ);
    Route::get('/v1/notes/shared', [$shares, 'sharedNotes'])
        ->middleware('ability:' . DeviceTokens::READ);
    Route::get('/v1/notes/folders/shares', [$shares, 'folderShares'])
        ->middleware('ability:' . DeviceTokens::READ);
    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function () use ($shares): void {
        Route::post('/v1/bug-reports', [\App\Http\Controllers\BugReportController::class, 'store']);
        Route::post('/v1/content-reports', [\App\Http\Controllers\ContentReportController::class, 'store'])
            ->middleware('throttle:10,1,content-report');
        $notes = \App\Http\Controllers\NoteController::class;
        Route::post('/v1/spaces/{space}/notes/folders', [$notes, 'storeFolder'])->whereNumber('space');
        Route::post('/v1/spaces/{space}/notes/reorder', [$notes, 'reorder'])->whereNumber('space');
        Route::post('/v1/spaces/{space}/notes/folders/reorder', [$notes, 'reorderFolders'])->whereNumber('space');
        // The web's own Import, multipart `files[]` — one note per file, synced back like any other.
        Route::post('/v1/spaces/{space}/notes/import', [\App\Http\Controllers\NoteImportController::class, 'store'])->whereNumber('space');
        Route::post('/v1/notes/folders/{folder}/update', [$notes, 'renameFolder'])->whereNumber('folder');
        Route::post('/v1/notes/folders/{folder}/delete', [$notes, 'destroyFolder'])->whereNumber('folder');
        // The whole set a note should wear; JSON only, the web's own action. Online-only on desktop.
        Route::post('/v1/notes/{note}/labels', [$notes, 'labels'])->whereNumber('note');
        Route::post('/v1/notes/{note}/versions/{version}/restore', [\App\Http\Controllers\NoteVersionController::class, 'restore'])->whereNumber(['note', 'version']);
        // AI on notes (D6): WRITE because it bills. Online-only.
        Route::post('/v1/notes/{note}/ai/summary', [\App\Http\Controllers\NoteAiController::class, 'summary'])->whereNumber('note');
        Route::post('/v1/notes/{note}/ai/rewrite', [\App\Http\Controllers\NoteAiController::class, 'rewrite'])->whereNumber('note');
        Route::post('/v1/notes/templates', [\App\Http\Controllers\NoteTemplateController::class, 'store']);
        Route::post('/v1/notes/templates/{id}/update', [\App\Http\Controllers\NoteTemplateController::class, 'update'])->whereNumber('id');
        Route::post('/v1/notes/templates/{id}/delete', [\App\Http\Controllers\NoteTemplateController::class, 'destroy'])->whereNumber('id');
        Route::post('/v1/notes/{note}/share', [$shares, 'storeNote'])->whereNumber('note');
        Route::post('/v1/notes/{note}/share/regenerate', [$shares, 'regenerateNote'])->whereNumber('note');
        Route::post('/v1/notes/{note}/share/delete', [$shares, 'destroyNote'])->whereNumber('note');
        Route::post('/v1/notes/folders/{folder}/share', [$shares, 'storeFolder'])->whereNumber('folder');
        Route::post('/v1/notes/folders/{folder}/share/regenerate', [$shares, 'regenerateFolder'])->whereNumber('folder');
        Route::post('/v1/notes/folders/{folder}/share/delete', [$shares, 'destroyFolder'])->whereNumber('folder');
    });
});

Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    $google = \App\Http\Controllers\GoogleCalendarController::class;
    Route::get('/v1/calendar/chips', [\App\Http\Controllers\CalendarFeedController::class, 'index'])
        ->middleware('ability:' . DeviceTokens::READ);
    Route::get('/v1/calendar/event', [$google, 'event'])->middleware('ability:' . DeviceTokens::READ);
    Route::post('/v1/calendar/event/hide', [$google, 'hideEvent'])
        ->middleware(['ability:' . DeviceTokens::WRITE, 'idempotent']);
});

/*
 * SIGNING OUT — the two routes a device has to be able to reach.
 *
 * ⚠️ `auth:sanctum` AND NOTHING ELSE. No `ability:` gate: those scope what a
 * token may do to TASKS, and these act on the token itself — a `tasks:read`
 * device that cannot sign itself out is the same standing credential with a
 * smaller blast radius. No `idempotent` either: the first call deletes the
 * credential the second one would have arrived with, so a retry is answered
 * 401 by Sanctum before it reaches the controller.
 *
 * ⚠️ AND THEY ARE ON `RequireConfirmedEmailForApi`'s ALLOWLIST. Being unable
 * to prove an address is not a reason to be unable to LEAVE: the wall exists
 * to stop somebody using the product unproven, not to trap a device inside it.
 * The web's own wall opens the security tab for the same reason.
 *
 * ⚠️ DELETE, NOT POST, unlike the web tab's forms — this is an API, the target
 * is a resource this caller owns, and there is no HTML form to be constrained
 * by. `throttle` is deliberately absent: revocation is the safety valve, and a
 * limiter on it would be a limiter on somebody trying to get a stolen device
 * out.
 *
 * ⚠️ `/v1/devices/…`, NOT `/v1/tokens/…`, AND THE REASON IS THE HOST SPLIT.
 * `config('piju.auth_paths')` carries `api/v1/tokens`, matched as a whole
 * segment, so anything beneath that prefix is redirected to the SIGN-IN host —
 * right for the four routes that trade a credential for a token, and fatal
 * here: OkHttp, URLSession, Alamofire and curl all strip `Authorization`
 * across an origin, so a bearer-authenticated DELETE would arrive as a guest
 * and answer 401. That is the same trap `/v1/profile/confirmation/*` was
 * renamed out of, and these two sit beside `/v1/devices/push` — the same
 * vocabulary the security tab uses for the same objects.
 *
 * ⚠️ `ability:tasks:read,tasks:write` (ANY ONE OF), NOT BARE `auth:sanctum`.
 * Bare, an `mcp` agent token — which holds neither — could sign out every
 * phone. Every device token holds one of the two; a session caller holds a
 * `TransientToken` that `tokenCan()`s everything.
 */
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ . ',' . DeviceTokens::WRITE])->group(function (): void {
    Route::delete('/v1/devices/current', [TokenController::class, 'revokeCurrent'])
        ->name('api.v1.devices.revoke-current');

    Route::delete('/v1/devices/others', [TokenController::class, 'revokeOthers'])
        ->name('api.v1.devices.revoke-others');

    // ⚠️ REGISTERED ONLY WHERE THE PANE IS TURNED ON — see `config/piju.php`'s
    // `pane_enabled`. This route mints the code that `GET /pane/redeem` turns
    // into a full web session, so while it answers, an ability-scoped device
    // token buys an unscoped one.
    if (config('piju.pane_enabled')) {
        Route::post('/v1/pane/handoff', [\App\Http\Controllers\PaneHandoffController::class, 'store'])
            ->middleware('ability:' . DeviceTokens::WRITE)
            ->name('api.v1.pane.handoff');
    }
});

// ⚠️ THE AGENT ENDPOINT — `Mcp::web()`, with its middleware CHAINED onto the
// returned route, never a wrapping group. Group middleware runs before the
// package's own `AddWwwAuthenticateHeader`, so `auth`'s 401 would render before
// that header was ever added. Living in the `api` group is what runs
// `SetApiTenantContext`; the package's own `routes/ai.php` has no group and so
// no tenant context, and RLS would answer every read with zero rows. `mcp`
// throttle prefix: the agent does not spend the person's shared per-user
// counter (same idiom as `ota`). See dev-docs/2026-10-03-mcp-server.md.
// The wrapping group only gives the transport's bare 202/405 a body (see
// NoEmptyBody); it acts on the response, so it does not reorder the 401 above.
Route::middleware(\App\Http\Middleware\NoEmptyBody::class)->group(function (): void {
    Mcp::web('/mcp', \App\Mcp\Servers\PijuServer::class)
        ->middleware(['auth:sanctum', 'ability:' . DeviceTokens::MCP, SetApiActionLocale::class, 'throttle:120,1,mcp']);
});

// ⚠️ `/v1`, EVEN THOUGH THIS IS THE ONLY VERSION THAT EXISTS. The offline
// outbox is a build baked into an installed app, sometimes for months, and
// the day this endpoint's contract needs to change incompatibly there will
// be old builds still queuing commands in the old shape — the same reason
// TaskCommandRegistry::make() refuses an unrecognised type instead of
// crashing. Versioning the path from the start means that day adds a
// `/v2/tasks/commands` route rather than a breaking change to this one.
//
// ⚠️ THE WHOLE BATCH IS ONE IDEMPOTENCY KEY, NOT ONE PER COMMAND. The client
// mints `X-Idempotency-Key` (see IdempotentWrite) for the POST it sends, and
// a POST is this whole batch — there is no per-command HTTP request for a
// per-command key to attach to. A replayed batch therefore replays as a
// single unit: IdempotentWrite returns the first response verbatim, which is
// exactly right, because the first response already recorded, per command,
// which of them actually applied.
//
// ⚠️ `ability:` GATES THIS ENDPOINT TO App\Services\Api\DeviceTokens::WRITE,
// AND IS INERT FOR A SESSION CALLER — BY DESIGN. A first-party request
// authenticated by the `web` cookie guard (not a bearer token) is given
// Sanctum's TransientToken, whose can() unconditionally returns true for
// every ability (vendor/laravel/sanctum/src/TransientToken.php). So this
// gate constrains bearer TOKENS only, which is the only caller that ever
// needed constraining: a session is already the whole account, the same as
// it always was, and narrowing what a TOKEN can do is the entire point of
// DeviceTokens — see its class docblock. A passing session request is not
// proof this gate does not work; it is the gate working exactly as scoped.
//
// ⚠️ `ability:` BEFORE `idempotent`, HERE AND IN EVERY GROUP BELOW. The key
// belongs to a USER, not a token, so the other way round a READ token of the
// same person replayed a stored WRITE answer before any ability was checked.
//
// ⚠️ `SetApiActionLocale` TOO, AFTER `auth:sanctum`: a `needs_confirm` or
// `rule_violation` answer carries a sentence the phone shows as it stands, and
// without it that sentence comes back in `APP_LOCALE`, not the actor's own.
Route::middleware(['auth:sanctum', SetApiActionLocale::class, 'ability:' . DeviceTokens::WRITE, 'idempotent'])
    ->post('/v1/tasks/commands', [TaskCommandController::class, 'store'])
    ->name('api.v1.tasks.commands');

// ⚠️ NO `idempotent` HERE, UNLIKE THE ROUTE ABOVE. That middleware exists so
// a replayed WRITE lands once; this is a GET that changes nothing, so a
// replay is just another read — there is no result to deduplicate and the
// outbox never queues a read in the first place.
//
// ⚠️ `ability:` GATES ON DeviceTokens::READ, and the same TransientToken
// note above applies — a session caller sails through this gate too, on
// purpose.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/tasks/sync', [TaskSyncController::class, 'index'])
    ->name('api.v1.tasks.sync');

// ⚠️ THE ONLY ENDPOINT HERE THAT IS NOT ABOUT ONE WORKSPACE, AND THE ONE
// THING A CLIENT CANNOT WORK OUT FOR ITSELF. Every other route acts in
// exactly one workspace — SetApiTenantContext honours `X-Tenant-Id` or falls
// back to the default and echoes what it chose — so a phone that must hold
// one cursor per membership has no way to learn a second membership exists.
// It cannot probe for one either: that middleware answers 403 identically for
// a workspace that does not exist and one that is merely not yours, so no
// response enumerates ids. This is the sanctioned answer to the question that
// refusal declines.
//
// ⚠️ `ability:` GATES ON READ, like the sync feed and the push registry. A
// token that can pull a workspace's boards can already tell that workspace
// exists, so naming it reveals nothing new — and a device paired for reading
// that could not list its workspaces could read none of them properly.
//
// ⚠️ NO `idempotent`: a GET that writes nothing has no result to deduplicate.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/workspaces', [WorkspaceController::class, 'index'])
    ->name('api.v1.workspaces');

// ⚠️ INVITATIONS ADDRESSED TO THE SIGNED-IN PERSON, for the desktop's and the
// phone's banner. They act on no workspace the caller is in, so no `{tenant}`
// middleware; the service lists only to a proven address and answers somebody
// else's id like a missing one. WRITE is `idempotent` — a replayed accept must
// not answer "already used" to a retry of its own success.
Route::middleware(['auth:sanctum', SetApiActionLocale::class, 'ability:' . DeviceTokens::READ])
    ->get('/v1/invitations', [\App\Http\Controllers\Api\InvitationController::class, 'index'])
    ->name('api.v1.invitations');
Route::middleware(['auth:sanctum', SetApiActionLocale::class, 'ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
    Route::post('/v1/invitations/{invitation}/accept', [\App\Http\Controllers\Api\InvitationController::class, 'accept'])
        ->whereNumber('invitation')
        ->name('api.v1.invitations.accept');
    Route::post('/v1/invitations/{invitation}/decline', [\App\Http\Controllers\Api\InvitationController::class, 'decline'])
        ->whereNumber('invitation')
        ->name('api.v1.invitations.decline');
});

// ⚠️ THE SOCKET'S DOOR FOR A BEARER TOKEN. The web's `/broadcasting/auth` reads
// a session cookie a device does not have; this one signs the SAME private
// channel through the SAME callback in routes/channels.php, which is still the
// whole argument about who may listen. `auth:sanctum` makes `sanctum` the
// default guard for the request, so the callback's `$user` is the token's owner
// with no change to channels.php — and `SetApiTenantContext` has set
// `app.tenant_ids` before it reads `spaces`. READ because it grants nothing the
// token cannot already fetch. `X-Tenant-Id` is irrelevant: the row decides.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ, 'throttle:60,1'])
    ->post('/v1/broadcasting/auth', fn (Request $request) => \Illuminate\Support\Facades\Broadcast::auth($request))
    ->name('api.v1.broadcasting.auth');

// Whether live notices are on, and where the socket is — `null` when no host is
// set, which a client treats as "no notices", silently. `editor` is the
// desktop's twin of the web's `<meta name="piju-editor">` ("{engine} {collab}",
// `EditorEngine::meta()`), read once per window launch. `phone` is the same
// string for the phone, `rich off` unless `editor.phone` grants this reader.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/live', fn (Request $request, \App\Services\Broadcasting\ReverbClientConfig $live) => [
        'live' => $live->forBrowser(),
        'editor' => \App\Services\EditorEngine::meta($request->user()),
        'phone' => \App\Services\EditorEngine::phone($request->user()),
    ])
    ->name('api.v1.live');

// ⚠️ THE WORKSPACE'S PICTURE, FOR A BEARER TOKEN. The web serves it from
// `/workspace/{tenant}/image` inside the SESSION guard, which a device cannot
// pass — the same reason `/v1/profile/photo` exists beside the web's avatar
// route. The SAME controller method answers: its gate is membership against
// `app.tenant_ids`, which `SetApiTenantContext` has set from `tenant_users`
// for this token, and a stranger's id is a 404. `/v1/workspaces` hands out
// this URL, `v=` and all.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/workspaces/{tenant}/image', [\App\Http\Controllers\WorkspaceController::class, 'showImage'])
    ->whereNumber('tenant')
    ->name('api.v1.workspaces.image');

// ⚠️ THE NAMES BEHIND THE IDS THE FEED SENDS, AND `me` — WHICH IS THE ONE
// FACT A BEARER TOKEN CANNOT WORK OUT ABOUT ITSELF. Every task row carries
// `assigned_to` as an integer, so a client had a number and nowhere to
// resolve it: no assignee chip, no name on a conflict, and "assigned to me"
// not merely approximate but uncomputable, because nothing told the phone
// which id was its own. The mobile plan named it the gap worth closing
// first.
//
// ⚠️ NOT A BUCKET IN THE SYNC FEED, and PeopleController's docblock gives
// the reason: a person is not a row in this workspace's history, so a
// colleague joining a team changes the roster while touching no task the
// cursor would walk. It is a small whole set fetched beside the feed, the
// same shape as `/v1/workspaces` above.
//
// ⚠️ `ability:` GATES ON READ, and it discloses nothing new: every id here
// belongs to somebody who can view a board this token already pulls, and
// the feed has been sending those ids as `assigned_to` all along.
//
// ⚠️ AND IT TAKES NO QUERY. It is a directory of the reader's own assignable
// set, never a search — an endpoint that accepted a term would be a way to
// ask whether an address has an account here, which is the question `/login`
// exists to answer identically either way.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/people', [PeopleController::class, 'index'])
    ->name('api.v1.people');

// ⚠️ A FACE, BEHIND THE SAME GATE AS THE NAME BESIDE IT. `/v1/profile/photo`'s
// own docblock said where this belonged the day it shipped: "when faces on
// cards arrive, the id belongs on /v1/people's terms — everybody that
// directory already names — and not on this route." The web's own
// `/account/profile/avatar/{user}` takes an id and answers for the whole
// workspace because a session cookie was already proof of membership; a
// bearer token carries no workspace at all, so this one re-checks the caller
// against `WorkspacePeople`'s own visible set — see `PeopleController::photo()`.
//
// ⚠️ 404, NEVER 403, FOR SOMEBODY OUTSIDE THAT SET — matching
// `Attachment::visibleTo()`'s own rule: a picture that is refused and a
// picture that does not exist must read identically, or the response itself
// discloses that the id belongs to somebody.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/people/{user}/photo', [PeopleController::class, 'photo'])
    ->whereNumber('user')
    ->name('api.v1.people.photo');

// ⚠️ "WHAT IS THIS PAGE CALLED", FOR A DEVICE — the desktop clipboard shortcut
// (⌃⌥V) is the first caller. Mirrors the web's `POST /links/title` behind the
// SAME {@see \App\Services\Links\OutboundUrlGuard} and
// {@see \App\Services\Links\LinkTitleResolver}; see
// {@see \App\Http\Controllers\Api\LinkTitleController} for why the answer
// shape differs from the web route's.
//
// ⚠️ ANY `tasks:*` ABILITY, NOT BARE `auth:sanctum`. The route fetches a URL
// server-side, so an `mcp` agent token (which holds no `tasks:*`) must not
// reach it; its callers (the desktop) hold a device token.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ . ',' . DeviceTokens::WRITE])
    ->post('/v1/links/title', [ApiLinkTitleController::class, 'resolve'])
    ->name('api.v1.links.title');

// ⚠️ WHO THIS PHONE IS SIGNED IN AS, WHICH IT COULD NOT SAY. A device holds a
// bearer token and nothing else: More listed a workspace, a sync state and an
// Unpair button and never named the ACCOUNT. On a shared tablet, or on a phone
// paired to a second account months ago, that is the first question and there
// was nowhere to ask it.
//
// ⚠️ READING IS GATED ON READ AND WRITING ON WRITE, AND THERE IS NO THIRD
// ABILITY. Abilities are baked into a token when it is minted, so a new one
// would be absent from every token already issued — every paired phone would
// lose a control on the day it shipped, with re-pairing the only way back.
// Reusing WRITE is compatible and strictly narrower than the account: a device
// that may rewrite every task may fix the name on the account they belong to.
//
// ⚠️ AND WHAT IT ACCEPTS IS THE SECURITY BOUNDARY. A display name and a time
// zone, and nothing else — the password, the address, the login handle, the
// second factor and account deletion each want a session and a second factor,
// which is exactly what a long-lived device token is not. The app links out to
// the web for those rather than offering a control that refuses.
//
// ⚠️ NO `idempotent`. A PATCH here is last-write-wins and idempotent by
// construction, so there is no result to deduplicate — the same argument the
// push registration makes one route down.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/profile', [ProfileController::class, 'show'])
    ->name('api.v1.profile.show');

Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE])
    ->patch('/v1/profile', [ProfileController::class, 'update'])
    ->name('api.v1.profile.update');

// ⚠️ THE PICTURE IS BYTES, SO IT IS A ROUTE AND NOT A FIELD. The web serves a
// face from `/account/profile/avatar/{user}`, inside `routes/app.php`'s `auth`
// group — the SESSION guard — which a bearer token cannot pass: the phone would
// receive the sign-in page where it expected a JPEG. That is why the profile
// payload used to carry no avatar at all, and it is why this pair exists rather
// than a URL in the JSON.
//
// ⚠️ READ TO SEE IT, WRITE TO REPLACE IT, WHICH IS THIS FILE'S EXISTING SPLIT
// AND NOT A THIRD ABILITY — a token minted before today has only the two, and
// inventing another would take a control away from every phone already paired.
//
// ⚠️ AND THE UPLOAD IS `idempotent` LIKE THE ATTACHMENT ONE. A replayed
// multipart POST whose answer died in transport must not store the picture
// twice; unlike the PATCH above, this is not idempotent by construction —
// `AvatarService::store()` writes a NEW filename each time, so the second
// arrival would leave an orphan on disk.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/profile/photo', [ProfileController::class, 'photo'])
    ->name('api.v1.profile.photo');

Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE, 'idempotent'])
    ->post('/v1/profile/photo', [ProfileController::class, 'storePhoto'])
    ->name('api.v1.profile.photo.store');

// ⚠️ THE PASSWORD CHANGE STAYS ON `WRITE`, AND STANDS ALONE NOW — see the
// group below for why its neighbour does not. A password is not one of the
// escape-hatch routes `RequireConfirmedEmailForApi` leaves open on a walled
// token, so nothing about the wall constrains its ability gate; `WRITE` is
// the same ability every other account-mutating route on this file already
// asks for.
//
// ⚠️ THROTTLED, BECAUSE `current_password` IS AN ORACLE. Without a limit
// this is a password-guessing endpoint that answers 422 or 200 — the same
// reason `/v1/tokens` above is throttled, and the same numbers.
//
// ⚠️ AND `idempotent`. A reply lost in transport after the write is the
// ordinary phone condition, and replaying a password change would otherwise
// revoke every other device a second time.
Route::middleware([
    'auth:sanctum',
    'ability:' . DeviceTokens::WRITE,
    'idempotent',
    'throttle:10,1',
])->post('/v1/profile/password', [ProfileController::class, 'password'])
    ->name('api.v1.profile.password');

// ⚠️ `READ`, NOT `WRITE` — A REVIEW FINDING, AND THE REASON IS THE WALL, NOT
// THIS ROUTE. `RequireConfirmedEmailForApi` leaves this route open on a
// walled token FOR THE SAME REASON `GET /v1/profile` above is open: both are
// about the ACCOUNT, and the wall runs ahead of `CheckForAnyAbility` in the
// stack, which knows nothing about the wall's allowlist and gates on
// whatever ability the route names regardless of it. Gated on `WRITE`, a
// token minted with `tasks:read` alone passed the wall (this route is
// allowlisted) and then met Sanctum's own `{"message":"Invalid ability
// provided."}` — not this application's `{success, error: {code}}` shape,
// and not a refusal a client could branch on — which left a read-only,
// walled phone with no working escape hatch at all. `tasks:read` and
// `tasks:write` scope what a token may do to TASK data; a display name, a
// time zone or a pending address change are none of that, and `WRITE`
// implies `READ` (`DeviceTokens::implied()`), so every token this route used
// to accept still can — this only ADDS the ones that could not.
//
// ⚠️ THROTTLED, BECAUSE `current_password` IS AN ORACLE — same as the
// password route above, and the same numbers.
//
// ⚠️ AND `idempotent`, for the reason the password route carries it: a
// replayed address change would otherwise answer 422 on the uniqueness of
// the address it had just set.
Route::middleware([
    'auth:sanctum',
    'ability:' . DeviceTokens::READ,
    'idempotent',
    'throttle:10,1',
])->post('/v1/profile/email', [ProfileController::class, 'email'])
    ->name('api.v1.profile.email');

// ⚠️ THE ESCAPE HATCH'S OTHER TWO BUTTONS, BESIDE THE ADDRESS FIELD ABOVE —
// `App\Http\Middleware\RequireConfirmedEmailForApi` leaves exactly these two
// routes and `/v1/profile` and `/v1/profile/email` open on a walled token,
// the same four the web's own wall leaves open on `account/profile`. Neither
// takes a `CredentialRequest`: resending or cancelling a pending change asks
// for no current password on the web either, because neither one MOVES the
// address — only the POST above does that, and it already asks.
//
// ⚠️ `confirmation/resend` AND `confirmation/cancel`, NOT NESTED UNDER
// `profile/email` ANY MORE — a review finding. `config('piju.auth_paths')`
// lists `api/v1/profile/email` because the POST above takes a password, and
// `RouteByHost`'s allowlist matches a whole SEGMENT: anything nested under
// that path inherited a 307 to the sign-in host meant for a credentialed
// route. Neither of these two takes one, and every mobile HTTP client strips
// `Authorization` on a cross-origin redirect — a walled phone would have
// reached the one host that cannot honour its own bearer token, with no way
// back. `confirmation` is a fresh segment precisely so nothing that takes a
// password is ever added beneath it by the same mistake.
//
// ⚠️ `READ`, NOT `WRITE`, FOR THE SAME REASON THE ADDRESS FIELD ABOVE CHANGED
// — these two are the rest of the same escape hatch, gated on task abilities
// for an act that has nothing to do with tasks.
//
// ⚠️ NO `throttle:10,1` LIKE THE TWO ROUTES ABOVE. That number guards
// `current_password` against being guessed; nothing here takes one. Resend
// carries its own budget instead —
// `App\Http\Controllers\Api\ProfileController::throttleEmailChange()`, the
// same 3-per-hour key the web's own resend shares with its address field —
// because without it a token that need prove nothing at all could loop this
// route into an unbounded mail cannon. Cancel needs none: it mints no mail.
//
// ⚠️ `idempotent` ON BOTH, for the same reason the two routes above carry
// it: a reply lost in transport after either write is the ordinary phone
// condition, and a resend that fires twice on a retry is a second mail this
// person never asked for.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ, 'idempotent'])
    ->group(function (): void {
        Route::post('/v1/profile/confirmation/resend', [ProfileController::class, 'resendEmailChange'])
            ->name('api.v1.profile.confirmation.resend');

        Route::post('/v1/profile/confirmation/cancel', [ProfileController::class, 'cancelEmailChange'])
            ->name('api.v1.profile.confirmation.cancel');
    });

// ⚠️ THE SAME PREFERENCE ROW THE WEB'S APPEARANCE TAB WRITES, which is what
// makes this worth an endpoint rather than a switch the phone keeps to itself:
// dark chosen on a handset is dark on the laptop, and an accent chosen at a
// desk is the accent in somebody's pocket. A second store for one answer is a
// settings screen that lies about the product it belongs to.
//
// ⚠️ NOT A `settings` ROW AND NOT `system_settings` EITHER — `task_preferences`
// is per PERSON, which is what appearance is. See AGENTS.md on the difference:
// `settings` is tenant-scoped, so a look stored there would be one per
// workspace and would change when somebody switched.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/appearance', [AppearanceController::class, 'show'])
    ->name('api.v1.appearance.show');

Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE])
    ->patch('/v1/appearance', [AppearanceController::class, 'update'])
    ->name('api.v1.appearance.update');

// ⚠️ THE SAME `column_preferences` ROW `PreferenceController::columns()`
// WRITES ON THE WEB — see App\Http\Controllers\Api\ColumnsController's own
// docblock: hiding "priority" on a board here hides it on the web's own list,
// and the other way round.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/preferences/columns', [ColumnsController::class, 'show'])
    ->name('api.v1.preferences.columns.show');

// ⚠️ `SetApiActionLocale`: `everyone` is a sentence built with `__()`.
Route::middleware(['auth:sanctum', SetApiActionLocale::class, 'ability:' . DeviceTokens::READ])
    ->get('/v1/preferences/board-details', [\App\Http\Controllers\PreferenceController::class, 'boardForDevice'])
    ->name('api.v1.preferences.board-details.show');

Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE, 'idempotent'])
    ->post('/v1/preferences/board-details', [\App\Http\Controllers\PreferenceController::class, 'board'])
    ->name('api.v1.preferences.board-details.update');

// A workspace admin's default for the posted space's workspace — the web's
// `/preferences/board/default`, gated in the controller.
Route::middleware(['auth:sanctum', SetApiActionLocale::class, 'ability:' . DeviceTokens::WRITE, 'idempotent'])
    ->post('/v1/preferences/board-details/default', [\App\Http\Controllers\PreferenceController::class, 'boardDefault'])
    ->name('api.v1.preferences.board-details.default');

Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE])
    ->patch('/v1/preferences/columns', [ColumnsController::class, 'update'])
    ->name('api.v1.preferences.columns.update');

// ⚠️ NOT A COMMAND, EVEN THOUGH IT IS A WRITE. The batch above is JSON, and a
// binary upload has no way to ride inside one without base64 — which would
// turn a 25 MB photo into roughly 33 MB of text sitting in a single
// `commands[].args` value, exactly the kind of body TaskCommandController::
// MAX_COMMANDS was bounding against: one request the outbox can hold in
// memory and retry whole. A phone's camera roll is the first thing anybody
// attaches from a phone, so this gets its own multipart endpoint instead of
// a workaround bent to fit the envelope.
//
// ⚠️ SAME MIDDLEWARE TRIO AS THE COMMAND ROUTE, AND FOR THE SAME REASONS —
// `auth:sanctum` first so an unauthenticated caller never reaches the
// `idempotent` claim, `idempotent` so a replayed upload lands once (a lost
// reply is exactly as possible here as for a command batch), and
// `ability:` gated to WRITE rather than a separate attachments ability: a
// device token that may write tasks may attach files to them, the same way
// a session already could.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE, 'idempotent'])
    ->post('/v1/tasks/{task}/attachments', [TaskAttachmentController::class, 'store'])
    ->name('api.v1.tasks.attachments.store');

// The same upload into a note's prose; the same trio for the same reasons.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::WRITE, 'idempotent'])
    ->post('/v1/notes/{note}/attachments', [TaskAttachmentController::class, 'storeOnNote'])
    ->whereNumber('note')
    ->name('api.v1.notes.attachments.store');

// ⚠️ THE BYTES, NOT THE COMMAND ENVELOPE — the counterpart LIST already had
// (the sync feed) and UPLOAD already had (the route above), but nothing
// answered with a file. The web equivalent lives behind the session guard at
// routes/app.php's own `/attachments/{attachment}` and a bearer token cannot
// pass it, so this is its bearer-authorised twin — see
// TaskAttachmentController::download()'s own docblock for the 404 rule it
// reuses from that controller rather than reimplementing.
//
// ⚠️ NO `idempotent` — a GET that changes nothing has no result to
// deduplicate, the same reasoning the sync route above gives.
//
// ⚠️ `ability:` GATES ON `READ`, NOT `WRITE` LIKE THE UPLOAD ABOVE IT. A
// device token that may only read tasks may still open a file already listed
// in the sync feed's attachment metadata — the same "strictly less than the
// feed already hands it" argument the push registry's comment below makes
// for its own `READ` gate.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->get('/v1/attachments/{attachment}', [TaskAttachmentController::class, 'download'])
    ->whereNumber('attachment')
    ->name('api.v1.attachments.download');

// ⚠️ THE PUSH REGISTRY, GATED ON `READ` RATHER THAN `WRITE`. A push carries a
// task's title to a lock screen, which is strictly less than the sync feed
// already hands the same token — so a read-only device has every right to
// receive reminders about tasks it can already read, and demanding WRITE
// would mean a phone paired for reading could not be reminded of anything.
//
// ⚠️ NO `idempotent` ON THE REGISTRATION, AND IT NEEDS NONE. Registering is
// idempotent by construction: the upsert is keyed on (platform, device_token),
// so the same phone registering twice updates one row rather than making a
// second — see App\Services\Api\PushDevices::register(). Claiming a key for
// it would add a failure mode (a 425 in flight) to a write that already
// cannot duplicate.
//
// ⚠️ AND THE TOKEN A DEVICE REGISTERS UNDER IS NEVER TAKEN FROM THE BODY —
// PushDeviceController reads it from the request's own credential. The
// cascading foreign key on push_devices.token_id is what makes revoking a
// token kill its push channel, and that guarantee is worth nothing if a
// client can nominate which token it is registering under.
Route::middleware(['auth:sanctum', 'ability:' . DeviceTokens::READ])
    ->group(function (): void {
        Route::get('/v1/devices/push', [PushDeviceController::class, 'index'])
            ->name('api.v1.devices.push.index');

        Route::post('/v1/devices/push', [PushDeviceController::class, 'store'])
            ->name('api.v1.devices.push.store');

        Route::delete('/v1/devices/push/{device}', [PushDeviceController::class, 'destroy'])
            ->whereNumber('device')
            ->name('api.v1.devices.push.destroy');
    });

// ⚠️ THE EIGHT ONLINE VERBS FROM THE ⋯ MENU — D8/D9 in
// dev-docs/2026-09-22-mobile-reactions-and-task-menu.md. Every one of these
// is the EXISTING WEB CONTROLLER ACTION, registered again on `/api/v1`, and
// NOTHING WAS FORKED to get here: `TaskController`/`NoteController` resolve
// the row and the workspace through `ResolvesTaskAccess::findTaskOr404()` /
// `findSpaceOr404()`, which call `TenantContext::actIn()` off the ROW rather
// than a header, session or query parameter — the tenancy handbook's own
// rule — and every rule these methods enforce (edit gates, assignee-access
// refusals, the depth cap) lives in the service layer underneath them, not in
// the route or the method. `routes/app.php`'s own routes for the same
// controllers carry no gate middleware beyond `auth` for the same reason.
//
// ⚠️ AUDITED FOR SESSION-BINDING BEFORE THIS WAS WRITTEN, per the batch's
// brief: `duplicate()`, `followUp()`, `reparent()`, `transfer()`,
// `toSpace()`, `spaceOptions()`, `parentOptions()` and `NoteController::
// fromTask()` call only `adminId()` (`Auth::id()`, which resolves off
// whichever guard `auth:sanctum` selected — a bearer token here) and
// `findTaskOr404()`/`findSpaceOr404()`. None call `session()`,
// `Workspaces::current()` (session-backed) or resolve the caller through the
// `web` guard by name. Nothing here needed a fork.
//
// ⚠️ `idempotent` ON EVERY POST, `X-Idempotency-Key` (`IdempotentWrite.php`).
// Duplicate, follow-up, transfer, to-space and to-note each MINT a row — a
// lost reply and a retry would otherwise mint two — and reparent, though it
// mints nothing, carries it for the same reason every write route in this
// file does: uniformity a client can rely on costs nothing on a route that
// happens to be idempotent by construction already.
//
// ⚠️ THE TWO GETS CARRY NO `idempotent` — a read has no result to
// deduplicate, the same reasoning every other GET in this file gives — AND
// `ability:` NAMES `READ`, NOT `WRITE`. `space-options`/`parent-options` list
// what a write COULD do; they write nothing themselves, so a read-only
// device may open the menu and see the picker even though every row in it is
// disabled until the token is upgraded.
//
// ⚠️ EVERY POST IS `ability:WRITE`, INCLUDING TRANSFER: THAT IS THE ROUTE
// `RequireConfirmedEmailForApi`'s ALLOWLIST DOES NOT NAME, so a token that
// has not confirmed its email is refused by the wall before it ever reaches
// the ability check — same as every other task-mutating route.
//
// ⚠️ `SetApiActionLocale` WRAPS ALL EIGHT, AFTER `auth:sanctum` SO IT HAS AN
// AUTHENTICATED CALLER TO READ A PREFERENCE OFF OF, AND BEFORE THE
// CONTROLLER SO A DUPLICATE'S "Copy of …", A FOLLOW-UP'S TITLE/BODY AND
// `personal_space` COME BACK IN THE ACTOR'S OWN LANGUAGE RATHER THAN
// `APP_LOCALE`.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
        Route::post('/v1/tasks/{task}/duplicate', [TaskController::class, 'duplicate'])
            ->whereNumber('task')
            ->name('api.v1.tasks.duplicate');

        Route::post('/v1/tasks/{task}/follow-up', [TaskController::class, 'followUp'])
            ->whereNumber('task')
            ->name('api.v1.tasks.follow-up');

        Route::post('/v1/tasks/{task}/parent', [TaskController::class, 'reparent'])
            ->whereNumber('task')
            ->name('api.v1.tasks.parent');

        Route::post('/v1/tasks/{task}/to-space', [TaskController::class, 'toSpace'])
            ->whereNumber('task')
            ->name('api.v1.tasks.to-space');

        Route::post('/v1/tasks/{task}/transfer', [TaskController::class, 'transfer'])
            ->whereNumber('task')
            ->name('api.v1.tasks.transfer');

        Route::post('/v1/tasks/{task}/to-note', [NoteController::class, 'fromTask'])
            ->whereNumber('task')
            ->name('api.v1.tasks.to-note');

        // The note menu's acts, the web's own actions again (TaskNoteService).
        Route::post('/v1/notes/{note}/duplicate', [NoteController::class, 'duplicate'])
            ->whereNumber('note')
            ->name('api.v1.notes.duplicate');

        Route::post('/v1/notes/{note}/move', [NoteController::class, 'move'])
            ->whereNumber('note')
            ->name('api.v1.notes.move');

        Route::post('/v1/notes/{note}/to-task', [NoteController::class, 'toTask'])
            ->whereNumber('note')
            ->name('api.v1.notes.to-task');
    });

    Route::middleware(['ability:' . DeviceTokens::READ])->group(function (): void {
        Route::get('/v1/tasks/{task}/space-options', [TaskController::class, 'spaceOptions'])
            ->whereNumber('task')
            ->name('api.v1.tasks.space-options');

        Route::get('/v1/notes/{note}/space-options', [NoteController::class, 'spaceOptions'])
            ->whereNumber('note')
            ->name('api.v1.notes.space-options');

        Route::get('/v1/tasks/{task}/parent-options', [TaskController::class, 'parentOptions'])
            ->whereNumber('task')
            ->name('api.v1.tasks.parent-options');
    });
});

// ⚠️ THE PHONE AT WEB PARITY — D6, D9, D16 and D22 of
// dev-docs/2026-09-23-mobile-web-parity.md. The precedent above, extended:
// each is the EXISTING WEB ACTION registered again under `auth:sanctum`, the
// row resolved by `findTaskOr404()`/`findSpaceOr404()` (which `actIn()` off
// the row), every rule in the service below it. Audited for session-binding:
// all read the caller through `adminId()`. Two needed a JSON answer — Stats
// and Goals render Inertia on the web — and take it off the `api.*` route
// name (`StatsController::show()`, `AnswersSettingsPanel`); `history` is the
// drawer's Activity tab as a read of its own rather than the whole drawer.
// Goals' writes answer a device through `settingsSaved()`, which on `api.*`
// answers JSON and never touches the session.
//
// ⚠️ ONLINE-ONLY, AND ON PURPOSE (D6/D9/D16/D22): a merge rewrites two tasks,
// a section mints an id no temp-id path binds, and a report or a close is
// server-computed — none of them is a replay a stale store should make.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    Route::middleware(['ability:' . DeviceTokens::READ])->group(function (): void {
        Route::get('/v1/tasks/{task}/merge-options', [TaskController::class, 'mergeOptions'])
            ->whereNumber('task')
            ->name('api.v1.tasks.merge-options');
        Route::get('/v1/tasks/{task}/merge-preview', [TaskController::class, 'mergePreview'])
            ->whereNumber('task')
            ->name('api.v1.tasks.merge-preview');
        Route::get('/v1/tasks/{task}/history', [TaskController::class, 'history'])
            ->whereNumber('task')
            ->name('api.v1.tasks.history');
        Route::get('/v1/stats', [\App\Http\Controllers\StatsController::class, 'show'])
            ->name('api.v1.stats');
        Route::get('/v1/home/extras', [\App\Http\Controllers\HomeController::class, 'desktopExtras'])
            ->name('api.v1.home.extras');
        Route::get('/v1/account/goals', [\App\Http\Controllers\GoalSettingsController::class, 'show'])
            ->name('api.v1.account.goals');
        Route::get('/v1/plan/close/facts', [\App\Http\Controllers\DayCloseController::class, 'facts'])
            ->name('api.v1.plan.close.facts');
        Route::get('/v1/plan/week/facts', [\App\Http\Controllers\WeekCloseController::class, 'facts'])
            ->name('api.v1.plan.week.facts');
        // ⚠️ S2 of dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md
        // — the desktop's online mounts. Both are the web controller's own
        // read, registered again here, same as every route in this block.
        Route::get('/v1/activity', [\App\Http\Controllers\ActivityController::class, 'online'])
            ->name('api.v1.activity');
        Route::get('/v1/home/today', [\App\Http\Controllers\HomeController::class, 'today'])->name('api.home.today');
        Route::get('/v1/home/stale', [\App\Http\Controllers\HomeController::class, 'stale'])->name('api.v1.home.stale');

        Route::get('/v1/plan/facts', [\App\Http\Controllers\PlannerController::class, 'facts'])
            ->name('api.v1.plan.facts');
        // The habits a feed row does not carry: the diary (a window of days,
        // paged by `before`) and the reward ledger. The reader's own rows only.
        Route::get('/v1/habits/diary', [\App\Http\Controllers\HabitsController::class, 'diary'])
            ->name('api.v1.habits.diary');
        Route::get('/v1/habits/ledger', [\App\Http\Controllers\HabitsController::class, 'ledger'])
            ->name('api.v1.habits.ledger');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
        Route::post('/v1/home/links', [\App\Http\Controllers\HomeController::class, 'arrangeLinks'])
            ->name('api.v1.home.links');
        Route::post('/v1/home/links/reset', [\App\Http\Controllers\HomeController::class, 'resetHomeLinks'])
            ->name('api.v1.home.links.reset');
        Route::post('/v1/home/checklist', [\App\Http\Controllers\HomeController::class, 'dismissChecklist'])
            ->name('api.v1.home.checklist');
        Route::post('/v1/tour', [\App\Http\Controllers\HomeController::class, 'tour'])
            ->name('api.v1.tour');
        Route::post('/v1/tasks/{task}/merge', [TaskController::class, 'merge'])
            ->whereNumber('task')
            ->name('api.v1.tasks.merge');
        Route::post('/v1/spaces/{space}/sections', [\App\Http\Controllers\SpaceSettingsController::class, 'createSection'])
            ->whereNumber('space')
            ->name('api.v1.spaces.sections');
        Route::post('/v1/account/goals', [\App\Http\Controllers\GoalSettingsController::class, 'update'])
            ->name('api.v1.account.goals.store');
        Route::post('/v1/account/goals/reset', [\App\Http\Controllers\GoalSettingsController::class, 'reset'])
            ->name('api.v1.account.goals.reset');
        Route::post('/v1/plan/close', [\App\Http\Controllers\DayCloseController::class, 'close'])
            ->name('api.v1.plan.close');
        Route::post('/v1/plan/close/tomorrow', [\App\Http\Controllers\DayCloseController::class, 'tomorrow'])
            ->name('api.v1.plan.close.tomorrow');
        Route::post('/v1/plan/week/intentions', [\App\Http\Controllers\WeekCloseController::class, 'intentions'])
            ->name('api.v1.plan.week.intentions');
        Route::post('/v1/plan/week/intentions/held', [\App\Http\Controllers\WeekCloseController::class, 'held'])
            ->name('api.v1.plan.week.intentions.held');
        Route::post('/v1/plan/week/close', [\App\Http\Controllers\WeekCloseController::class, 'close'])
            ->name('api.v1.plan.week.close');
    });

    // ⚠️ NO `idempotent` ON EITHER. `connect` mints a fresh nonce every call, so
    // deduplicating it would hand back a stale, likely-expired consent URL;
    // `finish` claims its handoff exactly once by construction
    // (GoogleCalendarOAuth::consumeHandoff()) and a replay is refused, not
    // deduplicated — storing its answer would let two of a phone's own
    // requests spend one handoff.
    Route::middleware(['ability:' . DeviceTokens::WRITE])->group(function (): void {
        // D23 (c): a consent URL whose nonce is bound to this person AND this
        // device token — `GoogleCalendarDeviceController`. Throttled: each call
        // mints a nonce.
        Route::post('/v1/account/google-calendar/connect', [\App\Http\Controllers\GoogleCalendarDeviceController::class, 'connect'])
            ->middleware('throttle:10,1')
            ->name('api.v1.account.google-calendar.connect');
        // The phone's own claim of the handoff the web callback left —
        // GoogleCalendarDeviceController::finish(). Throttled the same as
        // `connect`, for the same reason: nothing else stands between this and
        // a guessing attack on the handoff id.
        Route::post('/v1/account/google-calendar/finish', [\App\Http\Controllers\GoogleCalendarDeviceController::class, 'finish'])
            ->middleware('throttle:10,1')
            ->name('api.v1.account.google-calendar.finish');
    });
});

// ⚠️ THE DESKTOP DRAWER'S ONLINE PIECES — batch 2e of
// dev-docs/2026-09-23-desktop-screens-parity.md. The same precedent as the two
// blocks above: the EXISTING WEB ACTION on `/api/v1`, nothing forked. Each
// resolves its row through `findTaskOr404()`/`findSpaceOr404()`/
// `findCommentOr404()` (which `actIn()` off the row) and reads the caller
// through `adminId()`; the timer's stop and discard are the reader's own run,
// person-scoped as on the web. Audited for session-binding: none.
//
// `GET /v1/tasks/{task}` is `detailPayload()`, the web drawer's own read — the
// server-only facts a device store does not hold (move targets, the source,
// comment pins, the time list and run, the activity timeline).
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    Route::middleware(['ability:' . DeviceTokens::READ])->group(function (): void {
        Route::get('/v1/tasks/{task}', [TaskController::class, 'show'])
            ->whereNumber('task')
            ->name('api.v1.tasks.show');
        Route::get('/v1/tasks/{task}/access', [TaskController::class, 'accessPanel'])
            ->whereNumber('task')
            ->name('api.v1.tasks.access');
        Route::get('/v1/timer/current', [TaskController::class, 'currentTimer'])
            ->name('api.v1.timer.current');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
        Route::post('/v1/tasks/{task}/update', [TaskController::class, 'update'])
            ->whereNumber('task')
            ->name('api.v1.tasks.update');
        Route::post('/v1/tasks/{task}/steps', [\App\Http\Controllers\TaskAiController::class, 'steps'])
            ->whereNumber('task')
            ->name('api.v1.tasks.steps');
        Route::post('/v1/tasks/{task}/move-to-space', [TaskController::class, 'moveToSpace'])
            ->whereNumber('task')
            ->name('api.v1.tasks.move-to-space');
        Route::post('/v1/tasks/{task}/labels/create', [TaskController::class, 'createLabel'])
            ->whereNumber('task')
            ->name('api.v1.tasks.labels.create');
        Route::post('/v1/tasks/{task}/timer/start', [TaskController::class, 'startTimer'])
            ->whereNumber('task')
            ->name('api.v1.tasks.timer.start');
        Route::post('/v1/tasks/{task}/complete', [TaskController::class, 'complete'])
            ->whereNumber('task')
            ->name('api.v1.tasks.complete');
        Route::post('/v1/timer/stop', [TaskController::class, 'stopTimer'])
            ->name('api.v1.timer.stop');
        Route::post('/v1/timer/pause', [TaskController::class, 'pauseTimer'])
            ->name('api.v1.timer.pause');
        Route::post('/v1/timer/resume', [TaskController::class, 'resumeTimer'])
            ->name('api.v1.timer.resume');
        Route::post('/v1/timer/discard', [TaskController::class, 'discardTimer'])
            ->name('api.v1.timer.discard');
        Route::post('/v1/comments/{comment}/pin', [\App\Http\Controllers\CommentController::class, 'pin'])
            ->whereNumber('comment')
            ->name('api.v1.comments.pin');
        // Stop's offer to tick off the block the run sat in — `offerTimeBlock()`.
        // The block is the reader's own (`ownBlockOrFail()`); another's is a 404.
        Route::post('/v1/blocks/{block}/complete', [\App\Http\Controllers\TimeBlockController::class, 'complete'])
            ->whereNumber('block')
            ->name('api.v1.blocks.complete');
        Route::post('/v1/blocks/{block}/repeat', [\App\Http\Controllers\TimeBlockRecurrenceController::class, 'store'])
            ->whereNumber('block')
            ->name('api.v1.blocks.repeat');
        Route::post('/v1/block-recurrences/{rule}/update', [\App\Http\Controllers\TimeBlockRecurrenceController::class, 'update'])
            ->whereNumber('rule')
            ->name('api.v1.block-recurrences.update');
        Route::post('/v1/block-recurrences/{rule}/delete', [\App\Http\Controllers\TimeBlockRecurrenceController::class, 'destroy'])
            ->whereNumber('rule')
            ->name('api.v1.block-recurrences.delete');
        Route::post('/v1/tasks/{task}/time', [TaskController::class, 'logTime'])
            ->whereNumber('task')
            ->name('api.v1.tasks.time');
    });
});

// ⚠️ PLAN WITH AI AND THE BIN, ON THE PHONE — the S1 precedent above: each is
// the web's own action registered again under `auth:sanctum`, the membership
// the gate exactly as on the web (neither web route carries more), every rule
// in the controller or the service below it. `planFromMaterial()` resolves its
// board through `findSpaceOr404()`; the bin's writes resolve each task in
// `TaskTrashService`, which `actIn()`s off the row. Only the bin's list needed
// a JSON answer, taken off the `api.*` route name (`TrashController::index()`).
//
// ⚠️ ONLINE-ONLY: a proposal is a billed server read, and a restore or a purge
// acts on a row a device does not hold — the bin is not in the feed.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    Route::middleware(['ability:' . DeviceTokens::READ])->group(function (): void {
        Route::get('/v1/trash', [\App\Http\Controllers\TrashController::class, 'index'])
            ->name('api.v1.trash');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
        Route::post('/v1/plan/extract', [\App\Http\Controllers\TaskAiController::class, 'planFromMaterial'])
            ->name('api.v1.plan.extract');
        // The same "Allow" as the web's `/ai-consent` — `Ai::metered()` refuses every send without it.
        Route::post('/v1/ai-consent', [\App\Http\Controllers\AiConsentController::class, 'store'])
            ->name('api.v1.ai-consent');
        Route::delete('/v1/ai-consent', [\App\Http\Controllers\AiConsentController::class, 'destroy'])
            ->name('api.v1.ai-consent.withdraw');
        Route::post('/v1/tasks/{task}/restore', [\App\Http\Controllers\TrashController::class, 'restore'])
            ->whereNumber('task')
            ->name('api.v1.tasks.restore');
        Route::post('/v1/tasks/{task}/purge', [\App\Http\Controllers\TrashController::class, 'purge'])
            ->whereNumber('task')
            ->name('api.v1.tasks.purge');
        Route::post('/v1/notes/{note}/restore', [\App\Http\Controllers\TrashController::class, 'restoreNote'])
            ->whereNumber('note')
            ->name('api.v1.notes.restore');
        Route::post('/v1/notes/{note}/purge', [\App\Http\Controllers\TrashController::class, 'purgeNote'])
            ->whereNumber('note')
            ->name('api.v1.notes.purge');
        Route::post('/v1/trash/bulk', [\App\Http\Controllers\TrashController::class, 'bulk'])
            ->name('api.v1.trash.bulk');
        Route::post('/v1/trash/empty', [\App\Http\Controllers\TrashController::class, 'empty'])
            ->name('api.v1.trash.empty');
    });
});

// ⚠️ A2 OF dev-docs/2026-09-24-desktop-settings-and-language.md — four more
// account settings tabs, on the same precedent as Goals above: the EXISTING
// WEB CONTROLLER METHOD, registered again here, nothing forked except where
// noted. `settingsSaved()`/`setFlashMessage()` already answer `api.*` with
// JSON and never touch the session (A0, 5fe48944).
//
// ⚠️ SESSION-BINDING AUDIT (before this mount, per the plan's brief):
// `NotificationSettingsController`, `HabitSettingsController`,
// `ComposeSettingsController` and `MailSettingsController` were grepped for
// `session`, `flash` and `Workspaces::current`. Every hit in all four is
// either a docblock/comment or a call to `getFlashMessage()`/
// `setFlashMessage()` — the `Controller` base already forks those on
// `api.*` (no `Session::save()`, the verdict kept on the request instead).
// None of the four controllers, nor the services underneath them
// (`TaskNotificationPreferences`, `LiveUpdatePreference`, `HabitPreferences`,
// `TaskComposeDefaults`, `TaskMailTokenService`, `TasksMailboxSettings`), call
// `session()`, `Session::`, or `Workspaces::current()`. Nothing here needed a
// fork beyond `MailSettingsController::show()` withholding the address (next
// paragraph).
//
// ⚠️ MAIL TO TASK MIRRORS ON/OFF ONLY. The address and the regenerate stay
// browser-only (the plan's "long-lived secrets" rule): `show()` now checks
// `routeIs('api.*')` and never calls `addressFor()` nor answers a
// `mailAddress` key on that branch — a `READ`-ability bearer token is a
// standing grant a lost device keeps until revoked, and the web page is the
// only place the address itself may still ride a request.
//
// ⚠️ ACCOUNT-LEVEL, NOT WORKSPACE. All four tabs key their row off the
// session's own admin id (`adminId()` → `Auth::id()`), same as the web routes
// they mirror; none reads or writes tenant data, so none of this needed
// `{tenant}` in the path or an `actIn()` call — unlike A4's workspace mirrors.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    Route::middleware(['ability:' . DeviceTokens::READ])->group(function (): void {
        Route::get('/v1/account/notifications', [\App\Http\Controllers\NotificationSettingsController::class, 'show'])
            ->name('api.v1.account.notifications');
        Route::get('/v1/account/habits', [\App\Http\Controllers\HabitSettingsController::class, 'show'])
            ->name('api.v1.account.habits');
        Route::get('/v1/account/new-tasks', [\App\Http\Controllers\ComposeSettingsController::class, 'show'])
            ->name('api.v1.account.new-tasks');
        // ⚠️ NO ADDRESS ON THIS BRANCH — see the block comment above.
        Route::get('/v1/account/email', [\App\Http\Controllers\MailSettingsController::class, 'show'])
            ->name('api.v1.account.email');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
        Route::post('/v1/account/notifications', [\App\Http\Controllers\NotificationSettingsController::class, 'update'])
            ->name('api.v1.account.notifications.store');
        Route::post('/v1/account/habits', [\App\Http\Controllers\HabitSettingsController::class, 'update'])
            ->name('api.v1.account.habits.store');
        Route::post('/v1/account/new-tasks', [\App\Http\Controllers\ComposeSettingsController::class, 'update'])
            ->name('api.v1.account.new-tasks.store');
        // The task timeline's "All activity | Comments" choice: the web's own
        // `/preferences/task-history`.
        Route::post('/v1/account/task-history', [\App\Http\Controllers\PreferenceController::class, 'taskHistory'])
            ->name('api.v1.account.task-history');
        Route::post('/v1/account/new-tasks/reset', [\App\Http\Controllers\ComposeSettingsController::class, 'reset'])
            ->name('api.v1.account.new-tasks.reset');
        // The on/off switch only — `regenerate` is not mirrored (the address
        // it rotates is browser-only).
        Route::post('/v1/account/email/enabled', [\App\Http\Controllers\MailSettingsController::class, 'enabled'])
            ->name('api.v1.account.email.enabled');
    });
});

// ⚠️ A3 OF dev-docs/2026-09-24-desktop-settings-and-language.md — the
// Calendars tab, on the A2 precedent: the EXISTING WEB CONTROLLER METHOD on
// `/api/v1` + its web path. Every write answers through `settingsSaved()`
// (JSON on `api.*`, no session) with the tab's `section`.
//
// ⚠️ SESSION-BINDING AUDIT: `CalendarFeedController`,
// `CalendarSubscriptionController` and `GoogleCalendarController`, and the
// services under them (`TaskCalendarFeedService`, `Subscriptions\*`,
// `Google\*`), were grepped for `session`, `flash` and `Workspaces::current`.
// The hits are comments, `setFlashMessage()` (forked in the base `Controller`
// since A0), `CalendarFeedController::show()`'s `getFlashMessage()` (forked
// to null on `api.*`), and `GoogleCalendarOAuth`'s `Session::put/pull` of
// the OAuth nonce — reached only from `connect()`/`callback()`, which are
// NOT mounted here: they redirect a whole browser, and the device flow has
// its own pair above (`GoogleCalendarDeviceController`). Refresh renews the
// access token from the stored refresh token over HTTP; no session, no
// redirect. No `Workspaces::current()` anywhere.
//
// ⚠️ NOT MOUNTED, BROWSER-ONLY: feed create and regenerate (each mints a feed
// address, a standing key the desktop cannot be shown — the GET withholds
// `url`/`webcal`/`googleUrl`), Google connect/callback (OAuth). Subscription
// addresses come back as `maskedUrl()` — the host and `/…`, nothing else.
//
// ⚠️ ACCOUNT-LEVEL, NOT WORKSPACE. `calendar_feeds`, `calendar_subscriptions`
// and `google_*` carry `user_id` and no `tenant_id` (unprotected, category
// C/D); every lookup matches the id AND `adminId()` in one query, so another
// reader's id is the same no-op the web gives. No `{tenant}`, no `actIn()`.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    Route::middleware(['ability:' . DeviceTokens::READ])->group(function (): void {
        // `?section=feeds|subscribe|google`, as on the web. No address, no key.
        Route::get('/v1/account/calendar-feeds', [\App\Http\Controllers\CalendarFeedController::class, 'show'])
            ->name('api.v1.account.calendar-feeds');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function (): void {
        Route::post('/v1/account/calendar-feeds/{feed}', [\App\Http\Controllers\CalendarFeedController::class, 'update'])
            ->whereNumber('feed')
            ->name('api.v1.account.calendar-feeds.update');
        Route::post('/v1/account/calendar-feeds/{feed}/delete', [\App\Http\Controllers\CalendarFeedController::class, 'destroy'])
            ->whereNumber('feed')
            ->name('api.v1.account.calendar-feeds.delete');

        // ⚠️ THE WEB'S THROTTLE PREFIXES, so web + API is one budget per reader.
        Route::post('/v1/account/google-calendar/refresh', [\App\Http\Controllers\GoogleCalendarController::class, 'refresh'])
            ->middleware('throttle:10,1,google-refresh')
            ->name('api.v1.account.google-calendar.refresh');
        Route::post('/v1/account/google-calendar/calendars', [\App\Http\Controllers\GoogleCalendarController::class, 'calendars'])
            ->name('api.v1.account.google-calendar.calendars');
        // Deletes our copy of the grant only — no OAuth round trip.
        Route::post('/v1/account/google-calendar/disconnect', [\App\Http\Controllers\GoogleCalendarController::class, 'disconnect'])
            ->name('api.v1.account.google-calendar.disconnect');

        Route::post('/v1/account/calendar-subscriptions', [\App\Http\Controllers\CalendarSubscriptionController::class, 'store'])
            ->middleware('throttle:10,1,calendar-subscriptions')
            ->name('api.v1.account.calendar-subscriptions.store');
        Route::post('/v1/account/calendar-subscriptions/{subscription}', [\App\Http\Controllers\CalendarSubscriptionController::class, 'update'])
            ->whereNumber('subscription')
            ->middleware('throttle:10,1,calendar-subscriptions')
            ->name('api.v1.account.calendar-subscriptions.update');
        Route::post('/v1/account/calendar-subscriptions/{subscription}/refresh', [\App\Http\Controllers\CalendarSubscriptionController::class, 'refresh'])
            ->whereNumber('subscription')
            ->middleware('throttle:10,1,calendar-subscriptions')
            ->name('api.v1.account.calendar-subscriptions.refresh');
        Route::post('/v1/account/calendar-subscriptions/{subscription}/delete', [\App\Http\Controllers\CalendarSubscriptionController::class, 'destroy'])
            ->whereNumber('subscription')
            ->middleware('throttle:10,1,calendar-subscriptions')
            ->name('api.v1.account.calendar-subscriptions.delete');
    });
});

// ⚠️ A4 OF dev-docs/2026-09-24-desktop-settings-and-language.md — the
// Workspace section, on the A2/A3 precedent: the EXISTING WEB CONTROLLER
// METHOD on `/api/v1` + its web path, EXCEPT THAT EVERY PATH NAMES ITS
// WORKSPACE (`/v1/workspace/{tenant}/…`).
//
// ⚠️ NO `tenant.admin`. It asks about `TenantContext::applied()` — on
// `api.*` the `X-Tenant-Id` header or the token's default — never the
// workspace being written. `ActInPathWorkspace` checks `{tenant}` against the
// membership list `SetApiTenantContext` wrote from `tenant_users`, then the
// admin role in THAT workspace (members for the templates list, as on the
// web), answers 403 otherwise, and `actIn()`s it — reads included. It also
// overwrites `?workspace=` and `tenant_id` with the path, so a body naming
// another workspace is never honoured. The controllers' own `assertAdminOf()`
// still runs behind it.
//
// ⚠️ SESSION-BINDING AUDIT (`session`, `flash`, `Workspaces::current` in the
// controllers and their services): `setFlashMessage()` is forked in the base
// `Controller` (A0); `sectionScreen()`'s `getFlashMessage()` is skipped on
// `api.*`, which answers the props as JSON; People's `show()` session read
// and `mintLink()`'s `session()->flash()` of the invitation URL are forked
// (the URL rides the add's JSON answer); `InvitationController`'s
// `session()->put('active_tenant_id')` is in `take()`/`accept()`, not
// mounted; `Locales::chosen()` is reached only from registration. No
// `Workspaces::current()` anywhere.
//
// ⚠️ BROWSER-ONLY, NOT MOUNTED: plan, nonprofit, delete, Payments, New
// workspace, and the workspace export (a throttled zip download).
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    $web = \App\Http\Controllers\WorkspaceController::class;
    $people = \App\Http\Controllers\WorkspacePeopleController::class;
    $inPath = \App\Http\Middleware\ActInPathWorkspace::class;

    Route::middleware(['ability:' . DeviceTokens::READ, $inPath])->group(function () use ($web, $people): void {
        Route::get('/v1/workspace/{tenant}/general', [$web, 'show'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.general');
        Route::get('/v1/workspace/{tenant}/people', [$people, 'show'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.people');
        Route::get('/v1/workspace/{tenant}/teams', [\App\Http\Controllers\TeamController::class, 'index'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.teams');
        Route::get('/v1/workspace/{tenant}/reminders', [\App\Http\Controllers\ReminderSettingsController::class, 'show'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.reminders');
        Route::get('/v1/workspace/{tenant}/ai', [\App\Http\Controllers\AiSettingsController::class, 'show'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.ai');
    });

    Route::middleware(['ability:' . DeviceTokens::READ, $inPath . ':member'])->group(function (): void {
        Route::get('/v1/workspace/{tenant}/templates', [\App\Http\Controllers\SpaceTemplateController::class, 'index'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.templates');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent', $inPath])->group(function () use ($web, $people): void {
        Route::post('/v1/workspace/{tenant}/general', [$web, 'update'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.general.store');
        Route::post('/v1/workspace/{tenant}/language', [$web, 'language'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.language');
        // Same `WorkspaceImageRequest` limits as the web; its own throttle,
        // since every upload is a decode and a re-encode.
        Route::post('/v1/workspace/{tenant}/image', [$web, 'storeImage'])
            ->whereNumber('tenant')
            ->middleware('throttle:10,1,workspace-image')
            ->name('api.v1.workspace.image.store');
        Route::post('/v1/workspace/{tenant}/image/remove', [$web, 'removeImage'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.image.remove');

        // The mail it may send is already limited in `mayMail()`, shared with the web.
        Route::post('/v1/workspace/{tenant}/people/add', [$people, 'add'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.people.add');
        Route::post('/v1/workspace/{tenant}/people/role', [$people, 'role'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.people.role');
        Route::post('/v1/workspace/{tenant}/people/suspend', [$people, 'suspend'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.people.suspend');
        Route::post('/v1/workspace/{tenant}/people/remove', [$people, 'remove'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.people.remove');
        Route::post('/v1/workspace/{tenant}/invitations/{invitation}/revoke', [\App\Http\Controllers\InvitationController::class, 'revoke'])
            ->whereNumber('tenant')
            ->whereNumber('invitation')
            ->name('api.v1.workspace.invitation.revoke');

        Route::post('/v1/workspace/{tenant}/reminders', [\App\Http\Controllers\ReminderSettingsController::class, 'update'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.reminders.store');
        Route::post('/v1/workspace/{tenant}/ai', [\App\Http\Controllers\AiSettingsController::class, 'update'])
            ->whereNumber('tenant')
            ->name('api.v1.workspace.ai.store');
    });

    // Rename and delete are gated in `SpaceTemplateService` (creator or
    // admin), as on the web; the template must be the path workspace's.
    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent', $inPath . ':member'])->group(function (): void {
        Route::post('/v1/workspace/{tenant}/templates/{id}/update', [\App\Http\Controllers\SpaceTemplateController::class, 'update'])
            ->whereNumber('tenant')
            ->whereNumber('id')
            ->name('api.v1.workspace.templates.update');
        Route::post('/v1/workspace/{tenant}/templates/{id}/delete', [\App\Http\Controllers\SpaceTemplateController::class, 'destroy'])
            ->whereNumber('tenant')
            ->whereNumber('id')
            ->name('api.v1.workspace.templates.delete');
    });
});

// ⚠️ A5 OF dev-docs/2026-09-24-desktop-settings-and-language.md — a board's
// Settings (the Space pane, Labels, Fields, View tabs, Share) and its masthead
// (identity and access), on the A2 precedent: the EXISTING WEB CONTROLLER
// METHOD on `/api/v1` + its web path. Sections are queued commands already
// (`TaskCommandRegistry`), and so is the masthead's pin (`space.pin`); the
// bin is a later step. Two reads have no web path of their own — `mast` and
// `access` are the board page's Inertia props, answered here as JSON.
//
// ⚠️ TENANCY IS THE ROW'S, AS ON THE WEB: `findSpaceOr404()` resolves the
// board through `Space::visibleTo()` over every membership (a stranger, and a
// board of a workspace the token is not in, is the same 404 every
// `/api/v1/spaces|tasks/{id}` route answers) and `actIn()`s its workspace; a
// label or field resolves its board the same way. The role (viewer, editor,
// owner) is checked in the service, 403 above it. No `{tenant}`, no header.
//
// ⚠️ SESSION-BINDING AUDIT (`session`, `flash`, `Workspaces::current` in
// `SpaceSettingsController`, `SpacePublishController`, `SpaceController`'s
// mounted methods, their FormRequests and `TaskSpaceService`,
// `SpacePublication`, `SpaceTemplateService`, `TaskFieldService`,
// `SpaceTabs`, `SpaceImage`, `SpaceMast`, `SpaceAudience`): the hits are
// comments, `appScreen()`'s `getFlashMessage()` (skipped: `show()` answers
// `api.*` first) and `SpaceController::preferredWorkspace()`'s session read,
// reached only from the board page, not mounted. No `Workspaces::current()`.
//
// ⚠️ SECRETS: the settings GET withholds the published address (`url`); only
// publish, regenerate and `GET /v1/spaces/{space}/publication` (a WRITE
// ability, manager-only, `no-store`, never `idempotent`) answer it, and the
// idempotency store retains none of them.
// Space access carries no link or token.
Route::middleware(['auth:sanctum', SetApiActionLocale::class])->group(function (): void {
    $settings = \App\Http\Controllers\SpaceSettingsController::class;
    $space = \App\Http\Controllers\SpaceController::class;
    $publish = \App\Http\Controllers\SpacePublishController::class;

    Route::middleware(['ability:' . DeviceTokens::READ])->group(function () use ($settings, $space): void {
        Route::get('/v1/spaces', [$space, 'directory'])->name('api.v1.spaces.index');
        Route::get('/v1/spaces/create-options', [$space, 'directoryCreateOptions'])->name('api.v1.spaces.create-options');
        Route::get('/v1/spaces/{space}/files', [\App\Http\Controllers\FilesController::class, 'apiForSpace'])
            ->whereNumber('space')->name('api.v1.spaces.files');
        Route::get('/v1/spaces/{space}/settings', [$settings, 'show'])
            ->whereNumber('space')
            ->name('api.v1.spaces.settings');
        Route::get('/v1/spaces/{space}/mast', [$settings, 'mast'])
            ->whereNumber('space')
            ->name('api.v1.spaces.mast');
        Route::get('/v1/spaces/{space}/access', [$settings, 'roster'])
            ->whereNumber('space')
            ->name('api.v1.spaces.access');
        // The face's picture, which the web serves to the session guard only.
        Route::get('/v1/spaces/{space}/icon', [$space, 'showIcon'])
            ->whereNumber('space')
            ->name('api.v1.spaces.icon');
    });

    // The existing publication's address, for a phone that must never re-post
    // publish. WRITE, not READ: the address is a standing read key. No
    // `idempotent`: nothing may retain the body.
    Route::middleware(['ability:' . DeviceTokens::WRITE])->group(function () use ($publish): void {
        Route::get('/v1/spaces/{space}/publication', [$publish, 'show'])
            ->whereNumber('space')
            ->name('api.v1.spaces.publication');
    });

    Route::middleware(['ability:' . DeviceTokens::WRITE, 'idempotent'])->group(function () use ($settings, $space, $publish): void {
        Route::post('/v1/spaces', [$space, 'store'])->name('api.v1.spaces.store');
        // Labels, Fields, View tabs.
        Route::post('/v1/spaces/{space}/labels', [$settings, 'createLabel'])
            ->whereNumber('space')
            ->name('api.v1.spaces.labels.store');
        Route::post('/v1/labels/{label}/update', [$settings, 'updateLabel'])
            ->whereNumber('label')
            ->name('api.v1.labels.update');
        Route::post('/v1/labels/{label}/delete', [$settings, 'deleteLabel'])
            ->whereNumber('label')
            ->name('api.v1.labels.delete');
        Route::post('/v1/spaces/{space}/fields', [$settings, 'createField'])
            ->whereNumber('space')
            ->name('api.v1.spaces.fields');
        Route::post('/v1/spaces/{space}/fields/template', [$settings, 'addTemplateField'])
            ->whereNumber('space')
            ->name('api.v1.spaces.fields.template');
        Route::post('/v1/spaces/{space}/fields/reorder', [$settings, 'reorderFields'])
            ->whereNumber('space')
            ->name('api.v1.spaces.fields.reorder');
        Route::post('/v1/fields/{field}/update', [$settings, 'updateField'])
            ->whereNumber('field')
            ->name('api.v1.fields.update');
        Route::post('/v1/fields/{field}/delete', [$settings, 'deleteField'])
            ->whereNumber('field')
            ->name('api.v1.fields.delete');
        Route::post('/v1/spaces/{space}/tabs', [$settings, 'tabs'])
            ->whereNumber('space')
            ->name('api.v1.spaces.tabs');

        // Share — the owner's, as on the web (`SpacePublication`).
        Route::post('/v1/spaces/{space}/publish', [$publish, 'store'])
            ->whereNumber('space')
            ->name('api.v1.spaces.publish');
        Route::post('/v1/spaces/{space}/publish/regenerate', [$publish, 'regenerate'])
            ->whereNumber('space')
            ->name('api.v1.spaces.publish.regenerate');
        Route::post('/v1/spaces/{space}/publish/delete', [$publish, 'destroy'])
            ->whereNumber('space')
            ->name('api.v1.spaces.publish.delete');

        // The Space pane. `restore` is un-archive; a DELETED board comes back
        // through the bin (step T). Delete and duplicate each carry their own
        // throttle: one rewrites a board's rows, the other copies them.
        Route::post('/v1/spaces/{space}/archive', [$space, 'archive'])
            ->whereNumber('space')
            ->name('api.v1.spaces.archive');
        Route::post('/v1/spaces/{space}/restore', [$space, 'restore'])
            ->whereNumber('space')
            ->name('api.v1.spaces.restore');
        Route::post('/v1/spaces/{space}/delete', [$space, 'destroy'])
            ->whereNumber('space')
            ->middleware('throttle:10,1,space-destroy')
            ->name('api.v1.spaces.delete');
        Route::post('/v1/spaces/{space}/duplicate', [$space, 'duplicate'])
            ->whereNumber('space')
            ->middleware('throttle:10,1,space-duplicate')
            ->name('api.v1.spaces.duplicate');
        Route::post('/v1/spaces/{space}/template', [$space, 'saveTemplate'])
            ->whereNumber('space')
            ->name('api.v1.spaces.template');

        // The masthead: identity, then access.
        Route::post('/v1/spaces/{space}/update', [$space, 'update'])
            ->whereNumber('space')
            ->name('api.v1.spaces.update');
        // Every upload is a decode and a re-encode.
        Route::post('/v1/spaces/{space}/icon', [$space, 'storeIcon'])
            ->whereNumber('space')
            ->middleware('throttle:10,1,space-icon')
            ->name('api.v1.spaces.icon.store');
        Route::post('/v1/spaces/{space}/icon/remove', [$space, 'removeIcon'])
            ->whereNumber('space')
            ->name('api.v1.spaces.icon.remove');
        Route::post('/v1/spaces/{space}/visibility', [$space, 'visibility'])
            ->whereNumber('space')
            ->name('api.v1.spaces.visibility');
        Route::post('/v1/spaces/{space}/members', [$settings, 'addMember'])
            ->whereNumber('space')
            ->name('api.v1.spaces.members');
        Route::post('/v1/spaces/{space}/members/remove', [$settings, 'removeMember'])
            ->whereNumber('space')
            ->name('api.v1.spaces.members.remove');
        Route::post('/v1/spaces/{space}/teams', [$settings, 'grantTeam'])
            ->whereNumber('space')
            ->name('api.v1.spaces.teams');
        Route::post('/v1/spaces/{space}/teams/remove', [$settings, 'revokeTeam'])
            ->whereNumber('space')
            ->name('api.v1.spaces.teams.remove');
    });
});

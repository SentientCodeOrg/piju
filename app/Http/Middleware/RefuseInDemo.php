<?php

namespace App\Http\Middleware;

use App\Support\Demo;
use App\Support\DemoRefused;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * What the shared demo account may not do on the web: change who it is, send
 * mail, publish, upload, fetch a URL, spend on AI, touch the plan or the
 * workspace's roster.
 *
 * ⚠️ A DENY-LIST, SO `DemoLockdownTest` IS THE GUARD. It enumerates every
 * non-GET `web` route behind `auth` and fails unless it is in {@see self::MAP}
 * or in the test's own ALLOWED list with a reason. A route added next month
 * fails the build until somebody classifies it here.
 *
 * ⚠️ WHOLE CONTROLLERS (`'*'`) WHERE A GET HAS EFFECTS: the email-to-task page
 * mints a live inbound address on `show`, and the Security page lists every
 * visitor's IP.
 *
 * `web` only. A cookie authenticates nothing on `api/*`, and a bearer token
 * is refused at its issuer ({@see \App\Services\Api\DeviceTokens::mint()}).
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D2-D4
 */
final class RefuseInDemo
{
    /** Controller class => the methods refused, or '*' for all of them. */
    public const MAP = [
        // A: who the account is.
        \App\Http\Controllers\ProfileController::class => ['update', 'resendEmailChange', 'cancelEmailChange', 'password', 'storeAvatar', 'removeAvatar', 'unlink', 'timezone'],
        \App\Http\Controllers\ConfirmEmailDialogController::class => '*',
        \App\Http\Controllers\AccountDangerController::class => '*',
        \App\Http\Controllers\SecurityController::class => '*',
        \App\Http\Controllers\DeviceTokenController::class => '*',
        \App\Http\Controllers\ExportController::class => ['personal'], // sessions: every visitor's IP, agent and session id
        \App\Http\Controllers\GoogleCalendarController::class => '*',
        \App\Http\Controllers\GoogleCalendarDeviceController::class => '*',
        \App\Http\Controllers\CalendarSubscriptionController::class => ['store', 'update', 'refresh', 'destroy'],
        \App\Http\Controllers\Auth\SocialController::class => ['link'],
        // A/B: email-to-task.
        \App\Http\Controllers\MailSettingsController::class => '*',
        // B: invitations and mail to other people.
        \App\Http\Controllers\WorkspacePeopleController::class => ['add', 'role', 'suspend', 'remove'],
        \App\Http\Controllers\InvitationController::class => ['take', 'decline', 'accept'],
        \App\Http\Controllers\BugReportController::class => ['store'],
        \App\Http\Controllers\ContentReportController::class => ['store'],
        // C: publishing, uploads, URL fetches.
        \App\Http\Controllers\SpacePublishController::class => '*',
        \App\Http\Controllers\NoteShareController::class => '*',
        \App\Http\Controllers\CalendarFeedController::class => '*',
        \App\Http\Controllers\AttachmentController::class => ['store', 'storeOnNote'],
        \App\Http\Controllers\NoteController::class => ['duplicate'], // copies the note's files: an upload by another door
        \App\Http\Controllers\NoteImportController::class => ['store', 'convert'],
        \App\Http\Controllers\SpaceController::class => ['storeIcon'],
        \App\Http\Controllers\WorkspaceController::class => ['storeImage', 'plan', 'create', 'language'],
        \App\Http\Controllers\WorkspaceNonprofitController::class => ['apply'],
        \App\Http\Controllers\LinkTitleController::class => ['resolve'],
        // D: plan, deletion, AI (cost).
        \App\Http\Controllers\WorkspaceDangerController::class => '*',
        \App\Http\Controllers\AiSettingsController::class => ['update'],
        \App\Http\Controllers\TaskAiController::class => '*',
        \App\Http\Controllers\NoteAiController::class => '*',
        \App\Http\Controllers\AiConsentController::class => '*',
    ];

    /** Whether the demo may not run this route. */
    public static function refuses(Route $route): bool
    {
        $class = $route->getControllerClass();
        $methods = self::MAP[$class] ?? null;

        return $methods === '*' || ($methods !== null && in_array($route->getActionMethod(), $methods, true));
    }

    public function handle(Request $request, Closure $next): Response
    {
        $route = $request->route();

        if ($route instanceof Route && self::refuses($route) && Demo::is(Auth::guard('web')->user())) {
            throw new DemoRefused();
        }

        return $next($request);
    }
}

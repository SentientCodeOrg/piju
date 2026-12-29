<?php

namespace App\Providers;

use App\Services\MentionNames;
use App\Services\TaskAccessService;
use App\Contracts\HostAi;
use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Contracts\HostFileStore;
use App\Contracts\HostMailer;
use App\Contracts\HostNotifier;
use App\Contracts\PushSender;
use App\Support\Ai;
use App\Support\Clock;
use App\Support\Directory;
use App\Support\FileStore;
use App\Support\Mailer;
use App\Support\LogPushSender;
use App\Support\Push\ApnsPushSender;
use App\Support\Push\FcmPushSender;
use App\Support\Push\PlatformPushSender;
use App\Services\Api\PushDevices;
use Illuminate\Http\Client\Factory as Http;
use App\Support\Notifier;
use App\Events\UserPurged;
use App\Listeners\ClearTasksForDeletedUser;
use App\Models\Task;
use App\Services\TaskLiveBroadcaster;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;
use App\Support\SpacePath;
use Illuminate\Support\Facades\Route;

/**
 * The six seams, bound to their real implementations.
 *
 * ⚠️ THESE INTERFACES ARE NOT A PACKAGE BOUNDARY ANY MORE, and they are kept
 * anyway. They were written so the module could be lifted out of a host, and
 * that job is done — but they are also the only reason the lift was possible,
 * and collapsing them into direct calls during a 800-file move would have
 * multiplied the risk for no gain. Collapse them later, with the suite green,
 * or leave them: an interface with one implementation is cheap.
 *
 * ⚠️ SINGLETONS, EXCEPT WHERE MEMOISATION WOULD LIE. {@see Directory} caches
 * rosters and teams but deliberately NOT individual people — memoising a person
 * by id served a renamed user their old name for the rest of the request.
 */
class TasksServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(HostDirectory::class, Directory::class);
        $this->app->singleton(HostMailer::class, Mailer::class);
        $this->app->singleton(HostFileStore::class, FileStore::class);
        $this->app->singleton(HostNotifier::class, Notifier::class);

        // ⚠️ ONE PORT, ONE DRIVER PER PLATFORM, AND A FALLBACK THAT ONLY LOGS.
        // `SendTaskPushNotification` resolves this once per PERSON and loops
        // over their handsets — deliberately, so the access check and the task
        // lookup happen once — and those handsets can be an iPhone and an
        // Android tablet. PlatformPushSender is what makes one port answer for
        // both without putting the transport back inside the job.
        //
        // ⚠️ AND A PLATFORM WITH NO CREDENTIALS FALLS BACK RATHER THAN GOING
        // UNBOUND. Apple issues a `.p8` to whoever owns the developer account
        // and Google issues a service account to whoever owns the Firebase
        // project; an instance holding one and not the other is the ordinary
        // state for weeks. An unbound port throws BindingResolutionException
        // from inside a queued job, which becomes a failed job nobody reads —
        // this application has already been bitten by exactly that shape once,
        // when GoogleFontManifest arrived unbound and every call fell into a
        // catch written for a different failure. A driver that plainly does
        // nothing is legible. An absent binding is not.
        $this->app->singleton(PushSender::class, function ($app): PushSender {
            return new PlatformPushSender($this->pushDrivers($app->make(Http::class)), new LogPushSender());
        });
        // ⚠️ A SINGLETON BECAUSE IT COLLECTS, and a collector that is rebuilt
        // per injection collects nothing. TaskFieldService takes it as a
        // constructor argument while the model listeners below resolve it per
        // call; without this binding those are two different objects, each
        // holding half a unit of work, and flush() sends whichever half it
        // happens to be holding. Nothing errors — the board simply misses
        // changes, which is the failure mode this whole class is built to
        // avoid.
        $this->app->singleton(TaskLiveBroadcaster::class);

        // ⚠️ ONE ACCESS CACHE PER REQUEST, AND FOR THE SAME REASON AS THE
        // BROADCASTER ABOVE: it MEMOISES. TaskAccessService keeps visible
        // space ids, roles, grants and the superadmin answer, and `flush()`
        // exists because those go stale the moment a board or a membership is
        // written — every service that writes one calls it.
        //
        // Resolved fresh per injection, that flush reached nobody else.
        // Measured: SectionDuplicator asks the container for a TaskAccessService
        // AND for a TaskSpaceService, which asks for a TaskAccessService of its
        // own — two caches, and `duplicateIntoNewSpace()` creates a board
        // through the second and then checks its own edit right through the
        // first, which still holds the visible-space list from before the board
        // existed. "No access to this space", on a board the caller had just
        // made, in the one path that makes one.
        //
        // ⚠️ `scoped`, NOT `singleton`: the cache is per unit of work, and a
        // queue worker or an Octane process must not carry one reader's roles
        // into the next job. Laravel resets a scoped binding between them.
        $this->app->scoped(TaskAccessService::class);

        // ⚠️ `scoped` FOR THE SAME TWO REASONS, and the cache is why it is
        // bound at all: {@see \App\Services\MentionNames} holds id => name
        // for the request so that a list of notes, a CSV export or a calendar
        // feed costs one lookup per DISTINCT PERSON rather than one per row.
        $this->app->scoped(MentionNames::class);

        $this->app->singleton(HostAi::class, Ai::class);
        $this->app->singleton(HostClock::class, Clock::class);

        // ⚠️ `scoped`, so the token minted for a browser that arrives WITHOUT a
        // device cookie is the same one the rest of the request writes rows
        // against. The listener on Login mints it and the challenge page's
        // "trust this device" reads it back a few lines later; two instances
        // would mint two tokens and trust a device the browser never receives.
        // Per unit of work rather than per process, for the reason
        // TaskAccessService gives above: a queue worker must not inherit one.
        $this->app->scoped(\App\Services\Auth\KnownDevices::class);

        // ⚠️ `scoped` FOR ITS OWN CACHE. AppearancePreference memoises answers
        // per admin on the INSTANCE, and unbound it was a fresh instance for
        // every `app()` call — so the layout composer and the avatar menu each
        // read the same row on every page, and the memo served nobody.
        // remember() and forget() write the memo through, so one instance per
        // unit of work answers a save made earlier in the same request; per
        // process (a singleton) would hand one reader's palette to the next.
        $this->app->scoped(\App\Services\AppearancePreference::class);

        // ⚠️ `scoped` FOR THE SAME REASON AS `AppearancePreference` ABOVE.
        // `RegionPreference` memoises the week-start/time-format pair per
        // reader on the instance; unbound, the Inertia share, `Formatter` and
        // the Profile tab would each resolve their own instance and the memo
        // would cache nothing.
        $this->app->scoped(\App\Services\RegionPreference::class);

        // ⚠️ `scoped` FOR THE SAME REASON. TaskPreferences backs seven keys —
        // TimezonePreference, AppearancePreference (above),
        // LiveUpdatePreference, TaskNotificationPreferences and more — and
        // each of those asks `app(TaskPreferences::class)` for its own key on
        // its own page. With no binding here that resolved a NEW instance
        // every time, so the instance memo it now carries would cache nothing.
        // `singleton` is refused for the reason `TaskAccessService` gives
        // above it: Laravel resets a scoped binding between requests AND
        // between queue jobs, and a long-lived worker must not serve one job a
        // value it read during another.
        //
        // ⚠️ AND THE SAVING IS SMALL AND MEASURED, NOT ASSUMED — say so here
        // rather than let a later reader take this for a page-load fix.
        // Counted per response, scoped instances flushed between requests, on
        // 2026-09-15: nine routes, and seven of them read the same number of
        // rows either way, because each key's FIRST read is a real one and
        // most pages ask each key once. Two pages repeat a key and each saves
        // exactly one SELECT — `/account/profile` asked `timezone_auto`
        // twice, `/account/notifications` asked `hold_updates` twice.
        // `Chrome::props()`'s own read is NOT saved: it is the first read of
        // that key in the request. What this really buys is that a repeat read
        // is free from now on, so a second caller for an already-read key
        // costs nothing to add.
        $this->app->scoped(\App\Services\TaskPreferences::class);

        // ⚠️ BOUND BY HAND, because the constructor takes a PATH and the
        // container cannot guess a string. Without this every googleFontStyle()
        // call threw BindingResolutionException -- and the helper swallows
        // Throwable by design, so the page simply drew in its fallback face and
        // said nothing. A binding that is missing and a font that is missing
        // look identical from the outside.
        //
        // Singleton so the manifest is read from disk once per request rather
        // than once per surface that emits fonts.
        $this->app->singleton(\App\Services\Fonts\GoogleFontManifest::class, static function () {
            return new \App\Services\Fonts\GoogleFontManifest(public_path(), (string) config('app.url', ''));
        });
    }

    /**
     * Wire the deletion events.
     *
     * ⚠️ REGISTERED EXPLICITLY, NOT BY DISCOVERY. Laravel 13's slim skeleton
     * only auto-discovers listeners when `bootstrap/app.php` calls
     * `->withEvents()`, and it does not — so the listener moved across in the
     * extraction and then never fired. Found by a subagent, which checked
     * `Event::hasListeners()` rather than trusting that the class existed.
     *
     * ⚠️ AND IT MATTERED MORE HERE THAN IT WOULD HAVE THERE. Sentient OS had 45
     * foreign keys from task tables to `admins`, so the database cascaded even
     * when nothing listened. Those keys are gone by design — the module had to
     * stop depending on them to be liftable — which leaves this listener as the
     * ONLY thing deleting a person's rows. Unwired, deleting a user erased
     * nothing at all, silently, which is the exact failure the erasure design
     * exists to prevent.
     */
    public function boot(): void
    {
        Event::listen(UserPurged::class, [ClearTasksForDeletedUser::class, 'purge']);

        $this->bindSpacePath();
        $this->registerTaskLiveBroadcaster();
        // ⚠️ NO `composeTaskLiveHold()` HERE ANY MORE. It was a
        // `View::composer('app.partials.live', …)`, and that partial was
        // deleted with `my-tasks.blade.php` — the last view that included it.
        // A composer bound to a view nothing renders never fires, so keeping
        // it would have been a live-looking registration that could not run.
        // The Inertia path never used it: `HandleInertiaRequests::share()`'s
        // `live` prop calls `LiveUpdatePreference::heldFor()` itself, and its
        // own comment says so ("THE COMPOSER'S OWN SOURCE, VERBATIM").
        // ⚠️ NO `composeAppearance()` HERE ANY MORE, AND FOR THE SAME REASON
        // AS THE PARAGRAPH ABOVE. It was a `View::composer('app.layouts.admin',
        // …)`, and both admin layouts were deleted when the Inertia root became
        // a standalone document. A composer is bound to a view NAME: the moment
        // nothing renders that name it stops firing, silently — `data-theme`,
        // `data-accent` and the three appearance body classes would simply never
        // have been written again, on any page, with no error anywhere. Its body
        // is restated inline in `resources/views/inertia.blade.php`'s own `@php`
        // block, where the document that needs it can be seen to compute it:
        // same signed-out guard, same two `AppearancePreference` attribute
        // calls, same append-never-replace on `bodyClass`.
    }

    /**
     * Read the board's id out of its address.
     *
     * A board is at `/spaces/13-marketing-site` and every handler that takes
     * one declares `int $space`. PHP 8 will not coerce a leading-numeric string
     * to an `int` parameter — it is a TypeError, not a warning — so something
     * has to turn the segment into a number before the controller is entered,
     * and this is it.
     *
     * ⚠️ NOT ROUTE-MODEL BINDING, WHICH THIS FILE'S ROUTES REFUSE ON PURPOSE.
     * This resolver returns a scalar and touches no database: implicit binding
     * would 404 an id that does not exist without ever asking who owns one that
     * does, and every board route still resolves its row through
     * `TaskAccessService` so that an invisible board is a 404 rather than a 403
     * confirming it is there. Nothing about access moves here — only the
     * spelling of the number.
     *
     * @return void
     */
    private function bindSpacePath(): void
    {
        Route::bind('space', static fn (string $value): int => SpacePath::id($value));
    }

    /**
     * Tell the boards when a task moves, and send what was collected.
     *
     * ⚠️ MODEL EVENTS FOR THE TASK, BY HAND FOR EVERYTHING ELSE. A task is
     * written through Eloquent at all three seams — `create()` builds a model,
     * `update()` and `setHome()` call `save()`, `delete()` calls `delete()` —
     * so these three listeners cover the whole of the card's own life. What
     * they do NOT cover is every write that goes through the query builder,
     * which is most of this product: a custom field answer is an
     * `updateOrInsert()` and clearing one is a mass `delete()` on a builder,
     * and Eloquent never sees either. TaskFieldService announces those itself.
     * `LiveBroadcastWiringTest` holds both halves down.
     *
     * ⚠️ AN UPDATE MAY BE A MOVE, AND THEN TWO BOARDS CHANGED. The card has to
     * leave one as well as arrive on the other, and only `getOriginal()` knows
     * where it came from — read from the model rather than from the arguments,
     * because `moveToSpace()` writes the new home through `setHome()` and the
     * caller's `$targetSpaceId` never reaches here.
     *
     * ⚠️ AND THE SENDING IS HOOKED TWICE, because there are two kinds of unit
     * of work. A request ends when the framework terminates it; a queued job
     * ends when the worker says so, and a worker's container is never
     * terminated between jobs — so a broadcaster hooked only to the first would
     * hold a job's touches until the worker died, and then send them attached
     * to whatever ran next. `exceptionOccurred` is the same argument for the
     * job that threw: its touches must not ride along with the next one.
     *
     * @return void
     */
    private function registerTaskLiveBroadcaster(): void
    {
        $live = static fn (): TaskLiveBroadcaster => app(TaskLiveBroadcaster::class);

        Task::created(static function (Task $task) use ($live): void {
            $live()->touch((int) $task->space_id, (int) $task->id);
        });

        Task::updated(static function (Task $task) use ($live): void {
            $broadcaster = $live();
            $broadcaster->touch((int) $task->space_id, (int) $task->id);

            $was = (int) ($task->getOriginal('space_id') ?? 0);

            if ($was !== 0 && $was !== (int) $task->space_id) {
                $broadcaster->touch($was, (int) $task->id);
            }
        });

        Task::deleted(static function (Task $task) use ($live): void {
            $live()->touch((int) $task->space_id, (int) $task->id);
        });

        $this->app->terminating(static function () use ($live): void {
            $live()->flush();
        });

        Queue::after(static function () use ($live): void {
            $live()->flush();
        });

        Queue::exceptionOccurred(static function () use ($live): void {
            $live()->flush();
        });
    }

    /**
     * The push drivers this instance actually has credentials for.
     *
     * ⚠️ EVERY FIELD IS REQUIRED BEFORE A DRIVER IS BUILT, and half a set is
     * treated as none. A team id with no key would mint a token Apple refuses
     * on every send — which reads in the log as an authentication problem and
     * is a deployment problem — and answering FAILED for ever is worse than
     * answering "no transport configured" once, loudly, on /system/jobs.
     *
     * ⚠️ AND APNs IS ALSO GATED ON THE RUNTIME. Its gateway serves nothing but
     * HTTP/2, so a curl built without nghttp2 cannot reach it at all; that is a
     * build problem the log driver states plainly rather than a wall of closed
     * connections. See ApnsPushSender::usable().
     *
     * @param Http $http
     * @return array<string, \App\Contracts\PushSender>
     */
    private function pushDrivers(Http $http): array
    {
        $drivers = [];

        $apns = (array) config('push.apns');

        if (self::allSet($apns, 'team_id', 'key_id', 'private_key', 'topic') && ApnsPushSender::usable()) {
            $drivers[PushDevices::APNS] = new ApnsPushSender(
                $http,
                $apns['team_id'],
                $apns['key_id'],
                $apns['private_key'],
                $apns['topic'],
                (bool) ($apns['sandbox'] ?? false)
            );
        }

        $fcm = (array) config('push.fcm');

        if (self::allSet($fcm, 'project_id', 'client_email', 'private_key')) {
            $drivers[PushDevices::FCM] = new FcmPushSender(
                $http,
                $fcm['project_id'],
                $fcm['client_email'],
                $fcm['private_key']
            );
        }

        return $drivers;
    }

    /**
     * Whether every one of these config keys holds a non-empty string.
     *
     * ⚠️ ONE CALL RATHER THAN A LADDER THAT NAMES EACH KEY TWICE. The two
     * guards above spelled out `is_string($cfg['k'] ?? null) && $cfg['k'] !== ''`
     * seven times between them, and naming a key twice per line is where a typo
     * hides: `is_string($fcm['project_id'] ?? null) && $fcm['projet_id'] !== ''`
     * reads correctly at a glance and is true for every configuration there is,
     * so the driver would be built with an empty project id and every Android
     * push would fail at the transport with a log line about Google rather than
     * about this file.
     *
     * @param array<string, mixed> $config
     * @param string ...$keys
     * @return bool
     */
    private static function allSet(array $config, string ...$keys): bool
    {
        foreach ($keys as $key) {
            $value = $config[$key] ?? null;

            if (!is_string($value) || $value === '') {
                return false;
            }
        }

        return true;
    }
}

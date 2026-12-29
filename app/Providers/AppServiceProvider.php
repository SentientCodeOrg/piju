<?php

namespace App\Providers;

use App\Services\Auth\ActiveUserProvider;
use App\Services\Broadcasting\ReverbClientConfig;
use App\Services\System\ScheduleHealth;
use App\Support\Demo;
use App\Support\Ssr\BoundedGateway;
use Illuminate\Console\Events\ScheduledBackgroundTaskFinished;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Console\Events\ScheduledTaskSkipped;
use Illuminate\Console\Events\ScheduledTaskStarting;
use Illuminate\Console\Scheduling\Event as ScheduledTask;
use Illuminate\Foundation\Events\DiagnosingHealth;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;
use Inertia\Ssr\Gateway;
use Laravel\Sanctum\Sanctum;
use Inertia\Ssr\HttpGateway;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->boundTheSsrRoundTrip();
    }

    /**
     * Put a clock on the SSR round trip.
     *
     * ⚠️ IT REPLACES THE PACKAGE'S OWN BINDING, AND THE ORDER IS WHAT MAKES
     * THAT WORK. `Inertia\ServiceProvider::register()` does
     * `bind(Gateway::class, HttpGateway::class)`; discovered package providers
     * are registered BEFORE the ones in bootstrap/providers.php, so this line
     * is the later writer and wins. See {@see BoundedGateway} for why an
     * unbounded round trip is the thing that could take the application host
     * down from the sign-in page.
     *
     * ⚠️ A SINGLETON UNDER THE CONCRETE NAME, EXACTLY AS THE PACKAGE DOES IT,
     * AND NOT BECAUSE IT IS TIDIER. `Inertia::withoutSsr()`,
     * `Inertia::disableSsr()` and `Inertia\Middleware::handle()` all resolve
     * `Gateway::class` and MUTATE what comes back. Bound without the singleton,
     * each resolution is a fresh object and every one of those calls is
     * silently thrown away — the paths excluded from SSR would still be
     * server-rendered.
     *
     * ⚠️ AND THE CONCRETE NAME TOO, BECAUSE THE PACKAGE BINDS BOTH.
     * `Inertia\ServiceProvider::register()` also does
     * `singleton(HttpGateway::class)`, and rebinding only the interface left
     * that second, UNBOUNDED instance in the container for anything resolving
     * or type-hinting the concrete class (`inertia:stop-ssr` does). One
     * shared bounded object under both names instead. It does not bound
     * `StopSsr` itself — that command builds its own `curl` handle with no
     * timeout and only asks the gateway for a URL — but nothing else should
     * have to know which of the two names it happened to ask for.
     *
     * @return void
     */
    private function boundTheSsrRoundTrip(): void
    {
        $this->app->singleton(BoundedGateway::class);
        $this->app->bind(Gateway::class, BoundedGateway::class);
        $this->app->bind(HttpGateway::class, BoundedGateway::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->composeReverbConfig();
        $this->recordScheduledRuns();
        $this->provedTheHealthCheck();
        $this->refusedSuspendedAccounts();
        $this->refusedSuspendedTokens();
        $this->droppedMailToTheDemo();

        // A published note's pictures (`/n/{token}/files/{id}`): one page can
        // draw dozens, so they get their own budget, per address and reader,
        // instead of spending the page's `throttle:240,1`.
        RateLimiter::for('public-note-files', static fn (Request $request): Limit => Limit::perMinute(1200)
            ->by((string) $request->route('token') . '|' . (string) $request->ip()));
    }

    /**
     * Teach the guard the driver `config/auth.php` names.
     *
     * ⚠️ WITHOUT THIS LINE THE CONFIG IS A CRASH, NOT A FALLBACK.
     * `AuthManager::createUserProvider()` throws
     * `Authentication user provider [eloquent.active] is not defined` for a
     * driver nobody registered — so the pairing with config/auth.php is a
     * single edit in two files and there is no half of it that quietly keeps
     * the framework's own provider.
     *
     * ⚠️ IN `boot()`, WHICH IS EARLY ENOUGH AND NOT BY LUCK. The manager
     * resolves a guard — and only then its provider — on the first call that
     * asks who is signed in, which is inside a request, long after every
     * provider has booted.
     *
     * {@see ActiveUserProvider} carries the reasoning for what it refuses.
     *
     * @return void
     */
    private function refusedSuspendedAccounts(): void
    {
        Auth::provider('eloquent.active', static function ($app, array $config): ActiveUserProvider {
            return new ActiveUserProvider($app['hash'], $config['model']);
        });
    }

    /**
     * Refuse a suspended account's bearer tokens.
     *
     * ⚠️ `ActiveUserProvider` guards the session guard only; Sanctum checks a
     * token's expiry and provider and nothing else, so a suspended person's
     * phone and agent kept working. SUSPENSION DOES NOT REVOKE TOKENS — it
     * stays reversible, and restoring the account revives them. `$isValid &&`
     * keeps expiry; a deleted tokenable is refused; the Guard has already
     * loaded `tokenable`, so this is no extra query.
     *
     * @return void
     */
    private function refusedSuspendedTokens(): void
    {
        Sanctum::authenticateAccessTokensUsing(
            static fn ($token, bool $isValid): bool => $isValid && (bool) ($token->tokenable?->is_active ?? false)
        );
    }

    /**
     * Send nothing to the shared demo account or its fake colleagues.
     *
     * ⚠️ `false` TO DROP, NULL OTHERWISE -- NEVER `true`. The dispatcher's
     * `until()` stops at the first non-null answer, so `true` would skip every
     * listener registered after this one. One listener covers every path that
     * mails (digests, notifications, security notices, the guest
     * forgot-password form) and every one added later.
     *
     * @return void
     */
    private function droppedMailToTheDemo(): void
    {
        Event::listen(static function (MessageSending $event): ?bool {
            $message = $event->message;

            foreach ([$message->getTo(), $message->getCc(), $message->getBcc()] as $addresses) {
                foreach ($addresses as $address) {
                    if (Demo::isAddress($address->getAddress())) {
                        return false;
                    }
                }
            }

            return null;
        });
    }

    /**
     * Make `/up` prove the two services the application cannot serve without.
     *
     * ⚠️ WITHOUT THIS, `/up` ANSWERS 200 FOR A PROCESS THAT CAN DO NOTHING.
     * Laravel's health route dispatches this event and reports "up" when
     * nothing throws — so out of the box it proves that PHP booted and that
     * the framework read its config, and not one thing more. Postgres refusing
     * connections and Redis gone both leave it green while every page is a
     * 500, which is the one outage shape an uptime monitor exists to catch.
     *
     * ⚠️ AND THE MONITOR USED TO WATCH `/` INSTEAD, WHICH IS WHY THIS MATTERS
     * NOW. That page starts a session, so every probe wrote a row to
     * `sessions` — about 1,900 a day from one monitor on a 60-second interval,
     * all of them guests nobody would ever read — and it was, by accident, the
     * only thing checking that the database was answering at all. Moving the
     * monitor to `/up` (which is registered outside the `web` group and
     * therefore starts no session) would have quietly dropped that check with
     * nothing to say so. This line is what makes the move lossless.
     *
     * ⚠️ `select 1` ON THE REQUEST CONNECTION, NOT A COUNT ON A TABLE. Every
     * tenant table is behind FORCE row-level security, so a count with no
     * `app.tenant_ids` on the connection answers zero rather than failing —
     * a check that cannot fail is not a check. A bare `select 1` proves the
     * socket, the credentials and the database, and is filtered by nothing.
     *
     * ⚠️ THE EXCEPTION IS THE ANSWER. The route catches whatever is thrown,
     * reports it, and answers 500 — so a listener that swallowed its own
     * failure would report "up" for a dead database. Let it throw.
     *
     * @return void
     */
    private function provedTheHealthCheck(): void
    {
        Event::listen(DiagnosingHealth::class, function (): void {
            DB::connection()->select('select 1');

            if ($this->redisIsLoadBearing()) {
                Redis::connection()->ping();
            }
        });
    }

    /**
     * Whether this instance would stop serving pages if Redis went away.
     *
     * ⚠️ ASKED OF THE CONFIG, NEVER ASSUMED FROM THE PRODUCTION ANSWER. Only
     * production runs Redis: a local checkout is `CACHE_STORE=database`,
     * `QUEUE_CONNECTION=database`, and the suite is `array`/`sync` — and the
     * dev machine has no `phpredis` extension at all, so an unconditional ping
     * is `Class "Redis" not found`, a 500, and a health check that fails
     * everywhere except the one place it was written for.
     *
     * ⚠️ BROADCASTING IS NOT ON THE LIST, and that is not an oversight. This
     * product broadcasts through Reverb, which is its own process — and
     * `App\Services\TaskLiveBroadcaster` already declines to send when no host
     * a browser can reach is configured, so a broadcast layer that is down
     * costs live updates and not the page.
     *
     * @return bool
     */
    private function redisIsLoadBearing(): bool
    {
        return in_array('redis', [
            config('cache.default'),
            config('queue.default'),
            config('session.driver'),
        ], true);
    }

    /**
     * Record every scheduled task's last run, for /system/jobs.
     *
     * ⚠️ ON THE FRAMEWORK'S EVENTS, NOT ON EACH TASK. `Schedule::command(…)`
     * takes `->onSuccess()` and `->onFailure()` closures, and hanging a pair on
     * each of the twelve entries in routes/console.php would be twelve places
     * to forget — the thirteenth task would be recorded nowhere and would show
     * on the page as "never run" for ever, which is exactly the wrong lie for a
     * screen whose job is to notice things that stopped. These four events fire
     * for every task the scheduler owns, including ones added tomorrow.
     *
     * ⚠️ THE TWO WAYS A TASK FAILS DISPATCH DIFFERENT EVENTS, and the shape is
     * not the obvious one. In `ScheduleRunCommand::runEvent()` the
     * `ScheduledTaskFinished` dispatch sits INSIDE the try, after
     * `$event->run()` — so a task that THROWS never reaches it and only
     * `ScheduledTaskFailed` fires. A task that merely returns a non-zero exit
     * code does reach it, and the explicit `throw` on the next line then
     * produces `Failed` as well. So `Finished` followed by `Failed` happens for
     * one of the two, `Failed` alone for the other, and the outcome is right
     * either way only because the failure listener is the last writer when
     * both fire. Do not reorder these two registrations.
     *
     * ⚠️ AND A BACKGROUND TASK FINISHES SOMEWHERE ELSE ENTIRELY.
     * `ScheduledTaskFinished` fires the moment a `runInBackground()` process is
     * LAUNCHED, not when it ends; the real completion is
     * `ScheduledBackgroundTaskFinished`, dispatched by `schedule:finish` in a
     * separate process. Without that fourth listener such a task would be
     * recorded as fine, in about zero milliseconds, however it actually went —
     * on the one screen whose job is to notice that scheduled work stopped.
     * Nothing in routes/console.php runs in background today, which is exactly
     * why this would have gone unnoticed.
     *
     * @return void
     */
    private function recordScheduledRuns(): void
    {
        Event::listen(function (ScheduledTaskStarting $event): void {
            $this->health()->starting(...$this->taskNames($event->task));
        });

        Event::listen(function (ScheduledTaskFinished $event): void {
            $this->health()->finished(...[...$this->taskNames($event->task), $event->runtime]);
        });

        Event::listen(function (ScheduledTaskFailed $event): void {
            $this->health()->failed(...[...$this->taskNames($event->task), $event->exception]);
        });

        Event::listen(function (ScheduledTaskSkipped $event): void {
            $this->health()->skipped(...$this->taskNames($event->task));
        });

        // ⚠️ THE REAL END OF A BACKGROUND TASK. See the note above: the event
        // carries no runtime, because the process that started it is long gone.
        Event::listen(function (ScheduledBackgroundTaskFinished $event): void {
            [$name, $command] = $this->taskNames($event->task);

            $this->health()->finishedInBackground($name, $command, $event->task->exitCode);
        });
    }

    /**
     * @return ScheduleHealth
     */
    private function health(): ScheduleHealth
    {
        return app(ScheduleHealth::class);
    }

    /**
     * The pair every recorder call starts with.
     *
     * @param ScheduledTask $task
     * @return array{0: string, 1: string|null}
     */
    private function taskNames(ScheduledTask $task): array
    {
        return [ScheduleHealth::nameOf($task), ScheduleHealth::commandOf($task)];
    }

    /**
     * Where the browser's WebSocket goes, on every Inertia page.
     *
     * ⚠️ A COMPOSER BECAUSE IT IS THE SAME ON EVERY PAGE. It depends on nothing
     * a controller knows — a host, a port and the application's public key —
     * and the alternative is every controller in the application remembering to
     * pass it. The root view prints it; see resources/views/inertia.blade.php.
     *
     * ⚠️ AND IT IS A QUERY, WHICH IS WHY IT IS NOT AN `@php` BLOCK IN THE VIEW.
     * {@see ReverbClientConfig} reads the settings table before falling back to
     * the environment; resolving that inside the Blade file would put a query
     * somewhere no test reaches and no caller can override.
     *
     * @return void
     */
    private function composeReverbConfig(): void
    {
        View::composer('inertia', static function ($view): void {
            $view->with('reverbConfig', app(ReverbClientConfig::class)->forBrowser());
        });
    }
}

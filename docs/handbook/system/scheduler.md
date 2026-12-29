# Scheduled work, and `/system/jobs`

> **THE BACKGROUND HALF OF THE PRODUCT FAILS SILENTLY, AND `/system/jobs` IS
> WHERE YOU LOOK.** Twelve commands run nightly and nothing recorded that any
> of them had: `schedule:list` says what is REGISTERED and when it is next due,
> never whether last night happened. The Log page cannot answer it either — a
> scheduler that is not running writes nothing to a log, and a queue with no
> worker raises nothing at all, so for both failures the healthy screen and the
> broken screen were the same screen. `piju:purge-workspaces` stopping is the
> case that costs: every workspace past its `delete_after` goes on working, and
> the only person who would notice is the customer who asked to be deleted.
>
> `App\Services\System\ScheduleHealth` records one row per task in
> `schedule_runs`, upserted — the last outcome plus a consecutive-failure count
> answer "did it run, is it failing" without a history table that grows twelve
> rows a day for ever.

> ⚠️ **THE RECORDER IS ON THE FRAMEWORK'S FOUR SCHEDULER EVENTS, NEVER ON EACH
> TASK.** `->onSuccess()` / `->onFailure()` per entry is twelve places to
> forget, and the thirteenth command would read as "never run" for ever on the
> one screen whose job is to notice things that stopped. Registered in
> `AppServiceProvider::recordScheduledRuns()`; `Failed` fires AFTER `Finished`
> for a task that threw, so the last writer must be the one with the bad news.

> ⚠️ **AND THE LIST OF WHAT SHOULD RUN COMES FROM `Schedule::events()`, NOT
> FROM THE TABLE.** A task that has never run has no row, and a page built on
> the rows alone omits it — absent reads as fine. "Late" is computed from the
> cron expression's previous due time plus a grace, which is the only way
> "hasn't run since Tuesday" is visible at all.

> ⚠️ **AND A WEB REQUEST DOES NOT LOAD `routes/console.php`, WHILE THE TEST
> SUITE ALWAYS DOES.** `ApplicationBuilder::withCommandRouting()` registers
> that file behind `afterResolving(ConsoleKernel::class)`, which a web process
> never triggers — so `app(Schedule::class)` in a controller is an EMPTY
> schedule. Measured 2026-09-04 through the HTTP kernel: **0 events before the
> console kernel bootstraps and 15 after**. `php artisan test` boots the console
> kernel to run at all, so the page was green in every test and would have read
> "Nothing is scheduled" in production. `ScheduleHealth::registered()` resolves
> and bootstraps the console kernel first; no test can guard this, because
> every test already has it.

> ⚠️ **`schedule_runs` IS UNPROTECTED AND MUST STAY SO.** The scheduler runs
> with no request and no context, so under `FORCE` every write would be refused
> and every read would answer zero — the console-blindness failure
> [rls.md](../tenancy/rls.md) describes, on the one table whose whole job is to
> prove the console ran. And `last_error` is an exception CLASS, never a
> message: this row is written by a process nobody is watching.

<?php

/**
 * Tasks configuration.
 *
 * Created because TaskAttachmentService reads these keys and, with no file
 * here, silently fell back to in-code defaults — which meant the limits could
 * not be changed per instance without editing the service.
 */

return [
    /*
     * The navigation table the product's rail and mobile bar are drawn from.
     *
     * ⚠️ A SEAM, NOT A SETTING. Nobody changes this on a Sentient OS instance.
     * It exists so a HOST can hand the product a subclass that merges rail items
     * of its own — a standalone product with a Billing screen this repository
     * will never contain. `app-sidebar.blade.php` has always taken the class
     * as a parameter; the layout used to name TasksNavigation directly, so the
     * parameter had nothing to vary. Overriding entries in the settings search
     * box is the same idea, one class along: see TasksSettingsIndex::entries().
     */
    'nav_class' => App\Services\TasksNavigation::class,

    /*
     * Largest attachment accepted, in megabytes.
     */
    'attachment_max_mb' => env('TASKS_ATTACHMENT_MAX_MB', 25),

    /*
     * Total attachment storage one workspace may hold, in megabytes, when its
     * own `tenants.upload_quota_bytes` is 0 (unset — no plan sets it yet).
     * A workspace's non-zero column always wins. 0 here means no limit.
     *
     * ⚠️ NOT A PLAN NUMBER. Plans::LIMITS names no storage allowance; this is
     * an operator's guard against one workspace filling the shared disk, set
     * high enough that no real workspace meets it.
     */
    'attachment_quota_mb_default' => env('TASKS_ATTACHMENT_QUOTA_MB_DEFAULT', 10240),

    /*
     * "Plan with AI": how much material one press may carry.
     *
     * ⚠️ CONFIGURATION, NOT CONSTANTS, for the reason `attachment_max_mb` above
     * is: an instance that raises its attachment ceiling and finds this one
     * still refusing at 5 MB has two file policies and can only change one of
     * them. `App\Support\PlanWithAiLimits` folds these together with PHP's own
     * `upload_max_filesize` / `post_max_size`, which are the limits that
     * actually bite — a cap above them is a promise the request never reaches
     * the application to keep.
     *
     * The defaults are `App\Services\Ai\TaskPlanPrompts`' own constants, so
     * the prompt's ceiling and the upload's cannot drift apart.
     */
    'plan_with_ai_max_files' => env('TASKS_PLAN_AI_MAX_FILES'),
    'plan_with_ai_max_file_mb' => env('TASKS_PLAN_AI_MAX_FILE_MB'),
    'plan_with_ai_max_total_mb' => env('TASKS_PLAN_AI_MAX_TOTAL_MB'),

    /*
     * Extensions refused on upload.
     *
     * Checked against EVERY dot-segment of the filename, not just the last, so
     * photo.pdf.exe is caught. Mirrors the ticketing module's list.
     */
    'attachment_blocked_extensions' => [
        'exe', 'bat', 'cmd', 'com', 'scr', 'msi', 'js', 'jar',
        'vbs', 'ps1', 'sh', 'php', 'phar',
    ],

    /*
     * The LibreOffice binary that turns a .docx or .xlsx into a previewable PDF.
     *
     * ⚠️ ABSENT IS A SUPPORTED STATE, not a misconfiguration. The post-receive
     * hook does not rebuild the Docker image, so an instance deployed before
     * the image gained LibreOffice has no `soffice` at all — and
     * AttachmentDocumentConverter::isAvailable() is what keeps the drawer from
     * offering a preview that could not be produced there. Those attachments
     * stay downloads until the image is rebuilt.
     */
    'attachment_convert_binary' => env('TASKS_SOFFICE_BIN', 'soffice'),

    /*
     * How long one conversion may run before it is killed, in seconds.
     *
     * ⚠️ A CEILING ON A HOSTILE FILE, not a guess at a slow one. LibreOffice
     * can be made to spin for a very long time on a crafted document, and this
     * runs inside a web request. A first conversion after a container start is
     * the slow one — the user profile is built then — so the window has to
     * clear that without leaving a spin unattended for minutes.
     */
    'attachment_convert_timeout' => env('TASKS_CONVERT_TIMEOUT_SECONDS', 45),

    /*
     * Largest source file that will be converted at all, in megabytes.
     *
     * Below `attachment_max_mb` on purpose: a 25 MB spreadsheet is minutes of
     * work and hundreds of pages nobody reads in a drawer. Over this, the file
     * stays a download, which is the honest answer.
     */
    'attachment_convert_max_mb' => env('TASKS_CONVERT_MAX_MB', 10),

    /*
     * How far ahead the due-soon badges and the digest look, in days.
     *
     * ⚠️ THE FALLBACK, NOT THE ANSWER. Settings › Reminders writes
     * `tasks_due_soon_days` in the `settings` table, and that row wins — see
     * App\Services\TaskSettings, which is where the precedence lives.
     * This value applies until somebody saves that screen.
     */
    'due_soon_days' => env('TASKS_DUE_SOON_DAYS', 7),

    /*
     * The hour an ALL-DAY task's reminder is measured from, 0-23.
     *
     * ⚠️ NOT MIDNIGHT, and that is the whole reason the setting exists. A task
     * with a due date and no due time has no moment to be early to; deriving
     * the trigger from 00:00 would make "an hour before" mean eleven the
     * previous night, which is a notification nobody is awake for. Nine is the
     * start of the working day the digest already assumes.
     *
     * ⚠️ CHANGING IT RE-ARMS NOTHING. `task_reminders.remind_at` is materialised
     * on write — see App\Services\TaskReminders::rearm() — so reminders
     * already set keep the hour they were computed with until their task is
     * edited. New and rescheduled ones pick this up at once.
     *
     * ⚠️ AND IT IS THE FALLBACK, NOT THE ANSWER: a `tasks_reminder_all_day_hour`
     * row written by Settings › Reminders beats it. TaskSettings resolves both.
     */
    'reminder_all_day_hour' => env('TASKS_REMINDER_ALL_DAY_HOUR', 9),

    /*
     * How far back `tasks:send-reminders` will still deliver, in minutes.
     *
     * ⚠️ A REMINDER IS A MOMENT, NOT A QUEUE. A scan that has been down — a
     * container restart, a paused scheduler, a deploy — must not wake up and
     * post yesterday's twenty reminders in one burst, each of them about a
     * moment that has already passed. Anything older than this window is
     * claimed WITHOUT being delivered, so it stops crowding the scan and can
     * never fire late enough to be noise.
     *
     * ⚠️ AND IT IS THE FALLBACK, NOT THE ANSWER: a
     * `tasks_reminder_catch_up_minutes` row written by Settings › Reminders
     * beats it. TaskSettings resolves both, and refuses to read a blank as the
     * 0 that would suppress every late reminder.
     */
    'reminder_catch_up_minutes' => env('TASKS_REMINDER_CATCH_UP_MINUTES', 120),

    /*
     * How long a soft-deleted task or space is kept before `tasks:purge-deleted`
     * hard-deletes it and removes its uploaded files.
     *
     * ⚠️ This window is the undo a deleted task or note has: the trash screen
     * restores either inside it; past it the rows and the files are gone.
     * Raising the number costs disk, lowering it costs recoverability.
     */
    'purge_retention_days' => env('TASKS_PURGE_RETENTION_DAYS', 90),

    /*
     * How long the product remembers what happened, before `tasks:purge-events`
     * removes it. See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
     *
     * ⚠️ THIS IS THE WHOLE PRODUCT'S MEMORY, NOT ONE PAGE'S. `task_events` is
     * read by the activity record AND by the drawer's own timeline, so a task
     * worked on for longer than this window shows its history back to the
     * cutoff and nothing before it. That is the trade a bounded table asks for:
     * `task_events` is the one table here that only ever grows, and until this
     * ran nothing ever removed a row.
     *
     * ⚠️ THE ROW THAT SAYS A THING BEGAN IS NEVER REMOVED, at any age — see
     * TaskPurgeService::purgeEvents(). A timeline that starts in the middle of
     * the story reads as data loss rather than as a retention window.
     *
     * A year, chosen by the owner (2026-08-31). Anything an audit is likely to
     * ask about within a year is here; anything older was never guaranteed.
     */
    'event_retention_days' => env('TASKS_EVENT_RETENTION_DAYS', 365),

    /*
     * The demo board every admin who may write is given the first time they
     * open the product — see App\Services\TaskDemoSpaceService.
     *
     * ⚠️ Switching this off stops NEW seeds only. Boards already made are
     * ordinary private spaces belonging to the admins they were made for, and
     * are left exactly where they are.
     */
    'demo_space' => [
        'enabled' => env('TASKS_DEMO_SPACE', true),
    ],

    /*
     * Turning a pasted URL into the title of the page it points at.
     *
     * ⚠️ SWITCHING THIS OFF IS A PRIVACY DECISION, not a performance one.
     * Resolving a link means THIS INSTANCE makes an outbound request to a third
     * party — disclosing the server's address and the fact that somebody here
     * pasted that link. An org that does not want its task board to generate
     * traffic to whatever staff paste sets `TASKS_LINK_TITLES=false`, and the
     * paste stays a plain URL everywhere.
     *
     * The rest of these are the bounds on ONE fetch. They are deliberately
     * small: a title lives in the first kilobytes of `<head>`, and a fetcher
     * that waits is a paste that hangs.
     *
     * ⚠️ The security of this feature is NOT in these numbers — it is in
     * App\Services\Links\OutboundUrlGuard, which decides what may be
     * fetched at all. Nothing here can be loosened into an SSRF; the guard is
     * where that risk lives.
     */
    'link_titles' => [
        'enabled' => env('TASKS_LINK_TITLES', true),

        /* Seconds to get a connection, and seconds for the whole request. */
        'connect_timeout' => env('TASKS_LINK_TITLE_CONNECT_TIMEOUT', 4),
        'timeout' => env('TASKS_LINK_TITLE_TIMEOUT', 6),

        /*
         * How much of the page is read before the stream is dropped. `<title>`
         * and the Open Graph tags are in `<head>`; anything past this is body
         * copy nobody is reading.
         */
        'max_bytes' => env('TASKS_LINK_TITLE_MAX_BYTES', 65536),

        /* Hops followed, each one guarded again from scratch. */
        'max_redirects' => env('TASKS_LINK_TITLE_MAX_REDIRECTS', 3),

        /*
         * How long an answer is kept. A page's name changes rarely; a failure
         * is kept for much less, because a site that was down should not stay
         * "no title" for a week.
         */
        'cache_hours' => env('TASKS_LINK_TITLE_CACHE_HOURS', 168),
        'miss_cache_minutes' => env('TASKS_LINK_TITLE_MISS_CACHE_MINUTES', 60),

        /*
         * ⚠️ AND HOW LONG A TRANSIENT ONE IS, which is a different question.
         * A page with no title will still have none in an hour; a name that
         * would not resolve, or a host that would not answer, is about the
         * moment. Remembering those for an hour is how one bad second becomes
         * an hour of telling everybody a good link has no title — which is
         * exactly what happened in production before this existed.
         */
        'retry_after_seconds' => env('TASKS_LINK_TITLE_RETRY_AFTER_SECONDS', 60),

        /* Resolutions one admin may ask for per minute. */
        'per_minute' => env('TASKS_LINK_TITLE_PER_MINUTE', 30),
    ],
    /*
    |--------------------------------------------------------------------------
    | Personal goals
    |--------------------------------------------------------------------------
    |
    | What one admin is aiming to finish, per day and per week. These are the
    | numbers `/tasks/stats` measures a streak against and the badges on the
    | front page are earned by.
    |
    | ⚠️ THESE ARE DEFAULTS, NOT THE ANSWER. Each admin sets their own on
    | `/tasks/account/goals`; a row in `task_goal_preferences` wins over
    | these, and these are what somebody who has never opened that tab is
    | measured against. See App\Services\TaskGoals.
    |
    | ⚠️ A GOAL OF ZERO IS NOT ALLOWED anywhere — it would make every day a
    | day the goal was met, so every streak would be "as long as the product
    | has existed" and the badges would mean nothing. TaskGoals clamps.
    */
    'goals' => [
        'daily' => env('TASKS_GOAL_DAILY', 5),
        'weekly' => env('TASKS_GOAL_WEEKLY', 25),

        /* The ceilings the settings form offers and its request validates. */
        'max_daily' => env('TASKS_GOAL_MAX_DAILY', 100),
        'max_weekly' => env('TASKS_GOAL_MAX_WEEKLY', 500),
    ],

    /*
    |--------------------------------------------------------------------------
    | The focus screen's timer
    |--------------------------------------------------------------------------
    |
    | What one run of the timer is for somebody who has never opened Settings ›
    | Focus. Both are FALLBACKS, not the answer: a `task_focus_preferences` row
    | written by that tab beats them, and App\Services\FocusTimerPreferences
    | is where the precedence lives.
    |
    | ⚠️ THERE IS DELIBERATELY NO `log_time` KEY HERE. Whether a completed run
    | writes into `task_time_entries` — the table TaskTimeService calls "a claim
    | about a named person's day", and what a funder is eventually shown — is a
    | decision each reader takes for themselves, off until they do. An instance
    | default would let one env var start filing timesheet claims inferred from
    | a countdown for everybody at once, which is a change in what that table
    | MEANS rather than a change to a number.
    */
    'focus' => [
        /* One run, in minutes. The canonical pomodoro is 25. */
        'minutes' => env('TASKS_FOCUS_MINUTES', 25),

        /* The rest offered afterwards. 0 means the timer offers none. */
        'break_minutes' => env('TASKS_FOCUS_BREAK_MINUTES', 5),
    ],

    /*
    |--------------------------------------------------------------------------
    | Calendar feeds
    |--------------------------------------------------------------------------
    |
    | The subscribable .ics addresses minted on /tasks/account/calendar-feeds
    | and served, without a session, to Google Calendar, Apple Calendar,
    | Outlook and anything else that speaks RFC 5545.
    |
    | ⚠️ BOTH OF THESE BOUND A RESPONSE THAT IS FETCHED HOURLY, PER SUBSCRIBER,
    | over a connection nobody is watching. A feed is not a page somebody is
    | waiting on, so nothing on screen ever gets slow enough to notice — the
    | cost lands entirely on the database.
    */
    'feeds' => [
        /*
         * How far back a feed that includes finished work goes, in days.
         *
         * ⚠️ NOT UNBOUNDED EVEN THOUGH IT WAS ASKED FOR. "Show me what I
         * finished" means recently; every completion since the product shipped
         * is a calendar that takes a minute to sync and answers nobody.
         */
        'completed_days' => env('TASKS_FEED_COMPLETED_DAYS', 60),

        /* The most events one feed will carry. */
        'max_events' => env('TASKS_FEED_MAX_EVENTS', 2000),
    ],

    /*
    |--------------------------------------------------------------------------
    | Subscribed calendars
    |--------------------------------------------------------------------------
    |
    | The other direction from `feeds` above: a `.ics` address this instance
    | FETCHES, so a reader's iCloud, Outlook or Fastmail calendar is drawn on My
    | Tasks. See dev-docs/modules/tasks/calendar-subscriptions.md.
    |
    | ⚠️ EVERY VALUE HERE BOUNDS AN OUTBOUND REQUEST THIS INSTANCE MAKES TO AN
    | ADDRESS A MEMBER OF STAFF CHOSE, unattended, every fifteen minutes. That is
    | why there are caps at all: the safety of WHICH address is
    | App\Services\Links\OutboundUrlGuard's job, and these bound what a
    | permitted one may cost us.
    */
    'subscriptions' => [
        /* Seconds to get a connection, and seconds for the whole request. */
        'connect_timeout' => env('TASKS_SUBSCRIPTION_CONNECT_TIMEOUT', 5),
        'timeout' => env('TASKS_SUBSCRIPTION_TIMEOUT', 20),

        /*
         * How much of a calendar document is read before the stream is dropped.
         *
         * ⚠️ GENEROUS COMPARED TO THE LINK-TITLE CAP, and it has to be: a
         * year of a busy shared calendar is a real megabyte of text, and a cut
         * one produces a document that fails to parse rather than one that is
         * merely short. Still a cap, because this runs unattended and a body
         * with no end is the container's memory limit.
         */
        'max_bytes' => env('TASKS_SUBSCRIPTION_MAX_BYTES', 2097152),

        /* Redirect hops followed; each new address is guarded from scratch. */
        'max_redirects' => env('TASKS_SUBSCRIPTION_MAX_REDIRECTS', 3),

        /*
         * How far either side of today a document is expanded.
         *
         * ⚠️ THE FORWARD REACH IS THE EXPENSIVE ONE. Expansion is per
         * occurrence, so a daily recurrence costs a row a day — doubling this
         * doubles the rows a weekly meeting contributes, for months nobody is
         * looking at yet.
         */
        'window_back_months' => env('TASKS_SUBSCRIPTION_WINDOW_BACK', 1),
        'window_forward_months' => env('TASKS_SUBSCRIPTION_WINDOW_FORWARD', 6),
    ],

    /*
    |--------------------------------------------------------------------------
    | Email to task — the poller's bounds
    |--------------------------------------------------------------------------
    |
    | See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. WHERE the
    | mailbox is and how to open it are NOT here: they are instance decisions
    | somebody types on a settings screen, so they live in the `settings` table
    | behind App\Services\Mail\TasksMailboxSettings. These are the numbers
    | an operator would change from a `.env`.
    |
    | The IMAP values match ticketing's and DonorCare's, and for the same
    | measured reasons: parsing one message costs 7-10x its raw size end to end,
    | so messages are fetched one UID at a time, over-size mail is rejected
    | before a byte of body is pulled, and the poll runs as its own subprocess
    | with far more headroom than a web request.
    |
    | ⚠️ THE BATCH IS SMALLER THAN THEIRS ON PURPOSE. Every message that matches
    | a token creates a task and a comment through the full service path, with
    | events and notifications — much more work per message than appending to a
    | ticket thread — and this runs every minute, so a smaller batch that always
    | finishes beats a larger one that overlaps itself.
    |
    */

    'imap' => [
        'batch_size' => env('TASKS_IMAP_BATCH_SIZE', 15),
        'max_message_mb' => env('TASKS_IMAP_MAX_MESSAGE_MB', 35),
        'max_message_attempts' => env('TASKS_IMAP_MAX_ATTEMPTS', 2),
        'error_log_cooldown_minutes' => env('TASKS_IMAP_ERROR_COOLDOWN', 60),
        'memory_limit' => env('TASKS_IMAP_MEMORY_LIMIT', '768M'),
    ],

    /*
     * How long a SKIP row in `task_mail_messages` is kept before
     * `tasks:prune-mail-ledger` removes it.
     *
     * ⚠️ SKIP ROWS ONLY — a row with a `task_id` is never trimmed, at any age.
     * That is not a retention preference, it is the same decision the create
     * migration made when it declined a foreign key: the row is what stops a
     * re-forward of an already-handled message minting a second task, and it has
     * to outlive the task itself (which `tasks:purge-deleted` hard-deletes after
     * ninety days). Trimming those rows would put that bug back through another
     * door. What this window bounds is the diagnostic half: `unmatched`,
     * `disabled`, `bounce`, `autoresponder`, `no_space`, `error_final` — one row
     * per stranger's letter, for ever, on a mailbox anybody can write to.
     *
     * Ninety days matches `purge_retention_days` and the header bell's
     * `notifications:prune`, and it is long enough that "my forward vanished
     * last quarter" is still answerable.
     */
    'mail_ledger_retention_days' => env('TASKS_MAIL_LEDGER_RETENTION_DAYS', 90),

    /*
    |--------------------------------------------------------------------------
    | Email to task — loop detection
    |--------------------------------------------------------------------------
    |
    | Vacation responders, mailing-list traffic and bounces must never become
    | tasks. The patterns are App\Services\Mail\Inbound\InboundLoopGuards' — the
    | same class ticketing and the donor hub run — and this is THIS product's
    | copy of the config, deliberately: that class's own docblock says every
    | consumer passes its own, and ticketing's list belongs to a helpdesk whose
    | needs will diverge from this one's.
    |
    | ⚠️ THE ITALIAN AND SPANISH FORMS ARE NOT OPTIONAL. Staff on these
    | instances write in Italian, and their colleagues' out-of-office replies
    | are in Italian too.
    |
    | ⚠️ A MATCH MEANS "NO TASK", NEVER "DISCARD". Anything these guards drop is
    | recorded in `task_mail_messages` with the reason, because `from_blocklist`
    | matches a SUBSTRING of the From local part: a real colleague writing from
    | `no-reply.team@` trips it, and the row is how that is ever noticed.
    |
    | ⚠️ `precedence_header_values` INCLUDES `list`, WHICH IS WHAT MOST
    | FORWARDERS AND GOOGLE GROUPS STAMP ON EVERYTHING THEY RELAY. Ticketing
    | learned that the hard way. Since forwarding IS this feature's whole verb,
    | an instance whose staff forward through a group will want it removed —
    | and the ledger is what makes that diagnosable rather than mysterious.
    |
    */

    /*
    |--------------------------------------------------------------------------
    | Offline page cache
    |--------------------------------------------------------------------------
    |
    | The service worker at `public/sw.js`, which keeps the Tasks pages a
    | reader has ALREADY OPENED so a lost network shows the board as they last
    | saw it rather than the browser's error page.
    |
    | ⚠️ THIS IS THE OFF SWITCH, AND IT IS HERE BECAUSE A SERVICE WORKER IS THE
    | STICKIEST THING THIS APPLICATION CAN INSTALL ON A MACHINE. A broken one
    | keeps controlling pages after the deploy that broke it. Setting this to
    | false does not merely stop registering: offline-cache.js UNREGISTERS what
    | is there and purges the caches on the next Tasks page anybody opens, so
    | the rollback is an env var and a deploy rather than a hunt for readers to
    | talk through clearing their site data.
    |
    | ⚠️ AND IT IS ON BY DEFAULT KNOWING WHAT IT STORES. Cached page HTML is
    | task titles, assignees and note bodies, sitting in the browser's cache
    | store on that machine. The cache is keyed by admin id and dropped when a
    | different admin signs in or when this one signs out, but an instance whose
    | staff share machines, or whose data is sensitive enough that "on the disk
    | until logout" is the wrong answer, turns it off here.
    |
    */

    'offline_cache' => env('TASKS_OFFLINE_CACHE', true),

    'loop_detection' => [
        'auto_submitted_header_values' => ['auto-replied', 'auto-generated', 'auto-notified'],
        'precedence_header_values' => ['auto_reply', 'bulk', 'list', 'junk'],
        'subject_patterns' => [
            '/^\s*(out of office|automatic reply|auto-reply|autoreply|delivery status notification|undelivered mail returned to sender)/i',
            '/^\s*(risposta automatica|messaggio automatico|assente|fuori sede|in ferie|non sono in ufficio)/i',
            '/^\s*(respuesta automática|respuesta automatica|mensaje automático|mensaje automatico|ausente|fuera de la oficina)/i',
        ],
        'from_blocklist' => [
            'noreply', 'no-reply', 'mailer-daemon', 'postmaster', 'bounces', 'bounce',
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Work surfaces — the page-by-page React port
    |--------------------------------------------------------------------------
    |
    | EMPTY, AND THAT IS THE FINISHED STATE. This block held one flag per page,
    | each OFF by default and each deleted the day its own page reached stage 7
    | of dev-docs/2026-09-09-pijuapp-my-tasks.md §6's stage table ("Chrome::REACT
    | gains the path; the Blade view and its entries go"). `react_mine` was the
    | last of them and went with `my-tasks.blade.php`: with no Blade fallback
    | left to gate, a flag reading `env('TASKS_REACT_MINE')` could only ever
    | answer a question nothing asks any more.
    |
    | ⚠️ A PRODUCTION `.env` MAY STILL CARRY `TASKS_REACT_MINE=true`. It is inert
    | — nothing reads the key — and removing that line is not a deploy step.
    */
];

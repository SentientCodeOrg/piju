<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;

/**
 * Applies the tenant isolation policies to a table.
 *
 * ⚠️ USE THIS RATHER THAN HAND-WRITING POLICIES. Three details are load-bearing
 * and each is silent when missed:
 *
 *  1. FORCE, not just ENABLE. The table owner bypasses every policy, and the
 *     application connects as the owner. `ENABLE` alone reads as correct and
 *     isolates nothing at all.
 *  2. `current_setting(..., true)`. Without the missing_ok flag Postgres raises
 *     `unrecognized configuration parameter` and an unauthenticated request
 *     errors instead of seeing nothing.
 *  3. Read spans membership, writes land in the ACTIVE tenant.
 *
 * ⚠️ THE UPDATE SCALAR IS NOT WHAT STOPS A ROW MOVING WORKSPACE, and this
 * docblock said for a long time that it was. `WITH CHECK` sees only the NEW
 * row, so `tenant_id = {active}` refuses an ordinary edit to a row that stays
 * in another workspace, and PERMITS the move it was credited with. Measured
 * on 2026-09-01, member of tenants 1 and 2, active 1, team 1 in tenant 2:
 *
 *     UPDATE teams SET tenant_id = 1 WHERE id = 1;   -- moves it here → UPDATE 1
 *     UPDATE teams SET name = 'x'    WHERE id = 1;   -- renames it   → 42501
 *
 * Exactly backwards. The no-move rule needs `NEW.tenant_id = OLD.tenant_id`,
 * which is a comparison `WITH CHECK` cannot make, so {@see pinTenant()} makes
 * it in a trigger. The scalar is left in place because it is what keeps a
 * write and every child row it writes in ONE workspace — see
 * {@see \App\Support\Tenancy\TenantContext::actIn()}, which moves the active
 * tenant to the row being worked on rather than widening the check.
 */
final class Rls
{
    /** Whether this process has already issued the CREATE OR REPLACE. */
    private static bool $pinFunctionDefined = false;

    /** Every tenant the current user belongs to. */
    public const IDS = "string_to_array(coalesce(current_setting('app.tenant_ids', true), ''), ',')::bigint[]";

    /** The one they are acting in right now. */
    public const ACTIVE = "coalesce(current_setting('app.tenant_id', true), '0')::bigint";

    /**
     * @param string $table  Table to protect.
     * @param string $column Column holding the tenant. `tenants` itself uses `id`.
     */
    public static function protect(string $table, string $column = 'tenant_id'): void
    {
        $ids = self::IDS;
        $active = self::ACTIVE;

        DB::statement("CREATE POLICY {$table}_select ON {$table} FOR SELECT USING ({$column} = ANY ({$ids}))");
        DB::statement("CREATE POLICY {$table}_insert ON {$table} FOR INSERT WITH CHECK ({$column} = {$active})");
        DB::statement("CREATE POLICY {$table}_update ON {$table} FOR UPDATE USING ({$column} = ANY ({$ids})) WITH CHECK ({$column} = {$active})");
        DB::statement("CREATE POLICY {$table}_delete ON {$table} FOR DELETE USING ({$column} = ANY ({$ids}))");

        DB::statement("ALTER TABLE {$table} ENABLE ROW LEVEL SECURITY");
        DB::statement("ALTER TABLE {$table} FORCE  ROW LEVEL SECURITY");

        // The tenant column DEFAULTS to the active tenant.
        //
        // ⚠️ THIS IS A DESIGN DECISION, NOT A CONVENIENCE. The INSERT policy
        // already refuses any row whose tenant is not the active one, so the
        // only value a write could legally carry is the one the default
        // supplies. Making callers pass it adds a way to get it wrong and no
        // way to get it more right — and it would mean threading a tenant
        // through every one of the product's 224 raw builder calls.
        //
        // A caller may still pass it explicitly; the policy checks it either way.
        if ($column !== 'id') {
            DB::statement(
                "ALTER TABLE {$table} ALTER COLUMN {$column} SET DEFAULT " . self::ACTIVE
            );

            // ⚠️ AND THE ROW MAY NEVER CHANGE WORKSPACE. Not the policy's
            // job, however much the old docblock claimed it was.
            self::pinTenant($table);
        }
    }

    /**
     * Refuse to let a row change workspace.
     *
     * ⚠️ A TRIGGER BECAUSE A POLICY CANNOT DO IT. `WITH CHECK` is handed the
     * new row and nothing else; "did this value change" needs both, and only a
     * trigger is given both. See the class docblock for the measurement that
     * shows what the policy was doing instead.
     *
     * ⚠️ 42501, THE SAME SQLSTATE A POLICY REFUSAL RAISES, deliberately. To a
     * caller these are one fact — "the tenancy model refused this write" — and
     * the application maps that one code to one honest message. The text says
     * which of the two it was, for the log.
     *
     * @param string $table
     * @return void
     */
    public static function pinTenant(string $table): void
    {
        // ⚠️ ONCE PER MIGRATION RUN, NOT ONCE PER TABLE. The function is global
        // to the database and `protect()` is called for about sixty tables, so
        // defining it inside that loop meant sixty identical CREATE OR REPLACE
        // statements on every fresh migrate — and the suite rebuilds the schema
        // rather than transacting, so it paid for them repeatedly.
        self::definePinFunction();

        DB::statement("DROP TRIGGER IF EXISTS {$table}_tenant_pinned ON {$table}");
        DB::statement(
            "CREATE TRIGGER {$table}_tenant_pinned
                BEFORE UPDATE OF tenant_id ON {$table}
                FOR EACH ROW
                WHEN (OLD.tenant_id IS DISTINCT FROM NEW.tenant_id)
                EXECUTE FUNCTION piju_tenant_is_pinned()"
        );
    }

    /**
     * The one function every {@see pinTenant()} trigger calls.
     *
     * Created once and shared, so there is one definition of the refusal rather
     * than sixty copies that can drift.
     *
     * @return void
     */
    public static function reloadPinFunction(): void
    {
        self::$pinFunctionDefined = false;
        self::definePinFunction();
    }

    public static function definePinFunction(): void
    {
        if (self::$pinFunctionDefined) {
            return;
        }

        self::$pinFunctionDefined = true;

        // ⚠️ THIS FUNCTION IS THE WHOLE DOOR, AND ABOUT SIXTY TRIGGERS CALL IT.
        // Every condition below is a lock on that one door; a condition dropped
        // here is dropped for `spaces`, `notes`, `teams`, `labels` and the rest
        // at the same time, not just for the two tables the transfer names. The
        // three are ANDed and each fails CLOSED:
        //
        //   1. `app.transfer` is TRANSACTION-LOCAL and set in exactly one place,
        //      {@see \App\Services\TaskTransferService::transfer()}. Outside that
        //      transaction it is unset, so the pin is absolute — which is what it
        //      was before this exception existed, and what it must go back to
        //      being for every other write in the system. A session-level flag
        //      would have leaked the door open for the rest of the request.
        //   2. `app.user_id` names the mover, written only by
        //      {@see \App\Support\Tenancy\TenantContext::apply()} from the
        //      authenticated user. Unset reads as `0`, which matches no
        //      `personal_for_user_id`.
        //   3. The workspace being LEFT must be that person's OWN personal one.
        //      NOT "a personal workspace they are a member of" — that would rest
        //      the boundary on nobody ever being added to someone else's personal
        //      workspace, which is an application-layer promise, and this trigger
        //      exists precisely to be the backstop when the application layer is
        //      wrong. And NOT "both workspaces are theirs", which would be the
        //      general cross-workspace move nobody asked for.
        //
        // The membership test stays as well, so the door cannot be opened onto a
        // workspace the session could not read in the first place.
        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION piju_tenant_is_pinned() RETURNS trigger AS $$
            DECLARE
                v_tenant_ids bigint[];
                v_user_id bigint;
            BEGIN
                IF current_setting('app.transfer', true) = '1' THEN
                    v_user_id := coalesce(nullif(current_setting('app.user_id', true), '')::bigint, 0);
                    v_tenant_ids := string_to_array(nullif(current_setting('app.tenant_ids', true), ''), ',')::bigint[];

                    IF v_user_id > 0
                       AND v_tenant_ids IS NOT NULL
                       AND OLD.tenant_id = ANY(v_tenant_ids)
                       AND EXISTS (
                           SELECT 1 FROM tenants
                            WHERE id = OLD.tenant_id
                              AND personal_for_user_id = v_user_id
                       )
                    THEN
                        RETURN NEW;
                    END IF;
                END IF;

                RAISE EXCEPTION
                    'tenant_id is pinned on %: % cannot become %',
                    TG_TABLE_NAME, OLD.tenant_id, NEW.tenant_id
                    USING ERRCODE = '42501';
            END;
            $$ LANGUAGE plpgsql;
        SQL);
    }

    /** Tables deliberately left unprotected, with the reason. */
    public const UNPROTECTED = [
        'users' => 'Global identity. A person exists across tenants by design.',
        'email_verifications' => 'Global identity, like `users` itself. A person proves an ADDRESS, not an '
            . 'address per workspace: the row is written at signup — before any membership exists — and read '
            . 'again from a link opened by somebody who may not be signed in at all, so there is no tenant to '
            . 'scope it by at either end. Reached by its own single-use hash and by nothing else.',
        'system_settings' => 'The product\'s own settings — the tasks mailbox and the poller\'s bookkeeping on it. '
            . 'In tenant-scoped `settings` it was one mailbox PER WORKSPACE, saved under whichever one the '
            . 'superadmin\'s session was in, and unreadable to the console poller, which has no tenant context. '
            . 'Written only from the superadmin system section.',
        // ⚠️ THE PROCESS THAT WRITES IT HAS NO TENANT AT ALL, which is the
        // second reason after the first: the scheduler runs with no request and
        // no context, so under FORCE row-level security every write would be
        // refused and every read would answer zero — the console-blindness
        // failure AGENTS.md describes, on the one table whose whole job is to
        // prove the console ran.
        'schedule_runs' => 'When each scheduled command last ran, and how it went. The scheduler has no '
            . 'tenant — it runs with no request and no context — and the twelve commands it drives sweep '
            . 'EVERY workspace by design, so there is nothing to scope this to and a policy would hide the '
            . 'table from its only writer. Written by the scheduler, read by /system/jobs.',
        // ⚠️ PROTECTING IT WOULD EMPTY IT. Half of what this table records is
        // an act aimed at a workspace, so a `tenant_id` on it reads as the
        // obvious thing to add — and the policies would then hide the whole log
        // from the only person who reads it, because a superadmin is a member
        // of none of the workspaces their acts are about and `app.tenant_ids`
        // is what every policy asks. Enabled, forced, green, and blank.
        'system_audit' => 'The record of what a superadmin did, across every workspace and to '
            . 'accounts that belong to none. Scoping it to a tenant would hide it from the only '
            . 'reader it has: the acts are aimed at workspaces the superadmin is not in, so no '
            . 'policy would ever match. The workspace an entry is about is `subject_id` under '
            . '`subject_type = \'workspace\'` — a reference, not a scope. Written only from the '
            . 'superadmin system section and the two console commands that do the same acts.',
        'home_card_usage' => 'A product-wide counter of how often Home\'s cards are hidden, restored, folded, '
            . 'unfolded and opened, one row per (day, card, action). No tenant and no person on it by '
            . 'design: it records THAT a card was folded, never who folded it or where, so there is '
            . 'nothing to scope. Written from the request connection, read on /system/usage.',
        // ⚠️ PROTECTING IT WOULD EMPTY THE QUEUE. Reports name a workspace the
        // reporter was in, so a `tenant_id` reads as the obvious addition —
        // and the policies would then hide every row from the only readers,
        // because a superadmin is often a member of none of those workspaces.
        'bug_reports' => 'Reports are product-wide, only readers are superadmins who often have '
            . 'empty tenant membership for the reporter\'s workspace; scoping would hide the '
            . 'queue. Written by authenticated users, read from `/system/bugs`. The workspace '
            . 'named on a row is `workspace_id` / `workspace_label` — a reference and a copy, '
            . 'not a scope.',
        'personal_access_tokens' => 'Belongs to a user, who spans tenants. Scoping it to one '
            . 'would break the mobile app the moment somebody switched workspace.',
        'ota_updates' => 'A product artefact, not tenant data — signed JS bundles and rollback '
            . 'directives read by a phone over `GET /api/ota/manifest` with no session and no '
            . 'tenant context at all, the same shape `system_settings` is unprotected for. It '
            . 'names a git sha, never a user id, so it needs no purge-map entry either.',
        'request_idempotency' => 'A claim on a write, keyed by a client-generated token that must be '
            . 'globally unique — the same rule as client_token, for the same reason: the active tenant is '
            . 'exactly what changed while the write sat in the offline queue. Protecting it would be worse '
            . 'than useless rather than merely unnecessary. The primary key is an index, and indexes ignore '
            . 'row-level security, so a replay arriving after a workspace switch would still FAIL to '
            . 'claim the key; the read that answers it is a SELECT, which does not ignore RLS, so it would '
            . 'find nothing and return 425 in flight. For ever — and the outbox drains in order, so that one '
            . 'entry blocks every write behind it.',
        // Category C — see the tenancy design §4.
        'activity_reads' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'board_preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'calendar_preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'calendar_subscriptions' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'compose_preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'day_closes' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'digest_log' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'focus_preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'goal_preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'habits' => 'Category C — the person\'s own, and orgless. A habit is a personal commitment, not a workspace board: joining a second org does not change whose check-ins they are.',
        'habit_checkins' => 'Category C — the person\'s own, and orgless. Check-ins hang off a personal habit; there is no tenant to scope them to.',
        'habit_quotes' => 'Category C — the person\'s own, and orgless. Stock and custom lines on a personal habit; there is no tenant to scope them to.',
        'habit_preferences' => 'Category C — the person\'s own, and orgless. Whether the habits tracker is on and which play-money currency labels their stash; nothing about a workspace.',
        'habit_reminder_sends' => 'Category C — the person\'s own, and orgless. Idempotency rows for habit reminder delivery; keyed by the reader who owns the habit.',
        'habit_reward_entries' => 'Category C — the person\'s own, and orgless. Play-money ledger lines for Reward mode on a personal habit.',
        'google_accounts' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'apple_grants' => 'Category C — the person\'s own, and orgless. The Sign in with Apple token kept only so deleting the account can revoke it; it is the person\'s link to Apple, not a workspace\'s, and it means nothing different because they joined a second one.',
        'google_calendars' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'google_event_hides' => 'Category C — the person\'s own, and orgless. Which meetings they have '
            . 'told this product to draw faintly is their answer about their own week, and it means '
            . 'nothing different because they joined a second workspace. Keyed by GOOGLE\'s event id '
            . 'rather than by a row in `google_events`, because that table is deleted and rebuilt on '
            . 'every sync — see the migration.',
        'google_events' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'home_preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'mail_tokens' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'push_devices' => 'Category C — a device belongs to a person, who spans workspaces. A phone '
            . 'does not stop being that person\'s phone because they switched org, and scoping it to one '
            . 'tenant would silently stop their notifications the moment they did. The unique index on '
            . '(platform, device_token) is deliberately GLOBAL for the same reason client_token is: a '
            . 'tenant-scoped uniqueness would let one physical phone collect a row per workspace instead '
            . 'of moving, and indexes ignore row-level security regardless.',
        'preferences' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'subscription_events' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'week_closes' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',
        'week_intentions' => 'Category C — the person\'s own, and orgless. Their week, their Google account, their preferences: none of it means anything different because they joined a second workspace, so there is nothing to scope it to.',

        // Category D — see the tenancy design §4.
        'calendar_feeds' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',
        'home_space_cards' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',
        'mail_messages' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',
        // ⚠️ AND THIS ONE IS READ WITH NO CONTEXT AT ALL, which is the
        // sharpest case in the category rather than another example of it.
        // A published board is fetched by a STRANGER — no session, so an
        // empty membership list — and this row is what says whose
        // memberships to apply. Protected, the lookup would answer nothing
        // for everybody and every public link in the product would be a
        // 404, with no error anywhere to say why.
        'published_spaces' => 'Category D — the person\'s own, but points INTO a workspace, and read '
            . 'BEFORE there is any context: the request carries a token and no session, so this row is '
            . 'what names the publisher whose memberships are then applied — the same shape '
            . '`calendar_feeds` established for a calendar client that cannot sign in. The reference to '
            . 'the board is SOFT and swept through both purge maps.',
        // ⚠️ THE SAME ROW ONE SCREEN ALONG, and unprotected for the same
        // reason rather than a weaker one: a published note is fetched by a
        // stranger holding a link, so there is no session, so an empty
        // membership list, so a `tenant_id` here would answer nothing for
        // everybody. The publisher is reached through `user_id`, exactly as
        // above; the URL carries a token and nothing else.
        'published_notes' => 'Category D — one note, or one folder of them, published to the web. Read '
            . 'BEFORE there is any context, like `published_spaces`: the request carries a token and no '
            . 'session, so this row is what names the publisher whose memberships are then applied. The '
            . 'references to the note, the folder and the board are SOFT and swept through both purge maps.',
        'mine_label_task' => 'Category D — personal label attachments to tasks. The person\'s own private categorization of tasks across workspaces. Soft-referencing tasks and personal labels. Swept in TaskPurgeService.',
        'day_priorities' => 'Category D — the person\'s own sentence for a day, optionally soft-referencing a task that may belong to any workspace the user is a member of, read only through Task::visibleTo. Swept in TaskPurgeService.',
        'mine_flags' => 'Category D — the person\'s own pin, snooze or someday on a task, soft-referencing a task that may belong to any workspace the user is a member of. Swept in TaskPurgeService.',
        'mine_links' => 'Category D — personal view placement of a task across workspaces. The person\'s own placement and section for a task, soft-referencing a task that may belong to any workspace the user is a member of. Swept in TaskPurgeService.',
        'space_pins' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',
        'time_block_recurrences' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',
        'time_blocks' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',
        'time_runs' => 'Category D — the person\'s own, but points INTO a workspace. One running timer, one home, one set of pins across every workspace they belong to. The reference is SOFT — no foreign key — and swept in the service, the same pattern Sentient OS unit 10 established for the 45 keys to `admins`.',

        'identities' => 'Global identity, like `users` itself. A person holds one identity per '
            . 'Sentient OS instance and the whole tenancy design exists so those collapse to ONE user '
            . 'row with several memberships — scoping the table that records the collapse to a single '
            . 'tenant would undo it. The unique key on (provider, subject) is GLOBAL for the same '
            . 'reason client_token is: one identity may not become one row per workspace.',
        'two_factor_settings' => 'How a person proves who they are, which is a fact about the person '
            . 'and not about a workspace they belong to. The whole tenancy design exists to collapse '
            . "one person's several memberships onto ONE user row — a second factor scoped to one of them "
            . 'would mean signing in worked in one workspace and not in another, and the check runs '
            . 'BEFORE anybody is signed in, so there is no context to scope it to in the first place.',
        'two_factor_codes' => 'A code mailed during sign-in, checked before there is a session and '
            . 'therefore before there is any tenant context. Protecting it would be actively wrong for '
            . "a plain reason: the SELECT that finds the code would find "
            . 'nothing under an empty context, so every code would be rejected and the factor would '
            . 'lock everybody out rather than fail closed on an attacker.',
        'passkeys' => 'A key belongs to a device, which belongs to a person, who spans workspaces — '
            . 'the same argument `push_devices` makes for a phone. The unique index on `credential_id` '
            . 'is deliberately GLOBAL: discoverable sign-in looks a credential up by that alone, before '
            . 'there is a user to scope it to, and one physical key must not become one row per '
            . 'workspace. Indexes ignore row-level security regardless.',

        'known_devices' => 'The browsers a person signs in from, and which of them may skip the '
            . 'second factor. Read BEFORE anybody is signed in — the check happens between a correct '
            . 'password and the challenge — so there is no tenant context to scope it to, and '
            . 'protecting it would be actively wrong for the reason `two_factor_codes` gives: the '
            . 'SELECT would find nothing under an empty context, so no device would ever be trusted '
            . 'and the feature would simply never work. A browser also does not stop being that '
            . "person's browser because they switched workspace — the argument `push_devices` "
            . 'makes for a phone. The unique key is (user_id, token_hash) rather than the hash '
            . 'alone, deliberately: one shared laptop must produce one row per account, because '
            . 'trusting it for a personal account may not trust it for a work one.',

        'sso_handoffs' => 'DEAD SINCE 2026-11-19: the replay guard of the Sentient OS handoff, which '
            . 'was removed. Nothing reads or writes it; the table is kept until the owner decides to '
            . 'drop it. It held token ids, a provider slug and two timestamps — no tenant data.',

        'pane_handoffs' => 'A single-use replay guard on an administrative session handoff minted for the '
            . 'desktop pane, consumed before the web session is established and therefore before tenant context exists.',

        'cache' => 'Framework.',
        'jobs' => 'Framework.',
        'migrations' => 'Framework.',
        'sessions' => 'Framework.',
        'password_reset_tokens' => 'Framework.',
        'failed_jobs' => 'Framework.',
        'job_batches' => 'Framework.',
        'cache_locks' => 'Framework.',
    ];
}

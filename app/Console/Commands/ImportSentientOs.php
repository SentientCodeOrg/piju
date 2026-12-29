<?php

namespace App\Console\Commands;

use App\Models\Identity;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Read one Sentient OS instance's Tasks data in.
 *
 * ⚠️ IDS ARE REMAPPED, NEVER PRESERVED. Three instances are being merged into
 * one database that already has rows of its own, so every primary key collides
 * by construction. Each table is inserted row by row, the new id is recorded,
 * and every column that referenced the old one is rewritten from that map. A
 * bulk insert keeping the source ids would appear to work on the first instance
 * and silently attach the second instance's tasks to the first's spaces.
 *
 * ⚠️ AND THE PEOPLE ARE MATCHED BY IDENTITY, NOT BY ADDRESS. An admin becomes
 * `(provider, admin_id)` in `identities`; an address that already belongs to
 * somebody here stops the import and names the `--link` to pass, because
 * "obviously the same person" is a guess and this is the one place where acting
 * on it silently would hand one person another's account.
 *
 * ⚠️ IT RUNS INSIDE THE TENANT CONTEXT RATHER THAN AROUND IT. Every A and B
 * table is policy-protected, so writing them through the ordinary connection
 * with `app.tenant_id` set is what PROVES the rows are ones the policies would
 * accept. Importing as the BYPASSRLS role would hide exactly the failure this
 * import can cause.
 *
 * @package App\Console\Commands
 */
class ImportSentientOs extends Command
{
    /** @var string */
    protected $signature = 'piju:import
                            {file : The JSON written by `php artisan piju:export` on the instance}
                            {--tenant-name= : Name for the workspace, if it has to be created}
                            {--link=* : admin_id:user_id — attach one of the instance\'s admins to an account here}
                            {--dry-run : Report what would happen and roll everything back}';

    /** @var string */
    protected $description = 'Import a Sentient OS instance\'s Tasks data';

    /**
     * Source table to target table. Exact names, never a prefix rule: `task_id`
     * is a column in 409 places and a regex over `task_*` eats it.
     *
     * @var array<string, string>
     */
    private const TABLES = [
        'teams' => 'teams',
        'team_members' => 'team_members',
        'task_spaces' => 'spaces',
        'task_sections' => 'sections',
        'task_labels' => 'labels',
        'task_note_folders' => 'note_folders',
        'tasks' => 'tasks',
        'task_space_links' => 'space_links',
        'task_space_members' => 'space_members',
        'task_space_teams' => 'space_teams',
        'task_notes' => 'notes',
        'task_label_task' => 'label_task',
        'task_label_note' => 'label_note',
        'task_comments' => 'comments',
        'task_comment_reactions' => 'comment_reactions',
        'task_attachments' => 'attachments',
        'task_dependencies' => 'dependencies',
        'task_field_definitions' => 'field_definitions',
        'task_field_values' => 'field_values',
        'task_followers' => 'followers',
        'task_recurrences' => 'recurrences',
        'task_events' => 'activity',
        'task_notifications' => 'alerts',
        'task_notification_batches' => 'alert_batches',
        'task_saved_views' => 'saved_views',
        'task_view_preferences' => 'view_preferences',
        'task_view_states' => 'view_states',
        'task_column_preferences' => 'column_preferences',
        'task_activity_reads' => 'activity_reads',
        'task_board_preferences' => 'board_preferences',
        'task_calendar_preferences' => 'calendar_preferences',
        'task_calendar_subscriptions' => 'calendar_subscriptions',
        'task_compose_preferences' => 'compose_preferences',
        'task_day_closes' => 'day_closes',
        'task_digest_log' => 'digest_log',
        'task_focus_preferences' => 'focus_preferences',
        'task_goal_preferences' => 'goal_preferences',
        'task_google_accounts' => 'google_accounts',
        'task_google_calendars' => 'google_calendars',
        'task_google_events' => 'google_events',
        'task_home_preferences' => 'home_preferences',
        'task_mail_tokens' => 'mail_tokens',
        'task_preferences' => 'preferences',
        'task_subscription_events' => 'subscription_events',
        'task_week_closes' => 'week_closes',
        'task_week_intentions' => 'week_intentions',
        'task_calendar_feeds' => 'calendar_feeds',
        'task_home_space_cards' => 'home_space_cards',
        'task_mail_messages' => 'mail_messages',
        'task_space_pins' => 'space_pins',
        'task_time_block_recurrences' => 'time_block_recurrences',
        'task_time_blocks' => 'time_blocks',
        'task_time_entries' => 'time_entries',
        'task_time_runs' => 'time_runs',
    ];

    /**
     * Source column name to target column name.
     *
     * ⚠️ THE THREE INSTANCES ARE AT DIFFERENT SCHEMA STATES, and an importer
     * that assumed one would drop columns from the other and insert NULLs into
     * NOT NULL columns — which at least fails loudly, and would silently lose
     * `owner_user_id` if the column were nullable. Measured 2026-09-01:
     *
     *   local dev   36 columns still named `admin_id` / `*_admin_id`
     *   prod 4l1    all renamed to `user_id` EXCEPT `team_members.admin_id`
     *
     * So both spellings are accepted, and neither instance has to be migrated
     * before it can be exported.
     *
     * @var array<string, string>
     */
    private const COLUMN_ALIASES = [
        'admin_id' => 'user_id',
        'owner_admin_id' => 'owner_user_id',
        'personal_admin_id' => 'personal_user_id',
        'demo_admin_id' => 'demo_user_id',
    ];

    /**
     * Values that were spelled differently here, keyed `table.column`.
     *
     * ⚠️ `module` BECAME `tenant`, because there is no module gate in this
     * product — a space visible to "everyone with the Tasks module" has no
     * meaning without a host application to hold the module. The baseline
     * migration says so in a comment and enforces it with a CHECK constraint,
     * which is why this failed loudly rather than importing a space nobody
     * could open.
     *
     * @var array<string, array<string, string>>
     */
    private const VALUE_ALIASES = [
        'spaces.visibility' => ['module' => 'tenant'],
        'saved_views.visibility' => ['module' => 'tenant'],
    ];

    /**
     * Column name to the map its value has to be translated through.
     *
     * ⚠️ BY COLUMN NAME, WHICH IS ONLY SAFE BECAUSE THE NAMES ARE UNIQUE ACROSS
     * THE SCHEMA. Verified against the 464 columns: no table uses `task_id` to
     * mean anything but a task, or `account_id` to mean anything but a Google
     * account. A column added later that breaks that must be added here.
     *
     * @var array<string, string>
     */
    private const REFERENCES = [
        'user_id' => 'users',
        'created_by' => 'users',
        'updated_by' => 'users',
        'deleted_by' => 'users',
        'uploaded_by' => 'users',
        'pinned_by' => 'users',
        'completed_by' => 'users',
        'assigned_to' => 'users',
        'linked_by' => 'users',
        'owner_user_id' => 'users',
        'personal_user_id' => 'users',
        'demo_user_id' => 'users',

        'task_id' => 'tasks',
        'parent_task_id' => 'tasks',
        'blocker_task_id' => 'tasks',
        'blocked_task_id' => 'tasks',
        'converted_from_task_id' => 'tasks',

        'space_id' => 'spaces',
        'section_id' => 'sections',
        'comment_id' => 'comments',
        'label_id' => 'labels',
        'note_id' => 'notes',
        'folder_id' => 'note_folders',
        'field_id' => 'field_definitions',
        'block_id' => 'time_blocks',
        'recurrence_id' => 'time_block_recurrences',
        'team_id' => 'teams',
        'account_id' => 'google_accounts',
        'calendar_id' => 'google_calendars',
        'subscription_id' => 'calendar_subscriptions',
    ];

    /**
     * Columns that point at Sentient OS's Projects module, which does not
     * exist here.
     *
     * ⚠️ ASSERTED EMPTY, NOT QUIETLY NULLED. Measured across all three
     * instances on 2026-09-01: zero rows carry either. If one ever does, the
     * import stops rather than dropping a link somebody made — a silent null
     * here would be indistinguishable from a link that was never there.
     *
     * @var string[]
     */
    private const PROJECT_COLUMNS = ['project_id', 'project_activity_id'];

    /**
     * ⚠️ SELF-REFERENTIAL, SO IT NEEDS A SECOND PASS. A task's parent may be
     * inserted after it, and there is no ordering of one table that fixes that.
     * Nulled on insert and filled once every id in the table is known.
     *
     * @var array<string, string[]>
     */
    private const DEFERRED = [
        'tasks' => ['parent_task_id'],
    ];

    /** @var array<string, array<int, int>> old id => new id, per target table */
    private array $maps = [];

    /** @var array<string, array<string, string>> target table => column => postgres type */
    private array $types = [];

    /** @var array<string, string[]> target table => columns the target declares NOT NULL */
    private array $required = [];

    /**
     * @param TenantProvisioner $tenants
     * @return int
     */
    public function handle(TenantProvisioner $tenants): int
    {
        $path = (string) $this->argument('file');

        if (!is_file($path)) {
            $this->error("No such file: {$path}");

            return self::FAILURE;
        }

        $export = json_decode((string) file_get_contents($path), true);

        if (!is_array($export) || ($export['format'] ?? null) !== 1) {
            $this->error('That file is not a piju:export artefact (format 1).');

            return self::FAILURE;
        }

        $provider = (string) ($export['provider'] ?? '');
        if ($provider === '') {
            $this->error('The export does not say which instance it came from.');

            return self::FAILURE;
        }

        $this->info("Importing {$provider}, exported {$export['exported_at']}.");

        try {
            $this->maps['users'] = $this->importPeople($export, $provider, $tenants);
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $tenantId = $tenants->workspaceForProvider(
            $provider,
            (string) ($this->option('tenant-name') ?: ucfirst($provider)),
            (int) reset($this->maps['users'])
        );

        foreach ($this->maps['users'] as $userId) {
            if (!$tenants->isMember($tenantId, $userId)) {
                $tenants->addMember($tenantId, $userId, 'member');
            }
        }

        $this->info("Workspace {$tenantId}, " . count($this->maps['users']) . ' member(s).');

        // ⚠️ THE CONTEXT IS SET FOR REAL, and every insert below goes through
        // the policies rather than around them.
        TenantContext::apply([$tenantId], $tenantId);

        try {
            DB::transaction(function () use ($export, $tenantId) {
                $this->importTables($export, $tenantId);
                $this->writeAttachments($export);

                if ($this->option('dry-run')) {
                    throw new DryRunComplete();
                }
            });
        } catch (DryRunComplete) {
            $this->warn('Dry run — everything above was rolled back.');
        } catch (RuntimeException $e) {
            // ⚠️ THE WHOLE TABLE IMPORT IS ONE TRANSACTION, so this leaves no
            // half-imported workspace behind. The people created before it
            // do survive, which is deliberate: they are matched by identity on
            // the next run rather than duplicated.
            $this->error($e->getMessage());
            $this->warn('Nothing was imported. The people and the workspace above are kept and reused on the next run.');

            return self::FAILURE;
        }

        return self::SUCCESS;
    }

    /**
     * Turn the instance's admins into people here.
     *
     * @param array<string, mixed> $export
     * @param string $provider
     * @param TenantProvisioner $tenants
     * @return array<int, int> admin id => user id
     */
    private function importPeople(array $export, string $provider, TenantProvisioner $tenants): array
    {
        $explicit = [];
        foreach ((array) $this->option('link') as $pair) {
            [$adminId, $userId] = array_pad(explode(':', (string) $pair, 2), 2, null);
            if (!ctype_digit((string) $adminId) || !ctype_digit((string) $userId)) {
                throw new RuntimeException("--link wants admin_id:user_id, got '{$pair}'.");
            }
            $explicit[(int) $adminId] = (int) $userId;
        }

        $map = [];

        foreach ((array) ($export['admins'] ?? []) as $admin) {
            $adminId = (int) $admin['id'];

            // ⚠️ BLANK AND MISSING ARE THE SAME THING, NORMALIZED HERE ONCE.
            // `users.email` is `NOT NULL` in this schema — unlike the
            // instance being imported from — so an admin whose export carries
            // `null`, no key at all, or `""` all mean the identical fact:
            // there is no address to write. Treating only `null` as "none"
            // let `""` slip past the check below and reach the INSERT, where
            // it satisfies NOT NULL while being exactly as unprovable as a
            // real null — and the ternary that used to gate
            // `email_verified_at` on `$email !== null` would then have marked
            // an empty string CONFIRMED.
            $email = is_string($admin['email'] ?? null) ? trim((string) $admin['email']) : null;
            $email = $email === '' ? null : $email;

            $identity = Identity::where('provider', $provider)->where('subject', (string) $adminId)->first();

            if ($identity) {
                $map[$adminId] = (int) $identity->user_id;
                $this->line("  admin {$adminId} → user {$identity->user_id} (already linked)");
                continue;
            }

            if (isset($explicit[$adminId])) {
                $user = User::find($explicit[$adminId]);
                if (!$user) {
                    throw new RuntimeException("--link names user {$explicit[$adminId]}, which does not exist.");
                }
                $this->identityFor($user->id, $provider, $adminId, $admin);
                $map[$adminId] = $user->id;
                $this->line("  admin {$adminId} → user {$user->id} (linked by --link)");
                continue;
            }

            if ($email !== null && User::where('email', $email)->exists()) {
                throw new RuntimeException(
                    "admin {$adminId} <{$email}> matches an account that already exists here.\n"
                    . "Nothing is inferred from an address. Decide it and say so:\n"
                    . "  --link={$adminId}:" . User::where('email', $email)->value('id')
                );
            }

            // ⚠️ REFUSED, NOT CREATED BLIND. `users.email` cannot be null
            // here, so there is no row this admin could become that would
            // honestly represent "arrived with no address" — and even if
            // there were, that account could never prove one:
            // `EmailConfirmations::send()` refuses to mail an empty address,
            // and a wall with no escape but a mail that never goes out is the
            // exact failure this whole feature exists to prevent (see
            // dev-docs/2026-09-06-pijuapp-email-confirmation.md §3.1). The
            // operator is the one who can actually answer "who is this" —
            // `--link` attaches an addressless admin to an existing account
            // instead, the same tool already used for a name collision above.
            if ($email === null) {
                throw new RuntimeException(
                    "admin {$adminId} has no address in this export, and users.email is NOT NULL here.\n"
                    . "An account with no address could never prove one or be resent a confirmation\n"
                    . "mail, so it is not created blind. Attach it to an existing account instead:\n"
                    . "  --link={$adminId}:<user_id>"
                );
            }

            $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
                'name' => $admin['full_name'] ?: $admin['username'],
                'full_name' => $admin['full_name'] ?: null,
                'username' => $admin['username'] ?: null,
                'email' => $email,
                // No password. They arrive over SSO; a local one can be set later.
                'password_hash' => null,
                'language_preference' => $admin['language'] ?? null,
                'is_active' => (bool) $admin['is_active'],
                // ⚠️ CONFIRMED AT CREATION. This address was proven in the
                // system it came from — Sentient OS had its own admin account
                // reachable at it — and re-proving every one of them here
                // would lock every imported person out of the product on the
                // day of a cutover, waiting on a mail none of them asked for.
                // Written directly, like `SocialSignIn::createUserFor()`:
                // there is no row yet for `EmailConfirmations::markProven()`
                // to read. Unconditional, unlike the ternary this replaced —
                // the guard above already refused the one case where there
                // was nothing to prove.
                'email_verified_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            // Every person gets a personal workspace — a nullable tenant
            // anywhere would put a hole in every policy.
            $tenants->personalTenantFor($userId, (string) ($admin['full_name'] ?: $admin['username']));

            $this->identityFor($userId, $provider, $adminId, $admin);
            $map[$adminId] = $userId;
            $this->line("  admin {$adminId} → user {$userId} (new)");
        }

        return $map;
    }

    /**
     * @param int $userId
     * @param string $provider
     * @param int $adminId
     * @param array<string, mixed> $admin
     * @return void
     */
    private function identityFor(int $userId, string $provider, int $adminId, array $admin): void
    {
        Identity::create([
            'user_id' => $userId,
            'provider' => $provider,
            'subject' => (string) $adminId,
            'email' => $admin['email'] ?? null,
            'display_name' => $admin['full_name'] ?? null,
        ]);
    }

    /**
     * @param array<string, mixed> $export
     * @param int $tenantId
     * @return void
     */
    private function importTables(array $export, int $tenantId): void
    {
        foreach ((array) $export['table_order'] as $source) {
            $target = self::TABLES[$source] ?? null;

            if ($target === null) {
                $this->warn("  {$source}: no target table, skipped");
                continue;
            }

            $rows = (array) ($export['tables'][$source] ?? []);
            if ($rows === []) {
                continue;
            }

            $this->importTable($source, $target, $rows, $tenantId);
        }
    }

    /**
     * @param string $source
     * @param string $target
     * @param array<int, array<string, mixed>> $rows
     * @param int $tenantId
     * @return void
     */
    private function importTable(string $source, string $target, array $rows, int $tenantId): void
    {
        $types = $this->typesFor($target);
        $deferred = self::DEFERRED[$target] ?? [];
        $map = [];
        $dropped = [];
        $deferredValues = [];
        $duplicates = 0;

        $skipped = [];

        foreach ($rows as $row) {
            $oldId = isset($row['id']) ? (int) $row['id'] : null;
            $insert = [];
            $unresolved = [];
            $pendingDeferred = [];

            foreach ($row as $sourceColumn => $value) {
                if ($sourceColumn === 'id') {
                    continue;
                }

                $column = self::COLUMN_ALIASES[$sourceColumn] ?? $sourceColumn;

                if (in_array($column, self::PROJECT_COLUMNS, true)) {
                    // Asserted rather than nulled — see the constant.
                    if ($value !== null && $value !== '' && $value !== 0) {
                        throw new RuntimeException(
                            "{$source}.{$column} is {$value} on row {$oldId}. This links to Sentient OS's "
                            . 'Projects module, which does not exist here, and the import will not silently drop it.'
                        );
                    }
                    continue;
                }

                if (!array_key_exists($column, $types)) {
                    $dropped[$sourceColumn] = true;
                    continue;
                }

                if (in_array($column, $deferred, true)) {
                    if ($value !== null) {
                        $pendingDeferred[$column] = (int) $value;
                    }
                    $insert[$column] = null;
                    continue;
                }

                $insert[$column] = $this->translate($column, $value, $types[$column], "{$target}.{$column}");

                // A reference that had a value and did not resolve. Harmless on
                // a nullable column — the row keeps its meaning without it —
                // and fatal to the row on a required one.
                if ($value !== null && $insert[$column] === null && isset(self::REFERENCES[$column])) {
                    $unresolved[] = $column;
                }
            }

            // ⚠️ SKIPPED, NEVER INSERTED WITH A NULL. A space_link whose task
            // does not exist is not a link; writing one would either break the
            // NOT NULL constraint — which is what happened before this existed
            // — or, on a nullable column, put a row in the database that every
            // later query has to remember to ignore.
            $missing = array_intersect($unresolved, $this->required[$target] ?? []);
            if ($missing !== []) {
                foreach ($missing as $column) {
                    $skipped[$column] = ($skipped[$column] ?? 0) + 1;
                }
                continue;
            }

            if (array_key_exists('tenant_id', $types)) {
                $insert['tenant_id'] = $tenantId;
            }

            // ⚠️ `time_entries.updated_at` IS NOT NULL SINCE THE SYNC FEED WALKS
            // IT, and a source row may carry a null — an explicit null beats
            // the column's default, so it is filled the way that migration's
            // backfill fills one.
            if ($target === 'time_entries' && ($insert['updated_at'] ?? null) === null) {
                $insert['updated_at'] = $insert['deleted_at'] ?? $insert['created_at'] ?? now();
            }

            // ⚠️ A SAVEPOINT PER ROW, and it is not optional. Postgres aborts
            // the WHOLE transaction on a failed statement (25P02), so a unique
            // violation caught without one leaves every later query in this
            // import failing with "current transaction is aborted" — an error
            // that names none of the rows that caused it. A nested
            // DB::transaction() is a SAVEPOINT, which rolls back just this row.
            try {
                $newId = DB::transaction(fn () => DB::table($target)->insertGetId($insert));
            } catch (UniqueConstraintViolationException $e) {
                // ⚠️ FATAL ON A TABLE OTHER ROWS POINT AT. Dropping a duplicate
                // `preferences` row costs a setting; dropping a duplicate
                // `spaces` row costs every task, link and membership that
                // pointed at it, each of which is then skipped for having an
                // unresolvable space. That is how one wrong unique index emptied
                // a whole workspace in rehearsal, and it printed as a merge.
                if (in_array($target, self::REFERENCES, true)) {
                    throw new RuntimeException(
                        "{$source} row {$oldId} collides with a row already here, and {$target} is a table "
                        . "other rows point at — dropping it would take them with it.\n"
                        . $e->getMessage()
                    );
                }

                // ⚠️ THIS IS WHAT MERGING TWO ACCOUNTS LOOKS LIKE. When two of
                // an instance's admins are the same human — four of the
                // fourteen across the three instances are — every per-user
                // unique key collides: one `preferences` row per key, one
                // `followers` row per task, one `space_members` row per space.
                // Keeping the first and counting the rest is the only outcome
                // that lets a merge happen at all; failing would make `--link`
                // unusable, and the count is printed so it is never silent.
                $duplicates++;
                continue;
            }

            if ($oldId !== null) {
                $map[$oldId] = (int) $newId;

                // ⚠️ RECORDED ONLY NOW. Held before the insert, a self-reference
                // from a row that was then skipped — as a duplicate, or for an
                // unresolvable required column — survived into the second pass
                // and died there on `Undefined array key`, naming a row number
                // and nothing about why it was not there.
                if ($pendingDeferred !== []) {
                    $deferredValues[$oldId] = $pendingDeferred;
                }
            }
        }

        $this->maps[$target] = $map;

        // The second pass for self-references, now that every id is known.
        foreach ($deferredValues as $oldId => $columns) {
            $update = [];
            foreach ($columns as $column => $oldValue) {
                $update[$column] = $map[$oldValue] ?? null;
            }
            DB::table($target)->where('id', $map[$oldId])->update($update);
        }

        $note = '';
        if ($dropped !== []) {
            $note .= '   dropped columns: ' . implode(', ', array_keys($dropped));
        }
        foreach ($skipped as $column => $count) {
            $note .= "   SKIPPED {$count} row(s) with an unresolvable {$column}";
        }
        if ($duplicates > 0) {
            $note .= "   MERGED AWAY {$duplicates} duplicate row(s)";
        }

        $this->line(sprintf(
            '  %-28s → %-24s %d of %d row(s)%s',
            $source,
            $target,
            count($map),
            count($rows),
            $note
        ));
    }

    /**
     * Rewrite one value for the target schema.
     *
     * @param string $column
     * @param mixed $value
     * @param string $type
     * @param string $qualified `table.column`, for the value aliases.
     * @return mixed
     */
    private function translate(string $column, mixed $value, string $type, string $qualified): mixed
    {
        if ($value === null) {
            return null;
        }

        if (isset(self::VALUE_ALIASES[$qualified][$value])) {
            return self::VALUE_ALIASES[$qualified][$value];
        }

        if (isset(self::REFERENCES[$column])) {
            $entity = self::REFERENCES[$column];
            $old = (int) $value;

            if ($old === 0) {
                return null;
            }

            // ⚠️ A REFERENCE THAT DOES NOT RESOLVE BECOMES NULL, NOT THE OLD
            // NUMBER. Carrying it through would leave a row pointing at
            // whatever happens to hold that id here — somebody else's task,
            // somebody else's account. Rows are exported per instance, so a
            // miss means the target row was deleted before the export.
            return $this->maps[$entity][$old] ?? null;
        }

        return match (true) {
            str_contains($type, 'bool') => (bool) $value,
            str_contains($type, 'json') => is_array($value) ? json_encode($value) : $value,
            $value === '' && (str_contains($type, 'int') || str_contains($type, 'timestamp')) => null,
            default => $value,
        };
    }

    /**
     * The target table's columns and their types, read from the database rather
     * than assumed — which is also what decides that an exported column with no
     * home here is DROPPED rather than crashing the insert.
     *
     * @param string $table
     * @return array<string, string>
     */
    private function typesFor(string $table): array
    {
        if (!isset($this->types[$table])) {
            $columns = DB::table('information_schema.columns')
                ->where('table_schema', 'public')
                ->where('table_name', $table)
                ->get(['column_name', 'data_type', 'is_nullable']);

            if ($columns->isEmpty()) {
                throw new RuntimeException("No such table here: {$table}");
            }

            $this->types[$table] = $columns->pluck('data_type', 'column_name')->all();
            $this->required[$table] = $columns->where('is_nullable', 'NO')
                ->pluck('column_name')->all();
        }

        return $this->types[$table];
    }

    /**
     * @param array<string, mixed> $export
     * @return void
     */
    private function writeAttachments(array $export): void
    {
        $files = (array) ($export['attachments'] ?? []);

        // ⚠️ THROUGH THE DISK, NOT storage_path('app/...'). Laravel's `local`
        // disk is rooted at storage/app/PRIVATE since 11, and a hand-built path
        // writes files the application will then look for somewhere else — an
        // attachment that exists on disk and 404s in the interface.
        foreach ($files as $relative => $base64) {
            Storage::disk('local')->put((string) $relative, base64_decode((string) $base64));
        }

        if ($files !== []) {
            $this->line('  ' . count($files) . ' attachment file(s) written');
        }

        foreach ((array) ($export['skipped_attachments'] ?? []) as $skipped) {
            $this->warn("  attachment {$skipped['id']} not carried ({$skipped['why']}): {$skipped['storage_path']}");
        }
    }
}

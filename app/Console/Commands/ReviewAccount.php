<?php

namespace App\Console\Commands;

use App\Services\HabitService;
use App\Services\TaskNoteService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * The account App Review signs in with: a password account with a space, tasks
 * due around today, a note and two habits, so no screen opens empty.
 *
 * ⚠️ RE-RUN AFTER EVERY REVIEW. Reviewers test account deletion, so the account
 * may be gone by the next submission. The command refuses an email that still
 * has an account; `piju:erase-account <id>` clears it first.
 *
 * ⚠️ IT WRITES THROUGH THE PRODUCT'S OWN SERVICES under the new person's
 * context, as the person — the account itself is made by `piju:create-account`.
 * Dates are the reviewer's day: the account lives in Cupertino's zone.
 *
 * Usage:
 *   php artisan piju:review-account review@piju.app
 *
 * @package App\Console\Commands
 */
class ReviewAccount extends Command
{
    private const TIMEZONE = 'America/Los_Angeles';

    /** @var string */
    protected $signature = 'piju:review-account
                            {email : The address App Review signs in with}
                            {--password= : Read from a prompt when omitted}';

    /** @var string */
    protected $description = 'Create the App Review demo account, filled with sample work';

    /**
     * @return int
     */
    public function handle(): int
    {
        $email = trim((string) $this->argument('email'));
        $password = (string) ($this->option('password') ?: $this->secret('Password'));

        $made = $this->call('piju:create-account', [
            'email' => $email,
            '--name' => 'Alex Morgan',
            '--password' => $password,
        ]);

        if ($made !== self::SUCCESS) {
            return $made;
        }

        $db = DB::connection('pgsql_provisioning');
        $userId = (int) $db->table('users')->where('email', $email)->value('id');
        // Confirmed here: nobody opens this address's mail, and an unconfirmed
        // account is locked out after `piju.verification.grace_days`.
        $db->table('users')->where('id', $userId)->update([
            'timezone' => self::TIMEZONE,
            'language_preference' => 'en',
            'email_verified_at' => now(),
        ]);
        $tenantId = (int) $db->table('tenant_users')->where('user_id', $userId)->value('tenant_id');

        TenantContext::apply([$tenantId], $tenantId, $userId);

        $this->fill($userId, CarbonImmutable::now(self::TIMEZONE)->startOfDay());
        $this->info("Filled {$email} with sample work. Give App Review this email and the password.");

        return self::SUCCESS;
    }

    /**
     * @param int $userId
     * @param CarbonImmutable $today
     * @return void
     */
    private function fill(int $userId, CarbonImmutable $today): void
    {
        $spaces = app(TaskSpaceService::class);
        $tasks = app(TaskService::class);
        $day = fn (int $offset): string => $today->addDays($offset)->format('Y-m-d');

        $launch = $spaces->create(['name' => 'Product launch', 'description' => 'Everything for the spring release.', 'color' => '#4f46e5'], $userId);
        [$todo, $doing, $done] = array_map(
            fn (array $s) => $spaces->createSection($launch, $s[0], $userId, $s[1])->id,
            [['To do', false], ['Doing', false], ['Done', true]]
        );

        foreach ([
            ['Draft the press release', $doing, 'high', $day(0), null],
            ['Review the landing page copy', $todo, 'medium', $day(0), '15:00'],
            ['Book the launch-day meeting room', $todo, 'urgent', $day(-1), null],
            ['Record the demo video', $doing, 'medium', $day(2), null],
            ['Collect beta feedback', $todo, 'low', $day(5), null],
            ['Set up the analytics dashboard', $done, 'medium', $day(-2), null],
        ] as [$title, $section, $priority, $due, $time]) {
            $task = $tasks->create((int) $launch->id, [
                'title' => $title,
                'section_id' => $section,
                'priority' => $priority,
                'due_date' => $due,
                'due_time' => $time,
                'assigned_to' => $userId,
            ], $userId);

            if ($section === $done) {
                $tasks->complete($task, $userId);
            }
        }

        $personal = $spaces->personalFor($userId);

        foreach ([['Buy groceries', $day(0)], ['Call the dentist', $day(1)], ['Renew passport', $day(14)]] as [$title, $due]) {
            $tasks->create((int) $personal->id, ['title' => $title, 'due_date' => $due], $userId);
        }

        app(TaskNoteService::class)->create((int) $launch->id, [
            'title' => 'Launch plan',
            'body' => "## Goals\n\n- Ship on time\n- 500 sign-ups in the first week\n\n## Channels\n\n1. Newsletter\n2. Social\n3. Press",
        ], $userId);

        $habits = app(HabitService::class);
        $habits->create($userId, ['title' => 'Read for 20 minutes']);
        $habits->create($userId, ['title' => 'Walk 5,000 steps']);
    }
}

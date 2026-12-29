<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\TenantProvisioner;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * Create a person who can sign in with a password.
 *
 * ⚠️ THIS EXISTS BECAUSE REGISTRATION DOES NOT YET. It is how the first account
 * on an instance gets made, and how somebody gets in when every identity
 * provider they hold is unreachable. It is not a general-purpose user admin and
 * should be deleted the day signup ships.
 *
 * ⚠️ IT DOES NOT EXTEND TenantAwareCommand, and that is deliberate rather than
 * forgotten. That base class refuses to report success when row-level security
 * has hidden a table it declares — a guard that cannot fire here, because every
 * write goes through the provisioning role, which holds BYPASSRLS. Declaring
 * tables it could never be blind to would read as coverage and be none.
 *
 * @package App\Console\Commands
 */
class CreateAccount extends Command
{
    /** @var string */
    protected $signature = 'piju:create-account
                            {email : The address they sign in with}
                            {--name= : Their display name}
                            {--password= : Read from a prompt when omitted}
                            {--inactive : Create the account switched off}';

    /** @var string */
    protected $description = 'Create an account that can sign in with a password';

    /**
     * @param TenantProvisioner $tenants
     * @return int
     */
    public function handle(TenantProvisioner $tenants): int
    {
        $email = trim((string) $this->argument('email'));

        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $this->error("Not an email address: {$email}");

            return self::FAILURE;
        }

        if (User::where('email', $email)->exists()) {
            $this->error("{$email} already has an account.");

            return self::FAILURE;
        }

        $password = (string) ($this->option('password') ?: $this->secret('Password'));

        // ⚠️ A LENGTH FLOOR AND NOTHING ELSE. This is the account that exists
        // before any of the product's own rules do, so it is the one worth not
        // letting somebody give a four-character password to in a hurry.
        if (strlen($password) < 12) {
            $this->error('That password is shorter than 12 characters.');

            return self::FAILURE;
        }

        $name = (string) ($this->option('name') ?: strtok($email, '@'));

        $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => $name,
            'full_name' => $name,
            'email' => $email,
            'password_hash' => Hash::make($password),
            'is_active' => !$this->option('inactive'),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Every person gets a personal tenant. A nullable tenant anywhere else
        // would put a hole in every policy.
        $tenantId = $tenants->personalTenantFor($userId, $name);

        $this->info("Created user {$userId} ({$email}) with personal workspace {$tenantId}.");

        return self::SUCCESS;
    }
}

<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens;

    /**
     * ⚠️ ADDED FOR THE PASSWORD RESET EMAIL, and it is the only thing that
     * notifies a user here. `Illuminate\Foundation\Auth\User` brings
     * CanResetPassword but NOT Notifiable, so `sendPasswordResetNotification()`
     * — which the framework's own trait defines as `$this->notify(...)` — is a
     * call to a method that does not exist. It fails at the moment somebody
     * asks for a reset link and nowhere earlier.
     *
     * The mail channel needs no `notifications` table; only database
     * notifications would, and nothing here uses them.
     */
    use Notifiable;

    protected $table = 'users';

    protected $fillable = [
        'username',
        'email',
        'full_name',
        'password_hash',
        'is_superadmin',
        'is_active',
        'language_preference',
    ];

    // ⚠️ `remember_token` AND `password` NEVER SHIPPED IN A PROP UNTIL NOW,
    // and both are still real columns on `users`
    // (`0001_01_01_000000_create_users_table.php:19-20`) that this model's
    // own `$fillable`/`$casts` never mention — the settings dialog's move to
    // Inertia and to a JSON branch is what first hands a whole `User` row to
    // `Inertia::render()`/`response()->json()` rather than a Blade view that
    // only ever printed named properties. Braces as well as belt: no `show()`
    // should be passing `$user` whole in the first place (see
    // dev-docs/2026-09-05-react-settings-dialog.md §3.4), and this is what
    // stops it leaking into `<script data-page>` — and so into
    // `history.state` — if one ever does.
    protected $hidden = [
        'password_hash',
        'remember_token',
        'password',
    ];

    protected $casts = [
        'is_superadmin' => 'boolean',
        'is_active'     => 'boolean',
        'last_login_at' => 'datetime',
        'created_at'    => 'datetime',
        'updated_at'    => 'datetime',
    ];

    /**
     * Send the reset link through this application's own notification.
     *
     * ⚠️ OVERRIDDEN SO THE LINK POINTS AT THE SIGN-IN HOST. The framework's
     * default builds it from APP_URL, which under the two-host split is the
     * application host — see App\Notifications\ResetPassword.
     *
     * @param string $token
     * @return void
     */
    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new \App\Notifications\ResetPassword($token));
    }

    /**
     * The password column is `password_hash`, not Laravel's default `password`.
     */
    public function getAuthPassword()
    {
        return $this->password_hash;
    }

    public function getAuthPasswordName()
    {
        return 'password_hash';
    }

    /**
     * Whether this person may do the thing named.
     *
     * ⚠️ SUPERADMIN IS PLATFORM STAFF AND IS THE ONLY KEY LEFT. The permission
     * table and the `permissionsList()` relation are gone with the module
     * grants they described. Sentient OS asked "does this admin hold
     * module_tasks_edit" because Tasks was one module of twenty; PiJu IS the
     * module, so the question is membership of the workspace and of the
     * space, and {@see \App\Services\TaskAccessService} answers both.
     *
     * The relation pointed at App\Models\AdminPermission, a class this
     * application has never had. It never failed here because nothing outside
     * AdminAuthService called it — and there the guard was `catch (\Exception)`,
     * which a missing class does not raise.
     *
     * @param string $permission
     * @return bool
     */
    public function hasPermission($permission)
    {
        return (bool) $this->is_superadmin;
    }

    // ⚠️ createdAgreements() and updatedAgreements() are gone with
    // App\Models\Agreement, which belongs to a Sentient OS module and was never
    // part of this extraction.
}

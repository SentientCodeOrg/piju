<?php

namespace App\Services\Admin;

use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Auth;
use App\Support\Database;
use Illuminate\Support\Facades\Session;

/**
 * User Authentication Service
 *
 * Handles admin authentication context, permissions, and session management.
 * This service provides the modern Laravel implementation of the auth functions
 * previously defined in admin/auth.php.
 */
class AdminAuthService
{
    /**
     * Cached admin context to avoid repeated logic
     */
    private static ?array $cachedAdmin = null;

    /**
     * Get the current admin context.
     * Uses the Laravel `admin` guard to retrieve the authenticated user and
     * refreshes supplementary session keys still consumed by legacy code paths.
     *
     * @return array|null Current admin data or null if not authenticated.
     */
    public function getCurrentAdminContext(): ?array
    {
        if (self::$cachedAdmin !== null) {
            return self::$cachedAdmin;
        }

        if (!Auth::check()) {
            return null;
        }

        return $this->prepareContextFromUser(Auth::user());
    }

    /**
     * Build the admin context array from an authenticated user and refresh
     * the supplementary session cache used by legacy code paths.
     */
    private function prepareContextFromUser($user): array
    {
        // Load permissions (assuming simple array for now, or use relation)
        $isSuperadmin = (bool) $user->is_superadmin;
        $permissions = [];

        // ⚠️ THERE IS NO PERMISSION TABLE HERE, so a non-superadmin holds no
        // permission KEYS — which is not a loss of granularity, it is where the
        // granularity moved. Sentient OS asked "does this admin hold
        // module_tasks_edit" because Tasks was one module of twenty. PiJu is
        // the module, so the questions are membership of the workspace and
        // membership of the space, and TaskAccessService answers both.
        //
        // ⚠️ AND THE try/catch THAT USED TO STAND HERE COULD NOT HAVE SAVED IT.
        // It called $user->permissionsList(), a relation to App\Models\
        // AdminPermission — a class this application does not have — and caught
        // \Exception. A missing class raises an Error, which does not extend
        // Exception, so the guard written to make this survivable would not have
        // fired: the first non-superadmin to reach it took a fatal.

        // Refresh supplementary session cache. Only admin_full_name is still
        // read by legacy code paths; admin_permissions / admin_permissions_synced_at
        // were removed because nothing reads them — every permission check goes
        // through getCurrentAdminContext, which reloads from admin_permissions
        // each request.
        Session::put('admin_full_name', $user->full_name);

        self::$cachedAdmin = [
            'id' => (int) $user->id,
            'username' => $user->username,
            'full_name' => $user->full_name,
            'is_superadmin' => $isSuperadmin,
            'permissions' => $permissions,
        ];

        return self::$cachedAdmin;
    }

    /**
     * Check if the current user is authenticated as an admin.
     *
     * @return bool True if authenticated, false otherwise.
     */
    public function isAuthenticated(): bool
    {
        return Auth::check();
    }

    /**
     * Check if the current admin has a specific permission.
     *
     * @param string $permission The permission key to check.
     * @return bool
     */
    public function hasPermission(string $permission): bool
    {
        $context = $this->getCurrentAdminContext();
        if (!$context) {
            return false;
        }

        if ($context['is_superadmin']) {
            return true;
        }

        return in_array($permission, $context['permissions'], true);
    }

    /**
     * Check if the current admin is a superadmin.
     */
    public function isSuperadmin(): bool
    {
        $context = $this->getCurrentAdminContext();
        return $context && $context['is_superadmin'];
    }

    /**
     * Get the current admin ID.
     */
    public function getAdminId(): ?int
    {
        return Auth::id();
    }

    /**
     * Get the current admin username.
     */
    public function getAdminUsername(): ?string
    {
        return Auth::user()?->username;
    }

    /**
     * Get the current admin full name.
     */
    public function getAdminFullName(): ?string
    {
        return Auth::user()?->full_name;
    }

    /**
     * Get all permissions for the current admin.
     */
    public function getPermissions(): array
    {
        $context = $this->getCurrentAdminContext();
        return $context['permissions'] ?? [];
    }

    /**
     * Require admin login.
     */
    public function requireLogin(): void
    {
        if (!$this->isAuthenticated()) {
            $this->redirectToLogin();
        }

        // ⚠️ MIGRATIONS DO NOT RUN FROM A LOGIN HERE, and the line that used to
        // do it is gone rather than ported. Upstream this was an installer
        // convenience: a shared-hosting instance with no deploy step, where
        // somebody signing in was the only reliable moment to notice the
        // version had moved. PiJu deploys, and `artisan migrate` belongs to
        // that.
        //
        // It could not have worked anyway. The version marker it compared
        // against lives in `settings`, which is tenant-scoped — unique on
        // (tenant_id, setting_key) — so the marker would be written per
        // workspace for a fact about the SCHEMA, and the first admin of each
        // new tenant would find it absent and set the whole database migrating
        // from inside a web request.
    }

    /**
     * Require a specific permission.
     */
    public function requirePermission(string $permission): void
    {
        $this->requireLogin();

        if (!$this->hasPermission($permission)) {
            Session::put('error_message', "Access denied. Insufficient permissions to access this section ('" . htmlspecialchars($permission) . "')");
            header('Location: /admin/');
            exit;
        }
    }

    /**
     * Clear the authentication session.
     */
    public function clearAuthSession(): void
    {
        Auth::logout();

        // Clear legacy keys
        $keys = [
            'user_id',
            'admin_permissions',
            'is_superadmin',
            'admin_username',
            'admin_full_name',
            'temp_admin_id',
            'temp_admin_username',
            'temp_admin_full_name',
            'temp_admin_is_superadmin',
            'temp_admin_permissions',
            'temp_admin_email',
            '2fa_pending',
            'csrf_token_login',
            'csrf_token_2fa',
        ];
        Session::forget($keys);

        self::$cachedAdmin = null;
    }

    /**
     * Clear the cached admin context.
     */
    public static function clearCache(): void
    {
        self::$cachedAdmin = null;
    }

    /**
     * Send an unauthenticated caller to the login.
     *
     * Emits the header directly and exits because the legacy callers of
     * requireLogin() / requirePermission() are void functions with nowhere to
     * return a response to.
     *
     * The target comes from guestLoginRedirectUrl(), never a literal '/login':
     * under an obfuscated ADMIN_LOGIN_PATH that path does not exist, so the
     * literal sent staff to a hard 404 with no way back — and it bypassed the
     * marker gate that decides who may learn where the login lives.
     */
    private function redirectToLogin(): void
    {
        header('Location: ' . guestLoginRedirectUrl(request()));
        exit;
    }

    // --- Logging methods remain same (Database direct access) ---

    /**
     * Log a login attempt.
     */
    public function logLoginAttempt(?int $adminId, string $username, bool $success, bool $blocked = false): void
    {
        try {
            $pdo = Database::getConnection();
            $sql = "INSERT INTO security_login_attempts
                    (user_id, username, ip_address, user_agent, success, blocked, attempted_at)
                    VALUES (?, ?, ?, ?, ?, ?, NOW())";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([
                $adminId,
                $username,
                // Real client IP via trusted proxies; REMOTE_ADDR was the Traefik
                // hop, so every login attempt logged the same internal address —
                // blinding the security audit trail and any IP-based blocking.
                request()?->ip(),
                $_SERVER['HTTP_USER_AGENT'] ?? null,
                $success ? 1 : 0,
                $blocked ? 1 : 0,
            ]);
        } catch (\Exception $e) {
            Log::warning('AdminAuthService: failed to log login attempt', ['error' => $e->getMessage()]);
        }
    }

    /**
     * Get login history for an admin.
     */
    public function getLoginHistory(int $adminId, int $limit = 50): array
    {
        try {
            $pdo = Database::getConnection();
            $sql = "SELECT attempted_at, ip_address, user_agent, success, blocked
                    FROM security_login_attempts
                    WHERE user_id = ?
                    ORDER BY attempted_at DESC
                    LIMIT ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$adminId, $limit]);
            return $stmt->fetchAll(\PDO::FETCH_ASSOC);
        } catch (\Exception $e) {
            return [];
        }
    }

    /**
     * Clear login history.
     */
    public function clearLoginHistory(int $adminId): int
    {
        try {
            $pdo = Database::getConnection();
            $sql = "DELETE FROM security_login_attempts WHERE user_id = ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$adminId]);
            return $stmt->rowCount();
        } catch (\Exception $e) {
            return 0;
        }
    }

    /**
     * Get blocked login attempts.
     */
    public function getBlockedAttempts(int $limit = 200): array
    {
        try {
            $pdo = Database::getConnection();
            $sql = "SELECT id, username, ip_address, user_agent, attempted_at
                    FROM security_login_attempts
                    WHERE blocked = 1
                    ORDER BY id DESC
                    LIMIT ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$limit]);
            return $stmt->fetchAll(\PDO::FETCH_ASSOC);
        } catch (\Exception $e) {
            return [];
        }
    }

    /**
     * Get successful logins.
     */
    public function getSuccessfulLogins(int $limit = 200): array
    {
        try {
            $pdo = Database::getConnection();
            $sql = "SELECT sla.id, sla.username, sla.ip_address, sla.user_agent, sla.attempted_at, sla.user_id,
                           a.full_name AS admin_name
                    FROM security_login_attempts sla
                    LEFT JOIN admins a ON a.id = sla.user_id
                    WHERE sla.success = 1
                    ORDER BY sla.id DESC
                    LIMIT ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$limit]);
            return $stmt->fetchAll(\PDO::FETCH_ASSOC);
        } catch (\Exception $e) {
            return [];
        }
    }

    /**
     * Get account lockouts.
     */
    public function getLockouts(int $limit = 100): array
    {
        try {
            $pdo = Database::getConnection();
            $sql = "SELECT id, username, ip_address, attempts_count, blocked_from, blocked_until, reason, created_at
                    FROM security_lockouts
                    ORDER BY id DESC
                    LIMIT ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$limit]);
            return $stmt->fetchAll(\PDO::FETCH_ASSOC);
        } catch (\Exception $e) {
            return [];
        }
    }
}

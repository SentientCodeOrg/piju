<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use PDO;

/**
 * The PDO the moved code reaches for directly, ten call sites deep in raw
 * queries. It is Laravel's own handle, so a transaction opened either way
 * nests on the same connection — and, importantly, carries the same
 * `app.tenant_ids` the middleware set.
 *
 * Replaces `SentientOS\Core\Database`, keeping the one method that was used.
 */
final class Database
{
    public static function getConnection(): PDO
    {
        return DB::connection()->getPdo();
    }
}

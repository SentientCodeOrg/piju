<?php

namespace App\Support;

use App\Contracts\HostClock;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;

/**
 * The reader's own clock. A product spanning workspaces spans time zones by
 * definition, so "today" is a question about a person, never about the server.
 *
 * ⚠️ THE FALLBACK IS `piju.timezone`, NOT `app.timezone`, and that distinction
 * is the whole of it. `app.timezone` is PHP's default zone and therefore the
 * zone Eloquent WRITES timestamps in; with no `timezone` on the `pgsql`
 * connection, Postgres reads those strings in its own (Etc/UTC), so the pair
 * agree only while `app.timezone` is UTC. Answering "whose day is it" from the
 * storage zone is what tied the two together, and it is why the only way to
 * correct a displayed hour looked like moving `app.timezone` — which would have
 * shifted every stamp written afterwards, silently.
 *
 * So: storage is UTC, reading has its own default, and a reader who fills in
 * `users.timezone` overrides both.
 */
final class Clock implements HostClock
{
    /** @var array<int,string> */
    private array $memo = [];

    public function timezoneFor(int $userId): DateTimeZone
    {
        $zone = $this->memo[$userId] ??= (string) (
            DB::table('users')->where('id', $userId)->value('timezone')
            ?: config('piju.timezone', 'UTC')
        );

        try {
            return new DateTimeZone($zone);
        } catch (\Throwable) {
            return new DateTimeZone('UTC');
        }
    }

    public function nowFor(int $userId): CarbonImmutable
    {
        return CarbonImmutable::now($this->timezoneFor($userId));
    }
}

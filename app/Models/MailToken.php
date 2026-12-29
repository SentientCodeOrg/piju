<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One admin's secret email-to-task address — the part between `+` and `@`.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. The token IS
 * the authorization: a message is routed to a backlog by this string and by
 * nothing else, so knowing somebody's email address buys an attacker nothing and
 * a leaked address is fixed by regenerating rather than by an incident.
 *
 * ⚠️ THE `token` COLUMN IS A SECRET AND IS NEVER LOGGED WHOLE. Every log line in
 * {@see \App\Services\Mail\TaskMailTokenService} and
 * {@see \App\Services\Mail\TasksInboundMailService} passes it through
 * `TaskMailTokenService::fingerprint()` first. It also never appears in a URL:
 * query strings reach access logs, referrers and browser history.
 *
 * ⚠️ ALWAYS THE OWNER'S OWN. Every read and write in the service is
 * `WHERE user_id = ?`, except the one that matches an inbound message — which
 * starts from the token, has no actor at all, and is the reason the token has to
 * be unguessable rather than merely private.
 *
 * ⚠️ `enabled` IS A PAUSE, NOT A DELETE. The proposal's kill switch turns the
 * address off without discarding it, so switching it back on restores the same
 * address rather than minting one people would have to re-copy.
 *
 * ⚠️ TIMESTAMPS ARE KEPT, unlike {@see WeekClose}. `updated_at` is when the
 * address was last regenerated, which is the one thing a reader wants to know
 * when they are wondering whether an old forward can still reach them.
 *
 * @property int $id
 * @property int $user_id
 * @property string $token
 * @property bool $enabled
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static MailToken|null find(mixed $id)
 *
 * @package App\Models
 */
class MailToken extends Model
{
    protected $table = 'mail_tokens';
    protected $guarded = ['id'];

    protected $casts = [
        'user_id' => 'integer',
        'enabled' => 'boolean',
    ];

    /**
     * Keep the secret out of anything that serialises a model by accident — a
     * `dd()`, a log context, a JSON response somebody adds later.
     *
     * ⚠️ IT IS NOT THE DEFENCE, only the last one. The service hands callers
     * plain arrays and decides for itself what may carry the token; this is what
     * catches the call site nobody wrote yet.
     *
     * @var array<int, string>
     */
    protected $hidden = ['token'];
}

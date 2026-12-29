<?php

namespace App\Services;

use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/**
 * What a superadmin did, and to whom.
 *
 * ⚠️ THE SECTION'S NINE DESTRUCTIVE VERBS LEFT NO TRACE UNTIL THIS EXISTED.
 * The migration that makes the table states the case; what belongs here is the
 * rule for using it.
 *
 * **Recorded: acts that changed something, and the reads that hand over
 * somebody's private document or (`mcp.read`) other people's account metadata.** A refusal is not an act — the address typed
 * one row out, the board that turned out to be reachable, the workspace whose
 * clock was already running — and a log that carried them would be mostly
 * near-misses, which is the shape a log stops being read in. The exception is
 * `waiver.proof`: nothing changes, but a superadmin has opened the evidence
 * file a charity uploaded about itself, and reading a person's document is
 * exactly what an audit log is for.
 *
 * **Written AFTER the act, and never inside its transaction.** Before would
 * record an act that may still fail. The one place that distinction has teeth
 * is an erasure, which AGENTS.md warns cannot be retried from the page once it
 * has begun — so {@see \App\Http\Controllers\SystemUsersController::destroy()}
 * records the failure too, with the exception's CLASS and not its message: the
 * log is the one place a secret lands by accident, and an exception message
 * carries bound query parameters.
 *
 * ⚠️ A FAILED AUDIT WRITE IS NOT SWALLOWED. The act has already happened by
 * then, so the request answering 500 is loud and wrong in the safe direction; a
 * `try {} catch {}` here would mean the log's own gaps are the thing nobody can
 * see. The table has no policies, no foreign keys and one NOT NULL column the
 * caller does not supply, so there is very little for the insert to fail on.
 *
 * ⚠️ NULL ACTOR MEANS THE CONSOLE, and it needs no special call: `Auth::id()`
 * is null in a command, which is the honest answer — `piju:erase-account` and
 * `piju:superadmin` are superadmin acts with no superadmin in them. What they
 * pass instead is `details.command`.
 *
 * @package App\Services
 */
final class SystemAudit
{
    public const TABLE = 'system_audit';

    public const USER = 'user';
    public const SPACE = 'space';
    public const WORKSPACE = 'workspace';

    /** Something the product owns rather than a row: the log file, the mailbox. */
    public const PRODUCT = 'product';

    public const USER_SUSPENDED = 'user.suspend';
    public const USER_RESTORED = 'user.restore';
    public const USER_ERASED = 'user.erase';
    public const SPACE_TRASHED = 'space.trash';
    public const WORKSPACE_SCHEDULED = 'workspace.schedule';
    public const WORKSPACE_CANCELLED = 'workspace.cancel';
    public const WAIVER_GRANTED = 'waiver.grant';
    public const WAIVER_REFUSED = 'waiver.refuse';
    public const WAIVER_PROOF_READ = 'waiver.proof';
    public const LOG_EMPTIED = 'log.purge';
    public const MAILBOX_SAVED = 'mailbox.save';
    public const BUG_ARCHIVED = 'bug.archive';
    public const BUG_DELETED = 'bug.delete';

    /**
     * ⚠️ RETRYING IS NOT THE SAFE HALF OF THIS PAIR. It runs a side-effecting
     * operation a second time — a notification sent twice, mail delivered
     * twice — and the job failed the first time for a reason nobody has
     * necessarily read.
     */
    public const JOB_RETRIED = 'job.retry';

    /** And forgetting one throws away the only record it was ever attempted. */
    public const JOB_FORGOTTEN = 'job.forget';
    /**
     * The three acts that give an account back to the person locked out of it.
     *
     * ⚠️ RECORDED THOUGH THEY DESTROY ALMOST NOTHING, which is the opposite of
     * the rule the rest of this list follows. What they destroy is the PROOF
     * that the person signing in next is the person who owns the account: a
     * cleared second factor and a cleared passkey list turn a support ticket
     * into an unguarded door, and the only thing standing between that and an
     * attacker with a convincing story is a superadmin's judgement. The entry
     * is what makes the judgement reviewable afterwards.
     */
    public const USER_TWO_FACTOR_CLEARED = 'user.2fa_reset';
    public const USER_PASSKEYS_CLEARED = 'user.passkeys_clear';

    /**
     * ⚠️ AND THIS ONE IS THE SAFE MEMBER OF THE THREE, kept beside them because
     * it is pressed in the same minute for the same reason. Ending every
     * session costs the owner a sign-in and costs an intruder everything; it
     * removes no proof of anything.
     */
    public const USER_SESSIONS_REVOKED = 'user.sessions_revoke';

    /**
     * ⚠️ THE ONE ACT ON THAT PAGE WHOSE WHOLE EFFECT IS A LETTER, and recorded
     * for the same reason as the three above rather than for what it changes:
     * nothing about the account moves until somebody opens the link, and what
     * opens it is a one-use token posted to an address a superadmin chose to
     * send to. If that address was wrong — a support ticket answered against
     * the wrong row — the entry is the only place the mistake is written down.
     *
     * ⚠️ THE TOKEN IS NEVER A DETAIL HERE, and the link that carries it is not
     * either. Both are a bearer credential for the account, this table is
     * purged by nothing, and `/system/audit` is a screen: the entry says a
     * link was sent and how long it lasts, which is what a later reader needs
     * to know and all they may have.
     */
    public const USER_PASSWORD_RESET_SENT = 'user.password_reset';

    public const SUPERADMIN_GRANTED = 'superadmin.grant';
    public const SUPERADMIN_REVOKED = 'superadmin.revoke';

    /**
     * A read through the MCP system tools — one row per call, details are the
     * tool, the token id and the validated arguments, never a result.
     */
    public const MCP_READ = 'mcp.read';

    /** A superadmin minted a system-access (`mcp:admin`) token for themselves; details: token id, expiry. */
    public const TOKEN_ADMIN_MINTED = 'token.admin_minted';

    /** `piju:editor` changed the editor engine or live editing; details: `before`, `after`. */
    public const EDITOR_SWITCHED = 'editor.switch';

    /**
     * Every action the product writes, in the order the filter offers them —
     * people, then boards, then workspaces, then the product itself.
     *
     * ⚠️ THE LIST IS WHAT THE FILTER OFFERS, NOT WHAT THE TABLE HOLDS. Asking
     * the table `SELECT DISTINCT action` would build a filter that cannot name
     * an act nobody has done yet, so the day the first account is erased is the
     * day "erased" becomes selectable — and a filter that grows as things go
     * wrong is one nobody can use to check whether anything has.
     *
     * @var string[]
     */
    public const ACTIONS = [
        self::USER_SUSPENDED,
        self::USER_RESTORED,
        self::USER_ERASED,
        self::USER_TWO_FACTOR_CLEARED,
        self::USER_PASSKEYS_CLEARED,
        self::USER_SESSIONS_REVOKED,
        self::USER_PASSWORD_RESET_SENT,
        self::SUPERADMIN_GRANTED,
        self::SUPERADMIN_REVOKED,
        self::SPACE_TRASHED,
        self::WORKSPACE_SCHEDULED,
        self::WORKSPACE_CANCELLED,
        self::WAIVER_GRANTED,
        self::WAIVER_REFUSED,
        self::WAIVER_PROOF_READ,
        self::JOB_RETRIED,
        self::JOB_FORGOTTEN,
        self::LOG_EMPTIED,
        self::MAILBOX_SAVED,
        self::BUG_ARCHIVED,
        self::BUG_DELETED,
        self::MCP_READ,
        self::TOKEN_ADMIN_MINTED,
        self::EDITOR_SWITCHED,
    ];

    /**
     * How many entries one page of the log carries.
     *
     * ⚠️ A KEYSET WALK, WHERE EVERY OTHER LIST HERE PAGES BY OFFSET, and the
     * difference is the difference between a record and a view. This table is
     * the record: an entry written between two page loads must neither be
     * skipped nor repeated, and `id` is unique and monotonic, so a walk by id
     * is both possible and required. The lists {@see \App\Services\System\Pager}
     * serves are the current state of something, ordered by names and totals
     * that are neither — an offset says in one number what a keyset there would
     * need the whole sort tuple in the URL to say.
     *
     * ⚠️ AND A HUNDRED, WHERE THEY CARRY FIFTY. This is read in one sitting
     * when somebody is trying to work out what happened; those are scanned for
     * one row. {@see page()}.
     */
    public const PER_PAGE = 100;

    /**
     * Record an act done to a person.
     *
     * @param string $action One of the constants above.
     * @param int $userId
     * @param string|null $label What they were called — an address, usually.
     * @param array<string, mixed> $details
     * @return void
     */
    public function user(string $action, int $userId, ?string $label = null, array $details = []): void
    {
        $this->write($action, self::USER, null, $userId, $label, $details);
    }

    /**
     * Record an act done to a board.
     *
     * @param string $action
     * @param int $spaceId
     * @param string|null $label
     * @param array<string, mixed> $details
     * @return void
     */
    public function space(string $action, int $spaceId, ?string $label = null, array $details = []): void
    {
        $this->write($action, self::SPACE, $spaceId, null, $label, $details);
    }

    /**
     * Record an act done to a workspace.
     *
     * @param string $action
     * @param int $tenantId
     * @param string|null $label
     * @param array<string, mixed> $details
     * @return void
     */
    public function workspace(string $action, int $tenantId, ?string $label = null, array $details = []): void
    {
        $this->write($action, self::WORKSPACE, $tenantId, null, $label, $details);
    }

    /**
     * Record an act on the product itself — the log file, the mailbox — which
     * names no row.
     *
     * @param string $action
     * @param string|null $label
     * @param array<string, mixed> $details
     * @return void
     */
    public function product(string $action, ?string $label = null, array $details = []): void
    {
        $this->write($action, self::PRODUCT, null, null, $label, $details);
    }

    /**
     * One page of the log, newest first.
     *
     * ⚠️ READ OVER `pgsql_reporting`, WHICH CANNOT WRITE. The table has no
     * policies, so the application connection would answer this perfectly well
     * — the reporting role is asked because a page that renders the audit and
     * holds a connection able to edit it is one refactor away from doing so.
     * The guarantee is free here and worth having on this table above all.
     *
     * ⚠️ WALKED BY ID, NOT BY OFFSET. `id` is an identity column, so it is
     * monotonic and a keyset walk cannot skip or repeat an entry when one is
     * written between two page loads — which on a log read during an incident
     * is the moment it would happen.
     *
     * @param string|null $action Filter to one action, or null for all.
     * @param int|null $before Ids below this one — the previous page's last.
     * @return array{entries: array<int, array<string, mixed>>, older: int|null}
     */
    public function page(?string $action = null, ?int $before = null): array
    {
        $query = DB::connection(Reporting::CONNECTION)
            ->table(self::TABLE)
            ->orderByDesc('id')
            // One more than the page, to learn whether there is an older one
            // without counting a table that only grows.
            ->limit(self::PER_PAGE + 1);

        if ($action !== null && in_array($action, self::ACTIONS, true)) {
            $query->where('action', $action);
        }

        if ($before !== null && $before > 0) {
            $query->where('id', '<', $before);
        }

        $rows = $query->get();

        $older = $rows->count() > self::PER_PAGE
            ? (int) $rows[self::PER_PAGE - 1]->id
            : null;

        $entries = $rows
            ->take(self::PER_PAGE)
            ->map(static fn (object $row): array => [
                'id' => (int) $row->id,
                'action' => (string) $row->action,
                'actor_id' => $row->actor_user_id === null ? null : (int) $row->actor_user_id,
                'actor' => $row->actor_email === null ? null : (string) $row->actor_email,
                'subject_type' => (string) $row->subject_type,
                'subject_id' => $row->subject_id === null ? null : (int) $row->subject_id,
                'subject_user_id' => $row->subject_user_id === null ? null : (int) $row->subject_user_id,
                'subject_label' => $row->subject_label === null ? null : (string) $row->subject_label,
                'details' => self::decode($row->details),
                'ip' => $row->ip_address === null ? null : (string) $row->ip_address,
                'at' => $row->created_at,
            ])
            ->values()
            ->all();

        return ['entries' => $entries, 'older' => $older];
    }

    /**
     * The insert.
     *
     * @param string $action
     * @param string $subjectType
     * @param int|null $subjectId
     * @param int|null $subjectUserId
     * @param string|null $label
     * @param array<string, mixed> $details
     * @return void
     */
    private function write(
        string $action,
        string $subjectType,
        ?int $subjectId,
        ?int $subjectUserId,
        ?string $label,
        array $details
    ): void {
        $actor = Auth::id();

        DB::table(self::TABLE)->insert([
            'action' => $action,
            'actor_user_id' => $actor === null ? null : (int) $actor,
            // ⚠️ COPIED, NOT JOINED. A superadmin erased later would otherwise
            // take the name off every act they ever did.
            'actor_email' => $actor === null ? null : self::addressOf((int) $actor),
            'subject_type' => $subjectType,
            'subject_id' => $subjectId,
            'subject_user_id' => $subjectUserId,
            // The column is 255 and a board's name is too, so a label built by
            // hand from two of them could overflow it and take the audit write
            // — and with it the whole request — down after the act had already
            // happened.
            'subject_label' => $label === null ? null : mb_substr($label, 0, 255),
            // ⚠️ `JSON_INVALID_UTF8_SUBSTITUTE`, AND A FALLBACK IF IT STILL
            // FAILS. Half of what reaches `details` is text somebody typed — a
            // waiver refusal note, a log file's name — and one stray byte makes
            // `json_encode` return `false`, which the builder binds as an empty
            // string into a `jsonb` column: `invalid input syntax for type
            // json`, raised AFTER the irreversible act, on a write this class
            // deliberately does not swallow.
            'details' => self::encode($details),
            'ip_address' => self::ip(),
            'created_at' => now(),
        ]);
    }

    /**
     * `details` as jsonb, never as `false`.
     *
     * @param array<string, mixed> $details
     * @return string
     */
    private static function encode(array $details): string
    {
        $json = json_encode(
            $details === [] ? new \stdClass() : $details,
            JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_PARTIAL_OUTPUT_ON_ERROR
        );

        // An entry with no details is worth far more than no entry at all.
        return is_string($json) ? $json : '{}';
    }

    /**
     * The actor's address, read past every policy.
     *
     * @param int $userId
     * @return string|null
     */
    private static function addressOf(int $userId): ?string
    {
        $email = DB::connection(Reporting::CONNECTION)
            ->table('users')->where('id', $userId)->value('email');

        return is_string($email) && $email !== '' ? $email : null;
    }

    /**
     * Where the act came from, or null in a command.
     *
     * @return string|null
     */
    private static function ip(): ?string
    {
        $ip = request()?->ip();

        return is_string($ip) && $ip !== '' ? mb_substr($ip, 0, 45) : null;
    }

    /**
     * `details` as an array, whatever the driver handed back.
     *
     * @param mixed $value
     * @return array<string, mixed>
     */
    private static function decode(mixed $value): array
    {
        if (is_array($value)) {
            return $value;
        }

        if (!is_string($value) || $value === '') {
            return [];
        }

        $decoded = json_decode($value, true);

        return is_array($decoded) ? $decoded : [];
    }
}

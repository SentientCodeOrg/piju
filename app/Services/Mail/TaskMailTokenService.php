<?php

namespace App\Services\Mail;

use App\Models\MailToken;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * The secret between `+` and `@` — issued, rotated, paused, and matched.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E1.
 * This class owns one table and one question: which admin, if any, is a message
 * addressed to. Everything else about email-to-task lives in
 * {@see TasksInboundMailService}.
 *
 * ⚠️ THE TOKEN IS THE AUTHORIZATION, so its only real property is that it cannot
 * be guessed. {@see LENGTH} characters from {@see ALPHABET} is about 119 bits,
 * drawn from `random_int()` — the CSPRNG, never `mt_rand()`, never `uniqid()`.
 *
 * ⚠️ ISSUED LAZILY, ON FIRST READ. Minting one for every admin the day this
 * deploys would put a live inbound address on accounts nobody intends to use it
 * from — the same argument {@see \App\Services\TaskSpaceService::personalFor()}
 * makes for the personal space it hangs beside.
 *
 * ⚠️ NEVER LOGGED WHOLE. Every log line in this class and in
 * {@see TasksInboundMailService} passes the value through {@see fingerprint()}
 * first, which is four characters and an ellipsis: enough to tell two tokens
 * apart in a support conversation, not enough to use one. `laravel.log` is
 * readable by anything that can read the container's filesystem, and a token in
 * it is a standing grant to write into somebody's backlog.
 *
 * ⚠️ AND NEVER IN A URL. Nothing here builds one, and E2 must not: a query
 * string reaches the access log, the `Referer` of every outbound link on the
 * page, and the reader's own browser history.
 *
 * ⚠️ THE ALPHABET IS LOWER-CASE ON PURPOSE, AND IT IS NOT ABOUT AESTHETICS.
 * {@see \App\Services\Mail\Inbound\ImapInboundSource::toDto()} lower-cases every
 * recipient address it collects, so a token containing a capital could never be
 * matched from a `To:` header at all — it would only ever be found in a
 * `Delivered-To:`, and would look like an intermittent failure. Matching stays
 * byte-exact (the column is `utf8mb4_bin`); the alphabet is what makes byte-exact
 * matching reachable.
 *
 * ⚠️ AND IT DROPS `i l o 0 1`. A secret address is read off a settings screen and
 * typed into a phone's mail client at least once. Losing five characters costs
 * about four bits out of a hundred and nineteen.
 *
 * ⚠️ READS ARE YOUNG-TABLE GUARDED AND WRITES ARE NOT — the product's rule, and
 * `use Throwable` at the top of this file is what makes the guards fire: a bare
 * `catch (Throwable)` inside a namespace catches `App\Services\Mail\Throwable`,
 * which is nothing and has shipped in this product before. A deploy checks out
 * code before it migrates, so in that window the poller matches nobody and skips
 * quietly rather than dying every minute. A WRITE that swallowed its own failure
 * would show the reader an address that routes to nothing.
 *
 * @package App\Services\Mail
 */
class TaskMailTokenService
{
    /**
     * Characters a token is drawn from — 31 of them.
     *
     * Lower-case and digits, less `i`, `l`, `o`, `0` and `1`. See the class
     * header for both halves of that decision.
     */
    public const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

    /**
     * How many characters a token is.
     *
     * ⚠️ TWENTY-FOUR, WHICH IS 31^24 ≈ 2^119. The proposal asks for at least 20;
     * the extra four are free — the token is copied, never typed from memory —
     * and they put the address beyond any online guessing budget. The column
     * holds 64, so this can grow without a migration.
     */
    public const LENGTH = 24;

    /**
     * How many times a colliding token is redrawn before the write gives up.
     *
     * At 2^119 a collision is not a thing that happens; this exists so that if
     * it somehow does, the caller sees an exception rather than a
     * `UNIQUE` violation dressed as a 500 with no explanation.
     */
    public const COLLISION_RETRIES = 5;

    /**
     * How much of a token may appear in a log line.
     */
    public const FINGERPRINT_CHARS = 4;

    /**
     * This admin's address, minting one the first time they ask.
     *
     * ⚠️ A WRITE, so it carries no young-table guard. E2's settings screen is
     * where the address is first shown, and a screen that quietly rendered
     * nothing on an instance whose migration had not landed would be a screen
     * offering an address that cannot work.
     *
     * ⚠️ THE UNIQUE ON `user_id` IS WHAT MAKES THE RACE SAFE. Two tabs opening
     * the settings screen together both find no row; the loser's insert is
     * refused and it re-reads the winner's, exactly as
     * {@see \App\Services\TaskSpaceService::personalFor()} does.
     *
     * ⚠️ AND IT REFUSES `0` AND EVERYTHING BELOW IT. `0` is the sentinel
     * {@see \App\Models\MailMessage} uses for "the token matched nobody", so
     * a token row owned by admin 0 would be a live secret address whose mail
     * routes to a person who does not exist — and whose ledger rows are
     * indistinguishable from every unmatched stranger's. Nothing can reach this
     * today ({@see \App\Http\Controllers\MailSettingsController} passes the
     * session's own id, which is never 0), and that is exactly when a sentinel
     * is cheapest to make unmintable.
     *
     * @param int $adminId
     * @return array{user_id: int, token: string, enabled: bool, updated_at: string|null}
     * @throws QueryException When the write failed — the young table included,
     *         which must travel rather than be swallowed.
     * @throws RuntimeException When {@see COLLISION_RETRIES} draws all collided,
     *         or when $adminId is not a real admin id.
     */
    public function issue(int $adminId): array
    {
        if ($adminId <= 0) {
            throw new RuntimeException('Refusing to issue an email-to-task address to admin id ' . $adminId . '.');
        }

        $existing = $this->row($adminId);

        if ($existing !== null) {
            return $this->facts($existing);
        }

        try {
            $row = $this->insert($adminId);
        } catch (QueryException $e) {
            // ⚠️ THE UNIQUE DOING ITS JOB — IF IT REALLY IS. Anything else — a
            // column that has not landed, a deadlock, a connection that dropped
            // — is a genuine failure and must travel;
            // {@see \App\Services\TaskWeekCloseService::close()} settles
            // this the same way. The re-read is what tells the two apart.
            $winner = $this->row($adminId);

            if ($winner === null) {
                throw $e;
            }

            return $this->facts($winner);
        }

        Log::info('Tasks email-to-task: address issued', [
            'user_id' => $adminId,
            'token' => self::fingerprint((string) $row->token),
        ]);

        return $this->facts($row);
    }

    /**
     * Replace this admin's token with a new one.
     *
     * ⚠️ THE OLD ADDRESS DIES THE INSTANT THIS COMMITS. That is the point: it is
     * what a reader does when they have forwarded their address into a thread
     * with strangers on it. Anything already sitting unread in the mailbox
     * addressed to the old token is skipped as `unmatched` on the next poll —
     * which is the honest outcome, because "revoke this, except for mail already
     * in flight" is not a thing the reader asked for.
     *
     * ⚠️ IT DOES NOT RE-ENABLE A PAUSED ADDRESS. Rotating and un-pausing are two
     * decisions, and folding them together would turn "give me a new address"
     * into "and start accepting mail again" for somebody who had deliberately
     * stopped.
     *
     * ⚠️ AND IT ISSUES ONE when the admin has none, rather than refusing. From
     * where the reader stands there is a button that says the address changes,
     * and it changed.
     *
     * @param int $adminId
     * @return array{user_id: int, token: string, enabled: bool, updated_at: string|null}
     * @throws QueryException
     * @throws RuntimeException When every draw collided.
     */
    public function regenerate(int $adminId): array
    {
        $row = $this->row($adminId);

        if ($row === null) {
            return $this->issue($adminId);
        }

        $previous = (string) $row->token;

        for ($attempt = 0; $attempt < self::COLLISION_RETRIES; $attempt++) {
            $row->setAttribute('token', self::mint());

            try {
                $row->save();
            } catch (QueryException $e) {
                if ($attempt === self::COLLISION_RETRIES - 1) {
                    throw $e;
                }
                continue;
            }

            Log::info('Tasks email-to-task: address regenerated', [
                'user_id' => $adminId,
                'was' => self::fingerprint($previous),
                'now' => self::fingerprint((string) $row->token),
            ]);

            return $this->facts($row);
        }

        throw new RuntimeException('Could not mint a unique email-to-task token.');
    }

    /**
     * Pause or resume this admin's address.
     *
     * ⚠️ NULL RATHER THAN AN EXCEPTION WHEN THERE IS NO ROW. An admin who has
     * never opened the settings screen has no address to pause, and the honest
     * answer to "switch off the thing I do not have" is that there is nothing
     * there — the controller turns it into the family's 404. It deliberately
     * does NOT mint one: issuing an address in order to disable it would put a
     * row on an account that never asked for one.
     *
     * ⚠️ A SWITCH THAT DOES NOT CHANGE IS NOT WRITTEN, so `updated_at` keeps
     * meaning "when this address last changed" rather than "when the screen was
     * last saved".
     *
     * @param int $adminId
     * @param bool $enabled
     * @return array{user_id: int, token: string, enabled: bool, updated_at: string|null}|null
     * @throws QueryException
     */
    public function setEnabled(int $adminId, bool $enabled): ?array
    {
        $row = $this->row($adminId);

        if ($row === null) {
            return null;
        }

        if ((bool) $row->enabled !== $enabled) {
            $row->setAttribute('enabled', $enabled);
            $row->save();

            Log::info('Tasks email-to-task: address ' . ($enabled ? 'resumed' : 'paused'), [
                'user_id' => $adminId,
                'token' => self::fingerprint((string) $row->token),
            ]);
        }

        return $this->facts($row);
    }

    /**
     * What this admin's address is, without minting one.
     *
     * ⚠️ GUARDED, unlike {@see issue()}. This is the read a page draws furniture
     * from, and a young table means "there is no address yet", which is exactly
     * what null says.
     *
     * @param int $adminId
     * @return array{user_id: int, token: string, enabled: bool, updated_at: string|null}|null
     */
    public function existingFor(int $adminId): ?array
    {
        try {
            $row = $this->row($adminId);

            return $row === null ? null : $this->facts($row);
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * Whose backlog a token belongs to.
     *
     * ⚠️ THE ONE READ WITH NO ACTOR, and the whole security boundary of this
     * feature. It starts from a string a stranger controls, so:
     *
     *  - the comparison is byte-exact. The column is `utf8mb4_bin` precisely so
     *    that MySQL cannot decide `ABC` and `abc` are the same value while the
     *    SQLite the suite runs on decides they are not;
     *  - a token of the wrong shape never reaches the database at all. Length
     *    and alphabet are checked here, which also means a `%` or a `_`
     *    somebody hoped would behave like a wildcard is refused before it is
     *    bound to anything;
     *  - `enabled` is honoured. The kill switch is only a kill switch if the
     *    matcher respects it, and the row deliberately stays so the address can
     *    come back.
     *
     * ⚠️ GUARDED. On an instance whose migration has not landed this answers
     * null, so the poller skips every message as unmatched rather than throwing
     * once a minute for the length of a deploy.
     *
     * @param string $token As it appeared between `+` and `@`, case preserved.
     * @return int|null The admin id, or null for no match, a paused address, a
     *         token of the wrong shape, or a table that is not there yet.
     */
    public function matchToken(string $token): ?int
    {
        if (!self::looksLikeToken($token)) {
            return null;
        }

        try {
            // access-checked: there is no actor here by construction — the
            // token IS the credential, and `enabled` is the kill switch.
            $row = MailToken::query()
                ->where('token', $token)
                ->where('enabled', true)
                ->first();

            return $row === null ? null : (int) $row->user_id;
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * Whether a token exists at all, ignoring the kill switch.
     *
     * Lets {@see TasksInboundMailService} tell "nobody has this address" from
     * "somebody switched theirs off", which are different ledger reasons and
     * different conversations to have with a reader whose forward vanished.
     *
     * @param string $token
     * @return int|null
     */
    public function matchTokenIgnoringSwitch(string $token): ?int
    {
        if (!self::looksLikeToken($token)) {
            return null;
        }

        try {
            $row = MailToken::query()->where('token', $token)->first();

            return $row === null ? null : (int) $row->user_id;
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * The most of a token that may ever appear in a log line.
     *
     * ⚠️ NOT A HASH, DELIBERATELY. The point is to tell two tokens apart while
     * reading a log beside somebody's screen, and a hash cannot be compared
     * against the address they are looking at. Four characters out of
     * {@see LENGTH} leaves 2^99 unguessed.
     *
     * @param string $token
     * @return string
     */
    public static function fingerprint(string $token): string
    {
        if ($token === '') {
            return '(none)';
        }

        return mb_substr($token, 0, self::FINGERPRINT_CHARS) . '…';
    }

    /**
     * Whether a string is the right shape to be one of ours.
     *
     * @param string $token
     * @return bool
     */
    public static function looksLikeToken(string $token): bool
    {
        if (strlen($token) !== self::LENGTH) {
            return false;
        }

        return strspn($token, self::ALPHABET) === self::LENGTH;
    }

    /**
     * Draw a fresh token.
     *
     * ⚠️ `random_int()`, WHICH THROWS RATHER THAN DEGRADING. It is the CSPRNG;
     * `mt_rand()` and `rand()` are seeded pseudo-randomness and would make every
     * token on an instance derivable from any other. Modulo bias is avoided by
     * asking for the range directly rather than reducing a byte.
     *
     * @return string
     */
    public static function mint(): string
    {
        $alphabet = self::ALPHABET;
        $top = strlen($alphabet) - 1;
        $token = '';

        for ($i = 0; $i < self::LENGTH; $i++) {
            $token .= $alphabet[random_int(0, $top)];
        }

        return $token;
    }

    // --------------------------------------------------------- internals

    /**
     * @param int $adminId
     * @return MailToken|null
     */
    private function row(int $adminId): ?MailToken
    {
        // access-checked: `WHERE user_id = ?` — an address is only ever read
        // or written on behalf of the person who owns it.
        return MailToken::query()->where('user_id', $adminId)->first();
    }

    /**
     * @param int $adminId
     * @return MailToken
     * @throws QueryException
     * @throws RuntimeException
     */
    private function insert(int $adminId): MailToken
    {
        for ($attempt = 0; $attempt < self::COLLISION_RETRIES; $attempt++) {
            $row = new MailToken([
                'user_id' => $adminId,
                'token' => self::mint(),
                'enabled' => true,
            ]);

            try {
                $row->save();

                return $row;
            } catch (QueryException $e) {
                // Could be the token unique or the admin unique. The caller's
                // catch tells them apart by re-reading; here we only retry a
                // token collision, and only while there are draws left.
                if ($attempt === self::COLLISION_RETRIES - 1 || $this->row($adminId) !== null) {
                    throw $e;
                }
            }
        }

        throw new RuntimeException('Could not mint a unique email-to-task token.');
    }

    /**
     * The one shape every caller gets back.
     *
     * ⚠️ IT CARRIES THE TOKEN, because the settings screen has to show it. Every
     * caller is therefore responsible for not putting it somewhere a log or a
     * URL can see; {@see fingerprint()} is what a log line gets.
     *
     * ⚠️ `updated_at` IS A STRING, not a Carbon —
     * {@see \App\Services\TaskWeekCloseService::closeFacts()}'s rule: a
     * Carbon serialised by the framework's own default hands a consumer east of
     * UTC the wrong day.
     *
     * @param MailToken $row
     * @return array{user_id: int, token: string, enabled: bool, updated_at: string|null}
     */
    private function facts(MailToken $row): array
    {
        return [
            'user_id' => (int) $row->user_id,
            'token' => (string) $row->token,
            'enabled' => (bool) $row->enabled,
            'updated_at' => $row->updated_at === null ? null : $row->updated_at->format('Y-m-d H:i:s'),
        ];
    }
}

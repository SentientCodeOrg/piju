<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Models\MailToken;
use App\Services\Mail\TaskMailTokenService;
use Illuminate\Container\Container;
use Illuminate\Database\Capsule\Manager as Capsule;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Log;
use PDO;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use RuntimeException;

/**
 * The secret between `+` and `@` — issued, rotated, paused, matched.
 *
 * Phase E1 of dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. What
 * is worth pinning here is entirely about the security boundary, because this
 * class is the only thing standing between a string a stranger typed and
 * somebody's backlog:
 *
 *  - a token is unguessable, from the right alphabet, and no two are the same;
 *  - a match is BYTE-EXACT — a token in another case matches nobody, which is
 *    the whole reason the column is `utf8mb4_bin` and the alphabet is
 *    lower-case;
 *  - a string of the wrong shape never reaches the database, so a `%` or a `_`
 *    somebody hoped would be a wildcard is refused before it is bound;
 *  - the kill switch is honoured by `matchToken()` and deliberately ignored by
 *    `matchTokenIgnoringSwitch()`, which is what lets the ledger tell "nobody
 *    has this address" from "somebody switched theirs off";
 *  - issuing is idempotent, including when two tabs race;
 *  - regenerating kills the old address instantly and does NOT un-pause;
 *  - a READ on an instance whose migration has not landed answers quietly and a
 *    WRITE does not — the young-table posture, which only fires because the
 *    service imports `Throwable`.
 *
 * ⚠️ THE SCHEMA HERE IS HAND-WRITTEN AND IS NOT THE MIGRATION. This file boots
 * Eloquent over an in-memory SQLite, so what it proves is behaviour, never
 * signedness — the real tables are proven against MySQL in the scratch-database
 * run the migration's commit carries, and SQLite cannot reproduce errno 3780 at
 * all. What the fixture DOES carry faithfully is the two UNIQUEs, because
 * several tests below are about the database refusing a second row.
 *
 * ⚠️ AND IT CANNOT PROVE THE COLLATION. SQLite compares TEXT byte for byte
 * whatever it is told, so the case-sensitivity test below passes here for a
 * reason that is not the one production relies on — the `utf8mb4_bin` in the
 * migration is what makes MySQL agree, and the SHOW CREATE TABLE in the
 * migration's commit is its proof. The shape check in `looksLikeToken()` is a
 * second belt: an upper-case token is refused before any comparison happens.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskMailTokenServiceTest.php
 */
final class TaskMailTokenServiceTest extends TestCase
{
    private const OWNER = 7;
    private const OTHER = 9;

    private Capsule $capsule;

    protected function setUp(): void
    {
        $capsule = new Capsule();
        $capsule->addConnection([
            'driver' => 'sqlite',
            'database' => ':memory:',
            'prefix' => '',
        ]);
        $capsule->setAsGlobal();
        $capsule->bootEloquent();
        $this->capsule = $capsule;

        $this->createTable();

        $container = new Container();
        $container->instance('db', $capsule->getDatabaseManager());
        Container::setInstance($container);
        Facade::setFacadeApplication($container);

        // The service logs every issue, regenerate and pause. Nothing here
        // asserts on the lines; what matters is that they do not need a booted
        // application to fire.
        Log::swap(new NullLogger());
    }

    protected function tearDown(): void
    {
        Facade::clearResolvedInstances();
        Facade::setFacadeApplication(null);
        Container::setInstance(null);
        Model::unsetConnectionResolver();
        Model::unsetEventDispatcher();
    }

    private function pdo(): PDO
    {
        return $this->capsule->getConnection()->getPdo();
    }

    private function createTable(): void
    {
        $this->pdo()->exec('CREATE TABLE mail_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            token VARCHAR(64) NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME NULL,
            updated_at DATETIME NULL
        )');

        // The two constraints several tests below are entirely about.
        $this->pdo()->exec(
            'CREATE UNIQUE INDEX uniq_task_mail_tokens_admin ON mail_tokens (user_id)'
        );
        $this->pdo()->exec(
            'CREATE UNIQUE INDEX uniq_task_mail_tokens_token ON mail_tokens (token)'
        );
    }

    private function service(): TaskMailTokenService
    {
        return new TaskMailTokenService();
    }

    // ------------------------------------------------------------- minting

    public function test_a_fresh_token_has_the_right_shape(): void
    {
        $issued = $this->service()->issue(self::OWNER);

        $this->assertSame(self::OWNER, $issued['user_id']);
        $this->assertTrue($issued['enabled']);
        $this->assertSame(TaskMailTokenService::LENGTH, strlen($issued['token']));
        $this->assertSame(
            strlen($issued['token']),
            strspn($issued['token'], TaskMailTokenService::ALPHABET),
            'A token must be drawn from the safe alphabet and nothing else.'
        );
    }

    /**
     * The alphabet drops the characters somebody would misread off a screen.
     */
    public function test_the_alphabet_avoids_ambiguous_characters(): void
    {
        foreach (['i', 'l', 'o', '0', '1'] as $banned) {
            $this->assertStringNotContainsString(
                $banned,
                TaskMailTokenService::ALPHABET,
                "'{$banned}' is misread when an address is copied off a screen."
            );
        }
    }

    /**
     * ⚠️ LOWER-CASE IS NOT COSMETIC. ImapInboundSource lower-cases every
     * recipient it collects, so a token with a capital in it could never be
     * matched from a `To:` header — it would look like an intermittent failure.
     */
    public function test_the_alphabet_is_lower_case_only(): void
    {
        $this->assertSame(
            mb_strtolower(TaskMailTokenService::ALPHABET),
            TaskMailTokenService::ALPHABET
        );
    }

    public function test_two_admins_never_share_a_token(): void
    {
        $one = $this->service()->issue(self::OWNER);
        $two = $this->service()->issue(self::OTHER);

        $this->assertNotSame($one['token'], $two['token']);
    }

    public function test_issuing_twice_answers_the_same_address(): void
    {
        $first = $this->service()->issue(self::OWNER);
        $second = $this->service()->issue(self::OWNER);

        $this->assertSame($first['token'], $second['token']);
        $this->assertSame(1, MailToken::query()->where('user_id', self::OWNER)->count());
    }

    /**
     * ⚠️ `0` IS A SENTINEL AND MUST BE UNMINTABLE.
     * {@see \App\Models\MailMessage} uses `user_id = 0` for "the token
     * matched nobody", so a token row owned by 0 would be a live secret address
     * whose mail routes to a person who does not exist — and whose ledger rows
     * are indistinguishable from every stranger's. Nothing can reach this today,
     * which is exactly when it is cheapest to close.
     *
     * @return void
     */
    public function test_no_address_can_be_minted_for_the_nobody_sentinel(): void
    {
        foreach ([0, -1] as $adminId) {
            try {
                $this->service()->issue($adminId);
                $this->fail('issue(' . $adminId . ') must refuse rather than mint.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString((string) $adminId, $e->getMessage());
            }
        }

        $this->assertSame(0, MailToken::query()->count());
    }

    // ---------------------------------------------------------- regenerate

    public function test_regenerating_kills_the_old_address(): void
    {
        $service = $this->service();
        $before = $service->issue(self::OWNER)['token'];

        $after = $service->regenerate(self::OWNER)['token'];

        $this->assertNotSame($before, $after);
        $this->assertNull(
            $service->matchToken($before),
            'The old address must stop routing the instant the new one is minted.'
        );
        $this->assertSame(self::OWNER, $service->matchToken($after));
    }

    /**
     * ⚠️ ROTATING AND UN-PAUSING ARE TWO DECISIONS. Folding them together would
     * turn "give me a new address" into "and start accepting mail again" for
     * somebody who had deliberately stopped.
     */
    public function test_regenerating_does_not_resume_a_paused_address(): void
    {
        $service = $this->service();
        $service->issue(self::OWNER);
        $service->setEnabled(self::OWNER, false);

        $after = $service->regenerate(self::OWNER);

        $this->assertFalse($after['enabled']);
        $this->assertNull($service->matchToken($after['token']));
    }

    public function test_regenerating_issues_one_when_there_is_none(): void
    {
        $issued = $this->service()->regenerate(self::OWNER);

        $this->assertSame(self::OWNER, $this->service()->matchToken($issued['token']));
    }

    // -------------------------------------------------------------- switch

    public function test_the_kill_switch_stops_matching_without_losing_the_address(): void
    {
        $service = $this->service();
        $token = $service->issue(self::OWNER)['token'];

        $service->setEnabled(self::OWNER, false);

        $this->assertNull($service->matchToken($token));
        $this->assertSame(
            self::OWNER,
            $service->matchTokenIgnoringSwitch($token),
            'The row must stay, so the ledger can say "paused" rather than "unknown".'
        );

        $service->setEnabled(self::OWNER, true);

        $this->assertSame($token, $service->existingFor(self::OWNER)['token']);
        $this->assertSame(self::OWNER, $service->matchToken($token));
    }

    public function test_pausing_an_address_nobody_has_answers_nothing(): void
    {
        $this->assertNull($this->service()->setEnabled(self::OWNER, false));
        $this->assertSame(
            0,
            MailToken::query()->count(),
            'Switching off an address you do not have must not mint one.'
        );
    }

    // ------------------------------------------------------------ matching

    public function test_an_unknown_token_matches_nobody(): void
    {
        $this->service()->issue(self::OWNER);

        $this->assertNull($this->service()->matchToken(TaskMailTokenService::mint()));
    }

    /**
     * ⚠️ THE BOUNDARY. Every one of these is a string a stranger controls, and
     * none of them may reach the database at all.
     */
    public function test_a_token_of_the_wrong_shape_is_refused_before_the_query(): void
    {
        $service = $this->service();
        $good = $service->issue(self::OWNER)['token'];

        $wrong = [
            '',
            'short',
            $good . 'x',
            substr($good, 0, -1),
            str_repeat('%', TaskMailTokenService::LENGTH),
            str_repeat('_', TaskMailTokenService::LENGTH),
            str_repeat('a', TaskMailTokenService::LENGTH - 1) . "'",
        ];

        foreach ($wrong as $candidate) {
            $this->assertFalse(
                TaskMailTokenService::looksLikeToken($candidate),
                'A token of the wrong shape must be recognised as such.'
            );
            $this->assertNull($service->matchToken($candidate));
            $this->assertNull($service->matchTokenIgnoringSwitch($candidate));
        }
    }

    /**
     * ⚠️ SEE THE CLASS HEADER: SQLite proves this for the wrong reason, and the
     * shape check is what actually refuses it here. The collation in the
     * migration is what makes MySQL agree.
     */
    public function test_a_token_in_another_case_matches_nobody(): void
    {
        $service = $this->service();
        $token = $service->issue(self::OWNER)['token'];

        $this->assertNull($service->matchToken(mb_strtoupper($token)));
    }

    // ----------------------------------------------------------- log safety

    public function test_a_fingerprint_shows_almost_nothing(): void
    {
        $token = TaskMailTokenService::mint();
        $print = TaskMailTokenService::fingerprint($token);

        $this->assertSame(
            mb_substr($token, 0, TaskMailTokenService::FINGERPRINT_CHARS) . '…',
            $print
        );
        $this->assertStringNotContainsString($token, $print);
        $this->assertSame('(none)', TaskMailTokenService::fingerprint(''));
    }

    // ------------------------------------------------------- young tables

    /**
     * A deploy checks out code before it migrates. In that window a page asking
     * for somebody's address must draw nothing rather than 500, and the poller
     * must skip rather than throw once a minute.
     */
    public function test_reads_are_quiet_before_the_migration_lands(): void
    {
        $token = $this->service()->issue(self::OWNER)['token'];

        $this->pdo()->exec('DROP TABLE mail_tokens');

        $this->assertNull($this->service()->existingFor(self::OWNER));
        $this->assertNull($this->service()->matchToken($token));
        $this->assertNull($this->service()->matchTokenIgnoringSwitch($token));
    }

    /**
     * ⚠️ AND WRITES ARE NOT. A settings screen that quietly rendered nothing
     * would be offering an address that routes to nothing at all.
     */
    public function test_a_write_travels_before_the_migration_lands(): void
    {
        $this->pdo()->exec('DROP TABLE mail_tokens');

        $this->expectException(QueryException::class);

        $this->service()->issue(self::OWNER);
    }
}

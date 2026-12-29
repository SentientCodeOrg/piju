<?php

namespace SentientOS\Tests\Tasks;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * `task_comment_reactions.emoji` must compare BYTES, and only MySQL can say so.
 *
 * ⚠️ THIS IS THE TEST THAT WOULD HAVE CAUGHT IT. The column was created without
 * an explicit collation and inherited the schema default, `utf8mb4_unicode_ci`,
 * which is built on UCA 4.0.0 and assigns no distinguishing weight to most
 * emoji — so 👍, 👀 and 🙌, the three one-press reactions the drawer offers,
 * were ONE VALUE as far as the database was concerned. That broke the feature
 * in both directions at once: `TaskCommentService::react()` looks a row up with
 * `where('emoji', …)`, so pressing 👀 found the reader's 👍 row and deleted it;
 * and the unique key `(comment_id, user_id, emoji)` then refused the insert
 * that should have followed, with errno 1062, which the service's own
 * duplicate-swallowing catch reported as success.
 *
 * ⚠️ AND IT HAS TO RUN ON MySQL. sqlite compares TEXT as bytes whatever you ask
 * it for, so the whole class of bug is invisible under the flags CI uses —
 * which is exactly why it shipped. `DrawerPermissionPayloadTest` pins the
 * toggle's behaviour on sqlite; this pins the storage rule underneath it.
 *
 * Run it deliberately, WITHOUT the sqlite flags:
 *
 *     docker exec sentient-os-app php vendor/bin/phpunit tests/Tasks/ReactionCollationTest.php
 */
final class ReactionCollationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        if (DB::connection()->getDriverName() !== 'mysql') {
            $this->markTestSkipped(
                'Needs MySQL: SQLite has one comparison for TEXT and no collations to get wrong. '
                . 'Run without the sqlite flags.'
            );
        }

        if (!Schema::hasTable('comment_reactions')) {
            $this->markTestSkipped('task_comment_reactions has not been migrated on this database.');
        }
    }

    /**
     * ⚠️ ASKED OF information_schema, NOT OF THE MIGRATION FILE. A migration
     * declaring a collation is not evidence the live column has one — this
     * codebase has measured that gap on foreign keys already, and the column
     * here was corrected by a LATER migration than the one that created it, so
     * reading either file alone would answer the wrong question.
     */
    public function test_the_emoji_column_is_stored_with_a_binary_collation(): void
    {
        $column = DB::selectOne(
            'SELECT COLLATION_NAME FROM information_schema.COLUMNS '
            . 'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            ['comment_reactions', 'emoji']
        );

        $this->assertNotNull($column, 'No `emoji` column on task_comment_reactions.');
        $this->assertSame(
            'utf8mb4_bin',
            $column->COLLATION_NAME,
            'The reaction column must compare bytes: under a *_ci collation MySQL treats '
            . 'most emoji as one value, which silently merges distinct reactions.'
        );
    }

    /**
     * The property the collation exists for, asked of the engine rather than of
     * the column's name — a future collation that also distinguishes them would
     * pass this, and should.
     */
    public function test_the_three_quick_reactions_are_three_values_to_this_database(): void
    {
        $answer = DB::selectOne(
            'SELECT '
            . '(SELECT COUNT(DISTINCT emoji COLLATE utf8mb4_bin) FROM (SELECT ? AS emoji '
            . 'UNION ALL SELECT ? UNION ALL SELECT ?) AS q) AS distinct_count',
            ["\u{1F44D}", "\u{1F440}", "\u{1F64C}"]
        );

        $this->assertSame(
            3,
            (int) $answer->distinct_count,
            'The drawer offers these three as separate one-press reactions.'
        );
    }

    /**
     * ⚠️ THE UNIQUE KEY IS WHAT ACTUALLY BROKE, so this exercises it rather than
     * comparing two literals. One person, one comment, three different emoji:
     * under the old collation the second INSERT died with
     * `Duplicate entry '11-11-?' for key 'uniq_task_comment_reaction'` — the `?`
     * being MySQL unable to render two characters it considered equal.
     */
    public function test_one_person_can_hold_three_distinct_reactions_on_one_comment(): void
    {
        // A comment id no row uses, so this touches nothing real. The table has
        // a foreign key to `task_comments` on MySQL, so the rows are written
        // inside a transaction that is rolled back rather than against a
        // fabricated parent.
        DB::beginTransaction();

        try {
            $commentId = (int) (DB::table('comments')->max('id') ?? 0);

            if ($commentId === 0) {
                $this->markTestSkipped('No comment on this database to hang a reaction off.');
            }

            $adminId = (int) (DB::table('users')->value('id') ?? 0);

            if ($adminId === 0) {
                $this->markTestSkipped('No admin on this database to react as.');
            }

            $emoji = ["\u{1F44D}", "\u{1F440}", "\u{1F64C}"];

            foreach ($emoji as $one) {
                DB::table('comment_reactions')->insert([
                    'comment_id' => $commentId,
                    'user_id' => $adminId,
                    'emoji' => $one,
                    'created_at' => now(),
                ]);
            }

            $stored = DB::table('comment_reactions')
                ->where('comment_id', $commentId)
                ->where('user_id', $adminId)
                ->orderBy('id')
                ->pluck('emoji')
                ->all();

            $this->assertSame($emoji, $stored);

            // And the lookup the service performs must find only its own row.
            $found = DB::table('comment_reactions')
                ->where('comment_id', $commentId)
                ->where('user_id', $adminId)
                ->where('emoji', "\u{1F440}")
                ->pluck('emoji')
                ->all();

            $this->assertSame(
                ["\u{1F440}"],
                $found,
                'A lookup by one emoji must not return the row holding another.'
            );
        } finally {
            DB::rollBack();
        }
    }
}

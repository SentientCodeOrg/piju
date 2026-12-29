<?php

use App\Services\Mine\LegacyPersonalBoards;
use Illuminate\Database\Migrations\Migration;

/**
 * Sweep every per-workspace personal board into the one workspace its owner
 * already has.
 *
 * ⚠️ THE WORK IS IN {@see LegacyPersonalBoards}, ON PURPOSE. A migration body
 * that only runs against production is a body no test executes: every test
 * database is built from empty, finds no legacy board, and returns at the first
 * condition. The first version of this file was written that way and shipped
 * six errors against the real schema — three reads and two writes of columns
 * that do not exist, a `Rank::sequence()` missing two of its three arguments,
 * and a `spaces` insert with no `visibility`. None of it could fail in CI
 * because none of it ever ran there. {@see \Tests\Feature\MineVocabularyMigrationTest}
 * seeds the legacy shape and calls the service directly.
 *
 * See dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.3 and
 * dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §11.
 */
return new class extends Migration
{
    public function up(): void
    {
        $counts = (new LegacyPersonalBoards())->run();

        if ($counts['boards'] === 0) {
            return;
        }

        // ⚠️ SAID OUT LOUD, because a sweep that moves other people's rows and
        // reports nothing is a sweep nobody can check afterwards. These numbers
        // are the deploy's only record of what happened.
        echo sprintf(
            "  Legacy personal boards: %d drained — %d tasks moved to their owner, "
                . "%d left with their workspace, %d sections and %d labels merged, %d private chips kept.\n",
            $counts['boards'],
            $counts['moved'],
            $counts['stayed'],
            $counts['sections'],
            $counts['labels'],
            $counts['chips']
        );
    }

    public function down(): void
    {
        // ⚠️ ONE WAY. The boards this drained no longer exist and the sections
        // it merged cannot be told apart from the ones they merged into, so
        // there is nothing faithful to reverse to. Restore from a backup.
    }
};

<?php

namespace Tests\Unit\Tasks;

use App\Services\Api\TaskCommandRegistry;
use PHPUnit\Framework\TestCase;

/**
 * One vocabulary, two transports, and a test that keeps them one.
 *
 * The phone speaks {@see TaskCommandRegistry::COMMANDS} — ten types over
 * `/api/v1/tasks/commands`. The web speaks its own session routes and queues
 * them in `resources/js/app/offline-commands.js`. Those are two transports on
 * purpose (see the separation design), and they are two spellings of ONE
 * argument: a command is exactly an act somebody established could be composed
 * with no server in reach, held, and replayed against one that never saw the
 * gesture.
 *
 * ⚠️ THE FAILURE THIS PREVENTS IS A SILENCE, AND IT IS THE SAME SHAPE AS THE
 * ONE THE BROWSER FILE ITSELF WAS WRITTEN TO END. A tenth command added to the
 * registry, and the web goes on refusing that act offline for no reason anybody
 * wrote down — the control is swallowed, the press does nothing, and every test
 * on both sides passes. A command RETIRED from the registry, and the browser
 * queues a write for an act the server has stopped knowing how to perform: the
 * reader is told it was saved on this device, and it is dropped on the replay.
 *
 * ⚠️ IT PINS THE LIST, NOT THE ARGUMENT. Whether the web HOLDS a command is a
 * claim about that command's own call sites — `held: false` is a real entry
 * carrying its reason, and four of the ten are one today. What may not happen
 * is a type existing on one side and being unmentioned on the other.
 *
 * Boots nothing: the question is what two files say.
 */
final class OfflineCommandVocabularyTest extends TestCase
{
    /** The browser's copy of the vocabulary. */
    private const SOURCE = 'resources/js/web/offline/commands.ts';

    /**
     * Every `command:` the browser file names.
     *
     * ⚠️ READ OUT OF THE SOURCE RATHER THAN OUT OF A NODE RUN. The `tests/js`
     * suite already evaluates this file; what THIS test needs is the list beside
     * the PHP one in a suite that will fail on the deploy that changes only the
     * PHP, and that suite is this one.
     *
     * @return array<int, string>
     */
    private function browserTypes(): array
    {
        $full = dirname(__DIR__, 3) . '/' . self::SOURCE;

        $this->assertFileExists($full);

        $source = (string) file_get_contents($full);

        preg_match_all("/^\s*command: '([a-z._]+)',$/m", $source, $found);

        return $found[1];
    }

    public function test_the_browser_names_every_command_the_server_knows(): void
    {
        $missing = array_diff(array_keys(TaskCommandRegistry::COMMANDS), $this->browserTypes());

        $this->assertSame(
            [],
            array_values($missing),
            'The server knows a command ' . self::SOURCE . ' has never heard of, so the web '
            . 'silently refuses that act offline. Add an entry — `held: false` with its reason '
            . 'is an answer.'
        );
    }

    public function test_the_browser_names_nothing_the_server_cannot_run(): void
    {
        $unknown = array_diff($this->browserTypes(), array_keys(TaskCommandRegistry::COMMANDS));

        $this->assertSame(
            [],
            array_values($unknown),
            'The browser queues an act the server has no handler for. Every replay of it will '
            . 'be refused after the reader was told it was saved on this device.'
        );
    }

    public function test_each_type_is_named_once(): void
    {
        $types = $this->browserTypes();

        $this->assertSame(
            array_values(array_unique($types)),
            $types,
            'Two entries for one command type: rules() would hand the outbox two rules with '
            . 'the same pattern and live() two claims about one control.'
        );
    }
}

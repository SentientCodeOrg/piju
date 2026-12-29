<?php

namespace Tests\Unit\Tasks;

use App\Services\ViewState;
use PHPUnit\Framework\TestCase;

/**
 * What {@see ViewState::canonical()} writes for a saved view's parameters,
 * recorded for `packages/core/view/mine.ts`'s `writeViewState()`: a phone
 * that saves a view offline must write the byte-identical `state` the web
 * would, or the views menu never finds the view it just saved "current".
 *
 * ⚠️ CHECKED ON EVERY RUN, so the two cannot drift; written only when asked:
 *
 * ```bash
 * PIJU_WIRE_FIXTURES=packages/core/view/fixtures \
 *   php vendor/bin/phpunit tests/Unit/Tasks/ViewStateCanonicalFixtureTest.php
 * ```
 */
final class ViewStateCanonicalFixtureTest extends TestCase
{
    private const FILE = __DIR__.'/../../../packages/core/view/fixtures/view-state-canonical.json';

    /** Canonical inputs only: the values the web's own readers produce. */
    private const QUERIES = [
        [],
        // The phone's own defaults: `when` ascending, grouped by date, done hidden — and just mine.
        ['sort' => 'due', 'group' => 'due', 'done' => 'hide', 'assignee' => 'me'],
        // A search with a space and a `*`, a stack, nobody's label and creator.
        ['q' => 'lunch *plans* & co~', 'sort' => 'priority:desc,title', 'group' => 'label', 'label' => 'none', 'creator' => 'none'],
        ['workspace' => 3, 'space' => 12, 'due' => 'overdue', 'completed' => 'set', 'priority' => 'high', 'kind' => 'milestone',
            'created' => 'week', 'modified' => 'month', 'assignee' => 42, 'creator' => 'me', 'label' => 9],
        ['field' => 7, 'fv' => 'a/b=c+d', 'group' => 'field.7', 'sort' => 'field.7:desc,due'],
        ['field' => 7, 'fvop' => 'none', 'group' => 'assignee', 'due' => 'none'],
    ];

    public function test_the_recorded_states_are_what_the_server_writes(): void
    {
        $cases = array_map(
            static fn (array $query): array => ['query' => (object) $query, 'state' => ViewState::canonical($query)],
            self::QUERIES
        );
        $json = json_encode(['me' => 5, 'cases' => $cases], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n";

        $dir = (string) getenv('PIJU_WIRE_FIXTURES');
        if ($dir !== '') {
            file_put_contents(rtrim($dir, '/').'/view-state-canonical.json', $json);
        }

        $this->assertSame($json, (string) @file_get_contents(self::FILE), 'Re-record: PIJU_WIRE_FIXTURES=packages/core/view/fixtures php vendor/bin/phpunit '.basename(__FILE__));
    }
}

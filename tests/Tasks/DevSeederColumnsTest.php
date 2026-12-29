<?php

namespace SentientOS\Tests\Tasks;

use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * `DevSeeder` writes columns that exist.
 *
 * ⚠️ THIS IS THE GAP AssignablePayloadKeyTest DESCRIBES, IN A THIRD PLACE. A
 * migration drops a column, the sweep updates the product, and the seeder --
 * which no test runs, because it refuses outside `local` -- goes on naming it.
 * The build stays green and the failure is only ever met by a PERSON, at the
 * worst possible moment: the first thing they do with a fresh checkout.
 *
 * ⚠️ AND IT FAILED HALFWAY, WHICH IS WORSE THAN FAILING. 3.6 retired the
 * absolute index, `sections.position` and `space_links.position` went with it,
 * and `DevSeeder` still wrote both:
 *
 *     SQLSTATE[42703]: column "position" of relation "sections" does not exist
 *
 * By then the admin and the workspace were already committed on the
 * provisioning connection, so the NEXT run took the "already exists" path and
 * reported success over a workspace with no sections and no tasks --
 * `AGENTS.md`'s documented way in, answering "Nothing to do" to a person
 * looking at an empty board.
 *
 * ⚠️ SO IT ASKS THE SCHEMA, NOT A LIST WRITTEN HERE. A hand-kept list of
 * columns is the same unswept caller one level up; this reads the keys the
 * seeder actually writes and asks the database whether each one is real, so
 * the next dropped column fails the build rather than a colleague's afternoon.
 */
final class DevSeederColumnsTest extends TestCase
{
    private const SEEDER = 'database/seeders/DevSeeder.php';

    public function test_every_column_the_dev_seeder_writes_exists(): void
    {
        $writes = $this->writes();

        $this->assertGreaterThanOrEqual(
            5,
            count($writes),
            'no inserts were found in ' . self::SEEDER . ' — this guard has stopped reading the file it guards'
        );

        foreach ($writes as [$table, $columns]) {
            $this->assertNotEmpty($columns, "the insert into `{$table}` parsed to no columns at all");

            foreach ($columns as $column) {
                $this->assertTrue(
                    Schema::hasColumn($table, $column),
                    "DevSeeder writes `{$table}`.`{$column}`, which the schema has not got."
                        . ' The seeder is how a person opens this product for the first time and no'
                        . ' test runs it — it refuses outside APP_ENV=local — so a column dropped by'
                        . ' a migration survives here until somebody meets the SQLSTATE by hand.'
                );
            }
        }
    }

    /**
     * Every `->insert()` / `->insertGetId()` in the seeder, as table and keys.
     *
     * The seeder writes one key per line, so the keys are the lines that open
     * with a quoted name and an arrow — which leaves the values alone, and a
     * value may itself hold an arrow (a ternary, a closure) without being read
     * as a column.
     *
     * @return array<int, array{0: string, 1: array<int, string>}>
     */
    private function writes(): array
    {
        $source = file_get_contents(base_path(self::SEEDER));

        $this->assertIsString($source, self::SEEDER . ' is unreadable');

        $block = <<<'REGEX'
            /table\('(\w+)'\)\s*->insert(?:GetId)?\(\[(.*?)^\s*\]\)/sm
            REGEX;

        preg_match_all($block, $source, $found, PREG_SET_ORDER);

        $writes = [];

        foreach ($found as $insert) {
            preg_match_all('/^\s*\'(\w+)\'\s*=>/m', $insert[2], $keys);

            $writes[] = [$insert[1], $keys[1]];
        }

        return $writes;
    }
}

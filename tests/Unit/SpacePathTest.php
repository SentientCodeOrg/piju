<?php

namespace Tests\Unit;

use App\Support\SpacePath;
use PHPUnit\Framework\TestCase;

/**
 * `SpacePath::isBoardPath()` — true only for exactly one board, nothing under
 * it and nothing beside `/spaces` itself.
 *
 * ⚠️ NO CONTAINER AND NO SCHEMA. `SpacePath` is a pure string-shape helper
 * with no dependencies, and AGENTS.md's rule is to reach for PHPUnit's own
 * TestCase first.
 *
 * ⚠️ THIS METHOD CHANGES NOTHING TODAY. Nothing in the app calls it in a way
 * that affects behaviour yet — see its own docblock — so this file is the
 * only thing standing between "wired for the flip" and "silently wrong when
 * the flip happens".
 */
class SpacePathTest extends TestCase
{
    public function test_a_bare_board_is_a_board_path(): void
    {
        $this->assertTrue(SpacePath::isBoardPath('/spaces/13'));
    }

    public function test_a_board_with_a_slug_is_a_board_path(): void
    {
        $this->assertTrue(SpacePath::isBoardPath('/spaces/13-marketing-site'));
    }

    public function test_a_trailing_slash_is_normalised_the_way_chrome_is_react_normalises_its_own_path(): void
    {
        $this->assertTrue(SpacePath::isBoardPath('/spaces/13-marketing-site/'));
    }

    public function test_the_list_is_not_a_board_path(): void
    {
        $this->assertFalse(SpacePath::isBoardPath('/spaces'));
    }

    public function test_a_boards_own_settings_page_is_not_a_board_path(): void
    {
        $this->assertFalse(SpacePath::isBoardPath('/spaces/13/settings'));
    }

    public function test_a_query_string_plays_no_part(): void
    {
        $this->assertTrue(SpacePath::isBoardPath('/spaces/13-marketing-site?view=trash'));
        $this->assertFalse(SpacePath::isBoardPath('/spaces?workspace=7'));
    }
}

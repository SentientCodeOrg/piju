<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskChecklist;
use App\Services\TaskMarkdown;
use PHPUnit\Framework\TestCase;

/**
 * Ticking one box in a description, and nothing else in it.
 *
 * ⚠️ WHAT IS PINNED HERE IS MOSTLY THE REFUSALS. The happy path is one
 * character changing; the risk is entirely in the cases where the index the
 * browser counted along the RENDERED boxes does not land on the marker the
 * scanner picked out of the MARKDOWN — a fence, a code block, a list somebody
 * else has edited since. Every one of those must end with nothing written,
 * never with a different line ticked.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskChecklistTest.php
 */
final class TaskChecklistTest extends TestCase
{
    private const LIST = "Do these:\n\n- [ ] first\n- [x] second\n  - [ ] nested\n";

    public function test_it_counts_the_boxes_the_renderer_draws(): void
    {
        $this->assertSame(3, TaskChecklist::count(self::LIST));
        $this->assertSame(0, TaskChecklist::count('Just prose.'));
        $this->assertSame(0, TaskChecklist::count(null));
    }

    public function test_it_reads_the_state_of_each_box_in_order(): void
    {
        $this->assertSame(
            [false, true, false],
            TaskChecklist::statesInHtml(TaskMarkdown::render(self::LIST))
        );
    }

    public function test_ticking_changes_one_character_and_no_other(): void
    {
        $this->assertSame(
            "Do these:\n\n- [x] first\n- [x] second\n  - [ ] nested\n",
            TaskChecklist::flip(self::LIST, 0, true)
        );
    }

    public function test_unticking_changes_one_character_and_no_other(): void
    {
        $this->assertSame(
            "Do these:\n\n- [ ] first\n- [ ] second\n  - [ ] nested\n",
            TaskChecklist::flip(self::LIST, 1, false)
        );
    }

    /**
     * ⚠️ THE INDEX IS ABOUT THE RENDERED LIST, so nesting and ordering do not
     * move it: a sub-task is the third box because it is the third input on
     * screen, whatever its indentation.
     */
    public function test_a_nested_box_is_reached_by_its_rendered_position(): void
    {
        $this->assertSame(
            "Do these:\n\n- [ ] first\n- [x] second\n  - [x] nested\n",
            TaskChecklist::flip(self::LIST, 2, true)
        );
    }

    public function test_ordered_and_quoted_lists_are_reached_too(): void
    {
        $source = "1. [ ] one\n\n> - [ ] quoted\n";

        $this->assertSame("1. [x] one\n\n> - [ ] quoted\n", TaskChecklist::flip($source, 0, true));
        $this->assertSame("1. [ ] one\n\n> - [x] quoted\n", TaskChecklist::flip($source, 1, true));
    }

    /**
     * ⚠️ A MARKER INSIDE A FENCE IS CODE, and the renderer draws no box for it.
     * Counted by the scanner it would shift every index after it by one — which
     * is the wrong line being ticked, silently.
     */
    public function test_a_marker_inside_a_fence_is_not_a_box(): void
    {
        $source = "```\n- [ ] not a box\n```\n\n- [ ] a box\n";

        $this->assertSame(1, TaskChecklist::count($source));
        $this->assertSame("```\n- [ ] not a box\n```\n\n- [x] a box\n", TaskChecklist::flip($source, 0, true));
    }

    public function test_a_tilde_fence_is_not_closed_by_a_backtick_one(): void
    {
        $source = "~~~\n```\n- [ ] still code\n~~~\n\n- [ ] a box\n";

        $this->assertSame(1, TaskChecklist::count($source));
        $this->assertSame(
            "~~~\n```\n- [ ] still code\n~~~\n\n- [x] a box\n",
            TaskChecklist::flip($source, 0, true)
        );
    }

    /**
     * ⚠️ SOMEBODY ELSE GOT THERE FIRST. The request says which state the reader
     * is asking for, so a box already in it means the page they pressed on is
     * describing prose that has moved on — and the index they counted may no
     * longer be about the same list at all.
     */
    public function test_a_box_already_in_that_state_is_refused(): void
    {
        $this->assertNull(TaskChecklist::flip(self::LIST, 1, true));
        $this->assertNull(TaskChecklist::flip(self::LIST, 0, false));
    }

    public function test_an_index_past_the_end_is_refused(): void
    {
        $this->assertNull(TaskChecklist::flip(self::LIST, 3, true));
        $this->assertNull(TaskChecklist::flip(self::LIST, -1, true));
        $this->assertNull(TaskChecklist::flip('Just prose.', 0, true));
        $this->assertNull(TaskChecklist::flip(null, 0, true));
    }

    /**
     * ⚠️ AN INDENTED CODE BLOCK HOLDS MARKERS THE RENDERER IGNORES, and this is
     * the case the fence tracking alone does not catch. The scan finds two, the
     * render draws one, and the mismatch refuses the write — which is the
     * whole contract: it never guesses.
     */
    public function test_a_scan_that_disagrees_with_the_render_writes_nothing(): void
    {
        $source = "Prose.\n\n    - [ ] indented code\n\n- [ ] a box\n";

        $this->assertSame(1, TaskChecklist::count($source));
        $this->assertNull(TaskChecklist::flip($source, 0, true));
    }

    /**
     * ⚠️ THE LINE ENDINGS THE COLUMN HAD. Rewriting every CRLF in a description
     * because one box was ticked is a whole-file change dressed as a tick — and
     * it would show up as one in any diff of the prose.
     */
    public function test_windows_line_endings_survive_a_tick(): void
    {
        $this->assertSame("- [ ] a\r\n- [x] b\r\n", TaskChecklist::flip("- [ ] a\r\n- [ ] b\r\n", 1, true));
    }

    public function test_a_file_with_no_trailing_newline_does_not_grow_one(): void
    {
        $this->assertSame("- [x] a", TaskChecklist::flip("- [ ] a", 0, true));
    }

    /**
     * ⚠️ AN UPPERCASE X IS A TICKED BOX in GFM, and a reader who wrote one by
     * hand must be able to untick it.
     */
    public function test_an_uppercase_marker_is_a_ticked_box(): void
    {
        $this->assertSame([true], TaskChecklist::statesInHtml(TaskMarkdown::render("- [X] done\n")));
        $this->assertSame("- [ ] done\n", TaskChecklist::flip("- [X] done\n", 0, false));
    }

    /** `- [x]done` draws no box (GFM, league 2.10.5+), so the scan skips it and the box after it still ticks. */
    public function test_a_marker_with_no_gap_after_it_is_not_a_box(): void
    {
        $this->assertSame("- [x]done\n- [x] real\n", TaskChecklist::flip("- [x]done\n- [ ] real\n", 0, true));
    }

    /**
     * ⚠️ THE PROSE AROUND IT IS NOT TOUCHED. This is the whole reason the flip
     * is a character edit rather than a round trip through the serialiser: a
     * reader ticking one line must not find their bullets, emphasis and
     * wrapping rewritten underneath them.
     */
    public function test_everything_that_is_not_the_marker_is_left_alone(): void
    {
        $source = "# Heading\n\n*Emphasis* and `code`.\n\n* [ ] a star bullet\n\nA [link](https://example.test).\n";
        $written = TaskChecklist::flip($source, 0, true);

        $this->assertSame(
            "# Heading\n\n*Emphasis* and `code`.\n\n* [x] a star bullet\n\nA [link](https://example.test).\n",
            $written
        );
    }
}

<?php

namespace Tests\Unit\Tasks;

use App\Models\Activity;
use App\Services\TaskEventSentence;
use PHPUnit\Framework\TestCase;

/**
 * Every event type this product writes has a glyph of its own.
 *
 * ⚠️ THIS TEST EXISTS BECAUSE FOUR TYPES ONCE DID NOT. A dependency, a space
 * link, a home change and a note conversion were each added long after the icon
 * table was written, fell through to its `?? 'fas fa-circle'`, and were drawn as
 * the same dot — four different facts, one shape, and nothing said so.
 *
 * ⚠️ NO CONTAINER HERE, so nothing in this file may call `__()`. `icon()` is the
 * one method of `TaskEventSentence` that renders no words, which is what makes
 * it testable at this level.
 */
final class TaskEventIconTest extends TestCase
{
    public function test_every_named_type_has_its_own_icon(): void
    {
        $sentence = new TaskEventSentence();

        foreach (Activity::TYPES as $type) {
            $this->assertNotSame(
                'fas fa-circle',
                $sentence->icon($type),
                "the '{$type}' event has no icon of its own and is drawn as a plain dot"
            );
        }
    }

    /**
     * ⚠️ AND AN UNKNOWN TYPE STILL GETS A SHAPE. An instance running one deploy
     * behind a new recorder method is the ordinary case during a rollout, not a
     * bug, and a page that threw on it would be down for the length of the
     * deploy.
     */
    public function test_a_type_this_code_has_never_seen_gets_a_dot(): void
    {
        $this->assertSame('fas fa-circle', (new TaskEventSentence())->icon('something_new'));
    }
}

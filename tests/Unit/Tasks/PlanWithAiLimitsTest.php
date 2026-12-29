<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\Ai\TaskPlanPrompts;
use App\Support\PlanWithAiLimits;
use Illuminate\Http\Request;
use Tests\UnitTestCase;

/**
 * How much material one "Plan with AI" press may carry.
 *
 * ⚠️ THE SUBJECT IS THE DISAGREEMENT, not the arithmetic. Three parties own
 * these numbers — the panel's hint, the controller's refusal, and PHP itself —
 * and the way this goes wrong is not a wrong sum but a promise the request
 * never arrives to keep: a hint saying 5 MB on a machine whose
 * `upload_max_filesize` is 2, and a ten-megabyte drop that PHP discards so
 * completely that the endpoint reports an EMPTY one.
 */
final class PlanWithAiLimitsTest extends UnitTestCase
{
    public function test_ini_shorthand_is_read_in_every_shape_php_writes_it(): void
    {
        $this->assertSame(2 * 1024 * 1024, PlanWithAiLimits::bytesOf('2M'));
        $this->assertSame(512 * 1024, PlanWithAiLimits::bytesOf('512K'));
        $this->assertSame(1024 * 1024 * 1024, PlanWithAiLimits::bytesOf('1G'));
        // A bare byte count is legal too, and is what some images ship with.
        $this->assertSame(8388608, PlanWithAiLimits::bytesOf('8388608'));
        $this->assertSame(2 * 1024 * 1024, PlanWithAiLimits::bytesOf(' 2m '));
    }

    /**
     * ⚠️ `0` AND `-1` BOTH MEAN "NO LIMIT" IN THESE SETTINGS, and reading either
     * as a number would cap every upload at nothing — the failure that looks
     * like the feature being switched off.
     */
    public function test_an_unlimited_setting_is_not_a_limit_of_zero(): void
    {
        $this->assertSame(0, PlanWithAiLimits::bytesOf('0'));
        $this->assertSame(0, PlanWithAiLimits::bytesOf('-1'));
        $this->assertSame(0, PlanWithAiLimits::bytesOf(''));

        $this->assertSame(
            TaskPlanPrompts::MAX_TOTAL_BYTES,
            PlanWithAiLimits::narrow(TaskPlanPrompts::MAX_TOTAL_BYTES, 0),
            'an unlimited PHP must not become a limit of nothing'
        );
    }

    /**
     * ⚠️ THE SMALLER OF THE TWO, ALWAYS. A cap above PHP's is a promise the
     * request never reaches the application to keep.
     */
    public function test_php_narrows_the_product_s_own_ceiling(): void
    {
        $this->assertSame(
            2 * 1024 * 1024,
            PlanWithAiLimits::narrow(TaskPlanPrompts::MAX_FILE_BYTES, 2 * 1024 * 1024),
            'stock PHP allows 2 MB and the panel would have promised 5'
        );

        $this->assertSame(
            TaskPlanPrompts::MAX_FILE_BYTES,
            PlanWithAiLimits::narrow(TaskPlanPrompts::MAX_FILE_BYTES, 64 * 1024 * 1024),
            'a generous PHP leaves the product ceiling alone'
        );
    }

    /**
     * ⚠️ AND WHAT THE PANEL PRINTS IS THE EFFECTIVE ONE. Whatever this machine
     * is configured with, the hint may never exceed what PHP will carry — which
     * is the whole bug this class exists for and holds on every deployment.
     */
    public function test_the_effective_ceiling_never_exceeds_what_php_will_carry(): void
    {
        $php = PlanWithAiLimits::iniBytes('upload_max_filesize');

        if ($php <= 0) {
            $this->markTestSkipped('this machine sets no upload ceiling to be narrowed by.');
        }

        $this->assertLessThanOrEqual($php, PlanWithAiLimits::fileBytes());
        $this->assertLessThanOrEqual(
            (int) floor($php / (1024 * 1024)),
            PlanWithAiLimits::fileMegabytes(),
            'the panel promised more than the request can carry'
        );
    }

    /**
     * ⚠️ AND THE INSTANCE MAY NARROW IT FURTHER, which is the whole reason these
     * are configuration rather than constants.
     */
    public function test_the_instance_may_set_its_own_lower_ceiling(): void
    {
        config(['tasks.plan_with_ai_max_files' => 2]);

        $this->assertSame(2, PlanWithAiLimits::files());

        config(['tasks.plan_with_ai_max_files' => null]);

        $this->assertSame(
            PlanWithAiLimits::narrow(TaskPlanPrompts::MAX_FILES, (int) ini_get('max_file_uploads')),
            PlanWithAiLimits::files(),
            'with nothing configured the product default stands, narrowed by PHP'
        );
    }

    /**
     * ⚠️ THE ONE CASE WITH NO OTHER EVIDENCE. Past `post_max_size` PHP parses
     * nothing at all — no `$_POST`, no `$_FILES`, no error the application can
     * read — so the endpoint sees an empty request and would say "there is
     * nothing to read yet" to somebody who has just dropped ten megabytes.
     */
    public function test_a_body_php_discarded_is_told_apart_from_an_empty_one(): void
    {
        $cap = 8 * 1024 * 1024;

        $huge = Request::create('/plan/extract', 'POST');
        $huge->headers->set('Content-Length', (string) (12 * 1024 * 1024));

        $this->assertTrue(PlanWithAiLimits::bodyWasDiscarded($huge, $cap));

        $small = Request::create('/plan/extract', 'POST');
        $small->headers->set('Content-Length', '2048');

        $this->assertFalse(PlanWithAiLimits::bodyWasDiscarded($small, $cap));

        // ⚠️ AND A REQUEST THAT SAYS NOTHING IS NOT A DISCARDED ONE. A missing
        // header must never be read as an enormous body.
        $silent = Request::create('/plan/extract', 'POST');
        $silent->headers->remove('Content-Length');

        $this->assertFalse(PlanWithAiLimits::bodyWasDiscarded($silent, $cap));
    }

    /**
     * ⚠️ AND NEVER WHERE THERE IS NO LIMIT TO EXCEED. An unlimited
     * `post_max_size` must not turn every large request into a size complaint.
     */
    public function test_an_unlimited_post_size_never_reports_a_discarded_body(): void
    {
        $request = Request::create('/plan/extract', 'POST');
        $request->headers->set('Content-Length', (string) (900 * 1024 * 1024));

        $this->assertFalse(PlanWithAiLimits::bodyWasDiscarded($request, 0));
    }

    /**
     * ⚠️ THE ATTACHMENTS' OWN LIST, CHECKED AGAINST EVERY DOT-SEGMENT —
     * `config/tasks.php` states the reason: `photo.pdf.exe` is the shape.
     */
    public function test_the_attachments_blocked_list_is_honoured_segment_by_segment(): void
    {
        config(['tasks.attachment_blocked_extensions' => ['exe', 'php', 'js']]);

        $this->assertTrue(PlanWithAiLimits::isBlocked('helper.js'));
        $this->assertTrue(PlanWithAiLimits::isBlocked('photo.pdf.exe'));
        $this->assertTrue(PlanWithAiLimits::isBlocked('NOTES.PHP'));
        $this->assertFalse(PlanWithAiLimits::isBlocked('minutes.docx'));
        // ⚠️ THE STEM IS NOT AN EXTENSION. A file honestly called `exe.pdf` is
        // a PDF, and refusing it would be this list reading the wrong half.
        $this->assertFalse(PlanWithAiLimits::isBlocked('exe.pdf'));
    }
}

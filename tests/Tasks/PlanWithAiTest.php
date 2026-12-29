<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostAi;
use App\Models\SpaceMember;
use App\Services\Ai\AiConsent;
use App\Models\User;
use App\Services\Admin\AdminAuthService;
use App\Services\Ai\TaskPlanPrompts;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\PlanWithAiLimits;
use App\Support\Settings;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /tasks/plan/extract` — "Plan with AI".
 *
 * ⚠️ EVERYTHING UP TO THE CALL, AND THE CALL ITSELF THROUGH A STUB. The host
 * assist is a container binding, so unlike the two older AI surfaces this one
 * can be driven end to end without a network — which is worth doing here,
 * because what comes back is not a list of strings but six fields per row, and
 * the ids among them are re-checked against the board that was offered.
 *
 * What only a real request can prove, and is therefore here:
 *
 *  - a guest is sent to sign in, and somebody who cannot see the board gets a
 *    404 rather than a 403 that would confirm it exists;
 *  - a VIEWER on the board is refused 403, because this ends in CREATING tasks
 *    there — the mirror of `/tasks/plan/suggest`, which carries no such check
 *    because a time block is personal;
 *  - the AI gate and the rate limit refuse with the codes and statuses the
 *    browser-side handler expects, and both refuse BEFORE anything is spent;
 *  - the free refusals — nothing dropped, six files, a file nothing can read —
 *    are this surface's own 422s and cost nothing;
 *  - the vocabulary is offered as a closed list, and an id from outside it does
 *    not survive the round trip.
 */
final class PlanWithAiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    /** An editor on the board. */
    private User $reader;
    /** A member of the board who may only read it. */
    private User $viewer;
    /** No membership of the board at all. */
    private User $outsider;

    private int $spaceId = 0;
    private int $sectionId = 0;
    private int $doneSectionId = 0;
    private int $labelId = 0;

    /** What the stub host was last asked. */
    private array $asked = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->reader = $this->admin('reader');
        $this->viewer = $this->admin('viewer');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Fundraising'], (int) $this->reader->id);
        $this->spaceId = (int) $space->id;

        $this->spaces->addMember($space, (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->reader->id);
        $this->access->flush();

        $this->sectionId = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Doing',
            'rank' => 'a',
            'is_done_section' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->doneSectionId = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Done',
            'rank' => 'b',
            'is_done_section' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->labelId = (int) DB::table('labels')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'urgent',
            'color' => '#ff0000',
            'created_at' => now(),
        ]);

        Settings::clearCache();
    }

    // ------------------------------------------------------------- the door

    public function test_a_guest_is_sent_to_the_sign_in_page(): void
    {
        $this->post('/plan/extract', ['space_id' => $this->spaceId])->assertStatus(302);
    }

    /**
     * ⚠️ 404 AND NOT 403. A 403 says "this exists and you may not have it",
     * which for a private board discloses the one fact it is meant to keep.
     */
    public function test_somebody_who_cannot_see_the_board_is_not_told_it_exists(): void
    {
        $this->extractAs($this->outsider)->assertStatus(404);
    }

    /**
     * ⚠️ THE WHOLE ACCESS ARGUMENT OF THIS ENDPOINT, and why it differs from
     * `/tasks/plan/suggest`. That one ends in creating BLOCKS, which are
     * personal, so a viewer plans their own day exactly as an editor does. This
     * ends in creating TASKS on somebody's board, so offering it to a viewer
     * would be a button that always fails — and a billed call each time it did.
     */
    public function test_a_viewer_on_the_board_is_refused_before_anything_is_spent(): void
    {
        $this->enableAi();

        $this->extractAs($this->viewer)->assertStatus(403);
        $this->assertSame([], $this->asked);
    }

    // -------------------------------------------------------------- the gate

    public function test_a_workspace_that_has_not_turned_this_on_refuses_with_disabled(): void
    {
        $response = $this->extract();

        $response->assertStatus(403);
        $response->assertJsonPath('success', false);
        $response->assertJsonPath('error', 'disabled');
        $response->assertJsonPath('message', __('ai.error_disabled'));
        // ⚠️ THE SENTENCE, NOT ITS KEY: `lang/*/ai.php` was missing, so `__()`
        // answered 'ai.error_disabled' and the panel printed that.
        $response->assertJsonPath('message', 'AI assist is not switched on for this workspace. An admin can turn it on in the workspace settings.');
    }

    /**
     * ⚠️ THE GATE COMES BEFORE THE FREE REFUSALS, `planDay()`'s order. Telling
     * somebody who dropped nothing that they dropped nothing, on an instance
     * where AI is off, would report the feature as working.
     */
    public function test_the_gate_is_answered_before_the_empty_drop_is(): void
    {
        $response = $this->extractWith([]);

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'disabled');
    }

    /**
     * ⚠️ ONE BUDGET FOR "ASKED THE MODEL", shared with the other two surfaces
     * on purpose: `tasks-ai:{userId}`, ten a minute. Asserted from the disabled
     * state deliberately — it proves the limiter runs BEFORE the gate, so a
     * stuck button cannot hammer this endpoint where the feature is off either.
     */
    public function test_the_eleventh_ask_in_a_minute_is_refused(): void
    {
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->extract()->assertStatus(403);
        }

        $response = $this->extract();

        $response->assertStatus(429);
        $response->assertJsonPath('error', 'rate_limit');
    }

    // ------------------------------------------------- the free refusals

    public function test_nothing_dropped_is_said_rather_than_billed(): void
    {
        $this->enableAi();

        $response = $this->extractWith([]);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'no_material');
        $response->assertJsonPath('message', __('app.ai_extract_no_material'));
        $this->assertSame([], $this->asked);
    }

    public function test_more_files_than_the_limit_are_refused_before_the_call(): void
    {
        $this->enableAi();

        $files = [];

        for ($i = 0; $i <= TaskPlanPrompts::MAX_FILES; $i++) {
            $files[] = UploadedFile::fake()->createWithContent('notes' . $i . '.txt', 'Book the hall');
        }

        $response = $this->extractWith(['files' => $files]);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'too_many_files');
        $this->assertSame([], $this->asked);
    }

    /**
     * ⚠️ REFUSED HERE RATHER THAN BY THE PROVIDER. Sent anyway it comes back as
     * `invalid` — "the AI request could not be completed" — having cost real
     * money to say what a comparison could have said for nothing.
     */
    public function test_a_file_nothing_here_can_read_is_refused_before_the_call(): void
    {
        $this->enableAi();

        $response = $this->extractWith([
            'files' => [UploadedFile::fake()->createWithContent('slides.key', 'binary')],
        ]);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'file_unreadable');
        $this->assertSame([], $this->asked);
    }

    public function test_a_file_over_the_size_limit_is_refused_before_the_call(): void
    {
        $this->enableAi();

        $big = UploadedFile::fake()->create(
            'brief.pdf',
            (int) (TaskPlanPrompts::MAX_FILE_BYTES / 1024) + 64,
            'application/pdf'
        );

        $response = $this->extractWith(['files' => [$big]]);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'file_too_big');
        $this->assertSame([], $this->asked);
    }

    /**
     * ⚠️ A SUPPORTED FILE WITH NOTHING IN IT IS NOT AN UNSUPPORTED ONE. Both
     * were `file_unreadable`, so a reader who dropped a good PDF beside a blank
     * `notes.txt` was told "PDFs, images, Word, text and CSV work" — true, about
     * the wrong file, and naming the format of a file whose format was fine.
     */
    public function test_an_empty_document_is_named_and_told_apart_from_an_unreadable_one(): void
    {
        $this->enableAi();

        $response = $this->extractWith([
            'files' => [UploadedFile::fake()->createWithContent('notes.txt', "   \n  ")],
        ]);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'file_empty');
        $response->assertJsonPath('message', __('app.ai_extract_file_empty', ['name' => 'notes.txt']));
        $this->assertSame([], $this->asked);
    }

    /**
     * ⚠️ A REFUSAL NAMES THE FILE IT IS ABOUT. "One of those documents" was the
     * same sentence for five files, and the reader had to guess which.
     */
    public function test_a_refusal_names_the_file_that_earned_it(): void
    {
        $this->enableAi();

        $response = $this->extractWith([
            'files' => [UploadedFile::fake()->createWithContent('slides.key', 'binary')],
        ]);

        $response->assertJsonPath('error', 'file_unreadable');
        $response->assertJsonPath(
            'message',
            __('app.ai_extract_file_unreadable', ['name' => 'slides.key'])
        );
    }

    /**
     * ⚠️ THE ATTACHMENTS' OWN BLOCKED LIST HOLDS HERE TOO. `config/tasks.php`
     * refuses these on every attachment upload, and a second door taking one
     * because it happens to be textual would be that list quietly stopping
     * being the answer.
     */
    public function test_an_extension_the_attachments_refuse_is_refused_here_too(): void
    {
        $this->enableAi();
        config(['tasks.attachment_blocked_extensions' => ['exe', 'php', 'js']]);

        $response = $this->extractWith([
            'files' => [UploadedFile::fake()->createWithContent('helper.js', 'var x = 1;')],
        ]);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'file_unreadable');
        $this->assertSame([], $this->asked);
    }

    /**
     * ⚠️ AN EMPTY REQUEST IS NOT ALWAYS AN EMPTY DROP. Past `post_max_size` PHP
     * discards the body and hands the application no text, no files and no
     * error at all — so a reader who dropped ten megabytes would be told "there
     * is nothing to read yet", which is the most confusing sentence available.
     * The `Content-Length` they sent is the one thing that survives.
     */
    public function test_a_body_php_threw_away_is_a_size_refusal_and_not_an_empty_drop(): void
    {
        $this->enableAi();

        AdminAuthService::clearCache();

        $response = $this->actingAs($this->reader)->post(
            '/plan/extract',
            ['space_id' => $this->spaceId],
            [
                'Accept' => 'application/json',
                // What the browser said it was sending, well past any
                // `post_max_size` a machine would be configured with.
                'CONTENT_LENGTH' => (string) (PlanWithAiLimits::iniBytes('post_max_size') + 1024),
            ]
        );

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'files_too_big');
        $this->assertSame([], $this->asked);
    }

    /**
     * ⚠️ THE ONE BILLED REFUSAL, AND IT IS NOT AN ERROR. A signed invoice asks
     * for no work, which is a true sentence — `ai.error_invalid`'s "check your
     * input" would blame material that was perfectly fine.
     */
    public function test_material_asking_for_no_work_is_told_so_in_this_surface_s_words(): void
    {
        $this->enableAi('{"tasks": []}');

        $response = $this->extractWith(['text' => 'Invoice 4412. Paid in full.']);

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'nothing_found');
        $response->assertJsonPath('message', __('app.ai_extract_nothing_found'));
    }

    // -------------------------------------------------------- the happy path

    public function test_it_proposes_tasks_and_writes_nothing(): void
    {
        $this->enableAi(json_encode(['tasks' => [
            [
                'title' => 'Book the hall',
                'description' => 'Before the end of the month.',
                'due_date' => '2026-09-30',
                'priority' => 'high',
                'section_id' => $this->sectionId,
                'label_ids' => [$this->labelId],
            ],
            ['title' => 'Write to the sponsors'],
        ]]));

        $before = DB::table('tasks')->count();

        $response = $this->extractWith(['text' => 'Minutes of the meeting.']);

        $response->assertOk();
        $response->assertJsonPath('success', true);
        $response->assertJsonPath('space_id', $this->spaceId);
        $response->assertJsonPath('tasks.0.title', 'Book the hall');
        $response->assertJsonPath('tasks.0.section_id', $this->sectionId);
        $response->assertJsonPath('tasks.0.label_ids.0', $this->labelId);
        $response->assertJsonPath('tasks.1.title', 'Write to the sponsors');

        // ⚠️ THE WHOLE CONTRACT OF THE PLAY. It suggests and stops; the reader's
        // kept rows go through the ordinary create afterwards.
        $this->assertSame($before, DB::table('tasks')->count());
    }

    /**
     * ⚠️ THE PANEL DRAWS ITS PICKERS FROM THE SAME LISTS THE MODEL WAS OFFERED,
     * so a reader correcting a proposal cannot choose a section this board does
     * not have — and the create cannot refuse what the panel let them pick.
     */
    public function test_the_answer_carries_the_board_s_own_vocabulary(): void
    {
        $this->enableAi('{"tasks": [{"title": "Book the hall"}]}');

        $response = $this->extractWith(['text' => 'Minutes.']);

        $response->assertJsonPath('sections.0.id', $this->sectionId);
        $response->assertJsonPath('labels.0.id', $this->labelId);
    }

    /**
     * ⚠️ THE DONE SECTION IS HELD BACK. Filing into one COMPLETES the task on
     * arrival — `TaskService::insert()` calls `markComplete()` when the section
     * says so — and a proposal that closed work the moment it was written down
     * is the one row a reviewer would never think to check.
     */
    public function test_a_done_section_is_neither_offered_nor_accepted(): void
    {
        $this->enableAi(json_encode(['tasks' => [
            ['title' => 'Book the hall', 'section_id' => $this->doneSectionId],
        ]]));

        $response = $this->extractWith(['text' => 'Minutes.']);

        $response->assertJsonMissing(['id' => $this->doneSectionId]);
        $response->assertJsonMissingPath('tasks.0.section_id');
        $this->assertStringNotContainsString('"Done"', $this->asked['user']);
    }

    /**
     * ⚠️ IDS ARE ACCEPTED, NEVER TRUSTED. A model that hallucinated another
     * board's column would otherwise hand the composer an id the create
     * refuses, one row at a time, after the whole list was approved.
     */
    public function test_an_id_from_outside_the_offered_list_does_not_survive(): void
    {
        $this->enableAi(json_encode(['tasks' => [
            ['title' => 'Book the hall', 'section_id' => 9191, 'label_ids' => [4242]],
        ]]));

        $response = $this->extractWith(['text' => 'Minutes.']);

        $response->assertOk();
        $response->assertJsonMissingPath('tasks.0.section_id');
        $response->assertJsonMissingPath('tasks.0.label_ids');
    }

    /**
     * ⚠️ A DROPPED `.docx` IS READ HERE AND REACHES THE PROMPT AS TEXT, because
     * the provider takes documents and images and not Word files. The PDF half
     * of that split is asserted in {@see \SentientOS\Tests\Unit\Tasks\TaskPlanExtractorTest}.
     */
    public function test_a_text_document_reaches_the_prompt_as_text(): void
    {
        $this->enableAi('{"tasks": [{"title": "Book the hall"}]}');

        $this->extractWith([
            'files' => [UploadedFile::fake()->createWithContent(
                'minutes.md',
                '# Minutes' . "\n" . 'Marta writes to the sponsors.'
            )],
        ])->assertOk();

        $this->assertStringContainsString('minutes.md', $this->asked['user']);
        $this->assertStringContainsString('Marta writes to the sponsors.', $this->asked['user']);
        $this->assertSame([], $this->asked['files']);
    }

    /**
     * ⚠️ A PDF GOES TO THE MODEL AS A FILE, never read into text here.
     * Anthropic reads one natively — layout, tables, a scanned page — and
     * anything this application did to it first would be a worse copy of that.
     */
    public function test_a_pdf_travels_as_a_file_rather_than_as_text(): void
    {
        $this->enableAi('{"tasks": [{"title": "Book the hall"}]}');

        $this->extractWith([
            'files' => [UploadedFile::fake()->create('brief.pdf', 12, 'application/pdf')],
        ])->assertOk();

        $this->assertCount(1, $this->asked['files']);
        $this->assertSame('application/pdf', $this->asked['files'][0]['media_type']);
        $this->assertSame('brief.pdf', $this->asked['files'][0]['name']);
    }

    public function test_the_route_answers_post_alone(): void
    {
        $methods = [];

        foreach (Route::getRoutes() as $route) {
            if ((string) $route->uri() === 'plan/extract') {
                $methods = $route->methods();
            }
        }

        $this->assertContains('POST', $methods);
        $this->assertNotContains('GET', $methods);
    }

    /** Every `AiAssistException` code `aiError()` can answer has a sentence in every locale. */
    public function test_every_ai_error_code_has_a_sentence_in_every_language(): void
    {
        foreach (['disabled', 'cap_reached', 'auth', 'rate_limit', 'overloaded', 'timeout', 'invalid', 'truncated', 'unknown'] as $code) {
            foreach (['en', 'it', 'es'] as $locale) {
                $this->assertNotSame('ai.error_' . $code, __('ai.error_' . $code, [], $locale), "{$locale}: ai.error_{$code}");
            }
        }
    }

    /**
     * ⚠️ EVERY REFUSAL SENTENCE EXISTS IN EVERY LANGUAGE. These are printed in
     * the panel rather than raised as a toast, so a missing one renders as its
     * own key on screen.
     */
    public function test_the_refusal_sentences_exist_in_every_language(): void
    {
        $keys = [
            'no_material', 'nothing_found', 'too_many_files',
            'file_too_big', 'files_too_big', 'file_unreadable', 'file_empty',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            foreach ($keys as $key) {
                $said = __('app.ai_extract_' . $key, [
                    'max' => 5,
                    'size' => 5,
                    'name' => 'brief.pdf',
                ], $locale);

                $this->assertNotSame('app.ai_extract_' . $key, $said, $key . ' in ' . $locale);
                // ⚠️ EVERY PLACEHOLDER FILLED. A `:name` a caller forgot to
                // supply renders as `:name` on screen, which is the one thing
                // these sentences must never do — they are the reader's only
                // account of what went wrong.
                $this->assertStringNotContainsString(':', $said, $key . ' in ' . $locale . ' has an unfilled placeholder');
            }
        }
    }

    // ------------------------------------------------------------- fixtures

    /**
     * Switch AI on, and put a stub host in front of the network.
     *
     * ⚠️ THE STUB IS A CONTAINER BINDING, which is the seam this surface has
     * and the two older ones do not: they build their own client from settings.
     * Nothing here reaches the network, and `$this->asked` is what the prompt
     * assertions read.
     *
     * ⚠️ THE STUB IS BOUND WHETHER OR NOT A REPLY WAS ASKED FOR, and that is
     * the whole point of the default. It used to return early when no reply was
     * given — which made every `assertSame([], $this->asked)` in this file
     * VACUOUS: no host was ever installed, so `asked` could not be populated
     * however the controller behaved. Five tests claiming to prove "nothing was
     * spent" would have gone on passing with the model called first.
     *
     * @param string $reply The model's raw text. The default is a well-formed
     *        answer, so a test that only wants the gate open need not care.
     * @return void
     */
    private function enableAi(string $reply = '{"tasks": [{"title": "Book the hall"}]}'): void
    {
        Settings::set('ai_tasks_enabled', '1');
        // The key is the environment's, not a setting — see AiSettings.
        config(['services.anthropic.key' => 'sk-test-key']);
        Settings::clearCache();
        // The reader has allowed Anthropic: the controller asks before anything is read — `AiConsentTest` owns the refusal.
        AiConsent::give((int) $this->reader->id);

        $seen = &$this->asked;

        $this->app->instance(HostAi::class, new class ($reply, $seen) implements HostAi {
            public function __construct(
                private readonly string $reply,
                private array &$seen,
            ) {
            }

            public function configured(): bool
            {
                return true;
            }

            public function available(): bool
            {
                return true;
            }

            public function complete(
                string $system,
                string $userText,
                int $maxTokens,
                string $surface,
                int $userId,
            ): array {
                $this->seen = [
                    'system' => $system,
                    'user' => $userText,
                    'surface' => $surface,
                    'files' => [],
                ];

                return ['text' => $this->reply, 'error' => null];
            }

            public function completeWithFiles(
                string $system,
                string $userText,
                array $files,
                int $maxTokens,
                string $surface,
                int $userId,
            ): array {
                $this->seen = [
                    'system' => $system,
                    'user' => $userText,
                    'surface' => $surface,
                    'files' => $files,
                ];

                return ['text' => $this->reply, 'error' => null];
            }

            public function spendThisMonthUsd(): float
            {
                return 0.0;
            }
        });
    }

    /**
     * @return \Illuminate\Testing\TestResponse
     */
    private function extract()
    {
        return $this->extractWith(['text' => 'Minutes of the meeting.']);
    }

    /**
     * @param array<string, mixed> $payload
     * @return \Illuminate\Testing\TestResponse
     */
    private function extractWith(array $payload)
    {
        AdminAuthService::clearCache();

        return $this->actingAs($this->reader)->post(
            '/plan/extract',
            array_merge(['space_id' => $this->spaceId], $payload),
            ['Accept' => 'application/json']
        );
    }

    /**
     * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — it
     * memoises the signed-in admin in a static that actingAs() does not clear.
     *
     * @param User $admin
     * @return \Illuminate\Testing\TestResponse
     */
    private function extractAs(User $admin)
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->post(
            '/plan/extract',
            ['space_id' => $this->spaceId, 'text' => 'Minutes of the meeting.'],
            ['Accept' => 'application/json']
        );
    }
}

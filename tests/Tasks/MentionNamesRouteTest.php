<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * GET /mentions/names — the names a pasted body's `<@id>` chips need.
 *
 * ⚠️ `MentionNames::forIds()` AND NOTHING ELSE: a stranger's id (no shared
 * workspace) is absent, exactly as it is from every render.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=md2 php vendor/bin/phpunit tests/Tasks/MentionNamesRouteTest.php
 */
final class MentionNamesRouteTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private User $reader;
    private User $mate;
    private User $stranger;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->reader = $this->admin('reader');
        $this->mate = $this->admin('mate');
        $this->stranger = User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => 'rival',
            'email' => 'rival@example.test',
            'full_name' => 'Rival Stranger',
        ]));
        app(TaskAccessService::class)->flush();
    }

    public function test_a_coworkers_id_answers_with_their_name(): void
    {
        $this->actingAs($this->reader)
            ->getJson('/mentions/names?ids=' . $this->mate->id)
            ->assertOk()
            ->assertExactJson(['success' => true, 'people' => [(string) $this->mate->id => 'Mate']]);
    }

    public function test_a_stranger_and_an_unknown_id_are_absent_and_the_answer_is_an_object(): void
    {
        $response = $this->actingAs($this->reader)
            ->getJson('/mentions/names?ids=' . $this->stranger->id . ',999999')
            ->assertOk();

        $this->assertStringContainsString('"people":{}', $response->getContent());
    }

    public function test_fifty_one_ids_are_refused(): void
    {
        $this->actingAs($this->reader)
            ->getJson('/mentions/names?ids=' . implode(',', range(1, 51)))
            ->assertStatus(422);
    }

    public function test_a_non_integer_is_refused(): void
    {
        $this->actingAs($this->reader)->getJson('/mentions/names?ids=abc')->assertStatus(422);
    }

    public function test_signed_out_is_sent_to_sign_in(): void
    {
        $this->get('/mentions/names?ids=1')->assertRedirect();
    }
}

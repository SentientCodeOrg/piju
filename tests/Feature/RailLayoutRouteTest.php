<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\RailLayout;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /preferences/rail` — the web's door onto the sidebar arrangement.
 *
 * It is the same write as the `profile.preferences` command and the PATCH
 * (`ProfileWrite::apply()` with `ProfileUpdateRequest::railLayoutRules()`), so
 * this pins only what is new about the transport: it stores for the SESSION's
 * person, normalises, forgets on a null, and refuses a wrong shape with 422.
 * `ProfileCommandApiTest` and `ApiProfileTest` hold the rest.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/RailLayoutRouteTest.php
 */
final class RailLayoutRouteTest extends TestCase
{
    use BuildsTaskSchema;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        $this->owner = $this->admin('rail-owner');
    }

    /** @param array<string, mixed> $body */
    private function save(array $body): TestResponse
    {
        return $this->actingAs($this->owner)->postJson('/preferences/rail', $body);
    }

    public function test_it_stores_the_layout_for_the_signed_in_person_and_normalises_it(): void
    {
        $this->save(['rail_layout' => ['order' => ['plan', 'mine', 'spaces', 'ghost'], 'more' => ['spaces', 'ghost']]])
            ->assertOk()
            ->assertJson(['success' => true]);

        $this->assertSame(
            ['order' => ['plan', 'spaces'], 'more' => ['spaces']],
            RailLayout::forUser((int) $this->owner->id)
        );
    }

    public function test_a_null_forgets_it_and_an_empty_body_changes_nothing(): void
    {
        $id = (int) $this->owner->id;

        $this->save(['rail_layout' => ['order' => ['plan'], 'more' => []]])->assertOk();
        $this->save([])->assertOk();
        $this->assertNotNull(RailLayout::forUser($id));

        $this->save(['rail_layout' => null])->assertOk();
        $this->assertNull(RailLayout::forUser($id));
    }

    public function test_a_wrong_shape_is_422_and_writes_nothing(): void
    {
        foreach ([
            'plan',
            ['order' => 'plan', 'more' => []],
            ['order' => [], 'more' => [], 'extra' => []],
            ['order' => [['plan']], 'more' => []],
            ['order' => ['plan', 'plan'], 'more' => []],
        ] as $bad) {
            $this->save(['rail_layout' => $bad])->assertUnprocessable();
        }

        $this->assertNull(RailLayout::forUser((int) $this->owner->id));
    }

    public function test_a_guest_is_refused(): void
    {
        $this->postJson('/preferences/rail', ['rail_layout' => null])->assertUnauthorized();
    }
}

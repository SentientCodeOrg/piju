<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\AppearancePreference;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `GET|PATCH /api/v1/appearance` — the look, shared with the desk.
 *
 * ⚠️ THE TEST THAT MATTERS IS THAT IT IS THE SAME ROW. Appearance is one key in
 * `task_preferences` ({@see AppearancePreference::SETTING_KEY}) holding eight
 * answers, and the whole point of this endpoint is that a phone writes THAT
 * row: dark chosen on a handset is dark on the laptop. A second store would
 * have passed every test about themes and failed the only promise being made.
 *
 * ⚠️ AND THAT A PARTIAL WRITE LEAVES THE OTHER ANSWERS ALONE. The row is
 * written whole — `remember()` takes all eight together — so an endpoint that
 * exposes one of them has to read the other seven and write them back, or
 * choosing a theme from a phone silently resets a density chosen at a desk.
 */
final class ApiAppearanceTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
    }


    private function show(): TestResponse
    {
        return $this->getJson('/api/v1/appearance', $this->headers());
    }

    /**
     * @param array<string, mixed> $body
     */
    private function edit(array $body): TestResponse
    {
        return $this->patchJson('/api/v1/appearance', $body, $this->headers());
    }

    public function test_a_reader_who_never_chose_gets_the_products_own_look(): void
    {
        $appearance = $this->show()->assertOk()->json('appearance');

        $this->assertSame(AppearancePreference::THEME_SYSTEM, $appearance['theme']);
        $this->assertSame(AppearancePreference::defaultAccent(), $appearance['accent']);
        $this->assertFalse($appearance['high_contrast']);
    }

    /**
     * ⚠️ `high_contrast` ROUND-TRIPS THE SAME ROW `theme`/`accent` DO — a
     * reader who turns it on at a desk expects it on the phone too.
     */
    public function test_it_writes_and_reads_back_high_contrast(): void
    {
        $this->edit(['high_contrast' => true])->assertOk()->assertJsonPath('appearance.high_contrast', true);

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertTrue($held['high_contrast']);
    }

    /** `postit_colour` round-trips the same row `high_contrast` does. */
    public function test_it_writes_and_reads_back_postit_colour(): void
    {
        $this->edit(['postit_colour' => 'pink'])->assertOk()->assertJsonPath('appearance.postit_colour', 'pink');

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertSame('pink', $held['postit_colour']);
    }

    public function test_it_names_every_postit_colour_the_product_offers(): void
    {
        $appearance = $this->show()->assertOk()->json('appearance');

        $this->assertSame(AppearancePreference::postitColours(), $appearance['postits']);
    }

    public function test_it_refuses_a_postit_colour_that_is_not_one(): void
    {
        $this->edit(['postit_colour' => 'chartreuse'])->assertStatus(422);
    }

    /** `text_size` round-trips the same row `postit_colour` does. */
    public function test_it_writes_and_reads_back_text_size(): void
    {
        $this->edit(['text_size' => 'large'])->assertOk()->assertJsonPath('appearance.text_size', 'large');

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertSame('large', $held['text_size']);
    }

    public function test_it_names_every_text_size_the_product_offers(): void
    {
        $appearance = $this->show()->assertOk()->json('appearance');

        $this->assertSame(AppearancePreference::TEXT_SIZES, $appearance['text_sizes']);
    }

    public function test_it_refuses_a_text_size_that_is_not_one(): void
    {
        $this->edit(['text_size' => 'huge'])->assertStatus(422);
    }

    /**
     * ⚠️ EITHER FIELD ALONE, AND THE OTHER FIVE SURVIVE — the same promise
     * `test_choosing_a_theme_leaves_the_accent_and_the_desk_settings_alone`
     * makes for theme/accent.
     */
    public function test_choosing_a_theme_leaves_high_contrast_alone(): void
    {
        app(AppearancePreference::class)->remember(
            (int) $this->owner->id,
            AppearancePreference::DENSITY_COMPACT,
            true,
            true,
            AppearancePreference::THEME_LIGHT,
            'amber',
            true
        );

        $this->edit(['theme' => 'dark'])->assertOk()->assertJsonPath('appearance.high_contrast', true);

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertTrue($held['high_contrast']);
    }

    /**
     * ⚠️ THE CHOICES TRAVEL WITH THE CHOICE, so a build already on somebody's
     * phone can name an accent added after it shipped rather than drawing a
     * blank where a swatch should be.
     */
    public function test_it_names_every_theme_and_every_accent_the_product_offers(): void
    {
        $appearance = $this->show()->assertOk()->json('appearance');

        $this->assertSame(AppearancePreference::THEMES, $appearance['themes']);
        $this->assertSame(AppearancePreference::accents(), $appearance['accents']);
    }

    public function test_it_writes_the_row_the_web_reads(): void
    {
        $this->edit(['theme' => 'dark', 'accent' => 'teal'])->assertOk();

        // Read back through the service the web's own tab uses, not through
        // this endpoint — the promise is that the two see one answer.
        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);

        $this->assertSame('dark', $held['theme']);
        $this->assertSame('teal', $held['accent']);
    }

    public function test_choosing_a_theme_leaves_the_accent_and_the_desk_settings_alone(): void
    {
        app(AppearancePreference::class)->remember(
            (int) $this->owner->id,
            AppearancePreference::DENSITY_COMPACT,
            true,
            true,
            AppearancePreference::THEME_LIGHT,
            'amber'
        );

        $this->edit(['theme' => 'dark'])->assertOk()->assertJsonPath('appearance.accent', 'amber');

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);

        $this->assertSame(AppearancePreference::DENSITY_COMPACT, $held['density']);
        $this->assertTrue($held['mute_colours']);
        $this->assertTrue($held['reduce_motion']);
        $this->assertSame('dark', $held['theme']);
    }

    /**
     * ⚠️ A 422 RATHER THAN A QUIET SUBSTITUTION. `normalize()` would answer a
     * typo with the default and the endpoint would say "saved" over a screen
     * that did not change — which is the failure a reader cannot diagnose.
     */
    public function test_it_refuses_a_theme_or_an_accent_that_is_not_one(): void
    {
        $this->edit(['theme' => 'sepia'])->assertStatus(422);
        $this->edit(['accent' => 'chartreuse'])->assertStatus(422);
    }

    /** `pure_black` round-trips the same row `high_contrast` does. */
    public function test_it_writes_and_reads_back_pure_black(): void
    {
        $this->edit(['pure_black' => true])->assertOk()->assertJsonPath('appearance.pure_black', true);

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertTrue($held['pure_black']);
    }

    /**
     * ⚠️ A PATCH WITHOUT IT LEAVES IT ALONE — the same partial-write promise
     * every other field on this row already keeps.
     */
    public function test_a_patch_without_pure_black_leaves_it_alone(): void
    {
        $this->edit(['pure_black' => true])->assertOk();

        $this->edit(['theme' => 'dark'])->assertOk()->assertJsonPath('appearance.pure_black', true);

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertTrue($held['pure_black']);
    }

    public function test_it_refuses_a_pure_black_that_is_not_a_boolean(): void
    {
        $this->edit(['pure_black' => 'sepia'])->assertStatus(422);
    }

    /** `density` round-trips the same row `text_size` does. */
    public function test_it_writes_and_reads_back_density(): void
    {
        $this->edit(['density' => 'compact'])->assertOk()->assertJsonPath('appearance.density', 'compact');

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertSame('compact', $held['density']);
    }

    public function test_it_refuses_a_density_that_is_not_one(): void
    {
        $this->edit(['density' => 'roomy'])->assertStatus(422);
    }

    /** `mute_colours` and `reduce_motion` round-trip the same row the rest do. */
    public function test_it_writes_and_reads_back_mute_colours_and_reduce_motion(): void
    {
        $this->edit(['mute_colours' => true, 'reduce_motion' => true])
            ->assertOk()
            ->assertJsonPath('appearance.mute_colours', true)
            ->assertJsonPath('appearance.reduce_motion', true);

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertTrue($held['mute_colours']);
        $this->assertTrue($held['reduce_motion']);
    }

    /**
     * ⚠️ EITHER FIELD ALONE, AND THE OTHER SEVEN SURVIVE — density in
     * particular must not reset mute_colours, reduce_motion or theme.
     */
    public function test_choosing_a_density_leaves_mute_colours_reduce_motion_and_theme_alone(): void
    {
        app(AppearancePreference::class)->remember(
            (int) $this->owner->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            true,
            true,
            AppearancePreference::THEME_LIGHT,
            'amber'
        );

        $this->edit(['density' => 'compact'])->assertOk()->assertJsonPath('appearance.density', 'compact');

        $held = app(AppearancePreference::class)->forAdmin((int) $this->owner->id);
        $this->assertSame('compact', $held['density']);
        $this->assertTrue($held['mute_colours']);
        $this->assertTrue($held['reduce_motion']);
        $this->assertSame(AppearancePreference::THEME_LIGHT, $held['theme']);
    }

    public function test_it_names_every_density_the_product_offers(): void
    {
        $appearance = $this->show()->assertOk()->json('appearance');

        $this->assertSame(AppearancePreference::DENSITIES, $appearance['densities']);
    }

    public function test_a_read_only_token_may_see_the_look_and_not_change_it(): void
    {
        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $headers = ['Authorization' => 'Bearer ' . $token];

        $this->getJson('/api/v1/appearance', $headers)->assertOk();
        $this->patchJson('/api/v1/appearance', ['theme' => 'dark'], $headers)->assertForbidden();
    }

    public function test_an_unauthenticated_caller_is_refused_both_ways(): void
    {
        $this->getJson('/api/v1/appearance')->assertUnauthorized();
        $this->patchJson('/api/v1/appearance', ['theme' => 'dark'])->assertUnauthorized();
    }
}

<?php

namespace Tests\Tasks;

use App\Models\HabitPreference;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * `/account/habits` — tracker on/off and the play-money currency.
 *
 * ⚠️ NOBODY TESTED THIS SCREEN AT ALL before this file. `HabitSettingsRequest`
 * is a classic form (`$respondsWithJson = false`): a validation failure is a
 * redirect back with the error bag, not a 422, so assertions here follow
 * {@see \Tests\Feature\SecuritySettingsTest}'s posture rather than the JSON
 * one most habit endpoints use.
 *
 * ⚠️ `enabled` AND `reminders_respect_quiet_hours` ARE BOTH CHECKBOXES —
 * `HabitSettingsRequest::trackerEnabled()` / `remindersRespectQuietHours()`
 * read `$this->boolean(...)`, which resolves an ABSENT key to `false`. That is
 * a genuinely different fact from "no preference row yet reads as enabled and
 * quiet-hours-respecting" ({@see \App\Services\HabitPreferences::defaults()})
 * — the first write a reader ever makes can turn both off by omission, the
 * same way an actual unchecked `<input type=checkbox>` would.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HabitSettingsTest.php
 */
final class HabitSettingsTest extends TestCase
{
    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();

        $this->reader = $this->makeUser('habits-settings@piju.test');
    }

    private function makeUser(string $email): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Habit Settings Reader',
            'full_name' => 'Habit Settings Reader',
            'email' => $email,
            'password' => bcrypt('password'),
            'timezone' => 'Europe/Rome',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::query()->findOrFail($id);
    }

    public function test_reward_currency_off_the_allowlist_is_rejected(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/habits', [
                'enabled' => '1',
                'reward_currency' => 'ZZZ',
            ])
            ->assertSessionHasErrors('reward_currency');

        $this->assertNull(
            HabitPreference::query()->where('user_id', $this->reader->id)->first(),
            'A rejected write must not create a preference row.',
        );
    }

    public function test_reminders_respect_quiet_hours_defaults_to_on_with_no_stored_preference(): void
    {
        $this->assertNull(HabitPreference::query()->where('user_id', $this->reader->id)->first());

        $this->actingAs($this->reader)
            ->get('/account/habits')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Habits')
                ->where('values.enabled', true)
                ->where('values.reward_currency', 'EUR')
                ->where('values.reminders_respect_quiet_hours', true));
    }

    public function test_unchecked_checkboxes_are_stored_as_false_despite_the_on_by_default_reading(): void
    {
        // Exactly what a browser sends for two unchecked checkboxes: neither
        // key is present at all.
        $this->actingAs($this->reader)
            ->post('/account/habits', [
                'reward_currency' => 'USD',
            ])
            ->assertRedirect();

        $prefs = HabitPreference::query()->where('user_id', $this->reader->id)->firstOrFail();

        $this->assertFalse((bool) $prefs->enabled);
        $this->assertFalse((bool) $prefs->reminders_respect_quiet_hours);
        $this->assertSame('USD', $prefs->reward_currency);
    }

    public function test_checked_checkboxes_are_stored_as_true(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/habits', [
                'enabled' => '1',
                'reward_currency' => 'GBP',
                'reminders_respect_quiet_hours' => '1',
            ])
            ->assertRedirect();

        $prefs = HabitPreference::query()->where('user_id', $this->reader->id)->firstOrFail();

        $this->assertTrue((bool) $prefs->enabled);
        $this->assertTrue((bool) $prefs->reminders_respect_quiet_hours);
        $this->assertSame('GBP', $prefs->reward_currency);
    }

    public function test_one_user_cannot_write_another_users_preferences(): void
    {
        $other = $this->makeUser('habits-settings-other@piju.test');

        HabitPreference::query()->create([
            'user_id' => $other->id,
            'enabled' => true,
            'reward_currency' => 'JPY',
            'reminders_respect_quiet_hours' => true,
        ]);

        $this->actingAs($this->reader)
            ->post('/account/habits', [
                'enabled' => '1',
                'reward_currency' => 'USD',
                'reminders_respect_quiet_hours' => '1',
            ])
            ->assertRedirect();

        $mine = HabitPreference::query()->where('user_id', $this->reader->id)->firstOrFail();
        $this->assertSame('USD', $mine->reward_currency);

        // The other user's row is untouched by a write scoped to the caller's
        // own id — there is no field in the request that could name it.
        $theirs = HabitPreference::query()->where('user_id', $other->id)->firstOrFail();
        $this->assertSame('JPY', $theirs->reward_currency);
        $this->assertTrue((bool) $theirs->enabled);
        $this->assertTrue((bool) $theirs->reminders_respect_quiet_hours);
    }
}

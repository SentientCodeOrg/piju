<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskNotificationPreferences;
use App\Services\TaskPreferences;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * What a stored notification matrix means when it does not mention an event.
 *
 * ⚠️ THIS REPLACES THREE FILES OF BACKFILL TESTS, AND THE SUBJECT THEY SHARED
 * IS GONE. `TaskReminderPreferenceBackfillTest`, `AddedToTaskPreferenceSeedTest`
 * and `TaskEmailBackfillTest` each drove a one-time data migration — seed the
 * `reminder` row from `assigned`, seed `added_to_task` the same way, switch the
 * mail channel on — and asserted what it wrote. Those migrations were squashed
 * into this product's baseline during the extraction, which is right: a
 * migration that repairs legacy rows has nothing to repair in a product whose
 * first row is written by the code that reads it.
 *
 * ⚠️ AND THEIR `migrate()` HAD ALREADY BEEN GUTTED, which is what made them
 * fail rather than disappear. Each one's body became "nothing to build — the
 * baseline migration owns the schema", so fifteen tests went on asserting the
 * effects of a migration nothing ran: `Undefined array key "reminder"`, on a
 * matrix nobody had added a reminder row to.
 *
 * What survives all three is the rule they were protecting from the other side:
 * a matrix is READ through {@see TaskNotificationPreferences::normalize()},
 * which starts from the defaults and overlays only what the row actually says.
 * That is why a missing event is answered rather than fatal, and it is the
 * behaviour every one of those migrations existed to avoid needing.
 */
final class NotificationMatrixDefaultsTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    /**
     * ⚠️ THE DEFAULTS, NOT THE NEIGHBOURING ROW. The backfill copied `assigned`
     * onto `reminder`, because somebody who had turned everything off in the
     * old screen must not be switched back on by a key they had never seen. A
     * matrix written by THIS product always carries every event — the screen
     * posts the whole grid — so the only way to reach a missing row now is a
     * hand-edited one, and the honest answer to that is the default.
     */
    public function test_an_event_the_matrix_does_not_mention_takes_the_default(): void
    {
        $stored = [
            'assigned' => ['internal' => false, 'email' => false, 'slack' => false],
        ];

        $matrix = TaskNotificationPreferences::normalize(json_encode($stored));
        $defaults = TaskNotificationPreferences::defaults();

        foreach (TaskNotificationPreferences::EVENTS as $event) {
            $this->assertArrayHasKey($event, $matrix, "{$event} is missing from a normalised matrix");
        }

        $this->assertSame($defaults['reminder'], $matrix['reminder']);
        $this->assertSame($defaults['added_to_task'], $matrix['added_to_task']);

        // And what the row DOES say is kept, channel by channel.
        $this->assertFalse($matrix['assigned']['internal']);
        $this->assertFalse($matrix['assigned']['email']);
    }

    /**
     * ⚠️ A CHANNEL THE ROW HALF-ANSWERS IS FILLED FROM THE DEFAULTS TOO, which
     * is the shape a hand-edited row most often has: somebody's export, an
     * older screen, a key added since.
     */
    public function test_a_row_that_names_one_channel_keeps_the_others(): void
    {
        $matrix = TaskNotificationPreferences::normalize(json_encode([
            'assigned' => ['email' => false],
        ]));

        $this->assertFalse($matrix['assigned']['email']);
        $this->assertSame(
            TaskNotificationPreferences::defaults()['assigned']['internal'],
            $matrix['assigned']['internal']
        );
    }

    /**
     * ⚠️ AND ANYTHING THAT IS NOT A MATRIX IS THE DEFAULTS, not a fatal. The
     * three files this replaces each had a test for it, because a value the
     * screen did not write — truncated JSON, an older shape, a bare word — is
     * exactly what a reader hits on the page that draws every switch.
     */
    public function test_a_value_that_is_not_a_matrix_reads_as_the_defaults(): void
    {
        foreach ([null, '', 'not json at all', json_encode('off'), json_encode([1, 2, 3])] as $raw) {
            $this->assertSame(
                TaskNotificationPreferences::defaults(),
                TaskNotificationPreferences::normalize($raw),
                'a value the screen never wrote did not read as the defaults'
            );
        }
    }

    /**
     * ⚠️ THROUGH THE STORE, NOT ONLY THROUGH THE FUNCTION. `preferences.value`
     * is `jsonb`, and the three files this replaces were written when it was a
     * text column holding bare words — half their failures were a stored `off`
     * coming back as `"off"`. This is the round trip the product actually makes.
     */
    public function test_a_matrix_survives_the_round_trip_through_preferences(): void
    {
        $user = $this->admin('reader');

        $matrix = TaskNotificationPreferences::defaults();
        $matrix['assigned']['email'] = false;

        DB::table(TaskPreferences::TABLE)->insert([
            'user_id' => (int) $user->id,
            'key' => 'notifications',
            'value' => json_encode($matrix),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $read = TaskNotificationPreferences::normalize(
            DB::table(TaskPreferences::TABLE)
                ->where('user_id', (int) $user->id)
                ->where('key', 'notifications')
                ->value('value')
        );

        $this->assertSame($matrix, $read);
    }
}

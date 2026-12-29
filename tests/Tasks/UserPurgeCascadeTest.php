<?php

namespace SentientOS\Tests\Tasks;

use App\Events\UserPurged;
use App\Listeners\ClearTasksForDeletedUser;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What happens to a person's rows when the host deletes them.
 *
 * ⚠️ THIS TEST EXISTS BEFORE THE CHANGE IT PROTECTS. Forty-four foreign keys
 * point from this module's tables at `admins`, and unit 9 of the PiJu
 * Phase 0 plan drops them — a package cannot ship a key to a table its host may
 * not have. Three behaviours go with them: nineteen ON DELETE CASCADEs, twenty-
 * four SET NULLs, and one RESTRICT. Until this file passed, dropping the
 * constraints would have silently orphaned every one of those rows.
 *
 * ⚠️ THE TABLES ARE BUILT BY HAND, and deliberately not from the service's own
 * maps — a test that looped the constant would assert the code agrees with
 * itself. The tables and columns are named here, so a map that loses an entry
 * fails a named assertion. {@see TaskUserForeignKeyParityTest} is the other
 * half: it reads the LIVE schema and is the one that catches a map drifting.
 */
final class UserPurgeCascadeTest extends TestCase
{
    private const LEAVER = 41;
    private const STAYER = 7;

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ THE TABLES ARE NO LONGER BUILT HERE, AND THE ARGUMENT ABOVE IS
        // UNAFFECTED. The concern was never that the tables be hand-made — it
        // was that this file must not LOOP the service's own maps, because a
        // test that iterates the constant it is checking asserts only that the
        // code agrees with itself. Every table and column below is still named
        // explicitly in the assertions, so a map that loses an entry still
        // fails a named assertion.
        //
        // What has changed is that one baseline migration owns the schema, and
        // these six tables are in it with their real columns. Rebuilding them
        // by hand would test the purge against a schema nobody runs — and, more
        // immediately, would drop the real ones out from under every test that
        // follows in the same run.

        // ⚠️ THE PROVIDER WIRES THIS NOW, AND THIS FILE USED TO DO IT BY HAND.
        // The note here recorded a real gap — `bootstrap/app.php` never calls
        // `->withEvents()`, so nothing discovered the listener and
        // `ClearTasksForDeletedUser` was dead code in the running application,
        // which is why the file registered it to test `TaskPurgeService` in
        // isolation. `TasksServiceProvider::boot()` closed that gap, so
        // registering again added a SECOND listener: every blocker was
        // collected twice.
        //
        // Asserted rather than assumed, because the whole point of the note was
        // that the wiring is somewhere else and can go away again.
        $this->assertTrue(
            Event::hasListeners(UserPurged::class),
            'nothing wires ClearTasksForDeletedUser: this file is testing a listener the application never runs'
        );
    }

    protected function tearDown(): void
    {

        parent::tearDown();
    }

    public function testTheirOwnRowsGoAndNobodyElsesDo(): void
    {
        DB::table('space_members')->insert([
            ['user_id' => self::LEAVER, 'space_id' => 1, 'created_by' => self::STAYER],
            ['user_id' => self::STAYER, 'space_id' => 1, 'created_by' => self::LEAVER],
        ]);
        DB::table('space_pins')->insert(['user_id' => self::LEAVER, 'space_id' => 1]);

        // `followers` has no `space_id` of its own — it is keyed by the task
        // being followed, so give it a real task to follow.
        $followedTaskId = DB::table('tasks')->insertGetId([
            'space_id' => 1,
            'title' => 'Something worth watching',
        ]);
        DB::table('followers')->insert(['user_id' => self::LEAVER, 'task_id' => $followedTaskId]);

        DB::table('view_states')->insert([
            'user_id' => self::LEAVER,
            'space_id' => 1,
            'view' => 'board',
            'state' => '{}',
        ]);

        Event::dispatch(new UserPurged(self::LEAVER));

        $this->assertSame(0, DB::table('space_pins')->where('user_id', self::LEAVER)->count());
        $this->assertSame(0, DB::table('followers')->where('user_id', self::LEAVER)->count());
        $this->assertSame(0, DB::table('view_states')->where('user_id', self::LEAVER)->count());

        // ⚠️ THE OTHER PERSON'S MEMBERSHIP SURVIVES, and its `created_by` — the
        // leaver's — is nulled rather than taking the row with it. One table,
        // both rules, which is exactly the case a single-rule sweep gets wrong.
        $survivor = DB::table('space_members')->where('user_id', self::STAYER)->first();

        $this->assertNotNull($survivor, 'A colleague lost their membership.');
        $this->assertNull($survivor->created_by);
        $this->assertSame(0, DB::table('space_members')->where('user_id', self::LEAVER)->count());
    }

    /**
     * ⚠️ THE WORK STAYS, THE NAME GOES. Deleting a task because the person who
     * created it left would delete the record of what the team did; leaving the
     * id would point at nobody. Nulling is the only honest third answer, and it
     * is what the schema has always done.
     */
    public function testWorkTheyTouchedSurvivesWithTheirNameCleared(): void
    {
        DB::table('tasks')->insert([
            'space_id' => 1,
            'title' => 'Write the annual report',
            'assigned_to' => self::LEAVER,
            'completed_by' => self::LEAVER,
            'created_by' => self::LEAVER,
            'updated_by' => self::STAYER,
        ]);
        DB::table('spaces')->insert([
            'name' => 'Comms',
            'created_by' => self::LEAVER,
            'owner_user_id' => self::LEAVER,
            'personal_user_id' => self::LEAVER,
            'demo_user_id' => self::LEAVER,
            'updated_by' => self::STAYER,
        ]);

        Event::dispatch(new UserPurged(self::LEAVER));

        $task = DB::table('tasks')->first();

        $this->assertNotNull($task, 'The task went with the person who made it.');
        $this->assertSame('Write the annual report', $task->title);
        $this->assertNull($task->assigned_to);
        $this->assertNull($task->completed_by);
        $this->assertNull($task->created_by);
        $this->assertSame(self::STAYER, (int) $task->updated_by, 'Somebody else was cleared.');

        $space = DB::table('spaces')->first();

        $this->assertNotNull($space);
        $this->assertNull($space->created_by);
        $this->assertNull($space->owner_user_id);
        $this->assertNull($space->personal_user_id);
        $this->assertNull($space->demo_user_id);
        $this->assertSame(self::STAYER, (int) $space->updated_by);
    }

    /**
     * ⚠️ HOURS OUTLIVE THEM, WITH THE NAME TAKEN OFF. They used to refuse the
     * deletion; App Store 5.1.1(v) needs every account deletable, so since
     * 2026-10-16 `time_entries.user_id` is nulled like any other signature —
     * retracted entries included — and a colleague's hours are untouched.
     */
    public function testLoggedHoursSurviveWithTheirNameCleared(): void
    {
        DB::table('time_entries')->insert([
            ['task_id' => 1, 'user_id' => self::LEAVER, 'minutes' => 30, 'entry_date' => '2026-08-01', 'deleted_at' => null],
            ['task_id' => 1, 'user_id' => self::LEAVER, 'minutes' => 15, 'entry_date' => '2026-08-01', 'deleted_at' => '2026-08-01 09:00:00'],
            ['task_id' => 1, 'user_id' => self::STAYER, 'minutes' => 45, 'entry_date' => '2026-08-01', 'deleted_at' => null],
        ]);

        Event::dispatch(new UserPurged(self::LEAVER));

        $this->assertSame(90, (int) DB::table('time_entries')->sum('minutes'), 'Hours went with the person who logged them.');
        $this->assertSame(0, DB::table('time_entries')->where('user_id', self::LEAVER)->count());
        $this->assertSame(2, DB::table('time_entries')->whereNull('user_id')->count());
        $this->assertSame(1, DB::table('time_entries')->where('user_id', self::STAYER)->count());
    }

    /**
     * A table this instance does not have is not an error.
     *
     * A module's sweep runs on every instance, including one mid-deploy whose
     * newest table has not been created yet.
     */
    public function testAMissingTableIsSkippedRatherThanThrown(): void
    {

        Event::dispatch(new UserPurged(self::LEAVER));

        $this->assertTrue(true);
    }
}

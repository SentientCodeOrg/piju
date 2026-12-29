<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * The auto-created personal board is called "Personal" (plan O10, P1c).
 *
 * ⚠️ THE NAME IS STORED, so the key alone renames nothing that exists. The
 * migration renames every personal board still carrying an old default, in
 * every workspace — and must touch nothing else: not a shared board that
 * happens to be called "My tasks", and not a personal board with any other
 * name.
 */
final class PersonalBoardNameTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private const MIGRATION = 'database/migrations/2026_09_29_120000_personal_board_is_personal.php';
    private const LONG_AGO = '2020-01-01 00:00:00+00';

    private User $owner;
    private int $second;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
        $this->second = $this->secondWorkspace('Second', $this->owner);
    }

    public function test_a_new_personal_board_is_personal_in_the_request_locale(): void
    {
        $spaces = app(TaskSpaceService::class);

        $this->assertSame('Personal', $spaces->personalFor((int) $this->owner->id)->name);

        app()->setLocale('it');
        $this->assertSame('Personale', $spaces->personalFor((int) $this->admin('italian')->id)->name);
    }

    public function test_the_migration_renames_only_personal_boards_with_an_old_default(): void
    {
        $id = (int) $this->owner->id;
        $renamer = (int) $this->admin('renamer')->id;
        $en = $this->board(TestCase::TENANT, 'My tasks', $id);
        $it = $this->board($this->second, 'I miei task', $id);
        $shared = $this->board(TestCase::TENANT, 'My tasks', null);
        $other = $this->board($this->second, 'My tasks, for real', null);
        // A personal board that somehow already has another name (the model
        // can write one, as `QuickAddOptionsTest` does): not a default, kept.
        $renamed = $this->board(TestCase::TENANT, 'Inbox', $renamer);

        $this->up();

        $after = $this->rows();
        $this->assertSame('Personal', $after[$en]->name);
        $this->assertSame('Personale', $after[$it]->name, 'each board is renamed in its own language');
        $this->assertGreaterThan(self::LONG_AGO, $after[$en]->updated_at, 'the feed must re-send the row');
        $this->assertGreaterThan(self::LONG_AGO, $after[$it]->updated_at);

        foreach ([$shared => 'My tasks', $other => 'My tasks, for real', $renamed => 'Inbox'] as $untouched => $name) {
            $this->assertSame($name, $after[$untouched]->name);
            $this->assertStringStartsWith('2020-01-01', (string) $after[$untouched]->updated_at, "board {$untouched} was touched");
        }

        $this->up();
        $this->assertEquals($after, $this->rows(), 'a second run changes nothing');

        TenantContext::apply([TestCase::TENANT], TestCase::TENANT);
        DB::table('space_members')->insert([
            'space_id' => $en, 'user_id' => $id, 'role' => 'owner', 'created_by' => $id, 'created_at' => now(),
        ]);
        $row = collect($this->sync()->assertOk()->json('spaces'))->firstWhere('id', $en);
        $this->assertSame('Personal', $row['name'] ?? null, 'the sync feed carries the new name');
    }

    private function board(int $tenant, string $name, ?int $personalFor): int
    {
        TenantContext::apply([$tenant], $tenant);

        return (int) DB::table('spaces')->insertGetId([
            'name' => $name, 'visibility' => 'private', 'personal_user_id' => $personalFor,
            'owner_user_id' => $personalFor ?? (int) $this->owner->id, 'created_by' => (int) $this->owner->id,
            'created_at' => self::LONG_AGO, 'updated_at' => self::LONG_AGO,
        ]);
    }

    /** Run `up()` from a console-like state: no workspace applied. */
    private function up(): void
    {
        TenantContext::clear();
        (require base_path(self::MIGRATION))->up();
    }

    /** @return array<int, object> every board in both workspaces, by id */
    private function rows(): array
    {
        TenantContext::apply([TestCase::TENANT, $this->second], TestCase::TENANT);

        return DB::table('spaces')->orderBy('id')->get(['id', 'name', 'updated_at'])->keyBy('id')->all();
    }
}

<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostAi;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiConsent;
use App\Services\Ai\ClaudeClient;
use App\Services\Ai\ClaudeResult;
use App\Support\Ai;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use App\Support\Settings;
use Tests\TestCase;

/**
 * Who pays for an assist, and what gets written down.
 *
 * ⚠️ THESE ASSERTIONS USED TO LIVE IN `TaskDayPlannerTest` AND
 * `TaskStepSuggesterTest`, and they moved here with the meter. The instance's
 * monthly AI cap is shared by eight modules — `AiUsage::withinCap()` sums
 * `ai_usage` with no module filter — so a module keeping its own meter would
 * let one instance spend its cap twice. The host owns the whole billed round
 * trip, and this is where that is held to.
 *
 * What stayed on the module side is the half only it can know: which surface
 * asked, and for whom.
 */
final class TasksAiMeterTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ THE TABLES ARE THE SCHEMA'S NOW, AND BUILDING THEM HERE WAS A
        // 42P07. This file created `ai_usage` and `settings` in setUp — the
        // Sentient OS pattern, where every fixture built the tables it used —
        // and the baseline migration owns both here, so every test in the file
        // died on "relation already exists" before reaching its subject.
        //
        // ⚠️ AND `ai_usage` HAS A `tenant_id` THE HAND-BUILT ONE DID NOT, which
        // is the point of the table in this product: spend is the
        // workspace's, and the superadmin page reads across them over the
        // reporting role. A fixture-built copy without it would have passed
        // while the real table's policy went unexercised.
        Settings::set('ai_tasks_enabled', '1');
        // ⚠️ THE KEY IS THE ENVIRONMENT'S — see AiSettings. Without one every
        // assertion below passes vacuously as 'disabled'.
        config(['services.anthropic.key' => 'test-key']);
        Settings::set('ai_monthly_cap_usd', '0');
        // The reader (7) has allowed Anthropic — `AiConsentTest` owns the refusal.
        $this->assertTrue(AiConsent::give(7));
    }

    protected function tearDown(): void
    {

        parent::tearDown();
    }

    /**
     * A host assist whose client answers from a script instead of the network.
     *
     * @param string|null $reply
     * @param AiAssistException|null $throw
     * @return HostAi
     */
    private function ai(?string $reply = 'ok', ?AiAssistException $throw = null): HostAi
    {
        return new class ($reply, $throw) extends Ai {
            public function __construct(
                private readonly ?string $reply,
                private readonly ?AiAssistException $throw,
            ) {
            }

            protected function client(string $apiKey, string $model, int $timeoutSeconds = 30): ClaudeClient
            {
                return new class ($apiKey, $model, $this->reply, $this->throw) extends ClaudeClient {
                    public function __construct(
                        string $key,
                        string $model,
                        private readonly ?string $reply,
                        private readonly ?AiAssistException $throw,
                    ) {
                        parent::__construct($key, $model);
                    }

                    public function complete(string $system, string $userText, int $maxTokens): ClaudeResult
                    {
                        if ($this->throw !== null) {
                            throw $this->throw;
                        }

                        return new ClaudeResult((string) $this->reply, 400, 200);
                    }
                };
            }
        };
    }

    public function testASuccessfulCallIsRecordedAgainstTheModuleSurfaceAndReader(): void
    {
        $result = $this->ai('the answer')->complete('sys', 'user', 500, 'auto_plan', 7);

        $this->assertSame('the answer', $result['text']);
        $this->assertNull($result['error']);

        $row = DB::table('ai_usage')->first();

        $this->assertSame(7, (int) $row->user_id);
        $this->assertSame('tasks', $row->module);
        // ⚠️ THE SURFACE COMES FROM THE MODULE and is written down verbatim.
        // The settings page reads spend per module and the cap reads it per
        // instance; a surface logged under another play's name makes both
        // unreadable.
        $this->assertSame('auto_plan', $row->surface);
        $this->assertSame(200, (int) $row->output_tokens);
    }

    /**
     * ⚠️ A TRUNCATED ANSWER IS A COMPLETED, FULLY BILLED CALL. Recording it is
     * what keeps the monthly cap in step with the bill.
     *
     * ⚠️ AND "BILLED" MEANS THE EXCEPTION CARRIES TOKENS, not that it has a
     * particular code — a failure raised with none cost nothing, and inventing
     * a cost for it would walk every instance's cap away from the real bill in
     * the expensive direction.
     */
    public function testOnlyAFailureThatCostMoneyIsRecorded(): void
    {
        $free = $this->ai(null, new AiAssistException('timeout'))
            ->complete('sys', 'user', 500, 'auto_plan', 7);

        $this->assertSame('timeout', $free['error']);
        $this->assertSame(0, DB::table('ai_usage')->count());

        $billed = $this->ai(null, new AiAssistException('truncated', 400, 1000))
            ->complete('sys', 'user', 500, 'break_into_steps', 7);

        $this->assertSame('truncated', $billed['error']);

        $row = DB::table('ai_usage')->first();

        $this->assertSame('tasks', $row->module);
        $this->assertSame('break_into_steps', $row->surface);
        $this->assertSame(1000, (int) $row->output_tokens);
    }

    /**
     * ⚠️ THE CAP REFUSES INSIDE THE CALL, not only in available(). A caller
     * that skipped the pre-check must not be able to overspend by skipping it.
     */
    public function testAtTheCapNothingIsSentAndNothingIsRecorded(): void
    {
        Settings::set('ai_monthly_cap_usd', '5');

        DB::table('ai_usage')->insert([
            'user_id' => 1,
            'module' => 'newsletter',
            'surface' => 'draft',
            'model' => 'claude-sonnet-5',
            'input_tokens' => 100,
            'output_tokens' => 100,
            'cost_usd' => 99.0,
        ]);

        $ai = $this->ai('never sent');

        $this->assertFalse($ai->available());

        $result = $ai->complete('sys', 'user', 500, 'auto_plan', 7);

        $this->assertSame('cap_reached', $result['error']);
        $this->assertSame('', $result['text']);
        $this->assertSame(1, DB::table('ai_usage')->count(), 'The refused call was billed.');
    }

    /**
     * ⚠️ ANOTHER MODULE'S SPEND CLOSES THIS ONE'S DOOR, which is the whole
     * argument for the meter living on the host: the row above belongs to
     * Newsletter, and Tasks is refused by it.
     */
    public function testTheModuleReportsItsOwnShareOfTheInstancesSpend(): void
    {
        DB::table('ai_usage')->insert([
            ['user_id' => 1, 'module' => 'newsletter', 'surface' => 'draft', 'model' => 'm',
             'input_tokens' => 1, 'output_tokens' => 1, 'cost_usd' => 3.0],
            ['user_id' => 1, 'module' => 'tasks', 'surface' => 'auto_plan', 'model' => 'm',
             'input_tokens' => 1, 'output_tokens' => 1, 'cost_usd' => 0.5],
        ]);

        $this->assertEqualsWithDelta(0.5, $this->ai()->spendThisMonthUsd(), 0.0001);
    }

    public function testAnInstanceWithTheModuleSwitchedOffRefusesWithoutCalling(): void
    {
        Settings::set('ai_tasks_enabled', '0');

        $ai = $this->ai('never sent');

        $this->assertFalse($ai->configured());
        $this->assertFalse($ai->available());
        $this->assertSame('disabled', $ai->complete('sys', 'user', 500, 'auto_plan', 7)['error']);
        $this->assertSame(0, DB::table('ai_usage')->count());
    }

    /**
     * ⚠️ BEING AT THE CAP IS NOT BEING UNCONFIGURED, and the two must not be
     * collapsed. `configured()` is the instance's 403 and is asked before this
     * module's two free 422s; the cap is a 429 asked after them, so a reader
     * with an empty day hears "there is nothing to plan into this day" rather
     * than "the monthly limit has been reached". Folding the cap into the gate
     * answered 403 to a capped reader, and PlannerAutoPlanTest caught it.
     */
    public function testAtTheCapTheInstanceIsStillConfigured(): void
    {
        Settings::set('ai_monthly_cap_usd', '5');

        DB::table('ai_usage')->insert([
            'user_id' => 1,
            'module' => 'tasks',
            'surface' => 'auto_plan',
            'model' => 'claude-sonnet-5',
            'input_tokens' => 100,
            'output_tokens' => 100,
            'cost_usd' => 99.0,
        ]);

        $ai = $this->ai('never sent');

        $this->assertTrue($ai->configured(), 'A capped instance is still set up.');
        $this->assertFalse($ai->available());
    }
}

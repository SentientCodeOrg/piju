<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\WaiverNotice;
use App\Services\NonprofitWaivers;
use App\Services\TenantProvisioner;
use App\Support\Locales;
use App\Support\PublicFacts;
use App\Support\Tenancy\PlanPrice;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Waivers;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The not-for-profit waiver, end to end: an admin applies with proof, a
 * superadmin grants or refuses, the price follows, the clock runs, and the
 * evidence stays inside the workspace it belongs to.
 *
 * ⚠️ THE ISOLATION CASES ARE THE POINT. The application row is tenant data
 * — an organisation's name, a registry number, a file — so an admin of another
 * workspace must read nothing of it through any route or any query on the
 * application connection. The reviewer reads it over reporting and writes the
 * decision to `tenants` through provisioning; both are asserted by what the
 * screens then show.
 */
class NonprofitWaiverTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private User $boss;
    private User $superadmin;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(NonprofitWaivers::DISK);
        Notification::fake();

        $this->boss = $this->tenantAdmin('boss');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 91, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true],
        ]);
        $this->superadmin = User::find(91);
    }

    private function application(array $overrides = []): array
    {
        return $overrides + [
            'tenant_id' => self::TENANT,
            'organisation_name' => 'Rete Felina APS',
            'country' => 'it',
            'registry' => 'RUNTS',
            'registration_number' => '123456',
            'note' => 'We look after strays.',
            'proof' => UploadedFile::fake()->create('estratto.pdf', 120, 'application/pdf'),
        ];
    }

    private function tenantRow(int $tenantId = self::TENANT): object
    {
        return DB::connection(Reporting::CONNECTION)->table('tenants')->where('id', $tenantId)->first();
    }

    // ── Applying ─────────────────────────────────────────────────────────

    public function test_an_admin_applies_and_the_workspace_is_pending_with_the_proof_on_the_private_disk(): void
    {
        $this->actingAs($this->boss)
            ->post('/workspace/nonprofit', $this->application())
            ->assertRedirect('/workspace?workspace=' . self::TENANT);

        $tenant = $this->tenantRow();
        $this->assertSame(Waivers::NONPROFIT, $tenant->waiver);
        $this->assertSame(Waivers::PENDING, $tenant->waiver_status);
        $this->assertNull($tenant->waiver_until);

        $row = DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')->where('tenant_id', self::TENANT)->first();
        $this->assertNotNull($row);
        $this->assertSame('Rete Felina APS', $row->organisation_name);
        $this->assertSame('IT', $row->country, 'The country is stored upper-case, whatever was typed.');
        $this->assertSame((int) $this->boss->id, (int) $row->user_id);
        $this->assertStringStartsWith('nonprofit/' . self::TENANT . '/', (string) $row->proof_path);
        Storage::disk(NonprofitWaivers::DISK)->assertExists((string) $row->proof_path);

        // ⚠️ REWRITTEN AGAINST THE PROPS. An Inertia response carries `waiver`
        // as escaped JSON, not markup with an id on it — `waiver.status` and
        // `waiver.stateLine` are the finished facts `waiver.blade.php`'s
        // `#workspace-nonprofit-pending` branch used to draw.
        $appliedAt = CarbonImmutable::parse((string) $row->created_at);

        $this->actingAs($this->boss)->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('waiver.status', Waivers::PENDING)
                ->where('waiver.stateLine', __('app.waiver_state_pending', [
                    'organisation' => 'Rete Felina APS',
                    'date' => $appliedAt->locale(app()->getLocale())->isoFormat('LL'),
                ])));

        Notification::assertSentTo($this->boss, WaiverNotice::class, static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::RECEIVED);
    }

    public function test_a_second_application_while_one_is_pending_is_refused(): void
    {
        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());

        $this->actingAs($this->boss)
            ->post('/workspace/nonprofit', $this->application())
            ->assertRedirect('/workspace?workspace=' . self::TENANT);

        $this->assertSame(1, DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')->count());
    }

    public function test_the_proof_must_be_a_document(): void
    {
        $this->actingAs($this->boss)
            ->from('/workspace')
            ->post('/workspace/nonprofit', $this->application([
                'proof' => UploadedFile::fake()->create('evil.html', 10, 'text/html'),
            ]))
            ->assertRedirect('/workspace')
            ->assertSessionHasErrors('proof');

        $this->assertSame(0, DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')->count());
    }

    public function test_a_member_and_a_guest_cannot_apply(): void
    {
        $member = $this->admin('bystander');

        $this->actingAs($member)
            ->post('/workspace/nonprofit', $this->application())
            ->assertForbidden();

        // A guest meets `tenant.admin` or `auth` first depending on the
        // priority list; either way they are not let in and nothing is written.
        $guest = $this->post('/workspace/nonprofit', $this->application());
        $this->assertContains($guest->getStatusCode(), [302, 403]);

        $this->assertSame(0, DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')->count());
    }

    /**
     * ⚠️ THE ISOLATION CASE. An admin of another workspace reads none of it —
     * not the row, not the state, not the file.
     */
    public function test_an_admin_of_another_workspace_sees_nothing_of_the_application(): void
    {
        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 93, 'name' => 'Other', 'email' => 'other@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);
        $other = (new TenantProvisioner())->workspace('Other Org', ownerId: 93);
        $otherAdmin = User::find(93);

        // ⚠️ REWRITTEN AGAINST THE PROPS, AND NOT AS `->where('waiver.mayApply',
        // false)` — that would be WRONG here: $other has never applied, is not
        // personal, and $otherAdmin runs it, so `mayApply` is actually TRUE
        // (a fresh workspace may always apply). The isolation claim is that
        // this response carries NOTHING of the boss's application at all —
        // `waiver.status` (and everything derived from it) is null, because
        // `NonprofitWaivers::stateFor($other)` finds zero rows for $other's
        // own id, never a leaked row from a different tenant.
        $this->actingAs($otherAdmin)->get('/workspace?workspace=' . $other)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('waiver.status', null)
                ->where('waiver.stateLine', null)
                ->where('waiver.note', null));

        TenantContext::apply(TenantContext::membershipsFor(93), $other);
        $this->assertSame(0, DB::table('nonprofit_applications')->count(), 'RLS lets another workspace read the application.');

        // And the superadmin's proof route is not theirs.
        $this->actingAs($otherAdmin)->get('/system/non-profits/' . self::TENANT . '/proof')->assertForbidden();
        $this->actingAs($otherAdmin)->get('/system/non-profits')->assertForbidden();
    }

    // ── Deciding ─────────────────────────────────────────────────────────

    public function test_a_superadmin_sees_the_queue_downloads_the_proof_and_grants(): void
    {
        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());

        // ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE — see
        // dev-docs/2026-09-05-pijuapp-react-frontend.md §7. Reading `rows`
        // is the assertion that means what the old `assertSee` calls meant:
        // that this application is on the page, at this tenant's row.
        $this->actingAs($this->superadmin)->get('/system/non-profits')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Nonprofits')
                ->has('rows', 1)
                ->where('rows.0.tenantId', self::TENANT)
                ->where('rows.0.organisation', 'Rete Felina APS')
                ->where('rows.0.registry', 'RUNTS')
                ->where('rows.0.number', '123456'));

        $this->actingAs($this->superadmin)->get('/system/non-profits/' . self::TENANT . '/proof')
            ->assertOk()
            ->assertDownload('estratto.pdf');

        $this->actingAs($this->superadmin)
            ->post('/system/non-profits/' . self::TENANT . '/grant', ['months' => Waivers::MONTHS])
            ->assertRedirect('/system/non-profits');

        $tenant = $this->tenantRow();
        $this->assertSame(Waivers::GRANTED, $tenant->waiver_status);
        $this->assertSame(Waivers::PLAN, $tenant->plan, 'A granted waiver puts the workspace on the waiver plan.');
        $this->assertNull($tenant->max_teams, 'Max has no team ceiling; the limits follow the plan.');
        $this->assertNotNull($tenant->waiver_decided_at);

        $until = CarbonImmutable::parse((string) $tenant->waiver_until);
        $this->assertTrue($until->between(
            CarbonImmutable::now()->addMonths(Waivers::MONTHS)->subDay(),
            CarbonImmutable::now()->addMonths(Waivers::MONTHS)->addDay(),
        ));

        $this->assertSame(0, PlanPrice::for($tenant), 'A waived workspace pays nothing.');
        $this->assertSame(Plans::price(Waivers::PLAN), PlanPrice::for(['plan' => Waivers::PLAN]), 'The catalogue is unchanged.');

        // Both tabs say so — the same `waiverProp()` call, so they cannot
        // disagree. Payments forces `mayApply` false regardless of state.
        $grantedLine = __('app.waiver_state_granted', [
            'organisation' => 'Rete Felina APS',
            'until' => $until->locale(app()->getLocale())->isoFormat('LL'),
        ]);

        $this->actingAs($this->boss)->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('waiver.status', Waivers::GRANTED)
                ->where('waiver.stateLine', $grantedLine));

        $this->actingAs($this->boss)->get('/workspace/payments')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Payments')
                ->where('waiver.status', Waivers::GRANTED)
                ->where('waiver.stateLine', $grantedLine)
                ->where('waiver.mayApply', false));

        Notification::assertSentTo($this->boss, WaiverNotice::class, static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::GRANTED);
    }

    public function test_a_refusal_needs_a_note_and_the_applicant_reads_it(): void
    {
        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());
        $planBefore = $this->tenantRow()->plan;

        $this->actingAs($this->superadmin)
            ->post('/system/non-profits/' . self::TENANT . '/refuse', ['note' => ''])
            ->assertRedirect('/system/non-profits');
        $this->assertSame(Waivers::PENDING, $this->tenantRow()->waiver_status, 'No note, no refusal.');

        $this->actingAs($this->superadmin)
            ->post('/system/non-profits/' . self::TENANT . '/refuse', ['note' => 'The registry number does not resolve.'])
            ->assertRedirect('/system/non-profits');

        $this->assertSame(Waivers::REFUSED, $this->tenantRow()->waiver_status);
        $this->assertSame($planBefore, $this->tenantRow()->plan, 'A refusal moves no plan.');

        $decidedAt = CarbonImmutable::parse((string) $this->tenantRow()->waiver_decided_at);

        $this->actingAs($this->boss)->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('waiver.status', Waivers::REFUSED)
                ->where('waiver.stateLine', __('app.waiver_state_refused', [
                    'date' => $decidedAt->locale(app()->getLocale())->isoFormat('LL'),
                ]))
                ->where('waiver.note', 'The registry number does not resolve.')
                // Refused may apply again.
                ->where('waiver.mayApply', true));

        Notification::assertSentTo($this->boss, WaiverNotice::class, static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::REFUSED);
    }

    // ── The language each admin reads in ────────────────────

    /**
     * ⚠️ THE DECISION IS TAKEN BY SOMEBODY IN NEITHER WORKSPACE, WHICH IS THE
     * WHOLE POINT OF THIS TEST. `settings` is RLS-protected, so the workspace's
     * own language is invisible on the request connection to a superadmin who
     * is a member of nothing — the fallback would answer `config('app.locale')`
     * and the Italian workspace's admins would read an English letter, with no
     * error anywhere to say so. The lookup goes over `pgsql_reporting` for the
     * same reason the recipient list already does.
     *
     * ⚠️ AND THE SECOND ADMIN IS NOT DECORATION. A workspace language is a
     * DEFAULT, never an override: somebody who HAS chosen keeps their own, and
     * a fix that reached for the workspace first would pass the assertion above
     * and break that one.
     */
    public function test_an_admin_who_chose_no_language_reads_the_waiver_letter_in_the_workspaces(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        DB::table('settings')->insert([
            'tenant_id' => self::TENANT,
            'setting_key' => Locales::SETTING,
            'setting_value' => 'it',
            'updated_at' => now(),
        ]);

        $chose = $this->tenantAdmin('elena');
        DB::table('users')->where('id', (int) $chose->id)->update(['language_preference' => 'es']);

        $this->assertNull(
            $this->boss->language_preference,
            'The fixture admin has chosen no language; that is what this test is about.'
        );
        $this->assertSame(
            'en',
            (string) config('app.locale'),
            'The installation default has to differ from the workspace language, or this proves nothing.'
        );

        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());

        $this->actingAs($this->superadmin)
            ->post('/system/non-profits/' . self::TENANT . '/grant', ['months' => Waivers::MONTHS])
            ->assertRedirect('/system/non-profits');

        Notification::assertSentTo(
            $this->boss,
            WaiverNotice::class,
            static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::GRANTED && $n->locale === 'it',
        );

        Notification::assertSentTo(
            $chose,
            WaiverNotice::class,
            static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::GRANTED && $n->locale === 'es',
        );
    }

    /**
     * ⚠️ THE SENTENCE, NOT THE TAG. The test above proves the notice was
     * ADDRESSED in Italian — `->locale('it')`; this one builds the mail the way
     * the mail channel does and reads the subject back, because "the letter is
     * in the workspace's language" is a claim about the words. A `locale`
     * property that nothing renders under would satisfy the assertion above and
     * still post an English letter.
     *
     * ⚠️ AND THE RECIPIENT IS THE SHAPE THE `/system` SECTION KEEPS PRODUCING:
     * somebody who has chosen no language, in a workspace the person pressing
     * the button is not a member of. `settings` is RLS-protected, so the
     * workspace's language is invisible on the superadmin's own connection —
     * {@see \App\Support\Locales::forPeopleOverReporting()} is what crosses,
     * and without it every assertion below reads English and nothing logs it.
     */
    public function test_the_letter_a_superadmin_sends_is_built_in_the_workspaces_language(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        DB::table('settings')->insert([
            'tenant_id' => self::TENANT,
            'setting_key' => Locales::SETTING,
            'setting_value' => 'it',
            'updated_at' => now(),
        ]);

        $this->assertNull(
            $this->boss->language_preference,
            'The fixture admin has chosen no language; that is what this test is about.'
        );
        $this->assertSame(
            'en',
            (string) config('app.locale'),
            'The installation default has to differ from the workspace language, or this proves nothing.'
        );

        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());

        $this->actingAs($this->superadmin)
            ->post('/system/non-profits/' . self::TENANT . '/grant', ['months' => Waivers::MONTHS])
            ->assertRedirect('/system/non-profits');

        $sent = null;

        Notification::assertSentTo(
            $this->boss,
            WaiverNotice::class,
            static function (WaiverNotice $notice) use (&$sent): bool {
                if ($notice->kind !== WaiverNotice::GRANTED) {
                    return false;
                }

                $sent = $notice;

                return true;
            },
        );

        $this->assertNotNull($sent);
        $this->assertSame('it', $sent->locale);

        // What `Illuminate\Notifications\NotificationSender` does around
        // `toMail()` for a notification carrying a locale, and the only reason
        // the strings inside it resolve to anything but the app default.
        $was = app()->getLocale();
        app()->setLocale((string) $sent->locale);

        try {
            $mail = $sent->toMail($this->boss);
        } finally {
            app()->setLocale($was);
        }

        // The name the letter carries is read over reporting by the service;
        // this reads it back the ordinary way so the assertion is about the
        // LANGUAGE and not about a fixture's spelling.
        TenantContext::apply([self::TENANT], self::TENANT);
        $name = (string) DB::table('tenants')->where('id', self::TENANT)->value('name');

        $this->assertSame(
            __('app.waiver_mail_subject_granted', ['workspace' => $name], 'it'),
            (string) $mail->subject,
        );
        $this->assertNotSame(
            __('app.waiver_mail_subject_granted', ['workspace' => $name], 'en'),
            (string) $mail->subject,
            'The letter was built in the installation default: the workspace language never crossed.'
        );
    }

    // ── The clock ────────────────────────────────────────────────────────

    public function test_the_expiry_command_expires_reminds_and_purges_the_proof(): void
    {
        $this->actingAs($this->boss)->post('/workspace/nonprofit', $this->application());
        $path = (string) DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')->where('tenant_id', self::TENANT)->value('proof_path');

        app(NonprofitWaivers::class)->grant(self::TENANT, CarbonImmutable::now()->addDays(30));

        // Within the notice window: reminded once.
        Artisan::call('piju:waivers-remind');
        Notification::assertSentTo($this->boss, WaiverNotice::class, static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::EXPIRING);
        $this->assertNotNull($this->tenantRow()->waiver_reminded_at);

        Artisan::call('piju:waivers-remind');
        $this->assertSame(1, count(array_filter(
            Notification::sent($this->boss, WaiverNotice::class)->all(),
            static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::EXPIRING,
        )), 'Reminded twice.');

        // Not yet due: nothing expires, the proof stays.
        Artisan::call('piju:waivers-expire');
        $this->assertSame(Waivers::GRANTED, $this->tenantRow()->waiver_status);
        Storage::disk(NonprofitWaivers::DISK)->assertExists($path);

        // Past the date, and past proof retention.
        DB::connection('pgsql_provisioning')->table('tenants')->where('id', self::TENANT)->update([
            'waiver_until' => CarbonImmutable::now()->subDay(),
            'waiver_decided_at' => CarbonImmutable::now()->subDays(Waivers::PROOF_RETENTION_DAYS + 1),
        ]);

        Artisan::call('piju:waivers-expire');

        $tenant = $this->tenantRow();
        $this->assertSame(Waivers::EXPIRED, $tenant->waiver_status);
        $this->assertSame(Waivers::PLAN, $tenant->plan, 'Nothing is removed to make a workspace fit; the price returns to the catalogue.');
        $this->assertSame(Plans::price(Waivers::PLAN), PlanPrice::for($tenant));

        Notification::assertSentTo($this->boss, WaiverNotice::class, static fn (WaiverNotice $n): bool => $n->kind === WaiverNotice::EXPIRED);

        // The purge ran inside the workspace's context, so the path is nulled.
        Storage::disk(NonprofitWaivers::DISK)->assertMissing($path);
        $this->assertNull(DB::connection(Reporting::CONNECTION)->table('nonprofit_applications')->where('tenant_id', self::TENANT)->value('proof_path'));

        // Expired may apply again.
        $this->actingAs($this->boss)->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('waiver.status', Waivers::EXPIRED)
                ->where('waiver.mayApply', true));
    }

    // ── The page grows with the feature ──────────────────────────────────

    public function test_the_public_pages_now_say_to_apply_from_settings(): void
    {
        $this->assertTrue(PublicFacts::all('en')['applyShipped']);
    }
}

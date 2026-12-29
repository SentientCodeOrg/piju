<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TimezonePreference;
use App\Support\BrowserTimezone;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The zone the browser reports, on its way into `users.timezone`.
 *
 * ⚠️ THIS IS AN UNTRUSTED STRING ON THE ONE HOST A STRANGER CAN POST TO, and
 * the interesting cases are all about what happens to a bad one: it is dropped,
 * and the account is made or the session started anyway. A registration that
 * 422s because a privacy extension blanked `Intl` is an account lost over a
 * display preference.
 *
 * ⚠️ AND ABOUT WHAT HAPPENS TO A GOOD ONE THE SECOND TIME. A laptop carried to
 * a conference must not silently rewrite the zone somebody chose on their
 * profile, which it would on the next sign-in from that hotel — UNLESS the
 * reader has said otherwise, once explicitly (`consent: true`) or standingly
 * ({@see TimezonePreference}). Both consenting paths are covered here too,
 * beside the still-standing default they carve an exception into.
 */
final class BrowserTimezoneTest extends TestCase
{
    /**
     * ⚠️ AN OFFSET IS NOT A ZONE, and `new DateTimeZone('+02:00')` accepts one
     * happily — which is why the shape is checked before PHP is asked. Stored,
     * it would be a clock that never moves for summer time: right for half the
     * year and an hour out for the other half, with nothing to say which half.
     */
    public function testWhatIsAcceptedAndWhatIsDropped(): void
    {
        $this->assertSame('Europe/Rome', BrowserTimezone::clean('Europe/Rome'));
        $this->assertSame('UTC', BrowserTimezone::clean('UTC'));
        $this->assertSame('America/Argentina/Buenos_Aires', BrowserTimezone::clean('America/Argentina/Buenos_Aires'));
        // A backward-compatible name an older engine still reports. PHP knows
        // it, every date function here takes it, so it is kept.
        $this->assertSame('Asia/Calcutta', BrowserTimezone::clean('Asia/Calcutta'));
        $this->assertSame('Europe/Rome', BrowserTimezone::clean('  Europe/Rome  '));

        $this->assertNull(BrowserTimezone::clean('+02:00'), 'An offset was taken for a zone.');
        $this->assertNull(BrowserTimezone::clean('Europe/Atlantis'));
        $this->assertNull(BrowserTimezone::clean('<script>alert(1)</script>'));
        $this->assertNull(BrowserTimezone::clean('Europe/Rome; drop table users'));
        $this->assertNull(BrowserTimezone::clean(''));
        $this->assertNull(BrowserTimezone::clean(null));
        $this->assertNull(BrowserTimezone::clean(['Europe/Rome']));
        $this->assertNull(BrowserTimezone::clean(str_repeat('a/b', 40)));
    }

    /**
     * ⚠️ `Etc/GMT-2` IS AN OFFSET WEARING A ZONE'S SHAPE — a word, a slash, a
     * word — and {@see BrowserTimezone::clean()} LETS IT THROUGH ON PURPOSE.
     * What a fixed offset costs depends on what it would be written over, and
     * `clean()` cannot see that: filling an empty column with `Etc/GMT` beats
     * leaving the reader to `piju.timezone` guessing a country, and that is
     * the only thing {@see BrowserTimezone::remember()} can ever do with one.
     *
     * ⚠️ AND A ROUND SPENT REFUSING IT HERE BROKE EXACTLY THAT. `/etc/localtime`
     * pointing at `Etc/GMT` is a real Linux desktop and a real container, and
     * CLDR's `windowsZones.xml` maps the Windows "UTC" id to the same name —
     * refused, the column stayed null and `learn-timezone.js` re-POSTed the
     * same string on every page load for the life of the account.
     *
     * ⚠️ `Etc/Unknown` IS STILL NOTHING, for a different reason: it is not in
     * tzdata at all, so `new DateTimeZone()` throws and `clean()` drops it
     * without any of this being consulted.
     */
    public function testAFixedOffsetIsKeptForTheColumnThatIsEmpty(): void
    {
        $this->assertSame('Etc/GMT', BrowserTimezone::clean('Etc/GMT'));
        $this->assertSame('Etc/GMT-2', BrowserTimezone::clean('Etc/GMT-2'));
        $this->assertSame('Etc/GMT+5', BrowserTimezone::clean('Etc/GMT+5'));
        $this->assertSame('Etc/UTC', BrowserTimezone::clean('Etc/UTC'));
        $this->assertSame('Etc/Greenwich', BrowserTimezone::clean('Etc/Greenwich'));

        $this->assertNull(BrowserTimezone::clean('Etc/Unknown'), 'An ICU that cannot resolve the host was believed.');

        $blank = $this->personWithZone(null);

        BrowserTimezone::remember($blank, 'Etc/GMT');

        $this->assertSame(
            'Etc/GMT',
            $this->zoneOf($blank),
            'A machine whose /etc/localtime points at Etc/GMT was left with no zone at all.'
        );

        // ⚠️ AND THE CONSENTING DOOR FILLS A NULL WITH ONE TOO, because
        // `ProfileController::timezone()` routes EVERY post through it once
        // `timezone_auto` is on — `learn-timezone.js`'s fill-a-null post
        // included. A hard refusal there strands a reader with the preference
        // on and an empty column in the same loop.
        $alsoBlank = $this->personWithZone(null);

        BrowserTimezone::rememberConsented($alsoBlank, 'Etc/GMT-2');

        $this->assertSame('Etc/GMT-2', $this->zoneOf($alsoBlank), 'Consent refused to fill an empty column.');
    }

    /**
     * ⚠️ THE RULE IS TZDATA'S, NOT A PREFIX AND NOT A LIST OF NAMES. The round
     * before this one refused everything under `Etc/` bar a hand-carved
     * `Etc/UTC`, on the stated grounds that nothing under there is a place and
     * that `Etc/Greenwich` "names a place whose real zone moves for summer
     * time". Both halves were false. `Etc/GMT`, `Etc/GMT0`, `Etc/GMT-0`,
     * `Etc/GMT+0`, `Etc/UCT`, `Etc/Universal`, `Etc/Zulu` and `Etc/Greenwich`
     * are every one of them a zero-offset link with no transitions —
     * arithmetically the same clock as the one zone that was kept — and a name
     * rule could say nothing at all about a fixed offset filed anywhere else.
     *
     * What is actually being refused is a clock that never moves for summer
     * time and is not UTC, and the zone itself answers that: its offset is the
     * same at every instant tzdata knows about. This walks PHP's OWN list and
     * checks both directions of that classification against the real write, so
     * a tzdata update that adds a fixed offset — or stops one being fixed — is
     * covered the day it lands.
     *
     * ⚠️ AND IT IS ONLY THE OVERWRITE THAT IS REFUSED. The chosen zone here is
     * a real place, so every fixed offset must leave it standing; the same
     * value against a null column is {@see testAFixedOffsetIsKeptForTheColumnThatIsEmpty()}.
     *
     * ⚠️ THE `$transitions` READ IN THIS LOOP IS THE WHOLE POINT OF THE LOOP,
     * AND IT IS NOT THE SAME CODE THE WRITE RUNS. It is the full, unbounded
     * `getTransitions()` — the definition of the rule — while
     * `BrowserTimezone::isFixedOffsetAwayFromUtc()` now answers it from four
     * sampled instants, because materialising 171 arrays for `Europe/Rome` to
     * produce one boolean was costing 43 µs on every consenting write. So this
     * walks all 598 identifiers and asserts the cheap answer against the
     * expensive one, zone by zone: the day a tzdata release makes them
     * disagree, this fails rather than somebody's real zone being quietly
     * refused. Keep it walking the whole list.
     */
    public function testEveryFixedOffsetIsRefusedTheOverwrite(): void
    {
        $person = $this->personWithZone('Pacific/Auckland');
        $refused = [];
        $taken = 0;

        foreach (\DateTimeZone::listIdentifiers(\DateTimeZone::ALL_WITH_BC) as $identifier) {
            // A name `clean()` will not take never reaches the write at all —
            // the abbreviation-only zones (`CET`, `GMT`, `EST5EDT`) have no
            // slash in them and are refused on their shape.
            if (BrowserTimezone::clean($identifier) === null) {
                continue;
            }

            $transitions = (new \DateTimeZone($identifier))->getTransitions();
            $offsets = is_array($transitions) ? array_unique(array_column($transitions, 'offset')) : [];
            $fixedAwayFromUtc = count($offsets) === 1 && (int) reset($offsets) !== 0;

            DB::table('users')->where('id', $person)->update(['timezone' => 'Pacific/Auckland']);

            BrowserTimezone::rememberConsented($person, $identifier);

            if ($fixedAwayFromUtc) {
                $refused[] = $identifier;

                $this->assertSame(
                    'Pacific/Auckland',
                    $this->zoneOf($person),
                    $identifier . ' is a clock that never moves for summer time, and it replaced a chosen place.'
                );

                continue;
            }

            $taken++;

            $this->assertSame(
                $identifier,
                $this->zoneOf($person),
                $identifier . ' is a real zone, and consent to follow the device would not take it.'
            );
        }

        // ⚠️ THE COUNT IS PINNED EXACTLY, AND SO IS WHAT IS IN IT. Twenty-six
        // of PHP's 598 identifiers are a fixed offset away from UTC, all of
        // them `Etc/GMT±1..14` — no place, and no spelling of UTC. A cheaper
        // implementation of the rule that caught 27 would be refusing
        // somebody's real zone, and one that caught 25 would be storing a
        // clock that never moves for summer time over a chosen place. If a
        // tzdata release genuinely adds one, this is the line to change, on
        // purpose, with the new name read out of the failure message.
        sort($refused);

        $this->assertSame(
            [
                'Etc/GMT+1', 'Etc/GMT+10', 'Etc/GMT+11', 'Etc/GMT+12', 'Etc/GMT+2', 'Etc/GMT+3', 'Etc/GMT+4',
                'Etc/GMT+5', 'Etc/GMT+6', 'Etc/GMT+7', 'Etc/GMT+8', 'Etc/GMT+9', 'Etc/GMT-1', 'Etc/GMT-10',
                'Etc/GMT-11', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14', 'Etc/GMT-2', 'Etc/GMT-3', 'Etc/GMT-4',
                'Etc/GMT-5', 'Etc/GMT-6', 'Etc/GMT-7', 'Etc/GMT-8', 'Etc/GMT-9',
            ],
            $refused,
            'The set of zones refused the overwrite moved.'
        );

        $this->assertCount(26, $refused, 'The Etc/GMT±n family stopped being refused.');
        $this->assertGreaterThan(400, $taken, 'A rule meant for 26 zones started catching real places.');

        foreach (['Etc/GMT-2', 'Etc/GMT+5', 'Etc/GMT-14'] as $offset) {
            DB::table('users')->where('id', $person)->update(['timezone' => 'Pacific/Auckland']);
            BrowserTimezone::rememberConsented($person, $offset);
            $this->assertSame('Pacific/Auckland', $this->zoneOf($person), $offset . ' overwrote a chosen place.');
        }

        foreach (['Etc/UTC', 'Etc/GMT', 'Etc/Greenwich', 'Etc/Zulu', 'UTC', 'Europe/Rome', 'Asia/Kolkata'] as $clock) {
            DB::table('users')->where('id', $person)->update(['timezone' => 'Pacific/Auckland']);
            BrowserTimezone::rememberConsented($person, $clock);
            $this->assertSame($clock, $this->zoneOf($person), $clock . ' is not a fixed offset away from UTC.');
        }
    }

    /**
     * ⚠️ A NULL IS FILLED AND A CHOICE IS NEVER OVERWRITTEN. This is the whole
     * difference between "learn it once" and "keep it in sync", and only the
     * first is somebody's own setting left alone.
     */
    public function testItFillsANullAndLeavesAChoiceAlone(): void
    {
        $blank = $this->personWithZone(null);
        $chosen = $this->personWithZone('Pacific/Auckland');

        BrowserTimezone::remember($blank, 'Europe/Rome');
        BrowserTimezone::remember($chosen, 'Europe/Rome');

        $this->assertSame('Europe/Rome', $this->zoneOf($blank));
        $this->assertSame(
            'Pacific/Auckland',
            $this->zoneOf($chosen),
            'A sign-in from another country rewrote a zone somebody had chosen.'
        );
    }

    /**
     * A value that does not pass leaves the column exactly as it was, rather
     * than clearing it or storing the rubbish.
     */
    public function testRubbishWritesNothing(): void
    {
        $blank = $this->personWithZone(null);

        BrowserTimezone::remember($blank, '+02:00');
        BrowserTimezone::remember($blank, 'Europe/Atlantis');
        BrowserTimezone::remember($blank, null);

        $this->assertNull($this->zoneOf($blank));
    }

    /**
     * ⚠️ THE OTHER HALF OF THE PAIR. {@see BrowserTimezone::rememberConsented()}
     * is the one door that overwrites a zone already on the row — reached only
     * when a caller has already decided consent is present, which this test
     * asserts directly rather than through the endpoint.
     */
    public function testRememberConsentedOverwritesAChoice(): void
    {
        $chosen = $this->personWithZone('Pacific/Auckland');

        BrowserTimezone::rememberConsented($chosen, 'Europe/Rome');

        $this->assertSame('Europe/Rome', $this->zoneOf($chosen));
    }

    /**
     * ⚠️ AN OFFSET IS STILL NOT A ZONE ON THE CONSENTING PATH. Consent says
     * "you may overwrite what I chose", never "skip checking the shape" — the
     * same `clean()` both writers share.
     *
     * ⚠️ AND THIS IS THE PATH ON WHICH THE `Etc/GMT±n` FAMILY ACTUALLY COSTS
     * SOMETHING, which is why `Etc/GMT-2` is in the list beside `+02:00` — the
     * same clock, one of them refused and the other stored, until it was not.
     * On the other writer a fixed offset can only fill a null, which is better
     * than nothing; here it would replace a chosen region zone, which is worse
     * than leaving it alone. `Etc/GMT0` is deliberately NOT in this list: it
     * is nought offset with no transitions, the same clock as the `UTC` this
     * class has always stored by name — see
     * {@see testEveryFixedOffsetIsRefusedTheOverwrite()}.
     */
    public function testRememberConsentedStillRejectsRubbish(): void
    {
        $chosen = $this->personWithZone('Pacific/Auckland');

        BrowserTimezone::rememberConsented($chosen, '+02:00');
        BrowserTimezone::rememberConsented($chosen, 'Etc/GMT-2');
        BrowserTimezone::rememberConsented($chosen, 'Etc/GMT+5');
        BrowserTimezone::rememberConsented($chosen, 'Etc/Unknown');
        BrowserTimezone::rememberConsented($chosen, 'Europe/Atlantis');
        BrowserTimezone::rememberConsented($chosen, '');
        BrowserTimezone::rememberConsented($chosen, str_repeat('a', 200));
        BrowserTimezone::rememberConsented($chosen, null);

        $this->assertSame('Pacific/Auckland', $this->zoneOf($chosen));
    }

    /**
     * ⚠️ THE ENDPOINT EXISTS FOR THE DOOR THAT CANNOT CARRY A FIELD. SSO
     * redirects the browser to a GET on a callback from another host; there is
     * nowhere in a redirect to put a zone. So the application asks on the first
     * page it draws for somebody whose column is empty — which also picks up
     * every account that existed before any of this.
     */
    public function testTheEndpointFillsAnEmptyColumn(): void
    {
        $person = User::findOrFail($this->personWithZone(null));

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
            ->assertOk();

        $this->assertSame('Europe/Lisbon', $this->zoneOf((int) $person->id));
    }

    /**
     * ⚠️ AND WITH NEITHER CONSENT NOR THE STANDING PREFERENCE, IT CANNOT UNDO A
     * CHOICE, however often it is called. The flag that makes the browser post
     * unprompted is only set when the column is empty, but the endpoint is
     * reachable by hand — so the rule lives in the write, not in the page that
     * triggers it. A bare `{timezone}` body, with `timezone_auto` off, is the
     * only shape that still gets this answer; {@see testTheEndpointOverwritesWithConsent()}
     * and {@see testTheEndpointOverwritesWhenAutoIsOn()} are the two that do not.
     */
    public function testTheEndpointWillNotOverwriteAChoice(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
            ->assertOk();

        $this->assertSame('Pacific/Auckland', $this->zoneOf((int) $person->id));
    }

    /**
     * A single explicit `consent: true` overwrites — the "update my time
     * zone" bar, pressed once.
     */
    public function testTheEndpointOverwritesWithConsent(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon', 'consent' => true])
            ->assertOk();

        $this->assertSame('Europe/Lisbon', $this->zoneOf((int) $person->id));
    }

    /**
     * The standing `timezone_auto` preference overwrites on its own, with no
     * `consent` in the body at all — the reader already gave that consent in
     * settings.
     */
    public function testTheEndpointOverwritesWhenAutoIsOn(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));
        app(TimezonePreference::class)->remember((int) $person->id, true);

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
            ->assertOk();

        $this->assertSame('Europe/Lisbon', $this->zoneOf((int) $person->id));
    }

    /**
     * ⚠️ AND THE STANDING PREFERENCE DOES NOT COST A READER THEIR FIRST ZONE.
     * `timezone()` routes EVERY post through the consenting writer once
     * `timezone_auto` is on, so a reader with the preference on and an empty
     * column reaches it on `learn-timezone.js`'s ordinary fill-a-null post.
     * A round that refused `Etc/GMT` outright there left that column null for
     * the life of the account — the product default answering for somebody
     * whose own machine had told us the answer — and had the same string
     * re-POSTed on every page load with nothing able to stop it.
     */
    public function testTheEndpointFillsAnEmptyColumnWithAFixedOffsetEvenUnderTheStandingPreference(): void
    {
        $person = User::findOrFail($this->personWithZone(null));
        app(TimezonePreference::class)->remember((int) $person->id, true);

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Etc/GMT'])
            ->assertOk()
            ->assertExactJson(['success' => true, 'ok' => true, 'stored' => 'Etc/GMT', 'accepted' => true]);

        $this->assertSame('Etc/GMT', $this->zoneOf((int) $person->id));

        // ...and having filled it, the same door still refuses to REPLACE a
        // real place with one.
        $chosen = User::findOrFail($this->personWithZone('Europe/Rome'));
        app(TimezonePreference::class)->remember((int) $chosen->id, true);

        $this->actingAs($chosen)
            ->postJson('/account/timezone', ['timezone' => 'Etc/GMT-2'])
            ->assertOk()
            ->assertExactJson(['success' => true, 'ok' => true, 'stored' => 'Europe/Rome', 'accepted' => false]);
    }

    /**
     * The preference off and no consent sent is the plain case again, stated
     * through the preference this time rather than through its absence.
     */
    public function testTheEndpointLeavesItAloneWhenAutoIsOffAndNoConsent(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));
        app(TimezonePreference::class)->remember((int) $person->id, false);

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon', 'consent' => false])
            ->assertOk();

        $this->assertSame('Pacific/Auckland', $this->zoneOf((int) $person->id));
    }

    /**
     * ⚠️ AND AN INVALID ZONE IS DISCARDED ON THE CONSENTING PATH TOO, through
     * the endpoint rather than the direct call this time — `+02:00` is an
     * offset, `Not/AZone` is nowhere, `''` is nothing, and 200 characters is
     * not a real identifier.
     */
    public function testTheEndpointDiscardsAnInvalidZoneEvenWithConsent(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));

        foreach (['+02:00', 'Not/AZone', '', str_repeat('a', 200)] as $bad) {
            $this->actingAs($person)
                ->postJson('/account/timezone', ['timezone' => $bad, 'consent' => true])
                ->assertOk();
        }

        $this->assertSame('Pacific/Auckland', $this->zoneOf((int) $person->id));
    }

    /**
     * ⚠️ THE PREFERENCE DEFAULTS TO FALSE, FOR ANYBODY WHO HAS NEVER SET IT —
     * including every account that predates it — and IS PER-PERSON: two
     * readers answer independently, in the same `preferences` row shape
     * {@see TimezonePreference}'s own docblock explains is the point of it.
     */
    public function testTimezonePreferenceDefaultsToFalseAndIsPerPerson(): void
    {
        $reader = $this->personWithZone(null);
        $another = $this->personWithZone(null);
        $preference = app(TimezonePreference::class);

        $this->assertFalse($preference->isAuto($reader), 'A reader who never chose was not off by default.');

        $preference->remember($reader, true);

        $this->assertTrue($preference->isAuto($reader));
        $this->assertFalse(
            $preference->isAuto($another),
            'One reader turning the preference on turned it on for another.'
        );
    }

    /**
     * ⚠️ THE ANSWER SAYS WHAT THE ROW HOLDS AND WHETHER IT TOOK WHAT WAS SENT.
     * It used to be a bare `{"ok": true}` — the same answer for a write that
     * landed, a zone `clean()` dropped and an UPDATE that threw — which was
     * defensible only while this endpoint could do one thing, fill a null.
     */
    public function testTheEndpointSaysWhatIsStoredAndWhetherItTookIt(): void
    {
        $blank = User::findOrFail($this->personWithZone(null));

        $this->actingAs($blank)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
            ->assertOk()
            ->assertExactJson(['success' => true, 'ok' => true, 'stored' => 'Europe/Lisbon', 'accepted' => true]);

        // The standing rule, unchanged: a filled column and no consent writes
        // nothing — and now SAYS it wrote nothing, instead of echoing `ok` at
        // a caller that has no way to tell.
        $chosen = User::findOrFail($this->personWithZone('Pacific/Auckland'));

        $this->actingAs($chosen)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
            ->assertOk()
            ->assertExactJson(['success' => true, 'ok' => true, 'stored' => 'Pacific/Auckland', 'accepted' => false]);

        // Consent given, so the same body is taken, and the answer is the row.
        $this->actingAs($chosen)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon', 'consent' => true])
            ->assertOk()
            ->assertExactJson(['success' => true, 'ok' => true, 'stored' => 'Europe/Lisbon', 'accepted' => true]);
    }

    /**
     * ⚠️ THE LOOP THIS CLOSES. A device whose ICU cannot resolve the host zone
     * reports `Etc/Unknown`, an old engine reports `GMT`, a machine set by
     * offset reports `Etc/GMT-2` — all three refused. With `timezone_auto` on,
     * the client POSTed one of them on every full document load, was told
     * `ok`, wrote nothing, and posted again on the next page, for the life of
     * the account and with nothing in any log. `accepted: false` is what lets
     * a caller stop: asking again would be answered identically.
     */
    public function testARefusedZoneIsReportedAsRefusedSoAClientCanStopAsking(): void
    {
        $chosen = User::findOrFail($this->personWithZone('Pacific/Auckland'));
        app(TimezonePreference::class)->remember((int) $chosen->id, true);

        foreach (['Etc/Unknown', 'GMT', 'Etc/GMT-2', '+02:00', 'Europe/Atlantis'] as $refused) {
            $response = $this->actingAs($chosen)->postJson('/account/timezone', ['timezone' => $refused]);

            $response->assertOk();
            $this->assertFalse(
                $response->json('accepted'),
                $refused . ' was reported as accepted, so the client posts it again forever.'
            );
            $this->assertSame('Pacific/Auckland', $response->json('stored'));
        }

        $this->assertSame('Pacific/Auckland', $this->zoneOf((int) $chosen->id));

        // And a reader with nothing stored yet is told exactly that, rather
        // than being handed their own refused string back.
        $blank = User::findOrFail($this->personWithZone(null));

        $this->actingAs($blank)
            ->postJson('/account/timezone', ['timezone' => 'Etc/Unknown'])
            ->assertOk()
            ->assertExactJson(['success' => true, 'ok' => true, 'stored' => '', 'accepted' => false]);
    }

    /**
     * ⚠️ THE ANSWER SPEAKS THE ENVELOPE THE SHARED CLIENT READS, AND FOR ONE
     * ROUND IT DID NOT. `resources/js/web/write.ts`'s `post()` — the transport
     * every React write in this application goes through, this endpoint's own
     * caller included — answers `kind: 'ok'` only when `payload.success` is
     * exactly `true`, and takes its refusal branch otherwise. This body had no
     * `success` in it, so EVERY accepted consent came back as
     * `kind: 'refused'`, with an `error` that `refusalMessage()` computed out
     * of a perfectly successful payload.
     *
     * It was inert only by luck: `TimezoneBanner.tsx` ignores `kind` and reads
     * `body.accepted`, which says the true thing. The first toast, log line or
     * retry hung on `result.kind === 'refused'` would have fired on every
     * success — so the key is asserted here, on an accepted write AND on a
     * refused one, because a `success` that quietly tracked `accepted` would
     * be the same bug spelt differently: a refusal is a handled request, not a
     * failed one.
     */
    public function testTheAnswerSpeaksTheSharedClientEnvelope(): void
    {
        $blank = User::findOrFail($this->personWithZone(null));

        $accepted = $this->actingAs($blank)->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon']);

        $accepted->assertOk();
        $this->assertTrue($accepted->json('success'), 'An accepted write reads as a refusal to write.ts.');
        $this->assertTrue($accepted->json('accepted'));

        // The standing rule declining is still a HANDLED request: `success`
        // says the endpoint answered in its own language, `accepted` says what
        // the answer was.
        $chosen = User::findOrFail($this->personWithZone('Pacific/Auckland'));

        $refused = $this->actingAs($chosen)->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon']);

        $refused->assertOk();
        $this->assertTrue($refused->json('success'), 'A refusal was reported as a broken request.');
        $this->assertTrue($refused->json('ok'));
        $this->assertFalse($refused->json('accepted'));

        // And a zone `clean()` drops, which is the other shape of refusal.
        $rubbish = $this->actingAs($chosen)->postJson('/account/timezone', ['timezone' => '+02:00']);

        $rubbish->assertOk();
        $this->assertTrue($rubbish->json('success'));
        $this->assertFalse($rubbish->json('accepted'));
    }

    /**
     * ⚠️ A WRITE THAT LANDED AND A READ THAT DID NOT IS NOT A REFUSAL, and
     * reporting it as one costs the reader a day. Both writers swallow a
     * failed UPDATE by design, so the read back is the only evidence there is
     * — and when the read ITSELF fails, `stored()` used to flatten that into
     * the same null it answers for an empty column. The endpoint turned it
     * into `stored: ""` and `accepted: false`, and `TimezoneBanner.tsx` reads
     * that pair as "the server has ruled on this zone", writes it to
     * `localStorage` and does not ask again for twenty-four hours — for a zone
     * that is in fact sitting in the row.
     *
     * The honest answer is `ok: false`, which is the shape the client already
     * treats as "the server never spoke": its `refusedOutright()` is
     * `ok === true && accepted === false` precisely so this case can exist.
     *
     * ⚠️ THE FAILURE IS A REAL ONE, NOT A STUBBED CLASS. `beforeExecuting()`
     * throws on the one SELECT the read back issues — the UPDATE before it and
     * every other query in the request run normally — so what is under test is
     * the controller's own path, with a genuine write behind it.
     */
    public function testAFailedReadBackIsNotReportedAsARefusal(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));
        $breaking = true;

        DB::connection()->beforeExecuting(function (string $query) use (&$breaking): void {
            // Exactly `BrowserTimezone::storedOrUnreadable()`'s query. The
            // `update "users" set "timezone" = ?` a moment earlier is not this
            // shape and goes through.
            if ($breaking && str_contains($query, 'select "timezone" from "users"')) {
                throw new \RuntimeException('the read back is down');
            }
        });

        $response = $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon', 'consent' => true]);

        $breaking = false;

        $response->assertOk();
        $this->assertFalse($response->json('ok'), 'A row that could not be read was reported as read.');
        $this->assertFalse($response->json('success'));

        // The write DID land, which is what makes the old answer a lie rather
        // than a pessimistic guess: `ok: true, accepted: false` would have had
        // the client remember a refusal for a zone that is in the row.
        $this->assertSame(
            'Europe/Lisbon',
            $this->zoneOf((int) $person->id),
            'The write under test never happened, so this proves nothing about the read.'
        );

        // ⚠️ AND THE CLIENT'S OWN TEST FOR A REFUSAL MUST NOT MATCH IT:
        // `refusedOutright()` is `body.ok === true && body.accepted === false`.
        $this->assertFalse(
            $response->json('ok') === true && $response->json('accepted') === false,
            'A failed read back matched the client rule that records a day-long suppression.'
        );
    }

    /**
     * ⚠️ "THE ROW DOES NOT HOLD IT" AND "I COULD NOT READ THE ROW" ARE TWO
     * ANSWERS, and the class says so now: null and `false`. {@see
     * BrowserTimezone::stored()} keeps flattening them for a caller with
     * nothing to decide from the difference; the endpoint has.
     */
    public function testAReadThatFailsIsNotAnEmptyColumn(): void
    {
        $person = $this->personWithZone('Pacific/Auckland');
        $blank = $this->personWithZone(null);

        $this->assertSame('Pacific/Auckland', BrowserTimezone::storedOrUnreadable($person));
        $this->assertNull(BrowserTimezone::storedOrUnreadable($blank), 'An empty column read as unreadable.');

        $breaking = true;

        DB::connection()->beforeExecuting(function (string $query) use (&$breaking): void {
            if ($breaking && str_contains($query, 'select "timezone" from "users"')) {
                throw new \RuntimeException('the read back is down');
            }
        });

        $this->assertFalse(BrowserTimezone::storedOrUnreadable($person), 'A failed read read as an empty column.');

        // The flattening door still flattens, and still does not throw.
        $this->assertNull(BrowserTimezone::stored($person));

        $breaking = false;
    }

    /**
     * ⚠️ THE `*Cleaned()` DOORS ARE THE SAME TWO WRITES WITHOUT THE SECOND AND
     * THIRD `clean()`. `POST /account/timezone` used to pay for that check
     * three times in one request — a regex, a length check and a
     * `new DateTimeZone` apiece — because the writers cleaned what they were
     * given, the consenting one cleaned again on the way through the fill it
     * degrades a fixed offset to, and the controller cleaned a third time to
     * work out what to answer. These take the answer instead.
     *
     * The rules they enforce are unchanged, which is what this asserts: a
     * null writes nothing, the fill leaves a choice standing, and the
     * overwrite still degrades a fixed offset to a fill rather than replacing
     * a real place with one.
     */
    public function testTheCleanedDoorsWriteWhatTheRawOnesDo(): void
    {
        $blank = $this->personWithZone(null);
        $chosen = $this->personWithZone('Pacific/Auckland');

        BrowserTimezone::fillCleaned($blank, BrowserTimezone::clean('  Europe/Rome  '));
        BrowserTimezone::fillCleaned($chosen, BrowserTimezone::clean('Europe/Rome'));

        $this->assertSame('Europe/Rome', $this->zoneOf($blank));
        $this->assertSame('Pacific/Auckland', $this->zoneOf($chosen), 'The fill overwrote a chosen zone.');

        // A refused value cleans to null, and null writes nothing.
        BrowserTimezone::fillCleaned($blank, BrowserTimezone::clean('+02:00'));
        BrowserTimezone::overwriteCleaned($chosen, BrowserTimezone::clean('Europe/Atlantis'));

        $this->assertSame('Europe/Rome', $this->zoneOf($blank));
        $this->assertSame('Pacific/Auckland', $this->zoneOf($chosen));

        // Consent overwrites a real place, and a fixed offset still degrades
        // to a fill that a filled column refuses.
        BrowserTimezone::overwriteCleaned($chosen, BrowserTimezone::clean('Europe/Lisbon'));

        $this->assertSame('Europe/Lisbon', $this->zoneOf($chosen));

        BrowserTimezone::overwriteCleaned($chosen, BrowserTimezone::clean('Etc/GMT-2'));

        $this->assertSame('Europe/Lisbon', $this->zoneOf($chosen), 'A fixed offset replaced a real place.');

        $alsoBlank = $this->personWithZone(null);

        BrowserTimezone::overwriteCleaned($alsoBlank, BrowserTimezone::clean('Etc/GMT-2'));

        $this->assertSame('Etc/GMT-2', $this->zoneOf($alsoBlank), 'Consent refused to fill an empty column.');
    }

    /**
     * ⚠️ THE WRITE IS NO LONGER IDEMPOTENT BY CONSTRUCTION, SO THE ROUTE IS
     * THROTTLED. `remember()`'s `whereNull` made hammering this free after the
     * first fill — every later post matched no row. `rememberConsented()` is
     * an unconditional `UPDATE users`, so a signed-in session could loop it
     * for unbounded row writes. The budget is per authenticated caller and
     * far above what a reader can produce: this fires at most once per full
     * document load.
     */
    public function testTheEndpointIsThrottled(): void
    {
        $person = User::findOrFail($this->personWithZone('Pacific/Auckland'));
        app(TimezonePreference::class)->remember((int) $person->id, true);

        for ($attempt = 1; $attempt <= 30; $attempt++) {
            $this->actingAs($person)
                ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
                ->assertOk();
        }

        $this->actingAs($person)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon'])
            ->assertStatus(429);
    }

    /**
     * A stranger cannot set anybody's anything.
     */
    public function testTheEndpointNeedsSomebodySignedIn(): void
    {
        $response = $this->postJson('/account/timezone', ['timezone' => 'Europe/Lisbon']);

        $this->assertContains(
            $response->getStatusCode(),
            [401, 403, 419, 302],
            'An anonymous post reached the endpoint with ' . $response->getStatusCode() . '.'
        );
    }

    /**
     * @param string|null $zone
     * @return int
     */
    private function personWithZone(?string $zone): int
    {
        return (int) DB::table('users')->insertGetId([
            'username' => 'zone' . bin2hex(random_bytes(4)),
            'email' => 'zone' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Zone Reader',
            'timezone' => $zone,
        ]);
    }

    /**
     * @param int $userId
     * @return string|null
     */
    private function zoneOf(int $userId): ?string
    {
        $value = DB::table('users')->where('id', $userId)->value('timezone');

        return $value === null ? null : (string) $value;
    }
}

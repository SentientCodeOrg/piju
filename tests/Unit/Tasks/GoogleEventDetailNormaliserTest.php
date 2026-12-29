<?php

namespace Tests\Unit\Tasks;

use App\Services\Google\GoogleEventNormaliser;
use DateTimeZone;
use PHPUnit\Framework\TestCase;

/**
 * Everything a meeting says, on its way into the cache.
 *
 * ⚠️ THE SIBLING OF GoogleEventNormaliserTest, WHICH IS ABOUT *WHEN*. That file
 * guards the dates and the clock — an off-by-one there draws a birthday two
 * days long. This one guards what the details panel is made of, and its
 * failures are quieter still: a `<br>` shown as `&lt;br&gt;`, a "guest" that is
 * a meeting room, a Zoom link swallowed because it was not on a Google host, an
 * attendee list that says sixty when the invite went to nine hundred.
 *
 * ⚠️ AND TWO OF THEM ARE SECURITY, NOT TIDINESS. `description` arrives as HTML
 * a third party wrote, and `conferenceData` carries a URL a third party wrote —
 * both on their way to a browser. The first is flattened here so no renderer is
 * ever tempted to parse it; the second is refused unless it is https with a
 * real host, which is what stops `javascript:` and a bare `//evil.example`.
 *
 * Pure: no container, no database, no HTTP.
 */
final class GoogleEventDetailNormaliserTest extends TestCase
{
    private const ZONE = 'Europe/Rome';

    /**
     * @param array<string, mixed> $event
     * @return array<string, mixed>
     */
    private function normalise(array $event): array
    {
        $row = GoogleEventNormaliser::from(
            $event + [
                'id' => 'evt-1',
                'start' => ['dateTime' => '2026-08-26T14:30:00+02:00'],
                'end' => ['dateTime' => '2026-08-26T15:30:00+02:00'],
            ],
            new DateTimeZone(self::ZONE)
        );

        self::assertIsArray($row);

        return $row;
    }

    /**
     * @param array<string, mixed> $row
     * @param string $key
     * @return array<int|string, mixed>
     */
    private function decoded(array $row, string $key): array
    {
        $raw = $row[$key];

        self::assertIsString($raw, $key . ' should be encoded JSON on its way into a jsonb column.');

        $parsed = json_decode($raw, true);

        self::assertIsArray($parsed);

        return $parsed;
    }

    /**
     * ⚠️ GOOGLE'S WEB EDITOR WRITES HTML INTO `description`. The panel draws
     * what it is given with `textContent`, so a row kept verbatim shows the
     * reader `&lt;br&gt;` — and a renderer "fixed" by switching to `innerHTML`
     * would be this product injecting a third party's markup into its own page.
     */
    public function test_a_description_is_flattened_to_text_before_it_is_stored(): void
    {
        $row = $this->normalise([
            'description' => "<p>Quarterly review.</p><p>Bring:<ul><li>Numbers</li><li>Slides</li></ul></p>",
        ]);

        $text = (string) $row['description'];

        self::assertStringNotContainsString('<', $text, 'No tag may survive into the column.');
        self::assertStringContainsString('Quarterly review.', $text);
        // ⚠️ THE BREAKS COME FIRST, OR strip_tags WELDS THE PARAGRAPHS TOGETHER
        // — "Quarterly review.Bring:" is what this line is pinning against.
        self::assertStringContainsString("Quarterly review.\n", $text);
        self::assertStringContainsString('• Numbers', $text);
    }

    /**
     * ⚠️ THE ENTITIES ARE DECODED *AFTER* THE STRIP, and the order is the whole
     * of it: decoded first, `&lt;script&gt;` becomes a tag the strip has
     * already run past.
     */
    public function test_an_escaped_tag_in_a_description_does_not_become_a_tag(): void
    {
        $row = $this->normalise(['description' => 'Ask about &lt;script&gt;alert(1)&lt;/script&gt;']);

        self::assertSame('Ask about <script>alert(1)</script>', $row['description']);
    }

    public function test_an_empty_description_is_null_rather_than_an_empty_string(): void
    {
        self::assertNull($this->normalise(['description' => '<p>  </p>'])['description']);
        self::assertNull($this->normalise([])['description']);
    }

    public function test_a_description_is_cut_to_the_rendering_budget(): void
    {
        $row = $this->normalise(['description' => str_repeat('a', GoogleEventNormaliser::DESCRIPTION_MAX + 500)]);

        self::assertSame(GoogleEventNormaliser::DESCRIPTION_MAX, mb_strlen((string) $row['description']));
    }

    /**
     * The name where there is one, the address otherwise, and never both — the
     * panel draws one line for this.
     */
    public function test_the_organiser_prefers_a_name_and_falls_back_to_an_address(): void
    {
        self::assertSame('Ada Lovelace', $this->normalise([
            'organizer' => ['displayName' => 'Ada Lovelace', 'email' => 'ada@example.com'],
        ])['organizer']);

        self::assertSame('ada@example.com', $this->normalise([
            'organizer' => ['email' => 'ada@example.com'],
        ])['organizer']);

        self::assertNull($this->normalise(['organizer' => []])['organizer']);
    }

    /**
     * ⚠️ `hangoutLink` IS THE OLDER OF THE TWO PLACES GOOGLE PUTS THE CALL. An
     * event made in the web UI carries both; one made by Zoom's or Teams'
     * add-on carries only `conferenceData`.
     */
    public function test_the_call_is_read_from_either_place_google_puts_it(): void
    {
        self::assertSame('https://meet.google.com/abc-defg-hij', $this->normalise([
            'hangoutLink' => 'https://meet.google.com/abc-defg-hij',
        ])['conference_url']);

        self::assertSame('https://example.zoom.us/j/123', $this->normalise([
            'conferenceData' => [
                'entryPoints' => [
                    ['entryPointType' => 'phone', 'uri' => 'tel:+390612345'],
                    ['entryPointType' => 'video', 'uri' => 'https://example.zoom.us/j/123'],
                ],
            ],
        ])['conference_url']);
    }

    /**
     * ⚠️ NOT CHECKED AGAINST GOOGLE'S HOSTS, unlike `htmlLink` — a conference
     * link is by definition somebody else's. What IS enforced is that it can go
     * in an `href` at all.
     */
    public function test_a_call_that_could_not_go_in_an_href_is_dropped(): void
    {
        foreach ([
            'javascript:alert(1)',
            '//evil.example/meeting',
            'http://example.zoom.us/j/123',
            'https://user:pass@example.zoom.us/j/123',
            'https:///nohost',
        ] as $bad) {
            self::assertNull(
                $this->normalise(['hangoutLink' => $bad])['conference_url'],
                $bad . ' should not reach an href.'
            );
        }
    }

    /**
     * ⚠️ THE COUNT IS THE MEETING'S AND THE LIST MAY BE SHORTER. A panel that
     * said "60 guests" for an invite that went to nine hundred would be lying
     * about the one thing a guest list is opened to find out.
     */
    public function test_the_guest_count_is_taken_before_the_list_is_cut(): void
    {
        $attendees = [];

        for ($i = 0; $i < GoogleEventNormaliser::ATTENDEES_MAX + 40; $i++) {
            $attendees[] = ['email' => 'person' . $i . '@example.com'];
        }

        $guests = $this->decoded($this->normalise(['attendees' => $attendees]), 'attendees');

        self::assertSame(GoogleEventNormaliser::ATTENDEES_MAX + 40, $guests['count']);
        self::assertCount(GoogleEventNormaliser::ATTENDEES_MAX, $guests['people']);
    }

    /**
     * ⚠️ A ROOM IS NOT A PERSON. Google puts meeting rooms in the attendee list
     * as `resource` entries; drawing "Room 3" as somebody who has not replied
     * yet is the guest list at its least useful.
     */
    public function test_a_meeting_room_is_not_a_guest(): void
    {
        $guests = $this->decoded($this->normalise([
            'attendees' => [
                ['email' => 'ada@example.com', 'displayName' => 'Ada', 'responseStatus' => 'accepted'],
                ['email' => 'room3@resource.calendar.google.com', 'resource' => true],
            ],
        ]), 'attendees');

        self::assertSame(1, $guests['count']);
        self::assertSame('Ada', $guests['people'][0]['name']);
        self::assertSame('accepted', $guests['people'][0]['status']);
    }

    /**
     * ⚠️ GOOGLE'S OWN VOCABULARY IS WHAT IS STORED. A row written in one
     * language is a row the next language cannot read, so the four answers stay
     * `accepted`/`declined`/`tentative`/`needsAction` and the panel translates.
     */
    public function test_a_guest_with_no_stated_reply_is_recorded_as_needing_one(): void
    {
        $guests = $this->decoded($this->normalise([
            'attendees' => [['email' => 'ada@example.com', 'self' => true, 'optional' => true]],
        ]), 'attendees');

        self::assertSame('needsAction', $guests['people'][0]['status']);
        self::assertTrue($guests['people'][0]['self']);
        self::assertTrue($guests['people'][0]['optional']);
    }

    /**
     * A meeting with no guests stores null rather than an empty list, so the
     * panel's "is there anything to draw?" is one question.
     */
    public function test_no_guests_is_null(): void
    {
        self::assertNull($this->normalise([])['attendees']);
        self::assertNull($this->normalise(['attendees' => []])['attendees']);
    }

    /**
     * ⚠️ AN ATTACHMENT'S ICON CLAIMS DRIVE, so its link has to be Drive. This
     * is `htmlLink`'s host check doing real work: anything else in `fileUrl` is
     * that icon lying about where the reader is about to go.
     */
    public function test_an_attachment_that_is_not_on_a_google_host_is_dropped(): void
    {
        $files = $this->decoded($this->normalise([
            'attachments' => [
                [
                    'fileUrl' => 'https://drive.google.com/file/d/abc/view',
                    'title' => 'Q3 numbers.xlsx',
                    'mimeType' => 'application/vnd.google-apps.spreadsheet',
                ],
                ['fileUrl' => 'https://drive.google.com.evil.example/file/d/abc', 'title' => 'Invoice'],
                ['fileUrl' => 'javascript:alert(1)', 'title' => 'Agenda'],
            ],
        ]), 'attachments');

        self::assertCount(1, $files);
        self::assertSame('https://drive.google.com/file/d/abc/view', $files[0]['url']);
        self::assertSame('Q3 numbers.xlsx', $files[0]['title']);
    }

    public function test_no_attachments_is_null(): void
    {
        self::assertNull($this->normalise([])['attachments']);
        self::assertNull($this->normalise(['attachments' => []])['attachments']);
    }

    /**
     * ⚠️ THE SYNC INSERTS THROUGH THE QUERY BUILDER IN CHUNKS, so nothing
     * between this class and Postgres encodes an array — and `jsonb` will not
     * take a PHP one. The decode is the model's cast; the encode is here.
     */
    public function test_the_json_columns_arrive_encoded(): void
    {
        $row = $this->normalise([
            'attendees' => [['email' => 'ada@example.com']],
            'attachments' => [['fileUrl' => 'https://drive.google.com/file/d/abc/view']],
        ]);

        self::assertIsString($row['attendees']);
        self::assertIsString($row['attachments']);
    }

    /**
     * A place is text, and it is drawn as text — a room name, a postal address
     * or a URL somebody pasted are all the same thing to this column.
     */
    public function test_a_place_is_trimmed_and_cut_to_its_column(): void
    {
        self::assertSame('Meeting room 3', $this->normalise(['location' => '  Meeting room 3 '])['location']);
        self::assertNull($this->normalise(['location' => '   '])['location']);
        self::assertSame(
            GoogleEventNormaliser::LOCATION_MAX,
            mb_strlen((string) $this->normalise([
                'location' => str_repeat('x', GoogleEventNormaliser::LOCATION_MAX + 100),
            ])['location'])
        );
    }
}

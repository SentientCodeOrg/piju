<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Everything a Google event says, so the reader can be told it HERE.
 *
 * ⚠️ THE CACHE ONLY EVER HELD WHEN. A chip carried a title, two dates, a clock
 * and a link, and the link was the whole answer to "what is this meeting" — so
 * every question a reader actually has (who else is coming, what it is about,
 * where the call is) cost them the page they were reading and a round trip to
 * calendar.google.com. The columns below are what the API already returns on
 * the fetch this product already makes; nothing new is asked of Google.
 *
 * ⚠️ AND THE CACHE IS REPLACED WHOLESALE ON EVERY SYNC —
 * {@see \App\Services\Google\GoogleCalendarSync::syncCalendar()} deletes a
 * calendar's rows and re-inserts them — so these columns are as disposable as
 * the ones beside them. That is exactly why the SECOND table here is not a
 * column: "I do not want to see this one" is the READER'S answer and would be
 * erased every fifteen minutes if it lived on the event row.
 *
 * ⚠️ `google_event_hides` IS KEYED BY GOOGLE'S OWN EVENT ID, not by
 * `google_events.id`, which is a surrogate that changes on every sync. With
 * `singleEvents=true` each occurrence of a repeating meeting carries its own
 * id, so hiding next Tuesday's stand-up hides next Tuesday's and no other.
 *
 * ⚠️ AND HIDING IS NOT DELETING. The chip stays on the grid at a third of its
 * opacity: the reader is still busy at that hour, and a calendar that quietly
 * dropped an event would be answering "am I free?" with a lie. See
 * `.tasks-calendar-item.is-muted` in app.css.
 *
 * ⚠️ NO TENANT, like `google_events` itself and everything else in Category C.
 * A person's own week means nothing different because they joined a second
 * workspace; recorded in `Rls::UNPROTECTED` with that reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('google_events', function (Blueprint $t) {
            // ⚠️ `text`, NOT A CAPPED STRING. A meeting agenda is prose and
            // Google lets it be long; the normaliser caps what it stores so the
            // panel cannot be handed a megabyte, and the cap is stated there
            // rather than here because it is a rendering budget, not a schema
            // fact. Nullable: most events have none.
            $t->text('description')->nullable();

            // "Meeting room 3", or a whole postal address, or a URL somebody
            // pasted. It is drawn as text and never as a link.
            $t->string('location', 500)->nullable();

            // Who called it — a display name where Google has one, an address
            // otherwise. One string rather than a pair, because the panel draws
            // one line and a name with no address is the common shape.
            $t->string('organizer', 255)->nullable();

            // ⚠️ THE CALL, AND IT IS NOT NECESSARILY GOOGLE'S. `hangoutLink` is
            // Meet; `conferenceData` carries Zoom, Teams and whatever else the
            // organiser bolted on. Validated to https when it is stored — see
            // GoogleEventNormaliser::conference().
            $t->string('conference_url', 500)->nullable();

            // ⚠️ `jsonb`, per AGENTS.md's schema rules, and a LIST rather than a
            // table. Attendees are read once, all together, by one panel, and
            // are thrown away by the next sync; a child table would be a second
            // thing to delete in the transaction that replaces the window.
            $t->jsonb('attendees')->nullable();

            // The Drive files hung off the event. Same argument as attendees,
            // and the same lifetime.
            $t->jsonb('attachments')->nullable();
        });

        Schema::create('google_event_hides', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            // ⚠️ GOOGLE'S ID, 255 TO MATCH `google_events.google_event_id`. No
            // foreign key: the event row it names is rebuilt from scratch on
            // every sync and may be outside the window entirely, and a hide
            // that vanished when the reader scrolled past six months would come
            // back the moment they scrolled into it again.
            $t->string('google_event_id', 255);

            $t->timestampTz('created_at')->nullable();

            $t->unique(['user_id', 'google_event_id'], 'uq_google_event_hide');
        });

        if (!array_key_exists('google_event_hides', Rls::UNPROTECTED)) {
            throw new RuntimeException('google_event_hides is not accounted for in Rls::UNPROTECTED.');
        }

        // The grant every Category C table gets: the reporting role reads
        // across tenants and writes nothing.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON google_event_hides TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('google_event_hides');

        Schema::table('google_events', function (Blueprint $t) {
            $t->dropColumn([
                'description',
                'location',
                'organizer',
                'conference_url',
                'attendees',
                'attachments',
            ]);
        });
    }
};

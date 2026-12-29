<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Attachment;
use App\Services\AttachmentArchiveLister;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

/**
 * Reading what is in a .zip without taking anything out of it.
 *
 * ⚠️ THE ENTRY NAMES IN A ZIP ARE ATTACKER-CONTROLLED TEXT, and the listing is
 * line-oriented, so the case that matters most here is the one where a name
 * tries to invent a row. Everything else is bounds: how many entries get named,
 * how long a name may be, and what happens to an archive that will not open.
 *
 * No database: the lister reads two attributes off the model and never queries.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/AttachmentArchiveListingTest.php
 */
final class AttachmentArchiveListingTest extends TestCase
{
    private AttachmentArchiveLister $lister;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');

        $this->lister = new AttachmentArchiveLister();
    }

    /**
     * A stored zip holding the given entries.
     *
     * @param array<string, string> $entries name => contents ('' plus a trailing
     *                                       slash on the name makes a folder)
     * @param string $stored
     * @return Attachment
     */
    private function archive(array $entries, string $stored = 'bundle.zip'): Attachment
    {
        $relative = 'tasks/7/' . $stored;

        // ⚠️ AN EMPTY ARCHIVE IS WRITTEN BY HAND. `ZipArchive::close()` DELETES
        // an archive it was given no entries for, so building one the usual way
        // leaves no file at all — and the test would then be exercising "the
        // file is missing" while claiming to exercise "the archive is empty".
        // This is the 22-byte end-of-central-directory record, which is exactly
        // what a valid empty zip is.
        if ($entries === []) {
            Storage::disk('local')->put($relative, "PK\x05\x06" . str_repeat("\x00", 18));
        } else {
            Storage::disk('local')->put($relative, '');
            $path = Storage::disk('local')->path($relative);

            $zip = new ZipArchive();
            $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);

            foreach ($entries as $name => $contents) {
                str_ends_with($name, '/')
                    ? $zip->addEmptyDir(rtrim($name, '/'))
                    : $zip->addFromString($name, $contents);
            }

            $zip->close();
        }

        return new Attachment([
            'task_id' => 7,
            'filename' => $stored,
            'original_name' => $stored,
            'storage_path' => $relative,
        ]);
    }

    public function test_it_names_every_file_and_says_how_many_there_are(): void
    {
        $listing = $this->lister->listingFor($this->archive([
            'notes.txt' => 'hello',
            'photos/summer.jpg' => str_repeat('x', 2048),
        ]));

        $this->assertNotNull($listing);
        $this->assertStringContainsString('notes.txt', $listing);
        $this->assertStringContainsString('photos/summer.jpg', $listing);
        // Sizes are the uncompressed ones, which is what a reader is judging.
        $this->assertStringContainsString('2 KB', $listing);
        $this->assertStringContainsString('5 B', $listing);
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. A listing is lines, so an entry named with a
     * newline in it could otherwise add rows that are not in the archive —
     * a file the reader believes is there, put in the list by the person who
     * built the zip.
     */
    public function test_an_entry_name_cannot_invent_a_row(): void
    {
        $listing = $this->lister->listingFor($this->archive([
            "innocent.txt\n   9 KB  totally-real-invoice.pdf" => 'x',
        ]));

        $this->assertNotNull($listing);
        $this->assertStringNotContainsString(
            "\n   9 KB  totally-real-invoice.pdf",
            $listing,
            'A newline in an entry name must not survive into the listing.'
        );
        // The name is still shown, flattened onto its own single row.
        $this->assertStringContainsString('innocent.txt', $listing);
    }

    /**
     * Control characters go with the newlines: a listing is read, and a stray
     * ESC or NUL in a terminal or an editor is a different kind of surprise.
     */
    public function test_control_characters_are_stripped(): void
    {
        $listing = $this->lister->listingFor($this->archive([
            "quarter\x1b[31m-report.txt" => 'x',
        ]));

        $this->assertNotNull($listing);
        $this->assertStringNotContainsString("\x1b", $listing);
    }

    /**
     * A 64 KB filename is legal in a zip, and would otherwise be 64 KB of one
     * line in a drawer.
     */
    public function test_a_very_long_name_is_truncated(): void
    {
        $listing = $this->lister->listingFor($this->archive([
            str_repeat('a', 400) . '.txt' => 'x',
        ]));

        $this->assertNotNull($listing);

        foreach (explode("\n", $listing) as $line) {
            $this->assertLessThan(200, mb_strlen($line), 'No line may run away: ' . mb_substr($line, 0, 40));
        }
    }

    /**
     * ⚠️ A CEILING ON A HOSTILE ARCHIVE. A zip may hold hundreds of thousands
     * of entries with no bytes behind them, and naming them all would build a
     * multi-megabyte string inside a web request. The listing says what it left
     * out rather than pretending the archive is smaller than it is.
     */
    public function test_a_huge_archive_is_capped_and_says_so(): void
    {
        $entries = [];

        for ($i = 0; $i < 620; $i++) {
            $entries['file-' . $i . '.txt'] = 'x';
        }

        $listing = $this->lister->listingFor($this->archive($entries));

        $this->assertNotNull($listing);
        // ⚠️ The count in the header is the TRUE one and comes from numFiles,
        // which is free — nothing walked 620 entries to arrive at it. That is
        // what keeps a 336,000-entry archive from costing a full scan per click.
        $this->assertStringContainsString('620', $listing);
        $this->assertStringContainsString('120', $listing, 'It should say how many it did not name.');
        $this->assertSame(500, substr_count($listing, 'file-'), 'Exactly MAX_ENTRIES rows, no more.');
        // Past the cap it stops claiming a files/folders split it never measured.
        $this->assertStringNotContainsString(__('app.archive_folders'), $listing);
    }

    /**
     * ⚠️ THE LISTING IS CACHED, like a converted PDF. Without it every click
     * re-opened the archive, and ZipArchive::open() parses the whole central
     * directory — the expensive half — however few entries are then read.
     */
    public function test_a_listing_is_cached_and_reused(): void
    {
        $attachment = $this->archive(['notes.txt' => 'hello']);

        $first = $this->lister->listingFor($attachment);
        Storage::disk('local')->assertExists($this->lister->cachePath($attachment));

        // Replace the cache with something recognisable: reading it back proves
        // the second call did not re-open the archive.
        Storage::disk('local')->put($this->lister->cachePath($attachment), 'CACHED');
        touch(Storage::disk('local')->path($this->lister->cachePath($attachment)), time() + 5);

        $this->assertNotNull($first);
        $this->assertSame('CACHED', $this->lister->listingFor($attachment));
    }

    /**
     * A listing older than its archive describes the previous file — the same
     * rule the converted-PDF cache follows.
     */
    public function test_a_listing_older_than_its_archive_is_rebuilt(): void
    {
        $attachment = $this->archive(['notes.txt' => 'hello']);
        $cache = $this->lister->cachePath($attachment);

        Storage::disk('local')->put($cache, 'STALE');
        touch(Storage::disk('local')->path($cache), time() - 60);

        $this->assertStringContainsString('notes.txt', (string) $this->lister->listingFor($attachment));
    }

    /**
     * Deleting an attachment must take its listing with it: the stored name it
     * is keyed on goes back into circulation for the next upload.
     */
    public function test_forgetting_an_attachment_removes_its_listing(): void
    {
        $attachment = $this->archive(['notes.txt' => 'hello']);
        $this->lister->listingFor($attachment);

        $this->lister->forget($attachment);

        Storage::disk('local')->assertMissing($this->lister->cachePath($attachment));
    }

    /**
     * ⚠️ A DIRECTORY IS NOT ALWAYS A TRAILING SLASH. Several writers store one
     * as `photos` with the directory bit set in the external attributes, and
     * reading only the name printed those as `0 B  photos` — which the line()
     * comment itself calls out as reading like an empty file — and counted them
     * among the files, so the header overstated the archive.
     */
    public function test_a_directory_marked_only_by_its_attributes_is_still_a_folder(): void
    {
        $relative = 'tasks/7/attrs.zip';
        Storage::disk('local')->put($relative, '');
        $path = Storage::disk('local')->path($relative);

        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('photos', '');
        $zip->addFromString('one.txt', 'x');
        // MS-DOS directory bit, with no trailing slash on the name.
        $zip->setExternalAttributesName('photos', ZipArchive::OPSYS_DOS, 0x10);
        $zip->close();

        $listing = $this->lister->listingFor(new Attachment([
            'task_id' => 7,
            'filename' => 'attrs.zip',
            'original_name' => 'attrs.zip',
            'storage_path' => $relative,
        ]));

        $this->assertNotNull($listing);
        $this->assertStringNotContainsString('0 B  photos', $listing);
        $this->assertStringContainsString(
            trans_choice('app.archive_folders', 1, ['count' => 1]),
            $listing
        );
    }

    public function test_folders_are_counted_separately_and_carry_no_size(): void
    {
        $listing = $this->lister->listingFor($this->archive([
            'photos/' => '',
            'photos/one.jpg' => 'x',
        ]));

        $this->assertNotNull($listing);
        // A directory printed as "0 B" reads as an empty file.
        $this->assertStringNotContainsString('0 B  photos', $listing);
    }

    public function test_an_empty_archive_says_so_rather_than_showing_nothing(): void
    {
        $listing = $this->lister->listingFor($this->archive([]));

        $this->assertNotNull($listing);
        $this->assertStringContainsString(__('app.archive_empty'), $listing);
        // ⚠️ AND SAYS IT ONCE. A summary line reading "— no files" above the
        // sentence states the same fact twice in four lines.
        $this->assertStringNotContainsString('—', $listing);
    }

    /**
     * ⚠️ AN UNOPENABLE ARCHIVE IS A LISTING THAT SAYS SO, NOT A 404. The drawer
     * decides whether to offer a preview from the FILENAME — it cannot open
     * every archive on every task to find out — so a 404 would make the tile a
     * promise the route breaks, and the client's fallback link points back at
     * the same url. Saying "this could not be read" is an answer; a dead end is
     * not. And it must never be an exception either: a corrupt upload is not a
     * 500.
     */
    public function test_an_unopenable_archive_says_so_instead_of_dead_ending(): void
    {
        Storage::disk('local')->put('tasks/7/broken.zip', 'this is not a zip at all');

        $listing = $this->lister->listingFor(new Attachment([
            'task_id' => 7,
            'filename' => 'broken.zip',
            'original_name' => 'broken.zip',
            'storage_path' => 'tasks/7/broken.zip',
        ]));

        $this->assertNotNull($listing);
        $this->assertStringContainsString(__('app.archive_unreadable'), $listing);
        $this->assertStringContainsString('broken.zip', $listing);
    }

    /**
     * ⚠️ A LISTING IS TEXT THIS APPLICATION WROTE, not the archive's own bytes:
     * the header is a `trans_choice` and the trailing lines are `__()`. Cached
     * under the stored name alone, the first reader's language was handed to
     * everybody afterwards — and nothing ever lapsed it, because the mtime test
     * compares against the ARCHIVE, which never changes again.
     */
    public function test_a_listing_is_cached_per_language(): void
    {
        $attachment = $this->archive(['notes.txt' => 'hello']);

        $this->app->setLocale('en');
        $english = $this->lister->cachePath($attachment);
        $this->lister->listingFor($attachment);

        $this->app->setLocale('it');
        $italian = $this->lister->cachePath($attachment);

        $this->assertNotSame($english, $italian);
        Storage::disk('local')->assertMissing($italian);

        // Recognisable bytes in the Italian slot: if the locale were not part
        // of the key, the English listing would be returned instead.
        Storage::disk('local')->put($italian, 'ITALIANO');
        touch(Storage::disk('local')->path($italian), time() + 5);

        $this->assertSame('ITALIANO', $this->lister->listingFor($attachment));

        $this->app->setLocale('en');
        $this->assertStringContainsString('notes.txt', (string) $this->lister->listingFor($attachment));
    }

    /**
     * And forgetting one has to take every language with it — a leftover in a
     * language nobody has opened yet is precisely the one that would be served
     * to the next reader who does.
     */
    public function test_forgetting_an_attachment_removes_every_language(): void
    {
        $attachment = $this->archive(['notes.txt' => 'hello']);

        $this->app->setLocale('en');
        $english = $this->lister->cachePath($attachment);
        $this->lister->listingFor($attachment);

        $this->app->setLocale('it');
        $italian = $this->lister->cachePath($attachment);
        $this->lister->listingFor($attachment);

        $this->lister->forget($attachment);

        Storage::disk('local')->assertMissing($english);
        Storage::disk('local')->assertMissing($italian);
    }

    /**
     * ⚠️ AND THE ONE ANSWER THAT IS NEVER CACHED. A zip fails to open for
     * reasons that are often momentary — a file still being flushed, a handle
     * that could not be had — and the mtime test can never lapse the entry,
     * because the archive's own mtime does not move. Writing the sentinel would
     * make one bad moment permanent.
     */
    public function test_an_unreadable_archive_is_not_remembered(): void
    {
        Storage::disk('local')->put('tasks/7/half.zip', 'not a zip yet');

        $attachment = new Attachment([
            'task_id' => 7,
            'filename' => 'half.zip',
            'original_name' => 'half.zip',
            'storage_path' => 'tasks/7/half.zip',
        ]);

        $this->assertStringContainsString(
            __('app.archive_unreadable'),
            (string) $this->lister->listingFor($attachment)
        );
        Storage::disk('local')->assertMissing($this->lister->cachePath($attachment));

        // The upload finishes: the very next read is the real listing, with no
        // cache entry standing in the way.
        $path = Storage::disk('local')->path('tasks/7/half.zip');
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('notes.txt', 'hello');
        $zip->close();

        $this->assertStringContainsString('notes.txt', (string) $this->lister->listingFor($attachment));
    }

    /**
     * An archive of nothing but directories still draws the files half of the
     * header, so the key needs its {0} form: "no files, 3 folders".
     */
    public function test_an_archive_of_only_folders_says_no_files(): void
    {
        $attachment = $this->archive(['photos/' => '', 'invoices/' => '']);

        $this->assertStringContainsString(
            trans_choice('app.archive_files', 0, ['count' => 0]),
            (string) $this->lister->listingFor($attachment)
        );
        $this->assertStringNotContainsString('0 files', (string) $this->lister->listingFor($attachment));
    }

    public function test_a_missing_file_gets_no_listing(): void
    {
        $this->assertNull($this->lister->listingFor(new Attachment([
            'task_id' => 7,
            'filename' => 'gone.zip',
            'original_name' => 'gone.zip',
            'storage_path' => 'tasks/7/gone.zip',
        ])));
    }

    /**
     * The lister answers for archives and nothing else, whatever the bytes look
     * like — the preview route streams every other kind itself.
     */
    public function test_it_refuses_anything_that_is_not_an_archive(): void
    {
        $attachment = $this->archive(['a.txt' => 'x'], 'bundle.zip');
        $attachment->filename = 'bundle.png';

        $this->assertNull($this->lister->listingFor($attachment));
    }
}

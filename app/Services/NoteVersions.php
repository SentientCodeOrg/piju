<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Note;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * A note's earlier bodies — one per editing turn, not one per 1.2 s autosave
 * (D2 of dev-docs/2026-10-02-notes-bigger-items.md). Online-only: never in the
 * sync feed, read through {@see \App\Http\Controllers\NoteVersionController}.
 *
 * ⚠️ RUNS INSIDE THE SAVE'S TRANSACTION, never its own: a version that lands
 * without the save it was taken for (or the reverse) is the one failure here.
 */
class NoteVersions
{
    public const CAP = 50;

    /** A turn ends after this long without a version being taken. */
    public const TURN_MINUTES = 10;

    /**
     * Keep the body `$note` held BEFORE the pending write, when it is due:
     * the note has no version yet, its newest is over ten minutes old, or
     * the body being replaced was written by somebody else.
     *
     * ⚠️ READS `getOriginal()`, so it is called after the assignment and
     * before `save()` — the only moment both bodies are known.
     *
     * ⚠️ `$live`: a room's stores are credited to whoever typed last, so "the
     * previous writer was somebody else" would keep a version on almost every
     * store of a co-edited note. A live store keeps one at the room's `$first`
     * body write, then by the clock alone (plan D9, §5.5).
     */
    public function keepIfDue(Note $note, int $actorId, bool $live = false, bool $first = false): void
    {
        $by = $note->getOriginal('updated_by');

        if ($first || (!$live && ($by === null || (int) $by !== $actorId))) {
            $this->keep($note);

            return;
        }

        $newest = DB::table('note_versions')->where('note_id', $note->id)->orderByDesc('id')->value('created_at');

        if ($newest === null || Carbon::parse($newest)->lt(now()->subMinutes(self::TURN_MINUTES))) {
            $this->keep($note);
        }
    }

    /**
     * Keep the body `$note` held before any pending write, unconditionally,
     * then drop whatever is past the cap — never `$spare`, the version a
     * restore is about to put back. An empty body is not kept — there is
     * nothing to go back to.
     *
     * @return int|null The new version's id.
     */
    public function keep(Note $note, ?int $spare = null): ?int
    {
        $body = (string) $note->getOriginal('body');

        if (trim($body) === '') {
            return null;
        }

        $at = $note->getOriginal('updated_at') ?? $note->getOriginal('created_at') ?? now();

        $id = (int) DB::table('note_versions')->insertGetId([
            'note_id' => (int) $note->id,
            'title' => mb_substr((string) $note->getOriginal('title'), 0, 200),
            'body' => $body,
            'written_by' => $note->getOriginal('updated_by') ?? $note->getOriginal('created_by'),
            'written_at' => $at,
            'created_at' => now(),
        ]);

        $keep = DB::table('note_versions')->where('note_id', $note->id)
            ->orderByDesc('id')->limit(self::CAP)->pluck('id')->all();

        DB::table('note_versions')->where('note_id', $note->id)
            ->whereNotIn('id', $spare === null ? $keep : [...$keep, $spare])->delete();

        return $id;
    }

    /**
     * Close the turn `$id` opened, so the next edit keeps what a restore
     * just put back. ponytail: by back-dating `created_at` past the turn; it
     * moves the retention edge by ten minutes in a year.
     */
    public function endTurn(int $id): void
    {
        DB::table('note_versions')->where('id', $id)
            ->update(['created_at' => now()->subMinutes(self::TURN_MINUTES)->subSecond()]);
    }

    /**
     * Newest first, as the History list draws them.
     *
     * @return array<int, array{id: int, written_by_name: ?string, written_at: ?string, preview: string}>
     */
    public function listFor(Note $note): array
    {
        $rows = DB::table('note_versions')->where('note_id', $note->id)
            ->orderByDesc('id')->get(['id', 'title', DB::raw('left(body, 2000) as body'), 'written_by', 'written_at']);
        $names = app(HostDirectory::class)->users(
            $rows->pluck('written_by')->filter()->map(fn ($id): int => (int) $id)->unique()->values()->all()
        );

        return $rows->map(fn (object $row): array => [
            'id' => (int) $row->id,
            'written_by_name' => $row->written_by === null ? null : ($names[(int) $row->written_by]['name'] ?? null),
            'written_at' => inReaderZone(Carbon::parse($row->written_at)),
            'preview' => (new Note(['body' => $row->body]))->snippet(200),
        ])->all();
    }

    /**
     * Versions taken longer ago than the retention window — by when they
     * were TAKEN, so the snapshot of a body untouched for two years survives
     * the edit that replaced it.
     */
    public function purgeOlderThan(int $days, bool $testMode = false, int $limit = TaskPurgeService::EVENT_LIMIT): int
    {
        $cutoff = now()->subDays(max(1, $days));
        $stale = static fn () => DB::table('note_versions')->where('created_at', '<', $cutoff);

        if ($testMode) {
            return min((int) $stale()->count(), $limit);
        }

        // Bounded, in batches, like TaskPurgeService::purgeEvents(): the weekly run takes the next slice.
        for ($deleted = 0; $deleted < $limit; $deleted += $removed) {
            $ids = $stale()->orderBy('id')->limit(min(2000, $limit - $deleted))->pluck('id')->all();
            $removed = $ids === [] ? 0 : (int) DB::table('note_versions')->whereIn('id', $ids)->delete();

            if ($removed === 0) {
                break;
            }
        }

        return $deleted;
    }
}

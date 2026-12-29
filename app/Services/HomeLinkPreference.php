<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Which quick links one reader keeps on the product's front page, and in what
 * order.
 *
 * Home grew two hard-coded links into the calendar. Which windows
 * somebody wants one press away is as personal as which cards they read: a
 * reader who lives in the list wants the list, somebody planning a week wants
 * the week grid, and a reader with a saved view of their own wants that.
 *
 * ⚠️ THE MODEL IS {@see HomeCardPreference}, DELIBERATELY, and the vocabulary
 * is the same one: order and removal as ONE stored string, a leading `-` on
 * what has been taken off, the catalogue as the allow-list, and never an
 * exception. A second spelling for "how this reader likes their front page" is
 * how the two come to disagree about what a `-` means.
 *
 * ⚠️ FLAT, WHERE THE CARDS ARE STACKS. A bar is one line — there is no second
 * place a link can be — so the string is `agenda,week,-list,notes` with no
 * `|` in it and no stack index to re-home.
 *
 * ⚠️ AND A REMOVED LINK KEEPS ITS PLACE. `-list` is not "list is gone", it is
 * "list belongs third and is off" — so restoring it puts it back where the
 * reader had it rather than at the end. The view renders a hidden marker in the
 * gap for exactly this reason: the browser rebuilds the whole string from the
 * DOM on every drag, and a removal that left no trace would be dropped from the
 * string by the next drag and then come back visible on the next load.
 *
 * ⚠️ TWO KINDS OF CATALOGUE ENTRY, and the difference is what happens to
 * somebody who has never chosen. A STOCK link is appended, visible, to a bar
 * that has not heard of it — so a link shipped this morning reaches everybody,
 * the same rule HomeCardPreference::apply() follows for a new card. Everything
 * else is add-only: a reader with nine saved views must not find nine pills,
 * and neither must the six windows onto My tasks all be on by default.
 *
 * ⚠️ NEVER THROWS, and never blocks a page. A bar is a convenience: an instance
 * whose column has not been migrated yet, or a write that loses a race, falls
 * back to the stock set rather than taking the front page down — the same rule
 * {@see ViewPreference}, {@see ColumnPreference} and {@see HomeCardPreference}
 * follow.
 *
 * @package App\Services
 */
class HomeLinkPreference
{
    /**
     * The links a reader who has arranged nothing finds on the bar.
     *
     * ⚠️ THE ORDER HERE IS THE ANSWER, and it widens: today, then the whole
     * workload as a list, then the week, then the month, and the board's notes
     * last. The list sits second rather than third because it is the one entry
     * that is not a calendar — three date grids in a row read as one control
     * with three settings, and the reader has to look at the icons to tell
     * which is which. Everything else in the catalogue is add-only:
     * {@see HomeQuickLinks::CATALOGUE} is what exists, this is what is ON.
     *
     * ⚠️ ADDING A KEY HERE PUTS IT ON EVERY BAR, including those of readers who
     * arranged theirs a year ago and never asked for it — apply() appends a
     * stock key a stored string has never heard of, VISIBLE, which is the rule
     * that gets a link shipped this morning to everybody. That is the intended
     * force of this constant and the reason it is short. Somebody who does not
     * want it presses ✕; somebody who wants THIS list back presses "Reset
     * links". {@see forget()}.
     *
     * @var string[]
     */
    public const STOCK = ['agenda', 'list', 'week', 'month', 'notes'];

    /** How a removed link is written in the stored string. */
    private const REMOVED_MARK = '-';

    /**
     * The bar to draw, plus what this reader has taken off it.
     *
     * ⚠️ THE CATALOGUE DECIDES WHAT EXISTS; the stored row only decides the
     * order and the removing. So a key that is no longer a link is dropped
     * rather than drawn as an empty pill, and a saved view somebody deleted
     * stops being on the bar the moment it stops existing.
     *
     * @param int $adminId
     * @param array<string, array<string, mixed>> $catalogue Keyed by link key —
     *        {@see HomeQuickLinks::forAdmin()}.
     * @return array{links: array<int, array<string, mixed>>, removed: array<int, array{key: string, label: string}>}
     */
    public function bar(int $adminId, array $catalogue): array
    {
        return self::apply($this->stored($adminId), $catalogue);
    }

    /**
     * Remember one reader's bar.
     *
     * ⚠️ THE WHOLE BAR, EVERY TIME, hidden entries included — the same contract
     * {@see HomeCardPreference::remember()} states. There is no "take this one
     * off" write, because a partial update could not say where a link that is
     * not mentioned belongs.
     *
     * @param int $adminId
     * @param array<int, string> $keys Link keys in draw order. A key opening
     *        with `-` has been taken off, which is what the browser posts.
     * @param array<string, array<string, mixed>> $catalogue The allow-list.
     * @return bool Whether a bar was actually stored.
     */
    public function remember(int $adminId, array $keys, array $catalogue): bool
    {
        $stored = self::encode($keys, $catalogue);

        if ($stored === '') {
            // ⚠️ AN EMPTY BAR IS NOT AN ARRANGEMENT, and this is the one place
            // that could be argued the other way — somebody CAN take every link
            // off. They cannot say so with an empty string, though, because the
            // resolver could not tell it from "the browser posted junk" or from
            // a row written before the column existed. Taking all four off
            // stores `-agenda,-week,-list,-notes`, which is four marks and not
            // an empty string, so the real case survives this guard.
            return false;
        }

        try {
            DB::table('home_preferences')->upsert(
                [['user_id' => $adminId, 'cards' => '', 'links' => $stored, 'updated_at' => now()]],
                ['user_id'], ['links', 'updated_at']
            );
        } catch (Throwable $e) {
            // A bar nobody could save is a bar nobody notices. Losing the page
            // over it would be the actual failure.
            return false;
        }

        return true;
    }

    /**
     * Throw one reader's bar away, back to the stock set.
     *
     * ⚠️ THE COLUMN IS NULLED, NOT THE ROW DELETED. That row holds the CARDS
     * too — the two preferences share `task_home_preferences` — so deleting it
     * here would reset an arrangement nobody asked about. The card reset is a
     * separate press for the same reason, and it deletes the row only because
     * it means both.
     *
     * ⚠️ AND NOT `updateOrInsert`. A reader with no row has nothing to reset:
     * they are already reading the stock bar, and writing a row of nulls to say
     * so would be a row that exists for no reason.
     *
     * ⚠️ NULL RATHER THAN THE STOCK KEYS WRITTEN OUT, for the reason
     * {@see HomeCardPreference::forget()} gives: a string saying what
     * {@see STOCK} says stops agreeing with it the next time this bar gains a
     * link, and the reader would have been pinned to the set of the day they
     * pressed the button.
     *
     * @param int $adminId
     * @return void
     */
    public function forget(int $adminId): void
    {
        try {
            DB::table('home_preferences')
                ->where('user_id', $adminId)
                ->update(['links' => null, 'updated_at' => now()]);
        } catch (Throwable $e) {
            // A bar nobody could reset is a bar nobody notices; the reader's
            // own is what they were already reading.
        }
    }

    /**
     * One stored bar, as the keys it was written as.
     *
     * @param int $adminId
     * @return array<int, string> Raw stored keys, `-` marks kept.
     */
    private function stored(int $adminId): array
    {
        try {
            $row = DB::table('home_preferences')
                ->where('user_id', $adminId)
                ->value('links');
        } catch (Throwable $e) {
            // The column may not be there yet. The stock bar is the answer.
            return [];
        }

        return self::split(is_string($row) ? $row : '');
    }

    /**
     * A stored bar laid over the links that actually exist.
     *
     * Pure, and separated from the query above so it can be unit-tested with no
     * container and no database — which is where every rule in this class's
     * docblock is actually pinned.
     *
     * @param array<int, string> $stored Raw stored keys.
     * @param array<string, array<string, mixed>> $catalogue Keyed by link key.
     * @return array{links: array<int, array<string, mixed>>, removed: array<int, array{key: string, label: string}>}
     */
    public static function apply(array $stored, array $catalogue): array
    {
        $links = [];
        $removed = [];
        $seen = [];

        foreach ($stored as $name) {
            $isOff = str_starts_with($name, self::REMOVED_MARK);
            $key = $isOff ? substr($name, 1) : $name;

            if (!isset($catalogue[$key]) || isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;

            if ($isOff) {
                $removed[] = [
                    'key' => $key,
                    'label' => (string) ($catalogue[$key]['label'] ?? $key),
                ];

                continue;
            }

            $links[] = $catalogue[$key] + ['key' => $key];
        }

        // ⚠️ ONLY THE STOCK SET IS APPENDED — see the class docblock. A reader
        // who has arranged their bar and a reader who never has both end up
        // with a link shipped after they last touched it; neither ends up with
        // every window and every saved view they have ever made.
        foreach (self::STOCK as $key) {
            if (isset($seen[$key]) || !isset($catalogue[$key])) {
                continue;
            }

            $seen[$key] = true;
            $links[] = $catalogue[$key] + ['key' => $key];
        }

        return ['links' => $links, 'removed' => $removed];
    }

    /**
     * A posted bar as the string to store.
     *
     * ⚠️ THE CATALOGUE IS THE ALLOW-LIST, on the way IN as well as out. A key
     * it does not know is dropped rather than stored, which is what keeps a
     * posted string from reaching the view's `href` with anything of its own
     * choosing. Both halves matter: dropping only on read would leave the row
     * itself a place somebody could park a value.
     *
     * @param array<int, string> $keys
     * @param array<string, array<string, mixed>> $catalogue
     * @return string
     */
    private static function encode(array $keys, array $catalogue): string
    {
        $written = [];
        $seen = [];

        foreach ($keys as $name) {
            $name = (string) $name;
            $isOff = str_starts_with($name, self::REMOVED_MARK);
            $key = $isOff ? substr($name, 1) : $name;

            if (!isset($catalogue[$key]) || isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $written[] = $isOff ? self::REMOVED_MARK . $key : $key;
        }

        return implode(',', $written);
    }

    /**
     * A stored string as its keys.
     *
     * @param string $stored
     * @return array<int, string>
     */
    private static function split(string $stored): array
    {
        if (trim($stored) === '') {
            return [];
        }

        return array_values(array_filter(
            array_map('trim', explode(',', $stored)),
            static fn (string $name): bool => $name !== '' && $name !== self::REMOVED_MARK
        ));
    }
}

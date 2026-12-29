<?php

namespace App\Services;

use DateTimeInterface;

/**
 * What an edit was made against, and which of its fields have moved since.
 *
 * An edit posted from this product is SPARSE — the drawer saves one field at a
 * time and an absent key means "leave it" — and until now it was also BLIND: a
 * title typed on a phone in a tunnel overwrote whatever the title had become by
 * the time the request landed, and nothing anywhere said so. Phase 4 of
 * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md` closes that, and
 * this class is the whole of the decision. It touches no model, no container
 * and no database, so it can be argued with in a plain unit test.
 *
 * The client may send, beside the edit, the values it last SAW:
 *
 *     { "title": "Draft the report", "base": { "title": "Draft the report" } }
 *
 * and for each field being written, against `$current` from `getOriginal()`:
 *
 *   - **no `base` entry for that field** → no check at all, today's behaviour
 *     to the byte. This is the same bargain `App\Http\Middleware\IdempotentWrite`
 *     makes: no header, no behaviour. Every existing caller — the drawer, the
 *     inline list editors, curl, every test — sends none and must keep working
 *     unchanged, so the default cannot be "check".
 *   - **`current` equals `base`** → nobody moved it. Apply.
 *   - **`current` differs from `base` but the new value already IS `current`**
 *     → somebody has already made this exact change. Apply as a no-op and say
 *     nothing. ⚠️ THIS CASE IS THE REPLAYED QUEUE ENTRY, and getting it wrong
 *     is what would make the offline outbox unusable: a tick that reached the
 *     server and whose REPLY died comes back through the queue unchanged, and
 *     answering it with a conflict would put a red pill on the reader's own
 *     work, already saved, every time a train went into a tunnel.
 *   - **otherwise** → a conflict on that field, and on that field only.
 *
 * ⚠️ A CONFLICT REFUSES ONE FIELD AND NEVER THE REQUEST. One stale title must
 * not throw away the four good edits sent beside it — that is the failure this
 * whole phase exists to avoid, and it is why {@see split()} returns two lists
 * rather than throwing.
 *
 * ⚠️ NULL IS A VALUE HERE AND ABSENCE IS NOT, on both sides. `base: {"due_date":
 * null}` says "I last saw no deadline", which is a perfectly ordinary thing to
 * have seen and is checked like any other value; a `base` with no `due_date`
 * key says "I am not claiming to know", and is not checked at all. The same
 * distinction already governs the payload itself — an explicit null CLEARS a
 * column and an absent key leaves it — so `array_key_exists()` is used
 * throughout and `isset()` appears nowhere in this file.
 *
 * ⚠️ AND THE TWO SIDES ARRIVE IN DIFFERENT SHAPES, WHICH IS WHY THERE IS A
 * NORMALISER. `$current` comes from `Model::getOriginal()`, which applies the
 * casts — so `due_date` is a Carbon and `duration_minutes` is an int — while
 * `$base` came off a wire as text. A `===` between those two is false for every
 * date ever sent, so every edit to a task with a deadline would conflict with
 * itself. {@see normalise()} is where that is flattened, and it is deliberately
 * a string-space comparison rather than a cast-space one: casting the client's
 * value would mean parsing hostile input and catching what it throws.
 *
 * @package App\Services
 */
final class EditBase
{
    /**
     * Split an edit into what may be written and what has moved underneath it.
     *
     * ⚠️ THE CALLER INTERSECTS FIRST. Only fields the endpoint actually WRITES
     * should reach here: a base entry naming a key the service filters out
     * would raise a conflict about a value nothing was going to store, which is
     * a refusal the reader can neither understand nor clear.
     *
     * @param array<string, mixed> $attributes What is being written.
     * @param array<string, mixed> $base What the client last saw, per field.
     * @param array<string, mixed> $current `getOriginal()`, per field.
     * @return array{
     *     apply: array<string, mixed>,
     *     applied: array<int, string>,
     *     conflicts: array<int, array{field: string, yours: string|null, theirs: string|null}>
     * }
     */
    public static function split(array $attributes, array $base, array $current): array
    {
        $apply = [];
        $conflicts = [];

        foreach ($attributes as $field => $value) {
            // Not claimed, not checked — the default, and the one every caller
            // written before this phase takes.
            if (!array_key_exists($field, $base)) {
                $apply[$field] = $value;

                continue;
            }

            // A column the row does not carry reads as null rather than as a
            // reason to refuse: `getOriginal()` holds only what was selected,
            // and a field missing from it has certainly not been moved by
            // anybody since the client read it.
            $held = array_key_exists($field, $current) ? $current[$field] : null;

            // Nobody moved it, OR somebody already made this exact change.
            // Both apply, and neither says a word.
            if (self::same($held, $base[$field]) || self::same($held, $value)) {
                $apply[$field] = $value;

                continue;
            }

            // ⚠️ BOTH VALUES TRAVEL BACK, NORMALISED THE SAME WAY. A tray that
            // only said "the title changed" leaves the reader with a refusal
            // and no way to act on it; the two values side by side are the
            // whole of what lets a person choose. Normalised rather than echoed
            // so that `theirs` is in exactly the shape the client may send back
            // as its NEXT `base` — otherwise resolving a conflict would need a
            // second round trip to learn the value it had just been told.
            $conflicts[] = [
                'field' => $field,
                'yours' => self::normalise($value),
                'theirs' => self::normalise($held),
            ];
        }

        return [
            'apply' => $apply,
            'applied' => array_keys($apply),
            'conflicts' => $conflicts,
        ];
    }

    /**
     * Are these two the same value, allowing for the shapes a wire has?
     *
     * ⚠️ STRINGS MEET TRIMMED, ON BOTH SIDES. `TrimStrings` trims the edited
     * value but not the `base` a client held (the client keeps what it SENT, with
     * its trailing space), and MCP stores a description raw — so an exact compare
     * 409s every edit after a trailing space, or every edit of an untrimmed row.
     * Trimming cannot change which task box a tick flips: `parse()` trims too.
     *
     * @param mixed $a
     * @param mixed $b
     * @return bool
     */
    public static function same(mixed $a, mixed $b): bool
    {
        return self::trimmed(self::normalise($a)) === self::trimmed(self::normalise($b));
    }

    private static function trimmed(?string $value): ?string
    {
        return $value === null ? null : trim($value);
    }

    /**
     * One value, flattened into the string space both sides can be compared in.
     *
     * ⚠️ NULL SURVIVES AS NULL AND NEVER BECOMES `''`. They are two different
     * facts on every nullable column this product has — "there is no deadline"
     * against "the deadline is the empty string", which is not a date — and
     * collapsing them would make clearing a field look like never having set
     * it. `''` and null DO meet, but they meet upstream: `ConvertEmptyStringsToNull`
     * runs over the payload and over the base map alike, so a client that sends
     * `""` for a cleared box has already had it turned into null by the time
     * anything here sees it, on both sides at once.
     *
     * ⚠️ A DATE AT MIDNIGHT IS A DAY. `due_date` is cast `date:Y-m-d`, so
     * `getOriginal()` hands back a Carbon at 00:00:00 while the client sends
     * `"2026-09-10"`. Comparing those raw is the bug that would make every task
     * with a deadline conflict with itself on every save.
     *
     * ⚠️ AND A TIME WITH NO SECONDS IS THE SAME MINUTE. `due_time` is a TIME
     * column with no cast, which MySQL hands back as `"09:30:00"` and sqlite as
     * whatever was written to it — so the drawer's `"09:30"` matches on one
     * driver and not the other. That is precisely the class of difference the
     * product's date columns have already produced twice, and it is invisible to
     * a sqlite-only suite, so it is normalised here rather than trusted.
     *
     * @param mixed $value
     * @return string|null
     */
    public static function normalise(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        if ($value instanceof DateTimeInterface) {
            return $value->format('H:i:s') === '00:00:00'
                ? $value->format('Y-m-d')
                : $value->format('Y-m-d H:i:s');
        }

        if (is_bool($value)) {
            // What a checkbox posts, what sqlite stores and what MySQL returns
            // for the same fact, all spelled one way.
            return $value ? '1' : '0';
        }

        if (is_int($value) || is_float($value)) {
            return (string) $value;
        }

        if (!is_string($value)) {
            // ⚠️ NOT null, WHICH WOULD MAKE AN ARRAY EQUAL TO A CLEARED FIELD.
            // Nothing should reach here — the caller intersects against the
            // scalar columns the endpoint writes, and the request refuses a
            // non-scalar base — so this is a floor rather than a path, and it
            // is one that keeps un-comparable values un-equal to null.
            return 'json:' . (string) json_encode($value);
        }

        $text = $value;

        if (preg_match('/^(\d{4}-\d{2}-\d{2})[ T]00:00:00(\.0+)?Z?$/', $text, $found) === 1) {
            return $found[1];
        }

        if (preg_match('/^(\d{2}:\d{2}):00$/', $text, $found) === 1) {
            return $found[1];
        }

        return $text;
    }
}

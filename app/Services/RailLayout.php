<?php

namespace App\Services;

/**
 * How one person arranged the rail's movable rows, and the one rule that turns
 * that arrangement into what is drawn.
 *
 * ⚠️ A `preferences` ROW, NOT A TABLE — `rail_layout`, through
 * {@see TaskPreferences}, the way {@see SuggestionsPreference} is stored. The
 * shape is `{"order": [keys], "more": [keys]}`, or no row for the default.
 * Keys are the WEB's names (`spaces`, never the desktop's `boards`).
 *
 * ⚠️ {@see arrange()} HAS A TWIN IN TYPESCRIPT, `packages/core/view/railLayout.ts`
 * `arrangeRail()`, and the two are held together by one test vector,
 * `tests/fixtures/rail-layout-cases.json`, read by `RailLayoutFixtureTest` and
 * by `railLayout.test.ts`. Change the rule here and the vector is what fails
 * over there.
 *
 * ⚠️ THE FIXED ROWS ARE NEVER IN A LAYOUT. Search, Home and My tasks come first,
 * in table order, and cannot move or go into More; a layout that names one is
 * normalised on write, not refused, so a newer client's key never costs the
 * whole command.
 *
 * @package App\Services
 */
final class RailLayout
{
    /** Where the layout lives in `preferences`. */
    public const SETTING_KEY = 'rail_layout';

    /** Drawn first, in table order, never moved and never in More. */
    public const FIXED = ['search', 'home', 'mine'];

    /** Where a row the person has not placed yet goes. */
    public const DEFAULT_MORE = ['focus', 'habits', 'trash'];

    /**
     * Every row a person may move: the rail's `primary` rows less the fixed
     * ones, in table order. A primary row added to the table later is movable
     * the day it exists.
     *
     * @return list<string>
     */
    public static function movable(): array
    {
        $keys = [];

        foreach (TasksNavigation::items() as $key => $item) {
            if ($item['placement'] === 'primary' && !in_array($key, self::FIXED, true)) {
                $keys[] = (string) $key;
            }
        }

        return $keys;
    }

    /**
     * Which movable rows are drawn flat and which sit in More.
     *
     * @param array{order: list<string>, more: list<string>}|null $saved The person's layout, or null for the default.
     * @param list<string> $present The movable keys this reader has, in table order.
     * @return array{top: list<string>, more: list<string>}
     */
    public static function arrange(?array $saved, array $present): array
    {
        if ($saved === null) {
            $more = array_values(array_intersect($present, self::DEFAULT_MORE));

            // A single row stays flat: a group of one is a click for nothing.
            if (count($more) < 2) {
                $more = [];
            }

            return ['top' => array_values(array_diff($present, $more)), 'more' => $more];
        }

        $order = array_values(array_unique([
            ...array_intersect($saved['order'], $present),
            ...array_diff($present, $saved['order']),
        ]));
        $top = [];
        $more = [];

        foreach ($order as $key) {
            // A key the layout never placed takes its default place.
            $inMore = in_array($key, $saved['order'], true)
                ? in_array($key, $saved['more'], true)
                : in_array($key, self::DEFAULT_MORE, true);

            if ($inMore) {
                $more[] = $key;
            } else {
                $top[] = $key;
            }
        }

        return ['top' => $top, 'more' => $more];
    }

    /**
     * The person's saved layout, or null when they have none (or the stored
     * value is not a layout: a bad row falls to the default, never throws).
     *
     * @return array{order: list<string>, more: list<string>}|null
     */
    public static function forUser(int $userId): ?array
    {
        $stored = app(TaskPreferences::class)->get($userId, self::SETTING_KEY);

        if (!is_array($stored) || !is_array($stored['order'] ?? null) || !is_array($stored['more'] ?? null)) {
            return null;
        }

        return ['order' => self::strings($stored['order']), 'more' => self::strings($stored['more'])];
    }

    /**
     * Store a layout, normalised, or forget it (null) so the default answers.
     *
     * ⚠️ NORMALISED, NOT REFUSED: only movable keys survive, duplicates go, and
     * `more` is cut to `more ∩ order` (a row in More that is not in the order
     * has no place to sit). A previously stored row the body leaves out (one
     * the reader lacks today) is merged back where it was; a null still
     * forgets everything.
     *
     * @param array{order?: mixed, more?: mixed}|null $layout
     * @return bool Whether the write landed.
     */
    public static function remember(int $userId, ?array $layout): bool
    {
        $preferences = app(TaskPreferences::class);

        if ($layout === null) {
            return $preferences->forget($userId, self::SETTING_KEY);
        }

        $movable = self::movable();
        $order = array_values(array_unique(array_intersect(self::strings($layout['order'] ?? []), $movable)));
        $more = array_values(array_intersect($order, self::strings($layout['more'] ?? [])));

        // ⚠️ A ROW THE BODY DOES NOT NAME KEEPS ITS PLACE. A client sends only
        // the rows its reader has NOW, so Habits switched off would otherwise
        // lose its saved position and its More membership on every save. Each
        // goes back in right after the nearest row that preceded it before.
        $previous = self::forUser($userId) ?? ['order' => [], 'more' => []];

        foreach ($previous['order'] as $at => $key) {
            if (in_array($key, $order, true) || !in_array($key, $movable, true)) {
                continue;
            }

            $after = -1;

            for ($back = $at - 1; $back >= 0 && $after === -1; $back--) {
                $found = array_search($previous['order'][$back], $order, true);
                $after = $found === false ? -1 : $found;
            }

            array_splice($order, $after + 1, 0, [$key]);

            if (in_array($key, $previous['more'], true)) {
                $more[] = $key;
            }
        }

        return $preferences->put($userId, self::SETTING_KEY, ['order' => $order, 'more' => $more]);
    }

    /**
     * @param mixed $list
     * @return list<string>
     */
    private static function strings(mixed $list): array
    {
        return is_array($list) ? array_values(array_filter($list, 'is_string')) : [];
    }
}

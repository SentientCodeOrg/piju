<?php

namespace App\Services;

/**
 * A board's own view-switch — `app.partials.view-switch`'s `$viewTabs` and
 * `$viewHref`, read off {@see SpaceTabs::CATALOGUE} instead of drawn twice.
 *
 * ⚠️ MOVED OUT OF {@see ActivityScreen}, which had it first and hard-coded
 * `'current' => $key === 'activity'`. Files (work surfaces page 4) is the
 * second caller and its `$viewHref` is not Activity's — see below — so the
 * body is parameterised here rather than copied a second time.
 *
 * ⚠️ `inertia` READS {@see SpaceTabs::REACT_VIEWS}, NEVER `Chrome::isReact()`.
 * `isReact()` matches by URL PREFIX and discards the query string entirely, so
 * it cannot tell `?view=board` from `?view=activity` on the very same
 * `/spaces/{id}` path — the day `/spaces` itself joins `Chrome::REACT`, every
 * tab on every board would answer `true` in one line nobody touched here. See
 * dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.7.
 *
 * @package App\Services
 */
final class SpaceTabStrip
{
    /**
     * @param int $spaceId
     * @param string $spaceUrl SpacePath::for($spaceId, $name), or the caller's
     *        own stand-in (`/mine`).
     * @param array<string, mixed> $boardQuery Carried by every tab, the way
     *        the toolbar's filters, order and grouping survive stepping onto
     *        this tab and back.
     * @param string $current The tab this page is drawing — `'activity'`,
     *        `'files'`, and so on.
     * @param callable|null $href `fn(?string $wanted): string`, one argument,
     *        called with `null` for the board. Given where a page's own tab
     *        must outrank a bare URL differently from the default — Files runs
     *        every tab through {@see TaskSavedViewService::switchTo()}, which
     *        Activity's own board tab does not. Omitted, this builds the plain
     *        `$boardQuery + ['view' => $wanted]` href {@see ActivityScreen}
     *        used before this class existed.
     * @param array<int, string>|null $without dev-docs/2026-09-09-pijuapp-my-tasks.md
     *        §6 stage 1's widening, for `/mine`'s caller
     *        ({@see \App\Services\Mine\MineScreen}) — the same vocabulary
     *        `app.partials.view-switch`'s own `$viewTabsWithout` uses for the
     *        same idea. ⚠️ NULL (the default) is "ask {@see SpaceTabs::hiddenFor()}",
     *        exactly as before; an ARRAY — `[]` included — REPLACES that call
     *        entirely rather than adding to its answer, and `$spaceId` then
     *        goes unused. That is deliberate, not a shortcut: `/mine` spans
     *        every personal board the reader has across every workspace, so no
     *        SINGLE board's `space_tabs` row could ever be the right one to
     *        ask, and intersecting several would make the strip flicker as
     *        boards are added and removed — the same reasoning
     *        `app.partials.view-switch`'s own docblock states for why My
     *        tasks's `$viewTabsWithout` is a literal (`['activity']`) rather
     *        than a board's setting. Widened here, with a parameter, rather
     *        than a second copy of this method's body — this class exists
     *        precisely because that body was about to be written a third time.
     * @param int $tenantId The board's own workspace, whose calendar default
     *        the Calendar tab's word reads — `0` for `/mine`, as its calendar does.
     * @param string|null $calendarMode The reader's last-used mode, when the
     *        caller already resolved it; null asks {@see CalendarPreference}.
     * @return array{label: string, items: array<int, array<string, mixed>>}
     */
    public static function for(
        int $spaceId,
        string $spaceUrl,
        array $boardQuery,
        string $current,
        ?callable $href = null,
        ?array $without = null,
        int $tenantId = 0,
        ?string $calendarMode = null
    ): array {
        $hidden = $without ?? app(SpaceTabs::class)->hiddenFor($spaceId);
        $items = [];

        foreach (SpaceTabs::CATALOGUE as $key => $entry) {
            if (in_array($key, $hidden, true)) {
                continue;
            }

            [$icon, $labelKey] = $entry;
            // ⚠️ `null` FOR THE BOARD, AND ONLY HERE — the switcher's own rule:
            // the board tab is written as a BARE url so an untouched board
            // keeps the link people copy.
            $wanted = $key === 'board' ? null : $key;

            $item = [
                'key' => $key,
                'glyph' => 'fas ' . $icon,
                'label' => __($labelKey),
                'href' => $href !== null ? $href($wanted) : self::viewHref($spaceUrl, $boardQuery, $wanted),
                'current' => $key === $current,
                'inertia' => in_array($key, SpaceTabs::REACT_VIEWS, true),
            ];

            // The Calendar tab's own dropdown: each mode is the tab's href
            // plus `cal=`, which CalendarPreference::resolve() lets win.
            // Off the calendar the tab reads the reader's last-used mode, the
            // one its bare `?view=calendar` href lands in (no `?cal=` there).
            if ($key === 'calendar') {
                if ($key !== $current) {
                    $last = $calendarMode
                        ?? app(CalendarPreference::class)->resolve((int) auth()->id(), null, null, $tenantId)['mode'];
                    $item['label'] = __('app.calendar_' . $last);
                    $item['glyph'] = 'fas ' . CalendarWindow::GLYPHS[$last];
                }

                $item['modesLabel'] = __('app.calendar_window');
                $item['modes'] = array_map(static fn (string $mode): array => [
                    'mode' => $mode,
                    'label' => __('app.calendar_' . $mode),
                    'glyph' => 'fas ' . CalendarWindow::GLYPHS[$mode],
                    'href' => $item['href'] . (str_contains($item['href'], '?') ? '&' : '?') . 'cal=' . $mode,
                ], CalendarWindow::MODES);
            }

            $items[] = $item;
        }

        return ['label' => __('app.view'), 'items' => $items];
    }

    /**
     * One tab's href — `app.partials.view-switch`'s `$viewHref` closure,
     * exactly, and the default {@see self::for()} falls back to when the
     * caller has nothing more specific to say.
     *
     * @param string $spaceUrl
     * @param array<string, mixed> $boardQuery
     * @param string|null $wanted null for the board.
     * @return string
     */
    private static function viewHref(string $spaceUrl, array $boardQuery, ?string $wanted): string
    {
        $parameters = array_filter(
            array_merge($boardQuery, ['view' => $wanted]),
            static fn ($value): bool => $value !== null && $value !== ''
        );

        return $spaceUrl . ($parameters === [] ? '' : '?' . http_build_query($parameters));
    }
}

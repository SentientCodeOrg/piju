<?php

namespace App\Services;

/**
 * The icons a space may be given, by what they MEAN rather than what they are
 * called.
 *
 * ⚠️ THIS EXISTS SO NOBODY HAS TO KNOW FONT AWESOME. The settings screen used
 * to offer a text box containing `fas fa-inbox`, which asks a fundraiser
 * choosing a picture for their board to know a CSS framework's class names.
 * The picker offers these; the key is a translation key, the value is the class
 * that reaches the markup.
 *
 * ⚠️ NARROWING WHAT CAN BE CHOSEN IS NOT VALIDATION. The value still lands in a
 * class attribute, so `SpaceRequest` keeps its shape check — a picker can be
 * bypassed by anything that can post.
 *
 * ⚠️ SEVENTY, IN GROUPS, AND IT USED TO BE SIXTEEN IN ONE HEAP. Sixteen was
 * argued as "recognisable pictures beat two thousand a reader has to scroll",
 * and the first half of that is still true — every glyph here reads at 14px and
 * every one names something a board could BE. What sixteen actually meant was
 * that a team board, a bug board and a travel board all ended up as the same
 * grey rectangle, because none of the sixteen was any of them. The answer to a
 * long list is headings, not a short list: {@see GROUPS} cuts it into seven
 * runs of eight or so, which is a list you scan rather than read.
 *
 * ⚠️ EVERY CLASS HERE IS CHECKED AGAINST THE BUNDLED FONT, not against
 * fontawesome.com. `public/assets/fontawesome` is Free 7.3.1, and a class the
 * build does not carry is not an error anywhere — it is an empty box in the
 * picker and an empty box on the board.
 *
 * @package App\Services
 */
final class SpaceIcons
{
    /**
     * Translation key suffix => Font Awesome class.
     *
     * The suffix is used as `tasks.icon_<key>`, so adding one here needs a
     * matching line in each lang file. `BrowserTranslationsTest` and
     * `SpaceIconsTest` are what stop one being forgotten.
     *
     * ⚠️ THE SIXTEEN ORIGINALS KEEP THEIR KEYS AND THEIR CLASSES. The class is
     * what is stored on the row, so renaming one here would not migrate a
     * board — it would leave it carrying a glyph the picker no longer offers,
     * and `offers()` would answer false for something the reader chose from
     * this very list.
     *
     * @var array<string, string>
     */
    public const CHOICES = [
        // ── Work ─────────────────────────────────────────────────────────
        'inbox' => 'fas fa-inbox',
        'board' => 'fas fa-table-columns',
        'list' => 'fas fa-list-check',
        'document' => 'fas fa-file-lines',
        'folder' => 'fas fa-folder-open',
        'notes' => 'fas fa-note-sticky',
        'briefcase' => 'fas fa-briefcase',
        'archive' => 'fas fa-box-archive',
        'clipboard' => 'fas fa-clipboard-check',

        // ── Planning ─────────────────────────────────────────────────────
        'calendar' => 'fas fa-calendar-days',
        'clock' => 'fas fa-clock',
        'hourglass' => 'fas fa-hourglass-half',
        'target' => 'fas fa-bullseye',
        'route' => 'fas fa-route',
        'repeat' => 'fas fa-repeat',
        'flag' => 'fas fa-flag',
        'project' => 'fas fa-diagram-project',

        // ── People ───────────────────────────────────────────────────────
        'people' => 'fas fa-users',
        'heart' => 'fas fa-heart',
        'handshake' => 'fas fa-handshake',
        'comments' => 'fas fa-comments',
        'client' => 'fas fa-user-tie',
        'learning' => 'fas fa-graduation-cap',
        'megaphone' => 'fas fa-bullhorn',
        'envelope' => 'fas fa-envelope',

        // ── Money ────────────────────────────────────────────────────────
        'money' => 'fas fa-hand-holding-dollar',
        'coins' => 'fas fa-coins',
        'receipt' => 'fas fa-receipt',
        'card' => 'fas fa-credit-card',
        'cart' => 'fas fa-cart-shopping',
        'chart' => 'fas fa-chart-line',
        'pie' => 'fas fa-chart-pie',

        // ── Making ───────────────────────────────────────────────────────
        'code' => 'fas fa-code',
        'bug' => 'fas fa-bug',
        'rocket' => 'fas fa-rocket',
        'laptop' => 'fas fa-laptop',
        'server' => 'fas fa-server',
        'database' => 'fas fa-database',
        'palette' => 'fas fa-palette',
        'tools' => 'fas fa-screwdriver-wrench',
        'camera' => 'fas fa-camera',
        'music' => 'fas fa-music',

        // ── Places ───────────────────────────────────────────────────────
        'building' => 'fas fa-building',
        'house' => 'fas fa-house',
        'store' => 'fas fa-store',
        'globe' => 'fas fa-globe',
        'plane' => 'fas fa-plane',
        'truck' => 'fas fa-truck',
        'book' => 'fas fa-book',
        'food' => 'fas fa-utensils',
        'coffee' => 'fas fa-mug-hot',
        'leaf' => 'fas fa-leaf',
        'seedling' => 'fas fa-seedling',
        'sun' => 'fas fa-sun',
        'paw' => 'fas fa-paw',
        'fitness' => 'fas fa-dumbbell',

        // ── Symbols ──────────────────────────────────────────────────────
        'star' => 'fas fa-star',
        'bookmark' => 'fas fa-bookmark',
        'idea' => 'fas fa-lightbulb',
        'shield' => 'fas fa-shield-halved',
        'trophy' => 'fas fa-trophy',
        'pin' => 'fas fa-thumbtack',
        'tag' => 'fas fa-tag',
        'bell' => 'fas fa-bell',
        'key' => 'fas fa-key',
        'puzzle' => 'fas fa-puzzle-piece',
        'done' => 'fas fa-circle-check',
        'risk' => 'fas fa-triangle-exclamation',
        'fire' => 'fas fa-fire',
        'gear' => 'fas fa-gear',
    ];

    /**
     * The headings the picker draws, and which choices sit under each.
     *
     * ⚠️ THE GROUP KEY IS A TRANSLATION KEY TOO — `tasks.icon_group_<key>`.
     *
     * ⚠️ AND EVERY CHOICE BELONGS TO EXACTLY ONE GROUP. A glyph in two runs is
     * a glyph a reader finds twice and cannot tell apart, and `SpaceIconsTest`
     * fails the build on a choice that is in none or in more than one — the
     * failure that would otherwise ship is an icon that quietly stops being
     * offered because nobody listed it here.
     *
     * @var array<string, array<int, string>>
     */
    public const GROUPS = [
        'work' => ['inbox', 'board', 'list', 'document', 'folder', 'notes', 'briefcase', 'archive', 'clipboard'],
        'planning' => ['calendar', 'clock', 'hourglass', 'target', 'route', 'repeat', 'flag', 'project'],
        'people' => ['people', 'heart', 'handshake', 'comments', 'client', 'learning', 'megaphone', 'envelope'],
        'money' => ['money', 'coins', 'receipt', 'card', 'cart', 'chart', 'pie'],
        'making' => ['code', 'bug', 'rocket', 'laptop', 'server', 'database', 'palette', 'tools', 'camera', 'music'],
        'places' => ['building', 'house', 'store', 'globe', 'plane', 'truck', 'book', 'food', 'coffee', 'leaf', 'seedling', 'sun', 'paw', 'fitness'],
        'symbols' => ['star', 'bookmark', 'idea', 'shield', 'trophy', 'pin', 'tag', 'bell', 'key', 'puzzle', 'done', 'risk', 'fire', 'gear'],
    ];

    /**
     * The one a space gets when nobody has chosen.
     */
    public const FALLBACK = 'fas fa-inbox';

    /**
     * Whether this class is one the picker offers.
     *
     * Used to decide whether an existing space's icon can be shown as selected;
     * a space carrying something else keeps it until somebody chooses again.
     *
     * @param string|null $class
     * @return bool
     */
    public static function offers(?string $class): bool
    {
        return $class !== null && in_array($class, self::CHOICES, true);
    }

    /**
     * The catalogue as the picker draws it: heading, then its glyphs.
     *
     * Built here rather than in the view so the view has no opinion about the
     * order and no way to draw a group the catalogue does not have.
     *
     * @return array<string, array<string, string>> group key => (choice key => class)
     */
    public static function grouped(): array
    {
        $grouped = [];

        foreach (self::GROUPS as $group => $keys) {
            foreach ($keys as $key) {
                if (isset(self::CHOICES[$key])) {
                    $grouped[$group][$key] = self::CHOICES[$key];
                }
            }
        }

        return $grouped;
    }
}

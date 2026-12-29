<?php

namespace App\Services\System;

/**
 * One page of a list in the system section, and the two links either side.
 *
 * ⚠️ THIS REPLACES A RULE THIS CODEBASE STATED FIVE TIMES AND MEANT ONCE. Every
 * capped list here cited {@see \App\Services\WorkspacePicker::LIMIT}'s "a cap,
 * not a page: the search box beside it is the answer to a list that is too
 * long, and paging would be a second way to walk every customer's address one
 * screen at a time." That argument is true of the PICKER — a typeahead is
 * narrowed by typing, and a `<select>` with a Next button is not a thing — and
 * it was wrong everywhere else: a superadmin who can search can already reach
 * every row, so the cap withheld nothing and merely made the fifty-first
 * account, board, workspace or failed job unreachable through the product.
 *
 * ⚠️ OFFSET, WHERE THE AUDIT LOG USES A KEYSET WALK, and the difference is not
 * an oversight. {@see \App\Services\SystemAudit::page()} walks by id because it
 * is a RECORD: an entry written between two page loads must neither be skipped
 * nor repeated, and its order is by a unique monotonic column, so a keyset is
 * both possible and required. These lists are a live view of current state,
 * ordered by things that are neither unique nor monotonic — a workspace's name,
 * this month's AI spend, a board's workspace-then-name — where a keyset walk
 * would need the whole sort tuple carried in the URL to say the same thing an
 * offset says in one number.
 *
 * ⚠️ AND THE PAGE NUMBER IS NEVER CLAMPED AGAINST THE TOTAL. Two of these lists
 * learn how many rows matched from a window function computed WITH the rows, so
 * the total is not known until after the query has run with an offset. An
 * out-of-range page is therefore an empty page that can still be walked back
 * from — `hasPrevious()` is true, `hasNext()` is false — rather than a silent
 * redirect to page one, which would lose a bookmark the moment a row was
 * deleted.
 *
 * @package App\Services\System
 */
final class Pager
{
    /** Rows a page of any of these lists carries. */
    public const PER_PAGE = 50;

    private function __construct(
        public readonly int $page,
        public readonly int $perPage,
        public readonly int $matched,
    ) {
    }

    /**
     * Read the page a request asked for.
     *
     * ⚠️ GUARDED RATHER THAN CAST, the rule every input in this section states:
     * `?page[]=` hands `query()` an array and `(int)` on one is 1 plus a
     * warning — which would silently serve page one for ever.
     *
     * @param mixed $asked The raw `page` query parameter.
     * @param int $matched How many rows match, or 0 when not yet known.
     * @param int $perPage
     * @return self
     */
    public static function from(mixed $asked, int $matched = 0, int $perPage = self::PER_PAGE): self
    {
        $page = is_string($asked) && ctype_digit($asked) ? (int) $asked : 1;

        return new self(max(1, $page), max(1, $perPage), max(0, $matched));
    }

    /**
     * The same pager, once the total is known.
     *
     * ⚠️ FOR THE TWO LISTS THAT COUNT AND FETCH IN ONE STATEMENT. Their window
     * function answers "how many matched" alongside the rows, so the pager has
     * to be built before the query and completed after it.
     *
     * @param int $matched
     * @return self
     */
    public function withMatched(int $matched): self
    {
        return new self($this->page, $this->perPage, max(0, $matched));
    }

    /**
     * Rows to skip.
     *
     * @return int
     */
    public function offset(): int
    {
        return ($this->page - 1) * $this->perPage;
    }

    /**
     * One more than the page holds, which is how every list here learns there
     * is a next page without a second count.
     *
     * @return int
     */
    public function fetch(): int
    {
        return $this->perPage + 1;
    }

    /**
     * The 1-based number of the first row on this page, or 0 when it is empty.
     *
     * @return int
     */
    public function first(): int
    {
        return $this->matched === 0 ? 0 : $this->offset() + 1;
    }

    /**
     * The 1-based number of the last row on this page.
     *
     * @return int
     */
    public function last(): int
    {
        return min($this->offset() + $this->perPage, $this->matched);
    }

    /**
     * @return bool
     */
    public function hasPrevious(): bool
    {
        return $this->page > 1;
    }

    /**
     * @return bool
     */
    public function hasNext(): bool
    {
        return $this->offset() + $this->perPage < $this->matched;
    }

    /**
     * Whether there is more than one page — which is when the control is drawn
     * at all. A first page holding everything says nothing.
     *
     * @return bool
     */
    public function needed(): bool
    {
        return $this->hasPrevious() || $this->hasNext();
    }

    /**
     * A link to another page of the same list.
     *
     * ⚠️ THE PATH IS THE CALLER'S LITERAL AND THE QUERY IS ITS OWN FILTERS.
     * Nothing here reads a destination out of the request — the rule the
     * account page's `return` token states, for the same reason: these pages
     * carry buttons that erase accounts and wind up companies.
     *
     * @param string $path
     * @param array<string, mixed> $query The list's own filters, page excluded.
     * @param int $page
     * @return string
     */
    public function url(string $path, array $query, int $page): string
    {
        $query = array_filter(
            $query,
            static fn (mixed $value): bool => $value !== null && $value !== '',
        );

        if ($page > 1) {
            $query['page'] = $page;
        }

        return $path . ($query === [] ? '' : '?' . http_build_query($query));
    }

    /**
     * This page, as an Inertia prop — standing in for the Blade pager
     * include, `app.system.partials.pager` with `$pager`, `$path` and
     * `$query`, deleted on 2026-09-05 when the AI-spend page — the last
     * `/system` screen still rendered as Blade — crossed to React. No live
     * path renders it any more.
     *
     * ⚠️ `showing` IS BUILT HERE, NOT LEFT FOR THE COMPONENT TO ASSEMBLE.
     * `Pager.tsx` is Tier A and reads no translator (see
     * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13) — a screen crossing
     * to React gets exactly the sentence `pager.blade.php` prints, built the
     * same way: `__('app.system_pager_showing', …)` over
     * `App\Support\Formatter::number()`, never a number formatted in the
     * browser.
     *
     * ⚠️ `previousUrl`/`nextUrl` ARE `null` RATHER THAN OMITTED, so a screen
     * can pass them straight to `Pager.tsx`'s `onPrevious`/`onNext` without
     * first asking `hasPrevious`/`hasNext` itself — both are already in this
     * same array for whatever else needs them.
     *
     * @param string $path The list's own address, exactly as the caller would
     *                      pass it to {@see self::url()}.
     * @param array<string, mixed> $query The list's own filters, page excluded.
     * @return array{
     *     page: int,
     *     first: int,
     *     last: int,
     *     matched: int,
     *     needed: bool,
     *     hasPrevious: bool,
     *     hasNext: bool,
     *     previousUrl: ?string,
     *     nextUrl: ?string,
     *     showing: string,
     * }
     */
    public function props(string $path, array $query): array
    {
        return [
            'page' => $this->page,
            'first' => $this->first(),
            'last' => $this->last(),
            'matched' => $this->matched,
            'needed' => $this->needed(),
            'hasPrevious' => $this->hasPrevious(),
            'hasNext' => $this->hasNext(),
            'previousUrl' => $this->hasPrevious() ? $this->url($path, $query, $this->page - 1) : null,
            'nextUrl' => $this->hasNext() ? $this->url($path, $query, $this->page + 1) : null,
            'showing' => __('app.system_pager_showing', [
                'first' => \App\Support\Formatter::number($this->first(), 0),
                'last' => \App\Support\Formatter::number($this->last(), 0),
                'matched' => \App\Support\Formatter::number($this->matched, 0),
            ]),
        ];
    }
}

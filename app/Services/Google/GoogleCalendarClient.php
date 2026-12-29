<?php

namespace App\Services\Google;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The two Google Calendar reads this product makes.
 *
 * Nothing here persists anything and nothing here decides what is drawn — it
 * turns an access token into arrays. {@see GoogleCalendarSync} is what stores
 * them.
 *
 * ⚠️ EVERY METHOD IS A READ. The scope granted is `calendar.readonly`, so this
 * class could not write an event if it tried; that is stated because the next
 * person to need a write will look here first.
 *
 * @package App\Services\Google
 */
final class GoogleCalendarClient
{
    /** The API root. */
    public const BASE = 'https://www.googleapis.com/calendar/v3';

    /** Seconds one request may take. */
    private const TIMEOUT = 20;

    /**
     * How many pages one calendar may be walked for.
     *
     * ⚠️ A CEILING ON A RUNAWAY, not on a use. 250 events a page over 20 pages
     * is five thousand events in a seven-month window, which is more than a
     * person has. Without it a paging bug — ours or Google's — is an infinite
     * loop inside a scheduled command.
     */
    private const MAX_PAGES = 20;

    /**
     * The calendars in this account.
     *
     * ⚠️ A TRUNCATED WALK THROWS RATHER THAN RETURNING WHAT IT GOT, and that is
     * the whole reason this method can fail. The caller PRUNES against the list
     * — anything not in it is deleted, along with every event under it — so a
     * partial answer is not a smaller list, it is a delete instruction for
     * calendars that are still there. Answering `[]` on a failure would be the
     * same bug with a different shape; the only safe partial answer is none.
     *
     * @param string $accessToken
     * @return array<int, array<string, mixed>>
     * @throws RuntimeException On a refusal, or on a walk that did not finish.
     */
    public static function calendarList(string $accessToken): array
    {
        $items = [];
        $pageToken = null;
        $pages = 0;

        do {
            $query = ['maxResults' => 250, 'showHidden' => 'true'];

            if ($pageToken !== null) {
                $query['pageToken'] = $pageToken;
            }

            $body = self::get($accessToken, self::BASE . '/users/me/calendarList', $query);

            foreach ((array) ($body['items'] ?? []) as $item) {
                if (is_array($item)) {
                    $items[] = $item;
                }
            }

            $pageToken = is_string($body['nextPageToken'] ?? null) ? $body['nextPageToken'] : null;
            $pages++;
        } while ($pageToken !== null && $pages < self::MAX_PAGES);

        if ($pageToken !== null) {
            throw new RuntimeException(
                'The calendar list did not finish paging; refusing to treat it as complete'
            );
        }

        return $items;
    }

    /**
     * One calendar's events in a window.
     *
     * ⚠️ `singleEvents=true` IS THE WHOLE REASON THIS PRODUCT HAS NO RECURRENCE
     * CODE. Google expands the series into instances and resolves each against
     * its own timezone, including the overrides and exceptions a hand-written
     * RRULE reader gets wrong. Turning it off would mean writing that reader.
     *
     * ⚠️ A FULL WINDOW FETCH, NOT `syncToken`. Google refuses a sync token
     * together with `timeMin`/`timeMax`, so incremental sync would mean holding
     * the reader's entire calendar history locally to answer a question about
     * next month. See the design doc.
     *
     * ⚠️ AND A TRUNCATED WALK THROWS HERE TOO. The caller REPLACES the
     * calendar's whole cached window with what this returns, so a partial
     * answer does not mean "some events are missing" — it means the events past
     * the cap are DELETED from the grid. Failing the sync leaves the previous
     * window in place, which is the honest outcome.
     *
     * @param string $accessToken
     * @param string $calendarId
     * @param string $timeMin RFC 3339.
     * @param string $timeMax RFC 3339.
     * @return array<int, array<string, mixed>>
     * @throws RuntimeException On a refusal, or on a walk that did not finish.
     */
    public static function events(
        string $accessToken,
        string $calendarId,
        string $timeMin,
        string $timeMax
    ): array {
        $items = [];
        $pageToken = null;
        $pages = 0;

        do {
            $query = [
                'singleEvents' => 'true',
                'showDeleted' => 'false',
                'orderBy' => 'startTime',
                'maxResults' => 250,
                'timeMin' => $timeMin,
                'timeMax' => $timeMax,
            ];

            if ($pageToken !== null) {
                $query['pageToken'] = $pageToken;
            }

            $body = self::get(
                $accessToken,
                self::BASE . '/calendars/' . rawurlencode($calendarId) . '/events',
                $query
            );

            foreach ((array) ($body['items'] ?? []) as $item) {
                if (is_array($item)) {
                    $items[] = $item;
                }
            }

            $pageToken = is_string($body['nextPageToken'] ?? null) ? $body['nextPageToken'] : null;
            $pages++;
        } while ($pageToken !== null && $pages < self::MAX_PAGES);

        if ($pageToken !== null) {
            throw new RuntimeException(
                'That calendar has more events than one sync will walk; refusing a partial window'
            );
        }

        return $items;
    }

    /**
     * One authenticated GET.
     *
     * @param string $accessToken
     * @param string $url
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     * @throws GoogleGrantRevoked When the token is no longer honoured.
     * @throws RuntimeException On anything else.
     */
    private static function get(string $accessToken, string $url, array $query): array
    {
        $response = Http::withToken($accessToken)
            ->timeout(self::TIMEOUT)
            ->acceptJson()
            ->get($url, $query);

        if ($response->successful()) {
            return (array) $response->json();
        }

        // ⚠️ A 401 HERE IS TERMINAL, and a 403 is NOT. The access token was
        // minted seconds ago, so 401 means the grant behind it is gone —
        // revoked, or the account is. 403 is a quota or a rate limit, which
        // fixes itself and must not clear anybody's token.
        if ($response->status() === 401) {
            throw new GoogleGrantRevoked(self::messageFrom($response));
        }

        throw new RuntimeException(self::messageFrom($response));
    }

    /**
     * A short sentence about a refusal, for `last_error`.
     *
     * @param Response $response
     * @return string
     */
    private static function messageFrom(Response $response): string
    {
        $body = (array) $response->json();
        $error = $body['error'] ?? null;

        $message = is_array($error)
            ? (string) ($error['message'] ?? '')
            : (string) ($error ?? '');

        if ($message === '') {
            $message = 'HTTP ' . $response->status();
        }

        return mb_substr(preg_replace('/\s+/', ' ', $message) ?? $message, 0, 200);
    }
}

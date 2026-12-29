<?php

namespace App\Services\Subscriptions;

/**
 * The document at that address is bigger than this instance will read.
 *
 * ⚠️ ITS OWN TYPE SO THE CAP CANNOT BE MISTAKEN FOR A BROKEN PROVIDER. The
 * fetcher stops reading at `tasks.subscriptions.max_bytes`, and a cut
 * iCalendar file is not a smaller calendar — it is a file that ends mid-line.
 * Reported as a parse failure it reads as "their calendar is malformed", which
 * sends the reader to their provider for a problem that is ours; reported as
 * nothing at all it silently stores whichever events happened to fit.
 *
 * Extends {@see IcsUnreadable} because every caller that already handles "this
 * is not a calendar we can read" should handle this the same way — recorded on
 * the row, shown to the reader, previous events left alone.
 *
 * @package App\Services\Subscriptions
 */
class IcsTooLarge extends IcsUnreadable
{
}

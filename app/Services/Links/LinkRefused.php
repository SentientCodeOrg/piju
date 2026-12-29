<?php

namespace App\Services\Links;

use RuntimeException;

/**
 * A pasted address this instance will not fetch.
 *
 * ⚠️ A REFUSAL IS ORDINARY, NOT AN ERROR. Somebody pasting an intranet link, a
 * PDF, or a host that is down has done nothing wrong — the paste simply stays
 * as it was typed. The reason code exists so the browser can tell "we did not
 * try" from "we tried and it did not answer", and so the guard's decisions are
 * assertable one by one in tests.
 *
 * @package App\Services\Links
 */
final class LinkRefused extends RuntimeException
{
    /** Not http/https, or not a URL at all. */
    public const SCHEME = 'scheme';

    /** `https://user:pass@host/` — credentials in an address nobody typed twice. */
    public const CREDENTIALS = 'credentials';

    /** A port other than the two the web is served on. */
    public const PORT = 'port';

    /** No host, a host with no public suffix, or a name reserved for local use. */
    public const HOST = 'host';

    /** The host does not resolve. */
    public const UNRESOLVED = 'unresolved';

    /** It resolves, and it resolves to somewhere inside this network. */
    public const PRIVATE_ADDRESS = 'private_address';

    /** More hops than {@see LinkTitleResolver} will follow. */
    public const REDIRECTS = 'redirects';

    /** The far end answered, and not with HTML. */
    public const NOT_HTML = 'not_html';

    /** Timed out, refused the connection, or answered 4xx/5xx. */
    public const UNREACHABLE = 'unreachable';

    /** Answered with HTML that names no title. */
    public const NO_TITLE = 'no_title';

    /** Turned off for this instance. */
    public const DISABLED = 'disabled';

    /**
     * @param string $reason One of the constants above.
     */
    public function __construct(public readonly string $reason)
    {
        parent::__construct('Link refused: ' . $reason);
    }
}

<?php

namespace App\Services\Mail\Inbound;

/**
 * Source-agnostic representation of one inbound message.
 *
 * Passed around whichever inbound pipeline consumes it: ticketing's
 * InboundMailSource → InboundMailService → InboundMessageMatcher, or the
 * DonorCare comms hub's own orchestrator. Holds enough to match an existing
 * thread by plus-address, Message-ID, or subject token, and to fall back to
 * creating something fresh when no match is found.
 *
 * Immutable (readonly) so downstream code can pass it around without fear of
 * mutation.
 */
final class InboundMessage
{
    /**
     * @param array<string, string|string[]> $headers       Lower-cased header names → value(s)
     * @param string[]                       $toAddresses   All recipients (To + Cc), lower-cased
     * @param string[]                       $references    Message-IDs from the References header, unbracketed
     * @param InboundAttachment[]            $attachments
     */
    public function __construct(
        public readonly array $headers,
        public readonly string $fromEmail,
        public readonly ?string $fromName,
        public readonly array $toAddresses,
        public readonly string $subject,
        public readonly ?string $messageId,
        public readonly ?string $inReplyTo,
        public readonly array $references,
        public readonly ?string $bodyText,
        public readonly ?string $bodyHtml,
        public readonly array $attachments,
        public readonly mixed $sourceHandle = null
    ) {
    }

    /**
     * Lookup a header case-insensitively. Returns the first value when
     * multiple headers share a name.
     *
     * Accepts a map keyed either the RFC way (`authentication-results`, which
     * is what ImapInboundSource::normaliseHeaderAttributes() produces) or the
     * webklex way (`authentication_results`). The underscore fallback is not
     * decoration: reading a webklex-shaped map with an RFC-spelled name is
     * exactly the mismatch that left Message-ID, In-Reply-To and every sender
     * verdict null on production for months, and a second source handing over
     * unnormalised keys would reintroduce it silently.
     */
    public function header(string $name): ?string
    {
        $key = strtolower($name);

        if (!isset($this->headers[$key])) {
            $key = str_replace('-', '_', $key);
            if (!isset($this->headers[$key])) {
                return null;
            }
        }

        $value = $this->headers[$key];
        return is_array($value) ? ($value[0] ?? null) : $value;
    }

    /**
     * Plus-address token extracted from any of the To/Cc recipients that
     * match `{local}+{token}@{domain}`. Case-insensitive comparison on the
     * domain and local part.
     */
    public function extractPlusAddressToken(string $expectedLocal, string $expectedDomain): ?string
    {
        $local = strtolower($expectedLocal);
        $domain = strtolower($expectedDomain);
        foreach ($this->toAddresses as $address) {
            $addr = strtolower(trim($address));
            if ($addr === '') {
                continue;
            }
            if (preg_match('/^' . preg_quote($local, '/') . '\+([a-z0-9]+)@' . preg_quote($domain, '/') . '$/', $addr, $m)) {
                return $m[1];
            }
        }
        return null;
    }

    /**
     * Extract `#{$prefix}-{token}` from the subject, if present.
     *
     * The prefix is a parameter rather than a constant because this class is
     * shared: ticketing threads on `[#TKT-xxxx]`, and a second consumer must
     * be able to use its own marker (or none at all).
     */
    public function extractSubjectToken(string $prefix = 'TKT'): ?string
    {
        $pattern = '/\[#' . preg_quote($prefix, '/') . '-([a-z0-9]+)\]/i';

        if (preg_match($pattern, $this->subject, $m)) {
            return strtolower($m[1]);
        }
        return null;
    }
}

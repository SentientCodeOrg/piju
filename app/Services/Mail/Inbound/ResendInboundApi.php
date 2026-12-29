<?php

namespace App\Services\Mail\Inbound;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Resend's receiving API: the three calls this poller makes, and nothing else.
 *
 * ⚠️ A CLASS RATHER THAN THREE `Http::get()` CALLS SO THE SOURCE CAN BE TESTED
 * WITHOUT ONE. Everything network-shaped is here; {@see ResendInboundSource} is
 * then the part with the cursor logic in it, which is the part worth holding
 * still.
 *
 * ⚠️ AND THE BODY IS FETCHED PER MESSAGE, ON PURPOSE. The list call answers
 * metadata — addresses, subject, attachment sizes — and the retrieve call adds
 * headers and both bodies. That shape is Resend's, and it is the better one for
 * this poller: the size of every attachment is known BEFORE a byte of it is
 * downloaded, which is something IMAP cannot say.
 *
 * @package App\Services\Mail\Inbound
 */
final class ResendInboundApi
{
    public const BASE = 'https://api.resend.com';

    /** Seconds any one call may take. Three of these run per message. */
    private const TIMEOUT = 20;

    /**
     * @param string $key The account's API key. Never logged.
     */
    public function __construct(private readonly string $key)
    {
    }

    /**
     * The most recent received emails, newest first as Resend orders them.
     *
     * ⚠️ NO `after` CURSOR, AND THAT IS DELIBERATE. Resend paginates by id,
     * excluding the one named — which is a PAGE cursor rather than a
     * "since" cursor, and which direction it walks is not something this
     * poller should be betting inbound mail on. {@see ResendInboundSource}
     * takes the newest page and decides for itself what is new, from
     * `created_at` and the ids it has already handled.
     *
     * @param int $limit 1-100.
     * @return array<int, array<string, mixed>>
     */
    public function listReceived(int $limit): array
    {
        $response = $this->request()->get(self::BASE . '/emails/receiving', [
            'limit' => max(1, min(100, $limit)),
        ]);

        if ($response->failed()) {
            throw new RuntimeException('Resend refused the receiving list: ' . $this->reason($response->json(), $response->status()));
        }

        $data = $response->json('data');

        return is_array($data) ? $data : [];
    }

    /**
     * One received email, with its headers and both bodies.
     *
     * @param string $id
     * @return array<string, mixed>
     */
    public function retrieve(string $id): array
    {
        $response = $this->request()->get(self::BASE . '/emails/receiving/' . urlencode($id));

        if ($response->failed()) {
            throw new RuntimeException('Resend refused email ' . $id . ': ' . $this->reason($response->json(), $response->status()));
        }

        $body = $response->json();

        return is_array($body) ? $body : [];
    }

    /**
     * One attachment's bytes.
     *
     * ⚠️ THE CALLER DECIDES WHETHER TO ASK. Sizes come with the list, so an
     * attachment past the limit is refused without this ever being called —
     * which is the whole reason the size is read from metadata rather than from
     * `strlen()` after the fact.
     *
     * @param string $emailId
     * @param string $attachmentId
     * @return string
     */
    public function attachment(string $emailId, string $attachmentId): string
    {
        $response = $this->request()->get(
            self::BASE . '/emails/receiving/' . urlencode($emailId) . '/attachments/' . urlencode($attachmentId)
        );

        if ($response->failed()) {
            throw new RuntimeException('Resend refused an attachment: ' . $this->reason($response->json(), $response->status()));
        }

        // ⚠️ base64 WHEN RESEND SENDS JSON, RAW WHEN IT SENDS THE FILE. Both
        // shapes are in the wild for this endpoint depending on the Accept
        // negotiation, and guessing wrong stores a file of base64 text that
        // opens as nothing.
        $body = $response->json();

        if (is_array($body) && isset($body['content']) && is_string($body['content'])) {
            $decoded = base64_decode($body['content'], true);

            return $decoded === false ? $body['content'] : $decoded;
        }

        return $response->body();
    }

    /**
     * @return PendingRequest
     */
    private function request(): PendingRequest
    {
        return Http::withToken($this->key)
            ->acceptJson()
            ->timeout(self::TIMEOUT);
    }

    /**
     * ⚠️ THE MESSAGE, NEVER THE KEY. This lands in `system_settings` where the
     * mailbox screen prints it.
     *
     * @param mixed $body
     * @param int $status
     * @return string
     */
    private function reason(mixed $body, int $status): string
    {
        $message = is_array($body) ? (string) ($body['message'] ?? $body['error'] ?? '') : '';

        return mb_substr($message === '' ? ('HTTP ' . $status) : $message, 0, 200);
    }
}

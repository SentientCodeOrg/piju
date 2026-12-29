<?php

namespace App\Services\Images;

use RuntimeException;

/**
 * Why a photo could not be taken in — without saying it in words.
 *
 * ⚠️ THE REASON IS A CONSTANT, NOT A MESSAGE. {@see SquarePhoto} is shared by
 * modules that call the same picture different things: an administrator uploads
 * an "avatar" on their profile, a contact has a "photo" on their record, and
 * each has its own translation keys. A sentence chosen inside the shared class
 * would be one module's vocabulary shown on the other module's page.
 *
 * ⚠️ AND IT EXTENDS RuntimeException so a caller that only catches that — as
 * ProfileController does — keeps catching it.
 *
 * @package App\Services\Images
 */
class SquarePhotoException extends RuntimeException
{
    /** The bytes are not a picture this build can read. */
    public const NOT_AN_IMAGE = 'not_an_image';

    /** Too many bytes, or too many pixels. */
    public const TOO_LARGE = 'too_large';

    /** It is a picture, and something else went wrong. */
    public const FAILED = 'failed';

    /** @var string One of the constants above. */
    private string $reason;

    /**
     * @param string $reason One of the constants above.
     */
    public function __construct(string $reason)
    {
        parent::__construct($reason);

        $this->reason = $reason;
    }

    /**
     * Which of the constants above this is.
     *
     * @return string
     */
    public function reason(): string
    {
        return $this->reason;
    }
}

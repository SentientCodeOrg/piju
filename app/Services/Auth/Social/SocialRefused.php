<?php

namespace App\Services\Auth\Social;

use App\Services\Identities\IdentityRefused;

/**
 * A sign-in with Google or Apple that will not be completed.
 *
 * ⚠️ THE MESSAGE IS FOR THE LOG, NEVER FOR THE SCREEN. "state does not match",
 * "issuer is appleid.example" and "that address already belongs to another
 * account" are three different facts about somebody who may be probing; the
 * reader gets one sentence out of the `auth` translations and the log gets
 * this.
 *
 * @package App\Services\Auth\Social
 */
final class SocialRefused extends IdentityRefused
{
}

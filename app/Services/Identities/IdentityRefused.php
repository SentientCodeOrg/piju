<?php

namespace App\Services\Identities;

use RuntimeException;

/**
 * An external sign-in this application will not accept.
 *
 * ⚠️ THE PARENT OF {@see \App\Services\Auth\Social\SocialRefused}, kept
 * apart from it because {@see IdentityDirectory} throws this itself and the
 * controller has to catch what the directory refuses as well as what the flow
 * does.
 *
 * ⚠️ THE MESSAGE IS FOR THE LOG, NEVER FOR THE SCREEN. "that identity belongs
 * to another account", "user 8 is deactivated" and "signature mismatch" are
 * three different facts about somebody who may be probing.
 *
 * @package App\Services\Identities
 */
class IdentityRefused extends RuntimeException
{
}

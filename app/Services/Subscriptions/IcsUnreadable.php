<?php

namespace App\Services\Subscriptions;

use RuntimeException;

/**
 * The address answered, and what came back was not a calendar we can read.
 *
 * ⚠️ ITS OWN TYPE BECAUSE IT IS THE READER'S FAULT, NOT THE NETWORK'S, AND THE
 * TWO NEED DIFFERENT WORDS. A refused or unreachable address is a
 * {@see \App\Services\Links\LinkRefused} and may well fix itself; this
 * means the thing at the end of the address is an HTML sign-in page, or a
 * calendar too malformed to expand, and it will keep being that until somebody
 * pastes a different address.
 *
 * The commonest cause by far: pasting the address of the calendar's WEB PAGE
 * rather than its published `.ics`, which answers 200 with a login form.
 *
 * @package App\Services\Subscriptions
 */
class IcsUnreadable extends RuntimeException
{
}

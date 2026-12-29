<?php

namespace App\Console\Commands;

use RuntimeException;

/**
 * Thrown to roll a dry run back.
 *
 * ⚠️ ITS OWN TYPE, NOT A FLAG OR A MESSAGE MATCH. The import's transaction also
 * carries genuine failures — an unresolvable link to the Projects module, a
 * table that does not exist here — and those must reach the operator as errors
 * while this one reaches them as "nothing was written, as you asked". Telling
 * them apart by string would make a real failure look like a successful dry run
 * the first time somebody rephrased a message.
 *
 * @package App\Console\Commands
 */
class DryRunComplete extends RuntimeException
{
}

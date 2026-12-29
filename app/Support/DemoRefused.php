<?php

namespace App\Support;

use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Something the shared demo account may not do. Rendered in bootstrap/app.php:
 * a 403 with a string `error` for JSON, a redirect with the sentence otherwise.
 *
 * @package App\Support
 */
final class DemoRefused extends HttpException
{
    public function __construct()
    {
        parent::__construct(403, Demo::refusal());
    }
}

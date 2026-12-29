<?php

namespace Tests\Unit\Http;

use App\Http\Middleware\CrossOriginIsolation;
use Illuminate\Http\Request;
use Tests\TestCase;

class CrossOriginIsolationTest extends TestCase
{
    public function test_it_marks_an_authenticated_application_response_as_cross_origin_isolated(): void
    {
        $response = (new CrossOriginIsolation)->handle(
            Request::create('/mine'),
            fn () => response('OK'),
        );

        $this->assertSame('same-origin', $response->headers->get('Cross-Origin-Opener-Policy'));
        $this->assertSame('require-corp', $response->headers->get('Cross-Origin-Embedder-Policy'));
    }
}

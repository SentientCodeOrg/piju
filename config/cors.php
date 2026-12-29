<?php

return [
    // Desktop fetch uses bearer tokens, never cross-origin session cookies.
    'paths' => ['api/*'],
    'allowed_methods' => ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    'allowed_origins' => [
        'tauri://localhost',
        'http://tauri.localhost',
        'https://tauri.localhost',
        ...(env('APP_ENV') === 'local' ? ['http://localhost:1420'] : []),
    ],
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['Accept', 'Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Idempotency-Key', 'X-Piju-Client'],
    // These are the only non-safelisted response headers read by core wire.
    'exposed_headers' => ['X-Tenant-Id', 'X-Idempotent-Replay'],
    'max_age' => 0,
    'supports_credentials' => false,
];

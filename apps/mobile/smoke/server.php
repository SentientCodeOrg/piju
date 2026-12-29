<?php

// A dedicated loopback server backed by the disposable test cluster, never dev/prod data.
$root = dirname(__DIR__, 3);
chdir($root);
$listener = @fsockopen('127.0.0.1', 8117, $errno, $error, 0.2);
if ($listener) {
    fclose($listener);
    throw new RuntimeException('Port 8117 is already in use; refusing to reset the smoke database.');
}
$env = [
    'APP_ENV' => 'local', 'APP_DEBUG' => 'false', 'APP_URL' => 'http://127.0.0.1:8117',
    'APP_HOST' => '', 'AUTH_HOST' => '', 'DB_CONNECTION' => 'pgsql', 'DB_URL' => '',
    'DB_HOST' => '127.0.0.1', 'DB_PORT' => '5434', 'DB_DATABASE' => 'piju_test',
    'DB_USERNAME' => 'piju_app', 'DB_PASSWORD' => 'piju_app',
    'DB_ROOT_USERNAME' => 'piju_root', 'DB_ROOT_PASSWORD' => 'piju_root',
    'DB_PROVISIONING_USERNAME' => 'piju_provisioning', 'DB_PROVISIONING_PASSWORD' => 'piju_provisioning',
    'PIJU_TEST_BASE' => 'piju_test', 'PIJU_TEST_SUFFIX' => 'mobile_device_smoke', 'TEST_TOKEN' => '',
    'CACHE_STORE' => 'array', 'SESSION_DRIVER' => 'array', 'MAIL_MAILER' => 'array',
    'BROADCAST_CONNECTION' => 'null', 'QUEUE_CONNECTION' => 'sync',
    'INERTIA_SSR_ENABLED' => 'false', 'BCRYPT_ROUNDS' => '4',
];
foreach ($env as $key => $value) {
    putenv("$key=$value"); $_ENV[$key] = $value; $_SERVER[$key] = $value;
}
if (is_file($root.'/bootstrap/cache/config.php')) {
    throw new RuntimeException('Remove the local config cache before running the isolated smoke server.');
}
require $root.'/tests/bootstrap.php';
if (getenv('PIJU_TEST_SCHEMA_READY') !== '1') {
    throw new RuntimeException('Test schema template unavailable; refusing to serve an unprepared database.');
}
$app = require $root.'/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();
if (config('database.connections.pgsql.database') !== 'piju_test_mobile_device_smoke'
    || (string) config('database.connections.pgsql.port') !== '5434') {
    throw new RuntimeException('Smoke database isolation check failed.');
}
if ($kernel->call('db:seed', ['--class' => Database\Seeders\DevSeeder::class, '--force' => true]) !== 0) {
    throw new RuntimeException('Local smoke fixture seeding failed.');
}
fwrite(STDOUT, $kernel->output());
// This fixture tests authenticated task sync, not email confirmation delivery.
App\Models\User::where('email', 'dev@piju.test')->update(['email_verified_at' => now()]);
exit($kernel->call('serve', ['--host' => '127.0.0.1', '--port' => 8117, '--no-reload' => true]));

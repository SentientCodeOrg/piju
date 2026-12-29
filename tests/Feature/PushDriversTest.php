<?php

namespace Tests\Feature;

use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Models\PushDevice;
use App\Services\Api\PushDevices;
use App\Support\LogPushSender;
use App\Support\Push\ApnsPushSender;
use App\Support\Push\FcmPushSender;
use App\Support\Push\PlatformPushSender;
use Illuminate\Http\Client\Factory as Http;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http as HttpFacade;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\UnitTestCase;

/**
 * The two transports behind {@see PushSender}, and the router in front of them.
 *
 * ⚠️ THE PORT WAS BUILT AND TESTED BEFORE EITHER DRIVER EXISTED, on purpose —
 * {@see \App\Contracts\PushSender}'s docblock says so — and what could not be
 * tested then was the one thing these classes are for: telling a dead token
 * apart from a failed request. That distinction has opposite consequences,
 * conflating it either loses notifications or keeps a dead handset for the life
 * of the account, and it is expressed differently by each platform. So it is
 * asserted per platform, per response shape.
 *
 * ⚠️ NO SCHEMA AND NO DATABASE. Every one of these is a question about what
 * bytes go out and what verdict comes back, and `PushDevice` is used unsaved —
 * `UnitTestCase` boots the container and skips the reset and the seed.
 */
final class PushDriversTest extends UnitTestCase
{
    private function device(string $platform, string $token = 'handset'): PushDevice
    {
        $device = new PushDevice();
        $device->id = 1;
        $device->user_id = 1;
        $device->platform = $platform;
        $device->device_token = $token;

        return $device;
    }

    /**
     * ⚠️ A REAL KEY, GENERATED PER RUN. A fixture key checked into the tree is
     * a private key in a repository — harmless here and a habit worth not
     * having — and generating one costs a few milliseconds.
     */
    private function ecKey(): string
    {
        $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
        openssl_pkey_export($key, $pem);

        return (string) $pem;
    }

    private function rsaKey(): string
    {
        $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]);
        openssl_pkey_export($key, $pem);

        return (string) $pem;
    }

    private function apns(bool $sandbox = false): ApnsPushSender
    {
        return new ApnsPushSender(
            app(Http::class),
            'TEAM123456',
            'KEY1234567',
            $this->ecKey(),
            'app.piju.mobile',
            $sandbox
        );
    }

    private function fcm(): FcmPushSender
    {
        return new FcmPushSender(app(Http::class), 'piju-app', 'push@piju.iam.gserviceaccount.com', $this->rsaKey());
    }

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
    }

    // --------------------------------------------------------------- APNs

    public function test_apns_sends_the_alert_to_the_device_and_reports_it_sent(): void
    {
        HttpFacade::fake(['api.push.apple.com/*' => HttpFacade::response('', 200)]);

        $result = $this->apns()->send($this->device(PushDevices::APNS), 'Due today', 'Book the hall', ['task_id' => 4]);

        $this->assertSame(PushResult::SENT, $result);

        HttpFacade::assertSent(function (Request $request): bool {
            $body = $request->data();

            return $request->url() === 'https://api.push.apple.com/3/device/handset'
                && $request->hasHeader('apns-topic', 'app.piju.mobile')
                && $request->hasHeader('apns-push-type', 'alert')
                && $request->hasHeader('apns-priority', '10')
                && str_starts_with((string) $request->header('authorization')[0], 'bearer ')
                && $body['aps']['alert']['title'] === 'Due today'
                && $body['piju']['task_id'] === 4;
        });
    }

    /**
     * A reminder's tag collapses the push with a local copy; Time Sensitive
     * only reaches a build that reports local reminders (it has the
     * entitlement). Anything else is sent exactly as before.
     * See dev-docs/2026-09-25-phone-local-reminders.md.
     */
    public function test_apns_collapses_a_reminder_and_marks_it_time_sensitive_only_for_a_reporting_build(): void
    {
        HttpFacade::fake(['api.push.apple.com/*' => HttpFacade::response('', 200)]);
        $reporter = $this->device(PushDevices::APNS, 'reporter');
        $reporter->local_reminders = [];
        $tag = 'piju.r.i4.1790000000';

        $this->apns()->send($reporter, 'Reminder', 'Book the hall', ['task_id' => 4, 'tag' => $tag]);
        $this->apns()->send($this->device(PushDevices::APNS, 'old'), 'Reminder', 'Book the hall', ['task_id' => 4, 'tag' => $tag]);
        $this->apns()->send($this->device(PushDevices::APNS, 'plain'), 'Assigned', 'Book the hall', ['task_id' => 4]);

        $sent = collect(HttpFacade::recorded())->mapWithKeys(fn (array $pair): array => [
            basename($pair[0]->url()) => $pair[0],
        ]);

        $this->assertTrue($sent['reporter']->hasHeader('apns-collapse-id', $tag));
        $this->assertSame('time-sensitive', $sent['reporter']->data()['aps']['interruption-level']);
        $this->assertTrue($sent['old']->hasHeader('apns-collapse-id', $tag));
        $this->assertArrayNotHasKey('interruption-level', $sent['old']->data()['aps']);
        $this->assertFalse($sent['plain']->hasHeader('apns-collapse-id'));
        $this->assertArrayNotHasKey('interruption-level', $sent['plain']->data()['aps']);
    }

    /**
     * ⚠️ THE SANDBOX IS PER BUILD, NOT PER ENVIRONMENT. A development build's
     * token is only valid on the sandbox gateway; sending to the wrong one
     * answers `BadDeviceToken`, which this driver reads as a deployment that is
     * wrong rather than as a handset that is gone.
     */
    public function test_the_sandbox_gateway_is_a_different_host(): void
    {
        HttpFacade::fake(['api.sandbox.push.apple.com/*' => HttpFacade::response('', 200)]);

        $this->apns(true)->send($this->device(PushDevices::APNS), 'a', 'b');

        HttpFacade::assertSent(fn (Request $request): bool => str_contains($request->url(), 'sandbox'));
    }

    /**
     * ⚠️ THE DEVICE'S OWN `apns_env` WINS OVER THE INSTANCE'S `$sandbox` FLAG.
     * A fleet mixes Debug/dev-client phones (sandbox tokens) and Release
     * phones (production tokens) behind ONE server; before per-token routing,
     * the instance-wide flag decided for every device and half the fleet
     * never received a push from any single deployment.
     */
    public function test_a_devices_own_apns_env_picks_the_gateway_regardless_of_the_instance_flag(): void
    {
        HttpFacade::fake(['api.sandbox.push.apple.com/*' => HttpFacade::response('', 200)]);

        // The instance is configured for production ($sandbox = false)...
        $device = $this->device(PushDevices::APNS);
        $device->apns_env = 'sandbox';

        // ...but this ONE token is sandbox-only, and must be sent there.
        $this->apns(false)->send($device, 'a', 'b');

        HttpFacade::assertSent(fn (Request $request): bool => str_contains($request->url(), 'sandbox'));
    }

    public function test_a_devices_own_production_apns_env_is_honoured_over_a_sandbox_instance_flag(): void
    {
        HttpFacade::fake(['api.push.apple.com/*' => HttpFacade::response('', 200)]);

        $device = $this->device(PushDevices::APNS);
        $device->apns_env = 'production';

        $this->apns(true)->send($device, 'a', 'b');

        HttpFacade::assertSent(fn (Request $request): bool => $request->url() === 'https://api.push.apple.com/3/device/handset');
    }

    /**
     * A row written before this column existed carries `apns_env === null`
     * and must fall back to the instance's own `$sandbox` flag exactly as
     * before this change.
     */
    public function test_a_null_apns_env_falls_back_to_the_instance_flag(): void
    {
        HttpFacade::fake(['api.sandbox.push.apple.com/*' => HttpFacade::response('', 200)]);

        $device = $this->device(PushDevices::APNS);
        $this->assertNull($device->apns_env);

        $this->apns(true)->send($device, 'a', 'b');

        HttpFacade::assertSent(fn (Request $request): bool => str_contains($request->url(), 'sandbox'));
    }

    /**
     * ⚠️ THE ONE DISTINCTION THIS CLASS EXISTS FOR. A retried live token costs
     * a duplicate notification; a deregistered live token costs every future
     * one — so only Apple's own names for a dead token deregister.
     *
     */
    #[DataProvider('appleRefusals')]
    public function test_apples_refusals_are_read_as_dead_or_retryable(
        int $status,
        string $reason,
        PushResult $expected
    ): void {
        HttpFacade::fake([
            'api.push.apple.com/*' => HttpFacade::response(['reason' => $reason], $status),
        ]);

        $this->assertSame($expected, $this->apns()->send($this->device(PushDevices::APNS), 'a', 'b'));
    }

    /**
     * ⚠️ A REGISTRATION TOKEN LANDS IN A URL PATH, AND ONLY ITS LENGTH WAS EVER
     * CHECKED. `PushDeviceController` accepts any string, so a token reading
     * `x/../../3/device/<somebody else's token>` was normalised by curl into a
     * request against that other token — this account's task titles on another
     * person's lock screen. Refused before anything is sent.
     *
     * @return void
     */
    public function test_a_token_cannot_climb_out_of_its_path_segment(): void
    {
        HttpFacade::fake(['api.push.apple.com/*' => HttpFacade::response('', 200)]);

        $device = $this->device(PushDevices::APNS);
        $device->device_token = 'x/../../3/device/somebodyelse';

        $this->assertSame(PushResult::UNREGISTERED, $this->apns()->send($device, 'a', 'b'));

        HttpFacade::assertNothingSent();
    }

    /**
     * ⚠️ AND THE ONES THAT ARE LEGAL ARE ESCAPED ANYWAY.
     *
     * @return void
     */
    public function test_a_token_is_encoded_into_the_path(): void
    {
        HttpFacade::fake(['api.push.apple.com/*' => HttpFacade::response('', 200)]);

        $this->apns()->send($this->device(PushDevices::APNS), 'a', 'b');

        HttpFacade::assertSent(
            fn (Request $request): bool => $request->url() === 'https://api.push.apple.com/3/device/handset'
        );
    }

    /** @return array<string, array{int, string, PushResult}> */
    public static function appleRefusals(): array
    {
        return [
            'the app was uninstalled' => [410, 'Unregistered', PushResult::UNREGISTERED],
            // ⚠️ THESE TWO ARE ABOUT THE DEPLOYMENT, NOT THE HANDSET, AND THEY
            // USED TO DEREGISTER. `BadDeviceToken` is what a production token
            // gets from the sandbox gateway and vice versa; `DeviceTokenNotForTopic`
            // is what EVERY token gets when `APNS_TOPIC` names the wrong bundle.
            // Deleting on either meant one wrong environment variable and one
            // reminder sweep wiped the whole iOS registry — and left nothing to
            // retry against once the setting was fixed.
            'the environment is the wrong one' => [400, 'BadDeviceToken', PushResult::FAILED],
            'the topic is the wrong one' => [400, 'DeviceTokenNotForTopic', PushResult::FAILED],
            'the payload was wrong' => [400, 'PayloadTooLarge', PushResult::FAILED],
            'apple is busy' => [429, 'TooManyRequests', PushResult::FAILED],
            'apple is broken' => [500, 'InternalServerError', PushResult::FAILED],
            // ⚠️ A REASON THIS DRIVER HAS NEVER HEARD OF IS RETRYABLE, which is
            // the safe side: the alternative deregisters a live handset on a
            // refusal Apple added after this was written.
            'a reason from the future' => [400, 'SomethingNew', PushResult::FAILED],
        ];
    }

    /**
     * ⚠️ APPLE REQUIRES THE TOKEN BE CACHED. A new JWT per notification is
     * documented as abuse and answered with `TooManyProviderTokenUpdates`.
     */
    public function test_the_provider_token_is_minted_once_and_reused(): void
    {
        HttpFacade::fake(['api.push.apple.com/*' => HttpFacade::response('', 200)]);

        $apns = $this->apns();
        $apns->send($this->device(PushDevices::APNS), 'a', 'b');
        $apns->send($this->device(PushDevices::APNS, 'other'), 'a', 'b');

        $tokens = [];

        HttpFacade::assertSent(function (Request $request) use (&$tokens): bool {
            $tokens[] = $request->header('authorization')[0];

            return true;
        });

        $this->assertCount(2, $tokens);
        $this->assertSame($tokens[0], $tokens[1]);
    }

    /**
     * ⚠️ A 403 MEANS THE TWO CLOCKS DISAGREE OR THE KEY WAS ROTATED. Keeping the
     * cached token would answer every send with the same 403 until the cache
     * expired on its own.
     */
    public function test_an_expired_provider_token_is_forgotten_so_the_next_send_mints_one(): void
    {
        HttpFacade::fake([
            'api.push.apple.com/*' => HttpFacade::response(['reason' => 'ExpiredProviderToken'], 403),
        ]);

        $this->apns()->send($this->device(PushDevices::APNS), 'a', 'b');

        $this->assertNull(Cache::get('apns:provider-token'));
    }

    // ---------------------------------------------------------------- FCM

    public function test_fcm_mints_an_access_token_and_then_sends(): void
    {
        HttpFacade::fake([
            'oauth2.googleapis.com/*' => HttpFacade::response(['access_token' => 'ya29.test'], 200),
            'fcm.googleapis.com/*' => HttpFacade::response(['name' => 'projects/piju-app/messages/1'], 200),
        ]);

        $result = $this->fcm()->send($this->device(PushDevices::FCM), 'Due today', 'Book the hall', [
            'task_id' => 4,
            'path' => null,
        ]);

        $this->assertSame(PushResult::SENT, $result);

        HttpFacade::assertSent(function (Request $request): bool {
            if (!str_contains($request->url(), 'fcm.googleapis.com')) {
                return false;
            }

            $message = $request->data()['message'];

            return $request->url() === 'https://fcm.googleapis.com/v1/projects/piju-app/messages:send'
                && $message['token'] === 'handset'
                && $message['notification']['title'] === 'Due today'
                // ⚠️ EVERY `data` VALUE IS A STRING, because FCM refuses a
                // number or a null — naming the field, from inside a queued job.
                && $message['data'] === ['task_id' => '4']
                && $message['android']['priority'] === 'HIGH';
        });
    }

    /**
     * A reminder's tag rides as `android.notification.tag` (the tray collapses
     * it with the local copy) and `data.tag` (what expo reads in the
     * foreground); the `reminders` channel only exists on a reporting build.
     */
    public function test_fcm_tags_a_reminder_and_names_its_channel_only_for_a_reporting_build(): void
    {
        HttpFacade::fake([
            'oauth2.googleapis.com/*' => HttpFacade::response(['access_token' => 'ya29.test'], 200),
            'fcm.googleapis.com/*' => HttpFacade::response(['name' => 'projects/piju-app/messages/1'], 200),
        ]);
        $reporter = $this->device(PushDevices::FCM, 'reporter');
        $reporter->local_reminders = ['piju.r.i4.1790000000'];
        $tag = 'piju.r.i4.1790000000';

        $this->fcm()->send($reporter, 'Reminder', 'Book the hall', ['task_id' => 4, 'tag' => $tag]);
        $this->fcm()->send($this->device(PushDevices::FCM, 'old'), 'Reminder', 'Book the hall', ['task_id' => 4, 'tag' => $tag]);
        $this->fcm()->send($this->device(PushDevices::FCM, 'plain'), 'Assigned', 'Book the hall', ['task_id' => 4]);

        $sent = collect(HttpFacade::recorded())
            ->filter(fn (array $pair): bool => str_contains($pair[0]->url(), 'fcm.googleapis.com'))
            ->mapWithKeys(fn (array $pair): array => [$pair[0]->data()['message']['token'] => $pair[0]->data()['message']]);

        $this->assertSame(['tag' => $tag, 'channel_id' => 'reminders'], $sent['reporter']['android']['notification']);
        $this->assertSame($tag, $sent['reporter']['data']['tag']);
        $this->assertSame(['tag' => $tag], $sent['old']['android']['notification']);
        $this->assertSame(['priority' => 'HIGH'], $sent['plain']['android']);
        $this->assertArrayNotHasKey('tag', $sent['plain']['data']);
    }

    public function test_the_access_token_is_cached_across_sends(): void
    {
        HttpFacade::fake([
            'oauth2.googleapis.com/*' => HttpFacade::response(['access_token' => 'ya29.test'], 200),
            'fcm.googleapis.com/*' => HttpFacade::response([], 200),
        ]);

        $fcm = $this->fcm();
        $fcm->send($this->device(PushDevices::FCM), 'a', 'b');
        $fcm->send($this->device(PushDevices::FCM), 'a', 'b');

        $grants = 0;

        HttpFacade::assertSent(function (Request $request) use (&$grants): bool {
            $grants += str_contains($request->url(), 'oauth2.googleapis.com') ? 1 : 0;

            return true;
        });

        $this->assertSame(1, $grants, 'the service account was asked for a token more than once');
    }

    #[DataProvider('googleRefusals')]
    public function test_googles_refusals_are_read_as_dead_or_retryable(
        int $status,
        array $body,
        PushResult $expected
    ): void {
        HttpFacade::fake([
            'oauth2.googleapis.com/*' => HttpFacade::response(['access_token' => 'ya29.test'], 200),
            'fcm.googleapis.com/*' => HttpFacade::response($body, $status),
        ]);

        $this->assertSame($expected, $this->fcm()->send($this->device(PushDevices::FCM), 'a', 'b'));
    }

    /** @return array<string, array{int, array<string, mixed>, PushResult}> */
    public static function googleRefusals(): array
    {
        $detail = static fn (string $code): array => [
            'error' => ['status' => 'INVALID_ARGUMENT', 'details' => [['errorCode' => $code]]],
        ];

        return [
            'the app was uninstalled' => [404, $detail('UNREGISTERED'), PushResult::UNREGISTERED],
            // ⚠️ A MISMATCHED SENDER IS WHAT EVERY TOKEN LOOKS LIKE WHEN THIS
            // DEPLOYMENT NAMES THE WRONG FIREBASE PROJECT, so it may not delete.
            'the project is the wrong one' => [403, $detail('SENDER_ID_MISMATCH'), PushResult::FAILED],
            // ⚠️ AND A BARE 404 IS THE PROJECT ID IN THE URL PATH BEING WRONG.
            // It used to be a disjunct in the classifier, ahead of the code, so
            // a mistyped `FCM_PROJECT_ID` deregistered every Android handset
            // the first notification touched.
            'the project id in the path is wrong' => [404, ['error' => ['status' => 'NOT_FOUND']], PushResult::FAILED],
            // ⚠️ AN `INVALID_ARGUMENT` ABOUT THE PAYLOAD IS A BUG IN THIS
            // CLIENT, NOT A DEAD HANDSET — deregistering on it would delete a
            // live device because of a field we sent wrongly.
            'the payload was wrong' => [400, $detail('INVALID_ARGUMENT'), PushResult::FAILED],
            'google is broken' => [503, [], PushResult::FAILED],
        ];
    }

    public function test_a_refused_token_grant_fails_the_send_rather_than_throwing(): void
    {
        HttpFacade::fake(['oauth2.googleapis.com/*' => HttpFacade::response(['error' => 'invalid_grant'], 400)]);

        $this->assertSame(PushResult::FAILED, $this->fcm()->send($this->device(PushDevices::FCM), 'a', 'b'));
    }

    // ------------------------------------------------------------- routing

    public function test_each_platform_reaches_its_own_driver(): void
    {
        $seen = [];

        $driver = static function (string $name) use (&$seen): PushSender {
            return new class ($name, $seen) implements PushSender {
                public function __construct(private string $name, private &$seen)
                {
                }

                public function send(PushDevice $device, string $title, string $body, array $data = []): PushResult
                {
                    $this->seen[] = $this->name;

                    return PushResult::SENT;
                }
            };
        };

        $router = new PlatformPushSender(
            [PushDevices::APNS => $driver('apple'), PushDevices::FCM => $driver('google')],
            new LogPushSender()
        );

        $router->send($this->device(PushDevices::FCM), 'a', 'b');
        $router->send($this->device(PushDevices::APNS), 'a', 'b');

        $this->assertSame(['google', 'apple'], $seen);
    }

    /**
     * ⚠️ AN INSTANCE WITH ONE SET OF CREDENTIALS IS THE ORDINARY STATE FOR
     * WEEKS. Every Android registration in it would otherwise be a
     * `BindingResolutionException` from inside a queued job — a failed job
     * nobody reads.
     */
    public function test_a_platform_with_no_driver_falls_back_rather_than_failing(): void
    {
        $router = new PlatformPushSender([], new LogPushSender());

        $this->assertSame(PushResult::SENT, $router->send($this->device(PushDevices::FCM), 'a', 'b'));
        $this->assertSame([], $router->configured());
    }

    public function test_a_platform_nobody_has_heard_of_falls_back_too(): void
    {
        $router = new PlatformPushSender([PushDevices::APNS => new LogPushSender()], new LogPushSender());

        $this->assertSame(PushResult::SENT, $router->send($this->device('carrier-pigeon'), 'a', 'b'));
    }

    /**
     * ⚠️ THE DEFAULT BINDING IS THE ROUTER, and with no credentials in the
     * environment it answers for every platform through the log driver. An
     * unbound port is what this replaced; see the provider.
     */
    public function test_the_container_binds_a_router_that_works_with_no_credentials(): void
    {
        $sender = app(PushSender::class);

        $this->assertInstanceOf(PlatformPushSender::class, $sender);
        $this->assertSame(PushResult::SENT, $sender->send($this->device(PushDevices::APNS), 'a', 'b'));
    }
}

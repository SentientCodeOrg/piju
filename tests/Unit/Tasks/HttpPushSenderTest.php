<?php

namespace Tests\Unit\Tasks;

use App\Contracts\PushResult;
use App\Models\PushDevice;
use App\Support\Push\HttpPushSender;
use GuzzleHttp\Psr7\Response as Psr7Response;
use Illuminate\Http\Client\Response;
use RuntimeException;
use Tests\UnitTestCase;

/**
 * The walk from "the platform refused" to "delete this handset".
 *
 * ⚠️ THIS IS THE TEST THE TWO DRIVERS COULD NOT HAVE. The verdict was written
 * out in `ApnsPushSender` and again in `FcmPushSender`, so every assertion
 * about it had to go through a real transport, a real credential and a
 * platform-shaped error body — and it could only ever say that ONE driver
 * ordered its branches correctly. Both had already been wrong in the same way
 * at the same time, each carrying a configuration error in its dead list.
 * {@see HttpPushSender} made the walk one thing, and a stub driver can now be
 * asked about it directly.
 *
 * ⚠️ AND WHAT IS ASSERTED IS THE ORDER, not the outcomes one at a time. Dead
 * before misconfigured before the fallback is the whole contract: a driver that
 * reached UNREGISTERED from a bare status is the defect this class exists to
 * make unreachable, and only the sequence says so.
 *
 * @package Tests\Unit\Tasks
 */
final class HttpPushSenderTest extends UnitTestCase
{
    public function test_a_success_is_sent(): void
    {
        $this->assertSame(PushResult::SENT, $this->driver()->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ THE ONLY PATH TO A DELETION, and it is an explicit list match.
     *
     * @return void
     */
    public function test_a_dead_code_deregisters(): void
    {
        $sender = $this->driver(status: 410, code: 'Gone');

        $this->assertSame(PushResult::UNREGISTERED, $sender->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ THE SAFE SIDE. A code this driver has never heard of must answer
     * FAILED: a retried live token costs a duplicate notification, a
     * deregistered live token costs every future one and leaves nothing to
     * retry against.
     *
     * @return void
     */
    public function test_a_code_from_the_future_is_retryable(): void
    {
        $sender = $this->driver(status: 400, code: 'SomethingNew');

        $this->assertSame(PushResult::FAILED, $sender->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ A DEPLOYMENT THAT IS WRONG IS LOUD AND STILL NOT A DELETION — the
     * shape where every handset answers identically, so deleting would destroy
     * the registry the fix depends on.
     *
     * @return void
     */
    public function test_a_misconfiguration_is_loud_and_keeps_the_device(): void
    {
        $sender = $this->driver(status: 400, code: 'WrongTopic');

        $this->assertSame(PushResult::FAILED, $sender->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ AND DEAD IS ASKED FIRST. A code that is on BOTH lists is a dead
     * handset, not a misconfiguration — order is what decides it, and a driver
     * whose `misconfigured()` matched everything would otherwise silently stop
     * deregistering anything at all.
     *
     * @return void
     */
    public function test_dead_is_decided_before_misconfigured(): void
    {
        $sender = new class () extends HttpPushSender {
            protected function driver(): string
            {
                return 'Stub';
            }

            protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
            {
                return new Response(new Psr7Response(400, [], '{}'));
            }

            protected function refusal(Response $response): string
            {
                return 'Gone';
            }

            protected function dead(): array
            {
                return ['Gone'];
            }

            protected function misconfigured(Response $response, string $code): bool
            {
                return true;
            }
        };

        $this->assertSame(PushResult::UNREGISTERED, $sender->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ A TRANSPORT FAILURE KEEPS THE DEVICE, and the exception never reaches
     * the caller — one handset's timeout must not fail the whole person's
     * notification.
     *
     * @return void
     */
    public function test_a_throwing_transport_fails_without_deregistering(): void
    {
        $sender = new class () extends HttpPushSender {
            protected function driver(): string
            {
                return 'Stub';
            }

            protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
            {
                throw new RuntimeException('cURL error 28: ... for https://push.test/3/device/SECRETTOKEN');
            }

            protected function refusal(Response $response): string
            {
                return '';
            }

            protected function dead(): array
            {
                return [];
            }
        };

        $this->assertSame(PushResult::FAILED, $sender->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ A DRIVER THAT COULD NOT BUILD A REQUEST HAS ALREADY SAID WHY. FCM with
     * no access token answers null rather than throwing, so the base adds
     * nothing to what was logged.
     *
     * @return void
     */
    public function test_a_driver_that_cannot_send_fails_quietly(): void
    {
        $sender = new class () extends HttpPushSender {
            protected function driver(): string
            {
                return 'Stub';
            }

            protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
            {
                return null;
            }

            protected function refusal(Response $response): string
            {
                return '';
            }

            protected function dead(): array
            {
                return [];
            }
        };

        $this->assertSame(PushResult::FAILED, $sender->send($this->device(), 'a', 'b'));
    }

    /**
     * ⚠️ AND A REFUSAL BEFORE THE WIRE IS THE DRIVER'S OWN. APNs answers
     * UNREGISTERED for a token that cannot go in a URL path, and nothing is
     * sent.
     *
     * @return void
     */
    public function test_a_pre_send_refusal_short_circuits_the_request(): void
    {
        $sender = new class () extends HttpPushSender {
            public bool $posted = false;

            protected function refuseBeforeSending(PushDevice $device): ?PushResult
            {
                return PushResult::UNREGISTERED;
            }

            protected function driver(): string
            {
                return 'Stub';
            }

            protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
            {
                $this->posted = true;

                return new Response(new Psr7Response(200));
            }

            protected function refusal(Response $response): string
            {
                return '';
            }

            protected function dead(): array
            {
                return [];
            }
        };

        $this->assertSame(PushResult::UNREGISTERED, $sender->send($this->device(), 'a', 'b'));
        $this->assertFalse($sender->posted, 'nothing may be sent once the driver has refused');
    }

    /**
     * A stub over one canned answer.
     *
     * @param int $status
     * @param string $code
     * @return HttpPushSender
     */
    private function driver(int $status = 200, string $code = ''): HttpPushSender
    {
        return new class ($status, $code) extends HttpPushSender {
            public function __construct(private readonly int $status, private readonly string $code)
            {
            }

            protected function driver(): string
            {
                return 'Stub';
            }

            protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
            {
                return new Response(new Psr7Response($this->status, [], '{}'));
            }

            protected function refusal(Response $response): string
            {
                return $this->code;
            }

            protected function dead(): array
            {
                return ['Gone'];
            }

            protected function misconfigured(Response $response, string $code): bool
            {
                return $code === 'WrongTopic';
            }
        };
    }

    /**
     * @return PushDevice
     */
    private function device(): PushDevice
    {
        $device = new PushDevice();
        $device->id = 1;
        $device->device_token = 'handset';

        return $device;
    }
}

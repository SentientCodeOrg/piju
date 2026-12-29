<?php

namespace Tests\Unit\Tasks;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;
use Inertia\Support\Header;
use Tests\TestCase;

/**
 * `AnswersSettingsPanel::settingsTab()` — the two-branch helper
 * dev-docs/2026-09-05-react-settings-dialog.md §3.3 states verbatim, exercised
 * through an anonymous class the way a controller will actually call it.
 *
 * ⚠️ THE HEADER IS THE WHOLE QUESTION. The vanilla modal's `?panel=1`
 * fallback and its own `$blade` view-data parameter died with the flip that
 * deleted the modal; naming the header is a JSON answer for the dialog,
 * and not naming it is a plain page visit — never a 404.
 */
final class SettingsTabAnswerTest extends TestCase
{
    private object $controller;

    protected function setUp(): void
    {
        parent::setUp();

        $this->controller = new class {
            use AnswersSettingsPanel;

            public function answer(Request $request): InertiaResponse|JsonResponse
            {
                return $this->settingsTab($request, 'Account/Demo', ['hello' => 'world']);
            }
        };
    }

    public function test_the_header_answers_json_with_the_props(): void
    {
        $request = Request::create('/account/demo');
        $request->headers->set($this->controller::PANEL_HEADER, '1');

        $response = $this->controller->answer($request);

        $this->assertInstanceOf(JsonResponse::class, $response);
        $this->assertSame(['hello' => 'world'], json_decode((string) $response->getContent(), true));
    }

    public function test_neither_flag_answers_an_inertia_response_for_the_component(): void
    {
        $request = Request::create('/account/demo');

        $response = $this->controller->answer($request);

        $this->assertInstanceOf(InertiaResponse::class, $response);

        // Ask the Inertia response for its JSON shape, the way its own client
        // would, rather than reaching into its protected properties.
        $inertiaRequest = Request::create('/account/demo');
        $inertiaRequest->headers->set(Header::INERTIA, 'true');

        $page = json_decode((string) $response->toResponse($inertiaRequest)->getContent(), true);

        $this->assertSame('Account/Demo', $page['component']);
        $this->assertSame('world', $page['props']['hello']);
    }

    /**
     * ⚠️ `?panel=1` IS NOT READ AT ALL ANY MORE. It was the vanilla modal's
     * own flag, checked only once the header had ruled itself out; the
     * modal is gone with the flip, and a query string alone — with no
     * header — is still a plain page visit.
     */
    public function test_panel_equals_one_alone_is_still_a_plain_page_visit(): void
    {
        $request = Request::create('/account/demo', 'GET', ['panel' => '1']);

        $response = $this->controller->answer($request);

        $this->assertInstanceOf(InertiaResponse::class, $response);
    }
}

<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\UpdateSpaceTemplateRequest;
use App\Models\SpaceTemplate;
use App\Services\SpaceTemplateService;
use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Workspace template library — list, rename, delete.
 *
 * Saving from a board lives on {@see SpaceController::saveTemplate()}.
 *
 * @package App\Http\Controllers
 */
class SpaceTemplateController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * @param SpaceTemplateService $templates
     */
    public function __construct(private readonly SpaceTemplateService $templates)
    {
    }

    /**
     * GET /workspace/templates?tenant_id=
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function index(Request $request): JsonResponse
    {
        $asked = (int) $request->query('tenant_id', 0);
        $mine = array_map('intval', TenantContext::current()['ids']);

        if ($asked !== 0 && in_array($asked, $mine, true)) {
            TenantContext::actIn($asked);
        }

        $tenant = TenantContext::active();

        return $this->ok([
            'tenant_id' => $tenant,
            'templates' => $this->templates->listForWorkspace($tenant, $this->adminId())->values()->all(),
        ]);
    }

    /**
     * POST /workspace/templates/{id}/update
     *
     * @param UpdateSpaceTemplateRequest $request
     * @param int $id
     * @return JsonResponse
     */
    public function update(UpdateSpaceTemplateRequest $request, int $id): JsonResponse
    {
        $template = $this->findTemplateOr404($id);
        $valid = $request->validated();

        try {
            $this->templates->update(
                $template,
                array_key_exists('name', $valid) ? (string) $valid['name'] : null,
                array_key_exists('description', $valid) ? (string) ($valid['description'] ?? '') : null,
                $this->adminId()
            );
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'id' => (int) $template->id,
            'name' => (string) $template->name,
            'description' => $template->description,
        ]);
    }

    /**
     * POST /workspace/templates/{id}/delete
     *
     * @param int $id
     * @return JsonResponse
     */
    public function destroy(int $id): JsonResponse
    {
        $template = $this->findTemplateOr404($id);

        try {
            $this->templates->destroy($template, $this->adminId());
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * @param int $id
     * @return SpaceTemplate
     * @throws NotFoundHttpException
     */
    private function findTemplateOr404(int $id): SpaceTemplate
    {
        // ⚠️ ON `api.*` THE ID IS READ BY NAME AND MUST BE THE PATH
        // WORKSPACE'S. `/api/v1/workspace/{tenant}/templates/{id}/…` hands
        // `{tenant}` over positionally as `$id`, and a template of another
        // workspace the reader happens to belong to is not this one's.
        $pathTenant = 0;

        if (request()->routeIs('api.*')) {
            $id = (int) request()->route('id');
            $pathTenant = (int) request()->route('tenant');
        }

        $template = SpaceTemplate::find($id);

        if ($template === null || ($pathTenant !== 0 && (int) $template->tenant_id !== $pathTenant)) {
            throw new NotFoundHttpException();
        }

        TenantContext::actIn((int) $template->tenant_id);

        return $template;
    }
}

<?php

namespace App\Mcp\Tools;

use App\Services\Invitations;
use App\Services\InvitationMail;
use App\Services\InvitationRefused;
use App\Support\Demo;
use App\Support\DemoRefused;
use App\Support\Hosts;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld]
class InviteToWorkspace extends PeopleTool
{
    /** Invitations one person's agents may send in an hour, on top of {@see InvitationMail::PER_HOUR}. */
    private const PER_HOUR = 10;

    protected string $name = 'invite_to_workspace';


    protected string $title = 'Invite to workspace';

    protected string $description = 'Email an invitation to join a workspace you administer, as a member, sent as the person. Ask the person first. Set send: true. The join link is not returned.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'workspace_id' => $schema->integer()->required()->description('A workspace id from list_spaces; you must administer it.'),
            'email' => $schema->string()->required()->description('The address to invite.'),
            'send' => $schema->boolean()->required()->description('Must be true: this emails a stranger.'),
        ];
    }

    protected function act(Request $request, int $actor): Response|ResponseFactory
    {
        $all = $request->all();
        // `email` is Laravel's own rule, the one `WorkspacePeopleController::looksLikeAnAddress()` and registration use.
        $v = $request->validate(['workspace_id' => 'required|integer|min:1', 'email' => 'required|string|email|max:254']);

        // ⚠️ THE BOOLEAN true, nothing that merely reads as one ("true", 1).
        if (($all['send'] ?? null) !== true) {
            return Response::error(__('api.mcp_invite_send'));
        }

        $id = (int) $v['workspace_id'];

        if (!in_array($id, TenantContext::current()['ids'], true)) {
            return Response::error(__('api.command_target_missing'));
        }

        if (!TenantRole::isAdminOf($id, $actor)) {
            return Response::error(__('api.mcp_needs_workspace_admin'));
        }

        // ⚠️ BOTH LIMITS BEFORE ANYTHING IS MINTED, and neither spends the other's slot when it
        // refuses: the agent's own count first, then the shared mail budget; only when both pass
        // is the agent's slot taken. A refused create below still spends both (slows probing).
        $mine = 'mcp-invite:' . $actor;

        if (RateLimiter::tooManyAttempts($mine, self::PER_HOUR) || !InvitationMail::allow($actor)) {
            return Response::error(__('api.mcp_invite_rate'));
        }

        RateLimiter::hit($mine, 3600);

        try {
            $token = app(Invitations::class)->create($id, $actor, 'member', (string) $v['email'], null);
        } catch (InvitationRefused $refused) {
            return Response::error(__('profile.' . $refused->reason));
        } catch (DemoRefused) {
            return Response::error(Demo::refusal());
        }

        $sent = app(InvitationMail::class)->send($id, (string) $v['email'], Hosts::application('/join/' . $token), $actor);

        return $sent
            ? $this->ok(['email' => (string) $v['email'], 'sent' => true])
            : $this->ok(['email' => (string) $v['email'], 'sent' => false, 'note' => __('api.mcp_invite_not_sent')]);
    }
}

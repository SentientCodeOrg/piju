<?php

/**
 * System › Users: every account in the product, and the two things a
 * superadmin may do to one.
 *
 * ⚠️ THE PRODUCT HAD NO SCREEN FOR THIS AT ALL. `users.is_active` is read by
 * sign-in, by passkey login, by the password reset and by the directory — four
 * gates honouring a column that no request wrote, so suspending somebody meant
 * a shell on the production database. Deleting an account meant the same, and
 * meant getting the cross-tenant erasure right by hand.
 *
 * ⚠️ SUSPENDING IS `is_active`, WHICH IS NOT THE ROSTER'S SUSPENSION. This one
 * is the PRODUCT's: the person cannot sign in at all, anywhere. `tenant_users.
 * suspended_at` is one workspace's, set by its own admin on the People page,
 * and leaves the account working everywhere else. Four words, four meanings —
 * the rule AGENTS.md states for admin, manager, owner and member applies here
 * too, and these two must never be merged.
 *
 * ⚠️ READ OVER `pgsql_reporting`, LIKE EVERY OTHER PAGE IN THIS SECTION. It
 * answers for the product rather than for the workspaces the reader happens
 * to belong to.
 *
 * ⚠️ THE TWO WRITES USE DIFFERENT ROLES, AND NEITHER IS A CHOICE. Suspending
 * flips one column on `users` and goes through `pgsql_provisioning`, which holds
 * `SELECT, INSERT, UPDATE` on it. Deleting goes through {@see \App\Services\AccountDeletion},
 * on the APPLICATION connection, under the policies — that role is granted no
 * DELETE at all, deliberately, and its whole job is signup. That class's
 * docblock carries the reasoning; this note exists so the two files do not
 * disagree about the one path where the wrong connection is a 42501.
 *
 * ⚠️ BOTH GETS RENDER REACT NOW, AND EVERY SENTENCE ARRIVES TRANSLATED. See
 * `RendersSystemScreen` for the four props (`title`, `url`, `bodyClass`,
 * `flash`) neither method builds any more, and `docs/handbook/frontend/
 * react.md` §13 for why a prop is a finished string or number and never a
 * translation key, a raw timestamp or a model. `AccountRecord::find()` already
 * keeps credential material off this page; the shaping below adds nothing new
 * to what it returns — no hash, no secret, no session payload.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Models\User;
use App\Notifications\AccountRecovery;
use App\Notifications\ResetPassword;
use App\Services\AccountDeletion;
use App\Services\Auth\KnownDevices;
use App\Services\System\AccountRecord;
use App\Services\System\AppInstalls;
use App\Services\System\Pager;
use App\Services\SystemAudit;
use App\Services\WorkspacePicker;
use App\Support\Formatter;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use Illuminate\Auth\Events\PasswordResetLinkSent;
use Illuminate\Database\Connection;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Lang;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

class SystemUsersController extends Controller
{
    use RendersSystemScreen;

    /**
     * How many accounts the page lists at once.
     *
     * ⚠️ IT USED TO BE A CAP WITH NO WAY PAST IT, on the stated ground that
     * "paging would be a second way to walk every customer's address one screen
     * at a time". That argument does not survive contact with the reader: a
     * superadmin can already search this table by address, id, name or
     * username, so the cap withheld nothing from anybody and merely made the
     * fifty-first account unreachable through the product. It is a page now.
     * {@see \App\Services\System\Pager}.
     */
    public const LIMIT = Pager::PER_PAGE;

    /**
     * The columns this list may be ordered by: the heading's key, the SQL that
     * orders by it, and the way round the FIRST press sorts it.
     *
     * ⚠️ THE KEY IS THE SCREEN'S WORD AND THE EXPRESSION IS THE DATABASE'S,
     * which is what keeps `?sort=` out of the query: a term arriving from the
     * URL is looked UP here and never interpolated, so a column nobody named
     * cannot be ordered by and no request can write SQL. The same shape
     * {@see \App\Http\Controllers\UsageController} uses for its own people
     * table.
     *
     * ⚠️ `NULLS LAST` BOTH WAYS ON THE TWO THAT HAVE NULLS. Postgres puts NULL
     * last ascending and FIRST descending, so "last sign-in, newest first" —
     * the press a superadmin makes to see who has been in lately — would open
     * with every account that has never signed in at all. Same for a person in
     * no workspace, who has no tier.
     *
     * ⚠️ A FIRST PRESS SORTS A WORD ASCENDING AND A NUMBER DESCENDING, because
     * a name is looked up alphabetically and a count answers "who most". Access
     * is the exception that proves it: ascending puts `is_active = false` on
     * top, and a suspended account is the row somebody is looking for.
     *
     * @var array<string, array{order: string, first: string}>
     */
    private const SORTS = [
        'name' => ['order' => "coalesce(nullif(u.full_name, ''), u.name)", 'first' => 'asc'],
        'email' => ['order' => 'u.email', 'first' => 'asc'],
        'created' => ['order' => 'u.created_at', 'first' => 'desc'],
        'last_login' => ['order' => 'u.last_login_at', 'first' => 'desc'],
        'workspaces' => ['order' => 'workspaces', 'first' => 'desc'],
        'tier' => ['order' => 'tier_rank', 'first' => 'desc'],
        'state' => ['order' => 'u.is_active', 'first' => 'asc'],
    ];

    /** Columns whose ordering expression can be NULL — see {@see self::SORTS}. */
    private const NULLABLE_SORTS = ['last_login', 'tier'];

    /**
     * What the account page sends so a verb answers back on it.
     *
     * ⚠️ A DELETION NEVER COMES BACK HERE, whatever the body says, and
     * {@see destroy()} does not pass it: the account it would return to has
     * gone, and the page would answer 404 over a deletion that worked.
     */
    public const RETURN_PERSON = 'person';

    /**
     * The `verb` that mails a reset link, and the key its button carries.
     *
     * ⚠️ A CONSTANT HERE BECAUSE THIS VERB HAS NO MAIL CLASS TO KEEP IT IN.
     * `two-factor`, `passkeys` and `sessions` are {@see AccountRecovery}'s own
     * constants — that notification is named by the verb it announces — and
     * this one's letter is {@see ResetPassword}, the letter the PUBLIC
     * `/forgot-password` sends, which knows nothing of this page and must not
     * start to. The word is read in two places, {@see recovery()} and
     * {@see recoveryVerbs()}, so it is written in one.
     */
    public const PASSWORD_RESET = 'password-reset';

    /**
     * How many reset links one operator may send in an hour, and the key the
     * count is kept under.
     *
     * ⚠️ A CAP ON LETTERS, NOT ON PRESSES. The broker's own throttle is per
     * TARGET and sixty seconds — it stops one account being mailed twice in a
     * minute and has nothing to say about one session mailing every account in
     * the product once. See {@see sendPasswordReset()}, which spends the budget
     * only on a letter that actually went.
     *
     * ⚠️ AND IT IS DELIBERATELY LOOSE. A support desk answering tickets sends a
     * handful in a day; twenty in an hour is a number no honest use of this
     * page reaches and every enumeration of the account list exceeds in the
     * first minute.
     */
    private const LINKS_AN_HOUR = 20;

    /** {@see LINKS_AN_HOUR}: the limiter's key, per operator, and its window. */
    private const LINK_BUDGET = 'system-reset-link';

    /** {@see LINKS_AN_HOUR}: one hour, in seconds. */
    private const LINK_BUDGET_SECONDS = 3600;

    public function __construct(
        private readonly AccountDeletion $accounts,
        private readonly SystemAudit $audit,
        private readonly AccountRecord $record,
        // ⚠️ THE SERVICE, NOT A `DELETE` OF ITS TABLE. Clearing a second
        // factor used to erase every `known_devices` row for the account —
        // pressed, of all moments, during a suspected takeover, which is
        // exactly when the list of browsers somebody has signed in from is
        // the evidence. {@see KnownDevices::untrustAll()} carries the
        // product's rule: the rows survive, only the permission goes.
        private readonly KnownDevices $devices,
        private readonly AppInstalls $installs
    ) {
    }

    /**
     * GET /system/users/{user} — one account, whole.
     *
     * ⚠️ THE THREE TICKETS THIS ANSWERS were each a shell on the production
     * database: I cannot sign in, my data is gone, I am in the wrong
     * workspace. The list next door says who has an account and whether they
     * may get in; none of what settles those three is on it, because it is
     * spread over nine tables. {@see AccountRecord}.
     *
     * ⚠️ IT SHOWS WHAT SOMEBODY CAN SIGN IN WITH AND NEVER THE MATERIAL — no
     * hash, no credential source, no TOTP secret. A support screen that
     * renders a credential is one screenshot away from being the incident.
     *
     * ⚠️ `verb` IS ONE OF THREE WORDS, DECIDED HERE, NOT ON THE SCREEN. `self`
     * (this is the signed-in superadmin's own account), `last-admin` (deleting
     * them stops a company from ever being administered again) or `open`
     * (the delete dialog may be offered). The screen draws from the word; it
     * does not re-derive it from `last_admin_of` itself.
     *
     * @param Request $request
     * @param int $user
     * @return InertiaResponse
     */
    public function person(Request $request, int $user): InertiaResponse
    {
        $account = $this->record->find($user);

        if ($account === null) {
            throw new NotFoundHttpException();
        }

        $me = (int) Auth::id();
        $isMe = $account['id'] === $me;

        $chips = [$account['email']];

        if ($account['superadmin']) {
            $chips[] = __('app.usage_superadmin');
        }

        $chips[] = $account['active']
            ? __('app.system_user_state_active')
            : __('app.system_user_state_suspended');

        $identity = [
            ['label' => __('app.system_users_col_email'), 'value' => $account['email']],
            ['label' => __('app.system_user_verified'), 'value' => $account['verified'] ? __('app.field_yes') : __('app.field_no')],
            ['label' => __('app.system_user_username'), 'value' => $account['username'] ?? '—'],
            ['label' => __('app.system_users_col_created'), 'value' => Formatter::date($account['created'])],
            [
                'label' => __('app.system_users_col_last_login'),
                'value' => $account['last_login'] === null
                    ? __('app.system_user_last_login_never')
                    : Formatter::date($account['last_login'], true),
            ],
            ['label' => __('app.system_user_timezone'), 'value' => $account['timezone'] ?? __('app.system_user_default')],
            ['label' => __('app.system_user_locale'), 'value' => $account['locale'] ?? __('app.system_user_default')],
        ];

        $workspaces = array_map(static function (array $workspace): array {
            $state = match (true) {
                $workspace['suspended_at'] !== null => ['label' => __('app.system_user_suspended_here'), 'chip' => true],
                $workspace['delete_after'] !== null => ['label' => __('app.system_user_workspace_closing'), 'chip' => true],
                default => ['label' => __('app.system_user_state_active'), 'chip' => false],
            };

            return [
                'id' => $workspace['id'],
                'href' => '/system/workspaces/' . $workspace['id'],
                'name' => $workspace['name'],
                'personalChip' => $workspace['personal'] ? __('app.usage_tier_personal_one') : null,
                'role' => __('profile.role_' . $workspace['role']),
                'plan' => __(Plans::label($workspace['plan'])),
                'joined' => Formatter::date($workspace['joined_at']),
                'state' => $state,
            ];
        }, $account['workspaces']);

        $teams = array_map(static function (array $team): string {
            $sentence = $team['workspace'] . ' · ' . $team['name'] . ' · ' . $team['role'];

            return $team['archived'] ? $sentence . ' · ' . __('app.system_user_team_archived') : $sentence;
        }, $account['teams']);

        $identities = array_map(
            static fn (array $identity): string => $identity['email'] === null
                ? $identity['provider']
                : $identity['provider'] . ' · ' . $identity['email'],
            $account['signin']['identities']
        );

        $devices = array_map(static function (array $device): array {
            $label = trim(($device['browser'] ?? '') . ' ' . ($device['platform'] ?? ''));

            return [
                'device' => $label === '' ? __('app.system_user_device_unknown') : $label,
                'when' => Formatter::date($device['last_seen'], true),
                'trusted' => $device['trusted_until'] === null
                    ? __('app.field_no')
                    : Formatter::date($device['trusted_until']),
            ];
        }, $account['signin']['devices']);

        $apps = array_map(static fn (array $install): array => [
            'app' => SystemAppsController::appLabel($install['app']),
            'device' => $install['device'],
            'version' => $install['version'],
            'lastUsed' => $install['last_used'] === null ? '—' : Formatter::date($install['last_used'], true),
        ], $this->installs->forUser($account['id']));

        $goes = [];
        foreach ($account['goes'] as $where => $count) {
            $goes[] = [
                'label' => self::footprintLabel((string) $where),
                'value' => Formatter::number((float) $count, 0),
            ];
        }

        $stays = [];
        foreach ($account['stays'] as $where => $count) {
            $stays[] = [
                'label' => self::footprintLabel((string) $where),
                'value' => Formatter::number((float) $count, 0),
            ];
        }

        if ($isMe) {
            $verb = 'self';
            $verbHint = __('app.system_user_not_yourself');
            $suspendLabel = null;
            $delete = null;
        } elseif ($account['last_admin_of'] !== []) {
            $verb = 'last-admin';
            $verbHint = __('app.system_user_last_admin', ['names' => implode(', ', $account['last_admin_of'])]);
            $suspendLabel = $account['active'] ? __('app.system_user_suspend') : __('app.system_user_restore');
            $delete = null;
        } else {
            $verb = 'open';
            $verbHint = null;
            $suspendLabel = $account['active'] ? __('app.system_user_suspend') : __('app.system_user_restore');
            $delete = [
                'body' => __('app.system_user_delete_body', ['name' => $account['name']]),
                'note' => __('app.system_user_delete_note'),
                'typedLabel' => __('app.system_user_delete_confirm', ['email' => $account['email']]),
            ];
        }

        $recovery = $this->recoveryVerbs($account, $isMe);

        return $this->systemScreen($request, 'System/User', $account['name'], [
            'person' => [
                'id' => $account['id'],
                'name' => $account['name'],
                // ⚠️ ALREADY PUBLIC ON THIS PAGE, AS THE LAST WORD IN `chips`
                // above — carried again here as a plain bool because the
                // screen's own suspend button needs it to build the same
                // body the Blade `<form>`'s hidden `suspended` input carried:
                // the account's CURRENT state, which is a request to flip it.
                'active' => $account['active'],
                'chips' => $chips,
                'back' => '/system/users',
                'identity' => $identity,
                'workspaces' => $workspaces,
                'noWorkspaces' => __('app.system_user_no_workspaces'),
                'workspacesCapped' => $account['capped']['workspaces']
                    ? __('app.system_detail_capped', ['count' => count($workspaces)])
                    : null,
                'teams' => $teams,
                'noTeams' => __('app.system_user_no_teams'),
                'teamsCapped' => $account['capped']['teams']
                    ? __('app.system_detail_capped', ['count' => count($teams)])
                    : null,
                'signin' => [
                    'note' => __('app.system_user_signin_note'),
                    'cards' => [
                        ['label' => __('app.system_user_password'), 'value' => $account['signin']['password'] ? __('app.field_yes') : __('app.field_no')],
                        ['label' => __('app.system_user_totp'), 'value' => $account['signin']['totp'] ? __('app.field_yes') : __('app.field_no')],
                        ['label' => __('app.system_user_email_codes'), 'value' => $account['signin']['email_codes'] ? __('app.field_yes') : __('app.field_no')],
                        ['label' => __('app.system_user_recovery_codes'), 'value' => Formatter::number((float) $account['signin']['recovery_codes'], 0)],
                        [
                            'label' => __('app.system_user_passkeys'),
                            'value' => Formatter::number((float) count($account['signin']['passkeys']), 0)
                                . ($account['capped']['passkeys'] ? '+' : ''),
                        ],
                        [
                            'label' => __('app.system_user_sessions'),
                            // ⚠️ NULL MEANS UNAVAILABLE, NOT ZERO — see
                            // AccountRecord::signin(). SESSION_DRIVER=redis has
                            // no per-user index to count, and a page that
                            // rendered "0" here would tell a signed-in person
                            // they have no sessions.
                            'value' => $account['signin']['sessions'] === null
                                ? __('app.system_user_sessions_not_tracked')
                                : Formatter::number((float) $account['signin']['sessions'], 0),
                        ],
                    ],
                ],
                'identities' => $identities,
                'identitiesCapped' => $account['capped']['identities']
                    ? __('app.system_detail_capped', ['count' => count($identities)])
                    : null,
                'devices' => $devices,
                'devicesCapped' => $account['capped']['devices']
                    ? __('app.system_detail_capped', ['count' => count($devices)])
                    : null,
                'apps' => $apps,
                'invitations' => [
                    ['label' => __('app.system_user_invitations_minted'), 'value' => Formatter::number((float) $account['invitations']['minted'], 0)],
                    ['label' => __('app.system_user_invitations_accepted'), 'value' => Formatter::number((float) $account['invitations']['accepted'], 0)],
                    ['label' => __('app.system_user_invitations_unspent'), 'value' => Formatter::number((float) $account['invitations']['unspent'], 0)],
                ],
                'footprint' => [
                    'goes' => $goes,
                    'goesHint' => __('app.system_user_footprint_goes'),
                    'none' => __('app.system_user_footprint_none'),
                    'stays' => $stays,
                    'staysHint' => __('app.system_user_footprint_stays'),
                ],
                'verb' => $verb,
                'verbHint' => $verbHint,
                'suspendLabel' => $suspendLabel,
                'delete' => $delete,
                'recovery' => $recovery,
            ],
            'returnToken' => self::RETURN_PERSON,
            'labels' => [
                'back' => __('app.system_user_back'),
                'recovery' => __('app.system_user_recovery'),
                'recoveryNote' => __('app.system_user_recovery_note'),
                'identity' => __('app.system_user_identity'),
                'workspaces' => __('app.system_user_workspaces'),
                'colWorkspace' => __('app.ai_usage_col_workspace'),
                'colRole' => __('app.system_user_role'),
                'colTier' => __('app.system_users_col_tier'),
                'colJoined' => __('app.system_user_joined'),
                'colState' => __('app.system_users_col_state'),
                'teams' => __('app.system_user_teams'),
                'signin' => __('app.system_user_signin'),
                'identities' => __('app.system_user_identities'),
                'devices' => __('app.system_user_devices'),
                'colDevice' => __('app.system_user_device'),
                'colWhen' => __('app.system_audit_col_when'),
                'colTrusted' => __('app.system_user_trusted'),
                'apps' => __('app.system_user_apps'),
                'noApps' => __('app.system_user_no_apps'),
                'colApp' => __('app.system_apps_col_app'),
                'colAppDevice' => __('app.system_apps_col_device'),
                'colVersion' => __('app.system_apps_col_version'),
                'colLastSeen' => __('app.system_apps_col_last_seen'),
                'invitations' => __('app.system_user_invitations'),
                'footprint' => __('app.system_user_footprint'),
                'verbs' => __('app.system_user_verbs'),
                'delete' => __('app.system_user_delete'),
                'dialogCancel' => __('app.js.confirm_cancel'),
            ],
        ]);
    }

    /**
     * GET /system/users
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        // Guarded rather than cast — `?q[]=` hands `query()` an array, and
        // `(string)` on one is the literal "Array" plus a warning.
        $search = WorkspacePicker::search($request->query('q'));

        $query = DB::connection(Reporting::CONNECTION)
            ->table('users as u')
            ->select(
                'u.id', 'u.full_name', 'u.name', 'u.email', 'u.username',
                'u.is_active', 'u.is_superadmin', 'u.created_at', 'u.last_login_at'
            )
            ->selectSub(
                DB::connection(Reporting::CONNECTION)->table('tenant_users')
                    ->selectRaw('count(*)')->whereColumn('user_id', 'u.id'),
                'workspaces'
            );

        AccountRecord::whereMatches($query, $search);

        // Guarded rather than cast, the rule `AccountRecord::whereMatches()` states for the search: a column
        // nobody named is no sort at all, and the list keeps its id order.
        $asked = $request->query('sort');
        $sort = is_string($asked) && isset(self::SORTS[$asked]) ? $asked : null;
        $wanted = $request->query('dir');
        $direction = is_string($wanted) && strtolower($wanted) === 'asc' ? 'asc' : 'desc';

        // ⚠️ ASKED FOR ONLY WHEN IT IS SORTED BY. The best plan a person holds
        // is a subquery over every workspace they are in; the page prints it
        // from {@see tiersFor()} either way, and adding this to every request
        // would buy nothing but the work.
        if ($sort === 'tier') {
            $query->selectSub($this->tierRank(), 'tier_rank');
        }

        $matched = (int) $query->getCountForPagination();

        $pager = Pager::from($request->query('page'), $matched, self::LIMIT);

        if ($sort === null) {
            $query->orderBy('u.id');
        } else {
            // ⚠️ NEITHER HALF COMES FROM THE REQUEST: the expression is looked
            // up in self::SORTS by a key that had to match one, and the
            // direction is one of two words. `u.id` last, so that two accounts
            // created in the same second do not swap places between pages.
            $nulls = in_array($sort, self::NULLABLE_SORTS, true) ? ' nulls last' : '';

            $query->orderByRaw(self::SORTS[$sort]['order'] . ' ' . $direction . $nulls)->orderBy('u.id');
        }

        $found = $query->offset($pager->offset())
            ->limit(self::LIMIT)
            ->get();

        $ids = $found->pluck('id')->map(static fn ($id): int => (int) $id)->all();

        $tiers = $this->tiersFor($ids);

        $me = (int) Auth::id();
        $none = __('app.system_user_tier_none');

        $people = $found
            ->map(static function (object $row) use ($tiers, $me, $none): array {
                $id = (int) $row->id;
                $name = (string) ($row->full_name ?: $row->name);
                $email = (string) $row->email;
                $active = (bool) $row->is_active;
                $tier = $tiers[$id] ?? null;
                $isMe = $id === $me;

                return [
                    'id' => $id,
                    'href' => '/system/users/' . $id,
                    'name' => $name,
                    'superadmin' => (bool) $row->is_superadmin,
                    'isMe' => $isMe,
                    'email' => $email,
                    'created' => Formatter::date($row->created_at),
                    // ⚠️ NEVER IS A WORD, NOT AN EMPTY CELL. A blank there reads
                    // as a column that failed to load, and "has an account and
                    // has never once signed in" is the row a superadmin is
                    // looking for.
                    'lastLogin' => $row->last_login_at === null
                        ? __('app.system_user_last_login_never')
                        : Formatter::date($row->last_login_at, true),
                    'workspaces' => Formatter::number((float) $row->workspaces, 0),
                    // ⚠️ NULL FOR SOMEBODY IN NO WORKSPACE, which is a state
                    // this table really holds: an account whose only workspace
                    // has been deleted still signs in and sees an empty product.
                    'tier' => $tier === null
                        ? ['label' => $none, 'chip' => false]
                        : ['label' => __(Plans::label($tier)), 'chip' => true],
                    'active' => $active,
                    'stateLabel' => $active
                        ? __('app.system_user_state_active')
                        : __('app.system_user_state_suspended'),
                    // ⚠️ NEITHER VERB IS OFFERED AGAINST YOURSELF. A superadmin
                    // suspending their own account is locked out of the screen
                    // that would undo it, and one deleting it takes the
                    // product's administrator with them. The controller
                    // refuses either way — this only stops offering a button
                    // whose answer is always no.
                    'verbs' => $isMe ? null : [
                        'suspendLabel' => $active
                            ? __('app.system_user_suspend')
                            : __('app.system_user_restore'),
                        'delete' => [
                            'body' => __('app.system_user_delete_body', ['name' => $name]),
                            'note' => __('app.system_user_delete_note'),
                            'typedLabel' => __('app.system_user_delete_confirm', ['email' => $email]),
                        ],
                    ],
                ];
            })
            ->all();

        return $this->systemScreen($request, 'System/Users', __('app.system_users'), [
            'people' => $people,
            'me' => $me,
            'matched' => $matched,
            'matchedChip' => trans_choice('app.system_users_count', $matched, ['count' => $matched]),
            'search' => $search,
            'columns' => self::columns($sort, $direction, $search),
            // ⚠️ THE SORT TRAVELS WITH THE PAGE. Without it, "next" on a list
            // ordered by last sign-in served page two of the id order — the
            // same rows the reader had already been shown, in another order.
            'pager' => $pager->props('/system/users', [
                'q' => $search,
                'sort' => $sort ?? '',
                'dir' => $sort === null ? '' : $direction,
            ]),
            'labels' => [
                'searchLabel' => __('app.system_users_search'),
                'searchPlaceholder' => __('app.system_users_search'),
                'go' => __('app.usage_workspace_go'),
                'delete' => __('app.system_user_delete'),
                'rowMenu' => __('app.row_menu'),
                'dialogCancel' => __('app.js.confirm_cancel'),
                'none' => $none,
                'you' => __('profile.you'),
                'superadmin' => __('app.usage_superadmin'),
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
                'emptyTable' => __('app.system_users_none'),
            ],
        ]);
    }

    /**
     * The seven headings the table draws, each carrying the request that
     * re-sorts by it and which way it is sorted now.
     *
     * ⚠️ THE WORD AND THE URL ARE THE SERVER'S; THE WIDTH IS NOT. `UsersView`
     * holds the pixel weights under the same keys — a controller choosing them
     * would be deciding what a phone looks like. See that file's `LAYOUT`.
     *
     * @param string|null $sort The column in force, or null for the id order.
     * @param string $direction
     * @param string $search
     * @return array<int, array{key: string, label: string, sortUrl: string, sort: string|null}>
     */
    private static function columns(?string $sort, string $direction, string $search): array
    {
        $labels = [
            'name' => __('app.usage_col_person'),
            'email' => __('app.system_users_col_email'),
            'created' => __('app.system_users_col_created'),
            'last_login' => __('app.system_users_col_last_login'),
            'workspaces' => __('app.usage_product_workspaces'),
            'tier' => __('app.system_users_col_tier'),
            'state' => __('app.system_users_col_state'),
        ];

        $columns = [];

        foreach ($labels as $key => $label) {
            $columns[] = [
                'key' => $key,
                'label' => $label,
                'sortUrl' => self::sortUrl($key, $sort, $direction, $search),
                'sort' => $sort === $key ? $direction : null,
            ];
        }

        return $columns;
    }

    /**
     * One heading's link.
     *
     * Pressing the column already sorted flips it; any other column starts the
     * way {@see self::SORTS} says it reads first. The search term travels, or a
     * sort would redraw the table under a list the reader had already narrowed
     * — and the page number does NOT, because row one of a new order is where
     * a reader who just re-sorted wants to be.
     *
     * @param string $column
     * @param string|null $sort
     * @param string $direction
     * @param string $search
     * @return string
     */
    private static function sortUrl(string $column, ?string $sort, string $direction, string $search): string
    {
        $next = $sort === $column
            ? ($direction === 'asc' ? 'desc' : 'asc')
            : self::SORTS[$column]['first'];

        return '/system/users?' . http_build_query(array_filter([
            'q' => $search,
            'sort' => $column,
            'dir' => $next,
        ], static fn (string $value): bool => $value !== ''));
    }

    /**
     * How high a plan the person holds anywhere, as a number to sort by.
     *
     * ⚠️ THE RANK IS {@see Plans::keys()}' OWN ORDER, which is what
     * {@see Plans::best()} compares in PHP — the two must not disagree, or the
     * chip in the cell would say Max while the sort put the row among the
     * Individuals. `null` for somebody in no workspace at all, which the sort
     * puts last either way (see self::NULLABLE_SORTS).
     *
     * @return \Illuminate\Database\Query\Builder
     */
    private function tierRank(): \Illuminate\Database\Query\Builder
    {
        $cases = '';
        $bindings = [];

        foreach (array_values(Plans::keys()) as $rank => $plan) {
            $cases .= ' when ? then ?';
            $bindings[] = $plan;
            $bindings[] = $rank;
        }

        return DB::connection(Reporting::CONNECTION)
            ->table('tenant_users as tu')
            ->join('tenants as t', 't.id', '=', 'tu.tenant_id')
            ->whereColumn('tu.user_id', 'u.id')
            ->selectRaw('max(case t.plan' . $cases . ' end)', $bindings);
    }

    /**
     * The best plan each of these accounts reaches, keyed by user id.
     *
     * ⚠️ ONE QUERY FOR THE PAGE, NOT ONE PER ROW. The list is capped at
     * {@see LIMIT} accounts and a subquery per row would be fifty joins to
     * answer one column. Ordering BY that column is the one request that
     * cannot be answered this way — the rows have to be picked in plan order
     * before the page is cut — which is what {@see tierRank()} is for, and it
     * is asked for only then.
     *
     * ⚠️ A PLAN BELONGS TO AN WORKSPACE AND NOT TO A PERSON, so a reader in
     * a company and their own personal workspace is on two at once. The
     * column shows the best of them — {@see Plans::best()} carries the ranking
     * and the reason — because this page answers "what does this account
     * reach", and the workspace-by-workspace answer is the Usage page's.
     *
     * ⚠️ OVER `pgsql_reporting`, LIKE EVERYTHING ELSE ON THIS PAGE. The
     * application connection would answer for the reader's own workspaces,
     * which for a superadmin looking at a customer is nearly always none.
     *
     * @param array<int, int> $userIds
     * @return array<int, string>
     */
    private function tiersFor(array $userIds): array
    {
        if ($userIds === []) {
            return [];
        }

        $held = DB::connection(Reporting::CONNECTION)
            ->table('tenant_users as tu')
            ->join('tenants as t', 't.id', '=', 'tu.tenant_id')
            ->whereIn('tu.user_id', $userIds)
            ->get(['tu.user_id', 't.plan']);

        $plans = [];

        foreach ($held as $row) {
            $plans[(int) $row->user_id][] = (string) $row->plan;
        }

        return array_filter(array_map(
            static fn (array $theirs): ?string => Plans::best($theirs),
            $plans
        ), static fn (?string $plan): bool => $plan !== null);
    }

    /**
     * POST /system/users/{user}/suspend
     *
     * ⚠️ ONE ROUTE FOR BOTH DIRECTIONS, with the wanted state in the body. A
     * pair of routes drifts: the one that lifts a suspension is pressed a
     * tenth as often and is the one that stops being tested.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    public function suspend(Request $request, int $user): RedirectResponse
    {
        $suspended = $request->boolean('suspended');

        if ($refusal = $this->refusalFor($request, $user, $suspended)) {
            return $refusal;
        }

        // ⚠️ THE ADDRESS BEFORE THE WRITE, because the audit entry keeps a COPY
        // of what they were called and not a join to a row that a later
        // erasure takes away. See SystemAudit.
        $theirs = DB::connection(Reporting::CONNECTION)->table('users')->where('id', $user)->value('email');

        $write = ['is_active' => !$suspended, 'updated_at' => now()];

        // ⚠️ AND THE RECALLER COOKIE IS KILLED WITH THE ACCOUNT, IN THE SAME
        // WRITE. `App\Services\Auth\ActiveUserProvider` already refuses to
        // answer that cookie while `is_active` is false — but a cookie that is
        // refused is still a cookie: it sits in the browser for the 400 days
        // `CookieJar::forever()` gives it, and the day somebody lifts the
        // suspension it starts working again, signing in a browser nobody
        // remembers leaving open. Rotating the token makes it dead for good,
        // and lifting a suspension is then what it says it is: the person
        // signing in again.
        //
        // ⚠️ AND IT IS ONLY ROTATED ON THE WAY DOWN. Restoring must not
        // invalidate a recaller the person armed since, and this route serves
        // both directions.
        if ($suspended) {
            $write['remember_token'] = Str::random(60);
        }

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $user)
            ->update($write);

        // ⚠️ AND ANY LIVE RESET LINK GOES WITH THE SUSPENSION. `password_reset_tokens`
        // outlives this write by up to an hour, and `Password::reset()` asks
        // nothing about `is_active` — so a link minted while the account was
        // open still rewrites the password, untrusts every device and cancels
        // every pending address change, from an unauthenticated request, after
        // an operator has shut the account. Sign-in still refuses them, so it
        // is not a way back in; it is three writes to an account somebody has
        // just decided to stop, and the reason {@see sendPasswordReset()}
        // refuses to MINT one for a suspended account is the same reason this
        // takes away the ones already out.
        if ($suspended && is_string($theirs)) {
            DB::table('password_reset_tokens')->where('email', $theirs)->delete();
        }

        // ⚠️ AND THE LINKS THEY MINTED, IN EVERY WORKSPACE. Each verb that ends
        // somebody's right to invite withdraws what they already minted
        // ({@see \App\Services\WorkspaceRoster::withdrawLinksOf()}); this one
        // ends it everywhere. Over `pgsql_provisioning`, the connection that
        // writes invitations across tenants. Restoring brings none back.
        $withdrawn = $suspended
            ? DB::connection('pgsql_provisioning')->table('invitations')
                ->where('created_by', $user)
                ->whereNull('accepted_at')
                ->delete()
            : 0;

        $this->audit->user(
            $suspended ? SystemAudit::USER_SUSPENDED : SystemAudit::USER_RESTORED,
            $user,
            is_string($theirs) ? $theirs : null,
            $withdrawn > 0 ? ['invitations_withdrawn' => $withdrawn] : []
        );

        return $this->answer(
            $request,
            __($suspended ? 'app.system_user_suspended' : 'app.system_user_restored')
        );
    }

    /**
     * POST /system/users/{user}/delete
     *
     * ⚠️ NO GRACE PERIOD AND NO UNDO, unlike a workspace's deletion. That
     * one waits seven days because an admin is deciding for other people; this
     * is a superadmin honouring a request about one person, and a week in which
     * it has not been honoured is not a kindness.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    public function destroy(Request $request, int $user): RedirectResponse
    {
        if ($refusal = $this->refusalFor($request, $user, true)) {
            return $refusal;
        }

        // ⚠️ THE ADDRESS IS TYPED, AND IT IS CHECKED HERE RATHER THAN TRUSTED
        // FROM THE DIALOG. The button sits in a table row among many and the
        // dialog is opened by whichever row was pressed, so two clicks one row
        // out erases the wrong person across every workspace, permanently.
        // The same rule the workspace's danger dialog and a person's own
        // both state: a red button somebody was going to press anyway is not a
        // confirmation.
        $typed = self::typedAddress($request);
        $theirs = mb_strtolower(trim((string) DB::connection(Reporting::CONNECTION)
            ->table('users')->where('id', $user)->value('email')));

        if ($typed === '' || $typed !== $theirs) {
            return $this->answer($request, __('app.system_user_delete_mismatch'), 'error');
        }

        // ⚠️ THE LAST ADMIN OF A COMPANY IS REFUSED HERE TOO. Every route that
        // could appoint another carries `tenant.admin`, so a workspace
        // demoted to nobody is stranded for good — and a superadmin doing it by
        // accident is exactly as permanent as its own admin doing it.
        $blockers = $this->accounts->blockers($user);

        if ($blockers !== []) {
            return $this->answer(
                $request,
                __('app.system_user_last_admin', ['names' => implode(', ', $blockers)]),
                'error'
            );
        }

        // ⚠️ AND THE FAILURE IS RECORDED TOO, which is the one place in this
        // section where that matters. AGENTS.md: the proof runs AFTER the
        // commit, so a failed erasure cannot be retried from this page — the
        // `users` row has already gone and the screen answers
        // `system_user_unknown` for ever. Without an entry here, the only
        // record of the half-done erasure is a stack trace in a log a
        // superadmin may empty.
        //
        // ⚠️ THE EXCEPTION'S CLASS, NEVER ITS MESSAGE. The log is the one place
        // a secret lands by accident — a bound query parameter, a token in a
        // dumped request — and an audit entry that copies an exception message
        // into a table nothing ever purges is that accident made permanent.
        try {
            $ended = $this->accounts->erase($user);
        } catch (\Throwable $failure) {
            $this->audit->user(SystemAudit::USER_ERASED, $user, $theirs, [
                'failed' => true,
                'error' => $failure::class,
            ]);

            throw $failure;
        }

        // ⚠️ AND IT SAYS WHAT WENT WITH THEM. Deleting an account deletes every
        // workspace it was the only member of — whole customers, boards and
        // tasks and all, cascaded from one `tenants` row — and the page used to
        // report that as "the account is gone" and nothing else. The console
        // command has always said so.
        $alsoGone = count($ended['workspaces_deleted']);

        $this->audit->user(SystemAudit::USER_ERASED, $user, $theirs, [
            'workspaces_visited' => $ended['tenants'],
            'workspaces_deleted' => $ended['workspaces_deleted'],
        ]);

        // ⚠️ THE LIST, NOT WHERE THE PRESS CAME FROM. The account page posts
        // `return=person` so its REFUSALS answer on it — a mistyped address is
        // corrected where it was typed — and this is the one path where
        // honouring that would 404 over a deletion that worked.
        return $this->listed($request, $alsoGone === 0
            ? __('app.system_user_deleted')
            : trans_choice('app.system_user_deleted_with_workspaces', $alsoGone, ['count' => $alsoGone]));
    }

    /**
     * POST /system/users/{user}/recovery
     *
     * ⚠️ ONE ROUTE, SIX VERBS IN THE BODY, deliberately — the shape
     * {@see suspend()}'s own docblock states the case for with two directions:
     * a route per verb drifts, because the one pressed a tenth as often is the
     * one that stops being tested, and these six share their refusals, their
     * audit shape and their answer far more than they differ. `password-reset`,
     * `two-factor`, `passkeys` and `sessions` give an account back to somebody
     * locked out of it; `superadmin-grant` and `superadmin-revoke` are the flag
     * itself. Anything else in the body is refused with
     * `app.system_user_recovery_unknown` rather than a 404 — the body is
     * attacker-controlled and a 404 here would distinguish "no such verb" from
     * "no such account" for free.
     *
     * ⚠️ NEVER YOUR OWN ACCOUNT, for every one of the six — `$destructive`
     * is `true` unconditionally below, whichever verb the body names. Clearing
     * your own second factor from this page skips the reauthentication
     * `/account/security` demands before it will do the same thing, so a
     * hijacked superadmin session could use this ONE page to shed its own
     * second factor and then everything else behind it. The narrower
     * last-superadmin refusal below is a second guard the two flag verbs alone
     * reach — this one is refused before either is even looked at.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    public function recovery(Request $request, int $user): RedirectResponse
    {
        if ($refusal = $this->refusalFor($request, $user, true)) {
            return $refusal;
        }

        // ⚠️ READ, THEN TYPE-CHECKED — AND IT USED TO BE `(string)`. A body of
        // `verb[]=two-factor` hands `input()` an ARRAY, and casting an array to
        // string is an `ErrorException`: a 500 raised BEFORE the `default` arm
        // below could refuse it, on the one route in this section whose body is
        // entirely attacker-controlled. The same guard `show()` states for
        // `?q[]=`, on a POST where the answer is a refusal rather than a
        // rescued search term.
        $verb = $request->input('verb');

        if (!is_string($verb)) {
            return $this->answer($request, __('app.system_user_recovery_unknown'), 'error');
        }

        return match ($verb) {
            self::PASSWORD_RESET => $this->sendPasswordReset($request, $user),
            AccountRecovery::TWO_FACTOR => $this->clearTwoFactor($request, $user),
            AccountRecovery::PASSKEYS => $this->clearPasskeys($request, $user),
            AccountRecovery::SESSIONS => $this->revokeSessions($request, $user),
            'superadmin-grant' => $this->flipSuperadmin($request, $user, true),
            'superadmin-revoke' => $this->flipSuperadmin($request, $user, false),
            default => $this->answer($request, __('app.system_user_recovery_unknown'), 'error'),
        };
    }

    /**
     * `password-reset`: the letter `/forgot-password` sends, sent on somebody
     * else's behalf.
     *
     * ⚠️ THE PRODUCT ALREADY HAD THIS DOOR AND A SUPERADMIN COULD NOT OPEN IT.
     * The public form asks for the address and answers the same sentence
     * whatever it finds — deliberately, so nobody can enumerate customers with
     * it — which means an operator working a ticket could not tell whether a
     * link had gone out, and somebody who had lost the address on the account
     * could not be helped at all. This verb sends to the address ON THE ROW and
     * says out loud that it did.
     *
     * ⚠️ IT IS THE ONLY VERB ON THIS PAGE THAT CHANGES NOTHING WHEN IT RUNS.
     * The password stands, the sessions stand, the second factor stands; what
     * exists afterwards is a one-use token, valid for an hour, and a letter.
     * That is also why it is offered first: it is what a support ticket should
     * try before anything here that destroys proof of who the owner is.
     *
     * ⚠️ A SUSPENDED ACCOUNT IS REFUSED, and that IS a second gate where the
     * other five have none — `SystemUserRecoveryTest` pins their side of it on
     * purpose. The difference is what this verb's payload says: `Auth\
     * PasswordResetController::send()` gives a deactivated account nothing,
     * because `is_active` is read by sign-in itself, so a link sent from here
     * would talk somebody through setting a password that opens no door. Lift
     * the suspension first; the refusal says so.
     *
     * ⚠️ THROUGH THE BROKER, NOT AROUND IT. `Password::sendResetLink()` is
     * where the token is made, hashed and throttled, and a hand-rolled
     * `create()` here would be a second place that decides how long a reset
     * link lives. Its callback is taken for ONE reason: the letter must be
     * built in the OWNER's language and the framework's own send path would
     * build it in the superadmin's — the same fix {@see notifyRecovery()}
     * carries, for the same reason.
     *
     * ⚠️ AND A LETTER THAT WAS NOT ACCEPTED TAKES ITS TOKEN WITH IT. The token
     * is written before the callback runs, so a transport that refuses the mail
     * leaves a live token nobody was told about AND a sixty-second throttle
     * against pressing again — an operator would read "wait a minute" over a
     * letter that never existed. It is deleted on the way out, which makes the
     * retry immediate and leaves nothing behind that a stolen mailbox could
     * still use.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    private function sendPasswordReset(Request $request, int $user): RedirectResponse
    {
        // ⚠️ THE MODEL, BECAUSE THE BROKER TAKES ONE. Everything else on this
        // page reads the target over `pgsql_reporting`; the reset broker
        // resolves its own user through the `users` provider on the request
        // connection, which is the connection sign-in and `/forgot-password`
        // already read this table with. `refusalFor()` has said the row is
        // there, so a null here is a row that went between two statements.
        //
        // ⚠️ AND THE ADDRESS FOR THE AUDIT ENTRY COMES OFF IT, where the other
        // five verbs take a second reading over `pgsql_reporting`. They have
        // to: not one of them hydrates the row. This one is holding it, and a
        // second round trip for a column already in hand would be two reads
        // that can disagree, not one that is checked twice.
        $account = User::find($user);

        if ($account === null) {
            return $this->listed($request, __('app.system_user_unknown'), 'error');
        }

        if (!$account->is_active) {
            return $this->answer($request, __('app.system_user_password_reset_inactive'), 'error');
        }

        // ⚠️ A BUDGET PER OPERATOR, BECAUSE THE BROKER'S THROTTLE IS PER
        // TARGET. `recentlyCreatedToken()` stops the same account being mailed
        // twice in a minute and says nothing at all about the same SESSION
        // mailing every account in the product once — which is one loop over
        // `/system/users`, and hands out a live one-hour token for every
        // customer. Every other door in this repo that sends mail is limited:
        // `/forgot-password` at 5 per address and IP, the address change at 3
        // an hour, the second-factor challenge, the invitation POSTs. This one
        // was the exception, and it is the one that needs no account of its
        // own to use.
        //
        // ⚠️ SPENT ON WHAT WAS SENT, NEVER ON WHAT WAS REFUSED. A throttle, a
        // suspended target or a mailbox that would not take it costs nothing:
        // the budget is here to cap letters, and an operator who has just been
        // told to wait a minute must not also be told they have used up an
        // hour.
        $budget = self::LINK_BUDGET . '|' . (int) Auth::id();

        if (RateLimiter::tooManyAttempts($budget, self::LINKS_AN_HOUR)) {
            return $this->answer($request, __('app.system_user_password_reset_too_many', [
                'minutes' => max(1, (int) ceil(RateLimiter::availableIn($budget) / 60)),
            ]), 'error');
        }

        // ⚠️ THE LANGUAGE IS RESOLVED BEFORE THE `try`, AND THAT IS NOT TIDINESS.
        // {@see localeFor()} reads `settings`, and `Locales::settingFor()`
        // deliberately re-throws everything but an undefined table — its own
        // docblock says why: a broken policy on that table would otherwise put
        // the whole installation back on its default language and look like a
        // feature nobody uses. Resolved inside the `catch` below's reach, that
        // deliberate noise would be swallowed and reported as a mailbox that
        // would not take the letter. The `try` covers the SEND.
        $locale = $this->localeFor($account);

        // ⚠️ WHETHER THE TOKEN BELOW IS OURS. `PasswordBroker::sendResetLink()`
        // writes the token BEFORE it calls this callback, so a throw from the
        // send leaves a live link nobody was told about — and a sixty-second
        // throttle against pressing again, which reads as "wait a minute" over
        // a letter that never existed. Cleared up on the way out.
        //
        // ⚠️ BUT ONLY WHEN THIS PRESS MINTED ONE, and that is the whole reason
        // this flag exists rather than an unconditional delete.
        // `password_reset_tokens` is keyed by ADDRESS, one row per account, so
        // a delete here would take away the link the OWNER asked for at
        // `/forgot-password` five minutes ago if the throw came from anywhere
        // before the token was written. Their letter would stay in their inbox
        // and stop working, with nothing anywhere saying why.
        $minted = false;

        try {
            $status = Password::sendResetLink(
                ['email' => $account->email],
                function (User $person, string $token) use ($locale, &$minted): void {
                    $minted = true;

                    // ⚠️ `true`: THE LETTER SAYS STAFF ASKED FOR IT. The same
                    // class carries the self-service letter, whose closing line
                    // is "if you did not ask for this, ignore it" — which is
                    // the wrong instruction, and a reassuring one, when the
                    // person did not ask and somebody with `/system` did.
                    $person->notify((new ResetPassword($token, true))->locale($locale));
                }
            );
        } catch (Throwable $e) {
            $this->dropOurToken($account, $minted);

            // ⚠️ THE CLASS, NEVER THE MESSAGE — see `notifyRecovery()`. A
            // mail-transport exception carries the SMTP host and the username
            // it authenticated with.
            Log::warning('Password-reset link was not accepted', [
                'user' => $user,
                'error' => $e::class,
            ]);

            return $this->answer($request, __('app.system_user_password_reset_failed'), 'error');
        }

        if ($status === Password::RESET_THROTTLED) {
            return $this->answer($request, __('app.system_user_password_reset_throttled'), 'error');
        }

        if ($status !== Password::RESET_LINK_SENT) {
            return $this->answer($request, __('app.system_user_password_reset_failed'), 'error');
        }

        RateLimiter::hit($budget, self::LINK_BUDGET_SECONDS);

        // ⚠️ THE EVENT THE BROKER DID NOT FIRE. `sendResetLink()` returns the
        // callback's answer and never reaches its own
        // `dispatch(new PasswordResetLinkSent(...))` — so a listener added
        // tomorrow for the public form would be silently absent from this path
        // alone, which is the half nobody would think to test. Fired here so
        // the two doors look the same from outside.
        event(new PasswordResetLinkSent($account));

        // ⚠️ HOW LONG IT LASTS, AND NOT ONE BYTE OF THE LINK. `SystemAudit`'s
        // own docblock draws the line: what the superadmin chose to do is the
        // entry, what the system was holding — here a token that opens the
        // account — is never it. The window is what a later reader is actually
        // asking about, because it decides whether the link in a forwarded
        // email is still worth anything.
        $this->audit->user(
            SystemAudit::USER_PASSWORD_RESET_SENT,
            $user,
            (string) $account->email,
            ['expires_minutes' => ResetPassword::linkMinutes()]
        );

        // ⚠️ THE ADDRESS IS IN THE FLASH, AND IT IS THE POINT OF THE VERB. The
        // public form cannot say where anything went — it must not — so an
        // operator who has just pressed this needs to read back the address
        // the letter was sent to, which is the one fact that catches a ticket
        // answered against the wrong row while the link is still unopened.
        return $this->answer($request, __('app.system_user_password_reset_sent', [
            'email' => (string) $account->email,
        ]));
    }

    /**
     * Take back the reset token THIS press minted, and only that one.
     *
     * ⚠️ IT IS ITS OWN `try`, because the commonest reason to be here is a
     * database that just refused something. `Password::deleteToken()` goes
     * straight back to `password_reset_tokens` — the same store whose failure
     * may be what brought us here — and a throw from the cleanup inside a
     * `catch` block is an unhandled 500 on a path whose whole job is to answer
     * "that did not work" politely. The token outliving its hour is a smaller
     * problem than the operator seeing a stack trace.
     *
     * @param User $account
     * @param bool $minted Whether this press wrote the token. See {@see sendPasswordReset()}.
     * @return void
     */
    private function dropOurToken(User $account, bool $minted): void
    {
        if (!$minted) {
            return;
        }

        try {
            Password::deleteToken($account);
        } catch (Throwable $e) {
            Log::warning('Password-reset token was left behind', [
                'user' => (int) $account->id,
                'error' => $e::class,
            ]);
        }
    }

    /**
     * `two-factor`: the whole second factor — the TOTP secret, the mailed
     * codes, the recovery codes and every device that was skipping the
     * challenge.
     *
     * ⚠️ THEY ARE CLEARED AS ONE ACT, NOT AS FOUR. A trusted browser skips the
     * second factor entirely — that is what `trusted_until` means — so nulling
     * the TOTP secret and recovery codes while leaving a live trust alone would
     * leave the exact hole this verb exists to close: whoever still holds that
     * cookie signs in with no factor at all, on an account that now looks
     * protected on this page.
     *
     * ⚠️ `email_enabled` IS CLEARED TOO, AND IT USED NOT TO BE. The sign-in
     * path asks {@see \App\Services\Auth\TwoFactorService::isRequiredFor()},
     * which is `totpReady() || email_enabled` — so an account challenged for a
     * mailed code on every sign-in was reported here as having "no second
     * factor to clear", and one with BOTH on was told, in the flash this
     * method returns, that a password alone now gets them in when a code was
     * still being posted to them. The verb's name is the whole second factor;
     * so is what it takes away. After this runs, `isRequiredFor()` is false —
     * `SystemUserRecoveryTest` asserts exactly that rather than the columns.
     *
     * ⚠️ AND THE DEVICES ARE UNTRUSTED, NOT DELETED. See the constructor.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    private function clearTwoFactor(Request $request, int $user): RedirectResponse
    {
        $factors = $this->secondFactorFootprint($user);

        if (!self::anySecondFactor($factors)) {
            return $this->answer($request, __('app.system_user_2fa_nothing'), 'error');
        }

        // ⚠️ THE ADDRESS BEFORE THE WRITE, like `suspend()` and `destroy()`
        // read it — a copy for the audit entry, not a join a later erasure
        // could take away.
        $theirs = DB::connection(Reporting::CONNECTION)->table('users')->where('id', $user)->value('email');

        DB::table('two_factor_settings')->where('user_id', $user)->update([
            'totp_secret' => null,
            'totp_confirmed_at' => null,
            'totp_last_slice' => null,
            'email_enabled' => false,
            'recovery_codes' => null,
            'recovery_codes_generated_at' => null,
            'updated_at' => now(),
        ]);

        $codesDeleted = DB::table('two_factor_codes')->where('user_id', $user)->delete();
        $untrusted = $this->devices->untrustAll($user);

        // ⚠️ WHAT WENT, AND NOT ONE BYTE OF IT. This is the most destructive of
        // the three recovery verbs and it recorded nothing at all, while the
        // other two named their counts — so the log said an account's second
        // factor was cleared and could not say whether that had been an
        // authenticator app, a mailed code, eight recovery codes or a browser
        // somebody else was holding. Booleans and counts only: `SystemAudit`
        // is a table nothing purges, and a secret, a code hash or an exception
        // message copied into it is permanent.
        $this->audit->user(SystemAudit::USER_TWO_FACTOR_CLEARED, $user, is_string($theirs) ? $theirs : null, [
            'totp_confirmed' => $factors['totp_confirmed'],
            'email_codes' => $factors['email_codes'],
            'recovery_codes' => $factors['recovery_codes'],
            'devices_untrusted' => $untrusted,
            'codes_deleted' => $codesDeleted,
        ]);

        $this->notifyRecovery($user, AccountRecovery::TWO_FACTOR);

        return $this->answer($request, __('app.system_user_2fa_cleared'));
    }

    /**
     * What clearing this account's second factor would actually take away.
     *
     * ⚠️ ONE PREDICATE, ASKED BY THE PAGE AND BY THE PRESS, and that is the
     * defect this method exists to close rather than a tidiness. The two used
     * to be written separately and disagreed twice over: neither looked at
     * `email_enabled`, so an account challenged for a mailed code on every
     * sign-in drew no button and was refused if you found the route anyway;
     * and the page decided a device's trust in PHP (`Carbon::parse(...)->
     * isFuture()`) while the press decided it in SQL, so a trust lapsing within
     * the same second drew a button whose press then refused. This repository
     * has been bitten by two clocks in one decision before — a stamp written by
     * the database can sit a whole second AHEAD of one written by PHP after it
     * — and the fix is never to reconcile them but to ask one of them.
     *
     * ⚠️ IT IS A SUPERSET OF `TwoFactorService::isRequiredFor()`, DELIBERATELY.
     * That method answers "will signing in ask for a second factor" —
     * `totpReady() || email_enabled`. This one answers "is there anything here
     * to clear", which also covers what a challenge does not read: recovery
     * codes still in the row, a device still skipping the challenge, and a
     * `totp_secret` written when the QR code was drawn and never confirmed. The
     * last of those is an abandoned enrolment leaving ciphertext behind, and
     * this page reported it as nothing at all.
     *
     * ⚠️ THE SECRET IS ASKED ABOUT, NEVER READ. `totp_secret` is a bearer
     * credential encrypted under APP_KEY; the database answers whether it is
     * there and only that boolean travels into PHP, so nothing on this page can
     * render or log it. The same rule `AccountRecord` states for the whole
     * account screen.
     *
     * @param int $userId
     * @return array{totp_confirmed: bool, totp_pending: bool, email_codes: bool, recovery_codes: int, trusted_devices: int}
     */
    private function secondFactorFootprint(int $userId): array
    {
        $reporting = DB::connection(Reporting::CONNECTION);

        $settings = $reporting->table('two_factor_settings')
            ->where('user_id', $userId)
            ->selectRaw('totp_confirmed_at, email_enabled, recovery_codes, (totp_secret is not null) as has_secret')
            ->first();

        $codes = 0;
        if ($settings !== null && $settings->recovery_codes !== null) {
            $decoded = json_decode((string) $settings->recovery_codes, true);
            $codes = is_array($decoded) ? count($decoded) : 0;
        }

        $confirmed = $settings !== null && $settings->totp_confirmed_at !== null;

        return [
            'totp_confirmed' => $confirmed,
            'totp_pending' => $settings !== null && (bool) $settings->has_secret && !$confirmed,
            'email_codes' => $settings !== null && (bool) $settings->email_enabled,
            'recovery_codes' => $codes,
            // ⚠️ THE SAME PREDICATE `KnownDevices::trusts()` CHECKS AT SIGN-IN
            // — `trusted_until` set AND still in the future — asked here of
            // every device rather than of the one cookie. A trust that has
            // already lapsed is a row on the page, not a hole to close, and
            // refusing over a row that grants nothing any more would be a
            // refusal nobody could act on.
            'trusted_devices' => (int) $reporting->table('known_devices')->where('user_id', $userId)
                ->whereNotNull('trusted_until')->where('trusted_until', '>', now())->count(),
        ];
    }

    /**
     * Is there a second factor here at all?
     *
     * @param array{totp_confirmed: bool, totp_pending: bool, email_codes: bool, recovery_codes: int, trusted_devices: int} $factors
     * @return bool
     */
    private static function anySecondFactor(array $factors): bool
    {
        return $factors['totp_confirmed']
            || $factors['totp_pending']
            || $factors['email_codes']
            || $factors['recovery_codes'] > 0
            || $factors['trusted_devices'] > 0;
    }

    /**
     * `passkeys`: every one of them, gone.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    private function clearPasskeys(Request $request, int $user): RedirectResponse
    {
        $any = DB::connection(Reporting::CONNECTION)->table('passkeys')->where('user_id', $user)->exists();

        if (!$any) {
            return $this->answer($request, __('app.system_user_passkeys_nothing'), 'error');
        }

        $theirs = DB::connection(Reporting::CONNECTION)->table('users')->where('id', $user)->value('email');

        $removed = DB::table('passkeys')->where('user_id', $user)->delete();

        $this->audit->user(
            SystemAudit::USER_PASSKEYS_CLEARED,
            $user,
            is_string($theirs) ? $theirs : null,
            ['removed' => $removed]
        );

        $this->notifyRecovery($user, AccountRecovery::PASSKEYS);

        return $this->answer($request, __('app.system_user_passkeys_cleared'));
    }

    /**
     * `sessions`: every one of them ended, everywhere.
     *
     * ⚠️ ONLY WHEN THEY ARE TRACKED AT ALL. `AccountRecord::signin()` carries
     * the same guard for the same reason: `SESSION_DRIVER=redis` keys a
     * session by its own id with no per-user index, so there is nothing here
     * to count or to delete, and the answer is the same refusal a genuine
     * zero gets rather than a claim this verb cannot back up.
     *
     * @param Request $request
     * @param int $user
     * @return RedirectResponse
     */
    private function revokeSessions(Request $request, int $user): RedirectResponse
    {
        $tracked = config('session.driver') === 'database' && Schema::hasTable('sessions');

        $count = $tracked
            ? (int) DB::connection(Reporting::CONNECTION)->table('sessions')->where('user_id', $user)->count()
            : 0;

        if (!$tracked || $count === 0) {
            return $this->answer($request, __('app.system_user_sessions_nothing'), 'error');
        }

        $theirs = DB::connection(Reporting::CONNECTION)->table('users')->where('id', $user)->value('email');

        $ended = DB::table('sessions')->where('user_id', $user)->delete();

        $this->audit->user(
            SystemAudit::USER_SESSIONS_REVOKED,
            $user,
            is_string($theirs) ? $theirs : null,
            ['ended' => $ended]
        );

        $this->notifyRecovery($user, AccountRecovery::SESSIONS);

        return $this->answer($request, __('app.system_user_sessions_revoked'));
    }

    /**
     * The connection the superadmin flag is decided and written on.
     *
     * ⚠️ NAMED RATHER THAN INLINED BECAUSE A SECOND FILE MUST MATCH IT.
     * `App\Console\Commands\Superadmin` locks and writes the same rows the
     * same way; the two are only safe against each other while they agree, and
     * a constant is something a reader can follow. See {@see flipSuperadmin()}.
     */
    private const FLAG_CONNECTION = 'pgsql_provisioning';

    /** {@see revokeUnderLock()}: the flag moved, and the act is worth recording. */
    private const FLAG_CHANGED = 'changed';

    /**
     * {@see revokeUnderLock()}: the account is already in the state asked for
     * — or is not an account at all. A refusal, never a silent success.
     */
    private const FLAG_UNCHANGED = 'unchanged';

    /**
     * {@see revokeUnderLock()}: they hold the flag and are the only one who
     * does, so taking it away would leave `/system` unopenable.
     */
    private const FLAG_LAST = 'last';

    /**
     * `superadmin-grant` / `superadmin-revoke`: the flag itself, over
     * `pgsql_provisioning`, exactly as `suspend()` writes `is_active`.
     *
     * ⚠️ NO MAIL. Flipping who may open `/system` is not a fact about how
     * somebody signs in — see {@see AccountRecovery}'s own docblock — so
     * nothing is sent here, unlike the other three.
     *
     * ⚠️ ALREADY IN THE STATE ASKED FOR IS A REFUSAL, NOT A NO-OP SUCCESS. A
     * grant on an already-superadmin account or a revoke on one that already
     * is not tells the operator their own picture of the account was wrong —
     * `app.system_user_recovery_unknown` says so rather than answering
     * "done" over nothing having changed. A grant reads it off the
     * affected-row count; a revoke reads it off the locked rows it decided
     * from — never off a `SELECT` taken before or after the write, which is a
     * picture another session may already have moved on from.
     *
     * ⚠️ THE GRANT ASKS FOR THE ADDRESS TO BE TYPED, AND THE REVOKE DOES NOT.
     * This is the largest privilege escalation in the product — from here they
     * can suspend anybody and erase any account — and it cost two clicks, while
     * DELETING an account has always demanded the address be typed back.
     * Taking the flag away is the safe direction and stays a plain confirm.
     * The check is `destroy()`'s, word for word, and it runs BEFORE the write.
     *
     * @param Request $request
     * @param int $user
     * @param bool $wanted
     * @return RedirectResponse
     */
    private function flipSuperadmin(Request $request, int $user, bool $wanted): RedirectResponse
    {
        $reporting = DB::connection(Reporting::CONNECTION);

        $theirs = $reporting->table('users')->where('id', $user)->value('email');

        if ($wanted) {
            $typed = self::typedAddress($request);

            if ($typed === '' || $typed !== mb_strtolower(trim((string) $theirs))) {
                return $this->answer($request, __('app.system_user_delete_mismatch'), 'error');
            }
        }

        // ⚠️ THE LOCK AND THE WRITE ARE ON ONE CONNECTION, IN ONE TRANSACTION,
        // AND EVERY EARLIER SHAPE OF THIS GUARD WAS A RACE. What it protects is
        // `piju:superadmin`'s invariant: a deployment with no superadmin has a
        // system section NOBODY can open, and the only way back is
        // `php artisan piju:superadmin grant` from a shell on the production
        // host. Nothing in the product recovers from it.
        //
        // It was first an unlocked `select count(*)` a few lines above the
        // write — a plain check-then-act across two sessions. It then became
        // that count folded INTO the update as a scalar subquery, which reads
        // as atomic and is not. PostgreSQL runs at READ COMMITTED: every
        // statement takes its own snapshot, a scalar subquery takes NO LOCKS,
        // and two revokes aimed at DIFFERENT rows — A revoking B while B
        // revokes A — touch no row in common and therefore never contend. Both
        // subqueries counted two, both updates reported one row changed, and
        // the product was left with ZERO superadmins.
        //
        // So the decision is taken with `for update`, which is the only form
        // that makes the second session WAIT: see {@see revokeUnderLock()}.
        //
        // ⚠️ AND IT IS THE WRITER'S OWN CONNECTION THAT LOCKS. A lock is held
        // by a PostgreSQL SESSION, so taking it over `pgsql_reporting` and
        // writing over `pgsql_provisioning` would be two sessions again and
        // would serialise nothing — exactly as open as the guard it replaced.
        // `$theirs` above is the last thing reporting is asked for here.
        //
        // ⚠️ `App\Console\Commands\Superadmin` HOLDS THE SAME INVARIANT AND
        // NOW USES THIS SAME CONNECTION. It used to write over the default
        // `pgsql`. All three Postgres connections in `config/database.php` read
        // one `DB_HOST`, one `DB_PORT` and one `DB_DATABASE` — they are three
        // ROLES against one database, and a row lock serialises sessions
        // whatever role they wear — so the old pairing did serialise too. They
        // are named the same anyway, so that nobody reading either file has to
        // re-derive that to believe the other one is safe.
        $connection = DB::connection(self::FLAG_CONNECTION);

        // ⚠️ A GRANT TAKES NO LOCK, AND MUST NOT BE GIVEN ONE. It cannot
        // violate the invariant: it only ever RAISES the number of
        // superadmins, so there is no floor for it to fall through and nothing
        // for a second session to race it to. Locking it would buy nothing and
        // would park every grant behind every revoke. The only zero it can
        // return is an account that already holds the flag.
        $outcome = $wanted
            ? ($connection->update(
                'update users set is_superadmin = true, updated_at = ? where id = ? and is_superadmin = false',
                [now(), $user]
            ) === 1 ? self::FLAG_CHANGED : self::FLAG_UNCHANGED)
            : self::revokeUnderLock($connection, $user);

        if ($outcome !== self::FLAG_CHANGED) {
            // Which refusal this is was settled UNDER the lock (or, for a
            // grant, by the affected-row count) rather than by a second
            // `select` taken afterwards. That read used to live here, and it
            // could name the wrong sentence: by the time it ran, another
            // session may have granted or revoked somebody else.
            return $this->answer($request, __($outcome === self::FLAG_LAST
                ? 'app.system_user_superadmin_last'
                : 'app.system_user_recovery_unknown'), 'error');
        }

        $this->audit->user(
            $wanted ? SystemAudit::SUPERADMIN_GRANTED : SystemAudit::SUPERADMIN_REVOKED,
            $user,
            is_string($theirs) ? $theirs : null
        );

        return $this->answer(
            $request,
            __($wanted ? 'app.system_user_superadmin_granted' : 'app.system_user_superadmin_revoked')
        );
    }

    /**
     * Decide the last-superadmin question under a row lock, then write.
     *
     * ⚠️ THE `select .. for update` IS THE WHOLE FIX, AND IT IS NOT A READ.
     * It locks every row it returns until this transaction commits, so a second
     * revoke — this page again, or `piju:superadmin` from a shell — BLOCKS here
     * instead of taking its own snapshot, counting the same two superadmins and
     * writing over the first one's decision. That is the failure this replaced:
     * two revokes of two DIFFERENT rows contend on nothing, both succeed, and
     * the product is left with no superadmin and no way back into `/system`
     * except a shell on the production host.
     *
     * PostgreSQL re-checks `is_superadmin = true` against the newest COMMITTED
     * version of each row once the lock is granted, so the session that waited
     * here does not count the row the other one just cleared. The set of rows
     * comes from this statement's own snapshot, which means a superadmin
     * GRANTED by a third session a moment ago may not be counted — that errs
     * towards refusing a revoke that was in fact safe, which is the direction
     * this is allowed to be wrong in.
     *
     * ⚠️ `order by id` IS LOAD-BEARING AND IS THE LINE A LATER READER DELETES
     * AS REDUNDANT — nothing here reads the order. It is there because
     * `App\Console\Commands\Superadmin` locks the same rows the same way:
     * two sessions taking the same set in DIFFERENT orders each hold a row the
     * other one wants, and PostgreSQL resolves that by killing one of them with
     * a deadlock. Both call sites order by `id`, so they queue instead. A bare
     * `select` orders by whatever the plan happens to produce, which is not a
     * promise. Change one call site and you must change the other.
     *
     * @param Connection $connection The connection that will do the write; the
     *        lock is held by a PostgreSQL SESSION, so it must be this one.
     * @param int $user
     * @return string One of the three `FLAG_*` outcomes.
     */
    private static function revokeUnderLock(Connection $connection, int $user): string
    {
        return $connection->transaction(static function () use ($connection, $user): string {
            // ⚠️ `selectFromWriteConnection`, NOT `select`. A lock belongs to
            // the session that took it, and Laravel's `select()` reaches for
            // the READ pdo — which happens to be this same handle today, both
            // because no replica is configured and because `getReadPdo()`
            // returns the write one inside a transaction. Neither of those is
            // a promise, and the day one of them changes this would take its
            // lock on a connection that never writes: green, silent, and no
            // guard at all.
            $held = $connection->selectFromWriteConnection(
                'select id from users where is_superadmin = true order by id for update'
            );

            $ids = array_map(static fn (object $row): int => (int) $row->id, $held);

            if (!in_array($user, $ids, true)) {
                return self::FLAG_UNCHANGED;
            }

            if (count($ids) < 2) {
                return self::FLAG_LAST;
            }

            // ⚠️ `is_superadmin = true` STAYS ON THE WRITE, though the lock has
            // already proved it. It keeps the statement true on its own terms
            // wherever it is read, and it keeps "already revoked" a zero rather
            // than a write that reports success over nothing — which is what
            // tells an operator their picture of the account was wrong. A zero
            // here would now be a contradiction, and is reported as one.
            return $connection->update(
                'update users set is_superadmin = false, updated_at = ? where id = ? and is_superadmin = true',
                [now(), $user]
            ) === 1 ? self::FLAG_CHANGED : self::FLAG_UNCHANGED;
        });
    }

    /**
     * Tell the account owner what just happened to their sign-in, in their
     * own language — for the three recovery verbs only; see `flipSuperadmin()`
     * for why the two flag verbs call this at all.
     *
     * ⚠️ A FAILED SEND DOES NOT UNDO THE ACT, AND IS NOT RAISED. By the time
     * this runs the write has committed and the audit entry is already
     * written — {@see SystemAudit}'s own docblock states the opposite rule for
     * THAT write, deliberately not swallowed, because a gap in the log itself
     * must be loud. A gap in the MAIL is not the same failure: the act
     * happened and the log says so, so a transport that is down is a letter
     * that did not go out, not a reason to tell the superadmin who pressed the
     * button that their press failed when it did not.
     *
     * @param int $user
     * @param string $kind One of {@see AccountRecovery}'s three constants.
     * @return void
     */
    private function notifyRecovery(int $user, string $kind): void
    {
        $account = User::find($user);

        if ($account === null) {
            return;
        }

        // ⚠️ THE LANGUAGE BEFORE THE `try`, AND IT USED TO BE INSIDE IT. An
        // argument is evaluated where it is written, so resolving the locale in
        // the `notify()` call put {@see localeFor()} inside the reach of the
        // `catch` below — and that method reads `settings` through
        // `Locales::settingFor()`, which deliberately re-throws everything but
        // an undefined table so a broken policy on that table is LOUD rather
        // than a whole installation quietly reverting to its default language.
        // Swallowed here it would have been reported as a mailbox that would
        // not take the letter. This `catch` is for the send.
        $locale = $this->localeFor($account);

        try {
            $account->notify((new AccountRecovery($kind))->locale($locale));
        } catch (Throwable $e) {
            // ⚠️ THE CLASS, NEVER THE MESSAGE — the rule `SystemAudit`'s
            // docblock states and `destroy()` honours twelve lines away. A
            // mail-transport exception carries the SMTP host and the username
            // it authenticated with, and a log line is not a place to put
            // either.
            Log::warning('Account-recovery notice was not accepted', [
                'user' => $user,
                'kind' => $kind,
                'error' => $e::class,
            ]);
        }
    }

    /**
     * The language one of this page's letters must be written in.
     *
     * ⚠️ ONE METHOD, BECAUSE BOTH LETTERS ARE THE SAME PROMISE. The recovery
     * notice and the reset link are sent from two different verbs through two
     * different notification classes — {@see notifyRecovery()} and
     * {@see sendPasswordReset()} — and an operator pressing either one is
     * writing to the same person. A second copy of this decision is a second
     * chance for one of them to go out in the superadmin's language, which is
     * the defect the comment below was written for.
     *
     * @param User $account
     * @return string
     */
    private function localeFor(User $account): string
    {
        $user = (int) $account->id;

        // ⚠️ THROUGH `Locales`, LIKE EVERY OTHER SECURITY MAIL — see
        // `SecurityMail::addressChanged()` and `passwordChanged()`. Read raw,
        // `language_preference` is an unvalidated varchar(8) that is
        // CONCATENATED ONTO `lang/` downstream, and a person who has chosen
        // nothing fell straight to `config('app.locale')` — skipping the
        // workspace's own language, which is the answer the profile tab's blank
        // option promises. Their DEFAULT workspace, never the active one: this
        // letter is about the account, and the active one here is a workspace
        // of the SUPERADMIN's.
        //
        // ⚠️ AND IT IS THE `OverReporting` SPELLING, WHICH IS THE HALF THAT
        // ONLY THIS SECTION NEEDS. `settings` is RLS-protected and the plain
        // `Locales::forPerson()` reads it on the REQUEST connection — under the
        // acting reader's `app.tenant_ids`. The reader here is a superadmin who
        // is, in the ordinary case, a member of NONE of the target's
        // workspaces: the language row comes back as zero rows, which is
        // spelled exactly like "this workspace has chosen nothing", and the
        // letter goes out in `config('app.locale')` with nothing logged. The
        // fallback read as applied and answered the wall.
        // {@see \App\Support\Locales::forPersonOverReporting()} crosses to
        // `pgsql_reporting`, the role the rest of `/system` already reads with,
        // and only when this person has chosen no language of their own.
        return Locales::forPersonOverReporting(
            is_string($account->language_preference) ? $account->language_preference : null,
            DefaultWorkspace::for($user)
        );
    }

    /**
     * What `table.column` is called on screen.
     *
     * ⚠️ THIS LIST WAS THE ONE PLACE THE PRODUCT SHOWED SOMEBODY ITS SCHEMA.
     * `AccountFootprint` is keyed by `table.column` because the erasure proves
     * itself column by column, and the page printed those keys — so the section
     * that answers "what happens if I erase this person" answered in
     * `space_links.linked_by` and `field_values.updated_by`, in English, on an
     * Italian screen. The keys stay what they are; the LABEL is a sentence, in
     * the reader's language, per column.
     *
     * ⚠️ THE MAP IS THE LANG FILE, NOT AN ARRAY HERE — the shape
     * {@see \App\Http\Controllers\SystemAuditController} uses for its own
     * actions, with the dot folded to an underscore. A phrase for every column
     * in both purge maps is what `PurgeMapGuardTest` asserts, in all three
     * locales, so a table added tomorrow fails the build rather than reaching
     * this page unnamed.
     *
     * ⚠️ AND A MISS FALLS BACK TO THE COLUMN, NEVER TO THE KEY. `__()` returns
     * the key it could not resolve, so an unphrased column would draw
     * `app.system_user_footprint_col_x_y` — worse than the raw name it
     * replaced, and on the one screen consulted before an account is erased
     * across every workspace. The guard makes this unreachable; it is here
     * because the cost of being wrong is a superadmin reading a translation key
     * as though it were data.
     *
     * ⚠️ ASKED ONCE, AND NOT THROUGH `Lang::has()`. That method resolves the
     * line in full only to compare it with the key and throw it away, so the
     * obvious `has() ? __() : $where` walks the loaded group twice for every
     * one of eighty rows. It is also the wrong QUESTION: `has()` searches the
     * fallback locale too and answers yes for a phrase written in English
     * alone, and `__()` then draws that English on an Italian screen — which is
     * the defect this whole method exists to close, reintroduced one layer
     * down. `Lang::get()` returns the key when NOTHING resolved anywhere, in
     * any locale, which is the only case the column name is the better answer.
     *
     * @param string $where `table.column`, as `AccountFootprint` keys it.
     * @return string
     */
    private static function footprintLabel(string $where): string
    {
        $key = 'app.system_user_footprint_col_' . str_replace('.', '_', $where);
        $line = Lang::get($key);

        return is_string($line) && $line !== $key ? $line : $where;
    }

    /**
     * The `recovery` prop `person()` sends: which of the six verbs are
     * offerable right now, decided HERE and not on the screen — the same
     * house rule `verb` above states for itself.
     *
     * ⚠️ ALL BUT ONE FACT IS ALREADY ON `$account`, from the same
     * `AccountRecord::find()` the rest of the page draws from. The exception is
     * the second factor, which is asked through {@see secondFactorFootprint()}
     * — the ONE predicate the press itself uses — because a button offered on
     * facts the press does not read is a button whose answer is a refusal. That
     * docblock carries the two disagreements this closed.
     *
     * ⚠️ AND WHETHER THIS ACCOUNT IS THE LAST SUPERADMIN IS NOT ASKED HERE ANY
     * MORE. It used to be a `count(is_superadmin)` — a sequential scan over a
     * column with no index, run on every load of any superadmin's account page
     * — to hide a button whose server-side twin re-checks the same thing, now
     * atomically, at the moment of the press. The revoke is always offered
     * against a superadmin target and {@see flipSuperadmin()} answers it. That
     * is also the honest order: the count could go stale between this page and
     * the press either way, and only one of the two places can act on it.
     *
     * @param array<string, mixed> $account
     * @param bool $isMe
     * @return array{verbs: array<int, array<string, mixed>>, blockedHint: string|null}
     */
    private function recoveryVerbs(array $account, bool $isMe): array
    {
        if ($isMe) {
            return ['verbs' => [], 'blockedHint' => __('app.system_user_recovery_none')];
        }

        $name = $account['name'];
        $verbs = [];

        // ⚠️ FIRST, AND THE ONLY ONE HERE THAT IS NOT CONDITIONAL ON FINDING
        // SOMETHING TO TAKE AWAY. It destroys no proof of who the owner is, so
        // it is what a ticket should try before any of the three below it —
        // and a list that opened with "clear their second factor" was a list
        // whose safest answer was the one nobody read first.
        //
        // ⚠️ HIDDEN ON A SUSPENDED ACCOUNT, WHERE THE OTHER FIVE ARE NOT.
        // {@see sendPasswordReset()} carries the reason and refuses the press
        // as well: a link sent to somebody `is_active` locks out talks them
        // through setting a password that opens no door.
        if ($account['active']) {
            $verbs[] = [
                'key' => self::PASSWORD_RESET,
                'label' => __('app.system_user_password_reset'),
                'tone' => 'ghost',
                'title' => __('app.system_user_password_reset'),
                'body' => __('app.system_user_password_reset_body', ['email' => $account['email']]),
                'note' => __('app.system_user_password_reset_note', ['minutes' => ResetPassword::linkMinutes()]),
                'typedLabel' => null,
                'confirmLabel' => __('app.system_user_password_reset'),
                'danger' => false,
            ];
        }

        if (self::anySecondFactor($this->secondFactorFootprint((int) $account['id']))) {
            $verbs[] = [
                'key' => 'two-factor',
                'label' => __('app.system_user_2fa_clear'),
                'tone' => 'danger',
                'title' => __('app.system_user_2fa_clear'),
                'body' => __('app.system_user_2fa_clear_body', ['name' => $name]),
                'note' => __('app.system_user_2fa_clear_note'),
                // ⚠️ NULL FOR EVERY VERB BUT THE GRANT. See below.
                'typedLabel' => null,
                'confirmLabel' => __('app.system_user_2fa_clear'),
                'danger' => true,
            ];
        }

        if (count($account['signin']['passkeys']) > 0) {
            $verbs[] = [
                'key' => 'passkeys',
                'label' => __('app.system_user_passkeys_clear'),
                'tone' => 'danger',
                'title' => __('app.system_user_passkeys_clear'),
                'body' => __('app.system_user_passkeys_clear_body', ['name' => $name]),
                'note' => null,
                'typedLabel' => null,
                'confirmLabel' => __('app.system_user_passkeys_clear'),
                'danger' => true,
            ];
        }

        // ⚠️ `> 0`, NOT A BARE TRUTHY CHECK — `null` (untracked) MUST NOT
        // OFFER THIS. See `AccountRecord::signin()`: the session count is
        // `null` off the database driver, and `null > 0` is `false` in PHP,
        // which is what makes this line correct rather than merely short.
        if (is_int($account['signin']['sessions']) && $account['signin']['sessions'] > 0) {
            $verbs[] = [
                'key' => 'sessions',
                'label' => __('app.system_user_sessions_revoke'),
                'tone' => 'ghost',
                'title' => __('app.system_user_sessions_revoke'),
                'body' => __('app.system_user_sessions_revoke_body', ['name' => $name]),
                'note' => null,
                'typedLabel' => null,
                'confirmLabel' => __('app.system_user_sessions_revoke'),
                'danger' => false,
            ];
        }

        if ($account['superadmin']) {
            $verbs[] = [
                'key' => 'superadmin-revoke',
                'label' => __('app.system_user_superadmin_revoke'),
                'tone' => 'ghost',
                'title' => __('app.system_user_superadmin_revoke'),
                'body' => __('app.system_user_superadmin_revoke_body', ['name' => $name]),
                'note' => null,
                'typedLabel' => null,
                'confirmLabel' => __('app.system_user_superadmin_revoke'),
                'danger' => false,
            ];
        } else {
            $verbs[] = [
                'key' => 'superadmin-grant',
                'label' => __('app.system_user_superadmin_grant'),
                'tone' => 'danger',
                'title' => __('app.system_user_superadmin_grant'),
                'body' => __('app.system_user_superadmin_grant_body', ['name' => $name]),
                'note' => null,
                // ⚠️ THE ONE VERB ON THIS PAGE THAT ASKS FOR TYPING, and the
                // only one whose dialog draws a field at all — `null` above
                // draws none. The screen posts what was typed as `email`;
                // `flipSuperadmin()` checks it against the address read over
                // reporting and refuses on a mismatch, exactly as a deletion
                // does. A red button somebody was going to press anyway is not
                // a confirmation.
                'typedLabel' => __('app.system_user_superadmin_grant_confirm', ['email' => $account['email']]),
                'confirmLabel' => __('app.system_user_superadmin_grant'),
                'danger' => true,
            ];
        }

        // ⚠️ NULL UNLESS THE READER IS LOOKING AT THEMSELVES, which is the
        // early return above. The last-superadmin sentence used to be built
        // here off a count this method no longer takes — see the docblock.
        return ['verbs' => $verbs, 'blockedHint' => null];
    }

    /**
     * The refusal this account's verbs must answer with — ready to send — or
     * null when there is none.
     *
     * ⚠️ IT RETURNS THE REDIRECT AND NOT THE SENTENCE, AND THAT IS THE WHOLE
     * POINT OF THE SHAPE. It used to hand back a string every caller passed to
     * `answer()`, which honours the account page's `return=person` and
     * redirects to `/system/users/{id}` — a page {@see person()} answers 404
     * for when there is no such account. A 404 renders none of the flash and
     * the message ages out unread, so the one refusal that says the id is
     * wrong was the one refusal nobody could see. It answers on the LIST
     * instead, which is the same reason {@see destroy()} finishes there.
     *
     * @param Request $request
     * @param int $user
     * @param bool $destructive
     * @return RedirectResponse|null
     */
    private function refusalFor(Request $request, int $user, bool $destructive): ?RedirectResponse
    {
        // ⚠️ NOT YOURSELF. A superadmin suspending their own account is locked
        // out of the screen that would undo it, and one deleting it takes the
        // product's last administrator with them — see `piju:superadmin`, which
        // refuses to revoke the last one for the same reason.
        //
        // ⚠️ AND THIS ONE ANSWERS WHERE IT WAS PRESSED. The account exists —
        // it is the reader's own — so the page it goes back to renders.
        if ($destructive && $user === (int) Auth::id()) {
            return $this->answer($request, __('app.system_user_not_yourself'), 'error');
        }

        $exists = DB::connection(Reporting::CONNECTION)->table('users')->where('id', $user)->exists();

        return $exists ? null : $this->listed($request, __('app.system_user_unknown'), 'error');
    }

    /**
     * The address the operator typed into a danger dialog, folded for
     * comparison — empty when they typed nothing this method can compare.
     *
     * ⚠️ NOT A `(string)` CAST, FOR THE REASON `recovery()` STATES ABOUT `verb`.
     * `email[]=x` hands `input()` an array, and casting one to string is an
     * `ErrorException` — a 500 on a body that should simply have failed to
     * match. Anything that is not a string is nothing typed, which is already
     * a refusal at both call sites.
     *
     * ⚠️ AND IT IS ONE METHOD BECAUSE THE TWO USES MUST NOT DRIFT. A deletion
     * and a superadmin grant are the two acts on this page that ask for the
     * address back; a difference in how they fold it would be a difference in
     * what counts as confirmation.
     *
     * @param Request $request
     * @return string
     */
    private static function typedAddress(Request $request): string
    {
        $typed = $request->input('email');

        return is_string($typed) ? mb_strtolower(trim($typed)) : '';
    }

    /**
     * @param Request $request
     * @param string $message
     * @param string $type
     * @return RedirectResponse
     */
    private function answer(Request $request, string $message, string $type = 'success'): RedirectResponse
    {
        // ⚠️ A TOKEN, NEVER A URL. The account page posts to the same two
        // routes as the list and wants the answer back on itself, and the
        // obvious way to say so — a `next=` carrying a path — is an open
        // redirect on a page whose other button erases an account across every
        // workspace. What the body may say is WHICH OF TWO PLACES; the address
        // is built here, from the route's own id.
        if ($request->input('return') === self::RETURN_PERSON) {
            $person = (int) $request->route('user');

            if ($person > 0) {
                $this->setFlashMessage($message, $type);

                return redirect('/system/users/' . $person);
            }
        }

        return $this->listed($request, $message, $type);
    }

    /**
     * Back to the list, whatever the body asked for.
     *
     * @param Request $request
     * @param string $message
     * @param string $type
     * @return RedirectResponse
     */
    private function listed(Request $request, string $message, string $type = 'success'): RedirectResponse
    {
        $this->setFlashMessage($message, $type);

        $search = WorkspacePicker::search($request->input('q'));

        return redirect('/system/users' . ($search === '' ? '' : '?' . http_build_query(['q' => $search])));
    }
}

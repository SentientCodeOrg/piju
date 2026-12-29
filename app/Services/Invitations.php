<?php

namespace App\Services;

use App\Models\User;
use App\Services\Auth\EmailConfirmations;
use App\Services\Ordering\TextFold;
use App\Support\Demo;
use App\Support\DemoRefused;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Invitations into a workspace — the general way in.
 *
 * ⚠️ TWO CONNECTIONS, ON PURPOSE. Minting goes through the application
 * connection: the admin is a member, the row lands in their workspace by
 * the column default, and the policies apply. Accepting goes through
 * `pgsql_provisioning`: the acceptor is not a member yet, so through the
 * application role the row does not exist for them — and the membership row
 * the acceptance writes is one only that role may write anyway.
 *
 * ⚠️ NO MASTER ACCOUNT, NO MERGE. Accepting adds a `tenant_users` row to the
 * account that is signed in, and nothing else: a person is one `users` row,
 * and workspaces and sign-in identities both hang off it. Somebody who
 * holds two accounts accepts with the one they want to keep.
 */
final class Invitations
{
    public const ROLES = ['admin', 'member'];
    public const LIFETIME_DAYS = 14;
    private const CONNECTION = 'pgsql_provisioning';

    /**
     * Workspaces this instance has already moved the connection into, keyed
     * "tenant:user". {@see actIn()}.
     *
     * ⚠️ PER INSTANCE, NEVER STATIC. One instance answers one join; a static
     * would carry one person's applied context into the next request of a
     * reused worker, and into the next test.
     *
     * @var array<string, bool>
     */
    private array $acting = [];

    public function __construct(
        private readonly TenantProvisioner $tenants,
        private readonly WorkspacePreassignment $preassignment,
        private readonly EmailConfirmations $confirmations,
        private readonly TaskEventRecorder $events = new TaskEventRecorder(),
    ) {
    }

    /**
     * Mint a link for one workspace. The caller has checked the admin.
     *
     * @param array{teams?: array<int, mixed>, spaces?: array<int, mixed>}|null $preassign
     *        The teams and boards to put them on when they take it, already
     *        narrowed to what the minter may give by
     *        {@see WorkspacePreassignment::choose()}. Nothing here re-checks
     *        it, and {@see WorkspacePreassignment::apply()} re-checks all of it
     *        again at acceptance, when the answer may have changed.
     * @return string The raw token — shown once, never stored.
     */
    public function create(
        int $tenantId,
        int $byUserId,
        string $role = 'member',
        ?string $email = null,
        ?array $preassign = null
    ): string {
        // ⚠️ THE DEMO FAMILY NEITHER INVITES NOR IS INVITED: a real workspace holding it could not be reset.
        // The demo inviting is the demo's refusal; a real admin naming a reserved address is told why.
        $by = User::find($byUserId);

        if (Demo::is($by)) {
            throw new DemoRefused();
        }

        // ⚠️ NOBODY IS LET IN BY AN ACCOUNT THAT HAS NOT PROVEN ITS ADDRESS.
        // Registering asks for no proof, so an unconfirmed account may be
        // somebody else's at that address: its maker could fill a workspace
        // with their own people and links, and hand it — members and all — to
        // the owner who proves the address later ({@see \App\Services\Auth\AccountReclaim}).
        if ($by instanceof User && !$this->confirmations->proven($by)) {
            throw new InvitationRefused('invite_unconfirmed');
        }

        if (Demo::isAddress($email)) {
            throw new InvitationRefused('invite_reserved_address');
        }

        if (!in_array($role, self::ROLES, true)) {
            throw new \InvalidArgumentException("Unknown role {$role}");
        }

        if (DB::table('tenants')->where('id', $tenantId)->whereNotNull('personal_for_user_id')->exists()) {
            throw new InvitationRefused('invite_personal_workspace');
        }

        $email = $email === null ? null : TextFold::fold(trim($email));

        // ⚠️ A LINK FOR SOMEBODY ALREADY IN THE WORKSPACE IS REFUSED HERE,
        // not left for accept() to shrug at. It would be taken, `accept()`
        // would find the membership and skip `addMember()`, and the whole
        // exchange would report success while changing nothing — including the
        // ROLE, which is the thing an admin re-inviting somebody is usually
        // trying to change. The People page above has a control for that.
        //
        // ⚠️ AND A SECOND PENDING LINK FOR ONE ADDRESS IS REFUSED TOO. Both
        // stay live for fourteen days, only one can be taken, and the listing
        // shows two rows that cannot be told apart — which is the state
        // `pending()` was written to rescue somebody from, not to create.
        if ($email !== null) {
            // ⚠️ MATCHED ON `lower(email)`, NOT ON THE COLUMN. `users.email` is
            // a plain varchar under a plain btree unique index and registration
            // stores what was typed, so `Bob@Example.test` and
            // `bob@example.test` are two different rows — and an exact match
            // against the lowercased needle finds neither of them. The guard
            // would have been defeated by a capital letter, while `accept()`
            // and {@see acceptAddressedTo()} both compare case-insensitively
            // and would happily let that person take the link.
            //
            // ⚠️ AND BOTH HALVES OF THAT COMPARISON ARE {@see TextFold}, WHICH
            // IS NOT THE SAME AS BOTH BEING LOWERCASE. `mb_strtolower()` and
            // PostgreSQL's `lower()` are two case tables: U+0130 `İ` — the
            // dotted capital I of Turkish and Azerbaijani, which Laravel's
            // `email` rule accepts and registration therefore stores — folds
            // to `i` + U+0307 under mbstring and to a plain `i` here. A needle
            // folded the PHP way could never equal `lower(email)` for such an
            // address, so this guard found no member, minted the link it
            // exists to refuse, and `accept()` — comparing PHP-fold to
            // PHP-fold, and so matching — took it and changed nothing,
            // including the ROLE. `TextFold` is the fold that agrees with
            // `lower()`, swept codepoint by codepoint against the live cluster
            // by {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}.
            $invitee = User::whereRaw(TextFold::sql('email') . ' = ?', [$email])->first();

            if ($invitee !== null && $this->tenants->isMember($tenantId, (int) $invitee->id)) {
                throw new InvitationRefused('invite_already_member');
            }

            // ⚠️ ON `pgsql_provisioning`, LIKE EVERY OTHER READ OF THIS TABLE
            // THAT IS NOT ABOUT THE READER'S OWN WORKSPACES. Through the
            // application role this SELECT is narrowed by the policy to the
            // caller's `app.tenant_ids` — which happens to contain $tenantId
            // for the admin minting from the People page, and would not for a
            // console command or any future path acting outside its own
            // memberships. The guard would then find nothing and mint the
            // second live link it exists to refuse: failing OPEN.
            $standing = DB::connection(self::CONNECTION)->table('invitations')
                ->where('tenant_id', $tenantId)
                ->where('email', $email)
                ->whereNull('accepted_at')
                ->where('expires_at', '>', Carbon::now())
                ->exists();

            if ($standing) {
                throw new InvitationRefused('invite_already_pending');
            }
        }

        TenantContext::actIn($tenantId);

        $token = Str::random(40);

        DB::table('invitations')->insert([
            'tenant_id' => $tenantId,
            'token_hash' => self::hash($token),
            'role' => $role,
            'email' => $email,
            // ⚠️ NULL RATHER THAN AN EMPTY PLAN, so "nothing was chosen" and
            // "the two boxes were ticked and both dropped" read the same on
            // the listing — which they are, by the time this row is written.
            'preassign' => self::planColumn($preassign),
            'created_by' => $byUserId,
            'expires_at' => Carbon::now()->addDays(self::LIFETIME_DAYS),
            'created_at' => Carbon::now(),
        ]);

        return $token;
    }

    /**
     * What a link is for, before anybody accepts it.
     *
     * ⚠️ THE MINTER AND THE PLAN COME BACK TOO, AND NEITHER IS FOR THE SCREEN.
     * {@see accept()} applies the plan under the minter's authority — the
     * person who chose it — so both travel with the row rather than being read
     * a second time by the caller. The join page draws neither: the boards a
     * company owns are not something a link ought to name to somebody who has
     * not taken it yet.
     *
     * @return array{tenant_id: int, tenant_name: string, role: string, email: string|null, expired: bool, accepted: bool, created_by: int, preassign: array<string, mixed>|null}|null
     */
    public function preview(string $token): ?array
    {
        $row = DB::connection(self::CONNECTION)->table('invitations as i')
            ->join('tenants as t', 't.id', '=', 'i.tenant_id')
            ->where('i.token_hash', self::hash($token))
            ->first([
                'i.tenant_id', 't.name', 'i.role', 'i.email', 'i.expires_at',
                'i.accepted_at', 'i.created_by', 'i.preassign',
            ]);

        if ($row === null) {
            return null;
        }

        return [
            'tenant_id' => (int) $row->tenant_id,
            'tenant_name' => (string) $row->name,
            'role' => (string) $row->role,
            'email' => $row->email === null ? null : (string) $row->email,
            'expired' => Carbon::parse($row->expires_at)->isPast(),
            'accepted' => $row->accepted_at !== null,
            // ⚠️ NULL WHEN THE MINTER HAS BEEN ERASED. The column went nullable
            // for exactly that — see the migration that did it — and a plan
            // with nobody's authority behind it is applied by nobody.
            'created_by' => (int) ($row->created_by ?? 0),
            'preassign' => self::planFrom($row->preassign ?? null),
        ];
    }

    /**
     * ⚠️ A LINK OUTLIVES ITS MINTER'S ACCOUNT ONLY IF NOTHING WITHDREW IT. A
     * product-wide suspension withdraws them, but the authority is checked once,
     * at mint time, so a deactivated minter's link is refused here as well.
     * 0 is a minter who was erased: nothing to ask.
     *
     * @throws InvitationRefused
     */
    private function refuseIfMinterInactive(int $minterId): void
    {
        if ($minterId > 0 && DB::connection(self::CONNECTION)->table('users')
                ->where('id', $minterId)->where('is_active', false)->exists()) {
            throw new InvitationRefused('invitation_unknown');
        }
    }

    /**
     * Accept a link as the signed-in person.
     *
     * @return int The workspace joined.
     * @throws InvitationRefused
     */
    public function accept(string $token, User $user): int
    {
        if (Demo::is($user)) {
            throw new DemoRefused();
        }

        $preview = $this->preview($token);

        if ($preview === null) {
            throw new InvitationRefused('invitation_unknown');
        }

        // ⚠️ THE ADDRESS CHECK COMES BEFORE USED AND EXPIRED, so an account the
        // invitation was not written for learns nothing about its state.
        if ($preview['email'] !== null && TextFold::fold((string) $user->email) !== TextFold::fold($preview['email'])) {
            throw new InvitationRefused('invitation_other_address');
        }

        if ($preview['accepted']) {
            throw new InvitationRefused('invitation_used');
        }

        if ($preview['expired']) {
            throw new InvitationRefused('invitation_expired');
        }

        // ⚠️ TAKING A BOUND INVITATION PROVES NOTHING ANY MORE. It used to
        // call `markProven()` — the token arrived in mail at that address —
        // but the minter is shown the same link in the copy box, so somebody
        // with a second, proven account could invite an address they had
        // registered without owning it, take the link as that account and
        // have it proven, skipping {@see \App\Services\Auth\AccountReclaim}
        // for the real owner. An address is proven by its own confirmation
        // link, pressed from its own session, and nothing else.

        $this->refuseIfMinterInactive($preview['created_by']);

        $tenantId = $preview['tenant_id'];

        // ⚠️ WHETHER ANYBODY ACTUALLY CAME IN, which is not the same question
        // as whether the link was taken. A member who opens a link for a
        // workspace they are already in reaches this line, the membership row
        // is left alone, and there is no join to record — see
        // {@see recordTheJoin()}.
        $joined = !$this->tenants->isMember($tenantId, (int) $user->id);

        if ($joined) {
            $this->tenants->addMember($tenantId, (int) $user->id, $preview['role']);
        }

        DB::connection(self::CONNECTION)->table('invitations')
            ->where('token_hash', self::hash($token))
            ->update(['accepted_by' => (int) $user->id, 'accepted_at' => Carbon::now()]);

        if ($joined) {
            $this->recordTheJoin($tenantId, $user, $preview['role'], $preview['email']);
        }

        $this->putThemOnTheirTeamsAndBoards($tenantId, $user, $preview);

        return $tenantId;
    }

    /**
     * Tell the workspace's admins that somebody walked in.
     *
     * ⚠️ AN ACTIVITY ROW AND NOT A NOTIFICATION, because the workspace has no
     * board this news belongs to: `alerts.space_id` is NOT NULL and every row
     * in it is about one board's work. The record already carries the acts
     * that have no task in them — a board made, keys handed out — and this is
     * the same kind of fact one floor up. Only the people who RUN the
     * workspace are served it: {@see \App\Services\TaskActivityFeed::readable()}
     * is where that is enforced, and the rail's count reads the same predicate,
     * so the badge lights for exactly the people the page will show it to.
     *
     * ⚠️ THE CONTEXT IS APPLIED FIRST, AND NOTHING WORKS WITHOUT IT — the
     * argument {@see putThemOnTheirTeamsAndBoards()} makes at greater length.
     * This request arrived as somebody who was in none of this workspace, so
     * until the membership row is read back the INSERT policy refuses the row
     * and the tenancy default has no workspace to write into.
     *
     * ⚠️ AND IT IS THE ONE PLACE THAT DECIDES WHICH DOOR IT WAS. A link with
     * no address on it is one whoever holds it may take; a bound one arrived
     * in mail at the address it names. Both are joins, and an admin reading
     * the record is entitled to know which of the two happened.
     *
     * @param int $tenantId
     * @param User $user Who joined.
     * @param string $role The role the link carried.
     * @param string|null $email The address it was bound to, or null for an open link.
     * @return void
     */
    private function recordTheJoin(int $tenantId, User $user, string $role, ?string $email): void
    {
        if (!$this->actIn($tenantId, $user)) {
            return;
        }

        // ⚠️ FAILING TO RECORD MUST NEVER FAIL THE JOIN, which is
        // {@see \App\Services\TaskNotifier::record()}'s rule and is stronger
        // here than it is there. By the time this line runs the membership row
        // is written and the invitation is SPENT — a throw would answer a join
        // that really happened with a 500 the reader cannot retry, because the
        // link will not be taken twice, and would skip
        // {@see putThemOnTheirTeamsAndBoards()} below, costing them the teams
        // and boards the invitation promised as well.
        //
        // ⚠️ AND NOTHING HERE RUNS INSIDE A TRANSACTION, which is what makes
        // catching safe: `App\Support\Notifier` documents the case where it
        // is not — a failed statement aborts the whole PostgreSQL transaction
        // (25P02), so a swallowed error there kills the NEXT statement
        // somewhere else entirely. Neither accept() nor acceptAddressedTo()
        // opens one.
        try {
            $this->events->memberJoined(
                (int) $user->id,
                $role,
                $email === null ? 'link' : 'invitation'
            );
        } catch (Throwable $e) {
            Log::warning('Invitations: could not record a join', [
                'tenant_id' => $tenantId,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Act in the workspace this person has just joined, once per join.
     *
     * ⚠️ THE LIST IS CHECKED BEFORE THE CONTEXT IS APPLIED, because `apply()`
     * THROWS for an active workspace that is not in it — the case being a
     * SUSPENDED membership, which `membershipsFor()` drops on purpose.
     *
     * ⚠️ AND THE ANSWER IS MEMOISED BECAUSE TWO CALLERS ASK IT IN A ROW.
     * {@see recordTheJoin()} and {@see putThemOnTheirTeamsAndBoards()} both
     * need the same workspace active for the same person, one immediately
     * after the other, and each used to pay for its own `pgsql_reporting`
     * query and its own pair of `set_config` round trips. Nothing between the
     * two calls can change either answer: the only thing that runs there is an
     * INSERT into `activity`.
     *
     * @param int $tenantId
     * @param User $user
     * @return bool False when the workspace is not theirs to act in.
     */
    private function actIn(int $tenantId, User $user): bool
    {
        $key = $tenantId . ':' . (int) $user->id;

        if (array_key_exists($key, $this->acting)) {
            return $this->acting[$key];
        }

        $memberships = TenantContext::membershipsFor((int) $user->id);

        if (!in_array($tenantId, $memberships, true)) {
            return $this->acting[$key] = false;
        }

        TenantContext::apply($memberships, $tenantId);

        return $this->acting[$key] = true;
    }

    /**
     * The teams and boards the link promised, applied now there is somebody.
     *
     * ⚠️ THE CONTEXT IS RE-APPLIED FIRST, AND NOTHING WORKS WITHOUT IT. This
     * request arrived as somebody who was not in this workspace, so
     * `app.tenant_ids` does not name it: every read below would come back
     * empty and every write would be refused — and {@see TenantContext::actIn()}
     * would not even try, because it declines a workspace outside the list
     * rather than forging one. The membership row exists by the time this
     * runs, so re-reading the list is what makes it true.
     *
     * ⚠️ AND IT IS THE MINTER'S AUTHORITY, NOT THE JOINER'S. The person taking
     * the link owns nothing here; the admin who chose the teams and boards is
     * who those grants belong to, and {@see WorkspacePreassignment::apply()}
     * asks the ordinary services whether that is still true. Nothing is forced.
     *
     * @param int $tenantId
     * @param User $user
     * @param array{created_by?: int, preassign?: array<string, mixed>|null} $row
     * @return void
     */
    private function putThemOnTheirTeamsAndBoards(int $tenantId, User $user, array $row): void
    {
        $plan = $row['preassign'] ?? null;
        $minter = (int) ($row['created_by'] ?? 0);

        if ($plan === null || $minter === 0) {
            return;
        }

        // ⚠️ THE LIST IS CHECKED BEFORE IT IS APPLIED, because `apply()` THROWS
        // for an active workspace that is not in it. A SUSPENDED member taking
        // an unbound link is exactly that case — `accept()` finds the
        // membership row and writes nothing, while `membershipsFor()` drops a
        // suspended workspace on purpose — and the throw would answer a join
        // with a 500 after the invitation had already been marked spent.
        // Nothing to grant somebody the database refuses everything to anyway.
        // {@see actIn()} is both halves, and answers the second caller for
        // free.
        if (!$this->actIn($tenantId, $user)) {
            return;
        }

        $this->preassignment->apply($tenantId, (int) $user->id, $plan, $minter);
    }

    /**
     * The live invitations addressed to one person, by their address.
     *
     * ⚠️ THE LINK IS SHOWN ONCE AND THIS IS THE ONLY WAY BACK TO IT. A guest
     * who opens `/join/{token}` is told to sign in, the token is put in their
     * session, and sign-in spends it on one redirect — miss that moment and
     * nothing in the product says an invitation exists. The token cannot be
     * recovered: only its hash is stored, which is the point of storing a hash.
     * So the way back is not the link, it is this.
     *
     * ⚠️ ONLY THE ONES BOUND TO AN ADDRESS, and never the unbound ones. An
     * invitation with no `email` is a way in for WHOEVER HOLDS THE LINK — the
     * token is the whole of its security — so listing it to somebody who does
     * not hold it would hand out the workspace. One bound to an address
     * already refuses every other address in {@see accept()}; showing it to the
     * person it names gives away nothing the link did not.
     *
     * ⚠️ ON `pgsql_provisioning`, LIKE EVERYTHING THE ACCEPTOR TOUCHES. They are
     * not a member yet, so through the application role these rows do not
     * exist — which is the same reason accept() uses that connection.
     *
     * @param string $email
     * @return array<int, array{id: int, tenant_id: int, tenant_name: string, role: string, expires_at: Carbon}>
     */
    public function awaiting(string $email): array
    {
        $email = TextFold::fold(trim($email));

        if ($email === '') {
            return [];
        }

        return DB::connection(self::CONNECTION)->table('invitations as i')
            ->join('tenants as t', 't.id', '=', 'i.tenant_id')
            ->where('i.email', $email)
            ->whereNull('i.accepted_at')
            ->where('i.expires_at', '>', Carbon::now())
            ->orderByDesc('i.created_at')
            ->get(['i.id', 'i.tenant_id', 't.name', 'i.role', 'i.expires_at'])
            ->map(static fn (object $row): array => [
                'id' => (int) $row->id,
                'tenant_id' => (int) $row->tenant_id,
                'tenant_name' => (string) $row->name,
                'role' => (string) $row->role,
                'expires_at' => Carbon::parse($row->expires_at),
            ])
            ->all();
    }

    /**
     * Take an invitation that names this person's address, without the link.
     *
     * ⚠️ THE ADDRESS IS NOT ON ITS OWN A CREDENTIAL IN THIS PRODUCT, and an
     * earlier version of this method assumed it was. The argument was that a
     * bound invitation already refuses every other address in {@see accept()},
     * so the token kept nobody out — true only if the address is PROVEN. When
     * this was written registration enforced `unique:users,email` and nothing
     * else, so an invitation minted for an address with no account yet — the
     * commonest shape there is — could be taken by whoever registered that
     * address first, having never held the link. One gate where there had
     * been two.
     *
     * ⚠️ `email_verified_at` NOW IS PROOF, WHICH MAKES THIS GATE STRONGER, NOT
     * WEAKER. {@see \App\Services\Auth\EmailConfirmations} is the one place
     * that writes it, and every path that does — a clicked confirmation link,
     * a provider that verified the address before this product ever saw it, a
     * bound invitation accepted through {@see accept()} — means the account
     * really does receive mail at that address, which is the one fact this
     * whole method exists to require. It does NOT reopen the hole the token
     * check was written to close: simply registering an address nobody holds
     * leaves it unconfirmed, so the danger case above still has no way to set
     * this column for free. Reading it here just means a second genuine proof
     * — "you already showed you hold this mailbox" — stands beside the held
     * token instead of only ever finding it null.
     *
     * ⚠️ SO IT ASKS FOR THE LINK, OR FOR A PROVEN ADDRESS. `$heldToken` is
     * what this session put away when the invitation was opened as a guest —
     * {@see \App\Support\JoinIntent}, which keeps it now rather than spending
     * it on one redirect. That is the person this method was written for: they
     * DID hold the link, and only the one-shot session value was lost. Somebody
     * who never held one, and never proved the address any other way, is told
     * to open it, which is the honest answer.
     *
     * @param int $id
     * @param User $user
     * @param string|null $heldToken The token this session is still holding.
     * @return int The workspace joined.
     * @throws InvitationRefused
     */
    public function acceptAddressedTo(int $id, User $user, ?string $heldToken = null): int
    {
        if (Demo::is($user)) {
            throw new DemoRefused();
        }

        $email = TextFold::fold(trim((string) $user->email));

        $row = DB::connection(self::CONNECTION)->table('invitations')
            ->where('id', $id)
            ->first([
                'id', 'tenant_id', 'role', 'email', 'token_hash', 'expires_at',
                'accepted_at', 'created_by', 'preassign',
            ]);

        // ⚠️ ONE REFUSAL FOR "NOT YOURS" AND "NOT THERE", because they are the
        // same sentence to somebody who may not know which. An id is a small
        // integer: answering "that one exists but is not for you" would let
        // anybody count the invitations this product has ever minted.
        if ($row === null || $row->email === null || TextFold::fold((string) $row->email) !== $email) {
            throw new InvitationRefused('invitation_unknown');
        }

        if ($row->accepted_at !== null) {
            throw new InvitationRefused('invitation_used');
        }

        if (Carbon::parse($row->expires_at)->isPast()) {
            throw new InvitationRefused('invitation_expired');
        }

        // ⚠️ THE SECOND GATE, AND THE HASH IS WHAT MAKES IT CHEAP. The held
        // token is compared against the row's stored hash rather than looked up
        // — a token for a DIFFERENT invitation is not a key to this one.
        $proven = $user->email_verified_at !== null
            || ($heldToken !== null
                && self::looksLikeToken($heldToken)
                && hash_equals((string) $row->token_hash, self::hash($heldToken)));

        if (!$proven) {
            throw new InvitationRefused('invitation_link_needed');
        }

        $this->refuseIfMinterInactive((int) ($row->created_by ?? 0));

        $tenantId = (int) $row->tenant_id;

        $joined = !$this->tenants->isMember($tenantId, (int) $user->id);

        if ($joined) {
            $this->tenants->addMember($tenantId, (int) $user->id, (string) $row->role);
        }

        DB::connection(self::CONNECTION)->table('invitations')
            ->where('id', $id)
            ->update(['accepted_by' => (int) $user->id, 'accepted_at' => Carbon::now()]);

        if ($joined) {
            // Bound by definition — this whole method refuses a link that
            // names nobody — so the door is always the invitation.
            $this->recordTheJoin($tenantId, $user, (string) $row->role, (string) $row->email);
        }

        $this->putThemOnTheirTeamsAndBoards($tenantId, $user, [
            'created_by' => (int) ($row->created_by ?? 0),
            'preassign' => self::planFrom($row->preassign ?? null),
        ]);

        return $tenantId;
    }

    /**
     * Whether this person may invite into this workspace.
     *
     * ⚠️ IT DELEGATES, AND IT USED TO BE A SECOND IMPLEMENTATION. This read the
     * same column with its own query on `pgsql_provisioning` — inheriting
     * self::CONNECTION, which this class's own docblock reserves for ACCEPTING
     * — while the profile page that draws the Invite control asked a third way
     * again. Three readers of one fact, agreeing by luck: the next change to
     * the role model would have found {@see TenantRole} by name and missed
     * both of the others, leaving a button that is drawn and a POST that
     * refuses it.
     *
     * ⚠️ THE APPLICATION CONNECTION IS THE RIGHT ONE HERE, and is what the
     * class docblock already says minting uses. Row-level security cannot
     * change this answer: anybody who is an admin of $tenantId is a member of
     * it, so the row is in their `app.tenant_ids` and the SELECT policy passes
     * it through. Somebody who is not a member gets false either way.
     */
    public function isAdminOf(int $tenantId, int $userId): bool
    {
        return TenantRole::isAdminOf($tenantId, $userId);
    }

    /**
     * The links minted for one workspace that nobody has taken yet.
     *
     * ⚠️ THE ADMIN HAD NO WAY TO SEE THIS, and the token being hashed is what
     * made that expensive. A link is shown ONCE, so somebody who closes the tab
     * has no way to know whether they ever minted it, whether it was for the
     * right address, or whether it has already been taken — and the only safe
     * guess is to mint another, which leaves both live. This is the list, and
     * {@see revoke()} is how one of them is put out.
     *
     * ⚠️ NO TOKEN AND NO HASH LEAVES THIS METHOD. There is nothing here that
     * could be turned back into a link; that is the whole point of storing the
     * hash, and a listing that undid it would be worse than no listing.
     *
     * ⚠️ ON THE APPLICATION CONNECTION, unlike everything the ACCEPTOR touches.
     * The reader is an admin of $tenantId, so they are a member, so the row is
     * in their `app.tenant_ids` and the SELECT policy passes it — the same
     * reasoning {@see isAdminOf()} gives. The tenant is still named in the
     * query, because a read about one known workspace says which.
     *
     * @param int $tenantId
     * @return array<int, array{id: int, role: string, email: string|null, expires_at: \Illuminate\Support\Carbon, preassign: array<string, mixed>|null}>
     */
    public function pending(int $tenantId): array
    {
        if ($tenantId === 0) {
            return [];
        }

        return DB::table('invitations')
            ->where('tenant_id', $tenantId)
            ->whereNull('accepted_at')
            ->where('expires_at', '>', Carbon::now())
            ->orderByDesc('created_at')
            ->get(['id', 'role', 'email', 'expires_at', 'preassign'])
            ->map(static fn (object $row): array => [
                'id' => (int) $row->id,
                'role' => (string) $row->role,
                'email' => $row->email === null ? null : (string) $row->email,
                'expires_at' => Carbon::parse($row->expires_at),
                // What the link will put them on when it is taken. Named on
                // the listing, because a link that quietly carries board
                // access is a link an admin cannot review.
                'preassign' => self::planFrom($row->preassign ?? null),
            ])
            ->all();
    }

    /**
     * What a signed-in person may be offered without holding a link.
     *
     * ⚠️ NOTHING UNTIL THE ADDRESS IS PROVEN. The same gate
     * {@see acceptAddressedTo()} applies without a held token: an account
     * registered with somebody else's address must not read their invitations.
     *
     * @return array<int, array{id: int, tenant_id: int, tenant_name: string, role: string, expires_at: Carbon}>
     */
    public function awaitingFor(User $user): array
    {
        return $user->email_verified_at === null ? [] : $this->awaiting((string) $user->email);
    }

    /**
     * Say no to one addressed to you: the row is deleted, so it leaves the
     * admin's pending list.
     *
     * ⚠️ ONE REFUSAL FOR "NOT YOURS", "NOT THERE" AND "ADDRESS NOT PROVEN", as
     * in {@see acceptAddressedTo()}: an id is a small integer. The proven gate
     * is here too, or an unproven squatter could drop the real owner's offer.
     *
     * @throws InvitationRefused
     */
    public function declineAddressedTo(int $id, User $user): void
    {
        $email = TextFold::fold(trim((string) $user->email));

        $gone = $user->email_verified_at !== null && $email !== '' && DB::connection(self::CONNECTION)
            ->table('invitations')
            ->where('id', $id)
            ->where('email', $email)
            ->whereNull('accepted_at')
            ->delete() > 0;

        if (!$gone) {
            throw new InvitationRefused('invitation_unknown');
        }
    }

    /**
     * Put out a link that has not been taken.
     *
     * ⚠️ A DELETE, NOT AN `accepted_at` OF CONVENIENCE. Marking it accepted
     * would make it indistinguishable from a link somebody actually used, in
     * the one table that records who joined how — and {@see accept()} reads
     * `accepted_at` to say "this link has already been used", which is a
     * different sentence from "this link was withdrawn".
     *
     * ⚠️ AND IT IS THE APPLICATION CONNECTION AGAIN. `pgsql_provisioning` is
     * granted `SELECT, UPDATE` on this table and deliberately not DELETE; the
     * admin doing this is a member, so the policies answer for them.
     *
     * @param int $tenantId The workspace it must belong to.
     * @param int $id
     * @return bool False when it is not this workspace's, or already gone.
     */
    public function revoke(int $tenantId, int $id): bool
    {
        TenantContext::actIn($tenantId);

        return DB::table('invitations')
            ->where('tenant_id', $tenantId)
            ->where('id', $id)
            ->whereNull('accepted_at')
            ->delete() > 0;
    }

    public static function looksLikeToken(string $token): bool
    {
        return preg_match('/^[A-Za-z0-9]{40}$/', $token) === 1;
    }

    /**
     * The `preassign` column's value for a plan, or null for no plan at all.
     *
     * @param array{teams?: array<int, mixed>, spaces?: array<int, mixed>}|null $plan
     * @return string|null
     */
    private static function planColumn(?array $plan): ?string
    {
        if ($plan === null || (($plan['teams'] ?? []) === [] && ($plan['spaces'] ?? []) === [])) {
            return null;
        }

        return (string) json_encode([
            'teams' => array_values(array_map('intval', (array) ($plan['teams'] ?? []))),
            'spaces' => array_values((array) ($plan['spaces'] ?? [])),
        ]);
    }

    /**
     * The plan a row holds.
     *
     * ⚠️ POSTGRES HANDS `jsonb` BACK AS A STRING through PDO, so this is a
     * decode and not a cast. Anything that does not decode to an array is
     * nothing: a plan is applied by re-resolving every id in it, and a half
     * value would be re-resolved to nothing anyway.
     *
     * @param mixed $value
     * @return array<string, mixed>|null
     */
    private static function planFrom(mixed $value): ?array
    {
        if ($value === null || $value === '') {
            return null;
        }

        if (is_array($value)) {
            return $value;
        }

        $plan = json_decode((string) $value, true);

        return is_array($plan) ? $plan : null;
    }

    private static function hash(string $token): string
    {
        return hash('sha256', $token);
    }
}

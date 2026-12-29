<?php

namespace App\Services;

use App\Models\PublishedSpace;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;

/**
 * Publishing one board to the web, read-only, and resolving the address again
 * for somebody who has no account.
 *
 * Two halves, and they run under opposite conditions. {@see publish()} and its
 * neighbours run inside a request from a signed-in owner, with a workspace on
 * the connection and every policy in force. {@see resolve()} runs for a
 * STRANGER: no session, so `SetTenantContext` has applied an empty membership
 * list, so every protected table answers "no rows" — and the row this class
 * reads first is the one that says whose memberships to apply instead.
 *
 * ⚠️ THE TOKEN AUTHENTICATES AS THE PUBLISHER, AND THAT IS THE WHOLE DESIGN.
 * It is {@see \App\Services\TaskCalendarFeedService::resolve()}'s shape, one
 * screen further on: the memberships come out of `tenant_users` for
 * `published_spaces.user_id` — never out of the URL, which carries nothing but
 * the token — and every task is then read through `Task::visibleTo()` as that
 * person. A visitor therefore sees exactly what the publisher can see on that
 * board and not one row more, and the moment the publisher loses the board,
 * the workspace or the account, the address stops answering.
 *
 * ⚠️ ONE ANSWER FOR EVERY REFUSAL — null. No such token, a board since
 * archived, a publisher removed from the workspace, a space in the bin: a
 * distinct status for any of them tells whoever holds a dead address WHY it
 * died, which is the one thing they should not learn from here. The controller
 * turns the null into one 404.
 *
 * ⚠️ NOTHING HERE WRITES TASK DATA. The single write on the public path is
 * `last_viewed_at`, which is a fact about the fetch itself and cannot be aimed
 * at anything.
 *
 * @package App\Services
 */
class SpacePublication
{
    /**
     * How long a fetch waits before writing `last_viewed_at` again.
     *
     * A public board can be embedded in a wallboard that reloads every
     * minute — the same argument the feed makes for its own throttle. The
     * column answers "has anybody looked at this lately", which an hour's
     * resolution answers as well as a second's.
     */
    private const TOUCH_EVERY_SECONDS = 3600;

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    // ---------------------------------------------------------------- reading

    /**
     * The publication on a board, for somebody who may manage that board.
     *
     * ⚠️ THE CALLER'S RIGHT IS CHECKED, not just the board's visibility. Who
     * may see that a board is public — and read its address back out — is the
     * same question as who may publish it, because the address is a
     * credential. An editor arranges the board; the owner decides who the
     * board is for.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return PublishedSpace|null
     * @throws TaskAccessDenied
     */
    public function forSpace(int $spaceId, int $adminId): ?PublishedSpace
    {
        $this->assertMayPublish($spaceId, $adminId);

        return $this->row($spaceId);
    }

    /**
     * The row, with no question asked about who is looking.
     *
     * Private on purpose: every public entry point above it asks first.
     *
     * @param int $spaceId
     * @return PublishedSpace|null
     */
    private function row(int $spaceId): ?PublishedSpace
    {
        // ⚠️ NEVER THROWS. This read is on the path of the board's SETTINGS
        // PANEL, so a table that does not exist yet — the window between a
        // deploy's checkout and its migrate, or a migrate that failed — took
        // the whole panel and the standalone settings page down with it. The
        // reads degrade silently and the writes say so, which is the rule
        // SavedViewController::tableNotReady() states; {@see publish()} is
        // where the other half of it lives.
        try {
            /** @var PublishedSpace|null $row */
            $row = PublishedSpace::query()->where('space_id', $spaceId)->first();
        } catch (\Throwable $e) {
            report($e);

            return null;
        }

        return $row;
    }

    // ---------------------------------------------------------------- writing

    /**
     * Publish a board, or edit the publication it already has.
     *
     * ⚠️ ONE METHOD FOR BOTH, because the row is unique per board and the
     * screen that drives it has one Save. Minting and editing differ in
     * exactly one thing — whether a token is generated — and splitting them
     * would put the settings vocabulary in two places for the same form.
     *
     * ⚠️ THE ADDRESS SURVIVES AN EDIT. Changing the screen or the passphrase
     * must not silently invalidate a link somebody has already sent out;
     * {@see regenerate()} is the deliberate way to do that, and it is a
     * separate button that says what it costs.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param array{view?: mixed, title?: mixed, show_assignees?: mixed, show_completed?: mixed, passphrase?: mixed, clear_passphrase?: mixed} $options
     * @return PublishedSpace
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function publish(int $spaceId, int $adminId, array $options): PublishedSpace
    {
        $space = $this->assertMayPublish($spaceId, $adminId);

        $row = $this->row($spaceId);

        $attributes = [
            'space_id' => $spaceId,
            // ⚠️ REWRITTEN ON EVERY SAVE, and that is not bookkeeping. The
            // publication is rendered AS this person, so the owner editing a
            // board somebody else published takes over answering for it —
            // which is what stops a link outliving the reader it was minted
            // by while another owner still wants it up.
            'user_id' => $adminId,
            'view' => $this->view($options['view'] ?? null, $spaceId),
            'title' => $this->title($options['title'] ?? null),
            'show_assignees' => (bool) ($options['show_assignees'] ?? false),
            'show_completed' => (bool) ($options['show_completed'] ?? false),
        ];

        // ⚠️ THREE STATES, NOT TWO: set one, clear the one there is, or leave
        // it exactly as it was. A form that posts an empty box on every save
        // would take the lock off a board every time somebody changed its
        // title — so an absent passphrase means "unchanged", and taking it off
        // is a thing the reader has to ask for by name.
        if (($options['clear_passphrase'] ?? false) === true) {
            $attributes['passphrase_hash'] = null;
        } elseif (is_string($options['passphrase'] ?? null) && $options['passphrase'] !== '') {
            $attributes['passphrase_hash'] = Hash::make($this->passphrase($options['passphrase']));
        }

        if ($row === null) {
            $attributes['token'] = self::mintToken();

            /** @var PublishedSpace $row */
            $row = PublishedSpace::create($attributes);

            return $row;
        }

        $row->fill($attributes);
        $row->save();

        return $row;
    }

    /**
     * Issue a new address for a board that already has one, killing the old.
     *
     * The answer to "I pasted it in the wrong channel". Deleting and
     * re-publishing would work and would also lose the screen, the title and
     * the passphrase — so this changes the one thing that leaked.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return PublishedSpace
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function regenerate(int $spaceId, int $adminId): PublishedSpace
    {
        $this->assertMayPublish($spaceId, $adminId);

        $row = $this->row($spaceId);

        if ($row === null) {
            throw new TaskRuleViolation(__('app.publish_not_published'));
        }

        $row->token = self::mintToken();
        $row->save();

        return $row;
    }

    /**
     * Take a board off the web.
     *
     * ⚠️ A DELETE, NOT A FLAG. A revoked publication that kept its row would
     * keep its token, and "is this board public" would have two answers
     * depending on which column you read. The address is gone; publishing
     * again mints a new one, which is the honest thing for the reader to
     * expect after taking something down.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return void
     * @throws TaskAccessDenied
     */
    public function revoke(int $spaceId, int $adminId): void
    {
        $this->assertMayPublish($spaceId, $adminId);

        PublishedSpace::query()->where('space_id', $spaceId)->delete();
    }

    // ----------------------------------------------------------- the open path

    /**
     * The publication one address names, or null.
     *
     * ⚠️ READ THE HEADER BEFORE CHANGING ANY LINE OF THIS. The request has no
     * session, so it has no workspace, and every check below reads one. The
     * order is: shape, row, CONTEXT, then every access question — because
     * asking any of them before the context is applied answers "no" for
     * everybody, indistinguishably from a revoked token.
     *
     * @param string $token
     * @return PublishedSpace|null
     */
    public function resolve(string $token): ?PublishedSpace
    {
        if (!preg_match('/^[a-f0-9]{' . PublishedSpace::TOKEN_LENGTH . '}$/', $token)) {
            return null;
        }

        // ⚠️ THE READ DEGRADES, IT DOES NOT THROW — the rule
        // {@see \App\Services\ViewState} and {@see TaskSavedViewService}
        // follow for every young table. A deploy is a checkout and THEN a
        // migration, and for the seconds or minutes between them this table
        // does not exist: a 404 on a published board is the right answer there,
        // and a 500 on an unauthenticated page is never one.
        try {
            /** @var PublishedSpace|null $row */
            $row = PublishedSpace::query()->where('token', $token)->first();
        } catch (\Throwable $e) {
            error_log('published board: lookup failed: ' . $e->getMessage());

            return null;
        }

        if ($row === null) {
            return null;
        }

        // ⚠️ `published_spaces` IS READ FIRST, BEFORE ANY OF IT, and that is
        // what makes the publisher knowable here: the table is Category D in
        // Rls::UNPROTECTED — the person's own, pointing into a workspace — so
        // this row is visible with no context at all. Everything after this
        // line is not.
        TenantContext::apply(TenantContext::membershipsFor((int) $row->user_id));

        if (!$this->access->canViewApp((int) $row->user_id)) {
            return null;
        }

        if (!$this->access->canView((int) $row->space_id, (int) $row->user_id)) {
            return null;
        }

        // ⚠️ THE BOARD ITSELF, RE-READ ON EVERY FETCH. Archiving a board is how
        // a team says "we have stopped working on this", and a public page that
        // went on serving it would publish a decision the product elsewhere
        // treats as final. The bin is the same answer for a stronger reason.
        $space = Space::query()->find((int) $row->space_id);

        if ($space === null || $space->archived_at !== null || $space->deleted_at !== null) {
            return null;
        }

        // ⚠️ AND A SCREEN THIS PRODUCT NO LONGER DRAWS IS A DEAD ADDRESS, not a
        // 500 in a template. Rows outlive constants.
        if (!PublishedSpace::isKnownView($row->view)) {
            return null;
        }

        // ⚠️ ASKED AGAIN HERE, NOT ONLY AT PUBLISH TIME. Turning the Timeline
        // tab off is how a board's owner says "this screen is not how we read
        // this board"; a publication minted before that decision would go on
        // serving it to strangers for ever, and the one screen nobody inside
        // the workspace can open is the one nobody would notice was wrong.
        if (!SpaceTabs::allows(app(SpaceTabs::class)->forSpace((int) $row->space_id), (string) $row->view)) {
            return null;
        }

        $row->setRelation('space', $space);

        return $row;
    }

    /**
     * Whether a typed passphrase opens this publication.
     *
     * ⚠️ `Hash::check()` AND NOTHING CLEVERER. It is constant-time against the
     * digest, and the throttle that makes guessing expensive belongs on the
     * route, not in here — a service that counted attempts would be counting
     * them per process.
     *
     * @param PublishedSpace $published
     * @param string $passphrase
     * @return bool
     */
    public function unlocks(PublishedSpace $published, string $passphrase): bool
    {
        if (!$published->isLocked()) {
            return true;
        }

        return Hash::check($passphrase, (string) $published->passphrase_hash);
    }

    /**
     * Record that somebody opened it, at most once an hour.
     *
     * ⚠️ NEVER THROWS, AND NEVER BLOCKS THE PAGE. This is bookkeeping on a
     * request a stranger made; a failed write here must not turn somebody's
     * published roadmap into a 500. The same rule ViewState follows.
     *
     * @param PublishedSpace $published
     * @return void
     */
    public function markViewed(PublishedSpace $published): void
    {
        $last = $published->last_viewed_at;

        if ($last instanceof Carbon && $last->diffInSeconds(Carbon::now()) < self::TOUCH_EVERY_SECONDS) {
            return;
        }

        try {
            PublishedSpace::query()
                ->where('id', $published->id)
                ->update(['last_viewed_at' => Carbon::now()]);
        } catch (\Throwable $e) {
            error_log('published board: touch failed: ' . $e->getMessage());
        }
    }

    // ----------------------------------------------------------------- helpers

    /**
     * A new address. 32 random bytes, hex.
     *
     * @return string
     */
    public static function mintToken(): string
    {
        return bin2hex(random_bytes(PublishedSpace::TOKEN_LENGTH / 2));
    }

    /**
     * The board, if this person may decide who it is for.
     *
     * ⚠️ `canManageSpace()`, WHICH IS THE OWNER. Publishing is not arranging:
     * it makes every card on the board readable by anybody holding a URL, for
     * ever, without a sign-in — and an editor is somebody who was given the
     * work, not somebody who was given the decision about its audience.
     *
     * ⚠️ AND NEVER A PERSONAL BOARD. /mine is one person's own plate across a
     * workspace, it has no audience to publish to, and TaskSpaceService
     * refuses to rename, share or archive one for the same reason.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return Space
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function assertMayPublish(int $spaceId, int $adminId): Space
    {
        $space = Space::query()->find($spaceId);

        // ⚠️ 404's SHAPE, NOT 403's. A board this person cannot see and a board
        // that was never there are one answer — the rule
        // ResolvesTaskAccess::findSpaceOr404() states.
        if ($space === null || !$this->access->canView($spaceId, $adminId)) {
            throw TaskAccessDenied::invisible($spaceId, $adminId);
        }

        if (!$this->access->canManageSpace($spaceId, $adminId)) {
            throw TaskAccessDenied::needsRole($spaceId, $adminId, SpaceMember::ROLE_OWNER);
        }

        if ($space->isPersonal()) {
            throw new TaskRuleViolation(__('app.publish_not_personal'));
        }

        return $space;
    }

    /**
     * One of the screens THIS BOARD draws, or a refusal.
     *
     * ⚠️ TWO QUESTIONS, AND THE PICKER ONLY ASKED THE FIRST. `isKnownView()`
     * says the product draws this screen; `SpaceTabs::allows()` says this BOARD
     * offers it. The Share pane narrows its options with the second — but the
     * pane is presentation, as everything on that screen is, and a stale panel
     * or a replayed POST could publish a Timeline on a board whose owner has
     * turned the Timeline off. That is a screen on the open web that nobody
     * inside the workspace can open to check: SpaceController redirects a
     * signed-in reader away from a hidden tab, and the public page has no such
     * gate. {@see resolve()}, which asks the same question again on every
     * fetch, because a tab can be turned off long after the board was
     * published.
     *
     * @param mixed $view
     * @param int $spaceId
     * @return string
     * @throws TaskRuleViolation
     */
    private function view($view, int $spaceId): string
    {
        if (!PublishedSpace::isKnownView($view)) {
            throw new TaskRuleViolation(__('app.publish_unknown_view'));
        }

        if (!SpaceTabs::allows(app(SpaceTabs::class)->forSpace($spaceId), (string) $view)) {
            throw new TaskRuleViolation(__('app.publish_unknown_view'));
        }

        return (string) $view;
    }

    /**
     * The name the public page wears, or null for the board's own.
     *
     * @param mixed $title
     * @return string|null
     */
    private function title($title): ?string
    {
        if (!is_string($title)) {
            return null;
        }

        $title = trim($title);

        if ($title === '') {
            return null;
        }

        return mb_substr($title, 0, PublishedSpace::TITLE_MAX);
    }

    /**
     * A passphrase long enough to be worth having, or a refusal.
     *
     * @param string $passphrase
     * @return string
     * @throws TaskRuleViolation
     */
    private function passphrase(string $passphrase): string
    {
        if (mb_strlen($passphrase) < PublishedSpace::PASSPHRASE_MIN) {
            throw new TaskRuleViolation(
                __('app.publish_passphrase_short', ['min' => PublishedSpace::PASSPHRASE_MIN])
            );
        }

        return $passphrase;
    }
}

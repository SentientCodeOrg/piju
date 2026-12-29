<?php

namespace App\Services;

use Exception;

/**
 * Thrown when the acting admin's role on a space is too weak for what they
 * asked to do — or when they have no role at all.
 *
 * ⚠️ Carries the space id, so a caller must decide deliberately what to reveal.
 * For an admin with NO role the answer is 404, not 403: a 403 confirms the
 * space exists, which is exactly what a private space must not do.
 *
 * @package App\Services
 */
class TaskAccessDenied extends Exception
{
    /**
     * @param string $message
     * @param int $spaceId
     * @param int $adminId The admin who was refused.
     * @param bool $hadAnyRole False when they cannot see the space at all.
     */
    public function __construct(
        string $message,
        public readonly int $spaceId,
        public readonly int $adminId,
        public readonly bool $hadAnyRole
    ) {
        parent::__construct($message);
    }

    /**
     * The admin cannot see the space at all.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return self
     */
    public static function invisible(int $spaceId, int $adminId): self
    {
        return new self('No access to this space.', $spaceId, $adminId, false);
    }

    /**
     * The admin can see the space but may not do this.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param string $needed The role that would have been enough.
     * @return self
     */
    public static function needsRole(int $spaceId, int $adminId, string $needed): self
    {
        // ⚠️ THE READER'S LANGUAGE, NOT HARD ENGLISH: this sentence reaches the phone,
        // the web and an agent's `forbidden` message. The role is lowercased so the
        // English reads as it always did; the CODE (`forbidden`) is what clients match.
        $role = mb_strtolower(__('app.role_' . $needed));

        return new self(__('app.needs_role', ['role' => $role]), $spaceId, $adminId, true);
    }

    /**
     * What an UNCAUGHT refusal is, which used to be a 500.
     *
     * ⚠️ EVERY ENDPOINT THAT ANSWERS JSON CATCHES THIS ALREADY — see
     * ResolvesTaskAccess::denied(), whose two answers this mirrors exactly. The
     * gap is the pages: `MyTasksController::mine()` resolves the reader's own
     * board through `personalFor()`, which refuses somebody who belongs to no
     * workspace at all, and nothing above it caught that. Measured, a person
     * whose last membership had been removed while they were signed in got a
     * 500 on My tasks — a crash where the application had a perfectly good
     * sentence to say.
     *
     * ⚠️ AND 404 WHEN THERE WAS NO ROLE AT ALL, for the reason the class
     * docblock gives: a 403 confirms the space exists, which is what a private
     * board must never do. The distinction is the same one `denied()` draws,
     * and it is drawn here so that forgetting to catch cannot lose it.
     *
     * @param \Illuminate\Http\Request $request
     * @return \Symfony\Component\HttpFoundation\Response
     */
    public function render($request)
    {
        if (!$this->hadAnyRole) {
            throw new \Symfony\Component\HttpKernel\Exception\NotFoundHttpException();
        }

        if ($request->expectsJson()) {
            return response()->json(['success' => false, 'error' => $this->getMessage()], 403);
        }

        return response()->view('errors.403', ['exception' => $this], 403);
    }
}

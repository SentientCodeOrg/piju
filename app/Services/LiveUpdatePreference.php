<?php

namespace App\Services;


/**
 * Whether somebody else's work is allowed to move this reader's screen.
 *
 * A board that rearranges itself while it is being read costs the reader their
 * place. For an autistic reader an unannounced change is not merely
 * inconvenient, it outlasts the change; for an ADHD reader every motion is a
 * fresh claim on attention that was expensively acquired. Until now the only
 * way to stop it was to leave the page.
 *
 * ⚠️ HELD IS NOT DROPPED, AND THE MARKER SAYS SO. The subscription, the
 * messages and the refresh are all exactly what they were — the only thing that
 * changes is WHO decides when the swap happens. A reader who could not tell
 * whether they were looking at a stale board would reload constantly, which is
 * worse than the live update they turned off.
 *
 * ⚠️ ABSENT IS LIVE, which is today's behaviour and the one the great majority
 * of readers want. Nothing is backfilled and nobody is moved.
 *
 * ⚠️ IT IS ONE FLAG AND NOT A PER-SPACE MATRIX. "Hold updates on the busy board
 * and not on the quiet one" is a distinction nobody can hold in their head, and
 * the busy board is the one they would forget to set.
 *
 * @package App\Services
 */
class LiveUpdatePreference
{
    /** This flag, in `task_preferences`, beside the notification matrix. */
    public const SETTING_KEY = 'hold_updates';

    /**
     * Windows already read this request, keyed by admin id.
     *
     * @var array<int, bool>
     */
    private array $cache = [];

    /**
     * Whether this reader wants incoming changes held rather than applied.
     *
     * ⚠️ A MISSING TABLE ANSWERS "LIVE", not "held". This is read by a view
     * composer on every screen the product draws, and an instance mid-migration
     * must not lose its live updates to a preference it cannot read — the
     * failure that costs nothing is the one that keeps today's behaviour.
     *
     * @param int $adminId
     * @return bool
     */
    public function heldFor(int $adminId): bool
    {
        if (isset($this->cache[$adminId])) {
            return $this->cache[$adminId];
        }

        $stored = app(TaskPreferences::class)->get($adminId, self::SETTING_KEY);

        // ⚠️ ONLY THE LITERAL 'on' HOLDS, the shape the digest key beside it
        // uses. A stored value nobody can read is a reader whose board stopped
        // updating with nothing on any screen to explain it, so the ambiguous
        // answer has to be the harmless one.
        return $this->cache[$adminId] = ((string) $stored === 'on');
    }

    /**
     * Remember whether this reader wants them held.
     *
     * @param int $adminId
     * @param bool $hold
     * @return void
     */
    public function remember(int $adminId, bool $hold): void
    {
        app(TaskPreferences::class)->put($adminId, self::SETTING_KEY, $hold ? 'on' : 'off');

        $this->cache[$adminId] = $hold;
    }
}

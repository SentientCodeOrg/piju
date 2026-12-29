<?php

namespace App\Services;


/**
 * How one admin wants to hear about Tasks: an event × channel matrix, theirs
 * alone, kept in the product's own `task_preferences` store.
 *
 * ⚠️ DEFAULTS ARE OPT-OUT ON PURPOSE: the bell AND email are on for every
 * event. A task nobody reads is a task nobody does, so an admin who never opens
 * this screen still gets told in their inbox — and every one of those emails
 * carries the line that says where to switch them off. There is no backfill: an
 * absent row reads as the defaults, so turning email on here turns it on for
 * everybody who has never saved the screen, at once.
 *
 * ⚠️ ABSENT IS NOT OFF. Because the defaults are on, an admin who wants no mail
 * must have a stored matrix saying so — which is what the screen posts, whole,
 * on every save. Anything reading these preferences must go through
 * {@see normalize()} rather than treating a missing key as a no.
 *
 * ⚠️ THE DAILY DIGEST IS NOT IN THIS MATRIX. It has its own key —
 * `tasks_deadline_digest`, read by {@see TaskDigestService} — because it
 * predates this screen: absent means ON there too, so a digest already going
 * out keeps going out. Two keys, one screen; folding the digest into the matrix
 * would have meant migrating everybody's opt-out.
 *
 * ⚠️ A STORED MATRIX MAY NAME CHANNELS THAT NO LONGER EXIST. Tasks used to
 * offer Slack as a column; {@see normalize()} drops any channel not in
 * {@see CHANNELS}, so a matrix saved before it was withdrawn reads as the ones
 * that are left rather than needing a backfill.
 *
 * @package App\Services
 */
class TaskNotificationPreferences
{
    /**
     * The events an admin can be told about, in the order the screen lists
     * them. Every one of them is written by {@see TaskNotifier}, and a key here
     * that it never sends is a row of switches that does nothing.
     *
     * ⚠️ SOMEBODY JOINING THE WORKSPACE IS DELIBERATELY NOT ONE OF THEM, and
     * the omission is a decision rather than an oversight. Every row here is
     * about work on a BOARD: `alerts.space_id` is NOT NULL and
     * {@see TaskNotifier} addresses each row through
     * {@see TaskAccessService}, per board. A join belongs to no board — it
     * happens before the joiner can read any of them — so it is recorded in
     * the module's own record instead ({@see \App\Models\Activity::TYPE_MEMBER_JOINED}),
     * where {@see \App\Services\TaskActivityFeed::readable()} serves it to
     * the workspace's ADMINS and the rail's unseen count lights for them.
     *
     * What that costs, said out loud: an admin who works from their inbox is
     * not mailed about a new member, and has no switch here to ask to be.
     * Giving them one means making `alerts.space_id` nullable in a migration,
     * teaching {@see \App\Jobs\SendTaskNotificationEmail} a subject line
     * with no board in it, and adding the key below — a piece of work, not a
     * line.
     */
    public const EVENTS = [
        'assigned',
        'mentioned',
        // ⚠️ NEXT TO `mentioned`, AND A ROW OF ITS OWN. Being named in a note
        // is the same act as being named in a comment, so it belongs beside it
        // — and it is separate because the two are not the same news: a comment
        // is about one task the reader may be working on, a note is a page of
        // the board's shared knowledge. Somebody who wants one and not the
        // other has to be able to say so.
        'note_mentioned',
        'commented',
        'completed',
        'unblocked',
        // ⚠️ NEXT TO `added_to_space`, AND ABOVE IT. They are the same news at
        // two scales — somebody has put you on something — and reading them
        // together is what makes the pair legible on the screen. Above,
        // because a task is the smaller and commoner of the two.
        'added_to_task',
        'added_to_space',
        'reminder',
    ];

    /**
     * The ways one of those events can reach somebody.
     *
     * ⚠️ `push` REACHES A DEVICE, NOT AN INBOX, AND THE GATE IS THE PAIRING
     * RATHER THAN THIS DEFAULT. It is on by default like the other two, which
     * would be aggressive for the most interruptive channel were it not that
     * nothing is sent until somebody deliberately registers a device — see
     * {@see \App\Services\Api\PushDevices}. Somebody with no phone paired
     * has every push preference switched on and receives nothing.
     */
    public const CHANNELS = ['internal', 'email', 'push'];

    /** This matrix, in `task_preferences`. */
    public const SETTING_KEY = 'notifications';

    /**
     * The digest's own key, shared with {@see TaskDigestService}. Absent means
     * on; only the literal string 'off' stops it.
     */
    public const DIGEST_KEY = TaskDigestService::OPT_OUT_SETTING;

    /**
     * Matrices already read this request, keyed by admin id.
     *
     * ⚠️ Per instance, not static: {@see TaskNotifier} tells a whole audience
     * about one comment and would otherwise read the same rows once per
     * recipient, but a static cache would outlive the save that changed them
     * inside a queue worker.
     *
     * @var array<int, array<string, array<string, bool>>>
     */
    private array $cache = [];

    /**
     * Batching maps already read this request, keyed by admin id.
     *
     * @var array<int, array<string, bool>>
     */
    private array $batchCache = [];

    /**
     * Quiet-hour windows already read this request, keyed by admin id.
     *
     * ⚠️ ITS OWN CACHE, AND `array_key_exists` RATHER THAN `isset` WHEREVER IT
     * IS READ. Null is the common, meaningful answer here — most readers have
     * no window — so `isset` would re-query the settings table once per
     * recipient for everybody who has never set one, which is nearly everybody.
     *
     * @var array<int, array{from: string, to: string}|null>
     */
    private array $quietCache = [];

    /**
     * The matrix a brand-new admin gets: everything on the bell and in their
     * inbox.
     *
     * ⚠️ Email is ON here, and that is the whole point of the default — see the
     * note at the top of the class.
     *
     * @return array<string, array<string, bool>>
     */
    public static function defaults(): array
    {
        $matrix = [];

        // ⚠️ DERIVED FROM `CHANNELS`, AND IT USED TO BE A HARDCODED PAIR.
        // Those were two copies of one list, and the copy here was the one a
        // reader adding a channel would not think to open — `normalize()`
        // seeds every matrix from this method and only overwrites channels it
        // finds in the stored value, so a channel added to `CHANNELS` alone
        // would be ABSENT from every matrix. `wants()` returns `bool` and
        // reads `$matrix[$event][$channel]` directly, so the missing key is
        // not a quiet `false` — it is a TypeError on the return, thrown the
        // first time anybody is notified about anything.
        foreach (self::EVENTS as $event) {
            $matrix[$event] = array_fill_keys(self::CHANNELS, true);
        }

        return $matrix;
    }

    /**
     * Coerce anything at all into a full matrix.
     *
     * Pure, and public because it is the part worth testing: a stored value can
     * be a truncated JSON string, an array from an older shape, or a row
     * somebody edited by hand, and none of those may make a notification throw.
     * Unknown events and channels are dropped rather than kept — they would be
     * switches the screen cannot draw and the notifier never reads.
     *
     * @param mixed $raw Decoded JSON, a JSON string, or junk.
     * @return array<string, array<string, bool>>
     */
    public static function normalize(mixed $raw): array
    {
        if (is_string($raw)) {
            $raw = json_decode($raw, true);
        }

        $matrix = self::defaults();

        if (!is_array($raw)) {
            return $matrix;
        }

        foreach (self::EVENTS as $event) {
            if (!isset($raw[$event]) || !is_array($raw[$event])) {
                continue;
            }

            foreach (self::CHANNELS as $channel) {
                if (array_key_exists($channel, $raw[$event])) {
                    $matrix[$event][$channel] = (bool) $raw[$event][$channel];
                }
            }
        }

        return $matrix;
    }

    /**
     * One admin's matrix.
     *
     * ⚠️ A missing table answers with the defaults rather than throwing. This
     * is read on the path of every comment and every assignment, and an
     * instance mid-migration must not lose the comment to protect a preference.
     *
     * @param int $adminId
     * @return array<string, array<string, bool>>
     */
    public function for(int $adminId): array
    {
        if (isset($this->cache[$adminId])) {
            return $this->cache[$adminId];
        }

        return $this->cache[$adminId] = self::normalize(
            app(TaskPreferences::class)->get($adminId, self::SETTING_KEY)
        );
    }

    /**
     * Does this admin want to hear about this event on this channel?
     *
     * An unknown event or channel is a no: the caller asked for something this
     * screen cannot switch off, and silently saying yes would be a channel
     * nobody can escape.
     *
     * @param int $adminId
     * @param string $event
     * @param string $channel
     * @return bool
     */
    public function wants(int $adminId, string $event, string $channel): bool
    {
        if (!in_array($event, self::EVENTS, true) || !in_array($channel, self::CHANNELS, true)) {
            return false;
        }

        return $this->for($adminId)[$event][$channel];
    }

    /**
     * Store one admin's matrix, and forget what we had cached for them.
     *
     * @param int $adminId
     * @param array<string, array<string, bool>> $matrix Normalised here anyway.
     * @return void
     */
    public function save(int $adminId, array $matrix): void
    {
        $normalized = self::normalize($matrix);

        app(TaskPreferences::class)->put($adminId, self::SETTING_KEY, $normalized);

        $this->cache[$adminId] = $normalized;
    }

    /**
     * Whether the daily deadline digest still goes to this admin.
     *
     * ⚠️ Absent means ON, and unlike the matrix that is not this class's rule
     * but {@see TaskDigestService}'s: the digest has been sending to everybody
     * entitled since before there was a screen to say no on, and it is read
     * straight from `task_preferences` by the digest command.
     *
     * @param int $adminId
     * @return bool
     */
    public function digestEnabled(int $adminId): bool
    {
        return app(TaskPreferences::class)->get($adminId, self::DIGEST_KEY) !== 'off';
    }

    /**
     * @param int $adminId
     * @param bool $enabled
     * @return void
     */
    public function saveDigest(int $adminId, bool $enabled): void
    {
        app(TaskPreferences::class)->put($adminId, self::DIGEST_KEY, $enabled ? 'on' : 'off');
    }

    /**
     * Which events this admin wants collected into one message.
     *
     * ⚠️ A FOURTH KEY AND NOT A FOURTH CHANNEL. Batching is not a place news
     * goes, it is how the news it already asked for is paced — putting it in
     * the matrix would make a column that answers a different question from the
     * three beside it, and every reader of `wants()` would then have to know
     * which columns are destinations and which are not.
     *
     * ⚠️ A MISSING TABLE ANSWERS "NOTHING IS BATCHED", which is the safe
     * direction and the behaviour that shipped before this existed: the mail
     * goes out on its own rather than being held by an instance that cannot
     * read the setting.
     *
     * @param int $adminId
     * @return array<string, bool>
     */
    public function batched(int $adminId): array
    {
        if (isset($this->batchCache[$adminId])) {
            return $this->batchCache[$adminId];
        }

        return $this->batchCache[$adminId] = TaskNotificationBatch::normalize(
            app(TaskPreferences::class)->get($adminId, TaskNotificationBatch::SETTING_KEY)
        );
    }

    /**
     * Does this admin want this event collected rather than sent on its own?
     *
     * An unknown event is a no, for the reason {@see wants()} gives: the caller
     * asked about something this screen cannot set, and holding it would be a
     * delay nobody can switch off.
     *
     * @param int $adminId
     * @param string $event
     * @return bool
     */
    public function isBatched(int $adminId, string $event): bool
    {
        if (!in_array($event, self::EVENTS, true)) {
            return false;
        }

        return $this->batched($adminId)[$event];
    }

    /**
     * Store which events this admin wants collected.
     *
     * ⚠️ THE WHOLE MAP, EVERY TIME, like the matrix: an unticked box posts
     * nothing at all, so a partial payload is "no to everything you did not
     * mention" and that is the only reading that lets a box be unticked.
     *
     * @param int $adminId
     * @param array<string, bool> $modes Normalised here anyway.
     * @return void
     */
    public function saveBatched(int $adminId, array $modes): void
    {
        $normalized = TaskNotificationBatch::normalize($modes);

        app(TaskPreferences::class)->put($adminId, TaskNotificationBatch::SETTING_KEY, $normalized);

        $this->batchCache[$adminId] = $normalized;
    }

    /**
     * The hours this admin wants nothing to arrive in, or null for none.
     *
     * ⚠️ A THIRD KEY BESIDE THE MATRIX AND THE DIGEST, and not a row inside the
     * matrix. The matrix answers WHETHER, per event and per channel; this
     * answers WHEN, once, for all of them — folding a time into a grid of
     * booleans would mean a column that is not a channel.
     *
     * ⚠️ A MISSING TABLE ANSWERS "NO WINDOW", like the matrix above it and for
     * the same reason: this is read on the path of every comment, and an
     * instance mid-migration must not lose the comment to protect a preference.
     * Answering "no window" also fails in the safe direction — the news arrives
     * at the wrong hour rather than never.
     *
     * @param int $adminId
     * @return array{from: string, to: string}|null
     */
    public function quietHours(int $adminId): ?array
    {
        if (array_key_exists($adminId, $this->quietCache)) {
            return $this->quietCache[$adminId];
        }

        return $this->quietCache[$adminId] = QuietHours::parse(
            app(TaskPreferences::class)->get($adminId, QuietHours::SETTING_KEY)
        );
    }

    /**
     * Store one admin's window, or take it away.
     *
     * ⚠️ EITHER END MISSING TAKES THE WINDOW AWAY. Half a window is not a
     * window, and guessing the other end — midnight? — would be the screen
     * inventing hours of silence nobody asked for.
     *
     * @param int $adminId
     * @param string|null $from `HH:MM`
     * @param string|null $to `HH:MM`
     * @return void
     */
    public function saveQuietHours(int $adminId, ?string $from, ?string $to): void
    {
        $window = QuietHours::parse(['from' => $from, 'to' => $to]);

        if ($window === null) {
            app(TaskPreferences::class)->forget($adminId, QuietHours::SETTING_KEY);
        } else {
            app(TaskPreferences::class)->put($adminId, QuietHours::SETTING_KEY, $window);
        }

        $this->quietCache[$adminId] = $window;
    }
}

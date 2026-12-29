<?php

namespace App\Services;

/**
 * Which half of a task's timeline this reader keeps open: everything, or only
 * the comments.
 *
 * ⚠️ ABSENT, UNREADABLE OR UNKNOWN IS `all`, today's behaviour. A stored value
 * nobody can read must not hide the activity a reader never chose to hide.
 *
 * @package App\Services
 */
class TaskHistoryFilter
{
    /** This setting, in `task_preferences`. */
    public const SETTING_KEY = 'task_history_filter';

    public const ALL = 'all';

    public const COMMENTS = 'comments';

    public const FILTERS = [self::ALL, self::COMMENTS];

    /**
     * @param int $userId
     * @return string One of {@see FILTERS}.
     */
    public function for(int $userId): string
    {
        $stored = app(TaskPreferences::class)->get($userId, self::SETTING_KEY);

        return $stored === self::COMMENTS ? self::COMMENTS : self::ALL;
    }

    /**
     * @param int $userId
     * @param string $filter One of {@see FILTERS}.
     * @return bool Whether the write landed.
     */
    public function remember(int $userId, string $filter): bool
    {
        return app(TaskPreferences::class)->put($userId, self::SETTING_KEY, $filter);
    }
}

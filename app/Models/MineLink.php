<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A person's placement of a task on their My tasks list.
 *
 * ⚠️ CATEGORY D — person-scoped, pointing into a workspace task.
 *
 * @property int $id
 * @property int $user_id
 * @property int $task_id
 * @property int|null $mine_section_id
 * @property string $rank
 */
class MineLink extends Model
{
    protected $table = 'mine_links';

    public $timestamps = true;

    protected $guarded = [];
}

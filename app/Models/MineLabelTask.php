<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A person's private label applied to a task on My tasks.
 *
 * ⚠️ CATEGORY D — person-scoped, pointing into a workspace task.
 *
 * @property int $id
 * @property int $user_id
 * @property int $task_id
 * @property int $mine_label_id
 */
class MineLabelTask extends Model
{
    protected $table = 'mine_label_task';

    public $timestamps = false;

    protected $guarded = [];
}

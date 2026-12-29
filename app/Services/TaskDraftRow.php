<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Collection;

/**
 * A task that does not exist, so the row shapes can be rendered without one.
 *
 * ⚠️ THIS IS PHASE 7'S "NO RENDERER" MADE LITERAL. The web half of offline has
 * one hard limit and it is the honest one: there are 144 Blade files and 30,237
 * lines of markup, and a second renderer in JavaScript to draw a row a reader
 * made in a tunnel would be a copy of all of it, free to drift from the
 * original the week either changed. So the row shapes are emitted by the SAME
 * partials the real rows come from, inside a `<template>`, and the browser
 * clones and fills one. One renderer, still Blade.
 *
 * ⚠️ WHAT THIS REPLACES IS A CLONE OF SOMEBODY ELSE'S ROW. task-create.js took
 * the last row of the section and copied it, then unpicked everything that
 * belonged to the task it had copied FROM — the labels, the dates, the
 * assignee, the sub-task count, the custom-field answers, the priority. Every
 * one of those was a line somebody had to remember, and each one forgotten is a
 * brand-new task that appears already labelled, already dated, or claiming
 * sub-tasks it does not have. A blank row cannot inherit what was never there.
 *
 * ⚠️ IT TOUCHES NO DATABASE, AND THAT IS A REQUIREMENT RATHER THAN AN
 * OPTIMISATION. The partials read `$task->labels` and `$task->assignee`, and an
 * Eloquent relation on an unsaved model is still a QUERY — one per template per
 * page render, under RLS, for a row that does not exist. Both are set as
 * relations here, so nothing is lazily loaded and nothing is asked.
 *
 * @package App\Services
 */
final class TaskDraftRow
{
    /**
     * The blank task a `<template>` row is rendered from.
     *
     * ⚠️ `id` IS ZERO AND THE BROWSER TAKES IT STRAIGHT OFF AGAIN. Every
     * behaviour in this product addresses a task by `data-task-id`, so a
     * provisional row keeps none — see provisional() in web/offline/offline.ts — and the
     * attribute exists in the template only because the partial writes it. A
     * template that carried a REAL id would be a card the drawer could open on
     * to somebody else's task.
     *
     * ⚠️ AND THE DEFAULTS ARE THE SERVER'S OWN. `priority` is medium and `type`
     * is a task because that is what TaskService::create() applies when a
     * composer sends neither — so the row the reader watches appear offline is
     * the row a reload would draw, rather than this file's guess at it.
     *
     * @return Task
     */
    public static function blank(): Task
    {
        $task = new Task([
            'title' => '',
            'priority' => Task::PRIORITY_MEDIUM,
            'type' => Task::TYPE_TASK,
        ]);

        // ⚠️ SET, NOT LEFT NULL. `board_count` absent reads as 1 through the
        // partial's `?? 1`, but the two counts below are printed into the
        // disclosure — and `null` there draws "0/" with nothing after it.
        $task->board_count = 1;
        $task->subtasks_count = 0;
        $task->completed_subtasks_count = 0;

        // The relations the partials read. See the class docblock: an unset
        // relation is a query, and this row has nothing to query for.
        $task->setRelation('labels', new Collection());
        $task->setRelation('assignee', null);
        $task->setRelation('space', null);

        return $task;
    }
}

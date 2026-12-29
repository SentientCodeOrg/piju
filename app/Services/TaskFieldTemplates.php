<?php

namespace App\Services;

use App\Models\FieldDefinition;

/**
 * The fields a board is offered as a starting point.
 *
 * Custom fields could always draw a stage column — a `select` is a list column,
 * an order, a grouping and a filter — and almost nobody built one, because the
 * settings screen is an empty list with a name box and a type picker under it
 * and nothing on it says that the most common thing a board wants is three
 * lines of text in the choices box.
 *
 * ⚠️ A TEMPLATE CREATES AN ORDINARY FIELD AND THEN STOPS EXISTING. It is not a
 * sixth type, it gets no branch in the drawer and none in the list: the moment
 * the row is written the reader may rename it, re-list its choices, recolour
 * them and delete it exactly like a field they typed themselves. All that
 * survives is `template_key`, and its only job is to let My Tasks recognise two
 * boards' Status as one question. {@see TaskFieldService::valuesAcrossSpaces()}.
 *
 * ⚠️ PURE PHP, NO CONTAINER, NO `__()` — the same rule {@see TasksNavigation}
 * follows, so this can be unit-tested without booting an application. The names
 * and the choice labels here are translation KEYS.
 *
 * ⚠️ AND THE KEYS ARE RESOLVED TO STRINGS AT THE MOMENT OF CREATION, by the
 * service, in the reader's language. Storing the key instead would make a
 * renamed choice untranslatable and an untranslated one print
 * `tasks.status_choice_doing` down a column — a missing `__()` key returns the
 * key itself, which is truthy, so nothing downstream could catch it.
 *
 * @package App\Services
 */
final class TaskFieldTemplates
{
    /** The one every board grows: what stage is this work at. */
    public const STATUS = 'status';

    /**
     * Whether the work is going to plan — a SECOND axis, not a re-cut of the
     * first. A task is `In progress` and `At risk` at the same time, and the
     * pair is the whole point: Status is what the work is doing, Health is
     * whether anybody should be worried about it.
     */
    public const HEALTH = 'health';

    /**
     * How big the work is. Orthogonal to `priority`, which the task already
     * carries natively: priority says WHEN, effort says HOW MUCH.
     */
    public const EFFORT = 'effort';

    /**
     * Where a piece of work has got to with whoever has to sign it off — the
     * second board shape after Status, and the one every editorial, design and
     * grant-writing board grows.
     *
     * ⚠️ NOT `Task::$approval_status`, AND NOTHING SHOULD EVER WIRE THE TWO
     * TOGETHER. That column belongs to `Task::TYPE_APPROVAL`, a KIND of task
     * that asks one binary question once and records
     * {@see \App\Models\Task::APPROVAL_OUTCOMES} as the answer. This is a plain
     * dropdown on ORDINARY tasks recording a stage they sit in and move out of
     * again — a task can be `Changes requested` on Monday and `In review` on
     * Tuesday, which an approval outcome may not do. Reading one from the other
     * would make renaming a choice, which every reader may do, change a task's
     * type.
     *
     * ⚠️ AND IT OFFERS NO "Rejected". `APPROVAL_OUTCOMES` has one because an
     * approval must be able to end; a stage set is a pipeline, and work that is
     * genuinely dead is deleted or completed rather than parked in a colour.
     */
    public const REVIEW = 'review';

    /**
     * What is holding the work up, when something is.
     *
     * ⚠️ IT NAMES A CATEGORY, NOT A PERSON, and it chases nobody. The product
     * has no "waiting on Marco" state and nothing anywhere sends a reminder
     * about one — see the approvals note in `known-gaps.md`. What this buys is
     * that `Blocked` on the Status column stops being a dead end: the board can
     * be filtered down to everything stuck on somebody outside the
     * workspace, which is the one cut a coordinator actually wants.
     */
    public const WAITING_ON = 'waiting_on';

    /**
     * Every starting point, in the order the settings screen offers them.
     *
     * `name` and each choice's `label` are translation keys; `color` is the
     * six-digit hex the choice is drawn in until somebody changes it.
     *
     * ⚠️ EVERY TEMPLATE IS A `select`, AND THAT IS NOT A COINCIDENCE. What a
     * template saves is the choices box — the three or four lines nobody types.
     * A text, number or date template would save a name and nothing else, which
     * is not worth a button.
     *
     * ⚠️ AND EVERY TEMPLATE MEANS THE SAME THING ON EVERY BOARD, because
     * `template_key` is what folds two boards into one column on My Tasks
     * {@see TaskFieldService::valuesAcrossSpaces()}. A board-specific taxonomy
     * — a client list, a campaign, a department — is a fine custom field and a
     * bad template: folded across boards it answers a question nobody asked.
     *
     * ⚠️ THE COLOURS ARE THE PRODUCT'S OWN, not a fresh palette — slate for
     * work nobody has started, the app's indigo for work in hand, brick for
     * what is stuck (the same colour urgent priority uses, because it is the
     * same message) and forest for what is finished. Health borrows the same
     * three and adds gold, which is what the high-priority spine is already
     * drawn in.
     *
     * ⚠️ AND A COLOUR MEANS THE SAME THING IN EVERY SET, which is why Review
     * reuses Status's four exactly (a draft has not started, a review is in
     * hand, an approval is finished) and why Waiting on runs forest for
     * "nothing is holding this" out to brick for a decision nobody owns. A
     * reader scanning two columns at once is reading the colours, not the
     * words.
     *
     * ⚠️ AND NONE OF THEM IS PALER THAN SLATE, because `.tasks-choice-chip`
     * puts the colour on `color`, not on the background: the chip is 0.68rem
     * text, and a hex from the light end of the palette (`--line`, `#d5dce8`)
     * is an answer the reader cannot read. That is also why Effort darkens
     * rather than warming — a brick "Extra large" would say a big task is a
     * problem, and it is not.
     *
     * @var array<string, array{type: string, name: string, choices: array<int, array{label: string, color: string}>}>
     */
    public const TEMPLATES = [
        self::STATUS => [
            'type' => FieldDefinition::TYPE_SELECT,
            'name' => 'app.template_status',
            'choices' => [
                ['label' => 'app.template_status_todo', 'color' => '#94a3b8'],
                ['label' => 'app.template_status_doing', 'color' => '#667eea'],
                ['label' => 'app.template_status_blocked', 'color' => '#dc4a4f'],
                ['label' => 'app.template_status_done', 'color' => '#0ea472'],
            ],
        ],
        self::HEALTH => [
            'type' => FieldDefinition::TYPE_SELECT,
            'name' => 'app.template_health',
            'choices' => [
                ['label' => 'app.template_health_on_track', 'color' => '#0ea472'],
                ['label' => 'app.template_health_at_risk', 'color' => '#b7791f'],
                ['label' => 'app.template_health_off_track', 'color' => '#dc4a4f'],
            ],
        ],
        self::EFFORT => [
            'type' => FieldDefinition::TYPE_SELECT,
            'name' => 'app.template_effort',
            'choices' => [
                ['label' => 'app.template_effort_small', 'color' => '#94a3b8'],
                ['label' => 'app.template_effort_medium', 'color' => '#667eea'],
                ['label' => 'app.template_effort_large', 'color' => '#5461c8'],
                ['label' => 'app.template_effort_xlarge', 'color' => '#334155'],
            ],
        ],
        self::REVIEW => [
            'type' => FieldDefinition::TYPE_SELECT,
            'name' => 'app.template_review',
            'choices' => [
                ['label' => 'app.template_review_draft', 'color' => '#94a3b8'],
                ['label' => 'app.template_review_in_review', 'color' => '#667eea'],
                ['label' => 'app.template_review_changes', 'color' => '#b7791f'],
                ['label' => 'app.template_review_approved', 'color' => '#0ea472'],
            ],
        ],
        self::WAITING_ON => [
            'type' => FieldDefinition::TYPE_SELECT,
            'name' => 'app.template_waiting_on',
            'choices' => [
                ['label' => 'app.template_waiting_on_nobody', 'color' => '#0ea472'],
                ['label' => 'app.template_waiting_on_colleague', 'color' => '#667eea'],
                ['label' => 'app.template_waiting_on_external', 'color' => '#b7791f'],
                ['label' => 'app.template_waiting_on_decision', 'color' => '#dc4a4f'],
            ],
        ],
    ];

    /**
     * Every template key, in offer order.
     *
     * @return array<int, string>
     */
    public static function keys(): array
    {
        return array_keys(self::TEMPLATES);
    }

    /**
     * One template, or null when the key names nothing.
     *
     * Never throws: the key arrives from a form post, and an unknown one is a
     * stale page rather than an emergency.
     *
     * @param string $key
     * @return array{type: string, name: string, choices: array<int, array{label: string, color: string}>}|null
     */
    public static function find(string $key): ?array
    {
        return self::TEMPLATES[$key] ?? null;
    }

    /**
     * Whether a string names a template this product knows.
     *
     * @param mixed $key
     * @return bool
     */
    public static function knows($key): bool
    {
        return is_string($key) && isset(self::TEMPLATES[$key]);
    }
}

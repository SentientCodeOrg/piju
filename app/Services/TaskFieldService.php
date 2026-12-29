<?php

namespace App\Services;

use App\Models\Task;
use App\Models\FieldDefinition;
use App\Models\FieldValue;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Ordering\Rank;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The fields a board defines for itself, and the answers tasks give them.
 *
 * Every space tracks something this product has never heard of — a client, a
 * budget line, an estimate, a stage. Until now that lived in the description,
 * where nothing can be read down a column or compared between two tasks.
 *
 * Three rules hold this together, and each one is here because the schema
 * cannot express it:
 *
 *  - ⚠️ **A value is validated against its definition, every time.** The column
 *    is TEXT for all five types, so this class is the only thing standing
 *    between "3 apples" and a number field. A value that does not fit its type
 *    is REFUSED, not coerced: silently storing 0 for "3 apples" invents an
 *    answer nobody gave.
 *  - ⚠️ **An empty answer is a deleted row.** "Not filled in" is one state; ''
 *    and NULL would make two of it, and every reader would need to know they
 *    mean the same thing.
 *  - ⚠️ **Values do not follow a task out of its space.** The definitions
 *    belong to the board, so a task that moves arrives under a different set of
 *    fields — possibly one with a "Stage" that means something else entirely.
 *    {@see dropForeignValues()} is called on a cross-space move for that
 *    reason, and it is a deletion rather than a re-map because there is no
 *    honest way to guess which field over there meant the same thing.
 *
 * Access is decided on the SPACE, like everything else in this product, and
 * defining a field is an edit-level act — the same level sections and labels
 * sit at, and for the same reason: it changes how the board works for everyone.
 *
 * @package App\Services
 */
class TaskFieldService
{
    /**
     * How many fields one board may define.
     *
     * Not timidity: every field is a column in the list view and a control in
     * the drawer, and a board with fifty of them has built a spreadsheet nobody
     * can read on a phone. Twenty is past what any board here uses and still
     * short of unusable.
     */
    public const MAX_PER_SPACE = 20;

    /**
     * How many choices one select field may offer.
     */
    public const MAX_CHOICES = 50;

    /**
     * @param TaskAccessService $access
     */
    /**
     * @param TaskAccessService $access
     * @param TaskLiveBroadcaster $live Told whenever an answer or a column
     *        moves, so the boards showing it re-draw. Injected rather than
     *        resolved at the call sites: this class reaches it from three
     *        places and `app()` in the middle of a write is the one spelling
     *        that cannot be replaced in a test.
     * @param TaskEventRecorder $events Writes the task's timeline.
     *        ⚠️ DEFAULTED, because this class is constructed by hand in test
     *        fixtures as well as resolved from the container; a required third
     *        argument would break the first without the second noticing.
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskLiveBroadcaster $live,
        private readonly TaskEventRecorder $events = new TaskEventRecorder()
    ) {
    }

    /**
     * A board's fields, in the order it put them in.
     *
     * ⚠️ BY `rank` SINCE PHASE 3 STAGE 4, `position` underneath it. The column
     * order of every list and every board is this method's return value, so
     * this is one of the six reads that make a wrong rank visible — see
     * {@see RankOrder}, which carries the argument for the tie-break and for
     * the guard on a column that may not be there yet.
     *
     * @param int $spaceId Resolved by the caller through the visibility scope.
     * @return Collection<int, FieldDefinition>
     */
    public function definitionsFor(int $spaceId): Collection
    {
        // access-checked: definitions belong to a space, and the caller
        // resolved that space through Space::visibleTo(). There is no task
        // in this query to scope.
        return RankOrder::of()->by(
            FieldDefinition::where('space_id', $spaceId),
            'field_definitions',
            RankOrder::COLUMN,
            'id'
        )->get();
    }

    /**
     * Define a field on a board.
     *
     * ⚠️ IDEMPOTENT WHERE THE CALLER MINTED A TOKEN. Unlike
     * {@see TaskNoteService::createFolder()}, a name clash here is REFUSED, not
     * merged — {@see assertNameIsFree()} throws {@see TaskRuleViolation}. That
     * makes a naive retry actively wrong: an "add field" request that committed
     * and then died in transport would have its OWN retry told "a field with
     * this name already exists", about the very field it just made. The token
     * lookup below runs BEFORE `assertNameIsFree()` for exactly that reason —
     * {@see TaskTimeBlockService::create()}'s "before validation, not after
     * it" — so a retry is answered with the row it made instead of a refusal
     * about it.
     *
     * @param Space $space
     * @param array<string, mixed> $attributes name, type, options, client_token.
     * @param int $actorId
     * @return FieldDefinition
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function create(Space $space, array $attributes, int $actorId): FieldDefinition
    {
        $this->assertCanEdit((int) $space->id, $actorId);

        $token = $this->clientToken($attributes);

        // ⚠️ BEFORE EVERY OTHER CHECK BELOW, not merely before the insert. See
        // the method docblock: assertNameIsFree() would refuse a retry of a
        // create that already succeeded, and a refusal answered to a request
        // that, from the caller's side, already worked is the one thing this
        // token exists to prevent.
        if ($token !== null) {
            $existing = $this->fieldForToken($token, (int) $space->id, $actorId);

            if ($existing !== null) {
                return $existing;
            }
        }

        $name = trim((string) ($attributes['name'] ?? ''));
        $type = (string) ($attributes['type'] ?? FieldDefinition::TYPE_TEXT);

        $this->assertNameIsFree((int) $space->id, $name, null);
        $this->assertType($type);

        // access-checked: this counts the rows of the space asserted above.
        $count = FieldDefinition::where('space_id', $space->id)->count();

        if ($count >= self::MAX_PER_SPACE) {
            throw TaskRuleViolation::tooManyFields(self::MAX_PER_SPACE);
        }

        $fields = [
            'space_id' => (int) $space->id,
            'name' => $name,
            'type' => $type,
            // ⚠️ ONLY A KEY THE CATALOG KNOWS, and null for everything else.
            // This never arrives from the settings form — FieldDefinitionRequest
            // does not validate it, so it cannot survive validated() — and the
            // check is here anyway because this method is also the one path
            // createFromTemplate() writes through.
            'template_key' => TaskFieldTemplates::knows($attributes['template_key'] ?? null)
                ? (string) $attributes['template_key']
                : null,
            'options' => $this->encodeChoices($type, $attributes['options'] ?? null),
            // ⚠️ PHASE 3 STAGE 2 DUAL WRITE — see
            // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
            // `rank` is derived from the group's actual last RANK, not from
            // `$count` above — see {@see nextFieldRank()} for why that
            // distinction matters here even though `position` does not make
            // it. Stage 4 has since flipped the read: this is the column
            // {@see definitionsFor()} orders the board's columns by, with
            // `position` kept underneath as the tie-break.
            'rank' => $this->nextFieldRank((int) $space->id),
            'created_by' => $actorId,
            'created_at' => now(),
            'updated_at' => now(),
        ];

        // ⚠️ ONLY WHERE THERE IS ONE, and not merely for tidiness — the reason
        // TaskService::insert() states at the same point. Writing
        // `client_token => null` would put the column in every INSERT this
        // method makes, and every fixture that builds `task_field_definitions`
        // from a list of migrations would have to gain this one to define a
        // field at all. A create with no token says nothing about the column.
        if ($token !== null) {
            $fields['client_token'] = $token;
        }

        try {
            $field = FieldDefinition::create($fields);

            // ⚠️ THE BOARD'S OWN CHANGE, NOT A TASK'S — the same shape
            // reorder() announces with, and for the same reason: every card on
            // the board grows a column, so a field that appears for the person
            // who added it and for nobody else is two people describing
            // different boards to each other. Announced here rather than from a
            // model event because the replay path below returns a field that
            // already existed, and re-announcing that would be a refresh on
            // every retry of a create that already worked.
            $this->announce(null, (int) $space->id);

            return $field;
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the lookup above is only the polite
            // path. Two retries arriving at the SAME MOMENT both find nothing
            // there and both come here; `uniq_task_field_definitions_client_token`
            // breaks the tie, and the loser reads the winner back rather than
            // failing a create that, as far as anybody outside can tell,
            // worked.
            $winner = $token === null ? null : $this->fieldForToken($token, (int) $space->id, $actorId);

            if ($winner === null) {
                throw $e;
            }

            return $winner;
        }
    }

    /**
     * A rank after the current last field in a board's own group.
     *
     * ⚠️ THE GROUP IS `space_id`, mirroring `idx_task_field_definitions_rank
     * (space_id, rank)` — see
     * `2026_08_31_162252_add_rank_to_task_field_definitions.php`. A board's
     * fields are ordered against each other and nothing else.
     *
     * ⚠️ DELIBERATELY NOT `$count`'s COUSIN. `create()` above sets
     * `position` from `FieldDefinition::where('space_id', ...)->count()`
     * — a row COUNT, which is the same number as "one past the last
     * position" only while the board has never had a field deleted from it.
     * `delete()` in this class hard-deletes, so that assumption already does
     * not hold for `position`, and copying its shape into `rank` would just
     * copy the same latent collision into a second column. `MAX(rank) `
     * avoids it the same way {@see TaskSpacePins::pin()}'s rank does, and for
     * the identical reason stated on its own `position` — asking "where is
     * the last one, really" rather than counting rows that may not still be
     * there.
     *
     * ⚠️ `MAX()`, NOT PHP'S `max()` — SQL's aggregate compares under the
     * column's own collation, the same comparison `ORDER BY` makes, which is
     * exactly the database-side comparison {@see Rank}'s header allows and
     * never the PHP-level numeric-string comparison it warns against.
     *
     * ⚠️ `MAX()` IGNORES NULL, so a group that is a mixture of ranked and
     * never-touched rows — the ordinary case until the backfill, a later and
     * separate commit, reaches every row — still answers correctly: `null`
     * where nothing here has a rank yet, exactly like an empty group, and
     * {@see Rank::between()} reads a null "before" as "put this one first"
     * either way.
     *
     * @param int $spaceId
     * @return string
     */
    private function nextFieldRank(int $spaceId): string
    {
        // access-checked: scoped to the space whose edit right the caller
        // asserted before reaching here. No `deleted_at` filter — this table
        // has no soft delete, see delete()'s own comment.
        $last = DB::table('field_definitions')
            ->where('space_id', $spaceId)
            ->max('rank');

        return Rank::between($last === null ? null : (string) $last, null);
    }

    /**
     * The client's idempotency key for this create, if it sent one.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so the SECOND tokenless-but-present create would collide with the first
     * and be answered with somebody else's field. Normalised to null, which
     * the nullable unique index lets any number of rows share.
     *
     * @param array<string, mixed> $attributes
     * @return string|null
     */
    private function clientToken(array $attributes): ?string
    {
        $token = $attributes['client_token'] ?? null;

        if (!is_string($token)) {
            return null;
        }

        $token = trim($token);

        // Cut to the column, not refused: a client that mints something longer
        // is still identifying one attempt, and a 500 would be a worse answer
        // than a shorter key.
        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The field a given create attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE SPACE AND THE ACTOR, though the index is unique across
     * the whole table. What this is for is one client retrying one create, and
     * that retry carries the same board and the same signed-in admin — so
     * anything else bearing that token is not the attempt being retried and
     * must not be handed back. Unscoped it would answer a create posted to a
     * board the caller CAN edit with the id of a field on one they cannot, for
     * anybody who came by a token they did not mint.
     *
     * ⚠️ NO `withTrashed()` COUNTERPART. `task_field_definitions` has no soft
     * delete — {@see delete()} removes the row and its values outright — so
     * there is no bin for a retry to be answered out of; a token whose field
     * has since been deleted is simply not found, and the retry defines a
     * fresh one.
     *
     * @param string $token
     * @param int $spaceId
     * @param int $actorId
     * @return FieldDefinition|null
     */
    private function fieldForToken(string $token, int $spaceId, int $actorId): ?FieldDefinition
    {
        // access-checked: keyed by a token the caller minted, in a space whose
        // edit right the caller asserted before it got here, and narrowed to
        // rows this same admin defined.
        return FieldDefinition::where('client_token', $token)
            ->where('space_id', $spaceId)
            ->where('created_by', $actorId)
            ->first();
    }

    /**
     * Define a field from one of the product's starting points, in one press.
     *
     * ⚠️ WHAT THIS WRITES IS AN ORDINARY FIELD. There is no template row, no
     * second table and no branch anywhere downstream: the reader may rename it,
     * re-list its choices, recolour them and delete it a second later. The only
     * thing that survives is `template_key`, and its only job is to let My
     * Tasks recognise two boards' Status as one question.
     *
     * ⚠️ THE CHOICE LABELS ARE TRANSLATED HERE AND STORED AS STRINGS. The
     * catalog is pure PHP and carries translation keys; resolving them at this
     * moment is what makes the field arrive in the reader's language and be
     * renameable from then on. Storing the key would print
     * `app.template_status_doing` down a column the first time a locale was
     * missing it, and `__()` returns the key it was given — truthy — so nothing
     * downstream could catch that.
     *
     * @param Space $space
     * @param string $key One of {@see TaskFieldTemplates::keys()}.
     * @param int $actorId
     * @return FieldDefinition
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function createFromTemplate(Space $space, string $key, int $actorId): FieldDefinition
    {
        $this->assertCanEdit((int) $space->id, $actorId);

        $template = TaskFieldTemplates::find($key);

        if ($template === null) {
            throw TaskRuleViolation::unknownFieldTemplate();
        }

        // access-checked: scoped to the space asserted above. One per board —
        // asked before the name, because a board whose Status has been renamed
        // to "Stage" would otherwise be told its name was free and then be
        // given a second one.
        $existing = FieldDefinition::where('space_id', $space->id)
            ->where('template_key', $key)
            ->first();

        if ($existing !== null) {
            throw TaskRuleViolation::templateAlreadyOnBoard((string) $existing->name);
        }

        $attributes = [
            'name' => __($template['name']),
            'type' => $template['type'],
            'template_key' => $key,
            'options' => $template['choices'] === [] ? null : array_map(
                static fn (array $choice): array => [
                    'label' => __($choice['label']),
                    'color' => $choice['color'],
                ],
                $template['choices']
            ),
        ];

        // ⚠️ THROUGH create(), never around it. That is where the name
        // collision, the type check and MAX_PER_SPACE live, and a template that
        // wrote its own row would be a second copy of all three — the twenty-
        // first field on a board, added by the one path that did not count.
        $field = $this->create($space, $attributes, $actorId);

        // ⚠️ AND THE KEY IS CHECKED TO HAVE LANDED, because the way it fails is
        // silent. Eloquent DROPS an attribute the table has no column for
        // rather than throwing — so between a deploy and its `migrate`, and in
        // any test fixture whose schema predates `template_key`, this would
        // write a field that looks right and is not templated at all. The fold
        // on My Tasks would then find nothing, "one per board" would stop
        // holding, and nothing anywhere would say why. Loud beats wrong.
        if (!$field->isTemplated()) {
            throw new \RuntimeException(
                'field_definitions.template_key is missing — run the pending migrations.'
            );
        }

        return $field;
    }

    /**
     * Rename a field, or change what it offers.
     *
     * ⚠️ THE TYPE IS NOT CHANGEABLE. Every stored value was validated against
     * the old one, so a switch would leave a column of strings that no longer
     * fit — and the honest alternatives are to delete them all or to keep
     * something invalid. Deleting the field and making another says the same
     * thing out loud, and the reader can see what it costs before they do it.
     *
     * @param FieldDefinition $field
     * @param array<string, mixed> $attributes name, options.
     * @param int $actorId
     * @return FieldDefinition
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function update(FieldDefinition $field, array $attributes, int $actorId): FieldDefinition
    {
        $this->assertCanEdit((int) $field->space_id, $actorId);

        $name = trim((string) ($attributes['name'] ?? ''));

        $this->assertNameIsFree((int) $field->space_id, $name, (int) $field->id);

        $field->name = $name;
        $relist = array_key_exists('options', $attributes);

        if ($relist) {
            // Encoded BEFORE anything is written: this is the call that refuses
            // an empty dropdown or too many choices, and a refusal must happen
            // while nothing has been deleted yet.
            $field->options = $this->encodeChoices((string) $field->type, $attributes['options']);
        }

        $field->updated_at = now();

        // ⚠️ THE DEFINITION IS SAVED FIRST, and the prune rides in the same
        // transaction. pruneOrphanedChoices() hard-deletes answers; doing it
        // before the save meant a failure between the two destroyed the values
        // while leaving the field still offering the choices they named — an
        // irreversible loss on a write that reported failure.
        DB::transaction(function () use ($field, $relist): void {
            $field->save();

            if ($relist) {
                // ⚠️ Values carrying a choice that no longer exists are
                // dropped. A select whose stored answer is not on its list
                // renders as blank in the drawer and as a stale string in the
                // list — two screens disagreeing about the same row.
                $this->pruneOrphanedChoices($field);
            }
        });

        return $field;
    }

    /**
     * Remove a field from a board, and every answer to it.
     *
     * @param FieldDefinition $field
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function delete(FieldDefinition $field, int $actorId): void
    {
        $this->assertCanEdit((int) $field->space_id, $actorId);

        // Explicit, not left to the FK: SQLite runs the unit suite with foreign
        // keys off by default, so a cascade proven in MySQL is not proven where
        // the tests run.
        FieldValue::where('field_id', $field->id)->delete();

        $field->delete();
    }

    /**
     * Put a board's fields in a given order.
     *
     * Ids that are not this board's are ignored rather than refused: the only
     * way to send one is to have a stale page open, and a reorder is not a
     * place to teach somebody that a field was deleted.
     *
     * ⚠️ PHASE 3 STAGE 2 DUAL WRITE. `rank` is rewritten alongside `position`
     * for exactly the ids this method already touches — see
     * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md. This receives
     * a whole ordered list, so the right rank for it is
     * {@see Rank::sequence()} spread across that SAME final arrangement, not
     * `create()`'s "after the last one" — the two representations can then
     * never disagree about the order this produces.
     *
     * @param Space $space
     * @param int[] $orderedIds
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function reorder(Space $space, array $orderedIds, int $actorId): void
    {
        $this->assertCanEdit((int) $space->id, $actorId);

        // access-checked: the space was asserted above and this reads only its
        // own definitions.
        $own = FieldDefinition::where('space_id', $space->id)
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        // ⚠️ FILTERED FIRST, THEN RANKED — see TaskSpaceService::
        // reorderSections()'s identical line for why: Rank::sequence() needs
        // the exact count of ids that will actually be written, or an id
        // ignored here would still consume a rank slot and every rank after
        // it would land one index off from the position it is meant to match.
        $kept = array_values(array_filter(
            $orderedIds,
            fn ($id): bool => in_array((int) $id, $own, true)
        ));

        $ranks = Rank::sequence(null, null, count($kept));

        foreach ($kept as $index => $id) {
            DB::table('field_definitions')
                ->where('id', (int) $id)
                ->update(['rank' => $ranks[$index], 'updated_at' => now()]);
        }

        // ⚠️ THE COLUMN ORDER IS THE LIST'S SHAPE, and this writes it through
        // the query builder — one statement per field, no model events. Same
        // reason setValue() announces; see announce().
        $this->announce(null, (int) $space->id);
    }

    /**
     * Every answer, for a set of tasks.
     *
     * One query for a whole board: the list view draws a column per field, and
     * asking per task would be a query per row.
     *
     * @param int[] $taskIds Tasks the caller has already scoped.
     * @return array<int, array<int, string>> [task_id => [field_id => value]]
     */
    public function valuesFor(array $taskIds): array
    {
        $taskIds = array_values(array_unique(array_map('intval', $taskIds)));

        if ($taskIds === []) {
            return [];
        }

        // access-checked: keyed by task ids the caller resolved through
        // Task::visibleTo(); this adds no rows they could not already read.
        $rows = FieldValue::whereIn('task_id', $taskIds)->get(['task_id', 'field_id', 'value']);

        $byTask = [];

        foreach ($rows as $row) {
            if ($row->value === null || $row->value === '') {
                continue;
            }

            $byTask[(int) $row->task_id][(int) $row->field_id] = (string) $row->value;
        }

        return $byTask;
    }

    /**
     * Every answer to a TEMPLATED field, folded onto one board's ids.
     *
     * ⚠️ THIS IS THE ONE READ IN THIS PRODUCT THAT CROSSES A BOARD BOUNDARY, and
     * it exists for one page. My Tasks lists the reader's own board beside work
     * assigned to them on boards their colleagues own; a field belongs to one
     * board, so that page has always drawn no field columns at all — leaving
     * the reader whose whole workload lands there with no way to ask what is in
     * progress.
     *
     * A template key is what makes the fold honest: two boards that both
     * pressed "Status" have SAID they mean the same thing. Nothing else is
     * folded, and two boards that both typed a "Stage" by hand stay apart.
     *
     * ⚠️ THE ANSWERS COME BACK UNDER THE CANONICAL ID — the id of the reader's
     * own board's field. Everything downstream (TaskSort, TaskGrouping, the
     * column plan, the list, the board) then works unchanged, because it only
     * ever sees one field id. The alternative was a second key shape,
     * `tfield.status`, parsed in three services that already share one parser.
     *
     * @param int[] $taskIds Tasks the caller has already scoped.
     * @param array<string, int> $canonical [template key => the field id to
     *        report answers under].
     * @return array<int, array<int, string>> [task_id => [canonical field id => value]]
     */
    public function valuesAcrossSpaces(array $taskIds, array $canonical): array
    {
        $taskIds = array_values(array_unique(array_map('intval', $taskIds)));

        if ($taskIds === [] || $canonical === []) {
            return [];
        }

        // Which definition, anywhere, carries one of these keys. Unscoped by
        // space on purpose: the TASKS are the scoped set, and a definition is
        // only ever reached here through an answer on one of them.
        $byKey = FieldDefinition::whereIn('template_key', array_keys($canonical))
            ->pluck('template_key', 'id');

        if ($byKey->isEmpty()) {
            return [];
        }

        // access-checked: keyed by task ids the caller resolved through
        // Task::visibleTo(); this adds no rows they could not already read.
        $rows = FieldValue::whereIn('task_id', $taskIds)
            ->whereIn('field_id', $byKey->keys()->all())
            ->get(['task_id', 'field_id', 'value']);

        $byTask = [];
        // ⚠️ THE WINNING ROW'S OWN FIELD ID, tracked beside the value so a
        // later row can be judged against it — several boards can answer the
        // same template_key for one task, and `$rows`' order is whatever
        // Postgres felt like. The reader's own board's answer (its field id
        // IS `$target`, the canonical one) always wins; failing that, the
        // lowest field id does — a stable order rather than "last row seen".
        $winner = [];

        foreach ($rows as $row) {
            if ($row->value === null || $row->value === '') {
                continue;
            }

            $key = (string) ($byKey[(int) $row->field_id] ?? '');
            $target = $canonical[$key] ?? null;

            if ($target === null) {
                continue;
            }

            $taskId = (int) $row->task_id;
            $fieldId = (int) $row->field_id;
            $current = $winner[$taskId][$target] ?? null;

            if ($current !== null && $current === $target) {
                continue; // Already holding the own-board answer — nothing beats it.
            }

            if ($current !== null && $fieldId !== $target && $fieldId >= $current) {
                continue; // Not the own board, and not a lower id than the one kept.
            }

            $byTask[$taskId][$target] = (string) $row->value;
            $winner[$taskId][$target] = $fieldId;
        }

        return $byTask;
    }

    /**
     * Every field id that answers the same question as a given one.
     *
     * ⚠️ THE FILTER IS THE ONE THING THE FOLD ABOVE CANNOT SERVE, because it
     * runs in SQL. {@see SpaceFilters::applyField()} matches
     * `task_field_values.field_id`, and the rows on My Tasks carry the OTHER
     * boards' ids — so the filter is handed this set and matches `whereIn`
     * instead. On a space board the set is the one id and the SQL is what it
     * always was.
     *
     * ⚠️ SCOPED TO SPACES THE CALLER RESOLVED. Field ids are global; without
     * the scope this would let a filter reach answers on a board the reader
     * cannot open — and while the tasks themselves are scoped elsewhere, a
     * filter is a place where "no rows" and "rows I may not see" must not be
     * distinguishable.
     *
     * @param iterable<object> $canonical The fields whose siblings are
     *        wanted — FieldDefinition rows, keyed however the caller likes.
     * @param int[] $spaceIds Spaces the reader can see.
     * @return array<int, array<int, int>> [canonical field id => sibling ids,
     *         the canonical one included]
     */
    public function templateSiblingIds(iterable $canonical, array $spaceIds): array
    {
        $wanted = [];

        foreach ($canonical as $field) {
            if ($field->isTemplated()) {
                $wanted[(string) $field->template_key] = (int) $field->id;
            }
        }

        if ($wanted === [] || $spaceIds === []) {
            return [];
        }

        // access-checked: restricted to the spaces the caller resolved through
        // Space::visibleTo().
        $rows = FieldDefinition::whereIn('template_key', array_keys($wanted))
            ->whereIn('space_id', array_values(array_unique(array_map('intval', $spaceIds))))
            ->get(['id', 'template_key']);

        $siblings = [];

        foreach ($wanted as $id) {
            $siblings[$id] = [$id];
        }

        foreach ($rows as $row) {
            $target = $wanted[(string) $row->template_key] ?? null;

            if ($target === null || (int) $row->id === $target) {
                continue;
            }

            $siblings[$target][] = (int) $row->id;
        }

        return $siblings;
    }

    /**
     * One task's fields and its answers, ready for the drawer.
     *
     * Definitions and values in one shape, because a field with no answer still
     * has to be drawn — an empty control is how it gets filled in.
     *
     * ⚠️ `$today` IS REQUIRED, AND IS THREADED — NEVER RESOLVED HERE. This used
     * to ask `readerToday()` for itself, the one call in this whole class, on
     * the theory that it is handed a Task and nothing about a reader. Both
     * callers hold one already: `TaskController::detailPayload()`'s own
     * `$readerNow`, and `TaskController::field()`, which now resolves one the
     * same way. Asking again here is exactly the shape `readerToday()`'s own
     * docblock warns against — two resolutions of one person's day on one
     * page — so the day is stated by the caller, per
     * dev-docs/2026-09-02-pijuapp-time-zones.md's rule.
     *
     * @param Task $task Resolved by the caller through the visibility scope.
     * @param Carbon $today The reader's own today — read for its CALENDAR DAY
     *        and nothing else, {@see display()}'s own contract.
     * @return array<int, array{id: int, name: string, type: string, choices: array<int, string>, value: string|null, display: string}>
     */
    public function forTask(Task $task, Carbon $today): array
    {
        $definitions = $this->definitionsFor((int) $task->space_id);

        if ($definitions->isEmpty()) {
            return [];
        }

        $values = $this->valuesFor([(int) $task->id])[(int) $task->id] ?? [];

        return $definitions->map(fn (FieldDefinition $field): array => [
            'id' => (int) $field->id,
            'name' => (string) $field->name,
            'type' => (string) $field->type,
            'choices' => $field->choices(),
            // ⚠️ A SEPARATE KEY, not choices-as-objects. The drawer builds its
            // <option> list off `choices`, and reshaping that array would have
            // been a change to the one thing every client of this payload
            // already reads.
            'choice_colors' => $field->choiceColors(),
            'value' => $values[(int) $field->id] ?? null,
            'display' => self::display((string) $field->type, $values[(int) $field->id] ?? null, $today),
            // What the ANSWER is drawn in, resolved here so the drawer, the
            // card and the list cell cannot each decide it differently.
            'color' => self::colorFor($field, $values[(int) $field->id] ?? null),
        ])->all();
    }

    /**
     * Answer a field, or clear the answer.
     *
     * @param Task $task
     * @param int $fieldId
     * @param string|null $value
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function setValue(Task $task, int $fieldId, ?string $value, int $actorId): void
    {
        // ⚠️ THE UNION, like every other write about a task: an editor on any
        // board it is on may answer that board's fields.
        if (!$this->access->canEditTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole((int) $task->space_id, $actorId, SpaceMember::ROLE_EDITOR);
        }

        // access-checked: the field has to belong to one of the boards THIS
        // task is on, which the caller resolved. That is also the check that
        // stops an id from an unrelated board being answered here.
        //
        // ⚠️ EVERY BOARD IT IS ON, NOT ONLY ITS HOME. A task can be on several
        // at once and each of them draws a column for its own fields; scoping
        // this to `tasks.space_id` would let a reader see a field in the drawer
        // on one board and be refused when they answered it.
        $field = FieldDefinition::where('id', $fieldId)
            ->whereIn('space_id', app(TaskSpaceLinkService::class)->linkedSpaceIds((int) $task->id))
            ->first();

        if ($field === null) {
            throw TaskRuleViolation::fieldBelongsToAnotherSpace();
        }

        $normalised = $this->normalise($field, $value);

        // ⚠️ READ BEFORE THE WRITE, and read as a plain column rather than
        // through the accessor: what the answer WAS is unreadable a statement
        // later, and it is half of the sentence the timeline draws.
        //
        // access-checked: the task and the field were both resolved above, and
        // this reads the one row that joins them.
        $was = DB::table('field_values')
            ->where('task_id', (int) $task->id)
            ->where('field_id', (int) $field->id)
            ->value('value');
        $was = $was === null ? null : (string) $was;

        if ($normalised === null) {
            // An empty answer is a deleted row — see the class comment.
            FieldValue::where('task_id', $task->id)->where('field_id', $field->id)->delete();

            // ⚠️ ONLY WHERE THERE WAS SOMETHING TO CLEAR. The drawer posts an
            // empty answer for a field nobody had filled in whenever a reader
            // opens the picker and closes it again, and a record saying "Marta
            // cleared Status" about a Status that was never set is a row that
            // makes the reader doubt the ones around it.
            if ($was !== null) {
                $this->events->fieldSet($task, $actorId, (int) $field->id, (string) $field->name, $was, null);
            }

            $this->announce($task);

            return;
        }

        // updateOrInsert, not updateOrCreate: this runs on MySQL and on SQLite,
        // and the unique key on (task_id, field_id) is what makes a
        // double-submit one row rather than two.
        DB::table('field_values')->updateOrInsert(
            ['task_id' => (int) $task->id, 'field_id' => (int) $field->id],
            ['value' => $normalised, 'updated_by' => $actorId, 'updated_at' => now()]
        );

        // ⚠️ ONLY WHERE THE ANSWER ACTUALLY MOVED, for the reason the clear
        // above gives: the drawer re-posts the value it already holds on every
        // pause, and a row per pause is a record nobody can read.
        if ($was !== $normalised) {
            $this->events->fieldSet($task, $actorId, (int) $field->id, (string) $field->name, $was, $normalised);
        }

        $this->announce($task);
    }

    /**
     * Tell the boards showing this task that one of its answers moved.
     *
     * ⚠️ BY HAND, BECAUSE NOTHING ELSE HERE IS ELOQUENT. Every other write in
     * the product reaches the live channel through a model event registered in
     * AppServiceProvider::watchTaskSpacesForLiveUpdates() — but a field answer
     * is written with `DB::table(...)->updateOrInsert()` and cleared with a mass
     * `->delete()` on a builder, both deliberately (one row on MySQL and on
     * SQLite alike, one statement for a whole subtree), and neither fires a
     * single model event. Without this a colleague changing a card's Status was
     * invisible on every other screen until somebody reloaded.
     *
     * ⚠️ AND IT IS A COLLECTOR, NOT A SEND. The broadcaster gathers touches and
     * flushes once when the request or the job ends, so a loop over a subtree's
     * answers is still one message per board.
     *
     * @param Task|null $task The task whose answer moved, where one did.
     * @param int|null $spaceId The board, for a change that is the board's own
     *        rather than any one task's — the column order.
     * @return void
     */
    private function announce(?Task $task, ?int $spaceId = null): void
    {
        $this->live->touch(
            $spaceId ?? ($task === null ? null : (int) $task->space_id),
            $task === null ? null : (int) $task->id
        );
    }

    /**
     * Copy every answer from one task onto another.
     *
     * Used by duplication. Both tasks must be in the same space — a copy that
     * landed somewhere else would be answering fields it cannot see.
     *
     * @param Task $from
     * @param Task $to
     * @param int $actorId
     * @return void
     */
    public function copyValues(Task $from, Task $to, int $actorId): void
    {
        if ((int) $from->space_id !== (int) $to->space_id) {
            return;
        }

        $values = $this->valuesFor([(int) $from->id])[(int) $from->id] ?? [];

        foreach ($values as $fieldId => $value) {
            DB::table('field_values')->updateOrInsert(
                ['task_id' => (int) $to->id, 'field_id' => (int) $fieldId],
                ['value' => $value, 'updated_by' => $actorId, 'updated_at' => now()]
            );
        }

        $this->announce($to);
    }

    /**
     * Drop the answers some tasks carried into a space where they mean nothing.
     *
     * ⚠️ Called on a cross-space move, for the moved task AND its whole
     * subtree. The alternative — leaving the rows — makes them invisible (the
     * new board does not draw those fields) and un-editable, and they reappear
     * if the task is ever moved back, stale by however long it was away.
     *
     * ⚠️ A THIN WRAPPER SINCE MULTI-HOMING. A task can be on several boards at
     * once and legitimately hold answers to each of their fields, so "the space
     * it is in now" is a set. A move is the case where that set has one member.
     *
     * @param int $spaceId The space they are in NOW.
     * @param int[] $taskIds The moved task and its descendants.
     * @return void
     */
    public function dropForeignValues(int $spaceId, array $taskIds): void
    {
        $this->dropValuesOutsideSpaces([$spaceId], $taskIds);
    }

    /**
     * Drop the answers that belong to no board these tasks are still on.
     *
     * ⚠️ A VALUE SURVIVES AS LONG AS ANY REMAINING SPACE OWNS ITS FIELD. That
     * is the whole difference multi-homing makes here: taking a task off one of
     * three boards must not discard the answers the other two are still drawing
     * a column for.
     *
     * ⚠️ AN EMPTY SET DELETES EVERYTHING, and that is deliberate rather than a
     * guard worth adding: the only caller that can reach it is a purge, where
     * the task is on no board because it no longer exists.
     *
     * One statement for the whole subtree: a move can carry hundreds of rows,
     * and a delete per task would be a query per row.
     *
     * @param int[] $spaceIds Every space the tasks are still on.
     * @param int[] $taskIds The task and its descendants.
     * @return void
     */
    public function dropValuesOutsideSpaces(array $spaceIds, array $taskIds): void
    {
        $taskIds = array_values(array_unique(array_map('intval', $taskIds)));

        if ($taskIds === []) {
            return;
        }

        $spaceIds = array_values(array_unique(array_map('intval', $spaceIds)));

        $keep = $spaceIds === []
            ? []
            : FieldDefinition::whereIn('space_id', $spaceIds)->pluck('id')->all();

        $query = FieldValue::whereIn('task_id', $taskIds);

        if ($keep !== []) {
            $query->whereNotIn('field_id', $keep);
        }

        $query->delete();
    }

    /**
     * A stored string, as it should be READ.
     *
     * ⚠️ STATIC, AND THE REASON SURVIVES THE CROSSING RATHER THAN EXPIRING
     * WITH IT. The reason used to be "so the list view can call it without
     * resolving the service for every cell" — `app.partials.list` and its
     * sibling partials, which go when `my-tasks.blade.php` does and `/mine`
     * stops answering Blade. What keeps the modifier is a caller on the other
     * side of that crossing: {@see \App\Services\MineWire} builds one `value`
     * per custom-field cell for the React list and calls this statically for
     * the identical reason the Blade cell did — per row, per field, with no
     * instance to hand. A Blade leaf and a props builder want the same thing
     * here, which is why the port did not cost this method its shape.
     *
     * ⚠️ NOT FULLY PURE, ON THE DATE BRANCH — and `$today` IS REQUIRED. This
     * read `readerToday()` for itself, on the theory that a stored answer and
     * a type are all it is handed; `readerToday()`'s own docblock names
     * {@see \App\Services\MineWire} as the cautionary tale for exactly that,
     * and `MineWire` was one of the four callers — a service holding the
     * reader's `$adminId` and its own `readerNow`, resolving one person's day
     * a second time, once per date cell, for an answer it already had. The
     * others ({@see \App\Services\TaskSort} aside) are Blade partials that
     * carry `$readerNow` on every path that draws them. So the day is stated
     * by the caller, per dev-docs/2026-09-02-pijuapp-time-zones.md's rule
     * that a caller who cannot name a day must not be handed the machine's.
     * A leaf with genuinely no reader in scope passes {@see \readerToday()},
     * and the leaves are Blade partials drawing a row on a path that carries
     * no `$readerNow` — each spells it `$readerNow ?? readerToday()` so the
     * fallback is visible at the call rather than hidden a layer down. That
     * set only shrinks: a partial retired as its page crosses to React takes
     * its leaf with it, so do not pin this note to whichever file is the
     * example today. {@see self::forTask()} takes `$today` from its own two
     * callers rather than resolving one itself, which is why no leaf is left
     * inside THIS class — {@see \SentientOS\Tests\Tasks\ReaderClockTest} greps
     * for a returning one. Every other branch stays a pure string transform.
     *
     * @param string $type
     * @param string|null $value
     * @param Carbon $today The reader's own today — read for its CALENDAR DAY
     *        and nothing else, {@see DueLabel::classify()}'s own contract.
     * @return string Empty when there is no answer.
     */
    public static function display(string $type, ?string $value, Carbon $today): string
    {
        if ($value === null || $value === '') {
            return '';
        }

        if ($type === FieldDefinition::TYPE_CHECKBOX) {
            return $value === '1' ? __('app.field_yes') : __('app.field_no');
        }

        if ($type === FieldDefinition::TYPE_DATE) {
            return DueLabel::for($value, $today) ?: $value;
        }

        return $value;
    }

    /**
     * The colour one stored answer is drawn in, or '' for none.
     *
     * Static beside {@see display()} and for the same reason: a list draws this
     * once per row per column, and resolving a service for every cell is a
     * container lookup per cell.
     *
     * ⚠️ ONLY A SELECT HAS ONE. A colour is a property of a fixed vocabulary —
     * there is nowhere to hang one on free text, a number or a date, and a
     * checkbox already says its two states with a shape.
     *
     * @param FieldDefinition $field
     * @param string|null $value
     * @return string A six-digit hex, or '' when the answer has no colour.
     */
    public static function colorFor(FieldDefinition $field, ?string $value): string
    {
        if ($value === null || $value === '' || $field->type !== FieldDefinition::TYPE_SELECT) {
            return '';
        }

        return $field->choiceColors()[$value] ?? '';
    }

    /**
     * Every field that colours at least one of its choices, keyed by id.
     *
     * ⚠️ BUILT ONCE PER SCREEN. `choiceColors()` decodes the definition's JSON,
     * and a board draws a hundred cards and a calendar a hundred chips — asking
     * per tile would be that decode once per tile per field. Pair it with
     * {@see colouredAnswers()}, which takes the map rather than the
     * definitions.
     *
     * @param iterable<object> $definitions FieldDefinition rows.
     * @return array<int, array{name: string, colors: array<string, string>}>
     */
    public static function colourMap(iterable $definitions): array
    {
        $map = [];

        foreach ($definitions as $definition) {
            $colors = $definition->choiceColors();

            if ($colors !== []) {
                $map[(int) $definition->id] = [
                    'name' => (string) $definition->name,
                    'colors' => $colors,
                ];
            }
        }

        return $map;
    }

    /**
     * One task's answers that carry a colour, ready to draw as chips.
     *
     * ⚠️ COLOURED ONLY, and that is the rule every tile in this product follows.
     * A card or a chip printing every custom field is a spreadsheet on a 300px
     * column — which is why the list draws them and neither of the others ever
     * did. A colour is the board saying out loud that this one is worth seeing
     * without reading, so it is the board's own answer to what belongs on a
     * tile, and it is self-limiting.
     *
     * @param array<int, array{name: string, colors: array<string, string>}> $colourMap
     *        {@see colourMap()}.
     * @param array<int, string> $answers [field id => value] for ONE task.
     * @return array<int, array{name: string, value: string, color: string}>
     */
    public static function colouredAnswers(array $colourMap, array $answers): array
    {
        $chips = [];

        foreach ($colourMap as $fieldId => $field) {
            $answer = $answers[$fieldId] ?? null;

            if ($answer === null || $answer === '' || !isset($field['colors'][$answer])) {
                continue;
            }

            $chips[] = [
                'name' => $field['name'],
                'value' => (string) $answer,
                'color' => $field['colors'][$answer],
            ];
        }

        return $chips;
    }

    /**
     * A submitted value as it should be STORED, or null to clear it.
     *
     * @param FieldDefinition $field
     * @param string|null $value
     * @return string|null
     * @throws TaskRuleViolation
     */
    private function normalise(FieldDefinition $field, ?string $value): ?string
    {
        $trimmed = trim((string) ($value ?? ''));

        if ($trimmed === '') {
            return null;
        }

        switch ($field->type) {
            case FieldDefinition::TYPE_NUMBER:
                // Comma decimals, because half the people using this type them:
                // "1,5" is one and a half on an Italian keyboard.
                $candidate = str_replace(',', '.', $trimmed);

                if (!is_numeric($candidate)) {
                    throw TaskRuleViolation::fieldValueWrongType((string) $field->name, $field->type);
                }

                // Trailing zeroes dropped so "1.50" and "1.5" are one value
                // rather than two that sort and group apart.
                return rtrim(rtrim(sprintf('%.6F', (float) $candidate), '0'), '.') ?: '0';

            case FieldDefinition::TYPE_DATE:
                $day = substr($trimmed, 0, 10);

                // Round-tripped: Carbon and strtotime both ROLL OVER rather
                // than refusing, so '2026-13-45' would be stored as though
                // somebody meant February.
                $parts = explode('-', $day);

                if (count($parts) !== 3 || !checkdate((int) $parts[1], (int) $parts[2], (int) $parts[0])) {
                    throw TaskRuleViolation::fieldValueWrongType((string) $field->name, $field->type);
                }

                return $day;

            case FieldDefinition::TYPE_CHECKBOX:
                // Anything truthy is a tick; the stored form is always '1'.
                return in_array(mb_strtolower($trimmed), ['1', 'true', 'yes', 'on'], true) ? '1' : null;

            case FieldDefinition::TYPE_SELECT:
                if (!in_array($trimmed, $field->choices(), true)) {
                    throw TaskRuleViolation::fieldChoiceNotOffered((string) $field->name);
                }

                return $trimmed;

            default:
                return mb_substr($trimmed, 0, 255);
        }
    }

    /**
     * The choices for a select, as they should be stored.
     *
     * @param string $type
     * @param mixed $options An array of strings, or a newline-separated string.
     * @return string|null JSON, or null for every type that has no choices.
     * @throws TaskRuleViolation
     */
    private function encodeChoices(string $type, $options): ?string
    {
        if ($type !== FieldDefinition::TYPE_SELECT) {
            return null;
        }

        if (is_string($options)) {
            $options = preg_split('/\r\n|\r|\n/', $options) ?: [];
        }

        if (!is_array($options)) {
            $options = [];
        }

        $labels = [];
        $colors = [];

        foreach ($options as $choice) {
            // ⚠️ TWO SHAPES IN. A string is what the API and every older client
            // sends; `{label, color}` is what the settings screen's row editor
            // sends. Both are one choice, and the fork is here rather than in
            // the request class so that a hand-written POST cannot reach the
            // encoder through a path the browser does not use.
            if (is_array($choice)) {
                $clean = isset($choice['label']) && is_scalar($choice['label'])
                    ? trim((string) $choice['label'])
                    : '';
                $color = isset($choice['color']) && is_scalar($choice['color'])
                    ? trim((string) $choice['color'])
                    : '';
            } elseif (is_scalar($choice)) {
                $clean = trim((string) $choice);
                $color = '';
            } else {
                continue;
            }

            // ⚠️ TRUNCATED BEFORE THE DUPLICATE CHECK, not after. Comparing the
            // full strings and cutting them afterwards let two choices sharing
            // their first 60 characters both through, to be stored as the same
            // label — a dropdown offering one word twice, with the second
            // choice's colour written over the first's.
            $clean = mb_substr($clean, 0, 60);

            // Duplicates dropped rather than refused: two identical choices in
            // a dropdown are indistinguishable to the reader, so the second is
            // not a thing they could have meant.
            if ($clean === '' || in_array($clean, $labels, true)) {
                continue;
            }

            $labels[] = $clean;

            // ⚠️ A SIX-DIGIT HEX OR NOTHING, checked here and re-checked where
            // it reaches a `style` attribute. Blade escapes the quotes; it does
            // not stop a semicolon from opening a second declaration. Anything
            // else is dropped rather than refused — a colour is the shortcut,
            // the label is the point, and losing the shortcut must not lose the
            // choice.
            if (preg_match('/^#[0-9a-fA-F]{6}$/', $color) === 1) {
                $colors[$clean] = $color;
            }
        }

        if ($labels === []) {
            throw TaskRuleViolation::selectNeedsChoices();
        }

        if (count($labels) > self::MAX_CHOICES) {
            throw TaskRuleViolation::tooManyChoices(self::MAX_CHOICES);
        }

        // ⚠️ THE PLAIN ARRAY IS STILL WRITTEN WHERE NOTHING IS COLOURED. Every
        // board that has never opened the swatch keeps byte-for-byte the JSON
        // it had, so nothing reading that column had to be told that choices
        // grew a second half — and a diff of the table stays readable.
        if ($colors === []) {
            return json_encode(array_values($labels));
        }

        return json_encode(array_map(
            static fn (string $label): array => ['label' => $label, 'color' => $colors[$label] ?? null],
            array_values($labels)
        ));
    }

    /**
     * Delete answers naming a choice this field no longer offers.
     *
     * @param FieldDefinition $field
     * @return void
     */
    private function pruneOrphanedChoices(FieldDefinition $field): void
    {
        if ($field->type !== FieldDefinition::TYPE_SELECT) {
            return;
        }

        $choices = $field->choices();

        $query = FieldValue::where('field_id', $field->id);

        if ($choices !== []) {
            $query->whereNotIn('value', $choices);
        }

        $query->delete();
    }

    /**
     * Two fields on one board may not share a name.
     *
     * Not a database key: the comparison is case-insensitive, and MySQL's
     * collation would make "Stage" and "stage" the same while SQLite's would
     * not — so the rule is enforced where it can behave the same in both.
     *
     * ⚠️ AND FOLDED WITH {@see TextFold}, NOT A BARE `mb_strtolower()`
     * NEEDLE AGAINST `LOWER(name)` — the same "enforced in code, not the
     * database" move one paragraph up, needed again one layer down because
     * PHP's fold and PostgreSQL's `lower()` are themselves two different case
     * tables. U+0130 `İ` — the dotted capital I of Turkish and Azerbaijani,
     * ordinary in a field name — folds to `i` + U+0307 under `mb_strtolower()`
     * and to a plain `i` under `lower()`, so a needle folded the PHP way could
     * never equal `LOWER(name)` for a field already carrying it: two fields
     * reading `İstanbul` and `İSTANBUL` — the same name under `lower()`, which
     * is exactly what this guard exists to catch — both passed it. `TextFold`
     * is the fold that agrees with `lower()`, swept codepoint by codepoint
     * against the live cluster by
     * {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}.
     *
     * @param int $spaceId
     * @param string $name
     * @param int|null $ignoreId The field being renamed, which is allowed to
     *        keep its own name.
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertNameIsFree(int $spaceId, string $name, ?int $ignoreId): void
    {
        if ($name === '') {
            throw TaskRuleViolation::fieldNeedsAName();
        }

        // access-checked: scoped to a space the caller asserted edit rights on.
        $exists = FieldDefinition::where('space_id', $spaceId)
            ->when($ignoreId !== null, fn ($query) => $query->where('id', '!=', $ignoreId))
            ->whereRaw(TextFold::sql('name') . ' = ?', [TextFold::fold($name)])
            ->exists();

        if ($exists) {
            throw TaskRuleViolation::duplicateField($name);
        }
    }

    /**
     * @param string $type
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertType(string $type): void
    {
        if (!in_array($type, FieldDefinition::TYPES, true)) {
            throw TaskRuleViolation::unknownFieldType();
        }
    }

    /**
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEdit(int $spaceId, int $actorId): void
    {
        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }
}

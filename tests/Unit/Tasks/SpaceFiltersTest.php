<?php

namespace Tests\Unit\Tasks;

use App\Services\SpaceFilters;
use App\Services\TaskSort;
use App\Services\ViewState;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The filter bar's state comes out of a URL, so every wrong shape has to land
 * on a valid filter.
 *
 * ⚠️ The failure that matters here is NOT a 500. It is a board that silently
 * shows nothing because a typo in the query string was read as a real filter —
 * indistinguishable, on screen, from a board somebody emptied. Junk therefore
 * means "no filter", never "match nothing".
 */
final class SpaceFiltersTest extends TestCase
{
    public function testAnEmptyQueryFiltersNothing(): void
    {
        $filters = SpaceFilters::from([]);

        $this->assertNull($filters->assignee);
        $this->assertNull($filters->priority);
        $this->assertFalse($filters->hideDone);
        $this->assertFalse($filters->isActive());

        // ⚠️ NOT '' ANY MORE. Every caller of toQuery() is a control saying
        // "here is the whole state, after my change", and a URL carrying
        // nothing is the one ViewState answers from storage — so a control that
        // emptied the filters used to be undone by its own page load. The empty
        // state is spelled out loud instead. {@see ViewState::query()}.
        $this->assertSame('?' . ViewState::RESET . '=1', $filters->toQuery());
    }

    #[DataProvider('junkAssigneeProvider')]
    public function testJunkInTheAssigneeIsNoFilterRatherThanAnImpossibleOne($raw): void
    {
        $this->assertNull(SpaceFilters::from(['assignee' => $raw])->assignee);
    }

    public static function junkAssigneeProvider(): array
    {
        return [
            'empty' => [''],
            'zero' => ['0'],
            'negative' => ['-4'],
            'decimal' => ['3.5'],
            'hex' => ['0x1f'],
            'words' => ['everyone'],
            // ?assignee[]=1 — a shape a form never sends and a URL always can.
            'an array' => [['1']],
            'null' => [null],
        ];
    }

    /**
     * "07" and "7" are one filter, so they have to come out as one value: the
     * picker compares this against its option values as strings, and an
     * un-normalised "07" would filter the board while the select read "Anyone".
     */
    public function testALeadingZeroIsNormalisedRatherThanKeptOrRefused(): void
    {
        $this->assertSame('7', SpaceFilters::from(['assignee' => '07'])->assignee);
        $this->assertSame('7', SpaceFilters::from(['assignee' => '7'])->assignee);
    }

    public function testTheTwoNamedAssigneesSurvive(): void
    {
        $this->assertSame('me', SpaceFilters::from(['assignee' => 'me'])->assignee);
        $this->assertSame('none', SpaceFilters::from(['assignee' => 'none'])->assignee);
    }

    public function testOnlyARealPriorityIsAFilter(): void
    {
        $this->assertSame('urgent', SpaceFilters::from(['priority' => 'urgent'])->priority);
        $this->assertNull(SpaceFilters::from(['priority' => 'URGENT'])->priority);
        $this->assertNull(SpaceFilters::from(['priority' => 'critical'])->priority);
    }

    /**
     * The checkbox sends `hide` or nothing at all, so anything else is nothing.
     */
    public function testCompletedTasksAreHiddenOnlyByTheExactValue(): void
    {
        $this->assertTrue(SpaceFilters::from(['done' => 'hide'])->hideDone);
        $this->assertFalse(SpaceFilters::from(['done' => '1'])->hideDone);
        $this->assertFalse(SpaceFilters::from(['done' => 'on'])->hideDone);
        $this->assertFalse(SpaceFilters::from([])->hideDone);
    }

    public function testTheQueryStringRoundTripsThroughFromAgain(): void
    {
        $filters = SpaceFilters::from(['assignee' => 'me', 'priority' => 'high', 'done' => 'hide']);
        $query = $filters->toQuery();

        parse_str(ltrim($query, '?'), $parsed);
        $again = SpaceFilters::from($parsed);

        $this->assertSame('me', $again->assignee);
        $this->assertSame('high', $again->priority);
        $this->assertTrue($again->hideDone);
    }

    /**
     * Every link out of a filtered view carries the filters, or switching from
     * Board to List silently widens what is on screen.
     */
    public function testTheCallersOwnParametersRideAlong(): void
    {
        $query = SpaceFilters::from(['priority' => 'low'])->toQuery(['view' => 'calendar', 'month' => '2026-09']);

        parse_str(ltrim($query, '?'), $parsed);

        $this->assertSame(
            ['priority' => 'low', 'view' => 'calendar', 'month' => '2026-09'],
            $parsed
        );
    }

    public function testAnExplicitNullDropsAFilterFromTheLink(): void
    {
        $query = SpaceFilters::from(['priority' => 'low'])->toQuery(['priority' => null]);

        // Dropped, and the resulting emptiness said out loud — see the note in
        // testAnEmptyQueryFiltersNothing above. This IS the case that motivates
        // it: a chip turning itself off on a board with no order left.
        $this->assertSame('?' . ViewState::RESET . '=1', $query);
        $this->assertArrayNotHasKey('priority', $this->parsed($query));
    }

    /**
     * @param string $query A '?'-prefixed query string.
     * @return array<string, mixed>
     */
    private function parsed(string $query): array
    {
        $parsed = [];
        parse_str(ltrim($query, '?'), $parsed);

        return $parsed;
    }

    public function testAnyOneFilterCountsAsActive(): void
    {
        $this->assertTrue(SpaceFilters::from(['assignee' => 'none'])->isActive());
        $this->assertTrue(SpaceFilters::from(['priority' => 'low'])->isActive());
        $this->assertTrue(SpaceFilters::from(['done' => 'hide'])->isActive());
    }

    public function testASearchTermIsTrimmed(): void
    {
        $this->assertSame('books', SpaceFilters::from(['q' => '  books  '])->search);
    }

    public function testAnEmptySearchIsNoSearch(): void
    {
        // Not an empty result: an empty box means the reader has not searched.
        $this->assertNull(SpaceFilters::from(['q' => '   '])->search);
        $this->assertNull(SpaceFilters::from(['q' => ''])->search);
        $this->assertNull(SpaceFilters::from([])->search);
    }

    public function testASearchIsBoundedInCharactersNotBytes(): void
    {
        // mb_substr, so a multi-byte character is not cut in half into a byte
        // sequence MySQL cannot match and PHP cannot print.
        $term = str_repeat('è', SpaceFilters::MAX_SEARCH + 40);
        $parsed = (string) SpaceFilters::from(['q' => $term])->search;

        $this->assertSame(SpaceFilters::MAX_SEARCH, mb_strlen($parsed));
        $this->assertSame($parsed, mb_convert_encoding($parsed, 'UTF-8', 'UTF-8'));
    }

    public function testAnArrayQueryIsNoSearch(): void
    {
        $this->assertNull(SpaceFilters::from(['q' => ['a']])->search);
    }

    /**
     * ⚠️ THE SEARCH TRAVELS LIKE A FILTER AND IS NOT COUNTED AS ONE. It stopped
     * being the panel's first field and became the toolbar's own control, with
     * the words visible in it and a ✕ beside them — so a button reading
     * "1 filter" next to it is one control claiming another's work, and that
     * button's Clear was emptying a search nobody had pointed it at.
     */
    public function testASearchTravelsInLinksWithoutCountingAsAFilter(): void
    {
        $filters = SpaceFilters::from(['q' => 'books']);

        $this->assertFalse($filters->isActive());
        $this->assertSame(0, $filters->activeCount());
        parse_str(ltrim($filters->toQuery(['view' => 'list']), '?'), $parsed);
        $this->assertSame(['q' => 'books', 'view' => 'list'], $parsed);
    }

    /**
     * And it does not hide a filter that IS on, nor add to its count.
     */
    public function testASearchDoesNotChangeTheCountOfTheFiltersBesideIt(): void
    {
        $filters = SpaceFilters::from(['q' => 'books', 'priority' => 'low']);

        $this->assertTrue($filters->isActive());
        $this->assertSame(1, $filters->activeCount());
        $this->assertSame('books', $filters->search);
    }
    /**
     * ⚠️ THE SAME THREE SHAPES OVER TWO COLUMNS. The assignee and the creator
     * are one reader, because writing it twice is how "07" comes to be
     * normalised on one of them and not the other — and the picker compares
     * these against option values as STRINGS, so an un-normalised "07" would
     * filter the board while the select still read "Anyone".
     */
    public function testTheCreatorIsReadLikeTheAssignee(): void
    {
        $this->assertSame('me', SpaceFilters::from(['creator' => 'me'])->creator);
        $this->assertSame('none', SpaceFilters::from(['creator' => 'none'])->creator);
        $this->assertSame('7', SpaceFilters::from(['creator' => '07'])->creator);
        $this->assertNull(SpaceFilters::from(['creator' => '0'])->creator);
        $this->assertNull(SpaceFilters::from(['creator' => '3.5'])->creator);
        $this->assertNull(SpaceFilters::from(['creator' => ['me']])->creator);
    }

    /**
     * ⚠️ EACH COLUMN IS ASKED ONLY WHAT IT CAN ANSWER. `created_at` is written
     * on every row, so "no date" there is a control that can only ever mean
     * "nothing"; a deadline can be late and a timestamp the database wrote
     * cannot.
     */
    public function testEachDateFilterKeepsOnlyItsOwnVocabulary(): void
    {
        $this->assertSame('overdue', SpaceFilters::from(['due' => 'overdue'])->due);
        $this->assertSame('none', SpaceFilters::from(['due' => 'none'])->due);

        // Not a question a creation stamp can be asked.
        $this->assertNull(SpaceFilters::from(['created' => 'overdue'])->created);
        $this->assertNull(SpaceFilters::from(['created' => 'none'])->created);
        $this->assertSame('week', SpaceFilters::from(['created' => 'week'])->created);
        $this->assertNull(SpaceFilters::from(['modified' => 'set'])->modified);

        // completed_at IS nullable, so it keeps both.
        $this->assertSame('none', SpaceFilters::from(['completed' => 'none'])->completed);
        $this->assertSame('set', SpaceFilters::from(['completed' => 'set'])->completed);

        $this->assertNull(SpaceFilters::from(['due' => 'yesterday'])->due);
    }

    /**
     * ⚠️ ALL THREE OR NONE. A field with no value asked of it is not a filter,
     * and a value with no field is a value about nothing — either half alone
     * would ride in the URL forever, counted on the button as a filter the
     * reader can neither see nor clear.
     *
     * ⚠️ AND THE FIELD HAS TO BE ONE THIS BOARD DEFINES. Field ids are global
     * and fields belong to one board, so an id from another one would narrow
     * this board to nothing at all.
     */
    public function testACustomFieldFilterNeedsAFieldThisBoardDefinesAndAValue(): void
    {
        $types = [3 => 'select', 4 => 'text'];

        $set = SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'], $types);
        $this->assertSame(3, $set->field);
        $this->assertSame('Blocked', $set->fieldValue);
        $this->assertSame('select', $set->fieldType);
        $this->assertSame(1, $set->activeCount());

        // Half a filter is no filter.
        $this->assertNull(SpaceFilters::from(['field' => '3'], $types)->field);
        $this->assertNull(SpaceFilters::from(['fv' => 'Blocked'], $types)->fieldValue);
        $this->assertNull(SpaceFilters::from(['field' => '3', 'fv' => '  '], $types)->field);

        // Another board's field, and a page that spans boards and passes none.
        $this->assertNull(SpaceFilters::from(['field' => '9', 'fv' => 'Blocked'], $types)->field);
        $this->assertNull(SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'])->field);
    }

    /**
     * ⚠️ THE SET THE SQL MATCHES ON IS NOT THE ID IN THE URL. My tasks folds
     * every board's Status onto the reader's own field id for the column, the
     * order and the grouping — all three read answers this controller resolved
     * in PHP — but the filter runs in SQL against `task_field_values.field_id`,
     * and those rows carry each board's OWN id. One id there would have
     * narrowed the page to the reader's personal board while calling itself
     * "Status is Blocked".
     */
    public function testAFieldFilterMatchesEveryBoardAnsweringTheSameQuestion(): void
    {
        $types = [3 => 'select'];

        // A space board hands no siblings: the set is the one id, which is
        // exactly the SQL this always compiled to.
        $alone = SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'], $types);
        $this->assertSame(3, $alone->field);
        $this->assertSame([3], $alone->fieldIds);

        // My tasks hands one id per board, and the canonical one stays the id
        // the control shows as selected and the id that rides in the URL.
        $folded = SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'], $types, [3 => [3, 7, 11]]);
        $this->assertSame(3, $folded->field);
        $this->assertSame([3, 7, 11], $folded->fieldIds);
        $this->assertSame('?field=3&fv=Blocked', $folded->toQuery());

        // Siblings for a field nobody asked about change nothing.
        $other = SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'], $types, [9 => [9, 12]]);
        $this->assertSame([3], $other->fieldIds);

        // And no field is no set at all — never a set of one null.
        $this->assertSame([], SpaceFilters::from([], $types, [3 => [3, 7]])->fieldIds);
    }

    /**
     * ⚠️ ONE LIST, NOT TWO PARALLEL CHAINS. isActive() and activeCount() read
     * the same array, because a filter added to one and not the other is a
     * board that is filtered without saying so — and the field and its value
     * count ONCE between them, or the button overstates every board that uses
     * fields.
     *
     * ⚠️ TWELVE PARAMETERS TRAVEL AND ELEVEN ARE COUNTED. `q` is the twelfth:
     * it narrows the board and rides in every link, and the panel does not
     * claim it, because the toolbar's search box is showing those words with a
     * ✕ of its own.
     */
    public function testTheCountAndTheLinksAgreeAboutEveryFilter(): void
    {
        $filters = SpaceFilters::from([
            'assignee' => 'me',
            'creator' => 'none',
            'priority' => 'high',
            'label' => '4',
            'q' => 'books',
            'done' => 'hide',
            'due' => 'overdue',
            'created' => 'week',
            'modified' => 'month',
            'completed' => 'set',
            'space' => '8',
            'field' => '3',
            'fv' => 'Blocked',
        ], [3 => 'select']);

        $this->assertTrue($filters->isActive());
        $this->assertSame(11, $filters->activeCount());

        parse_str(ltrim($filters->toQuery(['view' => 'list']), '?'), $carried);

        $this->assertSame([
            'assignee' => 'me',
            'creator' => 'none',
            'priority' => 'high',
            'label' => '4',
            'q' => 'books',
            'done' => 'hide',
            'due' => 'overdue',
            'created' => 'week',
            'modified' => 'month',
            'completed' => 'set',
            'space' => '8',
            'field' => '3',
            'fv' => 'Blocked',
            'view' => 'list',
        ], $carried);
    }

    /**
     * The board filter is inert on a space page and only drawn where it can
     * mean something — but it must still be READ everywhere, or a link from My
     * tasks would widen the moment it landed.
     */
    public function testTheSpaceFilterIsAPositiveIdOrNothing(): void
    {
        $this->assertSame(8, SpaceFilters::from(['space' => '8'])->space);
        $this->assertNull(SpaceFilters::from(['space' => '0'])->space);
        $this->assertNull(SpaceFilters::from(['space' => 'mine'])->space);
        $this->assertNull(SpaceFilters::from([])->space);
    }
    /**
     * ⚠️ THE CONDITION IS ITS OWN PARAMETER, and that is what let the panel
     * OFFER it. "Has an answer" and "No answer" are not values a field can
     * hold — they ask whether it holds one — and while they shared `?fv=` the
     * only way to reach either was to type the word into the value box, which
     * also reserved both words against every text field on the board.
     */
    public function testTheFieldConditionIsItsOwnParameterAndClearsTheValue(): void
    {
        $types = [3 => 'select'];

        $answered = SpaceFilters::from(['field' => '3', 'fvop' => 'set'], $types);

        $this->assertSame(3, $answered->field);
        $this->assertSame('set', $answered->fieldOp);
        $this->assertNull($answered->fieldValue);
        $this->assertSame('select', $answered->fieldType);
        $this->assertSame(1, $answered->activeCount());

        $empty = SpaceFilters::from(['field' => '3', 'fvop' => 'none'], $types);
        $this->assertSame('none', $empty->fieldOp);

        // Still needs a field to be about.
        $this->assertNull(SpaceFilters::from(['fvop' => 'set'], $types)->fieldOp);
        // And a condition this filter has no meaning for is no condition — the
        // value beside it is then what the filter is.
        $loose = SpaceFilters::from(['field' => '3', 'fvop' => 'maybe', 'fv' => 'Blocked'], $types);
        $this->assertNull($loose->fieldOp);
        $this->assertSame('Blocked', $loose->fieldValue);
    }

    /**
     * ⚠️ THE CONDITION WINS AND THE VALUE DOES NOT RIDE ALONG. Both arriving
     * together is a URL the panel cannot produce — the script disables the
     * value box the moment a condition is chosen — so it is hand-edited, and
     * answering it with "answered AND says exactly this" would invent a third
     * question neither parameter asked. It must also not survive in the links
     * out of the page, or changing the condition back would resurrect it.
     */
    public function testAConditionBeatsAValueAndDropsItFromEveryLink(): void
    {
        $filters = SpaceFilters::from(
            ['field' => '3', 'fvop' => 'none', 'fv' => 'Blocked'],
            [3 => 'select']
        );

        $this->assertSame('none', $filters->fieldOp);
        $this->assertNull($filters->fieldValue);
        $this->assertSame(1, $filters->activeCount());

        parse_str(ltrim($filters->toQuery(), '?'), $carried);
        $this->assertSame(['field' => '3', 'fvop' => 'none'], $carried);
    }

    /**
     * ⚠️ AND "set" IS AN ORDINARY WORD AGAIN. It was reserved while the two
     * shared a parameter, so a board with a "Status" field could never be
     * filtered to the tasks whose status literally says it.
     */
    public function testTheOldReservedWordsAreOrdinaryValuesNow(): void
    {
        $filters = SpaceFilters::from(['field' => '3', 'fv' => 'set'], [3 => 'text']);

        $this->assertNull($filters->fieldOp);
        $this->assertSame('set', $filters->fieldValue);
    }

    /**
     * ⚠️ NOTHING NARROWS AN UNFILTERED PAGE, which is most page loads. The
     * browser reads this list on every save to decide whether the edit it just
     * made could have taken the row off the page; a non-empty answer here on a
     * page showing everything is a view that throws the reader's place away for
     * nothing.
     */
    public function testAnUnfilteredPageNarrowsOnNothing(): void
    {
        $this->assertSame([], SpaceFilters::from([])->narrowedFacts());
    }

    /**
     * ⚠️ THE FACTS, NOT THE PARAMETERS, and the three that differ are the whole
     * point of the method: `q` is a question about the title, `done` and
     * `completed` are two questions about one stamp, and a custom field is
     * `field.<id>`. resort.js matches these against the `data-` attributes a
     * row states — TaskSort's vocabulary — so a name that travelled from
     * toArray() instead would watch attributes no row carries.
     */
    public function testTheFactsAreTaskSortKeysRatherThanQueryParameters(): void
    {
        $this->assertSame(['title'], SpaceFilters::from(['q' => 'invoice'])->narrowedFacts());
        $this->assertSame(['completed'], SpaceFilters::from(['done' => 'hide'])->narrowedFacts());
        $this->assertSame(
            ['completed'],
            SpaceFilters::from(['completed' => 'week'])->narrowedFacts()
        );
        // ⚠️ ONCE, not twice. Two filters over one stamp are one attribute to
        // watch, and a duplicate would make resort.js compare it twice.
        $this->assertSame(
            ['completed'],
            SpaceFilters::from(['done' => 'hide', 'completed' => 'week'])->narrowedFacts()
        );
    }

    /**
     * Every dimension the panel offers is watched, because every one of them
     * can stop being true while the reader is looking at the row.
     */
    public function testEveryDimensionSetIsNamed(): void
    {
        $filters = SpaceFilters::from([
            'assignee' => 'me',
            'creator' => '4',
            'priority' => 'urgent',
            'label' => '2',
            'q' => 'invoice',
            'done' => 'hide',
            'due' => 'week',
            'created' => 'week',
            'modified' => 'week',
            'space' => '9',
        ]);

        $this->assertEqualsCanonicalizing(
            ['title', 'due', 'priority', 'assignee', 'creator', 'label', 'space', 'created', 'modified', 'completed'],
            $filters->narrowedFacts()
        );
    }

    /**
     * ⚠️ A HALF-SET FIELD NARROWS NOTHING, and it never reaches this method:
     * {@see SpaceFilters::from()} drops a field named with neither a condition
     * nor a value. Pinned here because the consequence if it ever stopped being
     * dropped is invisible — the view would redraw itself every time anybody
     * answered that field on any row.
     */
    public function testAFieldWithNoQuestionIsNotWatched(): void
    {
        $named = SpaceFilters::from(['field' => '3'], [3 => 'text']);

        $this->assertNull($named->field);
        $this->assertSame([], $named->narrowedFacts());

        $this->assertSame(
            ['field.3'],
            SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'], [3 => 'text'])->narrowedFacts()
        );
        $this->assertSame(
            ['field.3'],
            SpaceFilters::from(['field' => '3', 'fvop' => 'none'], [3 => 'select'])->narrowedFacts()
        );
    }

    /**
     * ⚠️ EVERY DEFINITION THAT ANSWERS THE SAME QUESTION, which on a page
     * spanning boards is one id per board — the set the SQL matches on. A row
     * drawn from another board states ITS field's id in `data-fields`, so
     * naming only the id the URL carries would watch an attribute that row does
     * not have.
     */
    public function testATemplatedFieldIsWatchedOnEveryBoardItLivesOn(): void
    {
        $filters = SpaceFilters::from(
            ['field' => '3', 'fv' => 'Blocked'],
            [3 => 'text'],
            [3 => [3, 11, 24]]
        );

        $this->assertSame(['field.3', 'field.11', 'field.24'], $filters->narrowedFacts());
    }


    public function testKindIsReadOnlyFromTaskTypesAndRoundTrips(): void
    {
        $this->assertSame('milestone', SpaceFilters::from(['kind' => 'milestone'])->kind);
        $this->assertNull(SpaceFilters::from(['kind' => 'epic'])->kind);
        $this->assertNull(SpaceFilters::from([])->kind);
        $this->assertSame('approval', SpaceFilters::from(['kind' => 'approval'])->toArray()['kind']);
        $this->assertSame(1, SpaceFilters::from(['kind' => 'approval'])->activeCount());
        $this->assertSame(['kind'], SpaceFilters::from(['kind' => 'approval'])->narrowedFacts());
        $this->assertSame('kind', SpaceFilters::FACT_FOR['kind']);
    }

    /**
     * ⚠️ THE TRANSLATION IS PINNED TO THE DIMENSIONS, IN BOTH DIRECTIONS —
     * the arrangement {@see \SentientOS\Tests\Tasks\ViewStateTest} already
     * uses for ViewState::PARAMS, and for the same reason. {@see
     * SpaceFilters::narrowedFacts()} walks {@see SpaceFilters::toArray()}
     * through {@see SpaceFilters::FACT_FOR}, so a twelfth filter added to the
     * one and not the other is watched by nothing — and the way that fails is
     * invisible: the count on the button is right, the rows are right on load,
     * and only editing a task leaves one on screen the filter excludes.
     */
    public function testEveryParameterHasAFactAndEveryFactAParameter(): void
    {
        $carried = array_keys(SpaceFilters::from([])->toArray());

        $this->assertSame(
            [],
            array_values(array_diff($carried, array_keys(SpaceFilters::FACT_FOR))),
            'SpaceFilters carries a parameter no fact is named for. Add it to SpaceFilters::FACT_FOR, '
            . 'or a board narrowed by it will never notice an edit that changes it.'
        );

        $this->assertSame(
            [],
            array_values(array_diff(array_keys(SpaceFilters::FACT_FOR), $carried)),
            'SpaceFilters::FACT_FOR names a parameter the filters no longer carry. Drop it.'
        );
    }

    /**
     * ⚠️ EVERY FACT IS ONE TaskSort STATES ON A ROW, or the browser watches an
     * attribute that is never written. `field` is the one exception and is a
     * family rather than a name: the answers live in a map keyed by field id,
     * so the fact is `field.<id>` and which ids those are depends on the page.
     */
    public function testEveryFactIsOneARowActuallyStates(): void
    {
        $stated = array_merge(TaskSort::KEYS, [SpaceFilters::FACT_FIELD, 'kind']);

        foreach (SpaceFilters::FACT_FOR as $param => $fact) {
            $this->assertContains(
                $fact,
                $stated,
                sprintf('SpaceFilters::FACT_FOR maps %s to "%s", which no row states.', $param, $fact)
            );
        }
    }

    /**
     * ⚠️ THE HALF-BUILT CUSTOM FIELD, AND THE BROWSER COPY OF THIS RULE. The
     * filter panel applies on every change now, and ten of its eleven
     * dimensions are one control while this one is three — so the panel has to
     * know not to ask for a page while only part of it is filled in, which is
     * `stateOf()` in resources/js/app/filter-apply.js. That is a second
     * statement of the rule below, in another language, with nothing but this
     * test standing between them.
     *
     * If this test ever has to change, filter-apply.js changes with it.
     */
    public function testAFieldIsAFilterOnlyWithAnIdAndAQuestion(): void
    {
        $types = [3 => 'text'];

        // An id with no question is nothing.
        $this->assertNull(SpaceFilters::from(['field' => '3'], $types)->field);

        // A question with no id is nothing.
        $this->assertNull(SpaceFilters::from(['fvop' => 'set'], $types)->field);
        $this->assertNull(SpaceFilters::from(['fv' => 'Blocked'], $types)->field);

        // An empty answer is not an answer.
        $this->assertNull(SpaceFilters::from(['field' => '3', 'fv' => '   '], $types)->field);

        // Both halves, and it is a filter.
        $this->assertSame('3', (string) SpaceFilters::from(['field' => '3', 'fvop' => 'set'], $types)->field);
        $this->assertSame('3', (string) SpaceFilters::from(['field' => '3', 'fv' => 'Blocked'], $types)->field);
    }

    /**
     * The list hides completed tasks unless told otherwise, and that default is
     * no filter: it never counts, writes no parameter, `done=show` brings the
     * tasks back and `done=hide` still works. A `completed` window asks for done
     * tasks, so it switches the default off.
     */
    public function testTheListHidesCompletedTasksByDefaultWithoutCountingItAsAFilter(): void
    {
        $list = SpaceFilters::from([], [], [], true);
        $this->assertTrue($list->hideDone);
        $this->assertFalse($list->isActive());
        $this->assertSame(0, $list->activeCount());
        $this->assertTrue($list->narrows());
        $this->assertNull($list->toArray()['done']);
        $this->assertSame(['completed'], $list->narrowedFacts());

        $hidden = SpaceFilters::from(['done' => 'hide'], [], [], true);
        $this->assertTrue($hidden->hideDone);
        $this->assertSame(0, $hidden->activeCount());
        $this->assertNull($hidden->toArray()['done']);

        $shown = SpaceFilters::from(['done' => 'show'], [], [], true);
        $this->assertFalse($shown->hideDone);
        $this->assertSame('show', $shown->toArray()['done']);

        $window = SpaceFilters::from(['completed' => 'week'], [], [], true);
        $this->assertFalse($window->hideDone);
        $this->assertNull($window->toArray()['done']);

        // Every other view, and every other caller, keeps `done` absent as "show" and `hide` as a filter.
        $this->assertFalse(SpaceFilters::from([])->hideDone);
        $this->assertSame(1, SpaceFilters::from(['done' => 'hide'])->activeCount());
        $this->assertFalse(SpaceFilters::from(['done' => 'show'])->hideDone);
        $this->assertNull(SpaceFilters::from(['done' => 'show'])->toArray()['done']);
    }
}

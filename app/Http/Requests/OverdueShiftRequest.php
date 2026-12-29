<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * How far forward a reader wants their whole backlog slid.
 *
 * ⚠️ A NUMBER OF DAYS FROM TODAY, NOT A DATE. The first version of this took a
 * 'Y-m-d' from the browser, on the reasoning that only the browser knows the
 * reader's clock — and that reasoning is wrong HERE, because nothing else on
 * this page uses the reader's clock. {@see \App\Services\OverviewDigest}
 * decides what is overdue at all against the SERVER's today; a control that
 * then resolved "today" against the browser's could refuse a reader's own
 * "Today" with a 422 the moment the two disagreed by an hour. One clock for the
 * page, and it is the one that already decides what "late" means.
 *
 * ⚠️ AND IT MAY NOT BE NEGATIVE. This control exists to take work OUT of the
 * past; a start behind today would be it putting work further in, and the plan
 * is computed from the start rather than from now, so nothing further down
 * would catch it.
 *
 * ⚠️ BOUNDED AT A MONTH. The dialog offers two answers, today and tomorrow, so
 * anything else is somebody talking to the endpoint directly — and "slide my
 * backlog eleven years forward" is not a request worth honouring silently.
 *
 * @package App\Http\Requests
 */
class OverdueShiftRequest extends FormRequest
{
    /** The furthest ahead a backlog may be pushed in one press. */
    public const MAX_DAYS = 30;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'start' => ['required', 'integer', 'min:0', 'max:' . self::MAX_DAYS],
        ];
    }

    /**
     * How many days after today the oldest overdue task should land.
     *
     * @return int
     */
    public function start(): int
    {
        return (int) $this->validated()['start'];
    }
}

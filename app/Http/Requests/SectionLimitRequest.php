<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskSpaceService;

/**
 * How many cards a column is meant to hold, or that it has no limit.
 *
 * ⚠️ ITS OWN REQUEST RATHER THAN A FOURTH KEY ON {@see SectionRequest}, which
 * `name` is `required` on because it is shared with creating a section. Setting
 * a limit would then have to post a name it did not mean to change, which is a
 * rename race: two readers, one renaming and one setting a limit from a page
 * loaded a minute ago, and the rename silently reverts.
 *
 * ⚠️ `nullable`, BECAUSE "NO LIMIT" IS THE COMMON ANSWER and the one every
 * column starts on. An absent or empty value is a reader taking the limit off,
 * not a malformed request.
 *
 * ⚠️ AND THE FLOOR IS 1. Nought would be a column over its limit the moment
 * anything was put in it — a permanent warning, which is a warning nobody
 * reads. {@see TaskSpaceService::clampWipLimit()} refuses it again on the way
 * to storage; this is the half that tells the sender.
 *
 * @package App\Http\Requests
 */
class SectionLimitRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'limit' => ['nullable', 'integer', 'between:1,' . TaskSpaceService::MAX_WIP_LIMIT],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        $said = __('app.wip_invalid', ['max' => TaskSpaceService::MAX_WIP_LIMIT]);

        return [
            'limit.integer' => $said,
            'limit.between' => $said,
        ];
    }

    /**
     * The limit asked for, or none.
     *
     * ⚠️ AN EMPTY STRING IS "NO LIMIT". ConvertEmptyStringsToNull turns a
     * cleared box into null before validation, and this keeps the same reading
     * for a caller that sends the key with nothing in it.
     *
     * @return int|null
     */
    public function limit(): ?int
    {
        $limit = $this->input('limit');

        return ($limit === null || $limit === '') ? null : (int) $limit;
    }
}

<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Which board is being put on the front page as a card.
 *
 * ⚠️ THE ACCESS CHECK IS NOT HERE, deliberately. `exists:task_spaces,id` would
 * say the board is real; whether this reader may SEE it is
 * {@see \App\Services\HomeSpaceCards::add()}'s answer, through
 * `TaskAccessService`, and a second copy of that rule in a validator is the
 * copy that falls out of step. What is enforced here is shape: an id that is a
 * positive integer.
 *
 * ⚠️ NO SLOT IS SENT, and that is the shape of the control: the request names
 * a BOARD and the service takes the lowest free slot. A slot in the payload
 * would be the browser choosing a name that reaches an `@include`, which is
 * exactly the decision {@see HomeSpaceCards} keeps to itself.
 *
 * @package App\Http\Requests
 */
class SpaceCardRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer', 'min:1'],
        ];
    }

    /**
     * The board being put on the page.
     *
     * @return int
     */
    public function spaceId(): int
    {
        return (int) $this->validated()['space_id'];
    }
}

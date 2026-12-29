<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ChoosesWorkspace;
use App\Http\Requests\FormRequest;
use App\Models\Space;
use App\Services\SpaceEmoji;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/**
 * Creating or renaming a space.
 *
 * Visibility is accepted on create but NOT on update: changing who can read
 * everything inside is its own endpoint, so it cannot happen as a side effect
 * of a rename.
 *
 * @package App\Http\Requests
 */
class SpaceRequest extends FormRequest
{
    use ChoosesWorkspace;

    /**
     * How many teams, and how many people, one create may name.
     *
     * ⚠️ A BOUND RATHER THAN A LIMIT ANYBODY MEETS. The dialog adds rows one
     * at a time from two pickers, so twenty of either is already an unusual
     * board — and each row is a service call with its own permission check, so
     * an unbounded array is a request that can be made to do arbitrary work.
     */
    private const MAX_GRANTS = 20;

    /**
     * ⚠️ NO OWNER, the rule SpaceTeam's docblock gives: ownership carries the
     * right to change membership and delete the board, and that names a person
     * who can be asked about it rather than a group whose roster moves
     * underneath it.
     *
     * @var string[]
     */
    private const TEAM_ROLES = ['editor', 'commenter', 'viewer'];

    /** @var string[] */
    private const MEMBER_ROLES = ['owner', 'editor', 'commenter', 'viewer'];

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:160'],
            // Which workspace a CREATE lands in; see ChoosesWorkspace.
            // Ignored by every update, whose row already has one.
            'tenant_id' => $this->workspaceRule(),
            // A line about what the space is for, printed on the space card and
            // above the board. Bounded because the card clamps it to three
            // lines and the column is a `text`: without a limit the box would
            // take a chapter that nowhere shows.
            'description' => ['nullable', 'string', 'max:1000'],
            // ⚠️ A six-digit hex and nothing else. The colour is rendered into
            // a `style` attribute on the space card; `max:20` alone accepts
            // `red;position:fixed;top:0`, and Blade escapes the quotes but not
            // the semicolon that opens a second declaration. The view re-checks
            // the shape too, for rows that predate this rule.
            'color' => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            // A class attribute, so: Font Awesome class names and nothing that
            // could carry a second attribute or an arbitrary utility class.
            'icon' => ['nullable', 'string', 'max:60', 'regex:/^[a-zA-Z0-9 _-]+$/'],
            // ⚠️ ONE EMOJI, AND EMPTY MEANS "TAKE IT OFF". The check counts
            // GRAPHEMES rather than bytes or characters — 👩🏽‍🚀 is four code
            // points and 15 bytes and is one picture on the reader's screen —
            // and it insists the grapheme is actually an emoji, or this field
            // is a one-character text box that puts a letter on a board.
            // {@see \App\Services\SpaceEmoji} is the rule; TaskSpaceService
            // asks it again, because a form is a message and not a guarantee.
            'icon_emoji' => [
                'nullable',
                'string',
                'max:' . SpaceEmoji::MAX_LENGTH,
                static function (string $attribute, mixed $value, \Closure $fail): void {
                    $emoji = SpaceEmoji::normalise($value);

                    if ($emoji !== null && !SpaceEmoji::isOne($emoji)) {
                        $fail(__('app.emoji_not_one'));
                    }
                },
            ],
            // ⚠️ NO `project_id` RULE, because there is no project to name.
            // The column survives as a nullable vestige -- see the space
            // settings panel -- and nothing may set it, which a rule allowing
            // only `null` said in a roundabout way.

            // Validated wherever it appears, but only `create` acts on it:
            // TaskSpaceService::update() reads name, description, colour and
            // icon and nothing else, so a visibility smuggled into a
            // rename is dropped rather than applied. Changing it is
            // VisibilityRequest's endpoint, which is what makes the audience
            // change a deliberate act.
            'visibility' => ['nullable', Rule::in([
                Space::VISIBILITY_PRIVATE,
                Space::VISIBILITY_TEAM,
                Space::VISIBILITY_MODULE,
            ])],

            // ⚠️ THE AUDIENCE, ON THE CREATE ONLY, AND ONLY BECAUSE A CREATE
            // HAS NOWHERE ELSE TO SAY IT. A board is made to be shared with
            // somebody, and the shape this replaced made the board first and
            // then sent the reader to a second panel to say who it was for —
            // so the commonest act in the product was two screens and a board
            // that existed for a moment with an audience nobody chose.
            //
            // ⚠️ VALIDATED WHEREVER IT APPEARS, ACTED ON BY `store()` ALONE.
            // TaskSpaceService::update() reads name, description, colour and
            // icon and nothing else, exactly as it does for `visibility` above,
            // so a roster smuggled into a rename is dropped rather than
            // applied. Adding one afterwards is the Access panel's endpoints.
            //
            // ⚠️ AND NEITHER LIST IS TRUSTED FOR WHAT IT NAMES. The ids reach
            // TaskSpaceService::grantTeam() and ::addMember(), which check the
            // workspace, the roster and the module gate — this is a form's
            // shape check and not a permission.
            'teams' => ['nullable', 'array', 'max:' . self::MAX_GRANTS],
            'teams.*.id' => ['required', 'integer', 'min:1'],
            'teams.*.role' => ['required', Rule::in(self::TEAM_ROLES)],

            'members' => ['nullable', 'array', 'max:' . self::MAX_GRANTS],
            'members.*.id' => ['required', 'integer', 'min:1'],
            'members.*.role' => ['required', Rule::in(self::MEMBER_ROLES)],

            // Optional workspace template applied after create (+ share).
            'template_id' => ['nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [];
    }

}

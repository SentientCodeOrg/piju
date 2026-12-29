<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Http\Requests\Concerns\CarriesEditBase;
use App\Http\Requests\Concerns\ChoosesWorkspace;
use App\Models\Task;
use App\Services\RecurrenceRule;
use Illuminate\Validation\Rule;

/**
 * Creating or editing a task.
 *
 * `assigned_to` is accepted on create — where the service checks the assignee
 * can see the space — but not on update, which has its own endpoint so the
 * refusal can carry the assignee id back to the UI.
 *
 * ⚠️ THE TWO LABEL KEYS ARE CREATE-ONLY IN PRACTICE, and nothing here enforces
 * that: `TaskService::update()` filters the payload with `array_intersect_key`
 * against its own list, so neither key reaches an edit. Said out loud because
 * the obvious next move — teaching `update()` to accept them for symmetry —
 * would take the labels endpoint's event and its allowlist out of the one place
 * that has them.
 *
 * ⚠️ AND `base` IS EDIT-ONLY IN PRACTICE, by the same mechanism and for a
 * reason that needs no rule: a create has no prior value to have SEEN, so a
 * base sent to `store()` claims nothing. `TaskService::insert()` filters the
 * payload against its own list exactly as `update()` does, so the key cannot
 * reach a new row's attributes — it is ignored rather than refused, which is
 * the one place in this feature where silence is right, because there is no
 * check a caller could have believed was running.
 *
 * @package App\Http\Requests
 */
class TaskRequest extends FormRequest
{
    use ChoosesWorkspace;
    // Phase 4: an edit may say what it was based on. Optional, and absent
    // means today's behaviour exactly — see the trait.
    use CarriesEditBase;

    /**
     * The longest `source_url` accepted.
     *
     * The same ceiling the paste path enforces on the way in
     * ({@see LinkTitleRequest::MAX_LENGTH}) and the column holds.
     */
    public const SOURCE_URL_MAX_LENGTH = 2048;

    /**
     * ⚠️ AN EMPTY `source_url` IS A CLEARED ONE, not a malformed one.
     * Taking a wrong link off a task is an ordinary edit, and the box that does
     * it sends what it holds — which is `''`, not `null`. Without this the
     * scheme rule below would 422 the one payload that means "there is no link
     * any more", and only for JSON: a form post is emptied to null by the
     * framework before it ever gets here, so the two shapes of the same request
     * would behave differently.
     *
     * @return void
     */
    protected function prepareForValidation(): void
    {
        // ⚠️ FIRST, AND NOT UNDER THE EARLY RETURN BELOW. An edit that carries
        // a `base` but no `source_url` is the ordinary case — the drawer saves
        // one field at a time — and hanging the base's coercion off another
        // field's guard would leave a JSON client's numeric base uncoerced on
        // every payload that did not happen to touch the link.
        $this->normaliseBase();

        if (!$this->has('source_url')) {
            return;
        }

        $url = $this->input('source_url');

        // ⚠️ TRIMMED BEFORE THE RULES SEE IT, so a pasted address with a stray
        // newline is the same address rather than a refusal — and so `'  '` is
        // a cleared column like `''` is.
        $this->merge(['source_url' => is_string($url) && trim($url) !== '' ? trim($url) : null]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return $this->baseRules() + [
            // Which workspace's My tasks a personal create lands on — see
            // ChoosesWorkspace. Ignored by every other create and by edits.
            'tenant_id' => $this->workspaceRule(),
            // ⚠️ `sometimes` ON AN EDIT, AND IT IS WHAT LETS THE DRAWER SEND
            // ONE FIELD. `required` here is right on a create and was wrong on
            // an update: it forced every caller to carry a title it was not
            // editing, and the drawer carried a *snapshot* one — so correcting
            // a priority wrote back whatever title the panel had loaded with,
            // over a colleague's rename, silently. Absent means "leave it";
            // sent empty is still refused, which is the case `required` after
            // `sometimes` covers and a bare `nullable` would not.
            'title' => $this->editing()
                ? ['sometimes', 'required', 'string', 'max:255']
                : ['required', 'string', 'max:255'],
            // ⚠️ ACCEPTED, NEVER TRUSTED AS AN IDENTITY. It is an opaque string
            // the client mints for one create attempt, and all it does is let
            // TaskService::insert() tell a RETRY of that attempt from a second
            // task somebody meant to add. Nothing is authorised by it: a token
            // naming a task in a space the caller cannot see would still have
            // had to get past assertCanEdit() to be looked up at all, and the
            // only way to know a token is to have minted it.
            'client_token' => ['nullable', 'string', 'max:64'],
            'description' => ['nullable', 'string'],
            // ⚠️ THE PAGE THIS TASK WAS MADE FROM, and it is its own column
            // rather than a link in the prose. A title is plain text on eight
            // screens and in two emails, so the address could never live there;
            // it lived in the description until this column, which meant a
            // rename by paste had to MUTATE prose the reader had not opened.
            //
            // ⚠️ THE SCHEME IS CHECKED HERE, not only where it is drawn. The
            // value reaches an `href`, and `javascript:` in one is the whole
            // attack — this endpoint takes what a client sends, and the client
            // that normally sends it is not the only one that can.
            //
            // ⚠️ Sent EMPTY it clears the column, which is how a reader takes a
            // wrong link off a task. `nullable` rather than `filled` for that
            // reason.
            //
            // ⚠️ `url` AS WELL AS THE SCHEME, and neither alone is enough.
            // Laravel's `url` rule is happy with `gopher://x`, and the scheme
            // check alone is happy with `https:// <script>` and with `http://`
            // followed by two thousand spaces — which is not an XSS, since the
            // scheme is right and Blade escapes the attribute, but it IS a link
            // drawn on a card that goes nowhere. Together they mean what this
            // column is for: a web address.
            'source_url' => [
                'nullable',
                'string',
                'max:' . self::SOURCE_URL_MAX_LENGTH,
                'regex:/^https?:\/\//i',
                'url',
            ],
            'section_id' => ['nullable', 'integer'],
            'parent_task_id' => ['nullable', 'integer'],
            // ⚠️ NO `project_activity_id`. Same vestige as spaces.project_id:
            // the column stays, nothing may set it, and the service that
            // resolved one is gone with the module it pointed at.
            // ⚠️ WHETHER THIS SUB-TASK COMES BACK when its parent repeats.
            // `sometimes`, because every other field here is: the drawer edits
            // one thing at a time and posts only what changed, so an absent key
            // must mean "leave it" rather than "no". The RULE about it — that
            // it is meaningless on a top-level task — is the service's, not
            // this file's: a request cannot see whether the row has a parent.
            'repeats_with_parent' => ['sometimes', 'boolean'],
            'assigned_to' => ['nullable', 'integer', 'exists:users,id'],
            // ⚠️ IDS ARE ACCEPTED, NEVER TRUSTED. Which labels are legal
            // depends on the board — its own plus the org-wide ones — and
            // TaskService::labelsAllowedIn() is where that lives, exactly as it
            // does for the labels endpoint. An `exists:task_labels,id` rule
            // here would accept another board's label and read as a check.
            //
            // The cap is a sanity bound rather than a product rule: a task with
            // twenty labels on it is not something any screen in this product
            // can draw, and an unbounded array is an unbounded `whereIn`.
            'label_ids' => ['nullable', 'array', 'max:20'],
            'label_ids.*' => ['integer'],
            // ⚠️ NAMES OF LABELS THAT DO NOT EXIST YET, which the quick-add box
            // sends when somebody types `#something` nothing matches and picks
            // "create it". Resolved find-or-create inside the create's own
            // transaction, so a refused create leaves no label behind and an
            // abandoned draft leaves none either.
            //
            // ⚠️ Five, not twenty: every one of these MAKES vocabulary the
            // whole board then lives with, and a box that can invent twenty
            // labels in one keystroke-run is a settings screen nobody opened.
            // `max:60` matches LabelRequest, which is the other way in.
            'new_labels' => ['nullable', 'array', 'max:5'],
            // ⚠️ `nullable` ON THE ENTRIES, and not for tidiness. `TrimStrings`
            // and `ConvertEmptyStringsToNull` both run before validation, so a
            // stray "#  " arrives here as a NULL — and without this the reader
            // is shown "The new_labels.2 field must be a string", which names
            // a field they never typed and an index they cannot see. The
            // service trims and skips blanks, which is where that belongs.
            'new_labels.*' => ['nullable', 'string', 'max:60'],
            // before_or_equal only bites when due_date is in the SAME payload,
            // which is how the drawer and the list both send it. A partial
            // payload cannot be checked against a value it did not carry, so
            // this is a guard on the forms, not an invariant on the column.
            'start_date' => ['nullable', 'date', 'before_or_equal:due_date'],
            'due_date' => ['nullable', 'date'],
            'due_time' => ['nullable', 'date_format:H:i'],
            // ⚠️ MINUTES, AND ONLY EVER BESIDE A TIME. `max` is a day: a task
            // longer than that is a project, and a block that cannot fit the
            // grid is one nobody can drag back. `min` matches
            // DayAgenda::MIN_MINUTES and the step the drawer's field and the
            // agenda's resize handle both round to.
            'duration_minutes' => ['nullable', 'integer', 'min:5', 'max:1440'],
            'priority' => ['nullable', Rule::in([
                Task::PRIORITY_LOW,
                Task::PRIORITY_MEDIUM,
                Task::PRIORITY_HIGH,
                Task::PRIORITY_URGENT,
            ])],
            // ⚠️ HOW OFTEN THE TASK COMES BACK, WRITTEN ON THE WAY IN. The
            // quick-add box reads "every monday" out of the sentence, and a
            // task whose rule arrived in a SECOND request is one that quietly
            // does not repeat whenever that request is the one that fails.
            // {@see \App\Services\TaskService::repeatOnCreate()} sets
            // it inside the create's own transaction, so the two commit
            // together — the same bargain `new_labels` makes.
            //
            // ⚠️ CREATE-ONLY IN PRACTICE, like the two label keys above and by
            // the same mechanism: `TaskService::update()` filters the payload
            // against its own list, so this key cannot reach an edit. Changing
            // a rule on a task that exists is
            // `POST /tasks/items/{task}/recurrence`, which is where clearing
            // one lives too.
            //
            // ⚠️ THE THREE FIELDS A SENTENCE CAN SAY, AND NO MORE. `mode`,
            // `ends_on` and `max_occurrences` are deliberately absent: the
            // grammar cannot express them, and accepting a key no client sends
            // would let a hand-made create arm a series limit no screen in this
            // product would ever show. TaskRecurrenceService::set() applies its
            // own default mode.
            'repeat' => ['nullable', 'array'],
            'repeat.frequency' => [
                'required_with:repeat',
                Rule::in(RecurrenceRule::FREQUENCIES),
            ],
            'repeat.interval' => ['nullable', 'integer', 'min:1', 'max:' . RecurrenceRule::MAX_INTERVAL],
            // ⚠️ A STRING, NEVER AN ARRAY — '1,4' is Monday and Thursday. It is
            // stored as one, and RecurrenceRequest validates the same shape
            // with the same expression; the empty string is how "no days
            // chosen" would arrive from a control, and it is refused, so that
            // has to be sent as null.
            //
            // ⚠️ AND ONLY ON A WEEKLY RULE. `RecurrenceRule::next()` reads the
            // days for the weekly branch and for no other, so days on a monthly
            // rule are a stored instruction that silently does nothing — while
            // the drawer's schedule panel reads the same rule back and draws
            // day checkboxes nobody ticked. Refused rather than ignored: the
            // two together are a sentence whose halves disagree.
            'repeat.weekdays' => [
                'nullable',
                'string',
                'regex:/^[1-7](,[1-7])*$/',
                'prohibited_unless:repeat.frequency,' . RecurrenceRule::WEEKLY,
            ],
        ];
    }

    /**
     * Whether this request edits a task that already exists.
     *
     * The three endpoints sharing this rule set are `store` (route parameter
     * `space`), `storePersonal` (no parameters) and `update` (`task`) — so the
     * presence of a task in the route is the whole question, and it needs no
     * method check: all three are POST.
     *
     * @return bool
     */
    protected function editing(): bool
    {
        return $this->route('task') !== null;
    }
}

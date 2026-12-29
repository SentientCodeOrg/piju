<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use Illuminate\Support\Facades\DB;
use App\Support\Formatter;
use Throwable;

/**
 * One `task_events` row, as an icon and a sentence.
 *
 * ⚠️ EXTRACTED FROM `TaskTimeline` SO TWO SCREENS CANNOT DISAGREE. The drawer
 * reads one task's rows and the activity feed reads every task a person may
 * see; a type rendered one way in the drawer and another way on the feed is the
 * product contradicting itself about what happened, which is the one thing a
 * record may not do.
 *
 * The two rules `TaskTimeline` was written under carry over unchanged:
 *
 *  - ⚠️ **Old rows are not going to be re-written.** A payload is whatever it
 *    was on the day it was recorded, so every read here is defensive: a missing
 *    key produces a vaguer sentence, never an exception on a page somebody just
 *    opened.
 *  - **Names are resolved at read time**, except where the recorder already
 *    stored one. An admin who leaves keeps their events; a section that is
 *    deleted keeps the moves through it. Both fall back to "someone" and to
 *    "no section" rather than to a bare id.
 *
 * @package App\Services
 */
final class TaskEventSentence
{
    /**
     * Icons per event type. Font Awesome 6, as everywhere else in the product.
     *
     * ⚠️ EVERY TYPE IN {@see Activity::TYPES} MUST HAVE A ROW HERE, and a test
     * says so. Four types were added after this table was first written and
     * fell through to the plain circle below — a dependency, a space link, a
     * home change and a note conversion were four different facts drawn as the
     * same dot.
     */
    private const ICONS = [
        Activity::TYPE_CREATED => 'fas fa-plus',
        Activity::TYPE_ASSIGNED => 'fas fa-user-check',
        Activity::TYPE_UNASSIGNED => 'fas fa-user-slash',
        Activity::TYPE_MOVED => 'fas fa-arrow-right-arrow-left',
        Activity::TYPE_COMPLETED => 'fas fa-circle-check',
        Activity::TYPE_REOPENED => 'fas fa-rotate-left',
        Activity::TYPE_RESTORED => 'fas fa-trash-arrow-up',
        Activity::TYPE_COMMENTED => 'fas fa-comment',
        Activity::TYPE_COMMENT_PINNED => 'fas fa-thumbtack',
        Activity::TYPE_ATTACHED => 'fas fa-paperclip',
        Activity::TYPE_LABELLED => 'fas fa-tag',
        Activity::TYPE_DUPLICATED => 'fas fa-clone',
        Activity::TYPE_FOLLOWED_UP => 'fas fa-diagram-next',
        Activity::TYPE_TYPE_CHANGED => 'fas fa-shapes',
        Activity::TYPE_APPROVAL => 'fas fa-stamp',
        Activity::TYPE_MERGED => 'fas fa-code-merge',
        Activity::TYPE_CONVERTED_TO_SPACE => 'fas fa-folder-tree',
        Activity::TYPE_FOLLOWER => 'fas fa-user-plus',
        Activity::TYPE_DEPENDENCY => 'fas fa-link',
        Activity::TYPE_SPACE_LINK => 'fas fa-layer-group',
        Activity::TYPE_HOME_CHANGED => 'fas fa-house',
        Activity::TYPE_CONVERTED_TO_NOTE => 'fas fa-note-sticky',
        Activity::TYPE_CONVERTED_FROM_NOTE => 'fas fa-note-sticky',
        Activity::TYPE_EMAIL_INBOUND => 'fas fa-envelope',
        Activity::TYPE_DUE_DATE => 'fas fa-calendar-day',
        Activity::TYPE_PRIORITY => 'fas fa-flag',
        Activity::TYPE_RENAMED => 'fas fa-i-cursor',
        Activity::TYPE_DESCRIBED => 'fas fa-align-left',
        Activity::TYPE_DELETED => 'fas fa-trash-can',
        Activity::TYPE_FIELD_SET => 'fas fa-list-check',
        Activity::TYPE_TIME_LOGGED => 'fas fa-stopwatch',
        // The rows with no task in them. A board is a table of columns
        // everywhere else in this product, and its people are keys.
        Activity::TYPE_SPACE_CREATED => 'fas fa-square-plus',
        Activity::TYPE_SPACE_DUPLICATED => 'fas fa-copy',
        Activity::TYPE_SPACE_RENAMED => 'fas fa-pen-to-square',
        Activity::TYPE_SPACE_MEMBER => 'fas fa-key',
        Activity::TYPE_SPACE_TEAM => 'fas fa-users',
        Activity::TYPE_SPACE_VISIBILITY => 'fas fa-eye',
        Activity::TYPE_SPACE_ARCHIVED => 'fas fa-box-archive',
        Activity::TYPE_NOTE => 'fas fa-note-sticky',
        // The row with no board in it either: somebody came through a door.
        Activity::TYPE_MEMBER_JOINED => 'fas fa-right-to-bracket',
    ];

    /**
     * The roles a grant can name, taken from the model that defines them.
     *
     * ⚠️ THE MODEL'S CONSTANTS AND NOT A LIST OF ITS OWN, like `Task::TYPES`
     * and `Task::APPROVAL_OUTCOMES` two methods down. A literal list here goes
     * stale in the one way that is invisible: a fifth role would keep rendering
     * as "a member" and the sentence would misreport a grant rather than fail.
     */
    private const ROLES = [
        SpaceMember::ROLE_OWNER,
        SpaceMember::ROLE_EDITOR,
        SpaceMember::ROLE_COMMENTER,
        SpaceMember::ROLE_VIEWER,
    ];

    /**
     * The visibilities a board can have, narrowest first — the first is also
     * the safe fallback for a payload that did not survive.
     *
     * ⚠️ THE WORDS THEMSELVES ARE `tasks.visibility_short_*`, WHICH ALREADY
     * EXISTED. A second set for this sentence would have been the same three
     * words written twice in three languages, and a PHP array silently keeps
     * the LAST of two identical keys — so the duplicate did not read as an
     * error, it read as the chips in the space picker quietly changing wording.
     */
    private const VISIBILITIES = [
        Space::VISIBILITY_PRIVATE,
        Space::VISIBILITY_TEAM,
        Space::VISIBILITY_MODULE,
    ];

    /**
     * What can happen to a note.
     *
     * ⚠️ A LIST OF ITS OWN, unlike the two above, because there is no model
     * constant to point at: the three acts are `TaskNoteService`'s methods, and
     * the recorder writes the word. If a fourth ever appears, it appears here.
     */
    private const NOTE_ACTIONS = ['created', 'edited', 'deleted', 'restored', 'restored_version'];

    /**
     * The two doors into a workspace.
     *
     * ⚠️ THE WORDS ARE THE PRODUCT'S, NOT THE SCHEMA'S. `invitations.email`
     * being null is what makes a link open, and "null" is not a sentence — the
     * recorder writes which door it was, and an unrecognised value falls back
     * to the bound one rather than inventing a third.
     */
    private const DOORS = ['invitation', 'link'];

    /**
     * The workspace roles an invitation can carry.
     *
     * ⚠️ {@see \App\Services\Invitations::ROLES}, NOT A LIST OF ITS OWN —
     * the rule {@see self::ROLES} already follows for a board's roles. A third
     * workspace role added there would otherwise keep rendering as "a member"
     * and misreport who was let in.
     */
    private const WORKSPACE_ROLES = Invitations::ROLES;

    /**
     * The glyph for an event type.
     *
     * ⚠️ A TYPE THIS CODE HAS NEVER SEEN GETS A DOT, not an exception. An
     * instance running one deploy behind a new recorder method is the ordinary
     * case, not a bug.
     *
     * @param string $type
     * @return string
     */
    public function icon(string $type): string
    {
        return self::ICONS[$type] ?? 'fas fa-circle';
    }

    /**
     * One event, as a sentence.
     *
     * @param Activity $event
     * @param array<int, string> $names User names, from {@see names()}.
     * @param array<int, string> $sections Section names, from {@see sections()}.
     * @param bool $tokens The sync feed's mode (D3 of
     *        dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md):
     *        every person the sentence names is written `{p:ID}` for the device
     *        to resolve through `activity_people`, so a rename or an erasure
     *        reaches a sentence it already holds. The follower and grant rows
     *        tokenize `payload.user_id`, never the `payload.name` stored beside it.
     * @return string
     */
    public function text(Activity $event, array $names = [], array $sections = [], bool $tokens = false): string
    {
        $payload = is_array($event->payload) ? $event->payload : [];

        // ⚠️ IN TOKEN MODE EVERY `{` OF USER TEXT IS WRITTEN `{{` — a title,
        // a file, a sender or a section named `{p:7}` would otherwise read as a
        // person on the device, whose `speak()` maps `{{` back. The payload and
        // the section names are the only user text a sentence carries.
        if ($tokens) {
            $escape = static function (&$value): void {
                if (is_string($value)) {
                    $value = str_replace('{', '{{', $value);
                }
            };
            array_walk_recursive($payload, $escape);
            array_walk($sections, $escape);
        }

        switch ($event->event_type) {
            case Activity::TYPE_ASSIGNED:
                $to = (int) ($payload['to'] ?? 0);

                return __('app.event_assigned', [
                    'name' => $tokens && $to > 0 ? '{p:' . $to . '}' : ($names[$to] ?? __('app.event_someone')),
                ]);

            case Activity::TYPE_UNASSIGNED:
                return __('app.event_unassigned');

            case Activity::TYPE_MOVED:
                return $this->movedSentence($payload, $sections);

            case Activity::TYPE_COMPLETED:
                return __('app.event_completed');

            case Activity::TYPE_REOPENED:
                return __('app.event_reopened');

            case Activity::TYPE_RESTORED:
                $also = (int) ($payload['also_restored'] ?? 0);

                return $also > 0
                    ? __('app.event_restored_with', ['count' => $also])
                    : __('app.event_restored');

            case Activity::TYPE_COMMENTED:
                return __('app.event_commented');

            case Activity::TYPE_COMMENT_PINNED:
                // ⚠️ THE PAYLOAD DECIDES, not the comment's CURRENT state. This
                // row is what happened at the time; reading `pinned_at` now
                // would rewrite history every time somebody pressed the button
                // again.
                return ($payload['pinned'] ?? false)
                    ? __('app.event_comment_pinned')
                    : __('app.event_comment_unpinned');

            case Activity::TYPE_ATTACHED:
                return __('app.event_attached', [
                    // The recorder stored the name, so this survives the file
                    // being deleted — which is the point of storing it.
                    'file' => (string) ($payload['original_name'] ?? __('app.event_a_file')),
                ]);

            case Activity::TYPE_LABELLED:
                return $this->labelledSentence($payload);

            case Activity::TYPE_DUPLICATED:
                return __('app.event_duplicated', [
                    // The recorder stored the title, so this survives the copy
                    // being deleted — which is the point of storing it.
                    'title' => (string) ($payload['title'] ?? __('app.event_a_task')),
                ]);

            case Activity::TYPE_FOLLOWED_UP:
                return __('app.event_followed_up', [
                    'title' => (string) ($payload['title'] ?? __('app.event_a_task')),
                ]);

            case Activity::TYPE_MERGED:
                // ⚠️ THE TITLE IS STORED, like the duplicate's and the
                // dependency's, and here it matters more than in either: the
                // task it names is in the bin from the moment this row is
                // written, and after the retention window it is gone.
                return __('app.event_merged', [
                    'title' => (string) ($payload['title'] ?? __('app.event_a_task')),
                ]);

            case Activity::TYPE_FOLLOWER:
                // ⚠️ ONE TYPE, TWO SENTENCES, chosen by the payload — the rule
                // the dependency and space-link rows already follow.
                return __(
                    ($payload['added'] ?? true) ? 'app.event_follower_added' : 'app.event_follower_removed',
                    ['name' => $this->personNamed($payload, $tokens)]
                );

            case Activity::TYPE_CONVERTED_TO_SPACE:
                return __('app.event_converted_to_space', [
                    // Stored by the recorder, so the sentence survives the
                    // space being renamed or archived in its turn.
                    'name' => (string) ($payload['name'] ?? __('app.event_a_space')),
                ]);

            case Activity::TYPE_CONVERTED_TO_NOTE:
                return __('app.event_converted_to_note', [
                    // Stored by the recorder, so the sentence survives the note
                    // being deleted in its turn.
                    'title' => (string) ($payload['title'] ?? __('app.event_a_note')),
                ]);

            case Activity::TYPE_CONVERTED_FROM_NOTE:
                return __('app.event_converted_from_note', [
                    'title' => (string) ($payload['title'] ?? __('app.event_a_note')),
                ]);

            case Activity::TYPE_TYPE_CHANGED:
                return __('app.event_type_changed', [
                    'to' => __('app.type_' . $this->knownType($payload['to'] ?? '')),
                ]);

            case Activity::TYPE_APPROVAL:
                return __('app.event_approval_' . $this->knownOutcome($payload['outcome'] ?? ''));

            case Activity::TYPE_EMAIL_INBOUND:
                // ⚠️ A CASE OF ITS OWN BECAUSE THE `default` BELOW SAYS
                // "created". Without this line an email-born task would carry
                // two rows both reading "Created" — the wrong sentence, drawn
                // twice. The sender is stored rather than looked up: they
                // usually have no account here.
                return __('app.event_email_inbound', [
                    'from' => (string) ($payload['from'] ?? __('app.event_someone')),
                ]);

            case Activity::TYPE_DUE_DATE:
                return $this->dueDateSentence($payload);

            case Activity::TYPE_PRIORITY:
                return $this->prioritySentence($payload);

            case Activity::TYPE_RENAMED:
                // ⚠️ THE OLD NAME LEADS THE SENTENCE. The new one is the title
                // at the top of the panel this row is drawn under; repeating it
                // says nothing, and what the reader came for is what it used to
                // be called.
                return __('app.event_renamed', [
                    'from' => (string) ($payload['from'] ?? __('app.event_a_task')),
                ]);

            case Activity::TYPE_DESCRIBED:
                return __('app.event_described');

            case Activity::TYPE_DELETED:
                $also = (int) ($payload['also_deleted'] ?? 0);

                return $also > 0
                    ? __('app.event_deleted_with', ['count' => $also])
                    : __('app.event_deleted');

            case Activity::TYPE_FIELD_SET:
                return $this->fieldSentence($payload);

            case Activity::TYPE_TIME_LOGGED:
                return __('app.event_time_logged', [
                    'time' => DurationLabel::short((int) ($payload['minutes'] ?? 0)),
                ]);

            case Activity::TYPE_SPACE_CREATED:
                return __('app.event_space_created');

            case Activity::TYPE_SPACE_DUPLICATED:
                return __('app.event_space_duplicated', [
                    'from' => (string) ($payload['source_name'] ?? __('app.event_a_space')),
                ]);

            case Activity::TYPE_SPACE_RENAMED:
                return __('app.event_space_renamed', [
                    'from' => (string) ($payload['from'] ?? __('app.event_a_space')),
                ]);

            case Activity::TYPE_SPACE_MEMBER:
                return $this->grantSentence($payload, 'app.event_space_member_added', 'app.event_space_member_removed', $tokens);

            case Activity::TYPE_SPACE_TEAM:
                return $this->grantSentence($payload, 'app.event_space_team_added', 'app.event_space_team_removed');

            case Activity::TYPE_SPACE_VISIBILITY:
                return __('app.event_space_visibility', [
                    'to' => __('app.visibility_short_' . $this->knownVisibility($payload['to'] ?? '')),
                ]);

            case Activity::TYPE_SPACE_ARCHIVED:
                return __(($payload['archived'] ?? true)
                    ? 'app.event_space_archived'
                    : 'app.event_space_restored');

            case Activity::TYPE_NOTE:
                return __('app.event_note_' . $this->knownNoteAction($payload['action'] ?? ''), [
                    // Stored by the recorder, so the sentence survives the note
                    // being deleted — which is one of the three acts it records.
                    'title' => (string) ($payload['title'] ?? __('app.event_a_note')),
                ]);

            case Activity::TYPE_MEMBER_JOINED:
                $door = 'app.event_member_joined_' . $this->knownDoor($payload['via'] ?? '');

                // ⚠️ A ROLE THIS VERSION CANNOT NAME IS NOT NAMED, and this is
                // where the workspace sentence parts from the board grant's
                // `event_some_role` fallback. There the guess is one of four
                // roles on one board; here it is the difference between
                // somebody who works in the workspace and somebody who RUNS
                // it, so a row written before this code learned about a third
                // role would be an audit line asserting the wrong one. Saying
                // less is the only honest failure.
                //
                // ⚠️ AND THE WORD ITSELF IS `profile.role_*`, not a set of its
                // own: those are what the People page already puts beside
                // every member of a workspace, in all three languages.
                if (!in_array($payload['role'] ?? null, self::WORKSPACE_ROLES, true)) {
                    return __($door . '_no_role');
                }

                return __($door, ['role' => __('profile.role_' . $payload['role'])]);

            case Activity::TYPE_CREATED:
            default:
                return __('app.event_created');
        }
    }

    /**
     * Who an event's actor is, as a name.
     *
     * ⚠️ NULL IS "SOMEONE", NOT AN ERROR. `user_id` is null for system actions
     * and null once the account is closed — the event happened either way.
     *
     * @param Activity $event Its `actor` relation should already be loaded.
     * @return string
     */
    public function actorName(Activity $event): string
    {
        return $event->actor?->full_name
            ?: ($event->actor?->username ?: __('app.event_someone'));
    }

    /**
     * Names for every admin the given events refer to, in one query.
     *
     * ⚠️ THE PAYLOAD'S PEOPLE, NOT THE ACTORS. An actor is loaded through the
     * `actor` relation; these are the ids an assignment or a hand-over points
     * AT, which no relation covers.
     *
     * @param iterable<Activity> $events
     * @return array<int, string>
     */
    public function names(iterable $events): array
    {
        $ids = [];

        foreach ($events as $event) {
            $payload = is_array($event->payload) ? $event->payload : [];

            foreach (['to', 'from'] as $key) {
                if (is_numeric($payload[$key] ?? null)) {
                    $ids[(int) $payload[$key]] = true;
                }
            }
        }

        if ($ids === []) {
            return [];
        }

        // ⚠️ NAMES A DEACTIVATED PERSON TOO, which is the whole reason
        // HostDirectory::user() does not filter on `is_active`: these sentences
        // are a timeline, and "moved this from ___" reading as a blank the day
        // somebody leaves rewrites history rather than recording it.
        return array_map(
            static fn (array $person): string => $person['name'],
            app(HostDirectory::class)->users(array_keys($ids))
        );
    }

    /**
     * Section names for one or more spaces, including deleted sections.
     *
     * ⚠️ `withTrashed()`: a move THROUGH a section that was later deleted is
     * still a thing that happened, and rendering it as "no section" would make
     * a timeline disagree with itself two lines apart.
     *
     * ⚠️ NOT AN ACCESS CHECK. The caller has already resolved the tasks these
     * spaces belong to through `Task::visibleTo()`; this only puts names to
     * ids it was handed.
     *
     * @param array<int, int> $spaceIds
     * @return array<int, string>
     */
    public function sections(array $spaceIds): array
    {
        $spaceIds = array_values(array_unique(array_filter(array_map('intval', $spaceIds))));

        if ($spaceIds === []) {
            return [];
        }

        return Section::withTrashed()
            ->whereIn('space_id', $spaceIds)
            ->pluck('name', 'id')
            ->mapWithKeys(static fn ($name, $id): array => [(int) $id => (string) $name])
            ->all();
    }

    /**
     * A deadline set, moved, or taken off.
     *
     * ⚠️ FOUR SENTENCES FROM ONE TYPE, chosen by which end of the payload is
     * null — and the fourth is the one that matters: a row written before this
     * type carried both ends, or one whose payload did not survive, says
     * "changed the deadline" rather than throwing on a page somebody just
     * opened.
     *
     * @param array<string, mixed> $payload
     * @return string
     */
    private function dueDateSentence(array $payload): string
    {
        $from = $this->day($payload['from'] ?? null);
        $to = $this->day($payload['to'] ?? null);

        if ($from !== null && $to !== null) {
            return __('app.event_due_moved', ['from' => $from, 'to' => $to]);
        }

        if ($to !== null) {
            return __('app.event_due_set', ['date' => $to]);
        }

        if ($from !== null) {
            return __('app.event_due_cleared');
        }

        return __('app.event_due_touched');
    }

    /**
     * A priority raised, lowered, set or cleared.
     *
     * @param array<string, mixed> $payload
     * @return string
     */
    private function prioritySentence(array $payload): string
    {
        $to = $payload['to'] ?? null;

        if (!in_array($to, Task::PRIORITIES, true)) {
            // Cleared, or a value this code has never heard of. Either way the
            // honest sentence is the vaguer one — see the class comment.
            return ($payload['from'] ?? null) !== null
                ? __('app.event_priority_cleared')
                : __('app.event_priority_touched');
        }

        return __('app.event_priority_set', ['priority' => __('app.priority_' . $to)]);
    }

    /**
     * A board field answered, or cleared.
     *
     * @param array<string, mixed> $payload
     * @return string
     */
    private function fieldSentence(array $payload): string
    {
        // Stored by the recorder, so the sentence survives the field being
        // renamed or deleted in its turn.
        $name = (string) ($payload['name'] ?? __('app.event_a_field'));
        $to = $payload['to'] ?? null;

        return $to === null || $to === ''
            ? __('app.event_field_cleared', ['field' => $name])
            : __('app.event_field_set', ['field' => $name, 'value' => (string) $to]);
    }

    /**
     * A stored `Y-m-d`, said the way the instance says dates.
     *
     * ⚠️ THE RAW STRING IS THE FALLBACK, not an exception and not an empty
     * sentence. `Formatter::date()` reads the instance's format through
     * `Config`, which needs a `settings` table — absent in some test
     * bootstraps — and a payload from an older row may hold anything at all.
     *
     * @param mixed $day
     * @return string|null Null where there was no date, which is a fact the
     *         caller reads rather than an error.
     */
    private function day($day): ?string
    {
        if (!is_string($day) || $day === '') {
            return null;
        }

        try {
            $said = Formatter::date($day);
        } catch (Throwable $e) {
            return $day;
        }

        return $said === '' ? $day : $said;
    }

    /**
     * A grant, or the taking back of one — for a person and for a team alike.
     *
     * ⚠️ THE ROLE IS PART OF THE SENTENCE WHERE THERE IS ONE. "Gave Marta
     * access" and "gave Marta access as an owner" are different facts about a
     * private board, and the second is the one an audit asks for.
     *
     * @param array<string, mixed> $payload
     * @param string $addedKey
     * @param string $removedKey
     * @return string
     */
    private function grantSentence(array $payload, string $addedKey, string $removedKey, bool $tokens = false): string
    {
        $name = $this->personNamed($payload, $tokens);

        if (!($payload['added'] ?? true)) {
            return __($removedKey, ['name' => $name]);
        }

        $role = $payload['role'] ?? null;

        return __($addedKey, [
            'name' => $name,
            'role' => in_array($role, self::ROLES, true)
                ? __('app.role_' . $role)
                : __('app.event_some_role'),
        ]);
    }

    /**
     * The person a follower or grant row names: their stored name, or — in the
     * sync feed's token mode — `{p:ID}` off `payload.user_id`. A team grant
     * carries no `user_id`, so its team name stays literal either way.
     *
     * @param array<string, mixed> $payload
     * @param bool $tokens
     * @return string
     */
    private function personNamed(array $payload, bool $tokens): string
    {
        if ($tokens && is_numeric($payload['user_id'] ?? null) && (int) $payload['user_id'] > 0) {
            return '{p:' . (int) $payload['user_id'] . '}';
        }

        return (string) ($payload['name'] ?? __('app.event_somebody'));
    }

    /**
     * A stored visibility, or the narrowest one.
     *
     * ⚠️ Never interpolated into a translation key unchecked, for the reason
     * {@see knownType()} gives — and the safe default here is the PRIVATE one:
     * a row whose payload did not survive should not read as "made this board
     * visible to everybody".
     *
     * @param mixed $visibility
     * @return string
     */
    private function knownVisibility($visibility): string
    {
        return in_array($visibility, self::VISIBILITIES, true)
            ? (string) $visibility
            : self::VISIBILITIES[0];
    }

    /**
     * A stored note action, or the vaguest of the three.
     *
     * @param mixed $action
     * @return string
     */
    private function knownNoteAction($action): string
    {
        return in_array($action, self::NOTE_ACTIONS, true) ? (string) $action : 'edited';
    }

    /**
     * The door named in the payload, or the bound one.
     *
     * ⚠️ THE FALLBACK IS `invitation` AND NOT `link`, because the two are not
     * equally safe to guess. Saying somebody came in on an open link when they
     * were invited by name overstates how the workspace was entered; the other
     * way round understates it, and a record that errs states the narrower
     * fact.
     *
     * @param mixed $via
     * @return string
     */
    private function knownDoor($via): string
    {
        return in_array($via, self::DOORS, true) ? (string) $via : 'invitation';
    }

    /**
     * A stored kind, or the default.
     *
     * ⚠️ Never interpolated into a translation key unchecked. `__('app.type_'
     * . $whatever)` on an unknown string returns the KEY, which is truthy and
     * would be printed to the reader as `tasks.type_nonsense`.
     *
     * @param mixed $type
     * @return string
     */
    private function knownType($type): string
    {
        return in_array($type, Task::TYPES, true) ? (string) $type : Task::TYPE_TASK;
    }

    /**
     * A stored outcome, or the one that is not an ending.
     *
     * @param mixed $outcome
     * @return string
     */
    private function knownOutcome($outcome): string
    {
        return in_array($outcome, Task::APPROVAL_OUTCOMES, true)
            ? (string) $outcome
            : Task::APPROVAL_CHANGES_REQUESTED;
    }

    /**
     * A move reads differently between sections and between spaces.
     *
     * @param array<string, mixed> $payload
     * @param array<int, string> $sections
     * @return string
     */
    private function movedSentence(array $payload, array $sections): string
    {
        $from = is_array($payload['from'] ?? null) ? $payload['from'] : [];
        $to = is_array($payload['to'] ?? null) ? $payload['to'] : [];

        // A space change is the bigger fact, so it wins the sentence: which
        // column it landed in matters less than which board it left.
        if (($from['space_id'] ?? null) !== ($to['space_id'] ?? null)) {
            return __('app.event_moved_space');
        }

        // ⚠️ A ROW THAT SAYS THE TASK WENT NOWHERE. Every reorder in the product
        // routed through the same method a real move does, so the log holds
        // rows whose two ends are identical — "moved it from No section to No
        // section", which is true and useless. `movedIfSomewhereElse()` stops
        // new ones being written; this is what the ones already there say.
        if (($from['section_id'] ?? null) === ($to['section_id'] ?? null)) {
            return __('app.event_moved_within');
        }

        $name = fn ($id): string => $id === null
            ? __('app.unsectioned')
            : ($sections[(int) $id] ?? __('app.unsectioned'));

        return __('app.event_moved', [
            'from' => $name($from['section_id'] ?? null),
            'to' => $name($to['section_id'] ?? null),
        ]);
    }

    /**
     * @param array<string, mixed> $payload
     * @return string
     */
    private function labelledSentence(array $payload): string
    {
        $pluck = static fn ($rows): array => collect(is_array($rows) ? $rows : [])
            ->map(static fn ($row): string => is_array($row) ? (string) ($row['name'] ?? '') : '')
            ->filter()
            ->all();

        $added = $pluck($payload['added'] ?? []);
        $removed = $pluck($payload['removed'] ?? []);

        if ($added !== [] && $removed !== []) {
            return __('app.event_labels_changed', [
                'added' => implode(', ', $added),
                'removed' => implode(', ', $removed),
            ]);
        }

        if ($added !== []) {
            return __('app.event_labels_added', ['labels' => implode(', ', $added)]);
        }

        if ($removed !== []) {
            return __('app.event_labels_removed', ['labels' => implode(', ', $removed)]);
        }

        // A row written before this event carried names, or one whose payload
        // did not survive. Vague beats an exception.
        return __('app.event_labels_touched');
    }
}

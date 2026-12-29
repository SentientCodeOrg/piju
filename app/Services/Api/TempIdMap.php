<?php

namespace App\Services\Api;

/**
 * The bindings from a batch's client-minted temporary ids to the real task
 * ids the database gave them, so a later command can name a task an earlier
 * command in the same batch created.
 *
 * ⚠️ THIS IS THE THING PHASE 5 REFUSED TO HALF-BUILD, AND THE REASON IT WAS
 * NEEDED IS THE PHONE. A task's id is minted by the database, so
 * `[task.create, task.complete of that task]` had nothing to name and was
 * simply not expressible. The web's outbox never needed it — it drains in
 * order, one request at a time, and has the real id in its hand before it
 * queues the next write. A phone that is genuinely offline does not: the
 * reader adds a task and ticks it in the same thirty seconds on a train, and
 * both writes have to sit in the queue together with the second one pointing
 * at the first.
 *
 * ⚠️ THE MAP LIVES FOR ONE REQUEST AND MUST NEVER OUTLIVE IT. A temp id is
 * not an identifier for a task; it is an identifier for a SLOT IN THIS BATCH.
 * The client already receives the real id in `results[].data.task_id` and is
 * expected to use it from then on. Persisting the map would create a second,
 * server-held name for a row — one the client could go on using after the
 * task was deleted and the id reissued, and one that would have to be
 * tenant-scoped, expired and swept like any other stored identity. There is
 * no such table on purpose.
 *
 * ⚠️ AND A REFERENCE IS RESOLVED ONLY IN FIELDS A HANDLER DECLARES, NOT
 * ANYWHERE IN `args`. The obvious implementation — walk every argument and
 * substitute anything that looks like a temp id — breaks the moment somebody
 * creates a task called "t1" or, worse, uses a sigil convention in a title.
 * `title` is a free-text field a person typed; `task_id` is a reference. Only
 * {@see TaskCommand::taskRefs()} says which is which, and it defaults to none.
 *
 * @package App\Services\Api
 */
final class TempIdMap
{
    /**
     * What a REAL task id looks like on the wire.
     *
     * ⚠️ ONE CONSTANT BECAUSE IT IS ONE INVARIANT, ASKED IN TWO PLACES AND IN
     * OPPOSITE DIRECTIONS. {@see resolve()} skips a value matching this and
     * treats everything else as a reference;
     * {@see \App\Http\Controllers\Api\TaskCommandController::store()}
     * refuses a `temp_id` matching it, so that the set of real ids and the set
     * of legal names cannot overlap. Written out twice, the two would drift —
     * loosening one without the other reopens exactly the ambiguity the
     * refusal exists to close, and nothing would fail until a client happened
     * to mint a name in the gap.
     */
    public const REAL_ID = '/^[0-9]+$/';

    /**
     * temp id => the real task id it was bound to.
     *
     * @var array<string, int>
     */
    private array $bindings = [];

    /**
     * Every name this batch declared, as a set.
     *
     * @var array<string, int>
     */
    private array $declared;

    /**
     * ⚠️ THE DECLARED NAMES ARE KNOWN UP FRONT, AND THAT IS WHAT MAKES A
     * REFERENCE DECIDABLE. Without them the only available test was "does it
     * look like a number", so EVERY non-numeric value in a reference field
     * became a temp id — including `task_id: "abc"` from a client whose id
     * serialisation is simply broken, which was then told "no command in this
     * batch created abc" about a feature it had never used. Knowing the names
     * the batch actually minted turns the question from a guess into a lookup.
     *
     * @param array<int, string> $declared every `temp_id` in this batch's envelope
     */
    public function __construct(array $declared = [])
    {
        $this->declared = array_flip($declared);
    }

    /**
     * Record what the database actually called the task this command created.
     *
     * @param string $tempId
     * @param int    $taskId
     * @return void
     */
    public function bind(string $tempId, int $taskId): void
    {
        $this->bindings[$tempId] = $taskId;
    }

    /**
     * Whether anything has been bound to this name yet.
     *
     * @param string $tempId
     * @return bool
     */
    public function has(string $tempId): bool
    {
        return array_key_exists($tempId, $this->bindings);
    }

    /**
     * Substitute temp ids for real ids in the fields this handler declared.
     *
     * ⚠️ A VALUE IS A REFERENCE IF AND ONLY IF IT MATCHES A NAME THIS BATCH
     * DECLARED. Everything else is left exactly as it arrived, for the
     * handler's own `integer` rule to accept or refuse in the ordinary way.
     * That is the whole rule, and it is deliberately narrower than "anything
     * that is not a number": those two differ precisely on the malformed
     * input a client never meant as a reference at all, and answering
     * `task_id: "abc"` with "no command in this batch created abc" points a
     * broken client at a feature it is not using instead of at the field it
     * got wrong.
     *
     * ⚠️ AN INTEGER OR A NUMERIC STRING IS STILL SHORT-CIRCUITED FIRST, and
     * the envelope still refuses an all-digits `temp_id`, so the two sets
     * cannot overlap even if a name and an id were spelled the same way. That
     * refusal is what lets this comparison be exact rather than a guess: a
     * client minting `temp_id: "12"` would otherwise make `task_id: "12"`
     * mean two different rows depending on what else was in the batch.
     *
     * ⚠️ A DECLARED NAME THAT IS NOT BOUND YET IS A REFUSAL, NOT A
     * FALL-THROUGH. It means the command that mints it comes LATER in the
     * batch — a forward reference — and resolving it to nothing, or letting
     * it reach the validator as a string, would both lose that diagnosis.
     *
     * @param array<string, mixed> $args  raw args, before the handler's own validator runs
     * @param array<int, string>   $refs  arg keys that may hold a reference — {@see TaskCommand::taskRefs()}
     * @return array<string, mixed>
     * @throws CommandFailed When a reference names nothing bound in this batch.
     */
    public function resolve(array $args, array $refs): array
    {
        foreach ($refs as $key) {
            if (!array_key_exists($key, $args)) {
                continue;
            }

            $value = $args[$key];

            // `null` is a meaningful value in several of these fields —
            // MoveTask's `after_id: null` means "no neighbour on that side"
            // — and an int is already what the handler wants.
            if ($value === null || is_int($value)) {
                continue;
            }

            if (!is_string($value)) {
                continue;
            }

            // A numeric string is a real id the transport stringified; JSON
            // clients do this routinely and the handlers' `integer` rules
            // already accept it.
            if (preg_match(self::REAL_ID, $value) === 1) {
                continue;
            }

            // Not a name this batch minted, so not a reference — the
            // handler's own rules() get to say what is wrong with it.
            if (!isset($this->declared[$value])) {
                continue;
            }

            if (!$this->has($value)) {
                throw CommandFailed::unknownTempId($key, $value);
            }

            $args[$key] = $this->bindings[$value];
        }

        return $args;
    }
}
